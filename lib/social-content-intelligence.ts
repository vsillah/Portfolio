import type { AgentWorkItem } from '@/lib/agent-work-items'
import type { SocialContentCopyQualityGate, SocialPublicCopyField } from '@/lib/social-content-lifecycle'
import {
  listSocialContentCalibrationReferences,
  type SocialContentCalibrationReference,
} from '@/lib/social-content-calibration-library'
import type { TopicTriggerCandidate, TopicTriggerPacket } from '@/lib/social-topic-backlog'
import {
  buildYouTubeOutlierDescriptionLibrary,
  type YouTubeDescriptionRemediationReceipt,
} from '@/lib/youtube-outlier-description-library'

export const SOCIAL_TOPIC_TRIGGER_SOURCE_TYPE = 'social_topic_trigger'

export const SOCIAL_VISUAL_QUALITY_STANDARD_VERSION = 'consulting_reference_v1'

export type SocialVisualQualityCandidate = {
  subject_kind: 'product' | 'framework' | 'story' | 'other'
  public_subject_assets: Array<{
    asset_id: string
    asset_type: 'product_screenshot' | 'gameplay_capture' | 'workflow_capture' | 'product_image' | 'logo' | 'icon' | 'poster'
  }>
  detail_sections: string[]
  value_statement: string
  required_customer_facing_fields: string[]
  source_bindings: Array<{ field: string; source_id: string; boundary: string }>
  dominant_composition: string
  recent_approved_compositions: string[]
  composition_reuse_rationale?: string | null
  desktop_legibility_verified: boolean
  mobile_legibility_verified: boolean
}

export type SocialVisualQualityEvaluation = {
  standard_version: typeof SOCIAL_VISUAL_QUALITY_STANDARD_VERSION
  status: 'passed' | 'blocked'
  pass_to_human: boolean
  blockers: string[]
}

export function evaluateSocialVisualQualityCandidate(
  candidate: SocialVisualQualityCandidate,
): SocialVisualQualityEvaluation {
  const blockers: string[] = []
  const inspectableProductAssetTypes = new Set([
    'product_screenshot',
    'gameplay_capture',
    'workflow_capture',
    'product_image',
  ])
  const sourceBoundFields = new Set(candidate.source_bindings
    .filter((binding) => binding.source_id.trim() && binding.boundary.trim())
    .map((binding) => binding.field.trim())
    .filter(Boolean))
  const unboundFields = candidate.required_customer_facing_fields
    .map((field) => field.trim())
    .filter((field) => field && !sourceBoundFields.has(field))

  if (
    candidate.subject_kind === 'product'
    && !candidate.public_subject_assets.some((asset) => (
      asset.asset_id.trim() && inspectableProductAssetTypes.has(asset.asset_type)
    ))
  ) {
    blockers.push('Product-centered visuals require at least one privacy-safe screenshot, gameplay capture, or inspectable product image; a logo or icon is not sufficient.')
  }
  if (candidate.detail_sections.length < 3) {
    blockers.push('Visuals require at least three substantive detail sections so the asset is useful beyond a headline.')
  }
  if (!candidate.value_statement.trim()) {
    blockers.push('The practical value must be stated explicitly.')
  }
  if (
    candidate.required_customer_facing_fields.length === 0
    || candidate.source_bindings.length === 0
    || candidate.source_bindings.some((binding) => (
      !binding.field.trim() || !binding.source_id.trim() || !binding.boundary.trim()
    ))
    || unboundFields.length > 0
  ) {
    blockers.push('Every customer-facing section requires a field-level source binding and claim boundary.')
  }
  if (
    candidate.recent_approved_compositions.includes(candidate.dominant_composition)
    && !candidate.composition_reuse_rationale?.trim()
  ) {
    blockers.push('A recently approved dominant composition cannot be reused without a content-specific rationale.')
  }
  if (!candidate.desktop_legibility_verified || !candidate.mobile_legibility_verified) {
    blockers.push('Desktop and mobile legibility evidence is required before Human QA.')
  }

  return {
    standard_version: SOCIAL_VISUAL_QUALITY_STANDARD_VERSION,
    status: blockers.length ? 'blocked' : 'passed',
    pass_to_human: blockers.length === 0,
    blockers,
  }
}

export const SOCIAL_CONTENT_INTELLIGENCE_CHANNELS = [
  'linkedin',
  'youtube',
  'youtube_shorts',
  'instagram_reels',
  'tiktok',
  'x',
  'thumbnail',
] as const

export type SocialContentIntelligenceChannel = (typeof SOCIAL_CONTENT_INTELLIGENCE_CHANNELS)[number]

export type SocialChannelLaneStatus =
  | 'not_started'
  | 'selected'
  | 'draft_ready'
  | 'in_review'
  | 'approved'
  | 'blocked'

export type SocialChannelLane = {
  status: SocialChannelLaneStatus
  label: string
  decision_note?: string | null
  draft_packet?: SocialChannelReviewDraftPacket | null
  review_requested_at?: string | null
  selected_for_content_id?: string | null
  updated_at?: string | null
  required_inputs: string[]
}

export type SocialChannelLanes = Record<SocialContentIntelligenceChannel, SocialChannelLane>

export type SocialChannelReviewDraftPacket = {
  channel: SocialContentIntelligenceChannel
  generated_at: string
  approval_status: 'in_review' | 'approved' | 'blocked'
  decision_note?: string | null
  decided_at?: string | null
  shared_source: {
    insight_title: string
    triggering_event: string
    content_angle: string
    evidence_summary: string
    audience: string
    brand_goal: string
    speaker_authority: string
  }
  source_insight_title: string
  source_use_boundary: string
  reviewer_action_guidance?: {
    next_operator_action: string
    feedback_target: string | null
    feedback: string | null
    current_item_action: string | null
    next_autoresearch_pass_action: string | null
  }
  fields: Record<string, unknown>
  orchestration_evidence?: {
    agents: Array<{
      name: string
      role: string
      responsibility: string
    }>
    portfolio_surfaces: Array<{
      label: string
      route: string
      purpose: string
    }>
    channel_structure: {
      format: string
      structure: string[]
      success_criteria: string[]
    }
    voice_translation: {
      source: string
      status: 'applied'
      reference_ids: string[]
      provenance: string[]
      principles: string[]
      avoid: string[]
      calibration_application: {
        causal_claim_boundary: 'correlational_only'
        selected_references: Array<{
          id: string
          source_type: SocialContentCalibrationReference['source_type']
          engagement_recommendation: string
          why_it_worked: string
          experiment_tags: SocialContentCalibrationReference['experiment_tags']
        }>
      }
    }
    editorial_challenger: {
      reviewer: 'Amina ruleset'
      status: 'passed'
      implementation: 'deterministic_pre_human_gate'
      checked_areas: string[]
    }
    visual_reinforcement: {
      status: 'pending_visual_stage'
      avatar_policy: 'required_before_render'
      enforcement_route: string
      recommended_assets: string[]
      portfolio_snapshots: string[]
      illustration_direction: string
      privacy_notes: string[]
      quality_standard: {
        version: typeof SOCIAL_VISUAL_QUALITY_STANDARD_VERSION
        approval_round_target: 'first_or_second_round'
        objective: string
        required_checks: string[]
        required_receipts: string[]
        template_policy: string
        product_evidence_policy: string
        gate_status: 'required_before_visual_human_review'
      }
    }
  }
  source_research_patterns: Array<Record<string, unknown>>
  side_effects: {
    provider_generation: false
    upload: false
    publish: false
    schedule: false
    external_post: false
  }
  enrichment_receipt?: SocialContentEnrichmentReceipt
}

export type SocialContentEnrichmentReceipt = {
  status: 'passed' | 'blocked'
  generated_at: string
  synthesized_campaign_fields: string[]
  checks: {
    research_frameworks: {
      status: 'passed' | 'blocked'
      approved_pattern_count: number
      source_urls: string[]
      applied_pattern_fields: string[]
    }
    voice_calibration: {
      status: 'passed' | 'blocked'
      audience: string
      brand_goal: string
      speaker_authority: string
      reference_ids: string[]
      provenance: string[]
    }
    editorial_challenger: {
      status: 'passed' | 'blocked'
      reviewer: 'Amina ruleset'
      implementation: 'deterministic_pre_human_gate'
      copy_quality_ruleset: 'social-content-final-copy-quality'
      checked_fields: string[]
    }
    avatar_and_visuals: {
      status: 'pending_visual_stage'
      avatar_policy: 'required_before_render'
      enforcement_route: string
      provider_generation_started: false
    }
  }
  blockers: string[]
}

export type LinkedInYoutubeReviewDrafts = {
  linkedin: SocialChannelReviewDraftPacket
  youtube: SocialChannelReviewDraftPacket
  youtube_shorts: SocialChannelReviewDraftPacket
  instagram_reels: SocialChannelReviewDraftPacket
  tiktok: SocialChannelReviewDraftPacket
  x: SocialChannelReviewDraftPacket
  thumbnail: SocialChannelReviewDraftPacket
}

const REVIEW_PUBLIC_FIELD_NAMES: Record<SocialContentIntelligenceChannel, string[]> = {
  linkedin: ['post_text', 'cta'],
  youtube: ['title_variants', 'description', 'opening_hook', 'first_30_seconds', 'full_video_script'],
  youtube_shorts: ['hook', 'first_30_seconds', 'script', 'on_screen_text', 'caption'],
  instagram_reels: ['hook', 'script', 'cover_text', 'caption'],
  tiktok: ['hook', 'script', 'cover_frame', 'caption'],
  x: ['post_text', 'thread_option', 'cta'],
  thumbnail: ['primary_text', 'alternate_text_options'],
}

export function socialChannelReviewPublicCopyFields(drafts: LinkedInYoutubeReviewDrafts): SocialPublicCopyField[] {
  const publicFields: SocialPublicCopyField[] = []
  for (const channel of SOCIAL_CONTENT_INTELLIGENCE_CHANNELS) {
    for (const fieldName of REVIEW_PUBLIC_FIELD_NAMES[channel]) {
      const value = drafts[channel].fields[fieldName]
      const values = Array.isArray(value) ? value : [value]
      values.forEach((entry, index) => {
        if (typeof entry !== 'string' || !entry.trim()) return
        publicFields.push({
          field: `${channel}.${fieldName}${Array.isArray(value) ? `[${index}]` : ''}`,
          text: entry.trim(),
        })
      })
    }
  }
  return publicFields
}

