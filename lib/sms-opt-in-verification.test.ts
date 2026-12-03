import { randomBytes } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import {
  SMS_OPT_IN_DISCLOSURE_VERSION,
  assessSmsChallengeConfirmation,
  invalidateSmsOptIn,
  prepareSmsOptInEvidence,
  prepareSmsPhoneChallenge,
  type SmsChallengeConfirmation,
  type SmsOptInCapture,
} from './sms-opt-in-verification'

const now = '2026-12-02T15:00:00.000Z'
const key = randomBytes(32)
const capture: SmsOptInCapture = {
  contactKey: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
  submittedPhone: ['+1', '202', '555', '0142'].join(''),
  consentChecked: true,
  ownershipAttested: true,
  disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION,
  sourceRoute: '/sms-opt-in',
  capturedAt: now,
  evidenceId: 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',
  idempotencyKey: 'cccccccc-cccc-4ccc-cccc-cccccccccccc',
}

function fixture() {
  const prepared = prepareSmsOptInEvidence(capture, now, key)
  if (!prepared.ok) throw Error('fixture evidence did not prepare')
  const issued = prepareSmsPhoneChallenge({
    evidence: prepared.evidence,
    challengeId: 'dddddddd-dddd-4ddd-dddd-dddddddddddd',
    requestIdempotencyKey: 'eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee',
    issuedAt: now,
    expiresAt: '2026-12-02T15:10:00.000Z',
    retryCount: 0,
    maxRetries: 3,
    existingIdempotencyKey: null,
  }, now)
  if (!issued.ok) throw Error('fixture challenge did not prepare')
  const confirmation: SmsChallengeConfirmation = {
    challengeId: issued.challenge.challengeId,
    evidenceId: issued.challenge.evidenceId,
    contactKey: issued.challenge.contactKey,
    phoneFingerprint: issued.challenge.phoneFingerprint,
    program: issued.challenge.program,
    disclosureVersion: issued.challenge.disclosureVersion,
    confirmedAt: '2026-12-02T15:01:00.000Z',
    trustedProofVerified: true,
    response: 'YES',
  }
  return { prepared, issued, confirmation }
}

