import { campaignCalendarReviews, calendarReviewBlocker } from '@/lib/social-calendar-review-gate'
import { REVIEW_REQUIRED } from '@/lib/social-calendar-five-reviews'
import { createHash } from 'node:crypto'
import type { AgentSlackNotificationInput } from '@/lib/agent-slack-notifications'
import { supabaseAdmin } from '@/lib/supabase'
import { isEvidenceRepairCanaryId } from '@/lib/evidence-repair-canary'
import { parseMetadata } from '@/lib/social-content-calendar'
import {
  listSocialContentCalibrationReferences,
  selectSocialContentHistoryReferences,
  type SocialContentCalibrationHistoryRow,
  type SocialContentCalibrationReference,
} from '@/lib/social-content-calibration-library'
import {
  buildLinkedInYoutubeReviewDrafts,
  buildSocialContentEnrichmentReceipt,
  enrichCampaignReviewInsight,
  isSocialContentIntelligenceChannel,
  normalizeSocialChannelLanes,
  socialChannelReviewPublicCopyFields,
} from '@/lib/social-content-intelligence'
import { HORMOZI_FRAMEWORK_TYPES, type HormoziFrameworkType } from '@/lib/social-content'
import { validateSocialContentFinalCopyQuality, validateSocialPublicCopyFields } from '@/lib/social-content-lifecycle'
import { carouselPreparationBlocker, loadCarouselEvidence } from '@/lib/instagram-carousel-preparation'
import { verifyFacebookEvidence } from '@/lib/social-facebook-evidence'
import { buildCarouselCandidate, isCarouselSeed, loadCarouselCandidateInputs, preservesPriorPreparation } from '@/lib/instagram-carousel-candidate'
import {
  buildPractitionerContentQualityScaffold,
  PRACTITIONER_CONTENT_QUALITY_VERSION,
  requiresPractitionerContentQuality,
  validatePractitionerContentQuality,
} from '@/lib/social-practitioner-content'
import { nextReviewWindow, reviewCadence, reviewWindows, REVIEW_SIDE_EFFECTS, type ReviewProjection, type ReviewRow, type ReviewWindow } from '@/lib/campaign-review-cadence'
import { validateYouTubeDescriptionReviewPacket } from '@/lib/youtube-outlier-description-library'
import { reconcileCampaignPreparationCandidatesSafely } from '@/lib/social-campaign-preparation-producer'
import { preparationAttempt, preparationDeadline } from '@/lib/social-calendar-preparation-deadline'

type Row = Record<string, any> // Database JSON records are validated before preparing a packet.
const record = parseMetadata
const text = (v: unknown) => typeof v === 'string' ? v : ''
// Packet rows have no expires_at column. Only an explicit, version-bound
// receipt or an existing source-specific expiry can establish freshness.
function sourceFreshness(row: Row | undefined, facebookBinding?: Row) {
  if (!row) return { expiresAt: null, status: 'missing' as const }
  const metadata = record(row.actor_metadata)
  const nested = record(metadata.source_freshness_receipt)
  const declaredNested = metadata.source_freshness_receipt != null
  const bound = record(facebookBinding?.source_freshness_receipt)
  const declaredBound = facebookBinding != null
    && Object.prototype.hasOwnProperty.call(facebookBinding, 'source_freshness_receipt')
  const receipt = Object.keys(nested).length ? nested : bound
  const boundValid = !declaredBound || (bound.status === 'passed' && bound.packet_id === row.id
    && bound.evidence_version === row.updated_at
    && bound.source_sha256 === createHash('sha256').update(text(row.source_url)).digest('hex')
    && (!Object.keys(nested).length || nested.expires_at === bound.expires_at))
  if (!boundValid) return { expiresAt: null, status: 'malformed' as const }
  const sources = declaredNested || declaredBound
    ? [receipt.status === 'passed' && receipt.evidence_version === row.updated_at ? receipt.expires_at : null]
    : [metadata.official_signal, metadata.topic_momentum_receipt]
        .filter(value => value != null)
        .map(value => record(value).expires_at)
  if (!sources.length || sources.some(value => !value)) return { expiresAt: null, status: 'missing' as const }
  const timestamps = sources.map(value => {
    const candidate = text(value)
    return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(candidate)
      ? Date.parse(candidate) : NaN
  })
  if (timestamps.some(value => !Number.isFinite(value)) || new Set(timestamps).size !== 1) {
    return { expiresAt: null, status: 'malformed' as const }
  }
  return { expiresAt: new Date(timestamps[0]).toISOString(), status: 'dated' as const }
}
const nextVersion = (value: unknown) => new Date(Math.max(Date.now(), (Date.parse(text(value)) || 0) + 1)).toISOString()
const hash = (v: unknown): string => createHash('sha256').update(JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x)).digest('hex')
const CLAIM_LEASE_MS = 5 * 60 * 1000
const REVIEW_LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000
const PRIORITY_WEIGHT = { urgent: 0, high: 1, medium: 2, low: 3 } as const
type PractitionerQualityInput = Parameters<typeof validatePractitionerContentQuality>[0] & { id?: string }

function strings(value: unknown) {
  return Array.isArray(value) ? value.map(text).map(value => value.trim()).filter(Boolean) : []
}

function practitionerAspectRatio(channel: string) {
  if (channel === 'instagram' || channel === 'instagram_reels' || channel === 'tiktok' || channel === 'youtube_shorts') return '4:5'
  if (channel === 'facebook') return '1:1'
  return '1.91:1'
}

function isUntouchedPractitionerScaffold(input: {
  socialContent: PractitionerQualityInput & Row
  insight: Row
  channel: string
}) {
  const ragContext = record(input.socialContent.rag_context)
  const plannedAngle = text(ragContext.planned_angle) || null
  const title = text(input.insight.title)
  const campaignPhase = text(ragContext.campaign_phase)
  if (!title || !campaignPhase) return false
  const scaffold = buildPractitionerContentQualityScaffold({
    channel: input.channel,
    title,
    plannedAngle,
  })
  const expectedSeed = [
    `Calendar draft seed: ${title}`,
    plannedAngle ? `Planned angle: ${plannedAngle}` : null,
    `Campaign phase: ${campaignPhase}`,
    'This is an internal draft seed. Shaka/content agents should turn it into reviewed channel copy before any publish approval.',
  ].filter(Boolean).join('\n\n')
  return text(input.socialContent.post_text) === expectedSeed
    && hash(record(ragContext.practitioner_content_quality)) === hash(scaffold.practitioner_content_quality)
    && hash(record(record(ragContext.content_calibration).experiment_tags)) === hash(scaffold.content_calibration.experiment_tags)
}

function buildPractitionerPost(input: {
  situation: string
  practitionerDetail: string
  operationalConstraint: string
  decisionIntervention: string
  observableResult: string
  approvedPublicDetails: string[]
  practicalTakeaway: string
  cta: string
}) {
  return [
    input.situation,
    input.practitionerDetail,
    input.operationalConstraint,
    'The useful lesson is in the operating sequence. A polished output can hide the repeated burden, the rule that cannot drift, and the person who still owns the decision. Those parts need to stay visible before automation earns a larger role.',
    input.decisionIntervention,
    input.observableResult,
    `The approved public details keep the example concrete: ${input.approvedPublicDetails.slice(0, 3).join('; ')}.`,
    'This is where strategy meets operational reality. Start with the work people repeat, name the constraint that shapes the decision, and keep the accountable owner close to the final call. Then separate what the team can observe now from what still needs measurement.',
    input.practicalTakeaway,
    'The goal is not more automation for its own sake. The goal is a lighter workflow with evidence, boundaries, and human judgment still visible. That is how technology reduces burden without asking people to surrender context or dignity.',
    input.cta,
  ].join('\n\n')
}

