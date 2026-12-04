import 'server-only'
import { createHash } from 'node:crypto'
import { supabaseAdmin } from './supabase'
import { issueConsentInvitation, type InvitationRepository, type InvitationRow } from './sms-consent-invitation-activation'
import type { CurrentOutreachRecord } from './sms-consent-outreach'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
const blocked = (reason: string) => ({ ok: false as const, reason })

type Approval = {
  approval_id: string; contact_submission_id: number; outreach_queue_id: string; approved_by: string
  approved_at: string; expires_at: string; revoked_at: string | null; channel: string
  invitation_message: string; message_version_digest: string; original_message_digest: string
  recipient_identity_digest: string; rights_basis_digest: string; suppression_receipt_digest: string
  suppression_checked_at: string; suppression_clear: boolean; issued_invitation_id: string | null
}

export function assessRealContactIssuer(input: {
  adminId: string; now: string; approval: Approval; contact: {
    id: number; name: string; email: string; outreach_status: string | null
    qualification_status: string | null; do_not_contact: boolean; removed_at: string | null; is_test_data: boolean
  }; queue: { id: string; contact_submission_id: number; status: string; body: string; is_test_data: boolean }
  disposition: { outreach_queue_id: string; contact_submission_id: number; disposition: string; review_channel: string | null; rollback_owner: string }
  duplicateIdentity: boolean; suppressionBlocked: boolean
}): { ok: true; record: CurrentOutreachRecord } | { ok: false; reason: string } {
  const { adminId, now, approval: a, contact: c, queue: q, disposition: d } = input
  const time = Date.parse(now)
  if (!uuid(adminId) || !Number.isFinite(time) || a.approved_by !== adminId || a.issued_invitation_id || a.revoked_at ||
      Date.parse(a.approved_at) > time || Date.parse(a.expires_at) <= time ||
      Date.parse(a.suppression_checked_at) > time || time - Date.parse(a.suppression_checked_at) > 24 * 60 * 60_000) return blocked('approval_unavailable')
  if (a.channel !== 'manual_social' || d.disposition !== 'canonical' || d.review_channel !== 'manual_social' ||
      d.rollback_owner !== 'Vambah Sillah' || d.outreach_queue_id !== q.id ||
      d.contact_submission_id !== c.id || a.outreach_queue_id !== q.id ||
      a.contact_submission_id !== c.id || q.contact_submission_id !== c.id) return blocked('canonical_or_channel_mismatch')
  if (c.is_test_data || q.is_test_data || c.do_not_contact || c.removed_at || input.duplicateIdentity || input.suppressionBlocked ||
      !a.suppression_clear || !/^[a-f0-9]{64}$/.test(a.suppression_receipt_digest)) return blocked('identity_or_suppression_blocked')
  if (hash(`${c.id}:${c.name.trim().toLowerCase()}:${c.email.trim().toLowerCase()}`) !== a.recipient_identity_digest) return blocked('recipient_identity_changed')
  if (hash(q.body) !== a.original_message_digest || hash(a.invitation_message) !== a.message_version_digest ||
      !/^[a-f0-9]{64}$/.test(a.rights_basis_digest)) return blocked('message_or_rights_changed')
  return { ok: true, record: {
    contactId: c.id, contactName: c.name, outreachStatus: c.outreach_status,
    qualificationStatus: c.qualification_status, isTestData: false, doNotContact: false,
    removed: false, identityConfirmed: true, duplicateIdentity: false,
    recordKind: 'outreach_queue', outreachQueueId: q.id, queueStatus: q.status,
    originalMessageDigest: a.original_message_digest, reviewedEmailChannel: false,
    manualSocialAuthority: true, rightsBasisDigest: a.rights_basis_digest,
    suppressionClear: true, suppressionCheckedAt: a.suppression_checked_at,
  } }
}

