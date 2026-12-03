import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvitationRow } from './sms-consent-invitation-activation'

const mocks = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('./supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { loadCurrentRealRecipient } from './sms-consent-real-contact-redemption'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const now = '2026-12-03T20:00:00.000Z'
const queueId = '11111111-1111-4111-8111-111111111111'
const invitationId = '22222222-2222-4222-8222-222222222222'
const adminId = '33333333-3333-4333-8333-333333333333'
const message = 'Synthetic reviewed message'
const invitationMessage = 'Synthetic invitation'
const row: InvitationRow = {
  invitation_id: invitationId, token_digest: hash('A'.repeat(43)), contact_key: '44444444-4444-4444-8444-444444444444',
  idempotency_key: '55555555-5555-4555-8555-555555555555', contact_submission_id: 42,
  record_kind: 'outreach_queue', outreach_queue_id: queueId, channel: 'manual_social',
  disclosure_version: 'amadutown-sms-opt-in-2026-12-02-v1', message_version_digest: hash(invitationMessage),
  original_message_digest: hash(message), rights_basis_digest: hash('synthetic rights'),
  suppression_checked_at: '2026-12-03T19:00:00.000Z', created_at: '2026-12-03T19:30:00.000Z',
  expires_at: '2026-12-04T20:00:00.000Z', approved_by: adminId,
  approved_at: '2026-12-03T19:30:00.000Z', issued_at: '2026-12-03T19:30:00.000Z',
  redeemed_at: null, revoked_at: null, send_eligible: false, provider_calls_enabled: false,
}
const records = () => ({
  sms_consent_invitation_approvals: { issued_invitation_id: invitationId, contact_submission_id: 42,
    outreach_queue_id: queueId, approved_by: adminId, channel: 'manual_social',
    message_version_digest: hash(invitationMessage), original_message_digest: hash(message),
    rights_basis_digest: hash('synthetic rights'), suppression_checked_at: row.suppression_checked_at,
    suppression_clear: true, approved_at: row.approved_at, expires_at: row.expires_at,
    invitation_message: invitationMessage, revoked_at: null, recipient_identity_digest: hash('42:synthetic recipient:synthetic@example.test') },
  contact_submissions: { id: 42, name: 'Synthetic Recipient', email: 'synthetic@example.test',
    outreach_status: 'not_contacted', qualification_status: 'qualified', do_not_contact: false,
    removed_at: null, is_test_data: false },
  outreach_queue: { id: queueId, contact_submission_id: 42, status: 'approved', body: message, is_test_data: false },
  sms_outreach_dispositions: { outreach_queue_id: queueId, contact_submission_id: 42,
    disposition: 'canonical', review_channel: 'manual_social', rollback_owner: 'Vambah Sillah' },
  contact_communications: [] as Array<{ status: string }>,
})

function mockReads(data: ReturnType<typeof records>) {
  mocks.from.mockImplementation((table: keyof typeof data) => {
    let selection = ''
    return {
      select(value: string) { selection = value; return this },
      eq() { return this }, in() { return this },
      async maybeSingle() {
        const value = table === 'contact_submissions' && selection === 'email'
          ? { email: data.contact_submissions.email } : data[table]
        return { data: value, error: null }
      },
      async limit() {
        return { data: table === 'contact_submissions' ? [{ id: data.contact_submissions.id }]
          : data.contact_communications, error: null }
      },
    }
  })
}

describe('real recipient binding recheck', () => {
  beforeEach(() => vi.clearAllMocks())

  it('loads only the exact approved current recipient without send authority', async () => {
    mockReads(records())
    expect(await loadCurrentRealRecipient(row, now)).toMatchObject({
      record: { contactId: 42, outreachQueueId: queueId, manualSocialAuthority: true }, originalMessage: message,
    })
  })

  it('fails closed for recipient mismatch, revocation, suppression, and provider activation drift', async () => {
    const mismatched = records(); mismatched.contact_submissions.email = 'other@example.test'
    mockReads(mismatched)
    expect(await loadCurrentRealRecipient(row, now)).toBeNull()
    const revoked = records(); revoked.sms_consent_invitation_approvals.revoked_at = now as never
    mockReads(revoked)
    expect(await loadCurrentRealRecipient(row, now)).toBeNull()
    const suppressed = records(); suppressed.contact_communications.push({ status: 'suppressed' })
    mockReads(suppressed)
    expect(await loadCurrentRealRecipient(row, now)).toBeNull()
    expect(await loadCurrentRealRecipient({ ...row, provider_calls_enabled: true as never }, now)).toBeNull()
  })
})
