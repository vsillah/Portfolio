import type { AttractionCampaign } from '@/lib/campaigns'
import type { SocialPlatform } from '@/lib/social-content'

export const SOCIAL_CONTENT_CALENDAR_CHANNELS = [
  'linkedin',
  'youtube',
  'youtube_shorts',
  'instagram',
  'instagram_reels',
  'facebook',
  'tiktok',
  'x',
  'thumbnail',
] as const

export const SOCIAL_CONTENT_CAMPAIGN_PHASES = ['tease', 'teach', 'proof', 'offer'] as const

export const SOCIAL_CONTENT_CALENDAR_DUE_STATUSES = [
  'planned',
  'due_soon',
  'due_now',
  'past_due',
  'completed',
  'cancelled',
] as const

export const SOCIAL_CONTENT_CALENDAR_AUTHORIZATION_STATUSES = [
  'not_required',
  'pending',
  'authorized',
  'rejected',
  'expired',
] as const

export const SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS = [
  'whisper_to_shout',
  'youtube_video_release',
  'short_form_series',
  'evergreen_authority',
  'case_study_proof_drop',
] as const

export type SocialContentCalendarChannel = (typeof SOCIAL_CONTENT_CALENDAR_CHANNELS)[number]
export type SocialContentCampaignPhase = (typeof SOCIAL_CONTENT_CAMPAIGN_PHASES)[number]
export type SocialContentCalendarDueStatus = (typeof SOCIAL_CONTENT_CALENDAR_DUE_STATUSES)[number]
export type SocialContentCalendarAuthorizationStatus =
  (typeof SOCIAL_CONTENT_CALENDAR_AUTHORIZATION_STATUSES)[number]
export type SocialContentCalendarTemplateKey = (typeof SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS)[number]

export type SocialContentCalendarItem = {
  id: string
  campaign_id: string | null
  agent_work_item_id: string | null
  social_content_id: string | null
  channel: SocialContentCalendarChannel
  campaign_phase: SocialContentCampaignPhase
  title: string
  planned_angle: string | null
  scheduled_for: string
  due_status: SocialContentCalendarDueStatus
  authorization_status: SocialContentCalendarAuthorizationStatus
  authorization_due_at: string | null
  last_pinged_at: string | null
  autonomy_eligible: boolean
  metadata: Record<string, unknown>
  created_by: string | null
  created_at: string
  updated_at: string
  attraction_campaigns?: {
    id: string
    name: string
    slug: string
    status: string
    starts_at: string | null
    ends_at: string | null
  } | null
  agent_work_items?: {
    id: string
    title: string
    status: string
    priority?: string | null
  } | null
  social_content_queue?: {
    id: string
    updated_at?: string
    image_url?: string | null
    content_format?: string | null
    status: string
    platform?: SocialPlatform | null
    target_platforms?: SocialPlatform[] | null
    post_text?: string | null
    scheduled_for?: string | null
    rag_context?: Record<string, unknown> | null
    social_content_publishes?: Array<{
      id: string
      platform: string
      status: string
    }> | null
  } | null
}

export type SocialContentCalendarGateKind =
  | 'copy'
  | 'visual_media'
  | 'platform_draft_handoff'
  | 'final_submission'
  | 'provider_configuration'
  | 'publication_status'

export type SocialContentCalendarGateSummary = {
  kind: SocialContentCalendarGateKind
  label: string
  owner: string
  action: string
  detail: string
  deepLinkStep: 'copy' | 'visuals' | 'draft' | 'submit' | 'status'
  manualOnly: boolean
}

export type SocialContentCalendarGateRow = {
  id: string
  social_content_id: string | null
  channel: SocialContentCalendarChannel
  due_status: string
  authorization_status: string
  metadata?: unknown
  social_content_queue?: {
    id: string
    status?: string | null
    social_content_publishes?: Array<{
      status?: string | null
    }> | null
  } | null
}

export const CALENDAR_SIDE_EFFECTS = {
  provider_generation: false,
  upload: false,
  external_schedule: false,
  publish: false,
  external_post: false,
} as const

export const CALENDAR_CHANNEL_LABELS: Record<SocialContentCalendarChannel, string> = {
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
  youtube_shorts: 'YouTube Shorts',
  instagram: 'Instagram',
  instagram_reels: 'Instagram Reels',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  x: 'X',
  thumbnail: 'Thumbnail',
}

const CALENDAR_MANUAL_PROVIDER_CHANNELS = new Set<SocialContentCalendarChannel>([
  'facebook',
  'instagram',
  'instagram_reels',
  'tiktok',
  'x',
  'youtube',
  'youtube_shorts',
])

const CALENDAR_VISUAL_CHANNELS = new Set<SocialContentCalendarChannel>([
  'instagram',
  'instagram_reels',
  'tiktok',
  'youtube',
  'youtube_shorts',
  'thumbnail',
])

export const CALENDAR_GATE_LABELS: Record<SocialContentCalendarGateKind, string> = {
  copy: 'Copy approval',
  visual_media: 'Visual/media readiness',
  platform_draft_handoff: 'Platform draft handoff',
  final_submission: 'Final submission gate',
  provider_configuration: 'Provider configuration',
  publication_status: 'Publication status',
}

export const CAMPAIGN_PHASE_LABELS: Record<SocialContentCampaignPhase, string> = {
  tease: 'Tease',
  teach: 'Teach',
  proof: 'Proof',
  offer: 'Offer',
}

export type SocialContentCalendarTemplateMilestone = {
  key: string
  campaign_phase: SocialContentCampaignPhase
  channel: SocialContentCalendarChannel
  title_prefix: string
  planned_angle: string
  relative_position: number
  fallback_day_offset: number
  recommended_lead_time_days: number
  required_assets: string[]
  approval_gates: string[]
  source_urls: string[]
}

export type SocialContentCalendarTemplate = {
  key: SocialContentCalendarTemplateKey
  label: string
  description: string
  goal_types: string[]
  source_urls: string[]
  milestones: SocialContentCalendarTemplateMilestone[]
}

