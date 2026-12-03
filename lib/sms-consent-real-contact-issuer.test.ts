import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { assessRealContactIssuer } from './sms-consent-real-contact-issuer'

vi.mock('server-only', () => ({}))
vi.mock('./supabase', () => ({ supabaseAdmin: null }))

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const adminId = '11111111-1111-4111-8111-111111111111'
const queueId = '22222222-2222-4222-8222-222222222222'
const now = '2026-12-03T12:00:00.000Z'
const message = `Hi Kyle, are you still exploring ways to improve security and functionality at Monomoy?

I appreciated how grounded our earlier conversation was in the operating problem. I recently came across a finance firm that cut audit cycle time by 50% and improved anomaly detection accuracy by 30% through AI.

Would a 10-minute comparison be useful this week?

If text is easier for future follow-ups, you can choose that here: [secure AmaduTown SMS opt-in link]. Totally optional.`
const contact = { id: 1, name: 'Review recipient A', email: 'synthetic@example.test', outreach_status: 'not_contacted', qualification_status: 'qualified', do_not_contact: false, removed_at: null, is_test_data: false }
const queue = { id: queueId, contact_submission_id: 1, status: 'approved', body: 'Synthetic original review copy', is_test_data: false }
const disposition = { outreach_queue_id: queueId, contact_submission_id: 1, disposition: 'canonical', review_channel: 'manual_social', rollback_owner: 'Vambah Sillah' }
const approval = { approval_id: '33333333-3333-4333-8333-333333333333', contact_submission_id: 1, outreach_queue_id: queueId,
  approved_by: adminId, approved_at: now, expires_at: '2026-12-04T12:00:00.000Z', revoked_at: null,
  channel: 'manual_social', invitation_message: message, message_version_digest: hash(message), original_message_digest: hash(queue.body),
  recipient_identity_digest: hash(`${contact.id}:${contact.name.toLowerCase()}:${contact.email}`), rights_basis_digest: hash('synthetic rights receipt'),
  suppression_receipt_digest: hash('synthetic suppression receipt'), suppression_checked_at: now, suppression_clear: true,
  issued_invitation_id: null }
const base = { adminId, now, approval, contact, queue, disposition, duplicateIdentity: false, suppressionBlocked: false }

describe('real-contact issuer gate with synthetic records', () => {
  it('accepts only the exact canonical, approved, current review binding', () => {
    expect(assessRealContactIssuer(base)).toMatchObject({ ok: true, record: { manualSocialAuthority: true, suppressionClear: true, outreachQueueId: queueId } })
  })
  it.each([
    ['wrong admin', { adminId: '44444444-4444-4444-8444-444444444444' }],
    ['superseded', { disposition: { ...disposition, disposition: 'superseded' } }],
    ['wrong channel', { disposition: { ...disposition, review_channel: null } }],
    ['wrong rollback owner', { disposition: { ...disposition, rollback_owner: 'Unknown' } }],
    ['identity drift', { contact: { ...contact, email: 'changed@example.test' } }],
    ['duplicate identity', { duplicateIdentity: true }],
    ['suppression', { suppressionBlocked: true }],
    ['stale suppression', { approval: { ...approval, suppression_checked_at: '2026-12-01T12:00:00.000Z' } }],
    ['message drift', { queue: { ...queue, body: 'Edited after approval' } }],
    ['invitation drift', { approval: { ...approval, invitation_message: 'Edited after approval' } }],
    ['reused approval', { approval: { ...approval, issued_invitation_id: queueId } }],
    ['expired approval', { now: '2026-12-05T12:00:00.000Z' }],
    ['revoked approval', { approval: { ...approval, revoked_at: now } }],
    ['test data', { contact: { ...contact, is_test_data: true } }],
  ])('blocks %s', (_label, change) => {
    expect(assessRealContactIssuer({ ...base, ...change })).toMatchObject({ ok: false })
  })
})