function buildAutomaticPractitionerContent(input: {
  socialContent: PractitionerQualityInput & Row
  evidence: Row[]
  insight: Row
  metadata: Row
  channel: string
  generatedAt: string
  calibrationReferences: SocialContentCalibrationReference[]
}) {
  const hasPractitionerRecord = requiresPractitionerContentQuality(input.socialContent)
  if (hasPractitionerRecord && !isUntouchedPractitionerScaffold(input)) {
    return { item: input.socialContent, update: null, blockers: [] as string[] }
  }

  const source = input.evidence.find((row) => Object.keys(record(record(row.pattern_packet).practitioner_evidence)).length > 0)
  if (!source) {
    return {
      item: input.socialContent,
      update: null,
      blockers: ['[practitioner_source_missing] Attach an approved usable-framework research packet with a practitioner_evidence record in Social Insights.'],
    }
  }
  const pattern = record(source.pattern_packet)
  const practitioner = record(pattern.practitioner_evidence)
  const result = record(practitioner.observable_result)
  const boundary = record(practitioner.disclosure_boundary)
  const redaction = record(practitioner.redaction_receipt)
  const framework = record(pattern.practitioner_framework)
  const approvedPublicDetails = strings(practitioner.approved_public_details)
  const supportedClaims = strings(practitioner.supported_claims)
  const blockers: string[] = []
  const required = [
    ['situation', text(practitioner.situation)],
    ['operational constraint', text(practitioner.operational_constraint)],
    ['practitioner-only detail', text(practitioner.practitioner_only_detail)],
    ['decision intervention', text(practitioner.decision_intervention)],
    ['observable result', text(result.summary)],
  ] as const
  for (const [label, value] of required) {
    if (value.trim().length < 12) blockers.push(`[practitioner_${label.replace(/[^a-z]+/g, '_')}_missing] Add a specific approved ${label} to the linked research packet.`)
  }
  if (!['observed', 'metric_pending'].includes(text(result.status))) blockers.push('[practitioner_result_status_missing] Mark the approved practitioner result as observed or metric pending.')
  if (approvedPublicDetails.length < 2) blockers.push('[practitioner_public_details_missing] Approve at least two anonymized public details in the linked research packet.')
  if (boundary.classification !== 'anonymized' || text(boundary.summary).length < 12) blockers.push('[practitioner_disclosure_boundary_missing] Add an anonymized disclosure boundary to the linked research packet.')
  if (!text(source.privacy_notes)) blockers.push('[practitioner_privacy_notes_missing] Record the public-use and privacy boundary on the approved research packet.')
  if (redaction.status !== 'passed' || !text(redaction.receipt_id) || !Number.isFinite(Date.parse(text(redaction.reviewed_at)))) blockers.push('[practitioner_redaction_receipt_missing] Attach a current passing redaction receipt to the approved practitioner evidence.')
  if (strings(redaction.unresolved_identifier_types).length) blockers.push('[practitioner_identifiers_unresolved] Resolve every identifying detail before automatic preparation.')

  const frameworkType = text(framework.framework_type) as HormoziFrameworkType
  const hookType = text(framework.hook_type)
  const proofPattern = text(framework.proof_pattern)
  const ctaPattern = text(framework.cta_pattern)
  const practicalTakeaway = text(framework.practical_takeaway)
  const cta = text(framework.cta)
  if (!HORMOZI_FRAMEWORK_TYPES.includes(frameworkType) || !hookType || !proofPattern || !ctaPattern || practicalTakeaway.length < 24 || cta.length < 24 || !cta.endsWith('?')) {
    blockers.push('[practitioner_framework_incomplete] Add an approved framework type, hook, proof pattern, CTA pattern, practical takeaway, and specific question to the linked research packet.')
  }

  const staticVoiceReferences = listSocialContentCalibrationReferences({ platform: 'linkedin' })
  const voiceReferences = [...input.calibrationReferences, ...staticVoiceReferences]
    .filter((reference, index, rows) => rows.findIndex(candidate => candidate.id === reference.id) === index)
    .slice(0, 3)
  if (!voiceReferences.length) blockers.push('[practitioner_voice_calibration_missing] Restore an approved Vambah voice calibration reference before automatic preparation.')
  const performanceReference = input.calibrationReferences.find((reference) => {
    const experiment = reference.experiment_tags
    return Boolean(experiment?.experiment_id
      && experiment.hook_framework
      && experiment.hypothesis
      && ['brief', 'scene', 'full_case'].includes(experiment.anecdote_depth)
      && ['medium', 'high'].includes(experiment.specificity)
      && ['practitioner_anecdote', 'observed_result', 'metric_pending'].includes(experiment.evidence_type)
      && experiment.causal_claim_boundary === 'correlational_only')
  })
  if (!performanceReference?.experiment_tags) blockers.push('[practitioner_performance_calibration_missing] Link an approved Portfolio performance reference with complete correlational experiment tags.')
  if (!text(input.socialContent.updated_at)) blockers.push('[social_content_version_missing] Refresh the linked Social Content draft so automatic preparation can use compare-and-swap persistence.')
  if (blockers.length) return { item: input.socialContent, update: null, blockers }

  const situation = text(practitioner.situation)
  const operationalConstraint = text(practitioner.operational_constraint)
  const practitionerDetail = text(practitioner.practitioner_only_detail)
  const decisionIntervention = text(practitioner.decision_intervention)
  const observableResult = text(result.summary)
  const postText = buildPractitionerPost({
    situation,
    practitionerDetail,
    operationalConstraint,
    decisionIntervention,
    observableResult,
    approvedPublicDetails,
    practicalTakeaway,
    cta,
  })
  if (postText.length < 800 || postText.length >= 1800) {
    return {
      item: input.socialContent,
      update: null,
      blockers: [`[practitioner_copy_shape_invalid] Approved inputs produced ${postText.length} characters; revise the source packet so the deterministic short-form draft is 800-1,799 characters.`],
    }
  }

  const experiment = performanceReference!.experiment_tags!
  const receiptBasis = {
    social_content_id: text(input.socialContent.id),
    evidence_id: text(source.id),
    evidence_updated_at: text(source.updated_at),
    framework,
    performance_reference_id: performanceReference!.id,
    generated_at: input.generatedAt,
  }
  const quality = {
    version: PRACTITIONER_CONTENT_QUALITY_VERSION,
    evidence_packet: {
      status: 'approved',
      situation,
      operational_constraint: operationalConstraint,
      practitioner_only_detail: practitionerDetail,
      decision_intervention: decisionIntervention,
      observable_result: {
        status: text(result.status),
        summary: observableResult,
        metric: text(result.metric) || null,
      },
      approved_public_details: approvedPublicDetails,
      supported_claims: supportedClaims,
      disclosure_boundary: {
        classification: 'anonymized',
        summary: text(boundary.summary),
        prohibited_details: strings(boundary.prohibited_details),
      },
      source_provenance: [{
        source_id: text(source.id),
        source_type: 'approved_social_content_research_packet',
        label: text(source.title) || text(source.source_url),
        approved_for_public_use: true,
      }],
      redaction_receipt: {
        receipt_id: text(redaction.receipt_id),
        status: 'passed',
        reviewed_at: text(redaction.reviewed_at),
        redactions: strings(redaction.redactions),
        unresolved_identifier_types: [],
      },
    },
    framework_application: {
      receipt_id: `automatic-framework-${hash(receiptBasis).slice(0, 16)}`,
      status: 'applied',
      applied_at: input.generatedAt,
      selected_framework: {
        framework_type: frameworkType,
        hook_type: hookType,
        proof_pattern: proofPattern,
        cta_pattern: ctaPattern,
        approved_pattern_id: text(source.id),
        approved_pattern_source: text(source.source_url),
      },
      copy_beats: {
        hook_tension: situation,
        practitioner_scene: situation,
        operational_constraint: operationalConstraint,
        decision_mechanism: decisionIntervention,
        proof_result_boundary: observableResult,
        practical_takeaway: practicalTakeaway,
        cta,
      },
      voice_calibration: {
        status: 'applied',
        reference_ids: voiceReferences.map(reference => reference.id),
        principles_applied: ['Open with a concrete operating burden.', 'Move from the system problem to a usable operator test.'],
      },
      performance_calibration: {
        status: 'applied',
        reference_ids: [performanceReference!.id],
        fallback_reason: null,
        causal_claim_boundary: 'correlational_only',
      },
      content_shape: {
        format: 'justified_short_form',
        target_min_characters: 800,
        target_max_characters: 1799,
        short_form_justification: 'Automatic preparation uses a bounded practitioner field note when the approved source record supports a concise operating case.',
      },
    },
    deterministic_visual: {
      system_version: 'amadutown_deterministic_v1',
      visual_type: 'architecture',
      template: 'constraint_decision_result',
      aspect_ratio: practitionerAspectRatio(input.channel),
      eyebrow: 'Field note',
      headline: text(pattern.visual_headline) || text(input.insight.title),
      evidence_lines: approvedPublicDetails.slice(0, 3),
      result_label: text(result.status) === 'observed' ? 'Observed result' : 'Metric pending',
      argument_map: {
        context: situation,
        constraint: operationalConstraint,
        decision_mechanism: decisionIntervention,
        result_boundary: observableResult,
        practical_takeaway: practicalTakeaway,
      },
      visual_rationale: `Map the approved operating context, constraint, decision, bounded result, and practical takeaway from research packet ${text(source.id)}.`,
      architecture: {
        nodes: [
          { id: 'constraint', label: 'Constraint', body: operationalConstraint },
          { id: 'decision', label: 'Human decision', body: decisionIntervention },
          { id: 'result', label: 'Bounded result', body: observableResult },
        ],
        connectors: [
          { from: 'constraint', to: 'decision', label: 'Stable rules' },
          { from: 'decision', to: 'result', label: 'Owned decision' },
        ],
      },
      candidate: {
        candidate_id: `automatic-visual-${hash(receiptBasis).slice(0, 16)}`,
        status: 'in_review',
        renderer: 'html_svg',
        artifact_url: null,
      },
      art_direction_receipt: {
        provider: 'none',
        model: null,
        receipt_id: `local-deterministic-${hash({ ...receiptBasis, visual: true }).slice(0, 16)}`,
        status: 'not_called',
      },
    },
  }
  const ragContext = record(input.socialContent.rag_context)
  const nextRagContext = {
    ...ragContext,
    source: 'social_content_calendar_authorization',
    source_type: 'social_content_calendar_item',
    calendar_item_id: text(input.metadata.calendar_item_id),
    campaign_id: text(input.metadata.campaign_id),
    campaign_phase: text(input.metadata.campaign_phase),
    channel: input.channel,
    publish_gate: 'draft_only',
    external_execution_enabled: false,
    approval_boundary: 'Internal draft handoff only. This does not publish, schedule externally, upload, call media providers, or create public content.',
    practitioner_content_quality: quality,
    content_calibration: {
      ...record(ragContext.content_calibration),
      experiment_tags: {
        ...experiment,
        channel: input.channel,
        visual_treatment: 'deterministic_constraint_decision_result',
      },
    },
  }
  const hormoziFramework = {
    framework_type: frameworkType,
    hook_type: hookType,
    proof_pattern: proofPattern,
    cta_pattern: ctaPattern,
  }
  const item = {
    ...input.socialContent,
    post_text: postText,
    cta_text: cta,
    framework_visual_type: 'architecture',
    hormozi_framework: hormoziFramework,
    rag_context: nextRagContext,
  }
  return {
    item,
    blockers: [],
    update: {
      expected_updated_at: text(input.socialContent.updated_at),
      values: {
        post_text: postText,
        cta_text: cta,
        framework_visual_type: 'architecture',
        hormozi_framework: hormoziFramework,
        rag_context: nextRagContext,
      },
    },
  }
}

