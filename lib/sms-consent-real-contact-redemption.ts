import 'server-only'
import { createHash } from 'node:crypto'
import { supabaseAdmin } from './supabase'
import { redeemConsentInvitation, type InvitationRow } from './sms-consent-invitation-activation'
import { smsConsentInvitationRepository } from './sms-consent-invitation-repository'
import type { CurrentOutreachRecord } from './sms-consent-outreach'

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const blocked = { ok: false as const, state: 'blocked' as const, reason: 'invitation_unavailable', providerCalls: 0 as const, sends: 0 as const }

/** Trusted record reads stay on the server; the browser supplies no recipient ID. */
export async function loadCurrentRealRecipient(row: InvitationRow, now: string): Promise<{ record: CurrentOutreachRecord; originalMessage: string } | null> {
  const db = supabaseAdmin
  if (!db || row.record_kind !== 'outreach_queue' || row.channel !== 'manual_social' || !row.outreach_queue_id ||
      row.send_eligible !== false || row.provider_calls_enabled !== false) return null
  const { data: approval, error: approvalError } = await db.from('sms_consent_invitation_approvals')
    .select('*').eq('issued_invitation_id', row.invitation_id).maybeSingle()
  if (approvalError || !approval || approval.revoked_at || approval.issued_invitation_id !== row.invitation_id ||
      approval.contact_submission_id !== row.contact_submission_id || approval.outreach_queue_id !== row.outreach_queue_id ||
      approval.approved_by !== row.approved_by || approval.channel !== row.channel ||
      approval.message_version_digest !== row.message_version_digest ||
      approval.original_message_digest !== row.original_message_digest ||
      approval.rights_basis_digest !== row.rights_basis_digest || !approval.suppression_clear ||
      Date.parse(approval.approved_at) > Date.parse(now) || Date.parse(approval.expires_at) <= Date.parse(now) ||
      digest(approval.invitation_message) !== row.message_version_digest) return null
  const [contact, queue, disposition, duplicates, communications] = await Promise.all([
    db.from('contact_submissions').select('id,name,email,outreach_status,qualification_status,do_not_contact,removed_at,is_test_data').eq('id', row.contact_submission_id).maybeSingle(),
    db.from('outreach_queue').select('id,contact_submission_id,status,body,is_test_data').eq('id', row.outreach_queue_id).maybeSingle(),
    db.from('sms_outreach_dispositions').select('outreach_queue_id,contact_submission_id,disposition,review_channel,rollback_owner').eq('outreach_queue_id', row.outreach_queue_id).maybeSingle(),
    db.from('contact_submissions').select('id').eq('email', (await db.from('contact_submissions').select('email').eq('id', row.contact_submission_id).maybeSingle()).data?.email ?? '').limit(2),
    db.from('contact_communications').select('status').eq('contact_submission_id', row.contact_submission_id).in('status', ['unsubscribed','opted_out','suppressed','do_not_contact']).limit(1),
  ])
  if (contact.error || queue.error || disposition.error || duplicates.error || communications.error ||
      !contact.data || !queue.data || !disposition.data || communications.data?.length || duplicates.data?.length !== 1) return null
  const c = contact.data, q = queue.data, d = disposition.data
  if (c.id !== row.contact_submission_id || q.id !== row.outreach_queue_id || q.contact_submission_id !== c.id ||
      d.outreach_queue_id !== q.id || d.contact_submission_id !== c.id || d.disposition !== 'canonical' ||
      d.review_channel !== 'manual_social' || d.rollback_owner !== 'Vambah Sillah' ||
      c.is_test_data || q.is_test_data || c.do_not_contact || c.removed_at ||
      digest(`${c.id}:${c.name.trim().toLowerCase()}:${c.email.trim().toLowerCase()}`) !== approval.recipient_identity_digest ||
      digest(q.body) !== row.original_message_digest ||
      approval.suppression_checked_at !== row.suppression_checked_at) return null
  return { record: {
    contactId: c.id, contactName: c.name, outreachStatus: c.outreach_status,
    qualificationStatus: c.qualification_status, isTestData: false, doNotContact: false,
    removed: false, identityConfirmed: true, duplicateIdentity: false,
    recordKind: 'outreach_queue', outreachQueueId: q.id, queueStatus: q.status,
    originalMessageDigest: row.original_message_digest, reviewedEmailChannel: false,
    manualSocialAuthority: true, rightsBasisDigest: row.rights_basis_digest,
    suppressionClear: true, suppressionCheckedAt: row.suppression_checked_at,
  }, originalMessage: q.body }
}

export async function redeemApprovedRealContactInvitation(input: {
  token: string; phone: string; ownershipAttested: boolean; consentSelected: boolean; disclosureVersion: string
}) {
  const key = process.env.WARM_SMS_PHONE_HMAC_KEY
  if (!supabaseAdmin || !key || Buffer.byteLength(key) < 32) return blocked
  try {
    const result = await redeemConsentInvitation(smsConsentInvitationRepository, {
      ...input, now: new Date().toISOString(), fingerprintKey: Buffer.from(key),
    }, {
      currentRecord: row => loadCurrentRealRecipient(row, new Date().toISOString()),
      suppressionClear: async (phoneFingerprint, row) => {
        const db = supabaseAdmin
        if (!db) return false
        const [phone, contact] = await Promise.all([
          db.from('warm_sms_phone_suppressions').select('phone_fingerprint').eq('phone_fingerprint', phoneFingerprint).limit(1),
          db.from('contact_communications').select('status').eq('contact_submission_id', row.contact_submission_id)
            .in('status', ['unsubscribed','opted_out','suppressed','do_not_contact']).limit(1),
        ])
        return !phone.error && !contact.error && !phone.data?.length && !contact.data?.length
      },
    })
    return result.ok ? result : blocked
  } catch { return blocked }
}
