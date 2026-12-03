import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto'
import { normalizeSmsPhone } from './contact-sms-consent'
import { SMS_OPT_IN_DISCLOSURE, SMS_OPT_IN_DISCLOSURE_VERSION, SMS_OPT_IN_PRIVACY_PATH, SMS_OPT_IN_PROGRAM, SMS_OPT_IN_TERMS_PATH } from './sms-opt-in-disclosure'
import { isCurrentReachOut, prepareConsentInvitation, type CurrentOutreachRecord, type ConsentEvidenceProjection } from './sms-consent-outreach'

export const invitationDigest = (value: string) => createHash('sha256').update(value).digest('hex')
export function allowsSyntheticQaRoute(url: string, environment: string | undefined): boolean {
  try {
    const parsed = new URL(url)
    return environment === 'development' && parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  } catch { return false }
}
export function isAllowedSyntheticPhone(value: string): boolean {
  return normalizeSmsPhone(value) === '+12025550123'
}
const sevenDays = 7 * 24 * 60 * 60_000
const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

export type InvitationRow = {
  invitation_id: string; token_digest: string; contact_key: string; idempotency_key: string
  contact_submission_id: number; record_kind: 'contact_plan' | 'outreach_queue'; outreach_queue_id: string | null
  channel: 'reviewed_email' | 'manual_social'; disclosure_version: string
  message_version_digest: string; original_message_digest: string; rights_basis_digest: string
  suppression_checked_at: string; created_at: string; expires_at: string
  approved_by: string; approved_at: string; issued_at: string
  redeemed_at: string | null; revoked_at: string | null; send_eligible: false; provider_calls_enabled: false
}

export type PendingEvidence = {
  evidence_id: string; idempotency_key: string; contact_key: string; normalized_phone: string; phone_fingerprint: string
  ownership_attested: true; consent_selected: true; brand_identity: 'AmaduTown Advisory Solutions, LLC'
  program: string; disclosure_version: string; disclosure_text: string; privacy_path: string; terms_path: string
  third_party_promotional_sharing: false; capture_source: '/sms-opt-in'; captured_at: string
  capture_state: 'pending_evidence'; send_eligible: false
}

export interface InvitationRepository {
  findByIdempotency(key: string): Promise<InvitationRow | null>
  insertInvitation(row: InvitationRow): Promise<boolean>
  findByDigest(digest: string): Promise<InvitationRow | null>
  revoke(id: string, now: string): Promise<boolean>
  // One database transaction claims the invitation and inserts both evidence rows.
  redeemWithPendingEvidence(id: string, tokenDigest: string, now: string, evidence: PendingEvidence, binding: {
    evidence_id: string; invitation_id: string; contact_key: string; contact_submission_id: number
    outreach_queue_id: string | null; bound_at: string; binding_source: 'trusted_opt_in_redemption'; binding_receipt_digest: string
  }): Promise<boolean>
}

export type TrustedInvitationContext = {
  record: CurrentOutreachRecord; evidence: ConsentEvidenceProjection | null
  originalMessage: string; channel: InvitationRow['channel']; approvedBy: string
  idempotencyKey: string; invitationMessage: string; now: string
  expiresAt?: string
}

/** Caller must load a trusted, exact record and suppression state server-side. */
export async function issueConsentInvitation(repo: InvitationRepository, input: TrustedInvitationContext): Promise<
  | { ok: true; oneTimeUrlFragment: string; invitationId: string; expiresAt: string; providerCalls: 0; sends: 0 }
  | { ok: false; reason: string }
> {
  if (!uuid(input.idempotencyKey) || !uuid(input.approvedBy) ||
      !input.invitationMessage.trim() || input.invitationMessage.length > 2000) return { ok: false, reason: 'invalid_approval' }
  if (input.expiresAt && (!Number.isFinite(Date.parse(input.expiresAt)) ||
      Date.parse(input.expiresAt) <= Date.parse(input.now) ||
      Date.parse(input.expiresAt) > Date.parse(input.now) + sevenDays)) return { ok: false, reason: 'approval_expired' }
  if (await repo.findByIdempotency(input.idempotencyKey)) return { ok: false, reason: 'duplicate_request' }
  const review = prepareConsentInvitation({ ...input, receipt: null })
  const blockers = review.blockers.filter(b => b !== 'secure_link_not_issued')
  if (!isCurrentReachOut(input.record) || blockers.length || !Number.isFinite(Date.parse(input.now))) return { ok: false, reason: blockers[0] ?? 'record_ineligible' }
  const token = randomBytes(32).toString('base64url')
  const invitationId = randomUUID()
  const contactKey = randomUUID()
  const expiresAt = input.expiresAt ?? new Date(Date.parse(input.now) + sevenDays).toISOString()
  const row: InvitationRow = {
    invitation_id: invitationId, token_digest: invitationDigest(token), contact_key: contactKey,
    idempotency_key: input.idempotencyKey, contact_submission_id: input.record.contactId,
    record_kind: input.record.recordKind, outreach_queue_id: input.record.outreachQueueId,
    channel: input.channel, disclosure_version: SMS_OPT_IN_DISCLOSURE_VERSION,
    message_version_digest: invitationDigest(input.invitationMessage), original_message_digest: input.record.originalMessageDigest!,
    rights_basis_digest: input.record.rightsBasisDigest!, suppression_checked_at: input.record.suppressionCheckedAt!,
    created_at: input.now, expires_at: expiresAt, approved_by: input.approvedBy,
    approved_at: input.now, issued_at: input.now, redeemed_at: null, revoked_at: null,
    send_eligible: false, provider_calls_enabled: false,
  }
  if (!(await repo.insertInvitation(row))) return { ok: false, reason: 'storage_unavailable' }
  // Fragment avoids sending the token with the initial GET. The browser must
  // remove it from history before POST and never persist it in app state.
  return { ok: true, oneTimeUrlFragment: `/sms-opt-in#invite=${token}`, invitationId, expiresAt, providerCalls: 0, sends: 0 }
}