function reviewPriority(value: unknown): ReviewRow['priority'] {
  return value === 'urgent' || value === 'high' || value === 'low' ? value : 'medium'
}

function reviewTriggerAt(calendar: Row) {
  return preparationDeadline({ scheduled_for: text(calendar.scheduled_for), metadata: calendar.metadata }) || ''
}

function claimIsActive(value: unknown, lineage: string, now: Date) {
  const claim = record(value)
  return claim.status === 'preparing'
    && claim.lineage === lineage
    && Number.isFinite(Date.parse(text(claim.claimed_at)))
    && Date.parse(text(claim.claimed_at)) > now.getTime() - CLAIM_LEASE_MS
}

function packetReadiness(input: {
  insight: Row
  metadata: Row
  socialContent: PractitionerQualityInput & Row
  evidence: Row[]
  channel: string
  generatedAt: string
  calibrationReferences: SocialContentCalibrationReference[]
  youtubeDescriptionResearchPackets: Row[]
}) {
  const enriched = enrichCampaignReviewInsight({ insight: input.insight, metadata: input.metadata })
  // Standard Instagram is a review of the existing carousel. The intelligence
  // builder creates a Reel and the practitioner builder can rewrite the queue.
  const drafts = input.channel === 'instagram' || input.channel === 'facebook' ? null : buildLinkedInYoutubeReviewDrafts({
    insight: enriched.insight,
    generatedAt: input.generatedAt,
    latestFeedback: record(input.metadata.autoresearch_feedback_latest),
    calibrationReferences: input.calibrationReferences,
    youtubeDescriptionResearchPackets: input.youtubeDescriptionResearchPackets,
  })
  const copyQualityGate = drafts
    ? validateSocialPublicCopyFields(socialChannelReviewPublicCopyFields(drafts))
    : validateSocialContentFinalCopyQuality(input.socialContent)
  const enrichmentReceipt = buildSocialContentEnrichmentReceipt({
    insight: enriched.insight,
    copyQualityGate,
    generatedAt: input.generatedAt,
    synthesizedCampaignFields: enriched.synthesizedFields,
    calibrationReferences: input.calibrationReferences,
  })
  const draft = drafts && isSocialContentIntelligenceChannel(input.channel) ? drafts[input.channel] : null
  if (!draft && input.channel !== 'instagram' && input.channel !== 'facebook') {
    return { packet: null, blockers: ['This channel needs a manual Social Content review.'], practitionerGate: null, socialContentUpdate: null, recoveryTarget: 'social_insights' as const }
  }
  if (draft) draft.enrichment_receipt = enrichmentReceipt
  const item = input.socialContent
  const packet = draft ?? {
    channel: input.channel, generated_at: input.generatedAt, approval_status: 'in_review',
    shared_source: { content_updated_at: item.updated_at, scheduled_for: record(item.rag_context).scheduled_for },
    fields: {
      content_format: input.channel === 'facebook' ? 'single_image' : 'carousel', post_text: item.post_text, cta: item.cta_text, cta_url: item.cta_url,
      hashtags: item.hashtags, carousel_slides: item.carousel_slides, carousel_slide_urls: item.carousel_slide_urls,
    } as Record<string, unknown>,
    enrichment_receipt: enrichmentReceipt, side_effects: REVIEW_SIDE_EFFECTS,
  }
  const youtubeDescriptionReadiness = input.channel === 'youtube'
    ? validateYouTubeDescriptionReviewPacket(draft)
    : null
  const preparation = draft ? buildAutomaticPractitionerContent(input)
    : { item, update: null, blockers: requiresPractitionerContentQuality(item) ? [] : ['Attach the passing practitioner evidence and redaction receipt to the existing carousel.'] }
  const practitionerGate = preparation.blockers.length
    ? null
    : validatePractitionerContentQuality(preparation.item)
  const privacyNotes = draft ? draft.orchestration_evidence?.visual_reinforcement.privacy_notes ?? []
    : input.evidence.map(row => text(row.privacy_notes).trim()).filter(Boolean)
  const blockers = [
    ...enrichmentReceipt.blockers,
    ...(enrichmentReceipt.checks.research_frameworks.status === 'passed' ? [] : ['Approved usable-framework receipt is missing.']),
    ...(enrichmentReceipt.checks.voice_calibration.status === 'passed' ? [] : ['Approved voice-calibration receipt is missing.']),
    ...(enrichmentReceipt.checks.editorial_challenger.status === 'passed' ? [] : ['Editorial challenger checks did not pass.']),
    ...(copyQualityGate.status === 'passed' ? [] : copyQualityGate.findings.map(finding => `${finding.label} in ${finding.field}.`)),
    ...(privacyNotes.length ? [] : ['Privacy and source-use boundary is missing.']),
    ...(Object.values(packet.side_effects).every(value => value === false) ? [] : ['External execution must remain disabled.']),
    ...(youtubeDescriptionReadiness?.blockers ?? []),
    ...preparation.blockers,
    ...(preparation.blockers.length
      ? []
      : !practitionerGate
        ? [`Practitioner content quality marker ${PRACTITIONER_CONTENT_QUALITY_VERSION} could not be prepared for the linked Social Content draft.`]
        : practitionerGate.status === 'passed'
          ? []
          : practitionerGate.findings.map(finding => `[${finding.code}] ${finding.message}`)),
  ]
  if (practitionerGate?.status === 'passed') {
    packet.fields.canonical_practitioner_copy = {
      post_text: preparation.item.post_text,
      cta_text: preparation.item.cta_text,
      hormozi_framework: preparation.item.hormozi_framework,
    }
    if (input.channel === 'linkedin' || input.channel === 'x') {
      packet.fields.post_text = preparation.item.post_text
      packet.fields.cta = preparation.item.cta_text
    }
    packet.fields.practitioner_content_quality = practitionerGate.record
    packet.fields.practitioner_quality_receipt = {
      version: PRACTITIONER_CONTENT_QUALITY_VERSION,
      status: practitionerGate.status,
      specificity_result: practitionerGate.specificity_result,
      matched_public_details: practitionerGate.matched_public_details,
      validated_at: input.generatedAt,
      social_content_id: text(preparation.item.id),
    }
  }
  return {
    packet,
    blockers: [...new Set(blockers)],
    practitionerGate,
    socialContentUpdate: preparation.update,
    recoveryTarget: preparation.blockers.length ? 'social_insights' as const : 'social_content' as const,
  }
}
function reviewNotification(id: string, window: ReviewWindow, calendarItemIds: string[]) {
  const input: AgentSlackNotificationInput = { kind: 'review_ready', goalId: 'social-content-calendar', calendarItemIds, dedupeKey: `campaign-review:${id}:${window.key}`, triggerSource: 'campaign_review_backlog' }
  return { ...input, review_path: `/admin/campaigns/${encodeURIComponent(id)}?tab=content-calendar`, delivery_enabled: false, status: 'in_review' }
}
function checked<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data
}
async function byIds(table: string, ids: string[]): Promise<Row[]> {
  ids = [...new Set(ids)]
  if (!ids.length) return []
  if (ids.length > 500) throw new Error('Too many linked records. Narrow the campaign before preparing a batch.')
  return checked(await supabaseAdmin.from(table).select('*').in('id', [...new Set(ids)])) || []
}
async function load(campaignId: string, now = new Date()) {
  const campaign: Row = checked(await supabaseAdmin.from('attraction_campaigns').select('*').eq('id', campaignId).single())
  const calendar: Row[] = (checked<Row[]>(await supabaseAdmin.from('social_content_calendar_items').select('*').eq('campaign_id', campaignId).order('created_at').order('id').limit(503)) || [])
    .filter(row => !isEvidenceRepairCanaryId(text(row.id), 'calendar'))
  if (calendar.length > 500) throw new Error('Campaign exceeds the 500-item review scan. Narrow the calendar before preparing.')
  const workIds = calendar.map(c => text(record(record(c.metadata).platform_draft_handoff).work_item_id)).filter(Boolean)
  const works = await byIds('agent_work_items', workIds)
  const evidenceIds = works.flatMap(w => Array.isArray(record(w.metadata).research_packet_ids) ? record(w.metadata).research_packet_ids as string[] : []).filter(id => typeof id === 'string')
  const [evidence, drafts, calibrationResult, youtubeDescriptionResult] = await Promise.all([
    byIds('social_content_research_packets', evidenceIds),
    byIds('social_content_queue', calendar.map(c => text(c.social_content_id)).filter(Boolean)),
    supabaseAdmin
      .from('social_content_queue')
      .select('id, platform, status, post_text, cta_text, hashtags, topic_extracted, rag_context, content_pillar, target_platforms, published_at, updated_at, created_at')
      .in('status', ['published', 'approved'])
      .order('updated_at', { ascending: false })
      .limit(16),
    supabaseAdmin
      .from('social_content_research_packets')
      .select('id, source_url, platform, creator_name, creator_handle, title, caption, metrics, actor_metadata, outlier_score, pattern_packet, pattern_status, retrieved_at')
      .in('platform', ['youtube', 'youtube_shorts'])
      .eq('pattern_status', 'usable_framework')
      .order('outlier_score', { ascending: false })
      .order('retrieved_at', { ascending: false })
      .limit(100),
  ])
  const calibrationRows = checked(calibrationResult) as SocialContentCalibrationHistoryRow[]
  const calibrationReferences = selectSocialContentHistoryReferences(calibrationRows, 3)
  const youtubeDescriptionResearchPackets = checked(youtubeDescriptionResult) as Row[]
  const [reviews, carousels, candidateInputs] = await Promise.all([
    campaignCalendarReviews(supabaseAdmin, drafts, now),
    loadCarouselEvidence(calendar, drafts, supabaseAdmin), loadCarouselCandidateInputs(calendar, drafts, works, evidence),
  ])
  const facebookEvidence = new Map<string, string>()
  for (const item of calendar.filter(row => row.channel === 'facebook' && row.authorization_status === 'authorized')) {
    const meta = record(item.metadata)
    const work = works.find(row => row.id === record(meta.platform_draft_handoff).work_item_id)
    const queue = drafts.find(row => row.id === item.social_content_id)
    if (!work || !queue || !text(meta.open_brain_receipt_id)) continue
    try {
      const digest = await verifyFacebookEvidence(supabaseAdmin, {
        calendar: item, queue, work, receiptId: text(meta.open_brain_receipt_id), now,
      })
      if (digest === meta.facebook_evidence_digest) facebookEvidence.set(item.id, digest)
    } catch { /* A missing or changed fact leaves this row blocked. */ }
  }
  return { campaign, calendar, works, evidence, drafts, calibrationReferences, youtubeDescriptionResearchPackets, carousels, candidateInputs, reviews, facebookEvidence }
}
type Snapshot = Awaited<ReturnType<typeof load>>
type CarouselPacket = NonNullable<ReturnType<typeof buildCarouselCandidate>['packet']>
function project(s: Snapshot, now: Date, pending?: Map<string, CarouselPacket>): ReviewProjection {
  const anchor = s.calendar[0]
  const config = reviewCadence(record(anchor?.metadata).campaign_review_cadence)
  const horizonStart = now.getTime() - REVIEW_LOOKBACK_MS
  const end = new Date(Math.min(now.getTime() + config.horizon_days * 86400000, Date.parse(s.campaign.ends_at) || Infinity)).toISOString()
  const rows: ReviewRow[] = []
  const seen = new Set<string>()
  for (const c of s.calendar) {
    if (['completed', 'cancelled'].includes(c.due_status)) continue
    const cm = record(c.metadata)
    // The calendar event is the delivery deadline. Preparation starts earlier.
    const due = reviewTriggerAt(c)
    if (!Number.isFinite(Date.parse(due)) || Date.parse(due) < horizonStart || Date.parse(due) > Date.parse(end)) continue
    if (Number.isFinite(Date.parse(s.campaign.ends_at)) && Date.parse(c.scheduled_for) > Date.parse(s.campaign.ends_at)) continue
    const wid = text(record(cm.platform_draft_handoff).work_item_id)
    const w = s.works.find(w => w.id === wid), wm = record(w?.metadata), insight = record(wm.insight)
    const ids = (Array.isArray(wm.research_packet_ids) ? wm.research_packet_ids.filter(id => typeof id === 'string') as string[] : []).sort()
    const evidence = ids.map(id => s.evidence.find(e => e.id === id))
    const freshness = evidence.map(row => sourceFreshness(row,
      c.channel === 'facebook' && s.facebookEvidence.has(c.id) ? record(cm.facebook_evidence) : undefined))
    const sourceExpiresAt = freshness.length && freshness.every(item => item.expiresAt)
      ? new Date(Math.min(...freshness.map(item => Date.parse(item.expiresAt!)))).toISOString() : null
    const lanes = record(wm.channel_lanes), lane = record(lanes[c.channel]), packet = record(lane.draft_packet)
    const draft = s.drafts.find(d => d.id === c.social_content_id)
    const carousel = c.channel === 'instagram' && draft?.content_format === 'carousel'
    const carouselEvidence = carousel ? s.carousels.get(c.social_content_id) : undefined
    const seed = carousel && isCarouselSeed(draft)
    const review = s.reviews.get(c.id)
    const history = seed ? s.candidateInputs.get(c.id) : undefined
    const { publish_preparation, ...calendarInputs } = cm
    const previous = record(publish_preparation)
    const saved = record(record(wm.rolling_review)[c.channel])
    const lineage = hash({
      campaign: s.campaign.id,
      calendar: c.id,
      ...(!seed && { five_reviews: review?.version ?? 'unverified' }),
      phase: c.campaign_phase,
      channel: c.channel,
      work: wid,
      social: c.social_content_id,
      evidence,
      ...(c.channel === 'facebook' && { facebook_evidence_digest: s.facebookEvidence.get(c.id) ?? null }),
      insight,
      title: c.title,
      angle: c.planned_angle,
      feedback: wm.autoresearch_feedback_latest,
      canonical_content: draft ? {
        post_text: draft.post_text,
        cta_text: draft.cta_text,
        voiceover_text: draft.voiceover_text,
        youtube_title: draft.youtube_title,
        youtube_description: draft.youtube_description,
        hormozi_framework: draft.hormozi_framework,
        practitioner_content_quality: record(draft.rag_context).practitioner_content_quality,
        content_calibration: record(draft.rag_context).content_calibration,
      } : null,
      calibration_references: seed ? undefined : s.calibrationReferences,
      ...(carousel && { carousel: {
        scheduled_for: c.scheduled_for, trigger_at: due, due_status: c.due_status,
        handoff_time: wm.scheduled_for, handoff_source: w?.source_id, external_execution_enabled: wm.external_execution_enabled,
        calendarInputs, draft, carouselEvidence,
        ...(seed && { history, work_version: w?.updated_at, work_status: w?.status, product_identity: s.campaign.product_identity,
          campaign_product: s.campaign.metadata?.product_identity, candidate_policy: 'instagram-draft-v1' }),
      } }),
    })
    const candidate = seed && draft && w && wid && Date.parse(due) <= now.getTime()
      ? buildCarouselCandidate({
        campaign: s.campaign, calendar: c, work: w, item: draft, sources: evidence, history, evidence: carouselEvidence, now,
        untouched: isUntouchedPractitionerScaffold({ socialContent: draft as PractitionerQualityInput & Row, insight, channel: c.channel }),
      }) : null
    const carouselBlocker = seed ? candidate?.blocker ?? 'Wait for the carousel preparation deadline.'
      : carousel && draft && w && wid
      ? carouselPreparationBlocker(c, w, draft, carouselEvidence, evidence, now) : ''
    let href = wid ? `/admin/agents/social-insights/${encodeURIComponent(wid)}?channel=${encodeURIComponent(c.channel)}` : `/admin/agents/content-intelligence?section=calendar&calendar_item=${encodeURIComponent(c.id)}#content-calendar-gate`
    if (carousel) href = `/admin/social-content/${encodeURIComponent(c.social_content_id)}?step=copy`
    if (seed) href = `/admin/agents/content-intelligence?section=calendar&calendar_item=${encodeURIComponent(c.id)}#content-calendar-gate`
    let reason = '', state: ReviewRow['state'] = 'eligible'
    if (s.campaign.status !== 'active') reason = 'Activate the campaign before preparing review batches.'
    else if (c.authorization_status !== 'authorized') reason = 'Authorize this calendar handoff.'
    else if (!w || w.source_type !== 'social_content_calendar_authorization' || wm.draft_handoff_only !== true || wm.calendar_item_id !== c.id || wm.campaign_id !== s.campaign.id || wm.social_content_id !== c.social_content_id || wm.channel !== c.channel || wm.campaign_phase !== c.campaign_phase) reason = 'Recover the authorized calendar handoff.'
    else if (wm.external_execution_enabled === true || Object.keys(REVIEW_SIDE_EFFECTS).some(key => record(wm.side_effects)[key] === true)) reason = 'This handoff has external execution enabled; review its existing controls.'
    else if (c.channel === 'facebook' && !s.facebookEvidence.has(c.id)) reason = 'Recheck the exact Facebook source, scored research, momentum and saved-version binding.'
    else if (!carousel && c.channel !== 'facebook' && !isSocialContentIntelligenceChannel(c.channel)) reason = 'This channel needs a manual Social Content review.'
    else if (!c.social_content_id || !draft) reason = 'Recover the linked Social Content draft.'
    else if (carouselBlocker) reason = carouselBlocker
    else if (!['draft', 'approved', 'scheduled', 'published'].includes(draft.status)) reason = 'Recover the rejected Social Content draft before preparing.'
    else if (!ids.length || evidence.some((e, index) => !e || e.status !== 'approved' || e.pattern_status !== 'usable_framework' || !text(e.source_url) || !Number.isFinite(e.outlier_score) || !Object.keys(record(e.pattern_packet)).length || !freshness[index].expiresAt || Date.parse(freshness[index].expiresAt) <= now.getTime())) {
      const usable = evidence.filter((e, index) => e && e.status === 'approved' && e.pattern_status === 'usable_framework' && text(e.source_url) && Number.isFinite(e.outlier_score) && Object.keys(record(e.pattern_packet)).length && freshness[index].expiresAt && Date.parse(freshness[index].expiresAt) > now.getTime()).length
      const stale = freshness.filter(item => item.expiresAt && Date.parse(item.expiresAt) <= now.getTime()).length
      const undated = freshness.filter(item => item.status === 'missing' || item.status === 'malformed').length
      const unscored = evidence.filter(e => e && !Number.isFinite(e.outlier_score)).length
      reason = `Current approved, attributable, outlier-scored usable-framework research packets observed: ${usable}; required: ${Math.max(1, ids.length)}. Stale packets observed: ${stale}; required: 0. Undated freshness windows observed: ${undated}; required: 0. Unscored packets observed: ${unscored}; required: 0. Refresh or replace the linked research evidence in Social Insights.`
    }
    else if (!Object.keys(insight).length) reason = 'Link approved evidence to complete the insight.'
    else if ((!carousel && ['approved', 'published', 'scheduled'].includes(draft.status)) || lane.status === 'approved') state = 'reviewed'
    else if (lane.status === 'blocked' && !text(lane.decision_note)) reason = 'Add revision feedback in the existing review panel.'
    if (reason === 'Authorize this calendar handoff.' || reason === 'Recover the authorized calendar handoff.') href = `/admin/agents/content-intelligence?section=calendar&calendar_item=${encodeURIComponent(c.id)}#content-calendar-gate`
    if ((reason === 'This channel needs a manual Social Content review.' || reason === 'Recover the rejected Social Content draft before preparing.') && c.social_content_id) href = `/admin/social-content/${encodeURIComponent(c.social_content_id)}`
    const claim = record(record(wm.rolling_review_claims)[c.channel])
    if (!reason && candidate?.packet) {
      const contentVersion = hash({ packet: candidate.packet, lineage })
      if (previous.status === 'draft_review') {
        if (previous.evidence_version !== lineage || previous.source_lineage !== lineage || previous.content_version !== contentVersion
          || previous.work_item_id !== wid || previous.social_content_id !== draft?.id
          || previous.content_updated_at !== draft?.updated_at || previous.source_expires_at !== sourceExpiresAt
          || previous.external_execution_enabled !== false || previous.review_path !== href
          || !(Date.parse(text(previous.prepared_at)) <= now.getTime())
          || previous.scheduled_for !== c.scheduled_for || previous.trigger_at !== due
          || hash(previous.draft_packet ?? null) !== hash(candidate.packet)) {
          reason = 'The carousel draft or its source binding changed. Reconcile the existing candidate before replacing it.'
        } else state = 'draft_review'
      } else pending?.set(c.id, candidate.packet)
    }
    if (!reason && carousel && previous.status === 'ready'
      && (previous.scheduled_for !== c.scheduled_for || previous.trigger_at !== due
        || previous.source_lineage !== lineage || previous.evidence_version !== lineage
        || previous.content_version !== saved.content_version || previous.source_expires_at !== sourceExpiresAt
        || previous.social_content_id !== draft?.id || previous.content_updated_at !== draft?.updated_at
        || lane.status !== 'in_review' || packet.approval_status !== 'in_review')) {
      reason = 'Recheck the existing Instagram preparation. The calendar time or reviewed version has changed.'
    }
    if (!reason && carousel && previous.status === 'blocked' && previous.evidence_version === lineage) {
      reason = (!seed && text(previous.blocker)) || 'Resolve the Instagram preparation blocker before retrying this evidence version.'
    }
    if (!reason && state === 'eligible' && lane.status === 'in_review' && packet.approval_status === 'in_review') {
      const source = record(packet.shared_source)
      const packetFields = record(packet.fields)
      const practitionerReceipt = record(packetFields.practitioner_quality_receipt)
      const practitionerRecord = record(packetFields.practitioner_content_quality)
      const existingMatches = source.calendar_item_id === c.id && source.work_item_id === wid && source.campaign_id === s.campaign.id && source.social_content_id === c.social_content_id && source.channel === c.channel
      const practitionerReceiptAttached = practitionerReceipt.version === PRACTITIONER_CONTENT_QUALITY_VERSION
        && practitionerReceipt.status === 'passed'
        && practitionerReceipt.social_content_id === c.social_content_id
        && practitionerRecord.version === PRACTITIONER_CONTENT_QUALITY_VERSION
      if (!practitionerReceiptAttached) {
        reason = 'The prepared packet is missing its passed practitioner-quality receipt. Resolve the linked Social Content checks, then prepare it again.'
        state = 'blocked'
      } else if (carousel && (packet.channel !== 'instagram' || source.content_updated_at !== draft?.updated_at
        || saved.content_version !== hash({ packet, lineage }) || Date.parse(text(saved.prepared_at)) > now.getTime())) {
        reason = 'Recheck the Instagram carousel. Its packet, evidence version or scheduled time has changed.'
      } else if (existingMatches && saved.lineage === lineage && saved.content_version === hash({ packet, lineage }) && Number.isFinite(Date.parse(text(saved.prepared_at))) && saved.trigger_at === due && saved.source_expires_at === sourceExpiresAt && Number.isFinite(Date.parse(text(saved.source_expires_at))) && Date.parse(text(saved.source_expires_at)) > now.getTime() && saved.review_path === `/admin/social-content/${encodeURIComponent(c.social_content_id)}?step=copy`) state = 'ready'
      else { reason = 'The prepared packet lacks a current version, trigger, or exact calendar binding. Recheck the source and revise it in the existing review panel.'; state = 'blocked' }
    }
    if (reason.startsWith('The prepared packet is missing its passed practitioner-quality receipt.') && c.social_content_id) {
      href = `/admin/social-content/${encodeURIComponent(c.social_content_id)}?step=copy`
    }
    if (!reason && state === 'eligible' && claimIsActive(claim, lineage, now)) {
      reason = 'Preparation is already in progress. Retry after the five-minute claim lease expires.'
    }
    // A seed may still produce internal copy. A new or reused review packet
    // must bind to independent results for the saved, final creative.
    if (!reason && !seed && state !== 'reviewed' && draft && (!review || review.blocker)
      && !(state === 'eligible' && !carousel && isUntouchedPractitionerScaffold({
        socialContent: draft as PractitionerQualityInput & Row, insight, channel: c.channel,
      }))) {
      reason = review?.blocker || REVIEW_REQUIRED
      href = `/admin/social-content/${encodeURIComponent(draft.id)}?step=copy`
    }
    // One work/draft/channel lineage can never inflate coverage through duplicate calendar rows.
    const dedupe = [`work:${wid}:${c.channel}`, `draft:${c.social_content_id}:${c.channel}`]
    if (!reason && dedupe.some(key => seen.has(key))) reason = 'Duplicate handoff lineage; use the linked review record.'
    if (!reason) dedupe.forEach(key => seen.add(key))
    if (reason) state = 'blocked'
    rows.push({
      id: c.id,
      title: c.title,
      channel: c.channel,
      ...(c.channel === 'facebook' && (Object.prototype.hasOwnProperty.call(cm, 'facebook_evidence')
        || Object.prototype.hasOwnProperty.call(cm, 'facebook_evidence_digest')) && { internal_review_only: true }),
      ...(carousel && { content_format: 'carousel' }),
      phase: c.campaign_phase,
      scheduled_for: text(c.scheduled_for),
      trigger_at: due,
      priority: reviewPriority(cm.review_priority),
      state,
      reason,
      href: s.campaign.status !== 'active' ? `/admin/campaigns/${encodeURIComponent(s.campaign.id)}` : href,
      work_item_id: wid || null,
      social_content_id: c.social_content_id,
      evidence_ids: ids,
      lineage,
      source_expires_at: sourceExpiresAt,
      prepared_window: text(state === 'draft_review' ? previous.window : saved.window) || null,
      content_version: text(state === 'draft_review' ? previous.content_version : saved.content_version) || null,
      ...(state === 'draft_review' && candidate?.packet && { draft_candidate: candidate.packet }),
    })
  }
  rows.sort((a, b) => PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority] || a.trigger_at.localeCompare(b.trigger_at) || a.id.localeCompare(b.id))
  const ready = rows.filter(r => r.state === 'ready').length
  return { campaign: { id: s.campaign.id, name: s.campaign.name, status: s.campaign.status }, config, anchor_id: anchor?.id || null, batch_remaining: Math.max(0, nextReviewWindow(now, config).limit - rows.filter(r => r.prepared_window === nextReviewWindow(now, config).key).length), rows, ready, eligible: rows.filter(r => r.state === 'eligible').length, blocked: rows.filter(r => r.state === 'blocked').length, gap: Math.max(0, config.target_ready - ready), coverage_days: new Set(rows.filter(r => r.state === 'ready').map(r => new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(new Date(r.scheduled_for)))).size, horizon_end: end, next_batch: nextReviewWindow(now, config), next_refresh: reviewWindows(now, config).find(w => w.kind === 'refresh' && Date.parse(w.at) >= now.getTime())!, side_effects: REVIEW_SIDE_EFFECTS }
}
export async function getCampaignReviewBacklog(id: string, now = new Date()) { return project(await load(id, now), now) }

