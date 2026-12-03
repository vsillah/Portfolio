import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(join(process.cwd(), 'supabase/migrations/20261203190000_sms_consent_real_contact_issuer_draft.sql'), 'utf8')
const base = readFileSync(join(process.cwd(), 'supabase/migrations/20261203111940_sms_outreach_consent_invitation_binding.sql'), 'utf8')
const activation = readFileSync(join(process.cwd(), 'supabase/migrations/20261203163126_sms_consent_invitation_activation.sql'), 'utf8')
const queue = '11111111-1111-4111-8111-111111111111'
const variant = '22222222-2222-4222-8222-222222222222'

describe('unapplied real-contact issuer contract', () => {
  it('enforces one canonical record and same-contact supersession without changing queue status', async () => {
    const db = new PGlite()
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role;
        create schema auth; create table auth.users(id uuid primary key);
        create schema extensions;
        create function extensions.digest(bytea,text) returns bytea language sql immutable as $$select decode(repeat('0',64),'hex')$$;
        create table public.contact_submissions(id bigint primary key, name text, email text,
          outreach_status text, qualification_status text, do_not_contact boolean default false,
          removed_at timestamptz, is_test_data boolean default false);
        create table public.outreach_queue(id uuid primary key, contact_submission_id bigint not null,
          status text, body text, is_test_data boolean default false);
        create table public.contact_communications(contact_submission_id bigint not null, status text);
        create table public.sms_opt_in_evidence(evidence_id uuid primary key, contact_key uuid not null);
        insert into auth.users values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
        insert into public.contact_submissions(id,name,email,outreach_status) values
          (1,'Review recipient A','synthetic@example.test','not_contacted'),
          (2,'Review recipient B','other@example.test','not_contacted');
        insert into public.outreach_queue values
          ('${queue}',1,'approved','Synthetic original',false),
          ('${variant}',1,'draft','Older variant',false),
          ('33333333-3333-4333-8333-333333333333',2,'draft','Other contact',false);`)
      await db.exec(base)
      await db.exec(activation)
      await db.exec(migration)
      const insert = (id: string, contactId: number, disposition: string, canonical: string | null, channel: string | null) =>
        db.query(`insert into public.sms_outreach_dispositions
          (outreach_queue_id,contact_submission_id,disposition,canonical_queue_id,rollback_owner,review_channel,decision_digest,recorded_at)
          values ($1,$2,$3,$4,'Vambah Sillah',$5,$6,'2026-12-03T12:00:00Z')`,
          [id,contactId,disposition,canonical,channel,'a'.repeat(64)])
      await expect(insert(variant,1,'superseded',queue,null)).rejects.toThrow()
      await insert(queue,1,'canonical',null,'manual_social')
      await insert(variant,1,'superseded',queue,null)
      await expect(insert('33333333-3333-4333-8333-333333333333',2,'superseded',queue,null)).rejects.toThrow()
      const result = await db.query<{ status: string; body: string }>('select status,body from public.outreach_queue where id = $1',[variant])
      expect(result.rows[0]).toEqual({ status: 'draft', body: 'Older variant' })
      const access = await db.query<{ public_read: boolean; service_insert: boolean }>(`select
        has_table_privilege('anon','public.sms_outreach_dispositions','SELECT') as public_read,
        has_table_privilege('service_role','public.sms_consent_invitation_approvals','INSERT') as service_insert`)
      expect(access.rows[0]).toEqual({ public_read: false, service_insert: false })
      const digest = '0'.repeat(64)
      const admin = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
      const approvalId = '44444444-4444-4444-8444-444444444444'
      const issuedId = '55555555-5555-4555-8555-555555555555'
      await db.query(`insert into public.sms_consent_invitation_approvals
        (approval_id,contact_submission_id,outreach_queue_id,approved_by,approved_at,expires_at,
         channel,invitation_message,message_version_digest,original_message_digest,
         recipient_identity_digest,rights_basis_digest,suppression_receipt_digest,
         suppression_checked_at,suppression_clear)
        values ($1,1,$2,$3,'2026-12-03T12:00:00Z','2026-12-04T12:00:00Z',
          'manual_social','Synthetic invitation',$4,$4,$4,$4,$4,'2026-12-03T12:00:00Z',true)`,
        [approvalId,queue,admin,digest])
      const row = { invitation_id: issuedId, token_digest: 'a'.repeat(64),
        contact_key: '66666666-6666-4666-8666-666666666666', idempotency_key: '77777777-7777-4777-8777-777777777777',
        contact_submission_id: 1, outreach_queue_id: queue, disclosure_version: 'v1',
        message_version_digest: digest, original_message_digest: digest, rights_basis_digest: digest,
        suppression_checked_at: '2026-12-03T12:00:00Z', expires_at: '2026-12-04T12:00:00Z' }
      const issue = (value: typeof row) => db.query<{ accepted: boolean }>(
        'select public.sms_issue_approved_invitation($1,$2,$3,$4::jsonb) as accepted',
        [approvalId,admin,'2026-12-03T12:01:00Z',JSON.stringify(value)])
      await db.query(`insert into public.contact_communications values (1,'suppressed')`)
      expect((await issue(row)).rows[0]).toEqual({ accepted: false })
      await db.query(`delete from public.contact_communications where contact_submission_id = 1`)
      expect((await issue(row)).rows[0]).toEqual({ accepted: true })
      expect((await issue({ ...row, invitation_id: '88888888-8888-4888-8888-888888888888' })).rows[0]).toEqual({ accepted: false })
      const state = await db.query<{ receipt_count: number; claimed_id: string }>(`select
        (select count(*)::int from public.sms_consent_invitation_receipts) as receipt_count,
        issued_invitation_id as claimed_id from public.sms_consent_invitation_approvals where approval_id = $1`,[approvalId])
      expect(state.rows[0]).toEqual({ receipt_count: 1, claimed_id: issuedId })
      await expect(db.query(`update public.sms_consent_invitation_approvals
        set invitation_message = 'Changed after approval' where approval_id = $1`,[approvalId])).rejects.toThrow()
    } finally { await db.close() }
  })
})