export type SocialContentCalendarTemplateRecommendation = {
  key: SocialContentCalendarTemplateKey
  label: string
  score: number
  reasons: string[]
  matched_terms: string[]
}

export type SocialContentCalendarMilestoneRationale = {
  summary: string
  campaign_fit: string
  timing: string
  required_inputs: string[]
  approval_gates: string[]
  source_labels: string[]
}

const SOURCE_URLS = {
  youtubeCreators: 'https://www.youtube.com/creators/grow/optimize-your-content/',
  youtubePremieres: 'https://support.google.com/youtube/answer/9080341',
  thinkWithGooglePlaybook: 'https://www.thinkwithgoogle.com/_qs/documents/1601/youtube-playbook.pdf',
  instagramBestPractices: 'https://about.fb.com/news/2024/10/best-practices-education-hub-creators-instagram/',
  hubspotCalendar: 'https://offers.hubspot.com/social-media-content-calendar',
  asanaCalendar: 'https://asana.com/templates/social-media-calendar',
} as const

export const SOCIAL_CONTENT_CALENDAR_SOURCE_LABELS: Record<string, string> = {
  [SOURCE_URLS.youtubeCreators]: 'YouTube creator optimization guidance',
  [SOURCE_URLS.youtubePremieres]: 'YouTube premiere launch guidance',
  [SOURCE_URLS.thinkWithGooglePlaybook]: 'Think with Google Creator Playbook',
  [SOURCE_URLS.instagramBestPractices]: 'Instagram creator best practices',
  [SOURCE_URLS.hubspotCalendar]: 'HubSpot social calendar template',
  [SOURCE_URLS.asanaCalendar]: 'Asana social media calendar template',
}

export const SOCIAL_CONTENT_CALENDAR_TEMPLATES: Record<
  SocialContentCalendarTemplateKey,
  SocialContentCalendarTemplate