export type RedemptionInput = {
  token: string; phone: string; ownershipAttested: boolean; consentSelected: boolean
  disclosureVersion: string; now: string; fingerprintKey: Uint8Array
}

/** A redeemed invitation creates pending evidence only. Challenge delivery is separate and disabled. */
export async function redeemConsentInvitation(repo: InvitationRepository, input: RedemptionInput, checks: {
  currentRecord: (row: InvitationRow) => Promise<{ record: CurrentOutreachRecord; originalMessage: string } | null>
  suppressionClear: (phoneFingerprint: string, row: InvitationRow) => Promise<boolean>
}): Promise<{ ok: boolean; state: 'pending_verification' | 'blocked'; reason?: string; providerCalls: 0; sends: 0 }> {
  const blocked = (reason: string) => ({ ok: false, state: 'blocked' as const, reason, providerCalls: 0 as const, sends: 0 as const })
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(input.token) || !Number.isFinite(Date.parse(input.now))) return blocked('invalid_or_expired')
  const row = await repo.findByDigest(invitationDigest(input.token))
  if (!row || row.revoked_at || row.redeemed_at || !row.issued_at ||
      !Number.isFinite(Date.parse(row.expires_at)) || Date.parse(row.expires_at) <= Date.parse(input.now) ||
      Date.parse(row.issued_at) > Date.parse(input.now)) return blocked('invalid_or_expired')
  if (row.disclosure_version !== SMS_OPT_IN_DISCLOSURE_VERSION || input.disclosureVersion !== row.disclosure_version || !input.consentSelected || !input.ownershipAttested) return blocked('consent_required')
  const normalized = normalizeSmsPhone(input.phone)
  if (!normalized || input.fingerprintKey.byteLength < 32) return blocked('invalid_number')
  const fingerprint = createHmac('sha256', input.fingerprintKey).update(normalized).digest('hex')
  const current = await checks.currentRecord(row)
  const record = current?.record
  if (!record || record.contactId !== row.contact_submission_id || record.recordKind !== row.record_kind || record.outreachQueueId !== row.outreach_queue_id || record.originalMessageDigest !== row.original_message_digest || record.rightsBasisDigest !== row.rights_basis_digest || !isCurrentReachOut(record)) return blocked('recipient_or_record_changed')
  const review = prepareConsentInvitation({ record, evidence: null, receipt: {
    invitationId: row.invitation_id, tokenDigest: row.token_digest, contactId: row.contact_submission_id,
    recordKind: row.record_kind, outreachQueueId: row.outreach_queue_id, channel: row.channel,
    disclosureVersion: row.disclosure_version, messageVersionDigest: row.message_version_digest,
    originalMessageDigest: row.original_message_digest, rightsBasisDigest: row.rights_basis_digest,
    createdAt: row.created_at, expiresAt: row.expires_at, issuedAt: row.issued_at,
    redeemedAt: row.redeemed_at, revokedAt: row.revoked_at,
  }, channel: row.channel, now: input.now, originalMessage: current?.originalMessage ?? null })
  // The original message is loaded by the trusted adapter, never from the browser.
  if (review.blockers.length ||
      Date.parse(row.suppression_checked_at) > Date.parse(row.created_at) ||
      Date.parse(row.created_at) - Date.parse(row.suppression_checked_at) > 24 * 60 * 60_000 ||
      !(await checks.suppressionClear(fingerprint, row))) return blocked('suppressed_or_authority_changed')
  const evidenceId = randomUUID()
  const evidence: PendingEvidence = {
    evidence_id: evidenceId, idempotency_key: randomUUID(), contact_key: row.contact_key,
    normalized_phone: normalized, phone_fingerprint: fingerprint, ownership_attested: true,
    consent_selected: true, brand_identity: 'AmaduTown Advisory Solutions, LLC',
    program: SMS_OPT_IN_PROGRAM, disclosure_version: SMS_OPT_IN_DISCLOSURE_VERSION,
    disclosure_text: SMS_OPT_IN_DISCLOSURE, privacy_path: SMS_OPT_IN_PRIVACY_PATH,
    terms_path: SMS_OPT_IN_TERMS_PATH, third_party_promotional_sharing: false,
    capture_source: '/sms-opt-in', captured_at: input.now, capture_state: 'pending_evidence', send_eligible: false,
  }
  const binding = {
    evidence_id: evidenceId, invitation_id: row.invitation_id, contact_key: row.contact_key,
    contact_submission_id: row.contact_submission_id, outreach_queue_id: row.outreach_queue_id,
    bound_at: input.now, binding_source: 'trusted_opt_in_redemption' as const,
    binding_receipt_digest: invitationDigest(`${row.invitation_id}:${evidenceId}:${row.contact_key}`),
  }
  if (!(await repo.redeemWithPendingEvidence(row.invitation_id, row.token_digest, input.now, evidence, binding))) return blocked('evidence_storage_failed')
  return { ok: true, state: 'pending_verification', providerCalls: 0, sends: 0 }
}

export interface PhoneControlAdapter { deliver(): Promise<never> }
export const disabledPhoneControlAdapter: PhoneControlAdapter = {
  async deliver(): Promise<never> { throw new Error('Phone-control provider execution is disabled') },
}
