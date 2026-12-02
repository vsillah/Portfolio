import type { SmsOptInState } from './sms-opt-in-verification'

export type SmsRecipientGateInput = {
  providerKey: 'telnyx_messaging'
  campaignType: '10dlc'
  recipientKey: string
  messageVersion: string
  idempotencyKey: string
  duplicateRequest: boolean
  optInState: SmsOptInState
  phoneControlVerified: boolean
  consentProgramMatches: boolean
  consentUseCaseMatches: boolean
  consentExpiresAt: string | null
  consentVerifiedAt: string | null
  numberOwnershipCurrent: boolean
  phoneOwnershipCheckedAt: string | null
  suppressionClear: boolean
  suppressionCheckedAt: string | null
  campaignApproved: boolean
  campaignStatusCurrent: boolean
  campaignCheckedAt: string | null
  senderApproved: boolean
  messagingProfileApproved: boolean
  optInFlowApproved: boolean
  stopHelpReady: boolean
  privacyTermsCurrent: boolean
  humanApproval: null | {
    recipientKey: string
    messageVersion: string
    idempotencyKey: string
    approvedAt: string
    expiresAt: string
    exactRecipient: true
  }
}

export type SmsRecipientBlocker =
  | 'suppressed'
  | 'consent_unverified'
  | 'consent_revoked'
  | 'consent_expired'
  | 'consent_stale'
  | 'number_reassigned'
  | 'ownership_invalidated'
  | 'phone_control_unverified'
  | 'consent_scope_mismatch'
  | 'provider_contract_mismatch'
  | 'number_ownership_stale'
  | 'suppression_status_stale'
  | 'campaign_unapproved'
  | 'campaign_status_stale'
  | 'sender_unapproved'
  | 'profile_unapproved'
  | 'opt_in_flow_unapproved'
  | 'stop_help_unready'
  | 'privacy_terms_stale'
  | 'message_version_missing'
  | 'idempotency_missing'
  | 'duplicate_request'
  | 'human_approval_missing_or_stale'
  | 'provider_execution_disabled'

const recovery: Record<SmsRecipientBlocker, string> = {
  suppressed: 'Keep SMS closed. Review the suppression record; never treat a new checkbox as clearance.',
  consent_unverified: 'Complete a trusted phone-control challenge for this exact opt-in.',
  consent_revoked: 'Require new evidence after revocation; keep the prior receipt terminal.',
  consent_expired: 'Capture a new current disclosure and repeat verification.',
  consent_stale: 'Refresh the verified opt-in evidence before review.',
  number_reassigned: 'Stop. Resolve number reassignment and establish new ownership evidence.',
  ownership_invalidated: 'Stop. Resolve phone ownership before another challenge.',
  phone_control_unverified: 'Verify phone control through a trusted channel before review.',
  consent_scope_mismatch: 'Capture consent for the exact AmaduTown program and use case.',
  provider_contract_mismatch: 'Review the Telnyx 10DLC contract before any provider setup.',
  number_ownership_stale: 'Refresh ownership evidence for the exact recipient and number.',
  suppression_status_stale: 'Refresh the suppression check before recipient review.',
  campaign_unapproved: 'Wait for approved 10DLC campaign evidence.',
  campaign_status_stale: 'Refresh the campaign status before any recipient review.',
  sender_unapproved: 'Confirm the approved sender identity in a later provider gate.',
  profile_unapproved: 'Confirm the approved messaging profile in a later provider gate.',
  opt_in_flow_unapproved: 'Review the carrier-approved opt-in flow before activation.',
  stop_help_unready: 'Verify STOP and HELP handling and suppression ingestion.',
  privacy_terms_stale: 'Review the current privacy and SMS terms.',
  message_version_missing: 'Bind the exact message version before Human approval.',
  idempotency_missing: 'Assign a stable request key before Human approval.',
  duplicate_request: 'Resolve the existing request; never submit a duplicate.',
  human_approval_missing_or_stale: 'Obtain exact per-recipient Human approval for this message version.',
  provider_execution_disabled: 'Provider execution stays disabled until a separate activation approval.',
}