describe('provider-disabled SMS opt-in verification contract', () => {
  it.each([
    [{ consentChecked: false }, 'unchecked_consent'],
    [{ disclosureVersion: 'old' }, 'incomplete_disclosure'],
    [{ ownershipAttested: false }, 'ownership_ambiguous'],
    [{ submittedPhone: 'invalid' }, 'invalid_number'],
    [{ sourceRoute: '/#contact' }, 'invalid_capture_source'],
    [{ capturedAt: '2026-11-01T00:00:00.000Z' }, 'invalid_capture_time'],
  ] as const)('rejects incomplete capture %j', (change, blocker) => {
    const result = prepareSmsOptInEvidence({ ...capture, ...change }, now, key)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.blockers).toContain(blocker)
  })

  it('keeps pending evidence private and without send authority', () => {
    const { prepared } = fixture()
    if (!prepared.ok) return
    expect(prepared.evidence.state).toBe('pending_evidence')
    expect(prepared.evidence.sendEligible).toBe(false)
    expect(prepared.evidence.phoneFingerprint).toMatch(/^[a-f0-9]{64}$/)
    expect(prepared.evidence.phoneFingerprint).not.toBe(prepared.evidence.normalizedPhone)
  })

  it('redacts failed capture and makes zero provider calls', () => {
    const provider = vi.fn()
    vi.stubGlobal('fetch', provider)
    const rejected = prepareSmsOptInEvidence({ ...capture, consentChecked: false }, now, key)
    expect(rejected.ok).toBe(false)
    expect(JSON.stringify(rejected)).not.toContain(capture.submittedPhone)
    expect(provider).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('prepares a bounded challenge without a provider call and rejects duplicates', () => {
    const { prepared, issued } = fixture()
    if (!prepared.ok || !issued.ok) return
    expect(issued.providerCallsEnabled).toBe(false)
    const duplicate = prepareSmsPhoneChallenge({ evidence: prepared.evidence, challengeId: issued.challenge.challengeId, requestIdempotencyKey: issued.challenge.requestIdempotencyKey, issuedAt: now, expiresAt: issued.challenge.expiresAt, retryCount: 0, maxRetries: 3, existingIdempotencyKey: issued.challenge.requestIdempotencyKey }, now)
    expect(duplicate).toMatchObject({ ok: false, blockers: ['duplicate_request'] })
    const exhausted = prepareSmsPhoneChallenge({ evidence: prepared.evidence, challengeId: issued.challenge.challengeId, requestIdempotencyKey: issued.challenge.requestIdempotencyKey, issuedAt: now, expiresAt: issued.challenge.expiresAt, retryCount: 3, maxRetries: 3, existingIdempotencyKey: null }, now)
    expect(exhausted).toMatchObject({ ok: false, blockers: ['retry_limit_reached'] })
  })

  it.each([
    ['challengeId', 'wrong_challenge'],
    ['evidenceId', 'wrong_evidence'],
    ['contactKey', 'wrong_contact'],
    ['phoneFingerprint', 'wrong_number'],
    ['program', 'wrong_program'],
    ['disclosureVersion', 'wrong_disclosure'],
  ] as const)('rejects wrong %s binding', (field, blocker) => {
    const { issued, confirmation } = fixture()
    if (!issued.ok) return
    const result = assessSmsChallengeConfirmation(issued.challenge, { ...confirmation, [field]: 'mismatch' }, true)
    expect(result.blockers).toContain(blocker)
    expect(result.receipt).toBeNull()
  })

  it('rejects expired, replayed, suppressed, and untrusted YES confirmations', () => {
    const { issued, confirmation } = fixture()
    if (!issued.ok) return
    expect(assessSmsChallengeConfirmation(issued.challenge, { ...confirmation, confirmedAt: '2026-12-02T15:11:00.000Z' }, true).blockers).toContain('challenge_expired')
    expect(assessSmsChallengeConfirmation({ ...issued.challenge, consumedAt: now }, confirmation, true).blockers).toContain('challenge_replayed')
    expect(assessSmsChallengeConfirmation(issued.challenge, confirmation, false).blockers).toContain('suppressed')
    expect(assessSmsChallengeConfirmation(issued.challenge, { ...confirmation, trustedProofVerified: false }, true).blockers).toContain('untrusted_proof')
    expect(assessSmsChallengeConfirmation(issued.challenge, { ...confirmation, response: 'OTHER' }, true).blockers).toContain('not_affirmative')
  })

  it('produces an immutable bound receipt with no send authority', () => {
    const { issued, confirmation } = fixture()
    if (!issued.ok) return
    const result = assessSmsChallengeConfirmation(issued.challenge, confirmation, true)
    expect(result.verified).toBe(true)
    expect(result.receipt).toMatchObject({ challengeId: issued.challenge.challengeId, evidenceId: issued.challenge.evidenceId, state: 'verified_opt_in', sendEligible: false })
  })

  it('keeps STOP, revocation, reassignment, expiry, and suppression terminal', () => {
    expect(invalidateSmsOptIn('verified_opt_in', 'STOP')).toEqual({ state: 'revoked', sendEligible: false })
    expect(invalidateSmsOptIn('verified_opt_in', 'REVOKE').state).toBe('revoked')
    expect(invalidateSmsOptIn('verified_opt_in', 'EXPIRE').state).toBe('expired')
    expect(invalidateSmsOptIn('verified_opt_in', 'NUMBER_REASSIGNED').state).toBe('number_reassigned')
    expect(invalidateSmsOptIn('verified_opt_in', 'OWNERSHIP_INVALIDATED').state).toBe('ownership_invalidated')
    expect(invalidateSmsOptIn('revoked', 'SUPPRESSION').state).toBe('suppressed')
    expect(invalidateSmsOptIn('revoked', 'EXPIRE').state).toBe('revoked')
  })
})
