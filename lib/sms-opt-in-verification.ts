import { createHash, createHmac } from 'node:crypto'
import { normalizeSmsPhone } from './contact-sms-consent'
import { WEBSITE_COMPANY_NAME } from './website-brand'

export const SMS_OPT_IN_PROGRAM = 'low-volume marketing and customer-care texts about business and technology consulting and AI automation services'
export const SMS_OPT_IN_DISCLOSURE_VERSION = 'amadutown-sms-opt-in-2026-12-02-v1'
export const SMS_OPT_IN_DISCLOSURE = `I agree to receive ${SMS_OPT_IN_PROGRAM}, including automated messages, from ${WEBSITE_COMPANY_NAME} at the number I provide. Message frequency varies. Message and data rates may apply. Consent is not required to purchase. Reply STOP to opt out or HELP for help. Mobile information is not sold or shared for third-party promotional purposes.`
export const SMS_OPT_IN_PRIVACY_PATH = '/legal/privacy'
export const SMS_OPT_IN_TERMS_PATH = '/legal/terms#sms'

export type SmsOptInState =
  | 'pending_evidence'
  | 'phone_control_challenge_pending'
  | 'verified_opt_in'
  | 'revoked'
  | 'expired'
  | 'number_reassigned'
  | 'ownership_invalidated'
  | 'suppressed'

export type SmsOptInBlocker =
  | 'unchecked_consent'
  | 'incomplete_disclosure'
  | 'invalid_number'
  | 'ownership_ambiguous'
  | 'invalid_contact'
  | 'invalid_capture_source'
  | 'invalid_capture_time'
  | 'invalid_evidence_identity'

export type SmsOptInCapture = {
  contactKey: string
  submittedPhone: string
  consentChecked: boolean
  ownershipAttested: boolean
  disclosureVersion: string
  sourceRoute: string
  capturedAt: string
  evidenceId: string
  idempotencyKey: string
}

export type SmsOptInEvidence = {
  evidenceId: string
  idempotencyKey: string
  contactKey: string
  normalizedPhone: string // Server-only; never return this record from a public route.
  phoneFingerprint: string
  program: typeof SMS_OPT_IN_PROGRAM
  disclosureVersion: typeof SMS_OPT_IN_DISCLOSURE_VERSION
  disclosureText: typeof SMS_OPT_IN_DISCLOSURE
  sourceRoute: '/sms-opt-in'
  capturedAt: string
  state: 'pending_evidence'
  sendEligible: false
}

const opaqueId = (value: string) => /^[a-f0-9-]{32,64}$/i.test(value)
const timestamp = (value: string) => Number.isFinite(Date.parse(value))

export function prepareSmsOptInEvidence(input: SmsOptInCapture, now: string, fingerprintKey: Uint8Array):
  | { ok: true; evidence: SmsOptInEvidence }
  | { ok: false; blockers: SmsOptInBlocker[] } {
  const blockers: SmsOptInBlocker[] = []
  if (!input.consentChecked) blockers.push('unchecked_consent')
  if (input.disclosureVersion !== SMS_OPT_IN_DISCLOSURE_VERSION) blockers.push('incomplete_disclosure')
  const normalizedPhone = normalizeSmsPhone(input.submittedPhone)
  if (!normalizedPhone) blockers.push('invalid_number')
  if (!input.ownershipAttested) blockers.push('ownership_ambiguous')
  if (!opaqueId(input.contactKey)) blockers.push('invalid_contact')
  if (input.sourceRoute !== '/sms-opt-in') blockers.push('invalid_capture_source')
  if (!timestamp(input.capturedAt) || !timestamp(now) || Math.abs(Date.parse(now) - Date.parse(input.capturedAt)) > 5 * 60_000) blockers.push('invalid_capture_time')
  if (!opaqueId(input.evidenceId) || !opaqueId(input.idempotencyKey)) blockers.push('invalid_evidence_identity')
  if (fingerprintKey.byteLength < 32) blockers.push('invalid_evidence_identity')
  if (blockers.length || !normalizedPhone) return { ok: false, blockers }
  return { ok: true, evidence: {
    evidenceId: input.evidenceId,
    idempotencyKey: input.idempotencyKey,
    contactKey: input.contactKey,
    normalizedPhone,
    phoneFingerprint: createHmac('sha256', fingerprintKey).update(normalizedPhone).digest('hex'),
    program: SMS_OPT_IN_PROGRAM,
    disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION,
    disclosureText: SMS_OPT_IN_DISCLOSURE,
    sourceRoute: '/sms-opt-in',
    capturedAt: input.capturedAt,
    state: 'pending_evidence',
    sendEligible: false,
  } }
}

export type SmsPhoneChallenge = {
  challengeId: string
  requestIdempotencyKey: string
  evidenceId: string
  contactKey: string
  phoneFingerprint: string
  program: string
  disclosureVersion: string
  issuedAt: string
  expiresAt: string
  retryCount: number
  maxRetries: number
  consumedAt: string | null
  state: 'phone_control_challenge_pending'
}