export function reviewSmsRecipientAuthorization(input: SmsRecipientGateInput, now: string) {
  const blockers: SmsRecipientBlocker[] = []
  const recent = (value: string | null, maxAgeMs: number) => Boolean(value && Number.isFinite(Date.parse(value)) && Number.isFinite(Date.parse(now)) && Date.parse(value) <= Date.parse(now) && Date.parse(now) - Date.parse(value) <= maxAgeMs)
  if (!input.suppressionClear || input.optInState === 'suppressed') blockers.push('suppressed')
  if (input.optInState === 'revoked') blockers.push('consent_revoked')
  else if (input.optInState === 'expired') blockers.push('consent_expired')
  else if (input.optInState === 'number_reassigned') blockers.push('number_reassigned')
  else if (input.optInState === 'ownership_invalidated') blockers.push('ownership_invalidated')
  else if (input.optInState !== 'verified_opt_in') blockers.push('consent_unverified')
  if (!input.phoneControlVerified) blockers.push('phone_control_unverified')
  if (!input.consentProgramMatches || !input.consentUseCaseMatches) blockers.push('consent_scope_mismatch')
  if (input.providerKey !== 'telnyx_messaging' || input.campaignType !== '10dlc') blockers.push('provider_contract_mismatch')
  if (!input.consentExpiresAt || !Number.isFinite(Date.parse(input.consentExpiresAt)) || !Number.isFinite(Date.parse(now)) || Date.parse(input.consentExpiresAt) <= Date.parse(now)) blockers.push('consent_expired')
  if (!recent(input.consentVerifiedAt, 90 * 24 * 60 * 60_000)) blockers.push('consent_stale')
  if (!input.numberOwnershipCurrent) blockers.push('number_ownership_stale')
  if (!recent(input.phoneOwnershipCheckedAt, 7 * 24 * 60 * 60_000)) blockers.push('number_ownership_stale')
  if (!recent(input.suppressionCheckedAt, 24 * 60 * 60_000)) blockers.push('suppression_status_stale')
  if (!input.campaignApproved) blockers.push('campaign_unapproved')
  if (!input.campaignStatusCurrent) blockers.push('campaign_status_stale')
  if (!recent(input.campaignCheckedAt, 24 * 60 * 60_000)) blockers.push('campaign_status_stale')
  if (!input.senderApproved) blockers.push('sender_unapproved')
  if (!input.messagingProfileApproved) blockers.push('profile_unapproved')
  if (!input.optInFlowApproved) blockers.push('opt_in_flow_unapproved')
  if (!input.stopHelpReady) blockers.push('stop_help_unready')
  if (!input.privacyTermsCurrent) blockers.push('privacy_terms_stale')
  if (!input.messageVersion) blockers.push('message_version_missing')
  if (!input.idempotencyKey) blockers.push('idempotency_missing')
  if (input.duplicateRequest) blockers.push('duplicate_request')
  const approval = input.humanApproval
  if (!approval || !approval.exactRecipient || approval.recipientKey !== input.recipientKey || approval.messageVersion !== input.messageVersion || approval.idempotencyKey !== input.idempotencyKey || !Number.isFinite(Date.parse(approval.approvedAt)) || !Number.isFinite(Date.parse(approval.expiresAt)) || Date.parse(approval.approvedAt) > Date.parse(now) || Date.parse(approval.expiresAt) <= Date.parse(now)) blockers.push('human_approval_missing_or_stale')
  const reviewEligible = blockers.length === 0
  const allBlockers = [...new Set<SmsRecipientBlocker>([...blockers, 'provider_execution_disabled'])]
  return {
    recipientKey: input.recipientKey,
    providerKey: 'telnyx_messaging' as const,
    campaignType: '10dlc' as const,
    activationState: 'disabled' as const,
    reviewEligible,
    sendEligible: false as const,
    providerCallsEnabled: false as const,
    finalHumanSendGate: 'closed' as const,
    blockers: allBlockers,
    nextSafeAction: recovery[allBlockers[0]],
    blockerActions: allBlockers.map(blocker => ({ blocker, nextSafeAction: recovery[blocker] })),
  }
}
