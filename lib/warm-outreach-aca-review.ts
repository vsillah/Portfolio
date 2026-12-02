import { createHash } from 'node:crypto'
import { buildWarmOutreachShortlist, type WarmOutreachShortlistLead } from './warm-outreach-shortlist'

export const WARM_ACA_OBJECTIVE = 'Accelerated Workshop: One Decision to Momentum' as const

export type WarmAcaBlocker =
  | 'cohort_under_100' | 'ambiguous_identity' | 'missing_relationship_basis'
  | 'missing_source' | 'stale_source' | 'source_use_unapproved' | 'generic_compliment'
  | 'inferred_accomplishment' | 'suppressed' | 'missing_phone_ownership'
  | 'missing_sms_authority' | 'missing_provider_readiness' | 'missing_human_approval'

export type WarmAcaSocialEvidence = {
  canonicalUrl: string
  retrievedAt: string
  expiresAt: string
  sourceFingerprint: string
  contactId: number
  identity: 'confirmed' | 'ambiguous'
  privacyDecision: 'approved' | 'blocked'
  permittedUse: 'manual_social_review' | 'email_review' | 'blocked'
  factualObservation: string
  accomplishmentVerified: boolean
}

export type WarmAcaAuthority = {
  phoneOwnership: 'confirmed' | 'unconfirmed'
  relationshipBasisRecorded: boolean
  suppressionCleared: boolean
  consentOrMessagingAuthority: 'recorded' | 'missing'
}

export type WarmAcaPreparation = {
  firstAsk: string
  factualCompliment: string
  secondAsk: string
  socialReference: WarmAcaSocialEvidence | null
  blockers: WarmAcaBlocker[]
  channelEligibility: { emailReview: boolean; manualSocialReview: boolean; sms: 'preconfigured_review_only' | 'not_send_eligible' }
  payloadPreview: { objective: typeof WARM_ACA_OBJECTIVE; firstAsk: string; factualCompliment: string; secondAsk: string }
  smsFinalSendGate: {
    visible: true
    open: false
    requires: ['exact_recipient_human_approval', 'current_provider_readiness', 'message_version_binding', 'idempotency_key']
  }
}

export type WarmAcaReviewRow = {
  contactId: number
  rank: number
  score: number
  contactName: string
  preparation: WarmAcaPreparation
  reviewBlock: number
  idempotencyKey: string
  messageVersionKey: string
}

export type WarmAcaReview = {
  version: 'warm-aca-review/v1'
  objective: typeof WARM_ACA_OBJECTIVE
  reviewDate: string
  eligibleCohortCount: number
  targetCount: 100
  complete: boolean
  rows: WarmAcaReviewRow[]
  reviewBlocks: Array<{ block: number; reviewDate: string; contactIds: number[]; reviewOnly: true; rollback: string }>
  executionBoundary: { providerCalls: 0; providerMessages: 0; sends: 0; externalActionsEnabled: false }
}

