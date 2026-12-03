import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261203111940_sms_outreach_consent_invitation_binding.sql'), 'utf8')

describe('unapplied SMS outreach invitation schema', () => {
  it('binds private evidence, contact, and exact queue record without public access', () => {
    expect(sql).toMatch(/foreign key \(evidence_id, contact_key\)/)
    expect(sql).toMatch(/foreign key \(outreach_queue_id, contact_submission_id\)/)
    for (const table of ['sms_opt_in_contact_bindings', 'sms_consent_invitation_receipts']) {
      expect(sql).toMatch(new RegExp(`alter table public\\.${table} enable row level security`, 'i'))
      expect(sql).toMatch(new RegExp(`revoke all on public\\.${table} from public, anon, authenticated, service_role`, 'i'))
      expect(sql).not.toMatch(new RegExp(`grant .* on public\\.${table} to (anon|authenticated)`, 'i'))
    }
  })

  it('keeps token digests private and provider/send authority disabled', () => {
    expect(sql).toMatch(/token_digest text not null unique/)
    expect(sql).toMatch(/expires_at > created_at and expires_at <= created_at \+ interval '7 days'/)
    expect(sql).toMatch(/revoked_at timestamptz/)
    expect(sql).toMatch(/send_eligible boolean not null default false check \(send_eligible = false\)/)
    expect(sql).toMatch(/provider_calls_enabled boolean not null default false check \(provider_calls_enabled = false\)/)
    expect(sql).not.toMatch(/security definer/i)
  })

  it('enforces suppression freshness, issuance and redemption order, and terminal exclusivity in Postgres', async () => {
    const db = new PGlite()
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role;
        create table public.contact_submissions(id bigint primary key);
        create table public.outreach_queue(id uuid primary key, contact_submission_id bigint not null);
        create table public.sms_opt_in_evidence(evidence_id uuid primary key, contact_key uuid not null);
        insert into public.contact_submissions(id) values (1);`)
      await db.exec(sql)
      const created = '2026-12-03T12:00:00Z'
      const expires = '2026-12-04T12:00:00Z'
      const base = {
        suppressionCheckedAt: '2026-12-03T11:00:00Z', createdAt: created, expiresAt: expires,
        issuedAt: '2026-12-03T12:01:00Z' as string | null, redeemedAt: null as string | null, revokedAt: null as string | null,
      }
      let sequence = 0
      const insert = (changes: Partial<typeof base>) => {
        sequence += 1
        const row = { ...base, ...changes }
        const id = `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`
        return db.query(`insert into public.sms_consent_invitation_receipts
          (invitation_id,token_digest,contact_submission_id,record_kind,outreach_queue_id,channel,
           disclosure_version,message_version_digest,original_message_digest,rights_basis_digest,
           suppression_checked_at,created_at,expires_at,issued_at,redeemed_at,revoked_at)
          values ($1,$2,1,'contact_plan',null,'reviewed_email','v1',$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [id, sequence.toString(16).padStart(64, '0'), 'a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64),
            row.suppressionCheckedAt, row.createdAt, row.expiresAt, row.issuedAt, row.redeemedAt, row.revokedAt])
      }
      await insert({})
      await insert({ issuedAt: null, redeemedAt: null })
      await insert({ redeemedAt: '2026-12-03T12:02:00Z' })
      const invalid: Array<[string, Partial<typeof base>]> = [
        ['suppression after creation', { suppressionCheckedAt: '2026-12-03T12:01:00Z' }],
        ['suppression older than 24 hours', { suppressionCheckedAt: '2026-12-02T11:59:59Z' }],
        ['issuance before creation', { issuedAt: '2026-12-03T11:59:59Z' }],
        ['issuance at expiration', { issuedAt: expires }],
        ['redemption without issuance', { issuedAt: null, redeemedAt: '2026-12-03T12:02:00Z' }],
        ['redemption before issuance', { redeemedAt: '2026-12-03T12:00:59Z' }],
        ['redemption at expiration', { redeemedAt: expires }],
        ['revoked and redeemed', { revokedAt: '2026-12-03T12:03:00Z', redeemedAt: '2026-12-03T12:02:00Z' }],
        ['expiration beyond seven days', { expiresAt: '2026-12-10T12:00:01Z' }],
      ]
      for (const [description, changes] of invalid) {
        await expect(insert(changes), description).rejects.toThrow()
      }
    } finally {
      await db.close()
    }
  })
})