export function enrichCampaignReviewInsight(input: {
  insight: Record<string, unknown>
  metadata: Record<string, unknown>
}) {
  const insight = { ...input.insight }
  const synthesizedFields: string[] = []
  const fill = (key: 'why_vambah_can_speak' | 'brand_goal' | 'audience', value: string) => {
    if (typeof insight[key] === 'string' && insight[key].trim()) return
    insight[key] = value
    synthesizedFields.push(key)
  }

  if (input.metadata.source === 'social_content_calendar_authorization' || input.metadata.calendar_item_id) {
    fill('why_vambah_can_speak', 'I am building and testing Portfolio\'s governed agent workflows directly, including their evidence, handoff, and approval gates.')
    fill('brand_goal', 'Show AmaduTown\'s practical approach to governed AI operations and invite serious operator conversations.')
    fill('audience', 'Product leaders, founders, operators, and teams evaluating where agentic AI can responsibly reduce work.')
  }

  return { insight, synthesizedFields }
}

export function buildSocialContentEnrichmentReceipt(input: {
  insight: Record<string, unknown>
  copyQualityGate: SocialContentCopyQualityGate
  generatedAt: string
  synthesizedCampaignFields?: string[]
  calibrationReferences?: SocialContentCalibrationReference[]
}): SocialContentEnrichmentReceipt {
  const patterns = asRecordArray(input.insight.approved_research_patterns)
  const usablePatterns = patterns.filter((pattern) => {
    const status = firstString(pattern.pattern_status)
    const packet = pattern.pattern_packet && typeof pattern.pattern_packet === 'object' && !Array.isArray(pattern.pattern_packet)
      ? pattern.pattern_packet as Record<string, unknown>
      : {}
    return ['usable_framework', 'needs_brand_translation'].includes(status)
      && Boolean(firstString(pattern.source_url))
      && ['hook_structure', 'promise_value', 'thumbnail_pattern'].some((key) => Boolean(firstString(packet[key])))
  })
  const voiceReferences = selectCalibrationReferences(input.calibrationReferences)
  const audience = firstString(input.insight.audience)
  const brandGoal = firstString(input.insight.brand_goal)
  const speakerAuthority = firstString(input.insight.why_vambah_can_speak)
  const blockers: string[] = []
  if (usablePatterns.length === 0) blockers.push('No approved usable framework with traceable source and reusable pattern fields.')
  if (!audience) blockers.push('Audience calibration is missing.')
  if (!brandGoal) blockers.push('Brand goal is missing.')
  if (!speakerAuthority) blockers.push('Vambah-specific speaker authority is missing.')
  if (voiceReferences.length === 0) blockers.push('No approved Vambah voice calibration references are available.')
  if (input.copyQualityGate.status === 'blocked') blockers.push('Final public-copy quality gate did not pass.')

  return {
    status: blockers.length === 0 ? 'passed' : 'blocked',
    generated_at: input.generatedAt,
    synthesized_campaign_fields: input.synthesizedCampaignFields ?? [],
    checks: {
      research_frameworks: {
        status: usablePatterns.length > 0 ? 'passed' : 'blocked',
        approved_pattern_count: usablePatterns.length,
        source_urls: usablePatterns.map((pattern) => firstString(pattern.source_url)).filter(Boolean),
        applied_pattern_fields: ['hook_structure', 'promise_value', 'thumbnail_pattern'],
      },
      voice_calibration: {
        status: audience && brandGoal && speakerAuthority && voiceReferences.length > 0 ? 'passed' : 'blocked',
        audience,
        brand_goal: brandGoal,
        speaker_authority: speakerAuthority,
        reference_ids: voiceReferences.map((reference) => reference.id),
        provenance: Array.from(new Set(voiceReferences.map((reference) => reference.provenance))),
      },
      editorial_challenger: {
        status: input.copyQualityGate.status,
        reviewer: 'Amina ruleset',
        implementation: 'deterministic_pre_human_gate',
        copy_quality_ruleset: 'social-content-final-copy-quality',
        checked_fields: input.copyQualityGate.checkedFields,
      },
      avatar_and_visuals: {
        status: 'pending_visual_stage',
        avatar_policy: 'required_before_render',
        enforcement_route: '/admin/content/video-generation',
        provider_generation_started: false,
      },
    },
    blockers,
  }
}

export type SocialResearchPatternStatus =
  | 'usable_framework'
  | 'needs_brand_translation'
  | 'too_close_to_source'
  | 'not_relevant'

export type SocialResearchDecisionWindowKey =
  | 'pre_directional_review'
  | 'directional_24_48h_review'
  | 'decision_7d_review'

export type SocialResearchDecisionState =
  | 'collecting'
  | 'directional_signal'
  | 'directional_insufficient_sample'
  | 'decision_grade'

export type SocialResearchDecisionWindow = {
  key: SocialResearchDecisionWindowKey
  label: string
  elapsed_hours: number
  visible_sample_size: number
  minimum_visible_sample_size: number
  state: SocialResearchDecisionState
  can_declare_winner: boolean
  next_checkpoint: '24_48h_directional_review' | '7d_decision_review' | 'human_review'
  rationale: string
}

export type CreatorAssetScoreInput = {
  views?: number | null
  likes?: number | null
  comments?: number | null
  shares?: number | null
  follower_count?: number | null
  published_at?: string | null
  retrieved_at?: string | null
  strategic_fit?: number | null
  channel_relative_performance?: number | null
}

export type CreatorAssetScore = {
  outlier_score: number
  view_to_follower_ratio: number | null
  engagement_rate: number | null
  comment_density: number | null
  recency_score: number
  channel_relative_performance: number
  small_creator_outlier_boost: number
  strategic_fit: number
}

export type SocialResearchPlatform =
  | 'youtube'
  | 'youtube_shorts'
  | 'instagram'
  | 'instagram_reels'
  | 'tiktok'
  | 'facebook'
  | 'x'
  | 'linkedin'
  | 'other'

export type SocialResearchActorKey =
  | 'youtube_transcript'
  | 'youtube_video'
  | 'instagram_post'
  | 'instagram_reel'
  | 'tiktok_video'

export type SocialResearchSource = {
  url: string
  platform?: SocialResearchPlatform | null
  actor_key?: SocialResearchActorKey | null
  label?: string | null
}

export type SocialResearchActorConfig = {
  key: SocialResearchActorKey
  label: string
  actor_id: string
  platform: SocialResearchPlatform
  default_input: Record<string, unknown>
}

export type SocialResearchPacketDraft = {
  source_url: string
  platform: SocialResearchPlatform
  creator_name?: string | null
  creator_handle?: string | null
  title?: string | null
  caption?: string | null
  thumbnail_url?: string | null
  hook_transcript?: string | null
  metrics: Record<string, unknown>
  actor_metadata: Record<string, unknown>
  pattern_packet: Record<string, unknown>
  pattern_status: SocialResearchPatternStatus
  privacy_notes?: string | null
  retrieved_at: string
}

export type SocialResearchEvidenceItem = {
  source_url: string
  platform?: SocialResearchPlatform | null
  actor_key?: SocialResearchActorKey | null
  creator_name?: string | null
  creator_handle?: string | null
  title?: string | null
  caption?: string | null
  thumbnail_url?: string | null
  hook_transcript?: string | null
  metrics?: Record<string, unknown> | null
  pattern_packet?: Record<string, unknown> | null
  pattern_status?: SocialResearchPatternStatus | null
  observed_at?: string | null
  visible_sample_size?: number | null
  retrieval_method?: 'codex_browser' | 'manual_public_review' | 'public_page_fetch' | 'apify' | 'other'
  retrieval_notes?: string | null
}

const FACEBOOK_RESEARCH_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
])

const RESEARCH_ACTOR_KEYS = new Set<SocialResearchActorKey>([
  'youtube_transcript',
  'youtube_video',
  'instagram_post',
  'instagram_reel',
  'tiktok_video',
])

function hostMatches(hostname: string, allowed: Set<string>) {
  return allowed.has(hostname)
}

export type SocialResearchSourceValidation = {
  valid: boolean
  platform: SocialResearchPlatform
  hostname: string | null
  actor_key: SocialResearchActorKey | null
  error: string | null
}

/**
 * Validates the public recorded-evidence boundary without contacting a provider.
 * Facebook is deliberately manual-only until a separately approved actor exists.
 */
export function validateSocialResearchSource(input: {
  url: unknown
  platform?: unknown
  actor_key?: unknown
}): SocialResearchSourceValidation {
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : ''
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return { valid: false, platform: 'other', hostname: null, actor_key: null, error: 'A public HTTPS source URL is required.' }
  }
  const hostname = parsed.hostname.toLowerCase()
  const isPublicHost = hostname !== 'localhost'
    && !hostname.endsWith('.local')
    && !/^\d+(?:\.\d+){3}$/.test(hostname)
    && !hostname.includes(':')
  if (parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password || !isPublicHost) {
    return { valid: false, platform: 'other', hostname, actor_key: null, error: 'Source URLs must be public HTTPS URLs without credentials or private hosts.' }
  }

  const inferredPlatform = hostMatches(hostname, FACEBOOK_RESEARCH_HOSTS)
    ? 'facebook'
    : hostname === 'youtu.be' || hostname === 'youtube.com' || hostname.endsWith('.youtube.com')
      ? 'youtube'
      : hostname === 'instagram.com' || hostname.endsWith('.instagram.com')
        ? 'instagram'
        : hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com')
          ? 'tiktok'
          : hostname === 'x.com' || hostname === 'twitter.com'
            ? 'x'
            : hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com')
              ? 'linkedin'
              : 'other' as SocialResearchPlatform
  const explicitPlatform = typeof input.platform === 'string' && input.platform.trim() ? input.platform.trim() : null
  const platform = explicitPlatform ? normalizeResearchPlatform(explicitPlatform) : inferredPlatform
  if (explicitPlatform && ![...new Set([
    'youtube', 'youtube_shorts', 'instagram', 'instagram_reels', 'tiktok', 'facebook', 'x', 'linkedin', 'other',
  ])].includes(explicitPlatform) && inferredPlatform === 'other') {
    return { valid: false, platform: 'other', hostname, actor_key: null, error: 'Unsupported research platform.' }
  }
  if (inferredPlatform !== 'other' && platform !== inferredPlatform && !(inferredPlatform === 'youtube' && platform === 'youtube_shorts') && !(inferredPlatform === 'instagram' && platform === 'instagram_reels')) {
    return { valid: false, platform, hostname, actor_key: null, error: 'Research platform does not match the public source host.' }
  }

  const rawActorKey = typeof input.actor_key === 'string' ? input.actor_key.trim() : ''
  if (rawActorKey && !RESEARCH_ACTOR_KEYS.has(rawActorKey as SocialResearchActorKey)) {
    return { valid: false, platform, hostname, actor_key: null, error: 'Unsupported research actor.' }
  }

  const actorKey = normalizeResearchActorKey(input.actor_key, rawUrl)
  if (platform === 'facebook') {
    const validFacebookPath = hostMatches(hostname, FACEBOOK_RESEARCH_HOSTS) && (
      /^\/[A-Za-z0-9._-]+\/posts\/(?:\d+|pfbid[A-Za-z0-9]+)\/?$/.test(parsed.pathname)
      || /^\/reel\/(?:\d+|pfbid[A-Za-z0-9]+)\/?$/.test(parsed.pathname)
      || (parsed.pathname === '/watch/' && parsed.searchParams.size === 1 && parsed.searchParams.has('v') && /^(?:\d+|pfbid[A-Za-z0-9]+)$/.test(parsed.searchParams.get('v') ?? ''))
    ) && (parsed.pathname === '/watch/' || parsed.search === '') && parsed.hash === ''
    if (!validFacebookPath) {
      return { valid: false, platform, hostname, actor_key: actorKey, error: 'Facebook research requires a canonical public Facebook post, reel, or watch URL.' }
    }
    if (rawActorKey || actorKey) {
      return { valid: false, platform, hostname, actor_key: actorKey, error: 'Facebook research is recorded-evidence only; no actor is supported.' }
    }
  }

  return { valid: true, platform, hostname, actor_key: actorKey, error: null }
}