> = {
  whisper_to_shout: {
    key: 'whisper_to_shout',
    label: 'Whisper-to-shout launch',
    description: 'A campaign arc that starts with a small signal, teaches the frame, shows proof, then makes the offer.',
    goal_types: ['campaign_launch', 'product_release', 'offer_push'],
    source_urls: [SOURCE_URLS.hubspotCalendar, SOURCE_URLS.asanaCalendar],
    milestones: [
      {
        key: 'small_tension',
        campaign_phase: 'tease',
        channel: 'linkedin',
        title_prefix: 'Tease',
        planned_angle: 'Open with a small tension, observation, or question that makes the campaign problem visible.',
        relative_position: 0.1,
        fallback_day_offset: 0,
        recommended_lead_time_days: 14,
        required_assets: ['triggering_event', 'campaign_problem', 'audience'],
        approval_gates: ['copy_review'],
        source_urls: [SOURCE_URLS.hubspotCalendar, SOURCE_URLS.asanaCalendar],
      },
      {
        key: 'teaching_frame',
        campaign_phase: 'teach',
        channel: 'linkedin',
        title_prefix: 'Teach',
        planned_angle: 'Give the audience a useful framework or operating lesson connected to the campaign promise.',
        relative_position: 0.35,
        fallback_day_offset: 3,
        recommended_lead_time_days: 10,
        required_assets: ['framework', 'claim_boundaries'],
        approval_gates: ['copy_review', 'source_review'],
        source_urls: [SOURCE_URLS.hubspotCalendar],
      },
      {
        key: 'proof_signal',
        campaign_phase: 'proof',
        channel: 'linkedin',
        title_prefix: 'Proof',
        planned_angle: 'Show evidence, a shipped example, client-safe result, or lived project insight that earns trust.',
        relative_position: 0.65,
        fallback_day_offset: 6,
        recommended_lead_time_days: 7,
        required_assets: ['proof_asset', 'privacy_review'],
        approval_gates: ['copy_review', 'privacy_review'],
        source_urls: [SOURCE_URLS.asanaCalendar],
      },
      {
        key: 'clear_offer',
        campaign_phase: 'offer',
        channel: 'linkedin',
        title_prefix: 'Offer',
        planned_angle: 'Make the clearest campaign offer, bonus, release, or invitation as the campaign reaches the shout moment.',
        relative_position: 0.9,
        fallback_day_offset: 9,
        recommended_lead_time_days: 3,
        required_assets: ['offer', 'cta_url', 'publishing_gate'],
        approval_gates: ['copy_review', 'authorization_gate'],
        source_urls: [SOURCE_URLS.hubspotCalendar],
      },
      {
        key: 'x_conversation_starter',
        campaign_phase: 'offer',
        channel: 'x',
        title_prefix: 'X conversation',
        planned_angle: 'Turn the shout moment into a concise conversation starter that points people back to the release without implying automated posting.',
        relative_position: 0.95,
        fallback_day_offset: 10,
        recommended_lead_time_days: 2,
        required_assets: ['approved_copy', 'cta_url', 'manual_handoff_gate'],
        approval_gates: ['copy_review', 'manual_platform_handoff'],
        source_urls: [SOURCE_URLS.hubspotCalendar],
      },
    ],
  },
  youtube_video_release: {
    key: 'youtube_video_release',
    label: 'YouTube video release',
    description: 'A video-led calendar with topic validation, hook/script readiness, thumbnail/title work, launch, and post-publish learning.',
    goal_types: ['youtube_release', 'video_launch', 'authority_building'],
    source_urls: [
      SOURCE_URLS.youtubeCreators,
      SOURCE_URLS.youtubePremieres,
      SOURCE_URLS.thinkWithGooglePlaybook,
    ],
    milestones: [
      {
        key: 'topic_and_promise',
        campaign_phase: 'tease',
        channel: 'linkedin',
        title_prefix: 'Topic promise',
        planned_angle: 'Validate why this video should exist now: the audience problem, searchable promise, and Vambah-specific reason to speak.',
        relative_position: 0.12,
        fallback_day_offset: 0,
        recommended_lead_time_days: 21,
        required_assets: ['topic_trigger', 'audience_problem', 'research_pattern'],
        approval_gates: ['insight_review'],
        source_urls: [SOURCE_URLS.youtubeCreators, SOURCE_URLS.thinkWithGooglePlaybook],
      },
      {
        key: 'hook_script_and_broll',
        campaign_phase: 'teach',
        channel: 'youtube',
        title_prefix: 'Hook and script',
        planned_angle: 'Prepare the first 30 seconds, full-video script, storyboard, b-roll list, source basis, and claim boundaries before production.',
        relative_position: 0.38,
        fallback_day_offset: 4,
        recommended_lead_time_days: 14,
        required_assets: ['context_source_basis', 'hook', 'script', 'storyboard', 'b_roll_hints'],
        approval_gates: ['script_copy_review', 'privacy_review'],
        source_urls: [SOURCE_URLS.youtubeCreators],
      },
      {
        key: 'thumbnail_title_package',
        campaign_phase: 'proof',
        channel: 'thumbnail',
        title_prefix: 'Thumbnail and title',
        planned_angle: 'Develop title and thumbnail variants that translate the source pattern into AmaduTown style without copying the creator reference.',
        relative_position: 0.68,
        fallback_day_offset: 8,
        recommended_lead_time_days: 7,
        required_assets: ['thumbnail_reference', 'title_variants', 'brand_adaptation'],
        approval_gates: ['thumbnail_review', 'brand_review'],
        source_urls: [SOURCE_URLS.youtubeCreators, SOURCE_URLS.thinkWithGooglePlaybook],
      },
      {
        key: 'publish_and_retro',
        campaign_phase: 'offer',
        channel: 'youtube',
        title_prefix: 'Publish gate and retro',
        planned_angle: 'Prepare the final human submission gate, YouTube title, description, thumbnail readiness, final video URL, visibility, target channel, and post-release learning review.',
        relative_position: 0.9,
        fallback_day_offset: 12,
        recommended_lead_time_days: 2,
        required_assets: ['youtube_title', 'youtube_description', 'thumbnail_readiness', 'final_video_url', 'visibility_setting', 'target_channel_config', 'analytics_retro'],
        approval_gates: ['platform_draft_readiness', 'final_human_submission_gate', 'configured_youtube_upload_adapter', 'post_publish_review'],
        source_urls: [SOURCE_URLS.youtubePremieres, SOURCE_URLS.youtubeCreators],
      },
    ],
  },
  short_form_series: {
    key: 'short_form_series',
    label: 'Short-form series',
    description: 'A repeatable Reels/Shorts sequence that tests multiple hooks from one approved insight before scaling the winning angle.',
    goal_types: ['short_form_series', 'reels_series', 'shorts_series'],
    source_urls: [SOURCE_URLS.instagramBestPractices, SOURCE_URLS.youtubeCreators],
    milestones: [
      {
        key: 'series_hypothesis',
        campaign_phase: 'tease',
        channel: 'linkedin',
        title_prefix: 'Series hypothesis',
        planned_angle: 'State the recurring audience tension and the internal insight that makes this a useful short-form series.',
        relative_position: 0.1,
        fallback_day_offset: 0,
        recommended_lead_time_days: 10,
        required_assets: ['triggering_event', 'series_thesis'],
        approval_gates: ['insight_review'],
        source_urls: [SOURCE_URLS.instagramBestPractices],
      },
      {
        key: 'hook_batch',
        campaign_phase: 'teach',
        channel: 'instagram_reels',
        title_prefix: 'Hook batch',
        planned_angle: 'Draft three hook/script variants with safe-area notes, captions, b-roll hints, and a clear first-frame promise.',
        relative_position: 0.35,
        fallback_day_offset: 2,
        recommended_lead_time_days: 7,
        required_assets: ['hook_variants', 'script', 'safe_area_notes'],
        approval_gates: ['script_review', 'visual_review'],
        source_urls: [SOURCE_URLS.instagramBestPractices],
      },
      {
        key: 'proof_cutdown',
        campaign_phase: 'proof',
        channel: 'tiktok',
        title_prefix: 'Proof cutdown',
        planned_angle: 'Create the TikTok-ready proof cutdown that points to the shipped feature, client-safe project, or Chronicle observation.',
        relative_position: 0.65,
        fallback_day_offset: 5,
        recommended_lead_time_days: 4,
        required_assets: ['proof_asset', 'vertical_video', 'caption', 'cover_frame', 'audio_rights', 'privacy_review'],
        approval_gates: ['script_review', 'privacy_review', 'export_readiness'],
        source_urls: [SOURCE_URLS.youtubeCreators],
      },
      {
        key: 'winning_angle_review',
        campaign_phase: 'offer',
        channel: 'instagram_reels',
        title_prefix: 'Winning angle review',
        planned_angle: 'Review performance and comments, select the next variation, and queue the follow-up authorization gate.',
        relative_position: 0.9,
        fallback_day_offset: 8,
        recommended_lead_time_days: 1,
        required_assets: ['metrics_snapshot', 'comment_review', 'next_variation'],
        approval_gates: ['performance_review'],
        source_urls: [SOURCE_URLS.instagramBestPractices, SOURCE_URLS.asanaCalendar],
      },
    ],
  },
  evergreen_authority: {
    key: 'evergreen_authority',
    label: 'Evergreen authority',
    description: 'A durable thought-leadership sequence for topics that should keep earning trust after the campaign window ends.',
    goal_types: ['authority', 'evergreen', 'education'],
    source_urls: [SOURCE_URLS.youtubeCreators, SOURCE_URLS.hubspotCalendar],
    milestones: [
      {
        key: 'evergreen_problem',
        campaign_phase: 'tease',
        channel: 'linkedin',
        title_prefix: 'Evergreen problem',
        planned_angle: 'Name the recurring operational problem in plain language and connect it to a current trigger.',
        relative_position: 0.15,
        fallback_day_offset: 0,
        recommended_lead_time_days: 14,
        required_assets: ['triggering_event', 'audience_problem'],
        approval_gates: ['copy_review'],
        source_urls: [SOURCE_URLS.hubspotCalendar],
      },
      {
        key: 'framework_asset',
        campaign_phase: 'teach',
        channel: 'linkedin',
        title_prefix: 'Framework',
        planned_angle: 'Publish the core framework, mental model, or operating principle that the audience can reuse.',
        relative_position: 0.42,
        fallback_day_offset: 4,
        recommended_lead_time_days: 10,
        required_assets: ['framework', 'reference_sources'],
        approval_gates: ['source_review', 'copy_review'],
        source_urls: [SOURCE_URLS.youtubeCreators],
      },
      {
        key: 'visual_explainer',
        campaign_phase: 'proof',
        channel: 'thumbnail',
        title_prefix: 'Visual explainer',
        planned_angle: 'Create a reusable visual, carousel, or thumbnail-style asset that makes the framework memorable.',
        relative_position: 0.7,
        fallback_day_offset: 7,
        recommended_lead_time_days: 6,
        required_assets: ['visual_brief', 'brand_review'],
        approval_gates: ['visual_review'],
        source_urls: [SOURCE_URLS.youtubeCreators, SOURCE_URLS.asanaCalendar],
      },
      {
        key: 'evergreen_cta',
        campaign_phase: 'offer',
        channel: 'linkedin',
        title_prefix: 'Evergreen CTA',
        planned_angle: 'Point the audience toward the durable resource, service, or next conversation without making the post feel like a hard launch.',
        relative_position: 0.9,
        fallback_day_offset: 10,
        recommended_lead_time_days: 2,
        required_assets: ['resource_link', 'cta'],
        approval_gates: ['authorization_gate'],
        source_urls: [SOURCE_URLS.hubspotCalendar],
      },
    ],
  },
  case_study_proof_drop: {
    key: 'case_study_proof_drop',
    label: 'Case study proof drop',
    description: 'A proof-first sequence for client-safe shipped work, product evidence, or operating results that need privacy review.',
    goal_types: ['case_study', 'proof_drop', 'client_safe_project'],
    source_urls: [SOURCE_URLS.asanaCalendar, SOURCE_URLS.hubspotCalendar],
    milestones: [
      {
        key: 'context_without_secrets',
        campaign_phase: 'tease',
        channel: 'linkedin',
        title_prefix: 'Context',
        planned_angle: 'Set up the before-state and why the work mattered without exposing client, meeting, or Chronicle-sensitive details.',
        relative_position: 0.12,
        fallback_day_offset: 0,
        recommended_lead_time_days: 14,
        required_assets: ['client_safe_context', 'privacy_boundaries'],
        approval_gates: ['privacy_review'],
        source_urls: [SOURCE_URLS.asanaCalendar],
      },
      {
        key: 'operating_lesson',
        campaign_phase: 'teach',
        channel: 'linkedin',
        title_prefix: 'Lesson',
        planned_angle: 'Extract the operating lesson from the project so the content teaches instead of merely announcing.',
        relative_position: 0.38,
        fallback_day_offset: 3,
        recommended_lead_time_days: 10,
        required_assets: ['lesson', 'claim_boundaries'],
        approval_gates: ['copy_review', 'source_review'],
        source_urls: [SOURCE_URLS.hubspotCalendar],
      },
      {
        key: 'evidence_package',
        campaign_phase: 'proof',
        channel: 'linkedin',
        title_prefix: 'Evidence',
        planned_angle: 'Prepare screenshots, metrics, before/after notes, or a carousel from approved evidence only.',
        relative_position: 0.68,
        fallback_day_offset: 7,
        recommended_lead_time_days: 7,
        required_assets: ['screenshots', 'metrics', 'redaction_review'],
        approval_gates: ['visual_review', 'privacy_review'],
        source_urls: [SOURCE_URLS.asanaCalendar],
      },
      {
        key: 'objection_and_offer',
        campaign_phase: 'offer',
        channel: 'linkedin',
        title_prefix: 'Objection and offer',
        planned_angle: 'Address the likely objection, then invite the audience into the relevant offer or conversation.',
        relative_position: 0.9,
        fallback_day_offset: 10,
        recommended_lead_time_days: 2,
        required_assets: ['objection', 'offer', 'cta'],
        approval_gates: ['authorization_gate'],
        source_urls: [SOURCE_URLS.hubspotCalendar],
      },
    ],
  },
}

