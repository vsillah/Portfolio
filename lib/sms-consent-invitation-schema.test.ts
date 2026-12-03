import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const base = readFileSync(join(process.cwd(), 'supabase/migrations/20261203111940_sms_outreach_consent_invitation_binding.sql'), 'utf8')
const activation = readFileSync(join(process.cwd(), 'supabase/migrations/20261203163126_sms_consent_invitation_activation.sql'), 'utf8')

describe('SMS invitation activation migration', () => {
  it('adds server identity, idempotency and narrow service-role lifecycle grants', () => {
    expect(activation).toMatch(/add column contact_key uuid not null unique/)
    expect(activation).toMatch(/add column idempotency_key uuid not null unique/)
    expect(activation).toMatch(/foreign key \(invitation_id, contact_key, contact_submission_id\)/)
    expect(activation).toMatch(/is not distinct from new\.outreach_queue_id/)
    expect(activation).toMatch(/grant update \(issued_at, redeemed_at, revoked_at\)/)
    expect(activation).not.toMatch(/security definer|grant .* to (public|anon|authenticated)/i)
  })

  it('rejects cross-contact and wrong-queue evidence binding in Postgres', async () => {
    const db = new PGlite()
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role;
        create schema auth; create table auth.users(id uuid primary key);
        insert into auth.users(id) values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
        create table public.contact_submissions(id bigint primary key);
        create table public.outreach_queue(id uuid primary key, contact_submission_id bigint not null);
        create table public.sms_opt_in_evidence(evidence_id uuid primary key, contact_key uuid not null);
        insert into public.contact_submissions(id) values (1),(2);
        insert into public.outreach_queue(id,contact_submission_id) values
          ('11111111-1111-4111-8111-111111111111',1),
          ('22222222-2222-4222-8222-222222222222',1);`)
      await db.exec(base)
      await db.exec(activation)
      const grants = await db.query<{ can_redeem: boolean; can_change_token: boolean; public_read: boolean }>(`select
        has_column_privilege('service_role','public.sms_consent_invitation_receipts','redeemed_at','UPDATE') as can_redeem,
        has_column_privilege('service_role','public.sms_consent_invitation_receipts','token_digest','UPDATE') as can_change_token,
        has_table_privilege('anon','public.sms_consent_invitation_receipts','SELECT') as public_read`)
      expect(grants.rows[0]).toEqual({ can_redeem: true, can_change_token: false, public_read: false })
      const invitation = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      const contactKey = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      const evidenceId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
      await db.query(`insert into public.sms_consent_invitation_receipts
        (invitation_id,token_digest,contact_key,idempotency_key,contact_submission_id,record_kind,outreach_queue_id,
         channel,disclosure_version,message_version_digest,original_message_digest,rights_basis_digest,
         suppression_checked_at,created_at,expires_at,approved_by,approved_at,issued_at,redeemed_at)
        values ($1,$2,$3,$4,1,'outreach_queue',$5,'reviewed_email','v1',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [invitation,'a'.repeat(64),contactKey,'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          '11111111-1111-4111-8111-111111111111','b'.repeat(64),'c'.repeat(64),'d'.repeat(64),
          '2026-12-03T11:59:00Z','2026-12-03T12:00:00Z','2026-12-04T12:00:00Z',
          'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','2026-12-03T12:00:00Z',
          '2026-12-03T12:00:00Z','2026-12-03T12:01:00Z'])
      await db.query('insert into public.sms_opt_in_evidence(evidence_id,contact_key) values ($1,$2)', [evidenceId, contactKey])
      const bind = (contactId: number, queueId: string | null, key = contactKey) => db.query(`insert into public.sms_opt_in_contact_bindings
        (evidence_id,invitation_id,contact_key,contact_submission_id,outreach_queue_id,bound_at,binding_source,binding_receipt_digest)
        values ($1,$2,$3,$4,$5,'2026-12-03T12:02:00Z','trusted_opt_in_redemption',$6)`,
        [evidenceId,invitation,key,contactId,queueId,'e'.repeat(64)])
      await expect(bind(2,'11111111-1111-4111-8111-111111111111')).rejects.toThrow()
      await expect(bind(1,'22222222-2222-4222-8222-222222222222')).rejects.toThrow()
      await expect(bind(1,null)).rejects.toThrow()
      await expect(bind(1,'11111111-1111-4111-8111-111111111111','ffffffff-ffff-4fff-8fff-ffffffffffff')).rejects.toThrow()
      await expect(bind(1,'11111111-1111-4111-8111-111111111111')).resolves.toBeDefined()
    } finally { await db.close() }
  })
})
