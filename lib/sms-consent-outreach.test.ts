import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { SMS_OPT_IN_DISCLOSURE_VERSION, SMS_OPT_IN_PROGRAM } from './sms-opt-in-verification'
import { buildConsentOutreachCohort, isCurrentReachOut, matchesInvitationToken, prepareConsentInvitation, projectConsentState, type ConsentEvidenceProjection, type CurrentOutreachRecord, type InvitationReceiptProjection } from './sms-consent-outreach'

const now = '2026-12-03T12:00:00.000Z'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const original = 'Approved outreach copy stays exactly as written.'
const record: CurrentOutreachRecord = {
  contactId: 7, contactName: 'Synthetic recipient', outreachStatus: 'not_contacted', qualificationStatus: 'qualified', isTestData: false,
  doNotContact: false, removed: false, identityConfirmed: true, duplicateIdentity: false, recordKind: 'outreach_queue',
  outreachQueueId: '11111111-1111-4111-8111-111111111111', queueStatus: 'approved', originalMessageDigest: hash(original),
  reviewedEmailChannel: true, manualSocialAuthority: false, rightsBasisDigest: hash('synthetic rights receipt'),
  suppressionClear: true, suppressionCheckedAt: now,
}
const evidence: ConsentEvidenceProjection = {
  contactId: 7, contactKeyMatches: true, state: 'verified_opt_in', verifiedAt: now, expiresAt: '2027-01-01T00:00:00.000Z',
  phoneControlVerified: true, numberOwnershipCurrent: true, disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION,
  program: SMS_OPT_IN_PROGRAM, suppressionClear: true, suppressionCheckedAt: now,
}
const receipt: InvitationReceiptProjection = {
  invitationId: '22222222-2222-4222-8222-222222222222', contactId: 7, recordKind: 'outreach_queue', outreachQueueId: record.outreachQueueId,
  channel: 'reviewed_email', disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION, messageVersionDigest: hash('optional invitation v1'),
  originalMessageDigest: hash(original), rightsBasisDigest: record.rightsBasisDigest!, tokenDigest: hash('a'.repeat(40)),
  createdAt: now, expiresAt: '2026-12-04T12:00:00.000Z', revokedAt: null, redeemedAt: null, issuedAt: now,
}