export function isCalendarChannel(value: unknown): value is SocialContentCalendarChannel {
  return typeof value === 'string'
    && SOCIAL_CONTENT_CALENDAR_CHANNELS.includes(value as SocialContentCalendarChannel)
}

export function isCampaignPhase(value: unknown): value is SocialContentCampaignPhase {
  return typeof value === 'string'
    && SOCIAL_CONTENT_CAMPAIGN_PHASES.includes(value as SocialContentCampaignPhase)
}

export function isDueStatus(value: unknown): value is SocialContentCalendarDueStatus {
  return typeof value === 'string'
    && SOCIAL_CONTENT_CALENDAR_DUE_STATUSES.includes(value as SocialContentCalendarDueStatus)
}

export function isAuthorizationStatus(value: unknown): value is SocialContentCalendarAuthorizationStatus {
  return typeof value === 'string'
    && SOCIAL_CONTENT_CALENDAR_AUTHORIZATION_STATUSES.includes(
      value as SocialContentCalendarAuthorizationStatus,
    )
}

export function isCalendarTemplateKey(value: unknown): value is SocialContentCalendarTemplateKey {
  return typeof value === 'string'
    && SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS.includes(value as SocialContentCalendarTemplateKey)
}

export function normalizeCalendarChannel(value: unknown): SocialContentCalendarChannel {
  return isCalendarChannel(value) ? value : 'linkedin'
}

export function normalizeCampaignPhase(value: unknown): SocialContentCampaignPhase {
  return isCampaignPhase(value) ? value : 'tease'
}

export function normalizeDueStatus(value: unknown): SocialContentCalendarDueStatus {
  return isDueStatus(value) ? value : 'planned'
}

