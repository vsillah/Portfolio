import { createHash, timingSafeEqual } from 'node:crypto'
import { SMS_OPT_IN_DISCLOSURE_VERSION, SMS_OPT_IN_PROGRAM, type SmsOptInState } from './sms-opt-in-verification'

export type CurrentOutreachRecord = {
  contactId: number
  contactName: string
  outreachStatus: string | null
  qualificationStatus: string | null
  isTestData: boolean
  doNotContact: boolean
  removed: boolean
  identityConfirmed: boolean
  duplicateIdentity: boolean
  recordKind: 'contact_plan' | 'outreach_queue'
  outreachQueueId: string | null
  queueStatus: string | null
  originalMessageDigest: string | null
  reviewedEmailChannel: boolean
  manualSocialAuthority: boolean
  rightsBasisDigest: string | null
  suppressionClear: boolean | null
  suppressionCheckedAt: string | null
}

export type ConsentEvidenceProjection = {
  contactId: number
  contactKeyMatches: boolean
  state: SmsOptInState | 'pending_verification'
  verifiedAt: string | null
  expiresAt: string | null
  phoneControlVerified: boolean
  numberOwnershipCurrent: boolean
  disclosureVersion: string
  program: string
  suppressionClear: boolean
  suppressionCheckedAt: string | null
}

export type InvitationReceiptProjection = {
  invitationId: string
  contactId: number
  recordKind: CurrentOutreachRecord['recordKind']
  outreachQueueId: string | null
  channel: 'reviewed_email' | 'manual_social'
  disclosureVersion: string
  messageVersionDigest: string
  originalMessageDigest: string
  rightsBasisDigest: string
  tokenDigest: string // Server only. Never include in a client projection.
  createdAt: string
  expiresAt: string
  revokedAt: string | null
  redeemedAt: string | null
  issuedAt: string | null
}

export type ConsentReviewState =
  | 'verified_current' | 'pending_verification' | 'not_invited' | 'expired'
  | 'revoked' | 'suppressed' | 'identity_phone_unresolved' | 'ineligible'

const ACTIVE_OUTREACH = new Set(['new', 'not_contacted', 'draft', 'pending', 'approved', 'contacted', 'sequence_active', 'no_response', 'in_conversation', 'replied'])
const REVIEWABLE_QUEUE = new Set(['draft', 'approved', 'sent', 'replied'])
const TERMINAL_QUALIFICATION = new Set(['invalid', 'duplicate', 'cancelled', 'completed', 'unqualified'])
const MAX_CONSENT_AGE_MS = 90 * 24 * 60 * 60_000
const MAX_SUPPRESSION_AGE_MS = 24 * 60 * 60_000
const MAX_INVITATION_MS = 7 * 24 * 60 * 60_000

const validDate = (value: string | null) => value !== null && Number.isFinite(Date.parse(value))
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const hexDigest = (value: string | null): value is string => Boolean(value && /^[a-f0-9]{64}$/.test(value))

export function isCurrentReachOut(record: CurrentOutreachRecord): boolean {
  if (!Number.isSafeInteger(record.contactId) || record.contactId <= 0 || record.isTestData || record.doNotContact || record.removed || record.duplicateIdentity || !record.identityConfirmed) return false
  if (!ACTIVE_OUTREACH.has(record.outreachStatus?.toLowerCase() ?? '')) return false
  if (TERMINAL_QUALIFICATION.has(record.qualificationStatus?.toLowerCase() ?? '')) return false
  if (record.recordKind === 'outreach_queue') return Boolean(record.outreachQueueId && REVIEWABLE_QUEUE.has(record.queueStatus?.toLowerCase() ?? ''))
  return record.outreachQueueId === null && record.queueStatus === null
}

function currentSuppression(record: CurrentOutreachRecord, evidence: ConsentEvidenceProjection | null, now: number): boolean {
  const checkedAt = evidence?.suppressionCheckedAt ?? record.suppressionCheckedAt
  return Boolean(record.suppressionClear && evidence?.suppressionClear !== false && validDate(checkedAt) && Date.parse(checkedAt!) <= now && now - Date.parse(checkedAt!) <= MAX_SUPPRESSION_AGE_MS)
}