function safeCanonicalUrl(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || !['linkedin.com', 'www.linkedin.com', 'facebook.com', 'www.facebook.com'].includes(url.hostname)) return null
    if (!url.pathname || url.pathname === '/') return null
    url.hash = ''
    url.search = ''
    return url.toString()
  } catch { return null }
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function prepareWarmAca(args: {
  lead: WarmOutreachShortlistLead
  evidence?: WarmAcaSocialEvidence | null
  authority?: WarmAcaAuthority | null
  now: string
}): WarmAcaPreparation {
  const { lead, evidence, authority } = args
  const blockers: WarmAcaBlocker[] = []
  const suppressed = Boolean(lead.do_not_contact || lead.removed_at || ['opted_out', 'unsubscribed'].includes(lead.outreach_status?.toLowerCase() ?? ''))
  if (suppressed || authority?.suppressionCleared === false) blockers.push('suppressed')
  if (!lead.has_sales_conversation && !lead.message?.trim() && !authority?.relationshipBasisRecorded) blockers.push('missing_relationship_basis')
  const canonicalUrl = evidence ? safeCanonicalUrl(evidence.canonicalUrl) : null
  const socialReference = evidence && canonicalUrl && /^[a-f0-9]{64}$/i.test(evidence.sourceFingerprint) && evidence.canonicalUrl === canonicalUrl && evidence.contactId === lead.id
    ? evidence : null
  if (!socialReference) blockers.push('missing_source')
  if (socialReference?.identity === 'ambiguous') blockers.push('ambiguous_identity')
  if (socialReference && (!Number.isFinite(Date.parse(socialReference.retrievedAt)) || !Number.isFinite(Date.parse(socialReference.expiresAt)) || Date.parse(socialReference.retrievedAt) > Date.parse(args.now) || Date.parse(socialReference.expiresAt) <= Date.parse(args.now))) blockers.push('stale_source')
  if (socialReference && (socialReference.privacyDecision !== 'approved' || socialReference.permittedUse === 'blocked')) blockers.push('source_use_unapproved')
  if (socialReference && !socialReference.accomplishmentVerified) blockers.push('inferred_accomplishment')
  if (socialReference && (socialReference.factualObservation.trim().length < 20 || /^(great|impressive|inspiring|amazing|love your work|congratulations on your success)\b/i.test(socialReference.factualObservation.trim()))) blockers.push('generic_compliment')
  const researchReady = socialReference && !blockers.some((blocker) => ['missing_source', 'ambiguous_identity', 'stale_source', 'source_use_unapproved', 'inferred_accomplishment', 'generic_compliment'].includes(blocker))
  const firstAsk = researchReady && !suppressed ? 'Would you be open to a short conversation about one decision you want to move forward?' : ''
  const factualCompliment = researchReady && !suppressed ? socialReference.factualObservation.trim() : ''
  const secondAsk = researchReady && !suppressed ? `If it fits, would you like the details for ${WARM_ACA_OBJECTIVE}?` : ''
  if (lead.phone_number && authority?.phoneOwnership !== 'confirmed') blockers.push('missing_phone_ownership')
  if (lead.phone_number && authority?.consentOrMessagingAuthority !== 'recorded') blockers.push('missing_sms_authority')
  const smsConfigured = Boolean(lead.phone_number && authority?.phoneOwnership === 'confirmed' && authority.relationshipBasisRecorded && authority.suppressionCleared && authority.consentOrMessagingAuthority === 'recorded' && !suppressed)
  blockers.push('missing_provider_readiness', 'missing_human_approval')
  return {
    firstAsk, factualCompliment, secondAsk, socialReference,
    blockers,
    channelEligibility: {
      emailReview: Boolean(lead.email && !suppressed && !blockers.includes('missing_relationship_basis')),
      manualSocialReview: Boolean(researchReady && !suppressed && socialReference.permittedUse === 'manual_social_review'),
      sms: smsConfigured ? 'preconfigured_review_only' : 'not_send_eligible',
    },
    payloadPreview: { objective: WARM_ACA_OBJECTIVE, firstAsk, factualCompliment, secondAsk },
    smsFinalSendGate: { visible: true, open: false, requires: ['exact_recipient_human_approval', 'current_provider_readiness', 'message_version_binding', 'idempotency_key'] },
  }
}

export function buildWarmAcaReview(args: {
  leads: WarmOutreachShortlistLead[]
  evidenceByContact?: Record<number, WarmAcaSocialEvidence>
  authorityByContact?: Record<number, WarmAcaAuthority>
  now: string
  reviewBlockSize?: number
}): WarmAcaReview {
  const size = Math.max(1, Math.min(100, Math.floor(args.reviewBlockSize ?? 20)))
  const eligibleLeads = args.leads.filter((lead) => !lead.do_not_contact && !lead.removed_at && !['opted_out', 'unsubscribed'].includes(lead.outreach_status?.toLowerCase() ?? ''))
  const shortlist = buildWarmOutreachShortlist(eligibleLeads, { limit: Number.MAX_SAFE_INTEGER, today: args.now.slice(0, 10) })
  const leadsById = new Map(args.leads.map((lead) => [lead.id, lead]))
  const sourceCounts = new Map<string, number>()
  for (const source of Object.values(args.evidenceByContact ?? {})) sourceCounts.set(source.canonicalUrl, (sourceCounts.get(source.canonicalUrl) ?? 0) + 1)
  const rows = shortlist.items.slice(0, 100).map((item, index) => {
    const lead = leadsById.get(item.contactId)!
    const evidence = args.evidenceByContact?.[lead.id]
    const preparation = prepareWarmAca({ lead, evidence: evidence && (sourceCounts.get(evidence.canonicalUrl) ?? 0) > 1 ? { ...evidence, identity: 'ambiguous' } : evidence, authority: args.authorityByContact?.[lead.id], now: args.now })
    const messageVersionKey = `warm-aca:message:v1:${digest({ objective: WARM_ACA_OBJECTIVE, contactId: lead.id, payload: preparation.payloadPreview, evidence: preparation.socialReference?.sourceFingerprint ?? null })}`
    return { contactId: lead.id, rank: item.priorityRank, score: item.priorityScore, contactName: lead.name, preparation, reviewBlock: Math.floor(index / size) + 1, messageVersionKey, idempotencyKey: `warm-aca:review:v1:${digest({ contactId: lead.id, messageVersionKey })}` }
  })
  const reviewDate = args.now.slice(0, 10)
  const reviewBlocks = Array.from({ length: Math.ceil(rows.length / size) }, (_, index) => ({ block: index + 1, reviewDate, contactIds: rows.slice(index * size, (index + 1) * size).map((row) => row.contactId), reviewOnly: true as const, rollback: 'Discard this local review plan; no provider or contact record was changed.' }))
  return { version: 'warm-aca-review/v1', objective: WARM_ACA_OBJECTIVE, reviewDate, eligibleCohortCount: shortlist.summary.totalWarmLeads, targetCount: 100, complete: rows.length === 100, rows, reviewBlocks, executionBoundary: { providerCalls: 0, providerMessages: 0, sends: 0, externalActionsEnabled: false } }
}