export function normalizeAuthorizationStatus(value: unknown): SocialContentCalendarAuthorizationStatus {
  return isAuthorizationStatus(value) ? value : 'pending'
}

export function normalizeCalendarTemplateKey(value: unknown): SocialContentCalendarTemplateKey {
  return isCalendarTemplateKey(value) ? value : 'whisper_to_shout'
}

export function getCalendarTemplate(value?: unknown): SocialContentCalendarTemplate {
  return SOCIAL_CONTENT_CALENDAR_TEMPLATES[normalizeCalendarTemplateKey(value)]
}

const TEMPLATE_RECOMMENDATION_ORDER: SocialContentCalendarTemplateKey[] = [
  'whisper_to_shout',
  'youtube_video_release',
  'short_form_series',
  'evergreen_authority',
  'case_study_proof_drop',
]

const TEMPLATE_RECOMMENDATION_TERMS: Record<
  SocialContentCalendarTemplateKey,
  Array<{ term: string; reason: string; weight: number }>
> = {
  whisper_to_shout: [
    { term: 'launch', reason: 'Campaign language points to a launch arc.', weight: 3 },
    { term: 'offer', reason: 'Offer language needs tease-to-conversion pacing.', weight: 3 },
    { term: 'bonus', reason: 'Bonus language fits a whisper-to-shout sequence.', weight: 2 },
    { term: 'release', reason: 'Release language benefits from staged announcements.', weight: 2 },
    { term: 'promotion', reason: 'Promotional language maps to campaign pacing.', weight: 2 },
  ],
  youtube_video_release: [
    { term: 'youtube', reason: 'YouTube language calls for video-led milestones.', weight: 4 },
    { term: 'video', reason: 'Video language needs hook, script, thumbnail, and launch gates.', weight: 3 },
    { term: 'thumbnail', reason: 'Thumbnail language makes the video release template stronger.', weight: 3 },
    { term: 'premiere', reason: 'Premiere language maps to YouTube launch planning.', weight: 3 },
    { term: 'creator', reason: 'Creator language points to public video research patterns.', weight: 2 },
  ],
  short_form_series: [
    { term: 'reel', reason: 'Reels language needs short-form batches and safe-area planning.', weight: 4 },
    { term: 'short', reason: 'Short-form language benefits from repeatable hook testing.', weight: 3 },
    { term: 'tiktok', reason: 'TikTok language maps to short-form series planning.', weight: 3 },
    { term: 'instagram', reason: 'Instagram language fits the Reels planning lane.', weight: 3 },
    { term: 'series', reason: 'Series language benefits from repeated variations.', weight: 2 },
  ],
  evergreen_authority: [
    { term: 'evergreen', reason: 'Evergreen language calls for durable authority content.', weight: 4 },
    { term: 'authority', reason: 'Authority language fits a reusable education sequence.', weight: 3 },
    { term: 'education', reason: 'Education language needs framework and reference milestones.', weight: 3 },
    { term: 'framework', reason: 'Framework language fits an evergreen teaching asset.', weight: 3 },
    { term: 'guide', reason: 'Guide language points to durable thought-leadership content.', weight: 2 },
  ],
  case_study_proof_drop: [
    { term: 'case study', reason: 'Case-study language needs proof and privacy review.', weight: 4 },
    { term: 'proof', reason: 'Proof language calls for evidence packaging.', weight: 3 },
    { term: 'client', reason: 'Client language needs privacy-safe evidence handling.', weight: 3 },
    { term: 'shipped', reason: 'Shipped-work language maps to a proof drop.', weight: 3 },
    { term: 'result', reason: 'Result language benefits from metrics and before/after framing.', weight: 2 },
    { term: 'evidence', reason: 'Evidence language points to screenshot and source review.', weight: 2 },
  ],
}

function recommendationText(campaign: Pick<AttractionCampaign, 'name' | 'description' | 'campaign_type'>) {
  return `${campaign.name} ${campaign.description ?? ''} ${campaign.campaign_type}`.toLowerCase()
}

function uniqueValues(values: string[]) {
  return Array.from(new Set(values))
}

export function recommendCalendarTemplates(
  campaign: Pick<AttractionCampaign, 'name' | 'description' | 'campaign_type'>,
): SocialContentCalendarTemplateRecommendation[] {
  const text = recommendationText(campaign)

  return TEMPLATE_RECOMMENDATION_ORDER
    .map((key, orderIndex) => {
      const template = SOCIAL_CONTENT_CALENDAR_TEMPLATES[key]
      const termMatches = TEMPLATE_RECOMMENDATION_TERMS[key].filter(({ term }) => text.includes(term))
      const matchedTerms = termMatches.map(({ term }) => term)
      const reasons = termMatches.map(({ reason }) => reason)
      let score = termMatches.reduce((total, match) => total + match.weight, 0)

      if (campaign.campaign_type === 'free_challenge' && key === 'short_form_series') {
        score += 3
        reasons.push('Challenge campaigns benefit from repeatable short-form prompts.')
        matchedTerms.push('free_challenge')
      }
      if ((campaign.campaign_type === 'bonus_credit' || campaign.campaign_type === 'win_money_back') && key === 'whisper_to_shout') {
        score += 3
        reasons.push('Offer-backed campaigns benefit from staged campaign pacing.')
        matchedTerms.push(campaign.campaign_type)
      }
      if (key === 'whisper_to_shout') {
        score += 1
        reasons.push('Safe default for time-bound campaign announcements.')
      }

      return {
        key,
        label: template.label,
        score,
        reasons: uniqueValues(reasons).slice(0, 3),
        matched_terms: uniqueValues(matchedTerms),
        orderIndex,
      }
    })
    .filter((recommendation) => recommendation.score > 0)
    .sort((a, b) => b.score - a.score || a.orderIndex - b.orderIndex)
    .map(({ orderIndex: _orderIndex, ...recommendation }) => recommendation)
}

export function calendarSourceLabels(sourceUrls: string[]) {
  return sourceUrls.map((url) => SOCIAL_CONTENT_CALENDAR_SOURCE_LABELS[url] || url)
}