async function syncDueCalendarPreparation(
  snapshot: Snapshot,
  projection: ReviewProjection,
  now: Date,
  preparationBlockers: Array<{ calendar_item_id: string; reason: string; recovery_action: string }> = [],
  selectedCalendarItemIds: ReadonlySet<string> = new Set(),
) {
  const receipts: Array<{ calendar_item_id: string; state: 'ready' | 'blocked'; content_version: string | null; evidence_version: string }> = []
  for (const row of projection.rows) {
    if (selectedCalendarItemIds.size && !selectedCalendarItemIds.has(row.id)) continue
    const preparationBlocker = preparationBlockers.find(item => item.calendar_item_id === row.id)
    if (row.state !== 'ready' && row.state !== 'blocked' && !preparationBlocker) continue
    if (Date.parse(row.trigger_at) > now.getTime()) continue
    const calendar = snapshot.calendar.find(item => item.id === row.id)
    if (!calendar || calendar.authorization_status !== 'authorized' || !text(calendar.updated_at)) continue
    const metadata = record(calendar.metadata)
    const previous = record(metadata.publish_preparation)
    const queue = snapshot.drafts.find(d => d.id === row.social_content_id)
    // The central decision advances the queue version. Preserve the original
    // review receipt for final verification instead of writing a new blocker.
    if (metadata.instagram_carousel && previous.status === 'ready'
      && queue?.rag_context?.latest_internal_decision_receipt_id
      && queue.rag_context.current_gate === 'final_platform_submission_readiness') continue
    if (row.channel === 'instagram' && isCarouselSeed(snapshot.drafts.find(d => d.id === row.social_content_id))
      && metadata.publish_preparation != null && preservesPriorPreparation(previous)) continue
    const work = snapshot.works.find(item => item.id === row.work_item_id)
    const saved = record(record(work?.metadata).rolling_review)[row.channel]
    const review = record(saved)
    if (row.channel === 'instagram' && claimIsActive(record(record(work?.metadata).rolling_review_claims).instagram, row.lineage, now)) continue
    const ready = row.state === 'ready' && Boolean(row.social_content_id && row.content_version
      && review.lineage === row.lineage && review.content_version === row.content_version
      && Number.isFinite(Date.parse(text(review.prepared_at))) && review.trigger_at === row.trigger_at
      && review.source_expires_at === row.source_expires_at
      && Number.isFinite(Date.parse(text(row.source_expires_at))) && Date.parse(text(row.source_expires_at)) > now.getTime())
    const state = ready ? 'ready' : 'blocked'
    const blocker = ready ? null : preparationBlocker?.reason || row.reason || 'The existing packet lacks a current versioned receipt. Recheck the source and review the linked Social Content draft.'
    const recoveryPath = preparationBlocker?.recovery_action || row.href
    if (ready && previous.status === 'ready' && previous.social_content_id === row.social_content_id
      && previous.content_version === row.content_version && previous.source_lineage === row.lineage
      && previous.trigger_at === row.trigger_at && previous.scheduled_for === calendar.scheduled_for
      && previous.source_expires_at === row.source_expires_at) continue
    if (!ready && previous.status === 'blocked' && previous.evidence_version === row.lineage
      && (row.channel === 'instagram' || (previous.blocker === blocker && previous.recovery_action === recoveryPath))) continue
    // Count the changed evidence that recovered a blocked carousel once, even
    // when this cycle has already produced a ready work packet.
    const retryingCarousel = row.channel === 'instagram' && previous.status === 'blocked'
    const attempt = preparationAttempt({ previous, evidenceVersion: row.lineage, ready: ready && !retryingCarousel })
    const preparation = ready ? {
      status: 'ready', prepared_at: review.prepared_at, trigger_at: row.trigger_at,
      work_item_id: row.work_item_id, social_content_id: row.social_content_id,
      ...(row.channel === 'instagram' && { content_updated_at: snapshot.drafts.find(d => d.id === row.social_content_id)?.updated_at }),
      action: 'review_receipt_backed_social_content_package', review_path: review.review_path,
      content_version: row.content_version, source_lineage: row.lineage,
      source_expires_at: row.source_expires_at, source_freshness_status: 'fresh',
      evidence_version: row.lineage, retry_count: attempt.retryCount,
      scheduled_for: calendar.scheduled_for, preparation_deadline: row.trigger_at,
    } : {
      status: 'blocked', blocked_at: now.toISOString(), trigger_at: row.trigger_at,
      blocker, recovery_action: recoveryPath, source_lineage: row.lineage,
      evidence_version: row.lineage, retry_count: attempt.retryCount,
      rechecks_per_evidence_version: 1, next_recheck_condition: 'evidence_version_change',
      owner: 'chief-of-staff', scheduled_for: calendar.scheduled_for,
      preparation_deadline: row.trigger_at,
    }
    const updated = checked<Row[]>(await supabaseAdmin.from('social_content_calendar_items')
      .update({ updated_at: nextVersion(calendar.updated_at), metadata: { ...metadata, publish_preparation: preparation } })
      .eq('id', row.id).eq('updated_at', calendar.updated_at).select('id'))
    if (updated?.length) receipts.push({ calendar_item_id: row.id, state, content_version: ready ? row.content_version : null, evidence_version: row.lineage })
  }
  return receipts
}