export function prepareSmsPhoneChallenge(input: {
  evidence: SmsOptInEvidence
  challengeId: string
  requestIdempotencyKey: string
  issuedAt: string
  expiresAt: string
  retryCount: number
  maxRetries: number
  existingIdempotencyKey: string | null
}, now: string):
  | { ok: true; challenge: SmsPhoneChallenge; providerCallsEnabled: false }
  | { ok: false; blockers: Array<'invalid_challenge' | 'challenge_expired' | 'retry_limit_reached' | 'duplicate_request'> } {
  const blockers: Array<'invalid_challenge' | 'challenge_expired' | 'retry_limit_reached' | 'duplicate_request'> = []
  if (!opaqueId(input.challengeId) || !opaqueId(input.requestIdempotencyKey) || !timestamp(input.issuedAt) || !timestamp(input.expiresAt) || !timestamp(now)) blockers.push('invalid_challenge')
  else if (Date.parse(input.issuedAt) > Date.parse(now) || Date.parse(input.expiresAt) <= Date.parse(now) || Date.parse(input.expiresAt) - Date.parse(input.issuedAt) > 10 * 60_000) blockers.push('challenge_expired')
  if (!Number.isInteger(input.retryCount) || input.retryCount < 0 || !Number.isInteger(input.maxRetries) || input.maxRetries < 1 || input.maxRetries > 5 || input.retryCount >= input.maxRetries) blockers.push('retry_limit_reached')
  if (input.existingIdempotencyKey === input.requestIdempotencyKey) blockers.push('duplicate_request')
  if (blockers.length) return { ok: false, blockers }
  return { ok: true, providerCallsEnabled: false, challenge: {
    challengeId: input.challengeId,
    requestIdempotencyKey: input.requestIdempotencyKey,
    evidenceId: input.evidence.evidenceId,
    contactKey: input.evidence.contactKey,
    phoneFingerprint: input.evidence.phoneFingerprint,
    program: input.evidence.program,
    disclosureVersion: input.evidence.disclosureVersion,
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
    retryCount: input.retryCount,
    maxRetries: input.maxRetries,
    consumedAt: null,
    state: 'phone_control_challenge_pending',
  } }
}

export type SmsChallengeConfirmation = {
  challengeId: string
  evidenceId: string
  contactKey: string
  phoneFingerprint: string
  program: string
  disclosureVersion: string
  confirmedAt: string
  trustedProofVerified: boolean // Only a future server-side trusted adapter may set this.
  response: 'YES' | 'OTHER'
}

export type SmsVerificationBlocker =
  | 'challenge_expired'
  | 'challenge_replayed'
  | 'retry_limit_reached'
  | 'wrong_challenge'
  | 'wrong_evidence'
  | 'wrong_contact'
  | 'wrong_number'
  | 'wrong_program'
  | 'wrong_disclosure'
  | 'untrusted_proof'
  | 'suppressed'
  | 'not_affirmative'

export function assessSmsChallengeConfirmation(challenge: SmsPhoneChallenge, confirmation: SmsChallengeConfirmation, suppressionClear: boolean):
  { verified: boolean; blockers: SmsVerificationBlocker[]; receipt: null | { receiptId: string; evidenceId: string; challengeId: string; confirmedAt: string; consumedAt: string; state: 'verified_opt_in'; sendEligible: false } } {
  const blockers: SmsVerificationBlocker[] = []
  if (!suppressionClear) blockers.push('suppressed')
  if (challenge.consumedAt) blockers.push('challenge_replayed')
  if (!timestamp(confirmation.confirmedAt) || !timestamp(challenge.expiresAt) || Date.parse(confirmation.confirmedAt) > Date.parse(challenge.expiresAt) || Date.parse(confirmation.confirmedAt) < Date.parse(challenge.issuedAt)) blockers.push('challenge_expired')
  if (challenge.retryCount >= challenge.maxRetries || challenge.maxRetries < 1 || challenge.maxRetries > 5) blockers.push('retry_limit_reached')
  if (confirmation.challengeId !== challenge.challengeId) blockers.push('wrong_challenge')
  if (confirmation.evidenceId !== challenge.evidenceId) blockers.push('wrong_evidence')
  if (confirmation.contactKey !== challenge.contactKey) blockers.push('wrong_contact')
  if (confirmation.phoneFingerprint !== challenge.phoneFingerprint) blockers.push('wrong_number')
  if (confirmation.program !== challenge.program) blockers.push('wrong_program')
  if (confirmation.disclosureVersion !== challenge.disclosureVersion) blockers.push('wrong_disclosure')
  if (!confirmation.trustedProofVerified) blockers.push('untrusted_proof')
  if (confirmation.response !== 'YES') blockers.push('not_affirmative')
  if (blockers.length) return { verified: false, blockers, receipt: null }
  return { verified: true, blockers: [], receipt: {
    receiptId: createHash('sha256').update(JSON.stringify([challenge.evidenceId, challenge.challengeId])).digest('hex'),
    evidenceId: challenge.evidenceId,
    challengeId: challenge.challengeId,
    confirmedAt: confirmation.confirmedAt,
    consumedAt: confirmation.confirmedAt,
    state: 'verified_opt_in',
    sendEligible: false,
  } }
}

export function invalidateSmsOptIn(current: SmsOptInState, event: 'STOP' | 'REVOKE' | 'EXPIRE' | 'NUMBER_REASSIGNED' | 'OWNERSHIP_INVALIDATED' | 'SUPPRESSION'):
  { state: SmsOptInState; sendEligible: false } {
  const state: SmsOptInState = event === 'STOP' || event === 'REVOKE' ? 'revoked'
    : event === 'EXPIRE' ? 'expired'
      : event === 'NUMBER_REASSIGNED' ? 'number_reassigned'
        : event === 'OWNERSHIP_INVALIDATED' ? 'ownership_invalidated' : 'suppressed'
  // An invalidation is terminal for this evidence. A new attempt needs new evidence and clearance.
  if (current === 'suppressed' || event === 'SUPPRESSION') return { state: 'suppressed', sendEligible: false }
  if (current === 'revoked' || current === 'expired' || current === 'number_reassigned' || current === 'ownership_invalidated') return { state: current, sendEligible: false }
  return { state, sendEligible: false }
}