function campaignFitText(
  campaign: Pick<AttractionCampaign, 'name'> & Partial<Pick<AttractionCampaign, 'description' | 'campaign_type'>>,
  template: SocialContentCalendarTemplate,
) {
  const description = typeof campaign.description === 'string' && campaign.description.trim()
    ? campaign.description.trim()
    : null
  const type = typeof campaign.campaign_type === 'string' && campaign.campaign_type.trim()
    ? campaign.campaign_type.replace(/_/g, ' ')
    : null

  if (description) {
    return `${template.label} fits "${campaign.name}" because the campaign brief points to: ${description}`
  }
  if (type) {
    return `${template.label} fits "${campaign.name}" because the campaign type is ${type}.`
  }
  return `${template.label} is the selected planning arc for "${campaign.name}".`
}

export function calendarMilestoneRationale(
  campaign: Pick<AttractionCampaign, 'name'> & Partial<Pick<AttractionCampaign, 'description' | 'campaign_type'>>,
  template: SocialContentCalendarTemplate,
  milestone: SocialContentCalendarTemplateMilestone,
): SocialContentCalendarMilestoneRationale {
  const phase = CAMPAIGN_PHASE_LABELS[milestone.campaign_phase]
  const channel = CALENDAR_CHANNEL_LABELS[milestone.channel]

  return {
    summary: `${phase} milestone for ${channel}: ${milestone.planned_angle}`,
    campaign_fit: campaignFitText(campaign, template),
    timing: `${milestone.recommended_lead_time_days} day lead time keeps ${phase.toLowerCase()} work reviewable before the scheduled campaign moment.`,
    required_inputs: milestone.required_assets,
    approval_gates: milestone.approval_gates,
    source_labels: calendarSourceLabels(milestone.source_urls),
  }
}

export function defaultAuthorizationDueAt(scheduledFor: string | Date) {
  const scheduled = typeof scheduledFor === 'string' ? new Date(scheduledFor) : scheduledFor
  if (!Number.isFinite(scheduled.getTime())) return null
  const due = new Date(scheduled.getTime() - 24 * 60 * 60 * 1000)
  return due.toISOString()
}

export function deriveDueStatus(
  scheduledFor: string | Date,
  now: Date = new Date(),
): SocialContentCalendarDueStatus {
  const scheduled = typeof scheduledFor === 'string' ? new Date(scheduledFor) : scheduledFor
  if (!Number.isFinite(scheduled.getTime())) return 'planned'

  const diffMs = scheduled.getTime() - now.getTime()
  if (diffMs < -2 * 60 * 60 * 1000) return 'past_due'
  if (diffMs <= 2 * 60 * 60 * 1000) return 'due_now'
  if (diffMs <= 24 * 60 * 60 * 1000) return 'due_soon'
  return 'planned'
}

export function dueGateWindow(scheduledFor: string | Date, now: Date = new Date()): '24h' | '2h' | null {
  const scheduled = typeof scheduledFor === 'string' ? new Date(scheduledFor) : scheduledFor
  if (!Number.isFinite(scheduled.getTime())) return null
  const diffMs = scheduled.getTime() - now.getTime()
  if (diffMs < -2 * 60 * 60 * 1000 || diffMs > 24 * 60 * 60 * 1000) return null
  if (diffMs <= 2 * 60 * 60 * 1000) return '2h'
  return '24h'
}

type CalendarDueGateScheduleInput = {
  scheduled_for: string
  authorization_due_at?: string | null
  metadata?: unknown
}

function normalizedIsoOrString(value: unknown) {
  const text = metadataString(value)
  if (!text) return null
  const date = new Date(text)
  return Number.isFinite(date.getTime()) ? date.toISOString() : text
}

export function calendarDueGateScheduleKey(item: CalendarDueGateScheduleInput) {
  return [
    `scheduled_for=${normalizedIsoOrString(item.scheduled_for) ?? 'invalid'}`,
    `authorization_due_at=${normalizedIsoOrString(item.authorization_due_at ?? null) ?? 'none'}`,
  ].join('|')
}

function calendarDueGatePingMatchesSchedule(ping: unknown, item: CalendarDueGateScheduleInput) {
  if (!ping) return false

  const pingMetadata = parseMetadata(ping)
  const pingScheduleKey = metadataString(pingMetadata.schedule_key)
  if (pingScheduleKey) {
    return pingScheduleKey === calendarDueGateScheduleKey(item)
  }

  const pingScheduledFor = normalizedIsoOrString(pingMetadata.scheduled_for)
  if (pingScheduledFor) {
    if (pingScheduledFor !== normalizedIsoOrString(item.scheduled_for)) return false

    const pingAuthorizationDueAt = normalizedIsoOrString(pingMetadata.authorization_due_at)
    if (pingAuthorizationDueAt) {
      return pingAuthorizationDueAt === normalizedIsoOrString(item.authorization_due_at ?? null)
    }

    return true
  }

  const itemMetadata = parseMetadata(item.metadata)
  const recalibration = parseMetadata(itemMetadata.calendar_recalibration)
  const priorScheduledFor = normalizedIsoOrString(recalibration.prior_scheduled_for)
  if (priorScheduledFor && priorScheduledFor !== normalizedIsoOrString(item.scheduled_for)) {
    return false
  }

  return true
}

export function calendarDueGatePingAlreadySent(
  item: CalendarDueGateScheduleInput,
  window: '24h' | '2h',
) {
  const metadata = parseMetadata(item.metadata)
  const pings = parseMetadata(metadata.due_gate_pings)
  return calendarDueGatePingMatchesSchedule(pings[window], item)
}

export function calendarMissedReleaseWindow(
  scheduledFor: string | Date,
  now: Date = new Date(),
  graceHours = 2,
) {
  const scheduled = typeof scheduledFor === 'string' ? new Date(scheduledFor) : scheduledFor
  if (!Number.isFinite(scheduled.getTime())) return false
  const graceMs = Math.max(0, graceHours) * 60 * 60 * 1000
  return scheduled.getTime() + graceMs < now.getTime()
}