const CHANNEL_LABELS: Record<SocialContentIntelligenceChannel, string> = {
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  youtube_shorts: 'YouTube Shorts',
  instagram_reels: 'Instagram Reels',
  tiktok: 'TikTok',
  x: 'X',
  thumbnail: 'Thumbnail',
}

const CHANNEL_INPUTS: Record<SocialContentIntelligenceChannel, string[]> = {
  linkedin: [
    'post text',
    'CTA',
    'CTA URL',
    'hashtags',
    'carousel or illustration mode',
    'screenshot routes',
    'references',
  ],
  youtube: [
    'title',
    'description',
    'opening hook',
    'full-video script',
    'storyboard beats',
    'b-roll plan',
    'thumbnail readiness',
    'final video URL',
    'visibility setting',
    'upload readiness',
  ],
  youtube_shorts: [
    'hook',
    'first 30 seconds',
    'script',
    'target duration',
    'storyboard scenes',
    'b-roll hints/assets',
    'on-screen text',
    'caption',
    'render readiness',
  ],
  instagram_reels: [
    'hook',
    'script',
    'target duration',
    'storyboard scenes',
    'cover text',
    'caption',
    'hashtags',
    'b-roll assets',
    'safe-area notes',
    'export readiness',
  ],
  tiktok: [
    'hook',
    'script',
    'target duration',
    'storyboard scenes',
    'cover frame',
    'caption',
    'hashtags',
    'b-roll assets',
    'audio rights',
    'safe-area notes',
    'export readiness',
  ],
  x: [
    'post text',
    'thread option',
    'CTA',
    'CTA URL',
    'hashtags',
    'manual handoff gate',
    'references',
  ],
  thumbnail: [
    'source thumbnail reference',
    'pattern explanation',
    'AmaduTown adaptation direction',
    'short thumbnail text',
    'face/photo/avatar choice',
    'brand colors/style',
    '2-3 variants',
    'approval state',
  ],
}

export const SOCIAL_RESEARCH_ACTORS: Record<SocialResearchActorKey, SocialResearchActorConfig> = {
  youtube_transcript: {
    key: 'youtube_transcript',
    label: 'YouTube transcript',
    actor_id: 'pintostudio/youtube-transcript-scraper',
    platform: 'youtube',
    default_input: {},
  },
  youtube_video: {
    key: 'youtube_video',
    label: 'YouTube video/channel data',
    actor_id: 'streamers/youtube-scraper',
    platform: 'youtube',
    default_input: { maxResults: 10 },
  },
  instagram_post: {
    key: 'instagram_post',
    label: 'Instagram post/reel data',
    actor_id: 'apify/instagram-post-scraper',
    platform: 'instagram',
    default_input: {},
  },
  instagram_reel: {
    key: 'instagram_reel',
    label: 'Instagram reels data',
    actor_id: 'apify/instagram-scraper',
    platform: 'instagram_reels',
    default_input: { resultsLimit: 10 },
  },
  tiktok_video: {
    key: 'tiktok_video',
    label: 'TikTok research later',
    actor_id: 'clockworks/tiktok-scraper',
    platform: 'tiktok',
    default_input: { resultsPerPage: 10 },
  },
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.map((item) => asRecord(item)).filter((item): item is Record<string, unknown> => Boolean(item))
    : []
}

function firstString(...values: unknown[]) {
  for (const value of values) {
    const text = asString(value).trim()
    if (text) return text
  }
  return ''
}

function truncate(value: string, maxLength: number) {
  const trimmed = value.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= maxLength) return trimmed
  return `${trimmed.slice(0, maxLength - 3).trim()}...`
}

function numberOrNull(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function parsedTimeOrNull(value: unknown) {
  const text = asString(value).trim()
  if (!text) return null
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) ? parsed : null
}

