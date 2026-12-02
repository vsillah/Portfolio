import { notFound } from 'next/navigation'
import SmsAuthorizationReviewPanel, { type SmsAuthorizationReviewRow } from '@/components/admin/outreach/SmsAuthorizationReviewPanel'

/** Local-only evidence projection. No raw numbers, tokens, or provider data. */
export default function SmsAuthorizationQaPage() {
  if (process.env.NODE_ENV !== 'development') notFound()
  const now = '2026-12-02T15:00:00.000Z'
  const base = {
    providerKey: 'telnyx_messaging' as const, campaignType: '10dlc' as const,
    messageVersion: 'synthetic-message-v1', idempotencyKey: 'synthetic-request-v1', duplicateRequest: false,
    optInState: 'verified_opt_in' as const, phoneControlVerified: true, consentProgramMatches: true, consentUseCaseMatches: true,
    consentExpiresAt: '2027-01-01T00:00:00.000Z', consentVerifiedAt: now, numberOwnershipCurrent: true, phoneOwnershipCheckedAt: now, suppressionClear: true, suppressionCheckedAt: now,
    campaignApproved: true, campaignStatusCurrent: true, campaignCheckedAt: now, senderApproved: true, messagingProfileApproved: true,
    optInFlowApproved: true, stopHelpReady: true, privacyTermsCurrent: true,
  }
  const rows: SmsAuthorizationReviewRow[] = [
    { label: 'Review recipient A', input: { ...base, recipientKey: 'synthetic-a', optInState: 'pending_evidence', phoneControlVerified: false, campaignApproved: false, humanApproval: null } },
    { label: 'Review recipient B', input: { ...base, recipientKey: 'synthetic-b', optInState: 'suppressed', suppressionClear: false, humanApproval: null } },
    { label: 'Review recipient C', input: { ...base, recipientKey: 'synthetic-c', humanApproval: { recipientKey: 'synthetic-c', messageVersion: base.messageVersion, idempotencyKey: base.idempotencyKey, approvedAt: now, expiresAt: '2026-12-02T16:00:00.000Z', exactRecipient: true } } },
  ]
  return <SmsAuthorizationReviewPanel rows={rows} now={now} synthetic />
}