export function calendarRecalibrationAnchor(now: Date = new Date(), leadHours = 24) {
  const leadMs = Math.max(1, leadHours) * 60 * 60 * 1000
  return new Date(now.getTime() + leadMs)
}

export type CalendarRecalibrationRow = Pick<
  SocialContentCalendarItem,
  | 'id'
  | 'scheduled_for'
  | 'authorization_status'
  | 'due_status'
  | 'metadata'
>

export type CalendarRecalibrationUpdate = {
  id: string
  prior_scheduled_for: string
  scheduled_for: string
  authorization_due_at: string | null
  due_status: SocialContentCalendarDueStatus
  metadata: Record<string, unknown>
}

const NON_RECALIBRATABLE_DUE_STATUSES = new Set<SocialContentCalendarDueStatus>(['completed', 'cancelled'])

export function unreleasedCalendarRowCanRecalibrate(row: CalendarRecalibrationRow) {
  if (parseMetadata(row.metadata).instagram_carousel != null) return false
  if (row.authorization_status === 'authorized') return false
  if (NON_RECALIBRATABLE_DUE_STATUSES.has(row.due_status)) return false
  const scheduled = new Date(row.scheduled_for)
  return Number.isFinite(scheduled.getTime())
}

export function recalibrateCalendarSequence(input: {
  rows: CalendarRecalibrationRow[]
  anchorItemId: string
  now?: Date
  leadHours?: number
  actor?: string
}) {
  const now = input.now ?? new Date()
  const anchor = input.rows.find((row) => row.id === input.anchorItemId)
  if (!anchor || !unreleasedCalendarRowCanRecalibrate(anchor)) return []

  const anchorDate = new Date(anchor.scheduled_for)
  if (!Number.isFinite(anchorDate.getTime())) return []

  const targetAnchorDate = calendarRecalibrationAnchor(now, input.leadHours)
  const shiftMs = targetAnchorDate.getTime() - anchorDate.getTime()

  return input.rows
    .filter((row) => {
      if (!unreleasedCalendarRowCanRecalibrate(row)) return false
      const scheduled = new Date(row.scheduled_for)
      return Number.isFinite(scheduled.getTime()) && scheduled.getTime() >= anchorDate.getTime()
    })
    .sort((left, right) => new Date(left.scheduled_for).getTime() - new Date(right.scheduled_for).getTime())
    .map((row): CalendarRecalibrationUpdate => {
      const priorDate = new Date(row.scheduled_for)
      const nextDate = new Date(priorDate.getTime() + shiftMs)
      const priorMetadata = parseMetadata(row.metadata)
      const dueGatePings = parseMetadata(priorMetadata.due_gate_pings)
      const dueGatePingHistory = Array.isArray(priorMetadata.due_gate_ping_history)
        ? priorMetadata.due_gate_ping_history
        : []
      const recalibrationHistory = Array.isArray(priorMetadata.calendar_recalibration_history)
        ? priorMetadata.calendar_recalibration_history
        : []
      const recalibration = {
        recalibrated_at: now.toISOString(),
        actor: input.actor ?? 'social_content_calendar_due_gates',
        reason: 'missed_unreleased_calendar_approval',
        anchor_item_id: input.anchorItemId,
        prior_scheduled_for: priorDate.toISOString(),
        shifted_by_ms: shiftMs,
      }
      const dueGatePingReset = Object.keys(dueGatePings).length > 0
        ? {
            reset_at: now.toISOString(),
            actor: input.actor ?? 'social_content_calendar_due_gates',
            reason: 'schedule_recalibrated',
            prior_scheduled_for: priorDate.toISOString(),
            scheduled_for: nextDate.toISOString(),
            due_gate_pings: dueGatePings,
          }
        : null
      return {
        id: row.id,
        prior_scheduled_for: priorDate.toISOString(),
        scheduled_for: nextDate.toISOString(),
        authorization_due_at: defaultAuthorizationDueAt(nextDate),
        due_status: deriveDueStatus(nextDate, now),
        metadata: {
          ...priorMetadata,
          calendar_recalibration: recalibration,
          calendar_recalibration_history: [
            ...recalibrationHistory.slice(-4),
            recalibration,
          ],
          due_gate_pings: {},
          ...(dueGatePingReset
            ? { due_gate_ping_history: [...dueGatePingHistory.slice(-4), dueGatePingReset] }
            : {}),
          external_execution_enabled: false,
        },
      }
    })
}