export function projectConsentState(record: CurrentOutreachRecord, evidence: ConsentEvidenceProjection | null, nowIso: string): { state: ConsentReviewState; blocker: string; nextAction: string; smsSendEligible: false } {
  const now = Date.parse(nowIso)
  if (record.doNotContact || evidence?.state === 'suppressed' || record.suppressionClear === false || (evidence && !evidence.suppressionClear)) return { state: 'suppressed', blocker: 'Suppression takes precedence.', nextAction: 'Keep SMS and invitations closed; review the suppression receipt.', smsSendEligible: false }
  if (!Number.isFinite(now) || !isCurrentReachOut(record)) return { state: 'ineligible', blocker: 'Outreach record is not current and reviewable.', nextAction: 'Resolve the underlying record before any invitation review.', smsSendEligible: false }
  if (evidence?.state === 'revoked') return { state: 'revoked', blocker: 'Consent was revoked.', nextAction: 'Keep SMS closed; a prior receipt cannot be reused.', smsSendEligible: false }
  if (evidence?.state === 'expired') return { state: 'expired', blocker: 'Consent expired.', nextAction: 'Review a new disclosure only after current suppression clearance.', smsSendEligible: false }
  if (evidence?.state === 'number_reassigned' || evidence?.state === 'ownership_invalidated' || (evidence && (!evidence.contactKeyMatches || !evidence.numberOwnershipCurrent))) return { state: 'identity_phone_unresolved', blocker: 'Phone control or recipient binding is unresolved.', nextAction: 'Resolve identity and phone ownership through a trusted verification path.', smsSendEligible: false }
  if (!currentSuppression(record, evidence, now)) return { state: 'ineligible', blocker: 'Current suppression clearance is missing.', nextAction: 'Refresh suppression evidence before invitation review.', smsSendEligible: false }
  if (evidence?.state === 'pending_evidence' || evidence?.state === 'phone_control_challenge_pending' || evidence?.state === 'pending_verification') return { state: 'pending_verification', blocker: 'An opt-in or phone-control receipt is pending.', nextAction: 'Wait for trusted verification; do not treat a checkbox as authority.', smsSendEligible: false }
  if (evidence && !evidence.phoneControlVerified) return { state: 'identity_phone_unresolved', blocker: 'Phone control or recipient binding is unresolved.', nextAction: 'Resolve identity and phone ownership through a trusted verification path.', smsSendEligible: false }
  if (evidence?.state === 'verified_opt_in') {
    if (!validDate(evidence.verifiedAt) || !validDate(evidence.expiresAt) || Date.parse(evidence.verifiedAt!) > now || now - Date.parse(evidence.verifiedAt!) > MAX_CONSENT_AGE_MS || Date.parse(evidence.expiresAt!) <= now) return { state: 'expired', blocker: 'Verified evidence is stale or expired.', nextAction: 'Capture a new current disclosure and verification receipt.', smsSendEligible: false }
    if (evidence.disclosureVersion !== SMS_OPT_IN_DISCLOSURE_VERSION || evidence.program !== SMS_OPT_IN_PROGRAM) return { state: 'expired', blocker: 'Consent scope or disclosure changed.', nextAction: 'Review the current AmaduTown disclosure and repeat verification.', smsSendEligible: false }
    if (!currentSuppression(record, evidence, now)) return { state: 'suppressed', blocker: 'Current suppression clearance is missing.', nextAction: 'Refresh suppression evidence before any review.', smsSendEligible: false }
    return { state: 'verified_current', blocker: 'Provider readiness and exact Human send approval remain closed.', nextAction: 'Review the separate SMS recipient gate.', smsSendEligible: false }
  }
  if (evidence) return { state: 'pending_verification', blocker: 'An opt-in or phone-control receipt is pending.', nextAction: 'Wait for trusted verification; do not treat a checkbox as authority.', smsSendEligible: false }
  return { state: 'not_invited', blocker: 'No verified SMS authority is bound to this record.', nextAction: 'Review an optional permission invitation on an already authorized channel.', smsSendEligible: false }
}