export async function saveCampaignReviewCadence(id: string, value: unknown) {
  const config = reviewCadence(value), s = await load(id), anchor = s.calendar[0]
  if (!anchor) throw new Error('Generate the campaign calendar before setting its cadence.')
  const updated = checked<Row[]>(await supabaseAdmin.from('social_content_calendar_items').update({ updated_at: nextVersion(anchor.updated_at), metadata: { ...record(anchor.metadata), campaign_review_cadence: config } }).eq('id', anchor.id).eq('updated_at', anchor.updated_at).select('id'))
  if (!updated?.length) throw new Error('Calendar changed. Refresh and save the cadence again.')
  return getCampaignReviewBacklog(id)
}

export async function prepareCampaignReviewBatch(id: string, options: {
  now?: Date
  scheduled?: boolean
  dryRun?: boolean
  calendarItemIds?: string[]
  dueOnly?: boolean
  preserveSocialContent?: boolean
  syncCalendarPreparation?: boolean
} = {}) {
  const now = options.now ?? new Date(), s = await load(id, now), before = project(s, now)
  const selectedIds = new Set(options.calendarItemIds ?? [])
  const windows = reviewWindows(now, before.config)
  // Scheduled execution only runs today's elapsed review/refresh window. Manual preparation uses the next review window.
  const window: ReviewWindow | undefined = options.scheduled ? windows.find(w => Date.parse(w.at) <= now.getTime()) : before.next_batch
  if (!window || before.campaign.status !== 'active') return {
    ...before,
    prepared_count: 0,
    prepared_items: [],
    draft_review_items: [],
    blocked_items: [],
    would_prepare_count: 0,
    window: window || null,
    notification: null,
    calendar_receipts: options.syncCalendarPreparation && !options.dryRun
      ? await syncDueCalendarPreparation(s, before, now, [], selectedIds) : [],
    side_effects: REVIEW_SIDE_EFFECTS,
  }
  const used = before.rows.filter(r => r.prepared_window === window.key).length
  const candidates = before.rows.filter(r => (
    r.state === 'eligible'
      && r.prepared_window !== window.key
      && !(() => {
        const calendar = s.calendar.find(item => item.id === r.id)
        const previous = record(record(calendar?.metadata).publish_preparation)
        return previous.status === 'blocked' && previous.evidence_version === r.lineage
          && previous.trigger_at === r.trigger_at
      })()
      && (!selectedIds.size || selectedIds.has(r.id))
      && (!options.dueOnly || Date.parse(r.trigger_at) <= now.getTime())
  ))
    .sort((a, b) => {
      const priority = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]
      if (priority) return priority
      const blocked = (r: ReviewRow) => record(record(s.works.find(w => w.id === r.work_item_id)?.metadata).channel_lanes)[r.channel]
      const revision = window.kind === 'revision'
        ? Number(record(blocked(b)).status === 'blocked') - Number(record(blocked(a)).status === 'blocked')
        : 0
      return revision || a.trigger_at.localeCompare(b.trigger_at) || a.id.localeCompare(b.id)
    }).slice(0, Math.max(0, Math.min(
      window.limit - used,
      selectedIds.size ? selectedIds.size : before.gap,
    )))
  const preparedItems: Array<{ calendar_item_id: string; work_item_id: string; social_content_id: string | null; review_path: string; content_version: string; lineage: string; source_expires_at: string | null }> = []
  const blockedItems: Array<{ calendar_item_id: string; reason: string; recovery_action: string }> = []
  const draftRequests = new Map<string, string>()
  for (const candidate of candidates) {
    if (options.dryRun) continue
    if (candidate.channel === 'instagram' && isCarouselSeed(s.drafts.find(d => d.id === candidate.social_content_id))) {
      draftRequests.set(candidate.id, candidate.lineage)
      continue
    }
    // Re-read all linked evidence and authorization immediately before writing.
    let current = await load(id, now), live = project(current, now).rows.find(r => r.id === candidate.id)
    if (!live || live.state !== 'eligible' || live.lineage !== candidate.lineage) {
      if (live?.reason) blockedItems.push({ calendar_item_id: candidate.id, reason: live.reason, recovery_action: live.href })
      continue
    }
    let w = current.works.find(w => w.id === live!.work_item_id)!, wm = record(w.metadata)
    const evidence = current.evidence.filter(e => live!.evidence_ids.includes(e.id)).map(e => ({ ...e, packet_id: e.id }))
    const insight = { ...record(wm.insight), approved_research_patterns: evidence }
    if (live.channel !== 'instagram' && live.channel !== 'facebook' && !isSocialContentIntelligenceChannel(live.channel)) {
      blockedItems.push({
        calendar_item_id: live.id,
        reason: 'This channel needs a manual Social Content review.',
        recovery_action: live.href,
      })
      continue
    }
    const socialContent = current.drafts.find(draft => draft.id === live!.social_content_id)! as PractitionerQualityInput & Row
    const readiness = packetReadiness({
      insight,
      metadata: wm,
      socialContent,
      evidence,
      channel: live.channel,
      generatedAt: now.toISOString(),
      calibrationReferences: current.calibrationReferences,
      youtubeDescriptionResearchPackets: current.youtubeDescriptionResearchPackets,
    })
    if (!readiness.packet || readiness.blockers.length) {
      blockedItems.push({
        calendar_item_id: live.id,
        reason: readiness.blockers.join(' '),
        recovery_action: readiness.recoveryTarget === 'social_content' && live.social_content_id
          ? `/admin/social-content/${encodeURIComponent(live.social_content_id)}?step=copy`
          : live.href,
      })
      continue
    }
    if (readiness.socialContentUpdate && (options.scheduled || options.preserveSocialContent)) {
      blockedItems.push({
        calendar_item_id: live.id,
        reason: 'The linked Social Content copy needs a source-backed revision. Review it before automatic packet preparation; scheduled preparation preserves existing copy and assets.',
        recovery_action: live.social_content_id
          ? `/admin/social-content/${encodeURIComponent(live.social_content_id)}?step=copy`
          : live.href,
      })
      continue
    }
    if (readiness.socialContentUpdate) {
      const persisted = checked<Row[]>(await supabaseAdmin
        .from('social_content_queue')
        .update({
          ...readiness.socialContentUpdate.values,
          updated_at: nextVersion(readiness.socialContentUpdate.expected_updated_at),
        })
        .eq('id', socialContent.id)
        .eq('updated_at', readiness.socialContentUpdate.expected_updated_at)
        .select('*'))
      // Compare-and-swap loses safely to a concurrent editor or preparation run.
      if (!persisted?.length) continue
      current = await load(id, now)
      live = project(current, now).rows.find(row => row.id === candidate.id)
      if (!live || live.state !== 'eligible') {
        if (live?.reason) blockedItems.push({ calendar_item_id: candidate.id, reason: live.reason, recovery_action: live.href })
        continue
      }
      w = current.works.find(work => work.id === live!.work_item_id)!
      wm = record(w.metadata)
    }
    if (live.channel !== 'instagram' && live.channel !== 'facebook' && !isSocialContentIntelligenceChannel(live.channel)) continue
    const channel = live.channel
    const review = current.reviews.get(live.id)
    if (!review || review.blocker) {
      blockedItems.push({ calendar_item_id: live.id, reason: review?.blocker || REVIEW_REQUIRED, recovery_action: live.href })
      continue
    }
    const claimToken = hash({ calendar_item_id: live.id, lineage: live.lineage, trigger_at: live.trigger_at })
    const claimedMetadata = {
      ...wm,
      rolling_review_claims: {
        ...record(wm.rolling_review_claims),
        [channel]: {
          status: 'preparing',
          claim_token: claimToken,
          claimed_at: now.toISOString(),
          lineage: live.lineage,
          trigger_at: live.trigger_at,
          priority: live.priority,
        },
      },
    }
    const claimed = checked<Row[]>(await supabaseAdmin
      .from('agent_work_items')
      .update({ updated_at: nextVersion(w.updated_at), metadata: claimedMetadata })
      .eq('id', w.id)
      .eq('updated_at', w.updated_at)
      .select('*'))
    // Compare-and-swap loses safely to another claimant.
    if (!claimed?.length) continue

    const claimedWork = claimed[0]
    const claimedWorkMetadata = record(claimedWork.metadata)
    const packet = readiness.packet
    Object.assign(packet.shared_source, { campaign_id: id, calendar_item_id: live.id, work_item_id: w.id, social_content_id: live.social_content_id, evidence_ids: live.evidence_ids, campaign_phase: live.phase, channel: live.channel })
    const contentVersion = hash({ packet, lineage: live.lineage })
    const existingLanes = record(claimedWorkMetadata.channel_lanes)
    const lanes = channel === 'instagram' ? existingLanes : { ...existingLanes, ...normalizeSocialChannelLanes(existingLanes) }
    const channelLane = { ...record(lanes[channel]), status: 'in_review', draft_packet: packet, review_requested_at: now.toISOString(), updated_at: now.toISOString() }
    const reviewPath = live.social_content_id
      ? `/admin/social-content/${encodeURIComponent(live.social_content_id)}?step=copy`
      : `/admin/agents/social-insights/${encodeURIComponent(w.id)}?channel=${encodeURIComponent(channel)}`
    const updatedMetadata = {
      ...claimedWorkMetadata,
      channel_lanes: { ...lanes, [channel]: channelLane },
      rolling_review_claims: {
        ...record(claimedWorkMetadata.rolling_review_claims),
        [channel]: {
          ...record(record(claimedWorkMetadata.rolling_review_claims)[channel]),
          status: 'prepared',
          completed_at: now.toISOString(),
          content_version: contentVersion,
          source_expires_at: live.source_expires_at,
        },
      },
      rolling_review: {
        ...record(claimedWorkMetadata.rolling_review),
        [channel]: {
          lineage: live.lineage,
          content_version: contentVersion,
          source_expires_at: live.source_expires_at,
          window: window.key,
          prepared_at: now.toISOString(),
          trigger_at: live.trigger_at,
          priority: live.priority,
          status: 'in_review',
          review_path: reviewPath,
          notification: reviewNotification(id, window, [live.id]),
          side_effects: REVIEW_SIDE_EFFECTS,
        },
      },
      review_path: reviewPath,
      external_execution_enabled: false,
      side_effects: REVIEW_SIDE_EFFECTS,
    }
    const reviewBlocker = await calendarReviewBlocker(supabaseAdmin, text(socialContent.id), {
      calendarId: live.id, channel, expectedVersion: socialContent.updated_at, now,
    })
    if (reviewBlocker) {
      blockedItems.push({ calendar_item_id: live.id, reason: reviewBlocker, recovery_action: live.href })
      continue
    }
    const updated = checked<Row[]>(await supabaseAdmin
      .from('agent_work_items')
      .update({
        updated_at: nextVersion(claimedWork.updated_at),
        status: 'ready_for_review',
        blocker_summary: null,
        validation_summary: `Receipt-backed ${channel} package ${contentVersion.slice(0, 12)} is ready for Human QA.`,
        metadata: updatedMetadata,
      })
      .eq('id', w.id)
      .eq('updated_at', claimedWork.updated_at)
      .select('id'))
    // Final compare-and-swap loses safely to a concurrent review or revision.
    if (updated?.length) {
      preparedItems.push({
        calendar_item_id: live.id,
        work_item_id: w.id,
        social_content_id: live.social_content_id,
        review_path: reviewPath,
        content_version: contentVersion,
        lineage: live.lineage,
        source_expires_at: live.source_expires_at,
      })
    }
  }
  const scopedRows = s.calendar.filter(r => !selectedIds.size || selectedIds.has(r.id))
  const instagramOnly = scopedRows.length > 0 && scopedRows.every(r => r.channel === 'instagram')
  const campaignCandidates = options.dryRun || instagramOnly ? null : await reconcileCampaignPreparationCandidatesSafely({
    campaignIds: [id],
    triggerSource: options.scheduled ? 'scheduled_campaign_review_preparation' : 'campaign_review_preparation',
    now,
  })
  const afterSnapshot = options.dryRun ? s : await load(id, now)
  const pending = new Map<string, CarouselPacket>()
  const after = options.dryRun ? before : project(afterSnapshot, now, pending)
  const draftReviewItems: Array<{ calendar_item_id: string; content_version: string }> = []
  // Persist a candidate and its review state together on the authorized slot.
  // No work-item approval, submission receipt or queue patch is involved.
  for (const [calendarId, lineage] of draftRequests) {
    const row = after.rows.find(r => r.id === calendarId)
    const packet = pending.get(calendarId)
    const calendar = afterSnapshot.calendar.find(c => c.id === calendarId)
    if (!row || !packet || !calendar || row.state !== 'eligible' || row.lineage !== lineage
      || calendar.updated_at !== s.calendar.find(c => c.id === calendarId)?.updated_at) continue
    const metadata = record(calendar.metadata)
    const contentVersion = hash({ packet, lineage })
    const preparation = {
      status: 'draft_review', action: 'review_carousel_draft', draft_packet: packet, content_version: contentVersion,
      evidence_version: lineage, source_lineage: lineage, source_expires_at: row.source_expires_at,
      work_item_id: row.work_item_id, social_content_id: row.social_content_id, content_updated_at: packet.shared_source.content_updated_at,
      scheduled_for: row.scheduled_for, trigger_at: row.trigger_at, prepared_at: now.toISOString(),
      window: window.key, review_path: row.href, external_execution_enabled: false,
      retry_count: preparationAttempt({ previous: metadata.publish_preparation, evidenceVersion: lineage, ready: false }).retryCount,
    }
    const updated = checked<Row[]>(await supabaseAdmin.from('social_content_calendar_items')
      .update({ updated_at: nextVersion(calendar.updated_at), metadata: { ...metadata, publish_preparation: preparation } })
      .eq('id', row.id).eq('updated_at', calendar.updated_at).eq('authorization_status', 'authorized')
      .eq('due_status', 'planned').eq('scheduled_for', row.scheduled_for).eq('social_content_id', row.social_content_id)
      .eq('campaign_id', id).eq('channel', 'instagram').select('id'))
    if (!updated?.length) continue
    row.state = 'draft_review'
    row.draft_candidate = packet
    row.content_version = contentVersion
    row.prepared_window = window.key
    after.eligible--
    if (window.key === after.next_batch.key) after.batch_remaining = Math.max(0, after.batch_remaining - 1)
    draftReviewItems.push({ calendar_item_id: row.id, content_version: contentVersion })
  }
  const calendarReceipts = options.syncCalendarPreparation && !options.dryRun
    ? await syncDueCalendarPreparation(afterSnapshot, after, now, blockedItems, selectedIds) : []
  const confirmed = preparedItems.filter(item => after.rows.some(row => row.id === item.calendar_item_id
    && row.state === 'ready' && row.lineage === item.lineage && row.content_version === item.content_version))
  return {
    ...after,
    prepared_count: confirmed.length,
    prepared_items: confirmed,
    draft_review_items: draftReviewItems,
    blocked_items: blockedItems,
    would_prepare_count: candidates.length,
    window,
    notification: confirmed.length ? reviewNotification(id, window, confirmed.map(row => row.calendar_item_id)) : null,
    campaign_candidates: campaignCandidates,
    calendar_receipts: calendarReceipts,
    side_effects: REVIEW_SIDE_EFFECTS,
  }
}