export function parseMetadata(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function metadataString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function calendarGateSummary(
  kind: SocialContentCalendarGateKind,
  detail: string,
  input: { channel: SocialContentCalendarChannel; manualOnly?: boolean },
): SocialContentCalendarGateSummary {
  const steps: Record<SocialContentCalendarGateKind, SocialContentCalendarGateSummary['deepLinkStep']> = {
    copy: 'copy',
    visual_media: 'visuals',
    platform_draft_handoff: 'draft',
    final_submission: 'submit',
    provider_configuration: 'submit',
    publication_status: 'status',
  }
  const actions: Record<SocialContentCalendarGateKind, string> = {
    copy: 'Review and approve the channel copy in Social Content.',
    visual_media: 'Review the media, cover, carousel, thumbnail, or video readiness before handoff.',
    platform_draft_handoff: 'Authorize or complete the internal draft handoff before launch timing is trusted.',
    final_submission: 'Approve the final platform submission gate inside Portfolio.',
    provider_configuration: 'Keep the row visible as blocked/manual until the provider setup is approved.',
    publication_status: 'Confirm publication status or recover the stale schedule before moving forward.',
  }
  return {
    kind,
    label: CALENDAR_GATE_LABELS[kind],
    owner: kind === 'provider_configuration' || input.manualOnly ? 'Integration Captain / Vambah' : 'Shaka / Vambah',
    action: actions[kind],
    detail,
    deepLinkStep: steps[kind],
    manualOnly: Boolean(input.manualOnly),
  }
}

export function calendarApprovalGateSummary(item: SocialContentCalendarGateRow): SocialContentCalendarGateSummary {
  const metadata = parseMetadata(item.metadata)
  const activation = parseMetadata(metadata.autoresearch_activation)
  const manualOnly = metadata.manual_only === true
    || metadata.provider_blocked === true
    || CALENDAR_MANUAL_PROVIDER_CHANNELS.has(item.channel)
  const queue = item.social_content_queue
  const publishes = queue?.social_content_publishes ?? []
  const queueStatus = queue?.status ?? null
  const providerBoundary = metadataString(metadata.provider_boundary)
  const firstGate = parseMetadata(metadata.first_blocked_or_pending_gate)
  const firstGateLabel = metadataString(firstGate.label) ?? metadataString(firstGate.key)

  if (item.due_status === 'completed' || publishes.some((publish) => publish.status === 'published')) {
    return calendarGateSummary(
      'publication_status',
      'Publication evidence is present. Confirm the status window and learning follow-up before closing the row.',
      { channel: item.channel, manualOnly },
    )
  }

  if (!queue && !item.social_content_id) {
    return calendarGateSummary(
      metadata.provider_blocked === true ? 'provider_configuration' : 'platform_draft_handoff',
      providerBoundary
        ?? firstGateLabel
        ?? 'No linked Social Content draft exists yet. Authorize only the internal draft handoff or keep this row blocked/manual.',
      { channel: item.channel, manualOnly },
    )
  }

  if (queueStatus === 'rejected' || item.authorization_status === 'rejected') {
    return calendarGateSummary(
      'copy',
      'The linked draft is rejected or returned for revision. Copy approval is the next gate before launch timing can be trusted.',
      { channel: item.channel, manualOnly },
    )
  }

  if (queueStatus === 'draft' || item.authorization_status === 'pending') {
    if (CALENDAR_VISUAL_CHANNELS.has(item.channel)) {
      return calendarGateSummary(
        'visual_media',
        firstGateLabel ?? 'Media, cover, carousel, thumbnail, video, or visual QA is still unresolved for this channel.',
        { channel: item.channel, manualOnly },
      )
    }
    return calendarGateSummary(
      'copy',
      firstGateLabel ?? 'Copy approval is still unresolved for the linked draft.',
      { channel: item.channel, manualOnly },
    )
  }

  if (publishes.some((publish) => publish.status === 'pending' || publish.status === 'failed')) {
    return calendarGateSummary(
      manualOnly ? 'provider_configuration' : 'final_submission',
      manualOnly
        ? (providerBoundary ?? 'The provider path is unsupported, manual, or not fully configured. Keep the row visible and fail closed.')
        : 'A publish row is pending or failed. Review the final submission gate before any provider action.',
      { channel: item.channel, manualOnly },
    )
  }

  if (queueStatus === 'scheduled') {
    return calendarGateSummary(
      'publication_status',
      'The item is scheduled internally. Confirm provider publication status and stale-window recovery before launch timing advances.',
      { channel: item.channel, manualOnly },
    )
  }

  const socialContentId = metadataString(activation.social_content_id) ?? item.social_content_id ?? queue?.id ?? null
  return calendarGateSummary(
    socialContentId ? 'final_submission' : 'platform_draft_handoff',
    socialContentId
      ? 'The linked draft exists, but final submission/publication evidence is not complete.'
      : 'The calendar row still needs an internal draft handoff before it can move toward submission.',
    { channel: item.channel, manualOnly },
  )
}

function dateOrNull(value: string | null | undefined) {
  if (!value) return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date : null
}

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function atLocalWorkHour(date: Date, hour = 10) {
  const next = new Date(date)
  next.setHours(hour, 0, 0, 0)
  return next
}

function campaignDateAt(start: Date, end: Date, ratio: number) {
  const time = start.getTime() + (end.getTime() - start.getTime()) * ratio
  return atLocalWorkHour(new Date(time))
}

export function campaignContentPlanSlots(
  campaign: Pick<AttractionCampaign, 'name' | 'starts_at' | 'ends_at'> & Partial<Pick<AttractionCampaign, 'description' | 'campaign_type'>>,
  options: { templateKey?: SocialContentCalendarTemplateKey } = {},
) {
  const start = dateOrNull(campaign.starts_at) ?? addDays(new Date(), 1)
  const end = dateOrNull(campaign.ends_at) ?? addDays(start, 21)
  const hasUsableWindow = end.getTime() > start.getTime()
  const baseStart = atLocalWorkHour(start)
  const template = getCalendarTemplate(options.templateKey)

  return template.milestones.map((milestone) => {
    const scheduledDate = hasUsableWindow
      ? campaignDateAt(start, end, milestone.relative_position)
      : addDays(baseStart, milestone.fallback_day_offset)
    const rationale = calendarMilestoneRationale(campaign, template, milestone)

    return {
      campaign_phase: milestone.campaign_phase,
      channel: milestone.channel,
      title: `${milestone.title_prefix}: ${campaign.name}`,
      planned_angle: milestone.planned_angle,
      scheduled_for: scheduledDate.toISOString(),
      authorization_due_at: defaultAuthorizationDueAt(scheduledDate),
      authorization_status: 'pending' as SocialContentCalendarAuthorizationStatus,
      due_status: deriveDueStatus(scheduledDate),
      autonomy_eligible: false,
      metadata: {
        generated_from: 'campaign_content_plan',
        campaign_arc: template.key,
        template_key: template.key,
        template_label: template.label,
        template_goal_types: template.goal_types,
        template_source_urls: template.source_urls,
        milestone_key: milestone.key,
        recommended_lead_time_days: milestone.recommended_lead_time_days,
        milestone_rationale: rationale,
        campaign_fit_summary: rationale.campaign_fit,
        source_labels: rationale.source_labels,
        required_assets: milestone.required_assets,
        approval_gates: milestone.approval_gates,
        source_urls: milestone.source_urls,
        external_execution_enabled: false,
      },
    }
  })
}