function visibleSampleSizeFrom(value: unknown) {
  const record = asRecord(value) ?? {}
  const explicitSampleSize = numberOrNull(record.visible_sample_size) ?? numberOrNull(record.sample_size)
  if (explicitSampleSize !== null) {
    return Math.max(0, Math.floor(explicitSampleSize))
  }

  const hasVisibleMetric = [
    record.views,
    record.likes,
    record.comments,
    record.shares,
  ].some((metric) => numberOrNull(metric) !== null)

  return hasVisibleMetric ? 1 : 0
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

export function isSocialContentIntelligenceChannel(value: string | null | undefined): value is SocialContentIntelligenceChannel {
  return SOCIAL_CONTENT_INTELLIGENCE_CHANNELS.includes(value as SocialContentIntelligenceChannel)
}

export function socialChannelLabel(channel: SocialContentIntelligenceChannel) {
  return CHANNEL_LABELS[channel]
}

export function defaultSocialChannelLanes(status: SocialChannelLaneStatus = 'not_started'): SocialChannelLanes {
  return SOCIAL_CONTENT_INTELLIGENCE_CHANNELS.reduce((lanes, channel) => {
    lanes[channel] = {
      status,
      label: CHANNEL_LABELS[channel],
      required_inputs: CHANNEL_INPUTS[channel],
    }
    return lanes
  }, {} as SocialChannelLanes)
}

export function normalizeSocialChannelLanes(value: unknown): SocialChannelLanes {
  const record = asRecord(value)
  const defaults = defaultSocialChannelLanes()
  if (!record) return defaults

  for (const channel of SOCIAL_CONTENT_INTELLIGENCE_CHANNELS) {
    const lane = asRecord(record[channel])
    if (!lane) continue
    const status = asString(lane.status)
    defaults[channel] = {
      ...defaults[channel],
      ...lane,
      status: isSocialChannelLaneStatus(status) ? status : defaults[channel].status,
      label: asString(lane.label) || defaults[channel].label,
      required_inputs: asStringArray(lane.required_inputs).length
        ? asStringArray(lane.required_inputs)
        : defaults[channel].required_inputs,
      decision_note: asString(lane.decision_note) || null,
      selected_for_content_id: asString(lane.selected_for_content_id) || null,
      draft_packet: asRecord(lane.draft_packet) as SocialChannelReviewDraftPacket | null,
      review_requested_at: asString(lane.review_requested_at) || null,
      updated_at: asString(lane.updated_at) || null,
    }
  }

  return defaults
}

function isSocialChannelLaneStatus(value: string): value is SocialChannelLaneStatus {
  return [
    'not_started',
    'selected',
    'draft_ready',
    'in_review',
    'approved',
    'blocked',
  ].includes(value)
}

export function normalizePatternStatus(value: unknown): SocialResearchPatternStatus {
  if (
    value === 'usable_framework'
    || value === 'needs_brand_translation'
    || value === 'too_close_to_source'
    || value === 'not_relevant'
  ) {
    return value
  }
  return 'needs_brand_translation'
}

export function normalizeResearchPlatform(value: unknown): SocialResearchPlatform {
  if (
    value === 'youtube'
    || value === 'youtube_shorts'
    || value === 'instagram'
    || value === 'instagram_reels'
    || value === 'tiktok'
    || value === 'facebook'
    || value === 'x'
    || value === 'linkedin'
    || value === 'other'
  ) {
    return value
  }
  return 'other'
}

export function classifySocialResearchDecisionWindow(input: {
  observedAt?: string | null
  retrievedAt?: string | null
  visibleSampleSize?: number | null
}): SocialResearchDecisionWindow {
  const retrievedAt = parsedTimeOrNull(input.retrievedAt) ?? Date.now()
  const observedAt = parsedTimeOrNull(input.observedAt) ?? retrievedAt
  const elapsedHours = Math.max(0, Math.floor((retrievedAt - observedAt) / 3_600_000))
  const visibleSampleSize = Math.max(0, Math.floor(input.visibleSampleSize ?? 0))

  if (elapsedHours < 24) {
    return {
      key: 'pre_directional_review',
      label: 'Pre-directional collection',
      elapsed_hours: elapsedHours,
      visible_sample_size: visibleSampleSize,
      minimum_visible_sample_size: 1,
      state: 'collecting',
      can_declare_winner: false,
      next_checkpoint: '24_48h_directional_review',
      rationale: 'Collect public signal until the 24-48 hour directional checkpoint; do not call a winner.',
    }
  }

  if (elapsedHours < 168) {
    const hasVisibleSignal = visibleSampleSize >= 1
    return {
      key: 'directional_24_48h_review',
      label: '24-48 hour directional review',
      elapsed_hours: elapsedHours,
      visible_sample_size: visibleSampleSize,
      minimum_visible_sample_size: 1,
      state: hasVisibleSignal ? 'directional_signal' : 'directional_insufficient_sample',
      can_declare_winner: false,
      next_checkpoint: '7d_decision_review',
      rationale: hasVisibleSignal
        ? 'Use this as an early directional read only; wait for the seven-day/sample-size gate before declaring a winner.'
        : 'The directional window is open, but visible signal is too thin to support even an early read.',
    }
  }

  const hasDecisionSample = visibleSampleSize >= 8
  return {
    key: 'decision_7d_review',
    label: 'Seven-day decision review',
    elapsed_hours: elapsedHours,
    visible_sample_size: visibleSampleSize,
    minimum_visible_sample_size: 8,
    state: hasDecisionSample ? 'decision_grade' : 'directional_insufficient_sample',
    can_declare_winner: hasDecisionSample,
    next_checkpoint: 'human_review',
    rationale: hasDecisionSample
      ? 'This signal can support a decision-grade recommendation when source distance, voice, privacy, and campaign fit also pass.'
      : 'Seven days have elapsed, but the visible sample is too small; keep the finding directional and avoid winner/loser claims.',
  }
}

export function normalizeResearchActorKey(value: unknown, sourceUrl = ''): SocialResearchActorKey | null {
  if (
    value === 'youtube_transcript'
    || value === 'youtube_video'
    || value === 'instagram_post'
    || value === 'instagram_reel'
    || value === 'tiktok_video'
  ) {
    return value
  }
  const url = sourceUrl.toLowerCase()
  if (url.includes('youtu')) return 'youtube_transcript'
  if (url.includes('instagram.com/reel')) return 'instagram_reel'
  if (url.includes('instagram.com')) return 'instagram_post'
  if (url.includes('tiktok.com')) return 'tiktok_video'
  return null
}

export function apifyInputForResearchSource(source: SocialResearchSource, config: SocialResearchActorConfig) {
  const url = source.url
  if (config.key === 'youtube_transcript') {
    return {
      ...config.default_input,
      videoUrls: [url],
      urls: [url],
      url,
    }
  }
  if (config.key === 'youtube_video') {
    return {
      ...config.default_input,
      startUrls: [{ url }],
    }
  }
  if (config.key === 'instagram_post' || config.key === 'instagram_reel') {
    return {
      ...config.default_input,
      directUrls: [url],
      startUrls: [{ url }],
    }
  }
  return {
    ...config.default_input,
    startUrls: [url],
  }
}

export function scoreCreatorAsset(input: CreatorAssetScoreInput): CreatorAssetScore {
  const views = input.views && input.views > 0 ? input.views : null
  const followers = input.follower_count && input.follower_count > 0 ? input.follower_count : null
  const likes = input.likes && input.likes > 0 ? input.likes : 0
  const comments = input.comments && input.comments > 0 ? input.comments : 0
  const shares = input.shares && input.shares > 0 ? input.shares : 0

  const viewToFollowerRatio = views && followers ? views / followers : null
  const engagementRate = views ? (likes + comments + shares) / views : null
  const commentDensity = views ? comments / views : null
  const channelRelativePerformance = clamp(input.channel_relative_performance ?? 1, 0, 5)
  const strategicFit = clamp(input.strategic_fit ?? 0.5, 0, 1)

  const retrievedAt = input.retrieved_at ? Date.parse(input.retrieved_at) : Date.now()
  const publishedAt = input.published_at ? Date.parse(input.published_at) : retrievedAt
  const ageDays = Number.isFinite(publishedAt)
    ? Math.max(0, (retrievedAt - publishedAt) / 86_400_000)
    : 30
  const recencyScore = clamp(1 - ageDays / 30, 0, 1)

  const smallCreatorOutlierBoost = followers && followers <= 100_000 && viewToFollowerRatio
    ? clamp((viewToFollowerRatio - 1) / 4, 0, 1)
    : 0

  const outlierScore = Math.round(100 * clamp(
    (clamp((viewToFollowerRatio ?? 0) / 3, 0, 1) * 0.22)
    + (clamp((engagementRate ?? 0) / 0.12, 0, 1) * 0.18)
    + (clamp((commentDensity ?? 0) / 0.03, 0, 1) * 0.12)
    + (recencyScore * 0.12)
    + (clamp(channelRelativePerformance / 3, 0, 1) * 0.16)
    + (smallCreatorOutlierBoost * 0.10)
    + (strategicFit * 0.10),
    0,
    1,
  ))

  return {
    outlier_score: outlierScore,
    view_to_follower_ratio: viewToFollowerRatio == null ? null : Number(viewToFollowerRatio.toFixed(4)),
    engagement_rate: engagementRate == null ? null : Number(engagementRate.toFixed(4)),
    comment_density: commentDensity == null ? null : Number(commentDensity.toFixed(4)),
    recency_score: Number(recencyScore.toFixed(4)),
    channel_relative_performance: Number(channelRelativePerformance.toFixed(4)),
    small_creator_outlier_boost: Number(smallCreatorOutlierBoost.toFixed(4)),
    strategic_fit: Number(strategicFit.toFixed(4)),
  }
}

export function extractHookTranscript(item: Record<string, unknown>) {
  const transcript = firstString(
    item.hook_transcript,
    item.transcript,
    item.text,
    item.description,
    item.caption,
  )
  return transcript ? truncate(transcript, 500) : null
}

export function extractReusablePattern(input: {
  title?: string | null
  caption?: string | null
  hookTranscript?: string | null
  thumbnailUrl?: string | null
}) {
  const title = input.title ?? ''
  const hook = input.hookTranscript ?? ''
  const caption = input.caption ?? ''
  const titleWords = title.split(/\s+/).filter(Boolean)
  const hookSentence = hook.split(/[.!?]/).map((part) => part.trim()).find(Boolean) ?? hook
  return {
    pain_point: caption || title
      ? truncate(caption || title, 180)
      : 'Needs analyst review.',
    hook_structure: hookSentence
      ? truncate(hookSentence, 180)
      : 'No first-30-second hook transcript available yet.',
    open_loop: hookSentence
      ? 'Review how the opening creates curiosity before the payoff.'
      : 'Needs hook review.',
    frame: 'Translate the creator outline into an AmaduTown operating frame before drafting.',
    tension_or_missed_opportunity: caption || title
      ? truncate(caption || title, 220)
      : 'Needs analyst review.',
    promise_value: titleWords.length >= 4
      ? truncate(titleWords.slice(0, 10).join(' '), 140)
      : 'Needs title/caption review.',
    proof_style: 'Review source for proof pattern only; do not copy claims or creator identity.',
    closing_question: 'Needs human review; adapt the closing question to Vambah voice.',
    title_pattern: title
      ? truncate(title.replace(/[A-Za-z0-9]+/g, '[word]'), 180)
      : 'No title pattern available.',
    thumbnail_pattern: input.thumbnailUrl
      ? 'Thumbnail reference captured; translate layout concept into AmaduTown brand style.'
      : 'No thumbnail reference captured.',
    pacing_visual_framing: 'Needs human pattern review from source evidence.',
    cta_style: 'Needs human pattern review from source evidence.',
    source_use_boundary: 'Reusable framework only. Final content must be rewritten in Vambah voice and AmaduTown brand style.',
  }
}

export function researchPacketDraftFromApifyItem(input: {
  source: SocialResearchSource
  config: SocialResearchActorConfig
  item: Record<string, unknown>
  actorRun: Record<string, unknown>
  retrievedAt: string
}): SocialResearchPacketDraft {
  const item = input.item
  const sourceUrl = firstString(item.url, item.videoUrl, item.inputUrl, item.shortUrl, input.source.url)
  const title = firstString(item.title, item.name)
  const caption = firstString(item.caption, item.description, item.text)
  const hookTranscript = extractHookTranscript(item)
  const thumbnailUrl = firstString(item.thumbnailUrl, item.thumbnail, item.displayUrl, item.imageUrl)
  const metrics: Record<string, unknown> = {
    views: numberOrNull(item.views) ?? numberOrNull(item.viewCount) ?? numberOrNull(item.playCount),
    likes: numberOrNull(item.likes) ?? numberOrNull(item.likeCount),
    comments: numberOrNull(item.comments) ?? numberOrNull(item.commentCount),
    shares: numberOrNull(item.shares) ?? numberOrNull(item.shareCount),
    follower_count: numberOrNull(item.followerCount) ?? numberOrNull(item.subscriberCount) ?? numberOrNull(item.followers),
    published_at: firstString(item.publishedAt, item.date, item.timestamp) || null,
    retrieved_at: input.retrievedAt,
  }
  const score = scoreCreatorAsset(socialMetricsFromUnknown(metrics))
  const decisionWindow = classifySocialResearchDecisionWindow({
    observedAt: firstString(metrics.published_at) || null,
    retrievedAt: input.retrievedAt,
    visibleSampleSize: visibleSampleSizeFrom(metrics),
  })
  return {
    source_url: sourceUrl,
    platform: input.source.platform ?? input.config.platform,
    creator_name: firstString(item.creatorName, item.channelName, item.ownerFullName, item.authorName) || null,
    creator_handle: firstString(item.creatorHandle, item.channelHandle, item.username, item.authorMeta) || null,
    title: title || null,
    caption: caption || null,
    thumbnail_url: thumbnailUrl || null,
    hook_transcript: hookTranscript,
    metrics,
    actor_metadata: {
      actor_id: input.config.actor_id,
      actor_key: input.config.key,
      actor_label: input.config.label,
      run_id: firstString(input.actorRun.id, input.actorRun.runId) || null,
      dataset_id: firstString(input.actorRun.defaultDatasetId, input.actorRun.datasetId) || null,
      source_label: input.source.label ?? null,
      input_url: input.source.url,
      score_breakdown: score,
      decision_window: decisionWindow,
    },
    pattern_packet: {
      ...extractReusablePattern({
        title,
        caption,
        hookTranscript,
        thumbnailUrl,
      }),
      research_decision_window: decisionWindow,
    },
    pattern_status: 'needs_brand_translation',
    privacy_notes: 'Public creator research packet. Use patterns only; do not copy source script, title, thumbnail, or visual identity.',
    retrieved_at: input.retrievedAt,
  }
}

export function researchPacketDraftFromRecordedEvidence(input: {
  evidence: SocialResearchEvidenceItem
  retrievedAt: string
  actorLabel?: string | null
}): SocialResearchPacketDraft {
  const evidence = input.evidence
  const sourceValidation = validateSocialResearchSource({
    url: evidence.source_url,
    platform: evidence.platform,
    actor_key: evidence.actor_key,
  })
  if (!sourceValidation.valid) throw new Error(sourceValidation.error ?? 'Invalid recorded research source.')
  const metrics: Record<string, unknown> = {
    ...(asRecord(evidence.metrics) ?? {}),
    retrieved_at: input.retrievedAt,
  }
  const hookTranscript = evidence.hook_transcript ? truncate(evidence.hook_transcript, 500) : null
  const decisionWindow = classifySocialResearchDecisionWindow({
    observedAt: firstString(evidence.observed_at, metrics.published_at, metrics.observed_at) || null,
    retrievedAt: input.retrievedAt,
    visibleSampleSize: evidence.visible_sample_size ?? visibleSampleSizeFrom(metrics),
  })
  const patternPacket = asRecord(evidence.pattern_packet)
    ?? extractReusablePattern({
      title: evidence.title,
      caption: evidence.caption,
      hookTranscript,
      thumbnailUrl: evidence.thumbnail_url,
    })
  return {
    source_url: evidence.source_url,
    platform: sourceValidation.platform,
    creator_name: evidence.creator_name ?? null,
    creator_handle: evidence.creator_handle ?? null,
    title: evidence.title ?? null,
    caption: evidence.caption ?? null,
    thumbnail_url: evidence.thumbnail_url ?? null,
    hook_transcript: hookTranscript,
    metrics,
    actor_metadata: {
      provider: 'free_recorded_evidence',
      retrieval_method: evidence.retrieval_method ?? 'codex_browser',
      retrieval_notes: evidence.retrieval_notes ?? null,
      actor_label: input.actorLabel ?? null,
      source_url: evidence.source_url,
      cost_usd: 0,
      decision_window: decisionWindow,
    },
    pattern_packet: {
      ...patternPacket,
      research_decision_window: decisionWindow,
    },
    pattern_status: normalizePatternStatus(evidence.pattern_status),
    privacy_notes: 'Free public research packet. Use patterns only; do not copy source script, title, thumbnail, or visual identity.',
    retrieved_at: input.retrievedAt,
  }
}

function compactResearchPattern(pattern: Record<string, unknown>) {
  const patternPacket = asRecord(pattern.pattern_packet) ?? {}
  return {
    source_url: firstString(pattern.source_url) || null,
    platform: firstString(pattern.platform) || null,
    creator: firstString(pattern.creator_name, pattern.creator_handle) || null,
    pattern_status: firstString(pattern.pattern_status) || null,
    hook_structure: firstString(patternPacket.hook_structure) || null,
    promise_value: firstString(patternPacket.promise_value) || null,
    thumbnail_pattern: firstString(patternPacket.thumbnail_pattern) || null,
    source_use_boundary: firstString(patternPacket.source_use_boundary)
      || 'Use reusable frameworks only; do not copy creator scripts, titles, thumbnails, or visual identity.',
  }
}

function latestFeedbackGuidance(feedback: Record<string, unknown> | null | undefined): SocialChannelReviewDraftPacket['reviewer_action_guidance'] | undefined {
  if (!feedback || !Object.keys(feedback).length) return undefined
  const feedbackText = firstString(feedback.feedback)
  const feedbackTarget = firstString(feedback.feedback_target) || null
  if (!feedbackText && !feedbackTarget) return undefined

  const appliesToCurrentItem = feedbackTarget === 'current_backlog_item' || feedbackTarget === 'both'
  const appliesToNextPass = feedbackTarget === 'next_autoresearch_pass' || feedbackTarget === 'both'

  return {
    next_operator_action: appliesToCurrentItem && appliesToNextPass
      ? 'Apply this feedback to the current draft packet before approval, then carry the lesson into the next AutoResearch pass.'
      : appliesToCurrentItem
        ? 'Apply this feedback to the current draft packet before approval.'
        : appliesToNextPass
          ? 'Route this feedback into the next AutoResearch pass before generating another draft.'
          : 'Review this feedback before approving the draft packet.',
    feedback_target: feedbackTarget,
    feedback: feedbackText || null,
    current_item_action: appliesToCurrentItem ? 'Revise current channel drafts against this feedback before any approval.' : null,
    next_autoresearch_pass_action: appliesToNextPass ? 'Record the lesson for the next AutoResearch loop and recommendation pass.' : null,
  }
}

function isInternalPlanningPhrase(value: string) {
  return /open the x thread|prepared from|source basis|campaign packet|rollout campaign|agentified book and workbook/i.test(value)
    || /^(?:hook batch|series hypothesis|proof cutdown|winning angle review)(?:\s*:|$)/i.test(value)
    || /\bdraft\s+(?:three|\d+)\s+(?:hook|script|hook\/script)\s+variants?\b/i.test(value)
    || /\b(?:safe-area notes?|b-roll hints?|first-frame promise)\b/i.test(value)
    || /\b(?:tiktok-ready proof cutdown|queue the follow-up authorization gate|review performance and comments)\b/i.test(value)
}

function publicText(value: string, fallback: string) {
  const trimmed = value.trim()
  if (!trimmed || isInternalPlanningPhrase(trimmed)) return fallback
  return trimmed
}

function firstPersonPublicText(value: string, fallback: string) {
  const candidate = publicText(value, fallback)
  return /\bVambah\b/i.test(candidate) ? fallback : candidate
}

function firstPersonSpeakerText(value: string, fallback: string) {
  const candidate = publicText(value, fallback)
  const normalized = candidate
    .replace(/\bVambah['’]s\b/gi, 'my')
    .replace(/\bVambah\s+is\b/gi, 'I am')
    .replace(/\bVambah\s+has\b/gi, 'I have')
    .replace(/\bVambah\s+was\b/gi, 'I was')
    .replace(/\bVambah\s+does\b/gi, 'I do')
    .replace(/\bVambah\s+can\b/gi, 'I can')
    .replace(/\bVambah\b/gi, 'I')
  return /\bVambah\b/i.test(normalized) ? fallback : normalized
}

function reviewerTrace(input: {
  evidenceSummary: string
  patterns: Array<Record<string, unknown>>
  claimBoundaries: string[]
  calibrationReferences: SocialContentCalibrationReference[]
}) {
  return {
    evidence_summary: input.evidenceSummary,
    source_urls: input.patterns.map((pattern) => pattern.source_url).filter(Boolean),
    approved_pattern_count: input.patterns.length,
    claim_boundaries: input.claimBoundaries,
    calibration_reference_ids: input.calibrationReferences.map((reference) => reference.id),
    calibration_causal_boundary: 'correlational_only',
    transformation_boundary: 'Use source material for reviewer trace, proof direction, and claim boundaries only. Do not paste source summaries, packet titles, campaign mechanics, or platform instructions into public copy.',
  }
}

function reviewDraftSideEffects(): SocialChannelReviewDraftPacket['side_effects'] {
  return {
    provider_generation: false,
    upload: false,
    publish: false,
    schedule: false,
    external_post: false,
  }
}

function selectCalibrationReferences(input?: SocialContentCalibrationReference[]) {
  const available = input?.length
    ? input
    : listSocialContentCalibrationReferences({ platform: 'linkedin' })
  const successfulHistory = available.filter((reference) => reference.source_type === 'portfolio_content_history')
  return (successfulHistory.length ? successfulHistory : available).slice(0, 3)
}

function channelOrchestrationEvidence(input: {
  channel: SocialContentIntelligenceChannel
  contentAngle: string
  patternPromise: string
  calibrationReferences: SocialContentCalibrationReference[]
}) {
  const voiceReferences = input.calibrationReferences
  const sharedAgents = [
    {
      name: 'Shaka',
      role: 'Chief of Staff',
      responsibility: 'Owns the central insight, campaign fit, backlog routing, and human approval path.',
    },
    {
      name: 'Askia',
      role: 'Research Analyst',
      responsibility: 'Summarizes public creator/outlier patterns as reusable structures without copying source wording or visual identity.',
    },
    {
      name: 'Amina',
      role: 'Challenger Reviewer',
      responsibility: 'Checks source distance, claim boundaries, channel fit, and whether the draft sounds like Vambah.',
    },
  ]
  const sharedSurfaces = [
    {
      label: 'Content Intelligence',
      route: '/admin/agents/content-intelligence',
      purpose: 'Campaign calendar, research packets, and channel lane readiness.',
    },
    {
      label: 'Agentic Dashboard Backlog',
      route: '/admin/agents/coordination',
      purpose: 'Central Shaka work item and approval state.',
    },
  ]
  const voiceTranslation = {
    source: 'Public-safe Vambah voice calibration library derived from docs/linkedin-voice.md and approved Portfolio patterns.',
    status: 'applied' as const,
    reference_ids: voiceReferences.map((reference) => reference.id),
    provenance: Array.from(new Set(voiceReferences.map((reference) => reference.provenance))),
    principles: [
      'Open with a concrete triggering event or tension.',
      'Make the operating system visible before making the claim.',
      'Use plain, practical language with moral clarity.',
      'Connect the personal builder authority to the useful takeaway.',
      'End with a specific question, invitation, or next action.',
    ],
    avoid: [
      'Generic AI hype.',
      'Detached consulting jargon.',
      'Copying creator scripts, titles, thumbnails, or visual identity.',
      'Private Chronicle notes, raw chats, client records, credentials, or hidden admin data.',
    ],
    calibration_application: {
      causal_claim_boundary: 'correlational_only' as const,
      selected_references: voiceReferences.map((reference) => ({
        id: reference.id,
        source_type: reference.source_type,
        engagement_recommendation: reference.engagement_signal,
        why_it_worked: reference.why_it_worked,
        experiment_tags: reference.experiment_tags ?? null,
      })),
    },
  }
  const sharedPrivacyNotes = [
    'Use public-safe Portfolio/admin proof only.',
    'Redact private names, client data, tokens, raw Chronicle notes, and personal account details.',
    'Provider generation, upload, scheduling, and publishing remain separate approval gates.',
  ]
  const visualQualityStandard = {
    version: SOCIAL_VISUAL_QUALITY_STANDARD_VERSION as typeof SOCIAL_VISUAL_QUALITY_STANDARD_VERSION,
    approval_round_target: 'first_or_second_round' as const,
    objective: 'Create a source-bound, consulting-grade visual that is useful enough to save, bookmark, or reuse as a reference.',
    required_checks: [
      'The subject is inspectable: use real product, gameplay, workflow, or proof imagery when the content centers an owned product.',
      'The asset includes a clear subject plus at least three substantive detail, process, comparison, or decision sections.',
      'The practical value and field-level traceability are visible without requiring the reviewer to infer them.',
      'The dominant composition is distinct from recent approved assets unless a content-specific reuse rationale is recorded.',
      'Desktop and mobile evidence proves legibility, hierarchy, contrast, and overflow behavior.',
    ],
    required_receipts: [
      'subject_asset_receipt',
      'field_source_binding_receipt',
      'template_novelty_receipt',
      'desktop_legibility_receipt',
      'mobile_legibility_receipt',
    ],
    template_policy: 'Templates are structural starting points, not repeated finished compositions. Vary the visual grammar to fit the subject, evidence, and reader utility.',
    product_evidence_policy: 'A logo, icon, or atmospheric poster cannot stand in for the product when privacy-safe screenshots, gameplay, or inspectable product imagery are available.',
    gate_status: 'required_before_visual_human_review' as const,
  }
  const channelDetails: Record<SocialContentIntelligenceChannel, {
    format: string
    structure: string[]
    success_criteria: string[]
    portfolio_surfaces: Array<{ label: string; route: string; purpose: string }>
    recommended_assets: string[]
    portfolio_snapshots: string[]
    illustration_direction: string
  }> = {
    linkedin: {
      format: 'Thought-leadership post with carousel or framework illustration support.',
      structure: [
        'Triggering event or tension in the first 210 characters.',
        'Plain-language diagnosis of the operating problem.',
        'Portfolio proof that shows the workflow, gate, or receipt.',
        'Practical takeaway and specific response-driving CTA.',
      ],
      success_criteria: [
        'Sounds like Vambah, not a generic company account.',
        'Names the approval path and evidence without overclaiming autonomy.',
        'Includes a visual mode recommendation tied to the argument.',
      ],
      portfolio_surfaces: [
        ...sharedSurfaces,
        {
          label: 'Social Content Review',
          route: '/admin/social-content',
          purpose: 'LinkedIn copy, carousel/illustration, visual QA, and final platform submission gate.',
        },
      ],
      recommended_assets: ['Framework illustration', 'App screenshot carousel', 'Source/evidence references'],
      portfolio_snapshots: ['/admin/social-content', '/admin/agents/content-intelligence', '/admin/agents/coordination'],
      illustration_direction: `Show the operating path behind the point: ${input.patternPromise || input.contentAngle}`,
    },
    youtube: {
      format: 'Long-form YouTube video packet with script, thumbnail/title, final asset, and upload-readiness gates.',
      structure: [
        'Opening hook makes the audience problem concrete in the first 30 seconds.',
        'Source basis names the Portfolio or campaign evidence behind the claim.',
        'Middle section turns the insight into a usable framework, walkthrough, or proof narrative.',
        'Final section gives a clear next step and confirms what remains human-gated before upload.',
      ],
      success_criteria: [
        'Title, description, thumbnail, final video URL, and visibility are reviewable before provider handoff.',
        'Script and b-roll plan match the approved source packet without exposing private admin data.',
        'Upload readiness remains pending until final human submission approval and provider config are present.',
      ],
      portfolio_surfaces: [
        ...sharedSurfaces,
        {
          label: 'Video Generation',
          route: '/admin/content/video-generation',
          purpose: 'Long-form script, b-roll plan, render readiness, and final video review.',
        },
        {
          label: 'Social Content Review',
          route: '/admin/social-content',
          purpose: 'YouTube title, description, thumbnail readiness, final video URL, privacy/rights, and platform submission gate.',
        },
      ],
      recommended_assets: ['Full-video script', 'Storyboard beats', 'B-roll plan', 'Thumbnail/title variants', 'Final video URL'],
      portfolio_snapshots: ['/admin/content/video-generation', '/admin/social-content', '/admin/agents/content-intelligence'],
      illustration_direction: 'Translate the source pattern into an original AmaduTown video narrative with visible evidence and gates.',
    },
    youtube_shorts: {
      format: 'Vertical short-form script with proof b-roll and render-readiness gate.',
      structure: [
        'Hook names the pain in the first 3 seconds.',
        'Frame the missed operating layer.',
        'Show proof through Portfolio b-roll or screen snapshots.',
        'Close with a crisp principle or next action.',
      ],
      success_criteria: [
        'The first 30 seconds include pain, authority, and proof.',
        'B-roll is tied to storyboard beats.',
        'Render readiness remains pending until human approval.',
      ],
      portfolio_surfaces: [
        ...sharedSurfaces,
        {
          label: 'Video Generation',
          route: '/admin/content/video-generation',
          purpose: 'Script review, b-roll, render readiness, generated review, and evidence packet.',
        },
      ],
      recommended_assets: ['Portfolio b-roll', 'Proof-screen snapshots', 'Thumbnail direction', 'Caption-safe on-screen text'],
      portfolio_snapshots: ['/admin/content/video-generation', '/admin/agents/content-intelligence', '/admin/agents/coordination'],
      illustration_direction: 'Use motion around the receipt path: source, challenger, approval, platform gate.',
    },
    instagram_reels: {
      format: 'Vertical Reel with cover text, proof b-roll, and safe-area-aware captioning.',
      structure: [
        'Visual-first hook with cover text.',
        'Short spoken or captioned setup of the pain.',
        'One clear proof screen or b-roll moment.',
        'Caption expands the practical takeaway.',
      ],
      success_criteria: [
        'Cover text can stand without sound.',
        'Proof is inspectable on mobile.',
        'Caption preserves Vambah voice and does not read like a recycled LinkedIn post.',
      ],
      portfolio_surfaces: [
        ...sharedSurfaces,
        {
          label: 'Visual Assets',
          route: '/admin/content/visual-assets',
          purpose: 'Cover image, b-roll, proof snapshots, and export-readiness review.',
        },
      ],
      recommended_assets: ['Cover frame', 'Vertical proof b-roll', 'Caption-safe screenshots', 'Optional framework illustration crop'],
      portfolio_snapshots: ['/admin/content/visual-assets', '/admin/content/video-generation', '/admin/agents/content-intelligence'],
      illustration_direction: 'Create a clean cover frame that translates the proof into an AmaduTown visual cue.',
    },
    tiktok: {
      format: 'Vertical short with direct hook, original narration, and platform-safe audio path.',
      structure: [
        'Start with the tension in plain language.',
        'Use fast proof cuts from Portfolio surfaces.',
        'Keep on-screen text short and central.',
        'End with a question or principle that fits the platform.',
      ],
      success_criteria: [
        'Audio rights are explicit before export.',
        'The proof is understandable without exposing private admin data.',
        'The hook is conversational, direct, and not overproduced.',
      ],
      portfolio_surfaces: [
        ...sharedSurfaces,
        {
          label: 'Video Generation',
          route: '/admin/content/video-generation',
          purpose: 'Script, b-roll, audio rights, render readiness, and final review.',
        },
      ],
      recommended_assets: ['Original narration', 'Platform-safe b-roll', 'First-frame cover', 'Caption-safe proof cuts'],
      portfolio_snapshots: ['/admin/content/video-generation', '/admin/agents/content-intelligence', '/admin/agents/coordination'],
      illustration_direction: 'Use quick proof cuts rather than a dense diagram; keep the operating path visible but simple.',
    },
    x: {
      format: 'Short-form X post or lightweight thread prepared for manual handoff.',
      structure: [
        'Lead with the strongest tension in the first sentence.',
        'Translate the source packet into one clear claim or thread spine.',
        'Keep the CTA specific and avoid unsupported platform-native promises.',
        'Route through manual handoff until a connected X provider path exists.',
      ],
      success_criteria: [
        'The post can stand alone inside X length constraints or expand into a thread.',
        'Source and claim boundaries remain visible before handoff.',
        'No automatic posting, scheduling, or provider action is implied.',
      ],
      portfolio_surfaces: [
        ...sharedSurfaces,
        {
          label: 'Social Content Review',
          route: '/admin/social-content',
          purpose: 'X copy, references, CTA, and final manual handoff gate.',
        },
      ],
      recommended_assets: ['Concise post copy', 'Optional thread outline', 'CTA/URL', 'Source references'],
      portfolio_snapshots: ['/admin/social-content', '/admin/agents/content-intelligence', '/admin/agents/coordination'],
      illustration_direction: 'Prefer text-first framing; use visuals only when the proof or framework needs more than a post can carry.',
    },
    thumbnail: {
      format: 'YouTube thumbnail review packet with original AmaduTown-owned visual direction.',
      structure: [
        'One mobile-readable promise tied to the approved insight.',
        'One original visual metaphor or Portfolio proof object.',
        'Clear subject, contrast, and safe-area spacing for the final export.',
        'Source-distance notes that prevent copying creator thumbnail identity.',
      ],
      success_criteria: [
        'Thumbnail text is short enough to read on mobile.',
        'Visual direction uses AmaduTown-owned assets, approved avatar imagery, or original illustration.',
        'No campaign mechanics, private admin data, or source creator visual identity are exposed.',
      ],
      portfolio_surfaces: [
        ...sharedSurfaces,
        {
          label: 'Visual Assets',
          route: '/admin/content/visual-assets',
          purpose: 'Thumbnail concepts, source-distance review, rights/privacy, and export readiness.',
        },
        {
          label: 'Social Content Review',
          route: '/admin/social-content',
          purpose: 'Thumbnail attachment, privacy/rights QA, and final platform submission gate.',
        },
      ],
      recommended_assets: ['AmaduTown shield', 'Approved avatar image', 'Portfolio proof screenshot', 'Original framework illustration'],
      portfolio_snapshots: ['/admin/content/visual-assets', '/admin/social-content', '/admin/agents/content-intelligence'],
      illustration_direction: `Create a thumbnail that visualizes the proof behind the point: ${input.patternPromise || input.contentAngle}`,
    },
  }
  const detail = channelDetails[input.channel]
  return {
    agents: sharedAgents,
    portfolio_surfaces: detail.portfolio_surfaces,
    channel_structure: {
      format: detail.format,
      structure: detail.structure,
      success_criteria: detail.success_criteria,
    },
    voice_translation: voiceTranslation,
    editorial_challenger: {
      reviewer: 'Amina ruleset' as const,
      status: 'passed' as const,
      implementation: 'deterministic_pre_human_gate' as const,
      checked_areas: ['source distance', 'claim boundaries', 'channel fit', 'Vambah voice', 'internal-note leakage'],
    },
    visual_reinforcement: {
      status: 'pending_visual_stage' as const,
      avatar_policy: 'required_before_render' as const,
      enforcement_route: '/admin/content/video-generation',
      recommended_assets: detail.recommended_assets,
      portfolio_snapshots: detail.portfolio_snapshots,
      illustration_direction: detail.illustration_direction,
      privacy_notes: sharedPrivacyNotes,
      quality_standard: visualQualityStandard,
    },
  }
}

export function buildLinkedInYoutubeReviewDrafts(input: {
  insight: Record<string, unknown>
  generatedAt?: string
  latestFeedback?: Record<string, unknown> | null
  calibrationReferences?: SocialContentCalibrationReference[]
  youtubeDescriptionResearchPackets?: Array<Record<string, unknown>>
  priorYoutubeDescriptionRemediationReceipts?: YouTubeDescriptionRemediationReceipt[]
}): LinkedInYoutubeReviewDrafts {
  const insight = input.insight
  const generatedAt = input.generatedAt ?? new Date().toISOString()
  const title = firstString(insight.title, 'Untitled Shaka insight')
  const triggeringEvent = firstString(insight.triggering_event, title)
  const whyVambahCanSpeak = firstString(
    insight.why_vambah_can_speak,
    'I am close enough to the work to explain what changed, what remains bounded, and what still needs review.',
  )
  const evidenceSummary = firstString(insight.evidence_summary, 'Evidence summary pending.')
  const audience = firstString(insight.audience, 'Product leaders, founders, operators, and teams evaluating agentic AI.')
  const brandGoal = firstString(insight.brand_goal, 'Show AmaduTown\'s practical approach to governed AI operations and invite serious operator conversations.')
  const contentAngle = firstString(
    insight.content_angle,
    'AI should reduce burden only when evidence, ownership, and approval gates are visible.',
  )
  const hook = firstString(insight.suggested_hook, contentAngle)
  const claimBoundaries = asStringArray(insight.claim_boundaries)
  const rawPatterns = asRecordArray(insight.approved_research_patterns)
  const patterns = rawPatterns.map(compactResearchPattern)
  const calibrationReferences = selectCalibrationReferences(input.calibrationReferences)
  const patternPromise = firstString(...patterns.map((pattern) => pattern.promise_value))
  const sourceBoundary = 'Drafts are generated for human review only. Public research patterns are framework inputs, not source copy.'
  const guidance = latestFeedbackGuidance(input.latestFeedback)
  const trace = reviewerTrace({ evidenceSummary, patterns, claimBoundaries, calibrationReferences })
  const publicAngle = firstPersonPublicText(contentAngle, 'AI tools earn trust when the handoff is visible before public action.')
  const publicTrigger = firstPersonPublicText(triggeringEvent, 'A working AI workflow still needs a visible approval path.')
  const publicHook = firstPersonPublicText(hook, 'AI speed means less if nobody can see the handoff.')
  const publicTitle = firstPersonPublicText(title, 'Visible review gates for AI content')
  const publicWhyIcanSpeak = firstPersonSpeakerText(
    whyVambahCanSpeak,
    'I am close enough to the work to explain what changed, what remains bounded, and what still needs review.',
  )
  const publicPrinciple = 'Trust is not created by more output. It is created by a visible handoff before the output reaches people.'
  const sharedSource = {
    insight_title: title,
    triggering_event: triggeringEvent,
    content_angle: contentAngle,
    evidence_summary: evidenceSummary,
    audience,
    brand_goal: brandGoal,
    speaker_authority: publicWhyIcanSpeak,
  }

  const linkedinPostText = [
    publicTrigger,
    '',
    publicAngle,
    '',
    `That matters because ${publicWhyIcanSpeak}`,
    '',
    'The practical test is simple: can the system show what the draft is based on, who touched it, and what still needs review before it reaches the public?',
    '',
    'That is the difference between automation that creates more burden and automation that earns the right to move.',
  ].filter((line) => line !== '').join('\n')

  const youtubeHook = truncate(publicHook, 120)
  const firstThirtySeconds = [
    youtubeHook,
    'The mistake is thinking the demo is the finish line.',
    'The real test starts when the output needs evidence, ownership, and a human approval gate before it reaches the public.',
  ].join(' ')
  const youtubeShortsScript = [
    youtubeHook,
    'The output may be fast, but speed does not answer who checked the source, who owns the decision, or what is still blocked.',
    'Look for the source, the owner, the approval gate, and the final human decision.',
    'If the handoff is invisible, the automation is not ready.',
  ]
  const instagramReelsScript = [
    truncate(publicPrinciple, 70),
    publicAngle,
    'Look for the source, the owner, the approval gate, and the final human decision.',
    'Save this as a review checklist before turning any AI draft into public content.',
  ]
  const tiktokScript = [
    youtubeHook,
    'Fast output is not the same as a trustworthy handoff.',
    'The risky part is not that AI wrote something. The risky part is when nobody can tell what it was based on.',
    'If you cannot show the receipt, slow the handoff down.',
  ]
  const fullVideoScript = [
    youtubeHook,
    publicTrigger,
    publicWhyIcanSpeak,
    publicAngle,
    'Here is the practical test: can you see the source, the owner, the approval gate, and the final human decision?',
    'Make the source, owner, approval gate, final asset, and provider boundary visible before anything reaches the public.',
    'Where does your own AI or content workflow lose trust between draft and public action?',
  ]
  const storyboardScenes = [
    'Face-to-camera hook with the triggering event.',
    'Screen capture of the review gate or backlog surface.',
    'B-roll showing evidence, owner, and approval status.',
    'Closing frame with the principle and AmaduTown branding.',
  ]
  const bRollHints = [
    'Content Intelligence dashboard',
    'Agentic Dashboard Backlog',
    'Social Content approval gates',
  ]
  const onScreenText = [
    'AI output needs receipts.',
    'Every risky action needs a gate.',
    'Trust is an operating layer.',
  ]
  const nativeThumbnailText = truncate(firstPersonPublicText(patternPromise, 'Receipts Before Reach'), 34)
  const nativeCoverText = truncate(firstPersonPublicText(patternPromise, 'Show the gate before the output'), 52)
  const thumbnailSourcePatterns = patterns
    .map((pattern) => pattern.thumbnail_pattern || pattern.promise_value || pattern.hook_structure)
    .filter(Boolean)
  const youtubeDescriptionEvidence = buildYouTubeOutlierDescriptionLibrary({
    researchPackets: input.youtubeDescriptionResearchPackets?.length
      ? input.youtubeDescriptionResearchPackets
      : rawPatterns,
    targetTopics: [
      ...asStringArray(insight.topics),
      ...asStringArray(insight.topic_ids),
      ...asStringArray(insight.entity_identities),
      title,
      contentAngle,
      triggeringEvent,
    ],
    requiredTopicIdentities: [
      ...asStringArray(insight.entity_identities),
      ...asStringArray(insight.topic_ids),
      ...asStringArray(insight.topics),
    ],
    generatedAt,
    targetAudienceSize: numberOrNull(insight.audience_size),
    priorRemediationReceipts: input.priorYoutubeDescriptionRemediationReceipts,
  })
  const youtubeDescriptionBlocked = youtubeDescriptionEvidence.release_readiness === 'blocked'
  const youtubeDescriptionRecoveryReason = youtubeDescriptionEvidence.blockers[0]
    ?? 'YouTube description evidence must pass its remediation gate before Human QA.'
  const youtubeDescriptionCta = youtubeDescriptionEvidence.status === 'ready'
    ? youtubeDescriptionEvidence.recommended_structure.cta_style === 'subscribe'
      ? 'Subscribe for more practical breakdowns of governed AI systems and the products behind them.'
      : youtubeDescriptionEvidence.recommended_structure.cta_style === 'comment'
        ? 'Tell me which part of your own AI workflow still needs a clearer handoff.'
        : youtubeDescriptionEvidence.recommended_structure.cta_style === 'question'
          ? 'Where does your own AI workflow lose trust between draft and public action?'
          : 'Use this review path to inspect the source, owner, approval gate, and final decision in your own workflow.'
    : 'Where does your own AI workflow lose trust between draft and public action?'

  return {
    linkedin: {
      channel: 'linkedin',
      generated_at: generatedAt,
      approval_status: 'in_review',
      shared_source: sharedSource,
      source_insight_title: title,
      source_use_boundary: sourceBoundary,
      reviewer_action_guidance: guidance,
      fields: {
        post_text: linkedinPostText,
        cta: 'Where have you seen AI create more work because the approval path was never designed?',
        cta_url: null,
        hashtags: ['#AIProduct', '#ProductManagement', '#AmaduTownAdvisory', '#TechForGood'],
        visual_mode: 'carousel_or_framework_illustration_review',
        screenshot_routes: ['/admin/agents/content-intelligence', '/admin/agents/coordination'],
        references: patterns.map((pattern) => pattern.source_url).filter(Boolean),
        reviewer_trace: trace,
        claim_boundaries: claimBoundaries,
      },
      orchestration_evidence: channelOrchestrationEvidence({
        channel: 'linkedin',
        contentAngle,
        patternPromise,
        calibrationReferences,
      }),
      source_research_patterns: patterns,
      side_effects: reviewDraftSideEffects(),
    },
    youtube: {
      channel: 'youtube',
      generated_at: generatedAt,
      approval_status: youtubeDescriptionBlocked ? 'blocked' : 'in_review',
      decision_note: youtubeDescriptionBlocked ? youtubeDescriptionRecoveryReason : null,
      shared_source: sharedSource,
      source_insight_title: title,
      source_use_boundary: sourceBoundary,
      reviewer_action_guidance: guidance,
      fields: {
        title_variants: [
          truncate(`${publicTitle}: the operating layer behind AI trust`, 90),
          truncate(`${youtubeHook} | AmaduTown`, 90),
        ],
        description: [
          publicAngle,
          '',
          'A practical look at the review path behind trustworthy AI-enabled content: source, owner, approval gate, final asset, and provider boundary.',
          '',
          'The goal is straightforward: make the handoff visible before the work reaches the public.',
          '',
          youtubeDescriptionCta,
        ].join('\n'),
        description_outlier_evidence: youtubeDescriptionEvidence,
        description_evidence_release_gate: {
          status: youtubeDescriptionBlocked ? 'blocked' : 'ready',
          recovery_reason: youtubeDescriptionBlocked ? youtubeDescriptionRecoveryReason : null,
        },
        opening_hook: youtubeHook,
        first_30_seconds: firstThirtySeconds,
        full_video_script: fullVideoScript,
        storyboard_beats: storyboardScenes,
        b_roll_plan: bRollHints,
        thumbnail_requirements: [
          'Use AmaduTown-owned or approved source visuals.',
          'Make the promise readable at mobile thumbnail size.',
          'Do not copy a creator thumbnail, title, or visual identity.',
        ],
        final_video_url: null,
        visibility_default: 'private',
        upload_readiness: 'pending_final_human_submission_gate',
        reviewer_trace: trace,
        claim_boundaries: claimBoundaries,
      },
      orchestration_evidence: channelOrchestrationEvidence({
        channel: 'youtube',
        contentAngle,
        patternPromise,
        calibrationReferences,
      }),
      source_research_patterns: patterns,
      side_effects: reviewDraftSideEffects(),
    },
    youtube_shorts: {
      channel: 'youtube_shorts',
      generated_at: generatedAt,
      approval_status: 'in_review',
      shared_source: sharedSource,
      source_insight_title: title,
      source_use_boundary: sourceBoundary,
      reviewer_action_guidance: guidance,
      fields: {
        hook: youtubeHook,
        first_30_seconds: firstThirtySeconds,
        script: youtubeShortsScript,
        target_duration_seconds: 45,
        storyboard_scenes: [
          'Face-to-camera hook naming the invisible handoff.',
          'Fast screen cut showing source and approval state.',
          'Proof b-roll of the review gate.',
          'End card with one principle.',
        ],
        b_roll_hints: bRollHints,
        on_screen_text: onScreenText,
        caption: 'Speed only helps when the handoff is visible before the output goes public.',
        render_readiness: 'pending_human_approval',
        reviewer_trace: trace,
        claim_boundaries: claimBoundaries,
      },
      orchestration_evidence: channelOrchestrationEvidence({
        channel: 'youtube_shorts',
        contentAngle,
        patternPromise,
        calibrationReferences,
      }),
      source_research_patterns: patterns,
      side_effects: reviewDraftSideEffects(),
    },
    instagram_reels: {
      channel: 'instagram_reels',
      generated_at: generatedAt,
      approval_status: 'in_review',
      shared_source: sharedSource,
      source_insight_title: title,
      source_use_boundary: sourceBoundary,
      reviewer_action_guidance: guidance,
      fields: {
        hook: youtubeHook,
        script: instagramReelsScript,
        target_duration_seconds: 45,
        storyboard_scenes: [
          'Cover frame with the trust principle.',
          'Vertical proof clip of the review path.',
          'Captioned checklist: source, owner, gate.',
          'Save/share close.',
        ],
        cover_text: nativeCoverText,
        caption: 'Before an AI draft becomes public content, the source, owner, approval gate, and final action boundary should be visible.',
        hashtags: ['#AIProduct', '#ProductManagement', '#AmaduTownAdvisory', '#TechForGood'],
        b_roll_assets: bRollHints,
        safe_area_notes: [
          'Keep captions and CTA clear of top and bottom app chrome.',
          'Use 9:16 vertical framing with the proof screen centered.',
          'Avoid exposing admin names, client data, private notes, or raw Chronicle material.',
        ],
        export_readiness: 'pending_human_approval',
        reviewer_trace: trace,
        claim_boundaries: claimBoundaries,
      },
      orchestration_evidence: channelOrchestrationEvidence({
        channel: 'instagram_reels',
        contentAngle,
        patternPromise,
        calibrationReferences,
      }),
      source_research_patterns: patterns,
      side_effects: reviewDraftSideEffects(),
    },
    tiktok: {
      channel: 'tiktok',
      generated_at: generatedAt,
      approval_status: 'in_review',
      shared_source: sharedSource,
      source_insight_title: title,
      source_use_boundary: sourceBoundary,
      reviewer_action_guidance: guidance,
      fields: {
        hook: youtubeHook,
        script: tiktokScript,
        target_duration_seconds: 45,
        storyboard_scenes: [
          'Start with the draft on screen.',
          'Cut to the missing handoff question.',
          'Show proof of source and approval status.',
          'End with a direct receipt-check prompt.',
        ],
        cover_frame: truncate('Show the receipt first', 48),
        caption: 'Fast AI output still needs a visible source, owner, and approval gate.',
        hashtags: ['#AIProduct', '#ProductOps', '#Automation', '#AmaduTown'],
        b_roll_assets: bRollHints,
        audio_rights: 'Use original narration, approved provider voiceover, or platform-safe audio only.',
        safe_area_notes: [
          'Keep text inside central 9:16 safe areas for TikTok controls.',
          'Use a first-frame promise that can stand without sound.',
          'Redact any private admin, client, Chronicle, or meeting-derived detail before export.',
        ],
        export_readiness: 'pending_human_approval',
        reviewer_trace: trace,
        claim_boundaries: claimBoundaries,
      },
      orchestration_evidence: channelOrchestrationEvidence({
        channel: 'tiktok',
        contentAngle,
        patternPromise,
        calibrationReferences,
      }),
      source_research_patterns: patterns,
      side_effects: reviewDraftSideEffects(),
    },
    x: {
      channel: 'x',
      generated_at: generatedAt,
      approval_status: 'in_review',
      shared_source: sharedSource,
      source_insight_title: title,
      source_use_boundary: sourceBoundary,
      reviewer_action_guidance: guidance,
      fields: {
        post_text: truncate([
          publicTrigger,
          publicAngle,
          publicWhyIcanSpeak,
          'Can the system show the source, owner, approval gate, and public-action boundary before it reaches the audience?',
        ].join('\n\n'), 1100),
        thread_option: [
          `1. ${truncate(publicTrigger, 240)}`,
          `2. ${truncate(publicAngle, 240)}`,
          `3. ${truncate(publicPrinciple, 240)}`,
          '4. The trust move is not more output. It is a visible handoff before public action.',
          '5. Manual handoff stays blocked until the final human approval gate clears.',
        ],
        cta: 'Where does your AI workflow lose trust between draft and public action?',
        cta_url: null,
        hashtags: ['#AIProduct', '#AgenticAI', '#ProductManagement'],
        manual_handoff_gate: 'pending_human_approval_and_connected_x_provider',
        references: patterns.map((pattern) => pattern.source_url).filter(Boolean),
        reviewer_trace: trace,
        claim_boundaries: claimBoundaries,
      },
      orchestration_evidence: channelOrchestrationEvidence({
        channel: 'x',
        contentAngle,
        patternPromise,
        calibrationReferences,
      }),
      source_research_patterns: patterns,
      side_effects: reviewDraftSideEffects(),
    },
    thumbnail: {
      channel: 'thumbnail',
      generated_at: generatedAt,
      approval_status: 'in_review',
      shared_source: sharedSource,
      source_insight_title: title,
      source_use_boundary: sourceBoundary,
      reviewer_action_guidance: guidance,
      fields: {
        primary_text: nativeThumbnailText,
        alternate_text_options: [
          truncate('Show the receipt first', 44),
          truncate('Receipts before autonomy', 44),
          truncate('Show the gate before the output', 44),
        ],
        visual_direction: 'Use an original AmaduTown visual: a first-person presenter or approved avatar in front of a simplified Portfolio approval path, with enough gutter between text and proof object.',
        source_thumbnail_references: thumbnailSourcePatterns,
        layout_requirements: [
          'Keep all text inside thumbnail safe areas with generous padding.',
          'Use one focal image or proof object instead of a cluttered diagram.',
          'Do not print campaign phase names, source-safe disclaimers, or internal strategy labels on the public asset.',
          'Do not copy any source creator thumbnail, title treatment, pose, colors, or visual identity.',
        ],
        asset_inputs: [
          'AmaduTown shield logo',
          'Approved Vambah/avatar image if available',
          'Portfolio proof screenshot with private data redacted',
          'Original framework illustration derived from the approved insight',
        ],
        review_readiness: 'pending_visual_privacy_qa',
        reviewer_trace: trace,
        claim_boundaries: claimBoundaries,
      },
      orchestration_evidence: channelOrchestrationEvidence({
        channel: 'thumbnail',
        contentAngle,
        patternPromise,
        calibrationReferences,
      }),
      source_research_patterns: patterns,
      side_effects: reviewDraftSideEffects(),
    },
  }
}

export function socialCandidateReceiptMetadata(candidate: TopicTriggerCandidate) {
  return {
    candidate_class: candidate.candidate_class ?? null,
    receipt_policy: candidate.receipt_policy ?? null,
    receipt_lineage: candidate.receipt_lineage ?? [],
    theme_identity: candidate.theme_identity ?? null,
    relevant_owned_capability: candidate.relevant_owned_capability ?? null,
    confidence: candidate.confidence ?? null,
    actionable_next_step: candidate.actionable_next_step ?? null,
    public_signal: candidate.public_signal ?? null,
  }
}

export function socialInsightMetadataFromCandidate(input: {
  candidate: TopicTriggerCandidate
  packet: TopicTriggerPacket
  triggerSource: string
  researchPacketIds?: string[]
}) {
  const { candidate, packet, triggerSource } = input
  return {
    social_topic_trigger: true,
    insight_version: 'social_content_intelligence_v1',
    trigger_source: triggerSource,
    source_policy: packet.source_policy,
    source_counts: packet.source_counts,
    generated_at: packet.generated_at,
    generated_by: packet.generated_by,
    model: packet.model,
    provider: packet.provider,
    notes: packet.notes,
    privacy_boundary: packet.privacy_boundary,
    source_receipts: candidate.source_receipts,
    ...socialCandidateReceiptMetadata(candidate),
    product_ids: candidate.product_ids,
    priority_score: candidate.priority_score,
    priority_tier: candidate.priority_tier,
    priority_reasons: candidate.priority_reasons,
    dedupe_fingerprint: candidate.dedupe_fingerprint,
    coverage_report: packet.coverage_report,
    research_packet_ids: input.researchPacketIds ?? [],
    channel_lanes: defaultSocialChannelLanes(),
    insight: {
      candidate_id: candidate.id,
      title: candidate.title,
      triggering_event: candidate.triggering_event,
      source_type: candidate.source_type,
      source_label: candidate.source_label,
      source_ids: candidate.source_ids,
      why_vambah_can_speak: candidate.why_vambah_can_speak,
      brand_goal: candidate.brand_goal,
      content_angle: candidate.content_angle,
      suggested_hook: candidate.suggested_hook,
      audience: candidate.audience,
      sensitivity: candidate.sensitivity,
      evidence_summary: candidate.evidence_summary,
      claim_boundaries: candidate.claim_boundaries,
      source_receipts: candidate.source_receipts,
      ...socialCandidateReceiptMetadata(candidate),
      product_ids: candidate.product_ids,
      priority_score: candidate.priority_score,
      priority_tier: candidate.priority_tier,
      priority_reasons: candidate.priority_reasons,
      dedupe_fingerprint: candidate.dedupe_fingerprint,
      approved_research_patterns: [],
    },
  }
}

export function isSocialTopicTriggerWorkItem(item: AgentWorkItem) {
  return item.source_type === SOCIAL_TOPIC_TRIGGER_SOURCE_TYPE || item.metadata?.social_topic_trigger === true
}

export function socialTopicBacklogItemFromWorkItem(item: AgentWorkItem) {
  const metadata = item.metadata ?? {}
  const insight = asRecord(metadata.insight) ?? {}
  const lanes = normalizeSocialChannelLanes(metadata.channel_lanes)
  const linkedinLane = lanes.linkedin
  return {
    id: item.id,
    agent_work_item_id: item.id,
    candidate_key: item.idempotency_key?.replace(/^social-topic-trigger:/, '') ?? item.id,
    title: asString(insight.title) || item.title,
    triggering_event: asString(insight.triggering_event),
    source_type: asString(insight.source_type) || item.source_type,
    source_label: asString(insight.source_label) || item.source_label,
    source_ids: asStringArray(insight.source_ids),
    why_vambah_can_speak: asString(insight.why_vambah_can_speak),
    brand_goal: asString(insight.brand_goal),
    content_angle: asString(insight.content_angle) || item.objective,
    suggested_hook: asString(insight.suggested_hook),
    audience: asString(insight.audience),
    sensitivity: asString(insight.sensitivity) || 'needs_review',
    evidence_summary: asString(insight.evidence_summary),
    claim_boundaries: asStringArray(insight.claim_boundaries),
    source_receipts: Array.isArray(insight.source_receipts) ? insight.source_receipts : [],
    product_ids: asStringArray(insight.product_ids),
    priority_score: typeof insight.priority_score === 'number' ? insight.priority_score : 0,
    priority_tier: asString(insight.priority_tier) || 'low',
    priority_reasons: asStringArray(insight.priority_reasons),
    dedupe_fingerprint: asString(insight.dedupe_fingerprint),
    status: linkedinLane.status === 'selected' ? 'selected' : 'available',
    source_policy: asString(metadata.source_policy) || 'sanitized_summaries_only',
    source_counts: asRecord(metadata.source_counts) ?? {},
    generated_by: asString(metadata.generated_by) || null,
    generated_at: asString(metadata.generated_at) || item.created_at,
    last_seen_at: item.updated_at,
    channel_lanes: lanes,
    metadata,
  }
}

export function socialChannelLaneSummary(item: AgentWorkItem) {
  const lanes = normalizeSocialChannelLanes(item.metadata?.channel_lanes)
  return SOCIAL_CONTENT_INTELLIGENCE_CHANNELS.map((channel) => ({
    channel,
    label: CHANNEL_LABELS[channel],
    status: lanes[channel].status,
  }))
}

export function socialMetricsFromUnknown(value: unknown): CreatorAssetScoreInput {
  const record = asRecord(value) ?? {}
  return {
    views: numberOrNull(record.views),
    likes: numberOrNull(record.likes),
    comments: numberOrNull(record.comments),
    shares: numberOrNull(record.shares),
    follower_count: numberOrNull(record.follower_count ?? record.followers ?? record.subscriber_count),
    published_at: asString(record.published_at) || null,
    retrieved_at: asString(record.retrieved_at) || null,
    strategic_fit: numberOrNull(record.strategic_fit),
    channel_relative_performance: numberOrNull(record.channel_relative_performance),
  }
}