/** Server-owned reads only. Browser input is limited to approval and retry IDs. */
async function loadApprovedRealContactContext(input: { adminId: string; approvalId: string }) {
  if (!uuid(input.adminId) || !uuid(input.approvalId)) return blocked('invalid_request')
  const db = supabaseAdmin
  if (!db) return blocked('issuer_unavailable')
  const { data: approval, error: approvalError } = await db.from('sms_consent_invitation_approvals')
    .select('*').eq('approval_id', input.approvalId).maybeSingle()
  if (approvalError || !approval) return blocked('approval_unavailable')
  const a = approval as Approval
  const [contactResult, queueResult, dispositionResult, duplicatesResult, communicationResult] = await Promise.all([
    db.from('contact_submissions').select('id,name,email,outreach_status,qualification_status,do_not_contact,removed_at,is_test_data').eq('id', a.contact_submission_id).maybeSingle(),
    db.from('outreach_queue').select('id,contact_submission_id,status,body,is_test_data').eq('id', a.outreach_queue_id).maybeSingle(),
    db.from('sms_outreach_dispositions').select('outreach_queue_id,contact_submission_id,disposition,review_channel,rollback_owner').eq('outreach_queue_id', a.outreach_queue_id).maybeSingle(),
    db.from('contact_submissions').select('id').eq('email', (await db.from('contact_submissions').select('email').eq('id', a.contact_submission_id).maybeSingle()).data?.email ?? '').limit(2),
    db.from('contact_communications').select('status').eq('contact_submission_id', a.contact_submission_id).in('status', ['unsubscribed','opted_out','suppressed','do_not_contact']).limit(1),
  ])
  if (contactResult.error || queueResult.error || dispositionResult.error || duplicatesResult.error || communicationResult.error ||
      !contactResult.data || !queueResult.data || !dispositionResult.data) return blocked('trusted_record_unavailable')
  const now = new Date().toISOString()
  const check = assessRealContactIssuer({ adminId: input.adminId, now, approval: a,
    contact: contactResult.data, queue: queueResult.data, disposition: dispositionResult.data,
    duplicateIdentity: (duplicatesResult.data?.length ?? 0) !== 1,
    suppressionBlocked: Boolean(communicationResult.data?.length),
  })
  if (!check.ok) return check
  return { ok: true as const, approval: a, queueBody: queueResult.data.body, record: check.record, now }
}

/** Read-only admin projection. It never includes contact email or token material. */
export async function reviewApprovedRealContactInvitation(input: { adminId: string; approvalId: string }) {
  const context = await loadApprovedRealContactContext(input)
  if (!context.ok) return context
  const { approval: a, record } = context
  return { ok: true as const, approvalId: a.approval_id, contactId: record.contactId,
    contactName: record.contactName, outreachQueueId: a.outreach_queue_id,
    channel: a.channel, approvedAt: a.approved_at, expiresAt: a.expires_at,
    suppressionCheckedAt: a.suppression_checked_at,
    invitationMessage: a.invitation_message, messageVersionDigest: a.message_version_digest,
    originalMessageDigest: a.original_message_digest,
    recipientIdentityDigest: a.recipient_identity_digest,
    rightsBasisDigest: a.rights_basis_digest,
    suppressionReceiptDigest: a.suppression_receipt_digest,
    sendEligible: false as const, providerCallsEnabled: false as const }
}

export async function issueApprovedRealContactInvitation(input: { adminId: string; approvalId: string; idempotencyKey: string }) {
  if (!uuid(input.idempotencyKey)) return blocked('invalid_request')
  const context = await loadApprovedRealContactContext(input)
  if (!context.ok) return context
  const { approval: a, record, queueBody, now } = context
  const db = supabaseAdmin!
  const repo: InvitationRepository = {
    async findByIdempotency(key) {
      const { data, error } = await db.from('sms_consent_invitation_receipts').select('*').eq('idempotency_key', key).maybeSingle()
      if (error) throw new Error('Invitation lookup unavailable')
      return data as InvitationRow | null
    },
    async insertInvitation(row) {
      const { data, error } = await db.rpc('sms_issue_approved_invitation', {
        p_approval_id: a.approval_id, p_admin_id: input.adminId, p_now: now, p_row: row,
      })
      return !error && data === true
    },
    async findByDigest() { return null },
    async revoke() { return false },
    async redeemWithPendingEvidence() { return false },
  }
  return issueConsentInvitation(repo, { record, evidence: null, originalMessage: queueBody,
    channel: 'manual_social', approvedBy: input.adminId, idempotencyKey: input.idempotencyKey,
    invitationMessage: a.invitation_message, now, expiresAt: a.expires_at })
}