describe('current outreach SMS consent review', () => {
  it.each([
    [{ outreachStatus: 'completed' }, false], [{ outreachStatus: 'cancelled' }, false], [{ outreachStatus: 'opted_out' }, false],
    [{ queueStatus: 'cancelled' }, false], [{ queueStatus: 'rejected' }, false], [{ doNotContact: true }, false],
    [{ removed: true }, false], [{ isTestData: true }, false], [{ duplicateIdentity: true }, false],
    [{ identityConfirmed: false }, false], [{ qualificationStatus: 'duplicate' }, false], [{ qualificationStatus: 'invalid' }, false],
    [{ outreachStatus: 'contacted' }, true], [{ queueStatus: 'draft' }, true],
  ] as const)('classifies active reach-outs fail-closed for %j', (change, expected) => {
    expect(isCurrentReachOut({ ...record, ...change })).toBe(expected)
  })

  it('projects each consent state without granting SMS send authority', () => {
    expect(projectConsentState(record, evidence, now).state).toBe('verified_current')
    expect(projectConsentState(record, null, now).state).toBe('not_invited')
    expect(projectConsentState(record, { ...evidence, state: 'pending_evidence', phoneControlVerified: false }, now)).toMatchObject({ state: 'pending_verification', smsSendEligible: false })
    expect(projectConsentState(record, { ...evidence, state: 'phone_control_challenge_pending', phoneControlVerified: false }, now)).toMatchObject({ state: 'pending_verification', smsSendEligible: false })
    expect(projectConsentState(record, { ...evidence, state: 'revoked' }, now).state).toBe('revoked')
    expect(projectConsentState(record, { ...evidence, state: 'expired' }, now).state).toBe('expired')
    expect(projectConsentState(record, { ...evidence, state: 'number_reassigned' }, now).state).toBe('identity_phone_unresolved')
    expect(projectConsentState(record, { ...evidence, state: 'ownership_invalidated' }, now).state).toBe('identity_phone_unresolved')
    expect(projectConsentState(record, { ...evidence, state: 'suppressed' }, now).state).toBe('suppressed')
    expect(projectConsentState({ ...record, queueStatus: 'cancelled' }, null, now).state).toBe('ineligible')
    expect(projectConsentState(record, evidence, now).smsSendEligible).toBe(false)
  })

  it('makes suppression and stale checks precede invitation review', () => {
    expect(projectConsentState({ ...record, doNotContact: true }, evidence, now).state).toBe('suppressed')
    expect(projectConsentState(record, { ...evidence, suppressionClear: false, state: 'verified_opt_in' }, now).state).toBe('suppressed')
    expect(projectConsentState({ ...record, suppressionCheckedAt: '2026-12-01T00:00:00.000Z' }, null, now).state).toBe('ineligible')
    expect(projectConsentState(record, { ...evidence, expiresAt: now }, now).state).toBe('expired')
    expect(projectConsentState(record, { ...evidence, disclosureVersion: 'old' }, now).state).toBe('expired')
  })

  it('keeps fail-closed states ahead of pending verification', () => {
    const pending = { ...evidence, state: 'pending_evidence' as const, phoneControlVerified: false }
    expect(projectConsentState(record, { ...pending, suppressionClear: false }, now).state).toBe('suppressed')
    expect(projectConsentState(record, { ...pending, contactKeyMatches: false }, now).state).toBe('identity_phone_unresolved')
    expect(projectConsentState(record, { ...pending, numberOwnershipCurrent: false }, now).state).toBe('identity_phone_unresolved')
    expect(projectConsentState(record, { ...pending, state: 'ownership_invalidated' }, now).state).toBe('identity_phone_unresolved')
    expect(projectConsentState(record, { ...pending, state: 'number_reassigned' }, now).state).toBe('identity_phone_unresolved')
    expect(projectConsentState(record, { ...pending, state: 'revoked' }, now).state).toBe('revoked')
    expect(projectConsentState(record, { ...pending, state: 'expired' }, now).state).toBe('expired')
    expect(projectConsentState(record, { ...pending, suppressionCheckedAt: '2026-12-01T00:00:00.000Z' }, now).state).toBe('ineligible')
    expect(projectConsentState(record, { ...evidence, phoneControlVerified: false }, now).state).toBe('identity_phone_unresolved')
  })

  it('uses the complete supplied cohort and excludes terminal records', () => {
    const rows = Array.from({ length: 120 }, (_, index) => ({ ...record, contactId: index + 1, outreachQueueId: `${String(index + 1).padStart(8, '0')}-1111-4111-8111-111111111111` }))
    const cohort = buildConsentOutreachCohort([...rows, { ...record, contactId: 200, outreachStatus: 'completed' }], new Map(), now)
    expect(cohort.total).toBe(120)
    expect(cohort.counts.not_invited).toBe(120)
    expect(cohort.executionBoundary).toEqual({ readOnly: true, providerCalls: 0, sends: 0, productionWrites: 0 })
  })

  it('keeps the original message unchanged and refuses unissued links', () => {
    const preview = prepareConsentInvitation({ record, evidence: null, receipt: null, channel: 'reviewed_email', now, originalMessage: original })
    expect(preview).toMatchObject({ destinationPath: '/sms-opt-in', originalMessageUnchanged: true, invitationReady: false, smsSendEligible: false, providerCallsEnabled: false })
    expect(preview.blockers).toContain('secure_link_not_issued')
    expect(JSON.stringify(preview)).not.toContain(original)
    expect(JSON.stringify(preview)).not.toContain('tokenDigest')
  })

  it.each([
    [{ contactId: 8 }, 'recipient_or_record_mismatch'], [{ outreachQueueId: '33333333-3333-4333-8333-333333333333' }, 'recipient_or_record_mismatch'],
    [{ disclosureVersion: 'old' }, 'version_or_authority_mismatch'], [{ originalMessageDigest: hash('changed') }, 'version_or_authority_mismatch'],
    [{ revokedAt: now }, 'link_revoked_or_used'], [{ redeemedAt: now }, 'link_revoked_or_used'],
    [{ expiresAt: now }, 'link_expired'], [{ issuedAt: null }, 'invitation_not_issued'],
  ] as const)('rejects cross-recipient, stale or changed link %j', (change, blocker) => {
    const preview = prepareConsentInvitation({ record, evidence: null, receipt: { ...receipt, ...change }, channel: 'reviewed_email', now, originalMessage: original })
    expect(preview.blockers).toContain(blocker)
    expect(preview.invitationReady).toBe(false)
  })

  it('requires independently authorized channels and exact unchanged copy', () => {
    expect(prepareConsentInvitation({ record, evidence: null, receipt, channel: 'manual_social', now, originalMessage: original }).blockers).toContain('manual_social_unapproved')
    expect(prepareConsentInvitation({ record: { ...record, reviewedEmailChannel: false }, evidence: null, receipt, channel: 'reviewed_email', now, originalMessage: original }).blockers).toContain('email_channel_unapproved')
    expect(prepareConsentInvitation({ record, evidence: null, receipt, channel: 'reviewed_email', now, originalMessage: 'changed' }).blockers).toContain('original_message_mismatch')
  })

  it('compares only server-held token digests and returns no token', () => {
    expect(matchesInvitationToken('a'.repeat(40), receipt.tokenDigest)).toBe(true)
    expect(matchesInvitationToken('b'.repeat(40), receipt.tokenDigest)).toBe(false)
    expect(matchesInvitationToken('short', receipt.tokenDigest)).toBe(false)
  })
})