export function prepareConsentInvitation(args: {
  record: CurrentOutreachRecord
  evidence: ConsentEvidenceProjection | null
  receipt: InvitationReceiptProjection | null
  channel: 'reviewed_email' | 'manual_social'
  now: string
  originalMessage: string | null
}) {
  const { record, receipt, channel } = args
  const state = projectConsentState(record, args.evidence, args.now)
  const blockers: string[] = []
  if (!isCurrentReachOut(record)) blockers.push('record_ineligible')
  if (state.state === 'verified_current') blockers.push('already_verified')
  if (['suppressed', 'revoked', 'identity_phone_unresolved', 'ineligible'].includes(state.state)) blockers.push('consent_or_identity_blocked')
  if (!currentSuppression(record, args.evidence, Date.parse(args.now))) blockers.push('suppression_not_current')
  if (channel === 'reviewed_email' && !record.reviewedEmailChannel) blockers.push('email_channel_unapproved')
  if (channel === 'manual_social' && !record.manualSocialAuthority) blockers.push('manual_social_unapproved')
  if (!hexDigest(record.rightsBasisDigest)) blockers.push('rights_basis_missing')
  if (!hexDigest(record.originalMessageDigest) || args.originalMessage === null || digest(args.originalMessage) !== record.originalMessageDigest) blockers.push('original_message_mismatch')
  const now = Date.parse(args.now)
  if (!receipt || !/^[a-f0-9-]{36}$/i.test(receipt.invitationId) || !hexDigest(receipt.tokenDigest) || !hexDigest(receipt.messageVersionDigest)) blockers.push('secure_link_not_issued')
  else {
    if (receipt.contactId !== record.contactId || receipt.recordKind !== record.recordKind || receipt.outreachQueueId !== record.outreachQueueId) blockers.push('recipient_or_record_mismatch')
    if (receipt.channel !== channel || receipt.disclosureVersion !== SMS_OPT_IN_DISCLOSURE_VERSION || receipt.originalMessageDigest !== record.originalMessageDigest || receipt.rightsBasisDigest !== record.rightsBasisDigest) blockers.push('version_or_authority_mismatch')
    if (!validDate(receipt.createdAt) || !validDate(receipt.expiresAt) || !Number.isFinite(now) || Date.parse(receipt.createdAt) > now || Date.parse(receipt.expiresAt) <= now || Date.parse(receipt.expiresAt) - Date.parse(receipt.createdAt) > MAX_INVITATION_MS) blockers.push('link_expired')
    if (receipt.revokedAt || receipt.redeemedAt) blockers.push('link_revoked_or_used')
    if (!receipt.issuedAt) blockers.push('invitation_not_issued')
  }
  return {
    contactId: record.contactId,
    recordKind: record.recordKind,
    outreachQueueId: record.outreachQueueId,
    consentState: state.state,
    channel,
    disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION,
    destinationPath: '/sms-opt-in' as const,
    optional: true as const,
    originalMessageUnchanged: !blockers.includes('original_message_mismatch'),
    reviewOnly: true as const,
    invitationReady: false as const, // Issuance is deliberately absent in this round.
    smsSendEligible: false as const,
    providerCallsEnabled: false as const,
    blockers: [...new Set(blockers)],
    rollback: 'Discard the local preview; no outreach message or invitation was changed.',
  }
}

/** Constant-time comparison for a future server-only redemption adapter. */
export function matchesInvitationToken(rawToken: string, storedDigest: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(storedDigest) || rawToken.length < 32 || rawToken.length > 256) return false
  const actual = Buffer.from(digest(rawToken), 'hex')
  const expected = Buffer.from(storedDigest, 'hex')
  return timingSafeEqual(actual, expected)
}

export function buildConsentOutreachCohort(records: CurrentOutreachRecord[], evidenceByContact: Map<number, ConsentEvidenceProjection>, now: string) {
  const active = records.filter(isCurrentReachOut)
  const byContact = new Map<number, CurrentOutreachRecord[]>()
  for (const record of active) byContact.set(record.contactId, [...(byContact.get(record.contactId) ?? []), record])
  const rows = active.map((record) => {
    const ambiguous = (byContact.get(record.contactId)?.length ?? 0) > 1 && record.recordKind === 'contact_plan'
    const projection = ambiguous
      ? { state: 'ineligible' as const, blocker: 'Multiple current outreach records require exact selection.', nextAction: 'Select one reviewed outreach record.', smsSendEligible: false as const }
      : projectConsentState(record, evidenceByContact.get(record.contactId) ?? null, now)
    return { contactId: record.contactId, contactName: record.contactName, recordKind: record.recordKind, outreachQueueId: record.outreachQueueId, ...projection }
  }).sort((a, b) => a.contactId - b.contactId || (a.outreachQueueId ?? '').localeCompare(b.outreachQueueId ?? ''))
  const counts = Object.fromEntries(['verified_current', 'pending_verification', 'not_invited', 'expired', 'revoked', 'suppressed', 'identity_phone_unresolved', 'ineligible'].map(state => [state, rows.filter(row => row.state === state).length])) as Record<ConsentReviewState, number>
  return { version: 'sms-consent-current-outreach/v1' as const, total: rows.length, counts, rows, executionBoundary: { readOnly: true as const, providerCalls: 0 as const, sends: 0 as const, productionWrites: 0 as const } }
}
