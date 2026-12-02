import { describe, expect, it } from 'vitest'
import { reviewSmsRecipientAuthorization, type SmsRecipientGateInput } from './sms-recipient-authorization'

const now = '2026-12-02T15:00:00.000Z'
const ready: SmsRecipientGateInput = {
  providerKey: 'telnyx_messaging', campaignType: '10dlc',
  recipientKey: 'synthetic-contact-a', messageVersion: 'message-v1', idempotencyKey: 'request-v1', duplicateRequest: false,
  optInState: 'verified_opt_in', phoneControlVerified: true, consentProgramMatches: true, consentUseCaseMatches: true,
  consentExpiresAt: '2027-01-01T00:00:00.000Z', consentVerifiedAt: now, numberOwnershipCurrent: true, phoneOwnershipCheckedAt: now, suppressionClear: true, suppressionCheckedAt: now,
  campaignApproved: true, campaignStatusCurrent: true, campaignCheckedAt: now, senderApproved: true, messagingProfileApproved: true,
  optInFlowApproved: true, stopHelpReady: true, privacyTermsCurrent: true,
  humanApproval: { recipientKey: 'synthetic-contact-a', messageVersion: 'message-v1', idempotencyKey: 'request-v1', approvedAt: now, expiresAt: '2026-12-02T16:00:00.000Z', exactRecipient: true },
}

describe('inactive Telnyx recipient gate', () => {
  it('keeps the final send gate closed even for a fully qualified synthetic review', () => {
    expect(reviewSmsRecipientAuthorization(ready, now)).toMatchObject({ reviewEligible: true, sendEligible: false, providerCallsEnabled: false, finalHumanSendGate: 'closed', blockers: ['provider_execution_disabled'] })
  })

  it.each([
    [{ optInState: 'pending_evidence' }, 'consent_unverified'],
    [{ phoneControlVerified: false }, 'phone_control_unverified'],
    [{ consentProgramMatches: false }, 'consent_scope_mismatch'],
    [{ consentUseCaseMatches: false }, 'consent_scope_mismatch'],
    [{ consentExpiresAt: '2026-12-01T00:00:00.000Z' }, 'consent_expired'],
    [{ consentVerifiedAt: '2026-01-01T00:00:00.000Z' }, 'consent_stale'],
    [{ numberOwnershipCurrent: false }, 'number_ownership_stale'],
    [{ phoneOwnershipCheckedAt: '2026-11-01T00:00:00.000Z' }, 'number_ownership_stale'],
    [{ suppressionCheckedAt: '2026-11-01T00:00:00.000Z' }, 'suppression_status_stale'],
    [{ campaignApproved: false }, 'campaign_unapproved'],
    [{ campaignStatusCurrent: false }, 'campaign_status_stale'],
    [{ campaignCheckedAt: '2026-11-01T00:00:00.000Z' }, 'campaign_status_stale'],
    [{ senderApproved: false }, 'sender_unapproved'],
    [{ messagingProfileApproved: false }, 'profile_unapproved'],
    [{ optInFlowApproved: false }, 'opt_in_flow_unapproved'],
    [{ stopHelpReady: false }, 'stop_help_unready'],
    [{ privacyTermsCurrent: false }, 'privacy_terms_stale'],
    [{ duplicateRequest: true }, 'duplicate_request'],
    [{ messageVersion: '' }, 'message_version_missing'],
    [{ idempotencyKey: '' }, 'idempotency_missing'],
  ] as const)('fails closed for %j', (change, blocker) => {
    const result = reviewSmsRecipientAuthorization({ ...ready, ...change }, now)
    expect(result.reviewEligible).toBe(false)
    expect(result.blockers).toContain(blocker)
    expect(result.sendEligible).toBe(false)
    expect(result.blockerActions.find(action => action.blocker === blocker)?.nextSafeAction).toBeTruthy()
  })

  it('makes suppression precede consent and provider issues', () => {
    const result = reviewSmsRecipientAuthorization({ ...ready, suppressionClear: false, campaignApproved: false }, now)
    expect(result.blockers[0]).toBe('suppressed')
  })

  it('rejects revocation, reassignment, and stale exact-recipient approval', () => {
    expect(reviewSmsRecipientAuthorization({ ...ready, optInState: 'revoked' }, now).blockers).toContain('consent_revoked')
    expect(reviewSmsRecipientAuthorization({ ...ready, optInState: 'number_reassigned' }, now).blockers).toContain('number_reassigned')
    expect(reviewSmsRecipientAuthorization({ ...ready, humanApproval: { ...ready.humanApproval!, recipientKey: 'other' } }, now).blockers).toContain('human_approval_missing_or_stale')
    expect(reviewSmsRecipientAuthorization({ ...ready, humanApproval: { ...ready.humanApproval!, messageVersion: 'other' } }, now).blockers).toContain('human_approval_missing_or_stale')
  })
})
