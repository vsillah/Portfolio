import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'
import { parseManualSocialHandoff } from './manual-social-lead-handoff'

const migration = readFileSync('supabase/migrations/20261220120000_manual_social_lead_handoffs.sql', 'utf8')
const ambiguousMatchMigration = readFileSync(
  'supabase/migrations/20261221134923_clear_ambiguous_social_lead_handoff_contact.sql',
  'utf8',
)
const schema = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
  GRANT USAGE, CREATE ON SCHEMA public TO PUBLIC;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO anon;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE ON SEQUENCES TO authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
  CREATE TABLE public.contact_submissions (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL, email TEXT, company TEXT, message TEXT, lead_source TEXT,
    outreach_status TEXT DEFAULT 'not_contacted', relationship_strength TEXT,
    linkedin_url TEXT, facebook_profile_url TEXT, warm_source_detail TEXT,
    owner_id TEXT, do_not_contact BOOLEAN DEFAULT false, removed_at TIMESTAMPTZ,
    CONSTRAINT contact_submissions_lead_source_check CHECK (lead_source IN ('warm_linkedin', 'other'))
  );
  ALTER TABLE public.contact_submissions ENABLE ROW LEVEL SECURITY;
  CREATE UNIQUE INDEX idx_contact_submissions_name_source_unique
    ON public.contact_submissions(lower(name), COALESCE(lead_source, ''), COALESCE(lower(company), ''))
    WHERE email IS NULL OR email = '';
  CREATE TABLE public.outreach_queue (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, contact_submission_id BIGINT);
  CREATE TABLE public.webhook_calls (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
`

async function fixture() {
  const db = new PGlite()
  await db.exec(schema)
  await db.exec(migration)
  await db.exec(ambiguousMatchMigration)
  return db
}

async function record(db: PGlite, body: Record<string, unknown>) {
  const input = parseManualSocialHandoff(body)
  const result = await db.query<{ result: Record<string, unknown> }>(
    `SELECT public.record_manual_social_lead_handoff($1,$2,$3,$4,$5,$6,$7,$8,$9) AS result`,
    [input.fingerprint, input.handoffKey, input.platform, input.profileUrl, input.interactionUrl,
      input.contactName, input.rationale, input.identityVerified, input.followUpIntent],
  )
  return result.rows[0].result
}

const lead = (profileUrl = 'https://www.linkedin.com/in/amina') => ({
  profileUrl, interactionUrl: '', contactName: 'Amina Example',
  rationale: 'Asked for a specific follow-up on the product.', identityVerified: true, followUpIntent: true,
})

describe('manual social lead handoff on isolated Postgres', () => {
  it('narrows staging default grants and records a handoff with invoker privileges', async () => {
    const db = await fixture()
    try {
      const permissions = await db.query(`
        SELECT r.role,
          ARRAY(SELECT p FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) AS p
            WHERE has_table_privilege(r.role, 'public.manual_social_lead_handoffs', p)) AS receipt_access,
          ARRAY(SELECT p FROM unnest(ARRAY['USAGE','SELECT','UPDATE']) AS p
            WHERE has_sequence_privilege(r.role, 'public.manual_social_lead_handoffs_id_seq', p)) AS sequence_access,
          has_function_privilege(r.role,
            'public.record_manual_social_lead_handoff(text,text,text,text,text,text,text,boolean,boolean)', 'EXECUTE') AS can_execute
        FROM unnest(ARRAY['anon','authenticated','service_role']) AS r(role)
        ORDER BY r.role
      `)
      expect(permissions.rows).toEqual([
        { role: 'anon', receipt_access: [], sequence_access: [], can_execute: false },
        { role: 'authenticated', receipt_access: [], sequence_access: [], can_execute: false },
        { role: 'service_role', receipt_access: ['SELECT', 'INSERT'], sequence_access: [], can_execute: true },
      ])
      const rpc = await db.query(`
        SELECT prosecdef, proconfig FROM pg_proc
        WHERE oid = 'public.record_manual_social_lead_handoff(text,text,text,text,text,text,text,boolean,boolean)'::regprocedure
      `)
      expect(rpc.rows).toEqual([{ prosecdef: false, proconfig: ['search_path=pg_catalog, pg_temp'] }])

      await db.exec('SET ROLE service_role')
      expect(await record(db, lead())).toMatchObject({ disposition: 'created' })
      expect(await record(db, lead())).toMatchObject({ replayed: true })
    } finally {
      await db.close()
    }
  })

  it('creates once, starts Not contacted, and never creates outreach or webhook work', async () => {
    const db = await fixture()
    const first = await record(db, lead())
    const replay = await record(db, lead())
    expect(first.disposition).toBe('created')
    expect(replay).toMatchObject({ id: first.id, replayed: true, contact_id: first.contact_id })
    const row = await db.query<{ lead_source: string; outreach_status: string; linkedin_url: string }>('SELECT lead_source,outreach_status,linkedin_url FROM contact_submissions')
    expect(row.rows).toEqual([{ lead_source: 'warm_linkedin', outreach_status: 'not_contacted', linkedin_url: 'https://linkedin.com/in/amina' }])
    expect((await db.query('SELECT * FROM outreach_queue')).rows).toHaveLength(0)
    expect((await db.query('SELECT * FROM webhook_calls')).rows).toHaveLength(0)
    await db.close()
  })

  it('links a unique legacy URL alias without changing owner, status or suppression', async () => {
    const db = await fixture()
    await db.exec(`INSERT INTO contact_submissions(name,email,lead_source,outreach_status,linkedin_url,owner_id,do_not_contact)
      VALUES ('Amina Existing','a@example.test','warm_linkedin','opted_out','https://www.linkedin.com/in/amina/?trk=x','owner-a',true)`)
    const result = await record(db, lead())
    expect(result.disposition).toBe('linked')
    const row = await db.query('SELECT name,owner_id,outreach_status,do_not_contact FROM contact_submissions')
    expect(row.rows).toEqual([{ name: 'Amina Existing', owner_id: 'owner-a', outreach_status: 'opted_out', do_not_contact: true }])
    await db.close()
  })

  it('keeps unverified identity, no intent, and permalink-only submissions in review', async () => {
    const db = await fixture()
    expect((await record(db, { ...lead(), identityVerified: false })).disposition).toBe('needs_review')
    expect((await record(db, { ...lead('https://linkedin.com/in/other'), followUpIntent: false })).disposition).toBe('needs_review')
    expect((await record(db, { ...lead(), profileUrl: '', interactionUrl: 'https://linkedin.com/posts/amina_123?commentUrn=urn:li:comment:1' })).disposition).toBe('needs_review')
    expect((await db.query('SELECT * FROM contact_submissions')).rows).toHaveLength(0)
    await db.close()
  })

  it('fails closed on multiple profile matches and same-name collision', async () => {
    const db = await fixture()
    await db.exec(`INSERT INTO contact_submissions(name,email,lead_source,linkedin_url)
      VALUES ('One','one@example.test','warm_linkedin','https://linkedin.com/in/amina'),
             ('Two','two@example.test','warm_linkedin','https://www.linkedin.com/in/amina/')`)
    const ambiguous = await record(db, lead())
    expect(ambiguous).toMatchObject({ disposition: 'needs_review', contact_id: null })
    expect((await db.query(
      'SELECT disposition, contact_submission_id FROM public.manual_social_lead_handoffs WHERE id = $1',
      [ambiguous.id],
    )).rows).toEqual([{ disposition: 'needs_review', contact_submission_id: null }])
    expect(await record(db, lead())).toMatchObject({
      id: ambiguous.id, disposition: 'needs_review', contact_id: null, replayed: true,
    })
    await db.exec(`INSERT INTO contact_submissions(name,lead_source) VALUES ('Amina Example','warm_linkedin')`)
    expect(await record(db, lead('https://linkedin.com/in/another'))).toMatchObject({
      disposition: 'needs_review', contact_id: null,
    })
    await db.close()
  })

  it('accepts corrected review evidence once, then blocks conflicting evidence on that interaction', async () => {
    const db = await fixture()
    const interactionUrl = 'https://linkedin.com/posts/amina_123?commentUrn=urn:li:comment:1'
    const pending = await record(db, { ...lead(), profileUrl: '', interactionUrl })
    const created = await record(db, { ...lead(), interactionUrl })
    const conflict = await record(db, { ...lead('https://linkedin.com/in/other'), interactionUrl })
    expect(pending.disposition).toBe('needs_review')
    expect(created.disposition).toBe('created')
    expect(conflict.disposition).toBe('needs_review')
    expect((await db.query('SELECT * FROM contact_submissions')).rows).toHaveLength(1)
    await db.close()
  })

  it('uses supported Facebook source and keeps deleted-contact replay in review', async () => {
    const db = await fixture()
    const first = await record(db, lead('https://facebook.com/amina.example'))
    expect(first.disposition).toBe('created')
    expect((await db.query<{ lead_source: string }>('SELECT lead_source FROM contact_submissions')).rows[0].lead_source).toBe('other')
    await db.query('DELETE FROM contact_submissions WHERE id=$1', [first.contact_id])
    expect((await record(db, lead('https://facebook.com/amina.example'))).disposition).toBe('needs_review')
    await db.close()
  })

  it('keeps a removed matching contact out of automatic linking', async () => {
    const db = await fixture()
    await db.exec(`INSERT INTO contact_submissions(name,email,lead_source,linkedin_url,removed_at)
      VALUES ('Amina Existing','a@example.test','warm_linkedin','https://linkedin.com/in/amina', now())`)
    const result = await record(db, lead())
    expect(result.disposition).toBe('needs_review')
    expect(result.contact_id).toBeNull()
    await db.close()
  })

  it('handles simultaneous equivalent submits with one contact and one receipt', async () => {
    const db = await fixture()
    const [one, two] = await Promise.all([record(db, lead()), record(db, lead())])
    expect(one.id).toBe(two.id)
    expect((await db.query('SELECT * FROM contact_submissions')).rows).toHaveLength(1)
    expect((await db.query('SELECT * FROM manual_social_lead_handoffs')).rows).toHaveLength(1)
    await db.close()
  })

  it('strips tracking and redirect parameters while preserving distinct comment identities', () => {
    const base = { ...lead(), interactionUrl: 'https://www.linkedin.com/posts/amina_123/?utm_source=secret&commentUrn=urn%3Ali%3Acomment%3A1&redirect=https%3A%2F%2Fevil.invalid' }
    const normalized = parseManualSocialHandoff(base)
    expect(normalized.interactionUrl).toBe('https://linkedin.com/posts/amina_123?commentUrn=urn%3Ali%3Acomment%3A1')
    expect(parseManualSocialHandoff({ ...base, interactionUrl: 'https://linkedin.com/posts/amina_123?commentUrn=urn%3Ali%3Acomment%3A1' }).handoffKey).toBe(normalized.handoffKey)
    expect(parseManualSocialHandoff({ ...base, interactionUrl: 'https://linkedin.com/posts/amina_123?commentUrn=urn%3Ali%3Acomment%3A2' }).handoffKey).not.toBe(normalized.handoffKey)
    expect(() => parseManualSocialHandoff({ ...base, interactionUrl: 'https://linkedin.com/redirect?commentUrn=x' })).toThrow()
  })
})
