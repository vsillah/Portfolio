'use client'

import { Suspense, useEffect, useState, useCallback, useRef } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { getBackUrl } from '@/lib/admin-return-context'
import { motion, AnimatePresence } from 'framer-motion'
import Image from 'next/image'
import {
  ArrowLeft,
  Save,
  CheckCircle2,
  XCircle,
  Send,
  Loader2,
  Image as ImageIcon,
  Volume2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Linkedin,
  Youtube,
  Instagram,
  Facebook,
  Hash,
  FileText,
  Sparkles,
  ExternalLink,
  AlertCircle,
  LayoutGrid,
  Download,
  Maximize2,
  X,
  BarChart3,
  Plus,
  Trash2,
  Lightbulb,
  Star,
  MessageSquare,
  ShieldAlert,
  FileSearch,
} from 'lucide-react'
import { LinkedInReviewSurface, ReviewedVideoPlayer } from '@/components/admin/SocialVideoReview'
import InstagramHandoffReadinessFixture from '@/components/admin/InstagramHandoffReadinessFixture'
import { isInstagramHandoffReadinessFixture } from '@/lib/instagram-handoff-readiness-fixture'
import { INSTAGRAM_COPY_GATE_QA_FIXTURE, INSTAGRAM_COPY_GATE_QA_ID } from '@/lib/social-instagram-copy-gate-qa-fixture'
import { isInstagramCarouselCaptureLocked, projectInstagramCarouselPreflight } from '@/lib/instagram-carousel-preflight'
import { socialContentReviewProjection } from '@/lib/social-content-review-projection'
import ProtectedRoute from '@/components/ProtectedRoute'
import Breadcrumbs from '@/components/admin/Breadcrumbs'
import MobileWorkflowSummary from '@/components/admin/MobileWorkflowSummary'
import PractitionerContentReview from '@/components/admin/PractitionerContentReview'
import AcceleratedCampaignReview from '@/components/admin/AcceleratedCampaignReview'
import CompactPostPreview from '@/components/admin/CompactPostPreview'
import AutoSizingScriptTextarea from '@/components/admin/AutoSizingScriptTextarea'
import ChannelNativeVideoReview, { getChannelVideoPacket } from '@/components/admin/ChannelNativeVideoReview'
import ChannelExperimentSocialReview, { getChannelExperimentSocialReview } from '@/components/admin/ChannelExperimentSocialReview'
import SocialCampaignReviewPacket from '@/components/admin/SocialCampaignReviewPacket'
import SocialVideoProductionControls from '@/components/admin/SocialVideoProductionControls'
import ArtifactEvidenceTrace from '@/components/admin/ArtifactEvidenceTrace'
import OutlierEvidenceScorecard from '@/components/admin/OutlierEvidenceScorecard'
import { validateYouTubePackagingEvidence, type YouTubePackagingTarget } from '@/lib/artifact-evidence-manifest'
import type { SocialVideoReviewPackage } from '@/lib/social-video-review-package'
import type { HeyGenLongFormProductionRecipe } from '@/lib/heygen-long-form-production-recipe'
import { getCurrentSession } from '@/lib/auth'
import { fetchWithSessionRecovery } from '@/lib/authenticated-fetch'
import { postScheduleRecoveryDecision } from '@/lib/social-schedule-recovery-client'
import {
  STATUS_CONFIG,
  PLATFORMS,
  FRAMEWORK_VISUAL_TYPES,
  getFullPostText,
} from '@/lib/social-content'
import { SocialGateDeepLinkLanding } from '@/lib/social-gate-deep-link'
import { socialReleaseReview } from '@/lib/social-release-review-ui'
import { isMetaTarget, verifiedMetaDraftHandoff } from '@/lib/social-meta-draft-handoff'
import { buildVideoRenderApproval } from '@/lib/video-render-approval'
import {
  getProductionAssets,
  getVideoRedactionGate,
  type RedactionReviewDecision,
} from '@/lib/social-production-assets'
import { getAgentifiedVisualStrategyQaBySocialContentId } from '@/lib/agentified-visual-strategy-qa'
import {
  buildPlatformOrchestrationPlan,
  getPlatformSubmissionGate,
  isPlatformSubmissionGateApproved,
  type PlatformOrchestrationStageState,
} from '@/lib/social-platform-orchestration'
import {
  deriveSocialContentLifecycleProjection,
  hasReceiptBackedLinkedInVisualApproval,
  hasSocialContentVisualPrerequisites,
  isDurableCopyApprovedStatus,
  lifecyclePrerequisiteFailure,
  validateSocialContentFinalCopyQuality,
} from '@/lib/social-content-lifecycle'
import { validatePractitionerContentQuality } from '@/lib/social-practitioner-content'
import { isAcceleratedCampaignReviewItem, projectAcceleratedCampaignReview } from '@/lib/social-accelerated-campaign-review'
import { isAcceleratedVisualId } from '@/lib/accelerated-visual-ids'
import {
  getSocialContentDecisionReadiness,
  SOCIAL_CONTENT_DECISION_RECEIPT_KEYS,
  socialContentDecisionLabel,
  type SocialContentDecision,
} from '@/lib/social-content-decision-receipts'
import {
  isBoundSocialContentDecisionRoute,
  isSocialContentCanonicalGate,
  socialContentGateAnchor,
  socialContentGateStep,
} from '@/lib/social-content-decision-routing'
import type { SocialCalendarPreparationProjection } from '@/lib/social-calendar-preparation'
import {
  derivePublicationProjection,
  reconcilePublicationProjectionWithLifecycle,
  summarizePublicationProjections,
  type PublicationProjectionTone,
} from '@/lib/social-publication-status'
import type {
  SocialContentItem as BaseSocialContentItem,
  SocialContentPublish,
  SocialContentConfig,
  DeterministicVisualRenderProjection,
  ContentStatus,
  FrameworkVisualType,
  SocialPlatform,
} from '@/lib/social-content'
import { DETERMINISTIC_VISUAL_BINDING_QA_ID } from '@/lib/social-content'
import { DARK_CASTLE_PRODUCTION_RECOVERY_QA_FIXTURE, DARK_CASTLE_SOCIAL_CONTENT_ID, DARK_CASTLE_VISUAL_QA_ID } from '@/lib/social-approved-visual-contract'
import DarkCastleVisualRecovery from '@/components/admin/DarkCastleVisualRecovery'
import SocialVisualContractRecovery from '@/components/admin/SocialVisualContractRecovery'
import { needsSavedCopyVisualRecovery, SOCIAL_VISUAL_BACKLOG_QA_FIXTURE, SOCIAL_VISUAL_BACKLOG_QA_ID } from '@/lib/social-visual-contract-recovery'
import {
  DETERMINISTIC_VISUAL_ASPECT_RATIO_OPTIONS,
  DETERMINISTIC_VISUAL_RENDER_MODE,
  DETERMINISTIC_VISUAL_TEMPLATE_OPTIONS,
  deterministicVisualAllowedTypes,
  deterministicVisualRecipeCombinationIssue,
  deterministicVisualTemplateLabel,
  type DeterministicVisualAspectRatio,
  type DeterministicVisualTemplate,
} from '@/lib/social-deterministic-visual-recipe'
import type { SocialCommentInboxItem } from '@/lib/social-comment-inbox-ui'
import type { SocialContentCalibrationReference } from '@/lib/social-content-calibration-library'
import { outlierEvidenceCalibrationQaFixture } from '@/lib/social-outlier-evidence-calibration'
import { CHANNEL_EXPERIMENT_SOCIAL_DETAIL_FIXTURE, YOUTUBE_DESCRIPTION_COMPLETION_FIXTURE } from '@/lib/social-channel-experiment-qa-fixture'
import { SOCIAL_CAMPAIGN_REVIEW_FIXTURE, SOCIAL_CAMPAIGN_REVIEW_IDS, getSocialCampaignReviewPacket } from '@/lib/social-campaign-review-assets'
import {
  FACEBOOK_COMMENT_REFRESH_QA_FIXTURE,
  FACEBOOK_COMMENT_REFRESH_QA_ID,
} from '@/lib/social-comment-refresh-qa-fixture'
import Link from 'next/link'

const PLATFORM_ICONS: Record<string, React.ReactNode> = {
  linkedin: <Linkedin className="w-4 h-4" />,
  youtube: <Youtube className="w-4 h-4" />,
  instagram: <Instagram className="w-4 h-4" />,
  facebook: <Facebook className="w-4 h-4" />,
  tiktok: <Hash className="w-4 h-4" />,
  x: <X className="w-4 h-4" />,
}

const TOPIC_SOURCE_COVERAGE_QA_ID = 'topic-source-coverage-qa'

const PLATFORM_COLORS: Record<string, { active: string; inactive: string }> = {
  linkedin: { active: 'border-blue-500 bg-blue-100 text-blue-900 dark:bg-blue-600/20 dark:text-blue-200', inactive: 'border-border bg-card text-muted-foreground hover:border-blue-500/50 hover:text-foreground' },
  youtube: { active: 'border-red-500 bg-red-100 text-red-900 dark:bg-red-600/20 dark:text-red-200', inactive: 'border-border bg-card text-muted-foreground hover:border-red-500/50 hover:text-foreground' },
  instagram: { active: 'border-pink-500 bg-pink-100 text-pink-900 dark:bg-pink-600/20 dark:text-pink-200', inactive: 'border-border bg-card text-muted-foreground hover:border-pink-500/50 hover:text-foreground' },
  facebook: { active: 'border-blue-500 bg-blue-100 text-blue-900 dark:bg-blue-600/20 dark:text-blue-200', inactive: 'border-border bg-card text-muted-foreground hover:border-blue-500/50 hover:text-foreground' },
  tiktok: { active: 'border-cyan-500 bg-cyan-100 text-cyan-900 dark:bg-cyan-600/20 dark:text-cyan-100', inactive: 'border-border bg-card text-muted-foreground hover:border-cyan-500/50 hover:text-foreground' },
  x: { active: 'border-slate-400 bg-slate-100 text-slate-900 dark:border-slate-500 dark:bg-slate-100/15 dark:text-slate-100', inactive: 'border-border bg-card text-muted-foreground hover:border-slate-500/50 hover:text-foreground' },
}

const FINAL_GATE_ONLY_PLATFORMS = new Set<SocialPlatform>(['youtube', 'instagram'])

type SocialContentItem = BaseSocialContentItem & {
  copy_revision?: { current_version: string; state: 'needs_review' | 'blocked' | 'ready'; feedback: string | null; worker: 'not_configured'; release_locked?: boolean; has_saved_revision?: boolean }
  calendar_preparation?: SocialCalendarPreparationProjection | null
}

type GateState = 'approved' | 'in_review' | 'pending' | 'blocked' | 'rejected'
type SectionGateKey = 'visual_assets' | 'asset_packet' | 'privacy' | 'linkedin_draft'
type SectionGateDecision = 'approved' | 'rejected'
type ApprovalStep = 'context' | 'copy' | 'visuals' | 'draft' | 'submit' | 'status'
type CommentRefreshState = {
  status: 'success' | 'partial' | 'error' | 'blocked'
  title: string
  message: string
  errorMessages: string[]
  provider: string | null
  fetched: number | null
  insertedOrUpserted: number | null
  insertedOrUpsertedLabel: 'Inserted' | 'Upserted' | 'Inserted/upserted'
  skipped: number | null
}
type CommentInboxUnavailableState = {
  message: string
  recovery: string
}

const APPROVAL_STEPS: ApprovalStep[] = ['context', 'copy', 'visuals', 'draft', 'submit', 'status']
const COMMENT_REFRESH_SUPPORTED_PLATFORMS = new Set<SocialPlatform>(['youtube', 'instagram', 'facebook', 'x'])
const COMMENT_REFRESH_ERROR_LIMIT = 3
const SOCIAL_DECISION_CONTROL_BASE = 'min-h-11 w-full font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-radiant-gold/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 disabled:active:translate-y-0'
const SOCIAL_DECISION_ACTION_CLASS: Record<SocialContentDecision, string> = {
  approve: 'admin-console-button-primary',
  request_revision: 'admin-console-button-secondary',
  hold: 'admin-console-button-muted',
}

function getCommentRefreshRecoveryGuidance(platform: SocialPlatform): string {
  if (platform === 'x') {
    return 'Check X authorization, tweet.read/users.read scope, publication reconciliation, and the ingestion lane before retrying.'
  }
  if (platform === 'instagram' || platform === 'facebook') {
    return 'Check Meta authorization, required comment scopes, publication reconciliation, and the ingestion lane before retrying.'
  }
  return 'Check provider authorization, YouTube scope, publication reconciliation, and the ingestion lane before retrying.'
}

function isApprovalStep(value: string | null): value is ApprovalStep {
  return Boolean(value && APPROVAL_STEPS.includes(value as ApprovalStep))
}

function versionAssetUrl(url: string, version: string | null | undefined): string {
  if (!url || !version) return url

  const hashIndex = url.indexOf('#')
  const base = hashIndex === -1 ? url : url.slice(0, hashIndex)
  const hash = hashIndex === -1 ? '' : url.slice(hashIndex)
  const separator = base.includes('?') ? '&' : '?'

  return `${base}${separator}v=${encodeURIComponent(version)}${hash}`
}

const GATE_STATE_CONFIG: Record<GateState, { label: string; className: string }> = {
  approved: {
    label: 'Approved',
    className: 'border-emerald-600/40 bg-emerald-100 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200',
  },
  in_review: {
    label: 'In review',
    className: 'border-blue-600/40 bg-blue-100 text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200',
  },
  pending: {
    label: 'Pending',
    className: 'border-amber-600/45 bg-amber-100 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200',
  },
  blocked: {
    label: 'Blocked',
    className: 'border-red-600/40 bg-red-100 text-red-900 dark:border-red-500/35 dark:bg-red-500/10 dark:text-red-200',
  },
  rejected: {
    label: 'Rejected',
    className: 'border-red-600/45 bg-red-100 text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200',
  },
}

const PUBLICATION_TONE_CLASSES: Record<PublicationProjectionTone, string> = {
  green: 'border-emerald-600/40 bg-emerald-100 text-emerald-900 dark:border-emerald-500/35 dark:bg-emerald-500/10 dark:text-emerald-100',
  yellow: 'border-amber-600/45 bg-amber-100 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100',
  red: 'border-red-600/45 bg-red-100 text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-100',
  blue: 'border-blue-600/40 bg-blue-100 text-blue-900 dark:border-blue-500/35 dark:bg-blue-500/10 dark:text-blue-100',
  slate: 'border-border bg-muted text-foreground',
}

const SECTION_GATE_KEYS: SectionGateKey[] = ['visual_assets', 'asset_packet', 'privacy', 'linkedin_draft']

const SECTION_GATE_HREFS: Record<SectionGateKey, string> = {
  visual_assets: '#social-visual-assets-gate',
  asset_packet: '#social-asset-packet-gate',
  privacy: '#social-asset-packet-gate',
  linkedin_draft: '#social-draft-approval-gate',
}

const APPROVAL_STEP_SECTION_IDS: Record<ApprovalStep, string> = {
  context: 'social-supporting-context-gate',
  copy: 'social-copy-gate',
  visuals: 'social-visual-assets-gate',
  draft: 'social-draft-approval-gate',
  submit: 'social-platform-submission-gate',
  status: 'social-publication-status-gate',
}

const SECTION_GATE_LABELS: Record<SectionGateKey, string> = {
  visual_assets: 'Visual assets',
  asset_packet: 'Asset packet',
  privacy: 'Privacy',
  linkedin_draft: 'LinkedIn draft',
}

function gateStateFromRawStatus(value: string): GateState {
  const status = value.toLowerCase()
  if (!status) return 'pending'
  if (['passed', 'approved', 'complete', 'completed', 'ready', 'summarized', 'manual_packet_summarized'].includes(status)) {
    return 'approved'
  }
  if (['failed', 'blocked', 'rejected', 'error'].includes(status)) return 'blocked'
  if (status.includes('review') || status.includes('running') || status.includes('progress')) return 'in_review'
  return 'pending'
}

function platformStageClass(state: PlatformOrchestrationStageState) {
  if (state === 'complete') return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
  if (state === 'available') return 'border-blue-500/35 bg-blue-500/10 text-blue-100'
  if (state === 'blocked') return 'border-red-500/35 bg-red-500/10 text-red-100'
  return 'border-amber-500/35 bg-amber-500/10 text-amber-100'
}

function platformStageDotClass(state: PlatformOrchestrationStageState) {
  if (state === 'complete') return 'bg-emerald-300'
  if (state === 'available') return 'bg-blue-300'
  if (state === 'blocked') return 'bg-red-300'
  return 'bg-amber-300'
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0))
    : entry)
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asFiniteNumber(value: unknown): number | null {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : null
}

function sanitizeCommentRefreshError(value: unknown): string | null {
  const record = asRecord(value)
  const raw = typeof value === 'string'
    ? value
    : record
      ? asString(record.message) || asString(record.code)
      : ''
  const sanitized = raw
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]')
    .replace(/(bearer|token|api[_-]?key|authorization)(\s*[:=]\s*)\S+/gi, '$1$2[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
  return sanitized ? sanitized.slice(0, 240) : null
}

function buildCommentRefreshSuccessCopy(input: {
  fetched: number | null
  insertedOrUpserted: number | null
  skipped: number | null
  cursor: Record<string, unknown> | null
  platform: SocialPlatform
}) {
  const fetched = input.fetched ?? 0
  const imported = input.insertedOrUpserted ?? 0
  const skipped = input.skipped ?? 0
  const onlySkipped = fetched === 0 && imported === 0 && skipped > 0

  if (!onlySkipped) {
    return {
      title: 'Comment refresh completed',
      message: 'Governed comment ingestion completed. The canonical comment projection has been reloaded.',
    }
  }

  const ownerExcluded = asFiniteNumber(input.cursor?.ownerExcludedCount)
  const rootExcluded = asFiniteNumber(input.cursor?.rootExcludedCount)
  const reason = input.platform === 'x' && ownerExcluded && ownerExcluded > 0
    ? ` ${ownerExcluded} owner-authored X thread post${ownerExcluded === 1 ? '' : 's'} ${ownerExcluded === 1 ? 'was' : 'were'} intentionally excluded so Portfolio does not treat AmaduTown, LLC's own thread or test replies as inbound engagement.`
    : rootExcluded && rootExcluded > 0
      ? ` ${rootExcluded} root provider post${rootExcluded === 1 ? '' : 's'} ${rootExcluded === 1 ? 'was' : 'were'} intentionally excluded before comment projection.`
      : ' Skipped items can include owner-authored posts, root provider posts, duplicates, hidden or deleted comments, or rows outside the bounded import rules.'

  return {
    title: 'Comment refresh completed with skipped items',
    message: `Governed comment ingestion completed, but no inbound comment projection was created because ${skipped} provider item${skipped === 1 ? '' : 's'} ${skipped === 1 ? 'was' : 'were'} skipped.${reason}`,
  }
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(asRecord(item)))
    : []
}

function isDraftOnlyReviewContext(ragContext: Record<string, unknown> | null) {
  return asString(ragContext?.publish_gate) === 'draft_only'
}

function getReviewQueueGroupKey(contentItem: Pick<SocialContentItem, 'rag_context'> | null | undefined) {
  const ragContext = asRecord(contentItem?.rag_context)
  const campaignId = asString(ragContext?.campaign_id)
  const packetId = asString(ragContext?.content_packet_id)
  const goalId = asString(ragContext?.goal_id)
  const source = asString(ragContext?.source)

  if (campaignId) return `campaign:${campaignId}`
  if (packetId) return `packet:${packetId}`
  if (goalId) return `goal:${goalId}`
  if (source) return `source:${source}`
  return null
}

function getReviewQueueTimestamp(contentItem: Pick<SocialContentItem, 'scheduled_for' | 'created_at'>) {
  return Date.parse(contentItem.scheduled_for || contentItem.created_at || '') || 0
}

function getReviewQueueLabel(contentItem: Pick<SocialContentItem, 'post_text' | 'cta_text' | 'rag_context'>, fallbackIndex: number) {
  const ragContext = asRecord(contentItem.rag_context)
  const plannedAngle = asString(ragContext?.planned_angle)
  const firstLine = (contentItem.post_text || contentItem.cta_text || '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean)
  return (plannedAngle || firstLine || `Draft ${fallbackIndex + 1}`)
    .replace(/^Calendar draft seed:\s*/i, '')
    .slice(0, 90)
}

type CalibrationFeedback = {
  triggering_event: string
  prior_post_excerpt: string
  success_examples: CalibrationSuccessExample[]
  engagement_signal: string
  audience_context: string
  revision_request: string
  claim_boundaries: string
}

type CalibrationSuccessExample = {
  reference_id?: string
  curation_status?: string
  source_label: string
  post_excerpt: string
  engagement_signal: string
  why_it_worked: string
}

type AcronymDefinition = {
  label: string
  pattern: RegExp
  expanded: string
  firstUse: string
  context: string
}

type AcronymClarityIssue = AcronymDefinition & {
  status: 'ready' | 'needs_expansion'
}

type CopyRevisionAction = 'generate' | null

const SOCIAL_COPY_ACRONYMS: AcronymDefinition[] = [
  {
    label: 'SAM',
    pattern: /\bSAM\b|\bS\.A\.M\./,
    expanded: 'Signals, Alignment, Momentum',
    firstUse: 'Signals, Alignment, Momentum (SAM)',
    context: 'Accelerated product discipline',
  },
  {
    label: 'AMINA',
    pattern: /\bAMINA\b|\bA\.M\.I\.N\.A\./,
    expanded: 'Align, Map, Instrument, Negotiate, and Audit',
    firstUse: 'Align, Map, Instrument, Negotiate, and Audit (AMINA)',
    context: 'Agentified trust loop',
  },
]

function hasExpandedAcronym(text: string, definition: AcronymDefinition) {
  return text.toLowerCase().includes(definition.expanded.toLowerCase())
}

function getAcronymClarityIssues(text: string): AcronymClarityIssue[] {
  return SOCIAL_COPY_ACRONYMS
    .filter((definition) => definition.pattern.test(text))
    .map((definition) => ({
      ...definition,
      status: hasExpandedAcronym(text, definition) ? 'ready' : 'needs_expansion',
    }))
}

function expandKnownAcronyms(text: string) {
  let nextText = text
  for (const definition of SOCIAL_COPY_ACRONYMS) {
    if (!definition.pattern.test(nextText) || hasExpandedAcronym(nextText, definition)) continue
    nextText = nextText.replace(definition.pattern, definition.firstUse)
  }
  return nextText
}

type TopicTriggerCandidateRecord = Record<string, unknown>
type TopicBacklogRecord = TopicTriggerCandidateRecord & {
  id?: string
  candidate_key?: string
  last_seen_at?: string
  generated_at?: string
}

const EMPTY_SUCCESS_EXAMPLE: CalibrationSuccessExample = {
  source_label: '',
  post_excerpt: '',
  engagement_signal: '',
  why_it_worked: '',
}

const EMPTY_CALIBRATION_FEEDBACK: CalibrationFeedback = {
  triggering_event: '',
  prior_post_excerpt: '',
  success_examples: [{ ...EMPTY_SUCCESS_EXAMPLE }],
  engagement_signal: '',
  audience_context: '',
  revision_request: '',
  claim_boundaries: '',
}

function normalizeSuccessExamples(value: unknown, fallbackExcerpt = '', fallbackEngagement = ''): CalibrationSuccessExample[] {
  const examples = Array.isArray(value)
    ? value
        .map((item): CalibrationSuccessExample | null => {
          const record = asRecord(item)
          if (!record) return null
          return {
            reference_id: asString(record.reference_id),
            curation_status: asString(record.curation_status),
            source_label: asString(record.source_label),
            post_excerpt: asString(record.post_excerpt),
            engagement_signal: asString(record.engagement_signal),
            why_it_worked: asString(record.why_it_worked),
          }
        })
        .filter((item): item is CalibrationSuccessExample => Boolean(item))
    : []

  const hasStructuredExample = examples.some((example) => (
    example.source_label.trim()
    || example.post_excerpt.trim()
    || example.engagement_signal.trim()
    || example.why_it_worked.trim()
  ))

  if (hasStructuredExample) return examples
  if (fallbackExcerpt.trim() || fallbackEngagement.trim()) {
    return [{
      source_label: '',
      post_excerpt: fallbackExcerpt,
      engagement_signal: fallbackEngagement,
      why_it_worked: '',
    }]
  }
  return [{ ...EMPTY_SUCCESS_EXAMPLE }]
}

function formatSuccessExamplesForPrompt(examples: CalibrationSuccessExample[]): string {
  return examples
    .filter((example) => (
      example.source_label.trim()
      || example.post_excerpt.trim()
      || example.engagement_signal.trim()
      || example.why_it_worked.trim()
    ))
    .map((example, index) => [
      `Example ${index + 1}${example.source_label.trim() ? `: ${example.source_label.trim()}` : ''}`,
      example.post_excerpt.trim(),
      example.engagement_signal.trim() ? `Engagement: ${example.engagement_signal.trim()}` : '',
      example.why_it_worked.trim() ? `Why it worked: ${example.why_it_worked.trim()}` : '',
    ].filter(Boolean).join('\n'))
    .join('\n\n')
}

function SocialContentDetailLoadingState({ canonicalHref }: { canonicalHref?: string | null }) {
  const currentHref = typeof window !== 'undefined'
    ? `${window.location.pathname}${window.location.search}${window.location.hash}`
    : null
  const href = canonicalHref || currentHref || '/admin/social-content'

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-[90rem] space-y-4 px-4 py-6 sm:px-6 lg:px-8">
        <MobileWorkflowSummary
          title="Social content detail"
          currentState="Loading"
          owner="Social Content"
          nextAction="Loading the selected draft and approval step from the canonical Social Content API."
          waitingOnYou="No"
          canonicalHref={href}
          canonicalLabel="Loading selected approval step"
          tone="blue"
        />
        <section className="rounded-xl border border-silicon-slate/70 bg-silicon-slate/15 p-4 sm:p-5" aria-label="Social content detail loading">
          <div className="flex items-start gap-3">
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-radiant-gold" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">Loading selected workflow</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                The draft detail, review gates, and selected step are loading. The route and query are preserved.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

function SyntheticTopicSourceCoveragePreview({ item, backUrl, reason, nextAction }: {
  item: SocialContentItem
  backUrl: string
  reason: string
  nextAction: string
}) {
  const ragContext = asRecord(item.rag_context)
  const calibration = asRecord(ragContext?.content_calibration)
  const packet = asRecord(calibration?.topic_trigger_packet)
  const coverageReport = asRecord(packet?.coverage_report)
  const sourceCollections = asRecordArray(coverageReport?.source_collections)
  const products = asRecordArray(coverageReport?.products)
  const candidates = asRecordArray(packet?.candidates)
  const blockers = asStringArray(coverageReport?.blockers)
  const packetReceipts = asRecordArray(packet?.source_receipts)
  const candidateReceipts = candidates.flatMap((candidate) => asRecordArray(candidate.source_receipts))
  const receipts = [...packetReceipts, ...candidateReceipts].filter((receipt, index, all) => {
    const receiptId = asString(receipt.receipt_id) || asString(receipt.source_id)
    return all.findIndex((candidate) => (asString(candidate.receipt_id) || asString(candidate.source_id)) === receiptId) === index
  })
  const coverageReady = asString(coverageReport?.status) === 'ready'
  const privacyBoundary = asString(packet?.privacy_boundary)
  const generatedAt = asString(coverageReport?.generated_at) || asString(packet?.generated_at)
  const recoveryText = (blocker: string) => blocker.replace(/^\[[^\]]+\]\s*/, '')

  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-gray-800 bg-gray-950 px-4 py-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-violet-400/40 bg-violet-400/10 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-violet-100">Synthetic QA fixture</span>
              <span className="rounded-full border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-amber-100">Preview-only · Read-only</span>
            </div>
            <h1 className="mt-3 text-2xl font-semibold text-gray-100 sm:text-3xl">Topic source coverage report</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-300">
              {reason} This route contains no editable post, approval control, provider action, upload, schedule, publishing control, or external execution path.
            </p>
          </div>
          <Link href={backUrl} className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg border border-gray-700 px-3 py-2 text-sm font-semibold text-gray-200 transition-colors hover:bg-gray-800">
            <ArrowLeft className="h-4 w-4" /> Back to Social Content
          </Link>
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <section aria-labelledby="synthetic-coverage-summary" className={`rounded-xl border p-4 sm:p-5 ${coverageReady ? 'border-emerald-500/35 bg-emerald-500/10' : 'border-amber-500/35 bg-amber-500/10'}`}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-400">Coverage report</p>
              <h2 id="synthetic-coverage-summary" className="mt-1 flex items-center gap-2 text-lg font-semibold text-gray-100">
                {coverageReady ? <CheckCircle2 className="h-5 w-5 text-emerald-300" /> : <AlertCircle className="h-5 w-5 text-amber-300" />}
                Coverage {coverageReady ? 'ready' : 'blocked'}
              </h2>
              <p className="mt-2 text-sm leading-6 text-gray-300">
                {String(coverageReport?.source_receipt_count ?? receipts.length)} approved receipts represented in this synthetic report.
              </p>
            </div>
            {generatedAt && <p className="text-xs text-gray-400">Generated {new Date(generatedAt).toLocaleString()}</p>}
          </div>
          {privacyBoundary && <p className="mt-3 rounded-lg border border-gray-700/80 bg-gray-950/35 p-3 text-xs leading-5 text-gray-300">{privacyBoundary}</p>}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="synthetic-source-collections" className="rounded-xl border border-gray-800 bg-gray-900 p-4 sm:p-5">
            <h2 id="synthetic-source-collections" className="text-lg font-semibold text-gray-100">Source collections</h2>
            <div className="mt-4 space-y-3">
              {sourceCollections.map((collection) => {
                const ready = asString(collection.status) === 'ready'
                const sourceGroup = asString(collection.source_group)
                const receiptCount = Number(collection.receipt_count ?? 0)
                return (
                  <article key={sourceGroup} className="rounded-lg border border-gray-800 bg-gray-950/45 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-medium capitalize text-gray-100">{sourceGroup.replace(/_/g, ' ')}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${ready ? 'border-emerald-400/35 text-emerald-100' : 'border-amber-400/35 text-amber-100'}`}>
                        {ready ? `${receiptCount} ${receiptCount === 1 ? 'receipt' : 'receipts'}` : 'Blocked'}
                      </span>
                    </div>
                    {asString(collection.blocker) && <p className="mt-2 text-xs leading-5 text-amber-100">{recoveryText(asString(collection.blocker))}</p>}
                  </article>
                )
              })}
            </div>
          </section>

          <section aria-labelledby="synthetic-product-coverage" className="rounded-xl border border-gray-800 bg-gray-900 p-4 sm:p-5">
            <h2 id="synthetic-product-coverage" className="text-lg font-semibold text-gray-100">Product coverage</h2>
            <div className="mt-4 space-y-3">
              {products.map((product) => {
                const ready = asString(product.status) === 'ready'
                return (
                  <article key={asString(product.product_id)} className="rounded-lg border border-gray-800 bg-gray-950/45 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-medium text-gray-100">{asString(product.label)}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${ready ? 'border-emerald-400/35 text-emerald-100' : 'border-amber-400/35 text-amber-100'}`}>
                        {ready ? 'Covered' : 'Needs receipt'}
                      </span>
                    </div>
                    <p className="mt-2 break-words text-xs text-gray-400">Sources: {asStringArray(product.source_ids).join(', ') || 'None attached'}</p>
                    {asString(product.blocker) && <p className="mt-2 text-xs leading-5 text-amber-100">{recoveryText(asString(product.blocker))}</p>}
                  </article>
                )
              })}
            </div>
          </section>
        </div>

        <section aria-labelledby="synthetic-source-receipts" className="rounded-xl border border-gray-800 bg-gray-900 p-4 sm:p-5">
          <h2 id="synthetic-source-receipts" className="text-lg font-semibold text-gray-100">Source receipts</h2>
          {receipts.length > 0 ? (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {receipts.map((receipt) => (
                <article key={asString(receipt.receipt_id) || asString(receipt.source_id)} className="rounded-lg border border-gray-800 bg-gray-950/45 p-3 text-xs leading-5">
                  <p className="break-words font-semibold text-gray-100">{asString(receipt.source_id)}</p>
                  <p className="mt-1 text-gray-400">{asString(receipt.source_kind).replace(/_/g, ' ')} · {asString(receipt.approval_status)} · {asString(receipt.privacy_classification).replace(/_/g, ' ')}</p>
                  <p className="mt-1 break-words text-gray-500">Receipt: {asString(receipt.receipt_id)}</p>
                  <p className="text-gray-500">Raw content included: {receipt.raw_content_included === true ? 'yes' : 'no'}</p>
                </article>
              ))}
            </div>
          ) : (
            <p className="mt-3 rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-sm text-amber-100">No approved source receipts are attached to the blocked synthetic candidate.</p>
          )}
        </section>

        <section aria-labelledby="synthetic-backlog-candidates" className="rounded-xl border border-gray-800 bg-gray-900 p-4 sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-violet-200">Review-only backlog candidates</p>
              <h2 id="synthetic-backlog-candidates" className="mt-1 text-lg font-semibold text-gray-100">Candidate evidence</h2>
            </div>
            <span className="w-fit rounded-full border border-violet-400/35 px-2 py-0.5 text-xs font-semibold text-violet-100">No selection action</span>
          </div>
          <div className="mt-4 space-y-3">
            {candidates.map((candidate) => (
              <article key={asString(candidate.id)} className="rounded-lg border border-gray-800 bg-gray-950/45 p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-gray-100">{asString(candidate.title)}</h3>
                    <p className="mt-2 text-sm leading-6 text-gray-300">{asString(candidate.triggering_event)}</p>
                  </div>
                  <span className="w-fit shrink-0 rounded-full border border-violet-400/30 px-2 py-0.5 text-xs text-violet-100">
                    {asString(candidate.priority_tier)} priority · {String(candidate.priority_score ?? 0)}
                  </span>
                </div>
                <dl className="mt-3 grid gap-2 text-xs text-gray-400 sm:grid-cols-2">
                  <div><dt className="font-semibold text-gray-300">Products</dt><dd className="mt-1">{asStringArray(candidate.product_ids).map((value) => value.replace(/_/g, ' ')).join(', ') || 'None'}</dd></div>
                  <div><dt className="font-semibold text-gray-300">Approved receipts</dt><dd className="mt-1">{asRecordArray(candidate.source_receipts).length}</dd></div>
                </dl>
                {asStringArray(candidate.claim_boundaries).length > 0 && (
                  <div className="mt-3 rounded-lg border border-gray-800 bg-gray-900/70 p-3 text-xs leading-5 text-gray-300">
                    {asStringArray(candidate.claim_boundaries).map((boundary) => <p key={boundary}>Boundary: {boundary}</p>)}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="synthetic-recovery-actions" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 sm:p-5">
          <h2 id="synthetic-recovery-actions" className="flex items-center gap-2 text-lg font-semibold text-amber-50"><ShieldAlert className="h-5 w-5" /> Actionable blockers and recovery</h2>
          {blockers.length > 0 ? (
            <ul className="mt-3 space-y-2 text-sm leading-6 text-amber-50/90">
              {blockers.map((blocker) => <li key={blocker} className="rounded-lg border border-amber-400/20 bg-gray-950/25 p-3">{recoveryText(blocker)}</li>)}
            </ul>
          ) : (
            <p className="mt-3 text-sm leading-6 text-amber-50/90">No source-coverage recovery is required in this ready fixture.</p>
          )}
          <p className="mt-3 text-sm leading-6 text-amber-50/80">{nextAction}</p>
        </section>
      </div>
    </main>
  )
}

function SocialContentDetailPage() {
  const completedGateLandings = useRef(new Set<string>())
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const searchParams = useSearchParams()
  const backUrl = getBackUrl(searchParams, '/admin/social-content')
  const rawRecoveryStep = searchParams.get('step')
  const deterministicVisualQaState = searchParams.get('qa_state')
  const readOnlyDarkCastleProductionRecoveryQaFixture = process.env.NODE_ENV !== 'production'
    && id === DARK_CASTLE_SOCIAL_CONTENT_ID
    && searchParams.get('qa_fixture') === DARK_CASTLE_PRODUCTION_RECOVERY_QA_FIXTURE
  const readOnlyLinkedInFailureQaFixture = process.env.NODE_ENV !== 'production'
    && id === SOCIAL_CAMPAIGN_REVIEW_IDS.darkCastleLinkedIn
    && searchParams.get('qa_fixture') === 'linkedin_failure_recovery_v1'
  const readOnlySocialVisualBacklogQaFixture = process.env.NODE_ENV !== 'production'
    && id === SOCIAL_VISUAL_BACKLOG_QA_ID
    && searchParams.get('qa_fixture') === SOCIAL_VISUAL_BACKLOG_QA_FIXTURE
  const readOnlyInstagramCopyGateQaFixture = process.env.NODE_ENV !== 'production'
    && id === INSTAGRAM_COPY_GATE_QA_ID
    && searchParams.get('qa_fixture') === INSTAGRAM_COPY_GATE_QA_FIXTURE
  const channelNativeQaFixture = searchParams.get('qa_fixture') === 'channel_native_video_v2'
  const readOnlyLocalChannelVideoQaFixture = process.env.NODE_ENV !== 'production' && channelNativeQaFixture
  const channelExperimentQaFixture = searchParams.get('qa_fixture') === CHANNEL_EXPERIMENT_SOCIAL_DETAIL_FIXTURE
  const youtubeDescriptionCompletionQaFixture = searchParams.get('qa_fixture') === YOUTUBE_DESCRIPTION_COMPLETION_FIXTURE
  const socialCampaignReviewQaFixture = searchParams.get('qa_fixture') === SOCIAL_CAMPAIGN_REVIEW_FIXTURE
  const lifecycleReconciliationQaFixture = process.env.NODE_ENV !== 'production'
    && id === '563d3ee1-e5b9-41bb-89f3-9273ea017272'
    && searchParams.get('qa_fixture') === 'social_lifecycle_reconciliation_v1'
  const facebookCommentRefreshQaFixture = process.env.NODE_ENV !== 'production'
    && id === FACEBOOK_COMMENT_REFRESH_QA_ID
    && searchParams.get('qa_fixture') === FACEBOOK_COMMENT_REFRESH_QA_FIXTURE
  const stageReviewQaState = searchParams.get('stage_review_state') === 'asset_packet' ? 'asset_packet' : null
  const readOnlyYouTubeQaFixture = channelExperimentQaFixture || youtubeDescriptionCompletionQaFixture
  const videoPackageQaState = searchParams.get('video_package_state') === 'blocked' ? 'blocked' : 'ready'
  const packagingQaState = searchParams.get('packaging_state') === 'missing_thumbnail' ? 'missing_thumbnail' : 'bound'
  const recoveryStep: ApprovalStep = isApprovalStep(rawRecoveryStep) ? rawRecoveryStep : 'copy'
  const recoveryStepParams = new URLSearchParams(searchParams.toString())
  recoveryStepParams.set('step', recoveryStep)
  const recoveryStepHref = `/admin/social-content/${id}?${recoveryStepParams.toString()}`
  const [item, setItem] = useState<SocialContentItem | null>(null)
  const [acceleratedVisualLifecycle, setAcceleratedVisualLifecycle] = useState<{ content_id: string; content_updated_at: string; approved: boolean } | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [approving, setApproving] = useState(false)
  const [renderingDeterministicVisual, setRenderingDeterministicVisual] = useState(false)
  const [deterministicVisualRenderOverride, setDeterministicVisualRenderOverride] = useState<DeterministicVisualRenderProjection | null>(null)
  const [mobileDecisionAction, setMobileDecisionAction] = useState<SocialContentDecision | null>(null)
  const [regeneratingImage, setRegeneratingImage] = useState(false)
  const [regeneratingAudio, setRegeneratingAudio] = useState(false)
  const [convertingFormat, setConvertingFormat] = useState(false)
  const [capturingAppCarousel, setCapturingAppCarousel] = useState(false)
  const [preparingAssetPacket, setPreparingAssetPacket] = useState(false)
  const [preparingStageReview, setPreparingStageReview] = useState(false)
  const [preparingAvatarVideo, setPreparingAvatarVideo] = useState(false)
  const [creatingLinkedInDraft, setCreatingLinkedInDraft] = useState(false)
  const [reviewingRedactionId, setReviewingRedactionId] = useState<string | null>(null)
  const [selectedSlide, setSelectedSlide] = useState(0)
  const [publishing, setPublishing] = useState(false)
  const [releaseEvidenceUnavailable, setReleaseEvidenceUnavailable] = useState(false)
  const [releaseNotice, setReleaseNotice] = useState<string | null>(null)
  const releaseRequestActive = useRef(false)
  const [releaseConfirmation, setReleaseConfirmation] = useState<{ platforms: SocialPlatform[]; mode: 'approve' | 'publish'; submit: boolean; reviewed: SocialContentItem } | null>(null)
  const [connectingYouTube, setConnectingYouTube] = useState(false)
  const [connectingX, setConnectingX] = useState(false)
  const [refreshingEngagement, setRefreshingEngagement] = useState(false)
  const [refreshingCommentInbox, setRefreshingCommentInbox] = useState(false)
  const [commentRefreshState, setCommentRefreshState] = useState<CommentRefreshState | null>(null)
  const [selectedCommentPublishId, setSelectedCommentPublishId] = useState('')
  const [commentRefreshLimit, setCommentRefreshLimit] = useState(20)
  const [commentActionLoading, setCommentActionLoading] = useState<string | null>(null)
  const [savingCalibration, setSavingCalibration] = useState(false)
  const [savingGoldStandard, setSavingGoldStandard] = useState(false)
  const [revisingCalibration, setRevisingCalibration] = useState(false)
  const [requestingCopyRevision, setRequestingCopyRevision] = useState(false)
  const [copyRejecting, setCopyRejecting] = useState(false)
  const [returningCopyToReview, setReturningCopyToReview] = useState(false)
  const [loadingTopicBacklog, setLoadingTopicBacklog] = useState(false)
  const [topicBacklogItems, setTopicBacklogItems] = useState<TopicBacklogRecord[]>([])
  const [topicBacklogUnavailable, setTopicBacklogUnavailable] = useState(false)
  const [topicBacklogCoverageReport, setTopicBacklogCoverageReport] = useState<Record<string, unknown> | null>(null)
  const [selectedTopicBacklogId, setSelectedTopicBacklogId] = useState<string | null>(null)
  const [reviewQueueItems, setReviewQueueItems] = useState<SocialContentItem[]>([])
  const [loadingReviewQueue, setLoadingReviewQueue] = useState(false)
  const [platformConfigs, setPlatformConfigs] = useState<SocialContentConfig[]>([])
  const [savingSectionGate, setSavingSectionGate] = useState<SectionGateKey | null>(null)
  const [showSource, setShowSource] = useState(false)
  const [expandedSection, setExpandedSection] = useState<'rag' | 'transcript' | null>(null)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [targetPlatforms, setTargetPlatforms] = useState<SocialPlatform[]>(['linkedin'])
  const [calibrationFeedback, setCalibrationFeedback] = useState<CalibrationFeedback>(EMPTY_CALIBRATION_FEEDBACK)
  const [commentInboxItems, setCommentInboxItems] = useState<SocialCommentInboxItem[]>([])
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({})
  const [commentRevisionNotes, setCommentRevisionNotes] = useState<Record<string, string>>({})
  const [commentInboxUnavailable, setCommentInboxUnavailable] = useState<CommentInboxUnavailableState | null>(null)
  const commentRefreshInFlightRef = useRef(false)

  const [postText, setPostText] = useState('')
  const [existingImageUrl, setExistingImageUrl] = useState('')
  const [imageSourceNote, setImageSourceNote] = useState('')
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null)
  const [attachingImage, setAttachingImage] = useState(false)
  const [imageAttachmentError, setImageAttachmentError] = useState<string | null>(null)
  const [ctaText, setCtaText] = useState('')
  const [ctaUrl, setCtaUrl] = useState('')
  const [hashtags, setHashtags] = useState('')
  const [imagePrompt, setImagePrompt] = useState('')
  const [voiceoverText, setVoiceoverText] = useState('')
  const [frameworkVisualType, setFrameworkVisualType] = useState<FrameworkVisualType | ''>('')
  const [deterministicVisualTemplate, setDeterministicVisualTemplate] = useState<DeterministicVisualTemplate | ''>('')
  const [deterministicVisualAspectRatio, setDeterministicVisualAspectRatio] = useState<DeterministicVisualAspectRatio | ''>('')
  const [selectedVisualFormat, setSelectedVisualFormat] = useState<'framework' | 'carousel'>('framework')
  const [selectedVisualLineageId, setSelectedVisualLineageId] = useState<string | null>(null)
  const [visualTraceMode, setVisualTraceMode] = useState(false)
  const [savingVisualConfiguration, setSavingVisualConfiguration] = useState(false)
  const [scheduledFor, setScheduledFor] = useState('')
  const [recoveryScheduledFor, setRecoveryScheduledFor] = useState('')
  const [reconfirmPublicationIntent, setReconfirmPublicationIntent] = useState(false)
  const [applyingScheduleRecovery, setApplyingScheduleRecovery] = useState<'reschedule_reconfirm' | 'cancel_scheduled_publication' | null>(null)
  const [adminNotes, setAdminNotes] = useState('')
  const [copyRevisionRequest, setCopyRevisionRequest] = useState('')
  const [copyRevisionAction, setCopyRevisionAction] = useState<CopyRevisionAction>(null)
  const [sectionGateNotes, setSectionGateNotes] = useState<Record<SectionGateKey, string>>({
    visual_assets: '',
    asset_packet: '',
    privacy: '',
    linkedin_draft: '',
  })
  const [sectionGateRejecting, setSectionGateRejecting] = useState<Record<SectionGateKey, boolean>>({
    visual_assets: false,
    asset_packet: false,
    privacy: false,
    linkedin_draft: false,
  })
  const [calibrationLibraryReferences, setCalibrationLibraryReferences] = useState<SocialContentCalibrationReference[]>([])
  const [selectedComparisonReferenceIds, setSelectedComparisonReferenceIds] = useState<string[]>([])
  const [loadingCalibrationLibrary, setLoadingCalibrationLibrary] = useState(false)
  const [calibrationLibraryUnavailable, setCalibrationLibraryUnavailable] = useState(false)
  const rejectedGateKeysRef = useRef<SectionGateKey[]>([])

  const fetchTopicBacklog = useCallback(async () => {
    setLoadingTopicBacklog(true)
    try {
      if (id === TOPIC_SOURCE_COVERAGE_QA_ID || id === DETERMINISTIC_VISUAL_BINDING_QA_ID || id === DARK_CASTLE_VISUAL_QA_ID || readOnlyYouTubeQaFixture || readOnlyInstagramCopyGateQaFixture) {
        setTopicBacklogItems([])
        setTopicBacklogUnavailable(false)
        setTopicBacklogCoverageReport(null)
        return
      }
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch('/api/admin/social-content/topic-backlog?status=available&social_channel=linkedin&limit=6', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      const data = await res.json()
      if (!res.ok) return
      setTopicBacklogItems(Array.isArray(data.items) ? data.items : [])
      setTopicBacklogUnavailable(Boolean(data.unavailable))
      setTopicBacklogCoverageReport(asRecord(data.coverage_report))
    } catch (err) {
      console.error('Failed to fetch topic backlog:', err)
    } finally {
      setLoadingTopicBacklog(false)
    }
  }, [id, readOnlyInstagramCopyGateQaFixture, readOnlyYouTubeQaFixture])

  const fetchCalibrationLibrary = useCallback(async () => {
    setLoadingCalibrationLibrary(true)
    setCalibrationLibraryUnavailable(false)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch('/api/admin/social-content/calibration-library?platform=linkedin', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      const data = await res.json()
      if (!res.ok) {
        setCalibrationLibraryUnavailable(true)
        return
      }
      setCalibrationLibraryReferences(Array.isArray(data.references) ? data.references : [])
    } catch (err) {
      console.error('Failed to fetch social calibration library:', err)
      setCalibrationLibraryUnavailable(true)
    } finally {
      setLoadingCalibrationLibrary(false)
    }
  }, [])

  const fetchPlatformConfigs = useCallback(async () => {
    try {
      if (readOnlyInstagramCopyGateQaFixture) {
        setPlatformConfigs([{ id: 'synthetic-instagram-config', platform: 'instagram', is_active: true,
          credentials_configured: true,
          credentials: { access_token: 'synthetic-no-provider', ig_user_id: 'synthetic-no-account' },
          credential_presence: { access_token: true, linkedin_author: false, instagram_account: true,
            instagram_professional_account: true, instagram_meta_page_linked: true, instagram_app_review: true,
            facebook_page_access_token: false, facebook_page: false },
          settings: { instagram_account_type: 'business', meta_page_linked: true, app_review_permissions_confirmed: true },
          created_at: '2026-11-29T00:00:00.000Z', updated_at: '2026-11-29T00:00:00.000Z' }])
        return
      }
      if (id === DETERMINISTIC_VISUAL_BINDING_QA_ID || id === DARK_CASTLE_VISUAL_QA_ID || readOnlyYouTubeQaFixture) {
        setPlatformConfigs([])
        return
      }
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch('/api/admin/social-content/config', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      if (!res.ok) return

      const data = await res.json()
      setPlatformConfigs(Array.isArray(data.configs) ? data.configs : [])
    } catch (err) {
      console.error('Failed to fetch social platform config:', err)
    }
  }, [id, readOnlyInstagramCopyGateQaFixture, readOnlyYouTubeQaFixture])

  const fetchReviewQueue = useCallback(async (currentItem: SocialContentItem) => {
    const currentGroupKey = getReviewQueueGroupKey(currentItem)
    if (!currentGroupKey) {
      setReviewQueueItems([currentItem])
      return
    }

    setLoadingReviewQueue(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch('/api/admin/social-content?status=all&limit=100', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      const data = await res.json()
      if (!res.ok) return

      const items = Array.isArray(data.items) ? data.items as SocialContentItem[] : []
      const groupedItems = items
        .filter((candidate) => getReviewQueueGroupKey(candidate) === currentGroupKey)
        .sort((a, b) => getReviewQueueTimestamp(a) - getReviewQueueTimestamp(b))

      if (!groupedItems.some((candidate) => candidate.id === currentItem.id)) {
        groupedItems.push(currentItem)
      }

      setReviewQueueItems(groupedItems)
    } catch (err) {
      console.error('Failed to fetch social content review queue:', err)
      setReviewQueueItems([currentItem])
    } finally {
      setLoadingReviewQueue(false)
    }
  }, [])

  const fetchCommentInboxItems = useCallback(async () => {
    setCommentInboxUnavailable(null)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/engagement/comments`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      })
      const data = await res.json().catch(() => ({}))
      if (data.unavailable) {
        setCommentInboxUnavailable({
          message: asString(data.message) || 'Comment inbox storage is unavailable.',
          recovery: asString(data.recovery) || 'Apply the comment inbox migration to the bound database before validating populated rows.',
        })
        setCommentInboxItems([])
        setCommentDrafts({})
        setCommentRevisionNotes({})
        return
      }
      if (!res.ok) {
        console.error('Failed to fetch social comment inbox:', data.error || res.status)
        setCommentInboxItems([])
        setCommentDrafts({})
        setCommentRevisionNotes({})
        return
      }

      const comments = Array.isArray(data.comments) ? data.comments as SocialCommentInboxItem[] : []
      setCommentInboxItems(comments)
      setCommentDrafts(Object.fromEntries(comments.map((comment) => [comment.id, comment.draftReply])))
      setCommentRevisionNotes((current) => {
        const next = { ...current }
        for (const comment of comments) {
          if (next[comment.id] === undefined) next[comment.id] = ''
        }
        return next
      })
    } catch (err) {
      console.error('Failed to fetch social comment inbox:', err)
      setCommentInboxItems([])
      setCommentDrafts({})
      setCommentRevisionNotes({})
    }
  }, [id])

  const fetchItem = useCallback(async (options: { silent?: boolean } = {}) => {
    if (!options.silent) {
      setLoading(true)
      setLoadError(null)
    }
    try {
      const usesReadOnlyFixture = lifecycleReconciliationQaFixture || facebookCommentRefreshQaFixture || youtubeDescriptionCompletionQaFixture || readOnlyLocalChannelVideoQaFixture || socialCampaignReviewQaFixture || readOnlyDarkCastleProductionRecoveryQaFixture || readOnlyLinkedInFailureQaFixture || readOnlySocialVisualBacklogQaFixture || readOnlyInstagramCopyGateQaFixture || id === DARK_CASTLE_VISUAL_QA_ID

      const detailQuery = lifecycleReconciliationQaFixture
        ? '?qa_fixture=social_lifecycle_reconciliation_v1'
        : readOnlyInstagramCopyGateQaFixture
        ? `?qa_fixture=${INSTAGRAM_COPY_GATE_QA_FIXTURE}&qa_state=${searchParams.get('qa_state') || 'copy_ready'}`
        : facebookCommentRefreshQaFixture
        ? `?qa_fixture=${FACEBOOK_COMMENT_REFRESH_QA_FIXTURE}`
        : readOnlySocialVisualBacklogQaFixture
        ? `?qa_fixture=${SOCIAL_VISUAL_BACKLOG_QA_FIXTURE}`
        : readOnlyDarkCastleProductionRecoveryQaFixture
        ? `?qa_fixture=${DARK_CASTLE_PRODUCTION_RECOVERY_QA_FIXTURE}`
        : readOnlyLinkedInFailureQaFixture
        ? `?qa_fixture=linkedin_failure_recovery_v1&qa_state=${searchParams.get('qa_state') === 'retryable' ? 'retryable' : 'blocked'}`
        : id === DARK_CASTLE_VISUAL_QA_ID && deterministicVisualQaState
        ? `?qa_state=${encodeURIComponent(deterministicVisualQaState)}`
        : id === DETERMINISTIC_VISUAL_BINDING_QA_ID && deterministicVisualQaState
        ? `?qa_state=${encodeURIComponent(deterministicVisualQaState)}`
        : channelExperimentQaFixture
          ? `?qa_fixture=${CHANNEL_EXPERIMENT_SOCIAL_DETAIL_FIXTURE}`
        : youtubeDescriptionCompletionQaFixture
          ? `?qa_fixture=${YOUTUBE_DESCRIPTION_COMPLETION_FIXTURE}`
        : channelNativeQaFixture
          ? `?qa_fixture=channel_native_video_v2&video_package_state=${videoPackageQaState}&packaging_state=${packagingQaState}`
        : socialCampaignReviewQaFixture
          ? `?qa_fixture=${SOCIAL_CAMPAIGN_REVIEW_FIXTURE}${stageReviewQaState ? `&stage_review_state=${stageReviewQaState}` : ''}`
          : ''
      const detailUrl = `/api/admin/social-content/${id}${detailQuery}`
      const res = usesReadOnlyFixture
        ? await fetch(detailUrl, { cache: 'no-store' })
        : await fetchWithSessionRecovery(detailUrl, { cache: 'no-store' })
      if (!res) {
        setAcceleratedVisualLifecycle(null)
        setLoadError('Admin session is unavailable for this social content detail.')
        if (!options.silent) setItem(null)
        return
      }
      const data = await res.json().catch(() => ({}))

      if (!res.ok) {
        setAcceleratedVisualLifecycle(null)
        setLoadError(asString((data as { error?: unknown }).error) || `Social content detail failed to load with status ${res.status}.`)
        if (!options.silent) setItem(null)
        return
      }

      const itemRecord = asRecord((data as { item?: unknown }).item)
      if (!itemRecord || !asString(itemRecord.id)) {
        setAcceleratedVisualLifecycle(null)
        setLoadError('Social content detail response did not include a usable item.')
        if (!options.silent) setItem(null)
        return
      }

      const i = itemRecord as unknown as SocialContentItem
      const visualLifecycle = asRecord((data as { accelerated_visual_lifecycle?: unknown }).accelerated_visual_lifecycle)
      setAcceleratedVisualLifecycle(visualLifecycle?.content_id === i.id && visualLifecycle?.content_updated_at === i.updated_at
        ? { content_id: i.id, content_updated_at: i.updated_at, approved: visualLifecycle.approved === true }
        : null)
      setLoadError(null)
      setItem(i)
      setDeterministicVisualRenderOverride(null)
      setPostText(i.post_text || '')
      setCtaText(i.cta_text || '')
      setCtaUrl(i.cta_url || '')
      setHashtags(i.hashtags?.join(', ') || '')
      setImagePrompt(i.image_prompt || '')
      setVoiceoverText(i.voiceover_text || '')
      setFrameworkVisualType(i.framework_visual_type || '')
      setDeterministicVisualTemplate(i.deterministic_visual_render?.inputs.template_id || '')
      setDeterministicVisualAspectRatio(i.deterministic_visual_render?.inputs.aspect_ratio || '')
      setSelectedVisualFormat(i.content_format === 'carousel' ? 'carousel' : 'framework')
      setScheduledFor(i.scheduled_for ? new Date(i.scheduled_for).toISOString().slice(0, 16) : '')
      if (!options.silent) {
        setRecoveryScheduledFor('')
        setReconfirmPublicationIntent(false)
      }
      setAdminNotes(i.admin_notes || '')
      setTargetPlatforms(i.target_platforms?.length ? i.target_platforms : ['linkedin'])
      const rag = asRecord(i.rag_context)
      const calibration = asRecord(rag?.content_calibration)
      const operatorFeedback = asRecord(calibration?.operator_feedback)
      const priorPostExcerpt = asString(operatorFeedback?.prior_post_excerpt)
      const engagementSignal = asString(operatorFeedback?.engagement_signal)
      setCalibrationFeedback({
        triggering_event: asString(operatorFeedback?.triggering_event),
        prior_post_excerpt: priorPostExcerpt,
        success_examples: normalizeSuccessExamples(operatorFeedback?.success_examples, priorPostExcerpt, engagementSignal),
        engagement_signal: engagementSignal,
        audience_context: asString(operatorFeedback?.audience_context),
        revision_request: asString(operatorFeedback?.revision_request),
        claim_boundaries: asString(operatorFeedback?.claim_boundaries),
      })
      setSelectedComparisonReferenceIds(asStringArray(operatorFeedback?.comparison_reference_ids))
      setCopyRevisionRequest(asString(operatorFeedback?.revision_request))
      const fixture = asRecord(rag?.qa_fixture)
      if (id === DETERMINISTIC_VISUAL_BINDING_QA_ID || fixture?.read_only === true) {
        setReviewQueueItems([i])
        setCommentInboxItems([])
      } else {
        void fetchReviewQueue(i)
        void fetchCommentInboxItems()
      }
      return i
    } catch (err) {
      setAcceleratedVisualLifecycle(null)
      console.error('Failed to fetch item:', err)
      setLoadError(err instanceof Error ? err.message : 'Social content detail failed to load.')
      if (!options.silent) setItem(null)
    } finally {
      if (!options.silent) setLoading(false)
    }
  }, [channelExperimentQaFixture, channelNativeQaFixture, deterministicVisualQaState, facebookCommentRefreshQaFixture, fetchCommentInboxItems, fetchReviewQueue, id, lifecycleReconciliationQaFixture, packagingQaState, readOnlyDarkCastleProductionRecoveryQaFixture, readOnlyInstagramCopyGateQaFixture, readOnlySocialVisualBacklogQaFixture, readOnlyLocalChannelVideoQaFixture, socialCampaignReviewQaFixture, stageReviewQaState, videoPackageQaState, youtubeDescriptionCompletionQaFixture])

  useEffect(() => {
    fetchItem()
  }, [fetchItem])

  useEffect(() => {
    fetchPlatformConfigs()
  }, [fetchPlatformConfigs])

  useEffect(() => {
    fetchTopicBacklog()
  }, [fetchTopicBacklog])

  useEffect(() => {
    const rag = asRecord(item?.rag_context)
    if (rag?.source !== 'agent_ops_social_outreach_goal') return
    void fetchCalibrationLibrary()
  }, [fetchCalibrationLibrary, item?.rag_context])

  const showMsg = (type: 'success' | 'error', text: string) => {
    setMessage({ type, text })
    setTimeout(() => setMessage(null), 4000)
  }

  const toggleCalibrationComparisonReference = (reference: SocialContentCalibrationReference) => {
    setSelectedComparisonReferenceIds((current) => (
      current.includes(reference.id)
        ? current.filter((id) => id !== reference.id)
        : [...current, reference.id].slice(0, 3)
    ))
  }

  const addCalibrationLibraryReference = (reference: SocialContentCalibrationReference) => {
    setCalibrationFeedback((current) => {
      const sourceLabel = `${reference.label} (${reference.provenance})`
      const alreadyAdded = current.success_examples.some((example) => (
        example.source_label.trim() === sourceLabel
        || example.source_label.trim() === reference.label
      ))
      if (alreadyAdded) return current

      const nextExample: CalibrationSuccessExample = {
        reference_id: reference.id,
        curation_status: reference.curation_status,
        source_label: sourceLabel,
        post_excerpt: reference.post_excerpt,
        engagement_signal: reference.engagement_signal,
        why_it_worked: reference.why_it_worked,
      }
      const hasOnlyBlankExample = current.success_examples.length === 1
        && !current.success_examples[0].source_label.trim()
        && !current.success_examples[0].post_excerpt.trim()
        && !current.success_examples[0].engagement_signal.trim()
        && !current.success_examples[0].why_it_worked.trim()
      const existingBoundaries = current.claim_boundaries
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean)
      const newBoundaries = reference.claim_boundaries
        .filter((boundary) => !existingBoundaries.includes(boundary))

      return {
        ...current,
        success_examples: hasOnlyBlankExample
          ? [nextExample]
          : [...current.success_examples, nextExample],
        claim_boundaries: [
          current.claim_boundaries.trim(),
          ...newBoundaries,
        ].filter(Boolean).join('\n'),
      }
    })
    showMsg('success', 'Calibration reference added to this draft')
  }

  const getRejectedSectionGateKeys = useCallback((contentItem: SocialContentItem | null) => {
    const rag = asRecord(contentItem?.rag_context)
    const reviews = asRecord(rag?.section_gate_reviews) ?? {}
    return SECTION_GATE_KEYS.filter((gateKey) => asString(asRecord(reviews[gateKey])?.status) === 'rejected')
  }, [])

  useEffect(() => {
    if (!item) return
    const rejectedGateKeys = getRejectedSectionGateKeys(item)
    const previousRejectedGateKeys = rejectedGateKeysRef.current
    const returnedGateKey = previousRejectedGateKeys.find((gateKey) => !rejectedGateKeys.includes(gateKey))
    rejectedGateKeysRef.current = rejectedGateKeys

    if (returnedGateKey) {
      const href = SECTION_GATE_HREFS[returnedGateKey]
      window.requestAnimationFrame(() => {
        document.querySelector(href)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        window.history.replaceState(null, '', href)
      })
      showMsg('success', `${SECTION_GATE_LABELS[returnedGateKey]} revision returned for review`)
    }
  }, [getRejectedSectionGateKeys, item])

  useEffect(() => {
    if (!item || getRejectedSectionGateKeys(item).length === 0) return
    const poll = window.setInterval(() => {
      void fetchItem({ silent: true })
    }, 10000)
    return () => window.clearInterval(poll)
  }, [fetchItem, getRejectedSectionGateKeys, item])

  const getFormPayload = () => ({
    expected_copy_version: item?.copy_revision?.current_version,
    post_text: postText,
    cta_text: ctaText || null,
    cta_url: ctaUrl || null,
    hashtags: hashtags.split(',').map(t => t.trim()).filter(Boolean),
    image_prompt: imagePrompt || null,
    voiceover_text: voiceoverText || null,
    framework_visual_type: frameworkVisualType || null,
    scheduled_for: scheduledFor ? new Date(scheduledFor).toISOString() : null,
    admin_notes: adminNotes || null,
    target_platforms: targetPlatforms,
  })

  const saveForm = async (onSaved?: (saved: SocialContentItem) => void): Promise<boolean> => {
    try {
      const session = await getCurrentSession()
      if (!session) return false

      const res = await fetch(`/api/admin/social-content/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(getFormPayload()),
      })

      if (res.ok) {
        const data = await res.json()
        setItem(prev => prev ? { ...prev, ...data.item } : prev)
        onSaved?.(data.item)
        return true
      }
      return false
    } catch {
      return false
    }
  }

  const handleSave = async () => {
    setSaving(true)
    const saved = await saveForm()
    showMsg(saved ? 'success' : 'error', saved ? 'Saved successfully' : 'Failed to save')
    setSaving(false)
  }

  const handleAttachExistingImage = async () => {
    if (!item?.copy_revision || item.copy_revision.release_locked || attachingImage) return
    setImageAttachmentError(null)
    setAttachingImage(true)
    try {
      const session=await getCurrentSession()
      if(!session)throw new Error('Sign in before attaching an image.')
      let url=existingImageUrl.trim()
      if(selectedImageFile){
        const form=new FormData();form.set('file',selectedImageFile);form.set('bucket','social-content');form.set('folder',`manual/${id}`)
        const upload=await fetch('/api/upload',{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`},body:form})
        const uploaded=await upload.json();if(!upload.ok)throw new Error(uploaded.error||'Image upload failed.')
        url=uploaded.publicUrl
        setExistingImageUrl(url);setSelectedImageFile(null)
      }
      const response=await fetch(`/api/admin/social-content/${id}`,{method:'PUT',headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({attach_existing_image:true,image_url:url,image_source_note:imageSourceNote,expected_copy_version:item.copy_revision.current_version})})
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not attach the image. The stored URL above can be retried.')
      setItem(prev=>prev?{...prev,...result.item}:prev)
      setExistingImageUrl('');setImageSourceNote('')
    } catch(error){setImageAttachmentError(error instanceof Error?error.message:'Image attachment failed.')} finally {setAttachingImage(false)}
  }

  const handleReturnCopyToReview = async () => {
    if (!item) return
    if (!postText.trim()) {
      showMsg('error', 'Add revised copy before returning this draft to review')
      return
    }

    setReturningCopyToReview(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const existingRag = asRecord(item.rag_context) ?? {}
      const existingCalibration = asRecord(existingRag.content_calibration) ?? {}
      const reopenHistory = Array.isArray(existingCalibration.copy_review_reopen_history)
        ? existingCalibration.copy_review_reopen_history
        : []
      const reopenedAt = new Date().toISOString()
      const rag_context = {
        ...existingRag,
        content_calibration: {
          ...existingCalibration,
          status: 'returned_to_copy_review',
          copy_review_reopen: {
            reopened_at: reopenedAt,
            previous_status: item.status,
          },
          copy_review_reopen_history: [
            ...reopenHistory,
            {
              reopened_at: reopenedAt,
              previous_status: item.status,
              action: 'return_to_copy_review',
            },
          ].slice(-10),
        },
      }

      const res = await fetch(`/api/admin/social-content/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...getFormPayload(),
          status: 'draft',
          rag_context,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        showMsg('error', data.error || 'Failed to return copy to review')
        return
      }

      const reopened = data.item as SocialContentItem
      setItem(prev => prev ? { ...prev, ...reopened } : reopened)
      setAdminNotes(reopened.admin_notes || adminNotes)
      showMsg('success', 'Copy returned to review')
    } catch {
      showMsg('error', 'Failed to return copy to review')
    } finally {
      setReturningCopyToReview(false)
    }
  }

  const handleScheduleRecovery = async (action: 'reschedule_reconfirm' | 'cancel_scheduled_publication') => {
    const recovery = item?.schedule_recovery
    if (!recovery?.work_item_id || recovery.state !== 'action_required') {
      showMsg('error', 'Canonical recovery work item is unavailable. Refresh before deciding.')
      return
    }
    if (action === 'reschedule_reconfirm' && (!recoveryScheduledFor || !reconfirmPublicationIntent)) {
      showMsg('error', 'Choose a future schedule and explicitly reconfirm publication intent.')
      return
    }
    if (action === 'cancel_scheduled_publication' && !window.confirm('Cancel this scheduled publication? The content and provider history will be preserved.')) {
      return
    }

    setApplyingScheduleRecovery(action)
    try {
      const session = await getCurrentSession()
      if (!session) {
        showMsg('error', 'Admin session is unavailable.')
        return
      }
      const { response, data } = await postScheduleRecoveryDecision(
        `/api/admin/social-content/${id}/schedule-recovery`,
        session.access_token,
        {
          action,
          work_item_id: recovery.work_item_id,
          scheduled_for: action === 'reschedule_reconfirm'
            ? new Date(recoveryScheduledFor).toISOString()
            : null,
          reconfirm_publication_intent: action === 'reschedule_reconfirm' && reconfirmPublicationIntent,
        },
      )
      if (!response.ok) {
        showMsg('error', asString(data.error) || 'Schedule recovery decision failed.')
        return
      }
      showMsg(
        'success',
        action === 'reschedule_reconfirm'
          ? 'Publication intent reconfirmed and rescheduled. Nothing was published immediately.'
          : 'Scheduled publication cancelled. Content and provider history were preserved.',
      )
      setReconfirmPublicationIntent(false)
      setRecoveryScheduledFor('')
      await fetchItem({ silent: true })
    } catch (error) {
      const timedOut = (error instanceof Error || error instanceof DOMException) && error.name === 'AbortError'
      showMsg('error', timedOut
        ? 'Schedule recovery request timed out. Refresh to confirm the canonical state before deciding again.'
        : error instanceof Error ? error.message : 'Schedule recovery decision failed.')
    } finally {
      setApplyingScheduleRecovery(null)
    }
  }

  const handleExpandKnownAcronyms = () => {
    const expandedPostText = expandKnownAcronyms(postText)
    const expandedCtaText = expandKnownAcronyms(ctaText)
    setPostText(expandedPostText)
    setCtaText(expandedCtaText)
    showMsg('success', 'Known acronyms written out in this draft')
  }

  const updateCalibrationFeedback = (key: Exclude<keyof CalibrationFeedback, 'success_examples'>, value: string) => {
    setCalibrationFeedback((current) => ({ ...current, [key]: value }))
  }

  const updateCalibrationSuccessExample = (
    index: number,
    key: keyof CalibrationSuccessExample,
    value: string,
  ) => {
    setCalibrationFeedback((current) => ({
      ...current,
      success_examples: current.success_examples.map((example, exampleIndex) => (
        exampleIndex === index ? { ...example, [key]: value } : example
      )),
    }))
  }

  const addCalibrationSuccessExample = () => {
    setCalibrationFeedback((current) => ({
      ...current,
      success_examples: [...current.success_examples, { ...EMPTY_SUCCESS_EXAMPLE }],
    }))
  }

  const removeCalibrationSuccessExample = (index: number) => {
    setCalibrationFeedback((current) => {
      const nextExamples = current.success_examples.filter((_, exampleIndex) => exampleIndex !== index)
      return {
        ...current,
        success_examples: nextExamples.length ? nextExamples : [{ ...EMPTY_SUCCESS_EXAMPLE }],
      }
    })
  }

  const buildOperatorFeedback = (revisionRequestOverride = calibrationFeedback.revision_request) => {
    const selectedReferenceExamples = calibrationLibraryReferences
      .filter((reference) => selectedComparisonReferenceIds.includes(reference.id))
      .map((reference) => ({
        reference_id: reference.id,
        curation_status: reference.curation_status,
        source_label: `${reference.label} (${reference.provenance})`,
        post_excerpt: reference.post_excerpt,
        engagement_signal: reference.engagement_signal,
        why_it_worked: reference.why_it_worked,
      }))
    const successExamples = calibrationFeedback.success_examples
      .map((example) => ({
        reference_id: example.reference_id?.trim(),
        curation_status: example.curation_status?.trim(),
        source_label: example.source_label.trim(),
        post_excerpt: example.post_excerpt.trim(),
        engagement_signal: example.engagement_signal.trim(),
        why_it_worked: example.why_it_worked.trim(),
      }))
      .filter((example) => (
        example.source_label
        || example.post_excerpt
        || example.engagement_signal
        || example.why_it_worked
      ))
    const mergedSuccessExamples = [...successExamples]
    selectedReferenceExamples.forEach((selectedExample) => {
      const alreadyIncluded = mergedSuccessExamples.some((example) => (
        example.reference_id === selectedExample.reference_id
        || example.source_label === selectedExample.source_label
      ))
      if (!alreadyIncluded) mergedSuccessExamples.push(selectedExample)
    })
    const comparisonLines = selectedReferenceExamples.map((example, index) => [
      `Reference ${index + 1}: ${example.source_label}`,
      example.why_it_worked ? `Why it worked: ${example.why_it_worked}` : '',
      example.engagement_signal ? `Signal: ${example.engagement_signal}` : '',
    ].filter(Boolean).join('\n'))
    const structuredPriorPostExcerpt = formatSuccessExamplesForPrompt(mergedSuccessExamples)
    return {
      triggering_event: calibrationFeedback.triggering_event.trim(),
      prior_post_excerpt: structuredPriorPostExcerpt || calibrationFeedback.prior_post_excerpt.trim(),
      success_examples: mergedSuccessExamples,
      comparison_reference_ids: selectedReferenceExamples
        .map((example) => example.reference_id)
        .filter((referenceId): referenceId is string => Boolean(referenceId)),
      comparison_brief: comparisonLines.join('\n\n'),
      engagement_signal: calibrationFeedback.engagement_signal.trim(),
      audience_context: calibrationFeedback.audience_context.trim(),
      revision_request: revisionRequestOverride.trim(),
      claim_boundaries: calibrationFeedback.claim_boundaries.trim(),
      updated_at: new Date().toISOString(),
    }
  }

  const handleSaveCalibrationFeedback = async () => {
    if (!item) return
    setSavingCalibration(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const existingRag = asRecord(item.rag_context) ?? {}
      const existingCalibration = asRecord(existingRag.content_calibration) ?? {}
      const feedback = buildOperatorFeedback()
      const hasFeedback = Object.entries(feedback)
        .filter(([key]) => key !== 'updated_at')
        .some(([, value]) => Array.isArray(value) ? value.length > 0 : Boolean(value))
      const rag_context = {
        ...existingRag,
        content_calibration: {
          ...existingCalibration,
          status: hasFeedback ? 'ready_for_draft_review' : asString(existingCalibration.status) || 'needs_operator_context',
          operator_feedback: feedback,
        },
      }

      const res = await fetch(`/api/admin/social-content/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rag_context, expected_copy_version: item.copy_revision?.current_version }),
      })

      if (res.ok) {
        const data = await res.json()
        setItem(prev => prev ? { ...prev, ...data.item } : prev)
        showMsg('success', 'Calibration feedback saved')
      } else {
        const data = await res.json()
        showMsg('error', data.error || 'Failed to save calibration feedback')
      }
    } catch {
      showMsg('error', 'Failed to save calibration feedback')
    } finally {
      setSavingCalibration(false)
    }
  }

  const handleMarkGoldStandard = async () => {
    if (!item) return
    setSavingGoldStandard(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const existingRag = asRecord(item.rag_context) ?? {}
      const existingCalibration = asRecord(existingRag.content_calibration) ?? {}
      const existingReferenceCuration = asRecord(existingCalibration.reference_curation) ?? {}
      const rag_context = {
        ...existingRag,
        content_calibration: {
          ...existingCalibration,
          status: asString(existingCalibration.status) || 'approved_reference',
          reference_curation: {
            ...existingReferenceCuration,
            gold_standard: true,
            reason: 'Operator marked this approved Social Content item as a reusable calibration reference.',
            marked_at: new Date().toISOString(),
          },
        },
      }

      const res = await fetch(`/api/admin/social-content/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rag_context, expected_copy_version: item.copy_revision?.current_version }),
      })

      if (res.ok) {
        const data = await res.json()
        setItem(prev => prev ? { ...prev, ...data.item } : prev)
        await fetchCalibrationLibrary()
        showMsg('success', 'Marked as a gold-standard calibration reference')
      } else {
        const data = await res.json()
        showMsg('error', data.error || 'Failed to mark gold standard')
      }
    } catch {
      showMsg('error', 'Failed to mark gold standard')
    } finally {
      setSavingGoldStandard(false)
    }
  }

  const handleUseTopicTrigger = async (candidate: TopicTriggerCandidateRecord) => {
    if (!topicCoverageReady || !Array.isArray(candidate.source_receipts) || candidate.source_receipts.length === 0) {
      showMsg('error', 'Approve the missing source receipts and required product coverage before using this topic')
      return
    }
    const title = asString(candidate.title).trim()
    const triggeringEvent = asString(candidate.triggering_event).trim()
    const audience = asString(candidate.audience).trim()
    const brandGoal = asString(candidate.brand_goal).trim()
    const claimBoundaries = asStringArray(candidate.claim_boundaries).join('\n')
    const revisionRequest = title
      ? `Anchor this draft in Shaka's selected topic trigger: ${title}. Make why I am qualified to speak on this explicit.`
      : "Anchor this draft in Shaka's selected topic trigger and make why I am qualified to speak on this explicit."

    setCalibrationFeedback((current) => ({
      ...current,
      triggering_event: triggeringEvent || current.triggering_event,
      audience_context: [current.audience_context, audience, brandGoal].filter(Boolean).join('\n'),
      revision_request: current.revision_request || revisionRequest,
      claim_boundaries: [current.claim_boundaries, claimBoundaries].filter(Boolean).join('\n'),
    }))
    if (!copyRevisionRequest.trim()) {
      setCopyRevisionRequest(revisionRequest)
    }
    const backlogId = asString(candidate.id)
    if (backlogId && asString(candidate.candidate_key)) {
      setSelectedTopicBacklogId(backlogId)
      try {
        const session = await getCurrentSession()
        if (session) {
          const response = await fetch('/api/admin/social-content/topic-backlog', {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${session.access_token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              id: backlogId,
              content_id: item?.id,
              status: 'selected',
            }),
          })
          if (!response.ok) {
            const result = await response.json().catch(() => ({}))
            setSelectedTopicBacklogId(null)
            showMsg('error', asString(result.error) || 'The selected topic is missing approved source receipts')
            return
          }
        }
      } catch (err) {
        console.error('Failed to mark topic backlog item selected:', err)
      }
    }
    showMsg('success', 'Topic from Shaka backlog added to the copy review')
  }

  const handleRequestCopyRevision = async () => {
    if (!item) return
    const triggeringEvent = calibrationFeedback.triggering_event.trim()
    const revisionRequest = copyRevisionRequest.trim()
      || (triggeringEvent ? 'Anchor this draft in the triggering event and make why I am qualified to speak on this explicit.' : '')
    if (!revisionRequest && !triggeringEvent) {
      showMsg('error', 'Add a triggering event or revision feedback before reopening approval')
      return
    }
    setRequestingCopyRevision(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const existingRag = asRecord(item.rag_context) ?? {}
      const existingCalibration = asRecord(existingRag.content_calibration) ?? {}
      const feedback = buildOperatorFeedback(revisionRequest)
      const requestedAt = new Date().toISOString()
      const revisionRequests = Array.isArray(existingCalibration.revision_requests)
        ? existingCalibration.revision_requests
        : []
      const rag_context = {
        ...existingRag,
        content_calibration: {
          ...existingCalibration,
          status: 'revision_generation_requested',
          operator_feedback: feedback,
          approval_reversal: {
            reverted_at: requestedAt,
            previous_status: item.status,
            reason: revisionRequest,
          },
          revision_requests: [
            ...revisionRequests,
            {
              created_at: requestedAt,
              previous_status: item.status,
              request: revisionRequest,
              action: 'reject_and_generate_revision',
            },
          ].slice(-10),
        },
      }
      const nextAdminNotes = [
        adminNotes,
        `Copy revision requested on ${requestedAt}.\n${revisionRequest}`,
      ].filter(Boolean).join('\n\n')

      const res = await fetch(`/api/admin/social-content/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          expected_copy_version: item.copy_revision?.current_version,
          status: 'rejected',
          rag_context,
          admin_notes: nextAdminNotes,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        showMsg('error', data.error || 'Failed to reopen approval')
        return
      }

      const reopened = data.item as SocialContentItem
      setItem(prev => prev ? { ...prev, ...reopened } : reopened)
      setAdminNotes(reopened.admin_notes || nextAdminNotes)
      setCalibrationFeedback((current) => ({
        ...current,
        revision_request: revisionRequest,
      }))

      if (reopened.copy_revision?.worker === 'not_configured') {
        setCopyRevisionAction(null)
        showMsg('success', 'Revision received. Manual edit needed; no revision worker is connected.')
        return
      }

      const revisionRes = await fetch(`/api/admin/social-content/${id}/calibration-revision`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ operator_feedback: feedback }),
      })
      const revisionData = await revisionRes.json()
      if (!revisionRes.ok) {
        showMsg('error', revisionData.error || 'Approval reverted, but revision generation failed')
        return
      }

      const updated = revisionData.item as SocialContentItem
      setItem(updated)
      setPostText(updated.post_text || '')
      setCtaText(updated.cta_text || '')
      setHashtags(updated.hashtags?.join(', ') || '')
      setImagePrompt(updated.image_prompt || '')
      setAdminNotes(updated.admin_notes || '')
      setCopyRevisionAction(null)
      showMsg('success', copyRevisionIsApprovalRollback
        ? 'Approval reverted and revised draft generated.'
        : 'Draft rejected and revised copy generated.')
    } catch {
      showMsg('error', 'Failed to request copy revision')
    } finally {
      setRequestingCopyRevision(false)
    }
  }

  const handleCopyRevisionAction = (action: Exclude<CopyRevisionAction, null>) => {
    const hasRevisionContext = Boolean(copyRevisionRequest.trim() || calibrationFeedback.triggering_event.trim())
    if (copyRevisionAction !== action && !hasRevisionContext) {
      setCopyRevisionAction(action)
      return
    }
    handleRequestCopyRevision()
  }

  const handleCancelCopyRevision = () => {
    setCopyRevisionAction(null)
    setCopyRejecting(false)
  }

  const handleSectionGateDecision = async (
    gateKey: SectionGateKey,
    decision: SectionGateDecision,
  ) => {
    if (!item) return
    const note = sectionGateNotes[gateKey]?.trim() || ''
    if (decision === 'rejected' && !note) {
      showMsg('error', 'Add a rejection note before rejecting this section')
      return
    }
    setSavingSectionGate(gateKey)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const existingRag = asRecord(item.rag_context) ?? {}
      const existingReviews = asRecord(existingRag.section_gate_reviews) ?? {}
      const decidedAt = new Date().toISOString()
      const existingReview = asRecord(existingReviews[gateKey]) ?? {}
      const section_gate_reviews = {
        ...existingReviews,
        [gateKey]: {
          ...existingReview,
          status: decision,
          decided_at: decidedAt,
          decided_by: (session as { user?: { id?: string } }).user?.id ?? null,
          note: note || null,
          repair_status: decision === 'rejected' ? 'requested' : null,
          repair_requested_at: decision === 'rejected' ? decidedAt : null,
        },
      }
      const rag_context = {
        ...existingRag,
        section_gate_reviews,
      }

      const fixtureDecisionContext = id === DETERMINISTIC_VISUAL_BINDING_QA_ID
        ? {
            qa_state: 'current',
            qa_visual_recipe: {
              template: deterministicVisualTemplate,
              visual_type: frameworkVisualType,
              aspect_ratio: deterministicVisualAspectRatio,
            },
          }
        : {}

      const res = await fetch(`/api/admin/social-content/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          rag_context,
          expected_copy_version: item.copy_revision?.current_version,
          ...fixtureDecisionContext,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        showMsg('error', data.error || 'Failed to save section decision')
        return
      }

      setItem(prev => prev ? { ...prev, ...data.item } : data.item)
      setSectionGateNotes((current) => ({ ...current, [gateKey]: '' }))
      setSectionGateRejecting((current) => ({ ...current, [gateKey]: false }))
      showMsg('success', decision === 'approved' ? 'Section approved' : 'Section rejected')
    } catch {
      showMsg('error', 'Failed to save section decision')
    } finally {
      setSavingSectionGate(null)
    }
  }

  const handleGenerateCalibrationRevision = async () => {
    if (!item) return
    setRevisingCalibration(true)
    try {
      const saved = await saveForm()
      if (!saved) {
        showMsg('error', 'Save the current draft before generating a calibrated revision')
        return
      }

      const session = await getCurrentSession()
      if (!session) return

      const feedback = buildOperatorFeedback()
      const res = await fetch(`/api/admin/social-content/${id}/calibration-revision`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ operator_feedback: feedback }),
      })

      const data = await res.json()
      if (!res.ok) {
        showMsg('error', data.error || 'Failed to generate calibrated revision')
        return
      }

      const updated = data.item as SocialContentItem
      setItem(updated)
      setPostText(updated.post_text || '')
      setCtaText(updated.cta_text || '')
      setHashtags(updated.hashtags?.join(', ') || '')
      setImagePrompt(updated.image_prompt || '')
      setAdminNotes(updated.admin_notes || '')
      showMsg('success', 'Calibrated revision generated')
    } catch {
      showMsg('error', 'Failed to generate calibrated revision')
    } finally {
      setRevisingCalibration(false)
    }
  }

  const handleApprove = async (): Promise<boolean> => {
    if (!canApproveAgentPilot) {
      showMsg('error', 'Agent Ops content must clear challenger QA before approval')
      return false
    }
    if (copyHasBlockingAcronymIssues) {
      showMsg('error', 'Write out known acronyms before approving this draft')
      return false
    }
    if (videoPrivacyBlocked) {
      showMsg('error', redactionGate.message || 'Video privacy review required before publish readiness')
      return false
    }
    setApproving(true)
    setShowConfirmModal(false)
    try {
      // Save form state first so DB has latest platforms + schedule
      let approvedVersion = item?.copy_revision?.current_version
      const saved = await saveForm(savedItem => { approvedVersion = savedItem.copy_revision?.current_version })
      if (!saved) {
        showMsg('error', 'Failed to save changes before approving')
        setApproving(false)
        return false
      }

      const session = await getCurrentSession()
      if (!session) return false

      const res = await fetch(`/api/admin/social-content/${id}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_copy_version: approvedVersion }),
      })

      if (res.ok) {
        const data = await res.json()
        setItem(prev => prev ? { ...prev, ...data.item, publishes: data.publishes } : prev)

        if (item?.copy_revision) {
          showMsg('success', 'Copy approved. Review assets and the platform release gate next.')
        } else if (data.reference_work_item) {
          showMsg('success', 'Draft approved and reference handoff queued.')
        } else {
          showMsg('success', 'Copy approved. Review visuals and release evidence next.')
        }
        // Re-fetch to get latest publish statuses
        setTimeout(() => fetchItem(), 1500)
        return true
      } else {
        const data = await res.json()
        showMsg('error', data.error || 'Failed to approve')
        return false
      }
    } catch {
      showMsg('error', 'Failed to approve')
      return false
    } finally {
      setApproving(false)
    }
  }

  const handleMobileDecision = async (decision: SocialContentDecision) => {
    setMobileDecisionAction(decision)
    try {
      const session = await getCurrentSession()
      if (!session) {
        showMsg('error', 'Admin session is unavailable for this decision')
        return
      }

      const res = await fetch(`/api/admin/social-content/${id}/decision`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          decision,
          work_item_id: mobileDecisionReadiness.packet?.work_item_id,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const blocker = Array.isArray(data.blockers) ? data.blockers[0] : null
        showMsg('error', blocker || data.error || 'Failed to record internal decision')
        await fetchItem({ silent: true })
        return
      }

      if (data.item) setItem(data.item as SocialContentItem)
      await fetchItem({ silent: true })
      const outcome = decision === 'approve'
        ? `Approved for ${data.next_internal_gate || 'the next internal gate'}`
        : decision === 'request_revision'
          ? `Returned to the ${data.next_internal_gate || 'current'} review gate`
          : 'Held in the central Decision Queue'
      showMsg('success', `${outcome}. No external action was authorized.`)
    } catch {
      showMsg('error', 'Failed to record internal decision')
    } finally {
      setMobileDecisionAction(null)
    }
  }

  const handleReject = async (options: { withCopyFeedback?: boolean } = {}) => {
    if (item?.copy_revision?.release_locked) return
    const isCopyReject = activeApprovalStep === 'copy'
    const revisionRequest = copyRevisionRequest.trim()
    if (isCopyReject && !copyRejecting) {
      setCopyRejecting(true)
      return
    }
    if (!confirm('Reject this post? It will return to draft state for re-editing.')) return
    setSaving(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const requestedAt = new Date().toISOString()
      const shouldPersistCopyFeedback = Boolean(isCopyReject && options.withCopyFeedback && revisionRequest)
      const existingRag = asRecord(item?.rag_context) ?? {}
      const existingCalibration = asRecord(existingRag.content_calibration) ?? {}
      const revisionRequests = Array.isArray(existingCalibration.revision_requests)
        ? existingCalibration.revision_requests
        : []
      const nextAdminNotes = isCopyReject
        ? [
            adminNotes,
            shouldPersistCopyFeedback
              ? `Copy rejected on ${requestedAt}.\n${revisionRequest}`
              : `Copy rejected on ${requestedAt}.`,
          ].filter(Boolean).join('\n\n')
        : adminNotes
      const body: Record<string, unknown> = {
        expected_copy_version: item?.copy_revision?.current_version,
        status: 'rejected',
        admin_notes: nextAdminNotes,
      }
      if (shouldPersistCopyFeedback) {
        body.rag_context = {
          ...existingRag,
          content_calibration: {
            ...existingCalibration,
            status: 'revision_requested',
            operator_feedback: buildOperatorFeedback(revisionRequest),
            approval_rejection: {
              rejected_at: requestedAt,
              previous_status: item?.status ?? null,
              reason: revisionRequest,
            },
            revision_requests: [
              ...revisionRequests,
              {
                created_at: requestedAt,
                previous_status: item?.status ?? null,
                request: revisionRequest,
                action: 'reject_with_feedback',
              },
            ].slice(-10),
          },
        }
      }

      const res = await fetch(`/api/admin/social-content/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) {
        showMsg('error', data.error || 'Failed to reject')
        return
      }

      setItem(prev => prev ? { ...prev, ...data.item } : data.item)
      setAdminNotes(asString((data.item as SocialContentItem | undefined)?.admin_notes) || nextAdminNotes)
      setCopyRejecting(false)
      showMsg('success', isCopyReject ? 'Copy rejected' : 'Rejected')
    } catch {
      showMsg('error', 'Failed to reject')
    } finally {
      setSaving(false)
    }
  }

  const refreshReleaseEvidence = async () => {
    const fresh = await fetchItem({ silent: true })
    if (!fresh) setReleaseEvidenceUnavailable(true)
    else if (socialReleaseReview(fresh).locked) setReleaseEvidenceUnavailable(false)
    return fresh
  }

  const requestReleaseConfirmation = (mode: 'approve' | 'publish', platforms?: SocialPlatform[], submit = true) => {
    if (readOnlyLinkedInFailureQaFixture) {
      setReleaseNotice('Synthetic retry control only. No provider call or publication was made.')
      return
    }
    const selected = platforms ?? platformSubmissionTargets
    if (!item || publishing || releaseRequestActive.current || releaseEvidenceUnavailable || selected.some(platform => draftHandoffBlockers[platform] || socialReleaseReview(item, platform).locked)) return
    setReleaseConfirmation({ mode, platforms: selected, submit, reviewed: item })
  }

  const executeConfirmedRelease = async () => {
    const review = releaseConfirmation
    if (!review || !item || releaseRequestActive.current) return
    if (review.reviewed.updated_at !== item.updated_at || review.platforms.some(platform => draftHandoffBlockers[platform] || socialReleaseReview(item, platform).locked) || releaseEvidenceUnavailable) {
      setReleaseConfirmation(null)
      setReleaseNotice('Evidence changed. Review the current receipts before continuing.')
      return
    }
    if (videoPrivacyBlocked) { setReleaseNotice(redactionGate.message || 'Privacy review required.'); return }
    releaseRequestActive.current = true
    setPublishing(true)
    setReleaseConfirmation(null)
    setReleaseNotice('Submission pending · refreshing evidence')
    try {
      const session = await getCurrentSession()
      if (!session) { setReleaseNotice('Sign in to refresh release evidence.'); return }
      const res = await fetch(`/api/admin/social-content/${id}/${review.mode === 'approve' ? 'platform-submission' : 'publish'}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ platforms: review.platforms, expected_updated_at: review.reviewed.updated_at, ...(review.mode === 'approve' ? { submit_after_approval: review.submit } : {}) }),
      })
      const data = await res.json().catch(() => ({}))
      const response = asRecord(data.publish_response) ?? data
      const current = asRecord(data.item)
      const receipts = Array.isArray(data.publishes) ? data.publishes : Array.isArray(response.publishes) ? response.publishes : undefined
      if (current || receipts) setItem(previous => previous ? { ...previous, ...(current ?? {}), ...(receipts ? { publishes: receipts } : {}) } as SocialContentItem : previous)
      const reconcile = data.reconciliation_required === true || response.reconciliation_required === true
      const returnedItem = { ...item, ...(current ?? {}), ...(receipts ? { publishes: receipts } : {}) } as SocialContentItem
      const returnedLocked = socialReleaseReview(returnedItem).locked
      setReleaseEvidenceUnavailable(reconcile || (review.submit && res.ok && !returnedLocked && response.selected_published !== true && response.published !== true))
      setReleaseNotice(reconcile ? 'Outcome uncertain · reconcile receipts'
        : response.selected_published === true && response.published !== true ? 'Selected platforms confirmed · review remaining platforms'
          : response.published === true ? 'Post confirmed'
            : !res.ok ? (data.final_approval_recorded ? 'Final approval recorded · review submission receipts' : 'Submission blocked · review current evidence')
              : review.submit ? 'Submission pending · refresh evidence' : 'Final approval recorded')
      const fresh = await fetchItem({ silent: true })
      if (!fresh) setReleaseEvidenceUnavailable(true)
      else if (returnedLocked && !socialReleaseReview(fresh).locked && !fresh.release_retry?.includes('linkedin')) {
        setItem(returnedItem)
        setReleaseEvidenceUnavailable(true)
      } else if (socialReleaseReview(fresh).locked) setReleaseEvidenceUnavailable(false)
    } catch {
      setReleaseEvidenceUnavailable(true)
      setReleaseNotice('Outcome unavailable · reconcile receipts before another attempt')
      await refreshReleaseEvidence()
    } finally {
      releaseRequestActive.current = false
      setPublishing(false)
    }
  }

  const handleRetryPublish = (platforms?: SocialPlatform[]) => requestReleaseConfirmation('publish', platforms)

  const handleReconcileLinkedInFailure = async () => {
    const candidate = item?.linkedin_failure_recovery
    if (!candidate || publishing || !item) return
    if (readOnlyLinkedInFailureQaFixture) {
      setItem(previous => previous ? { ...previous, linkedin_failure_recovery: null,
        release_retry: ['linkedin'], publishes: previous.publishes?.map(pub => ({ ...pub, status: 'failed',
          error_message: candidate.error })) ?? [],
        rag_context: { ...previous.rag_context, platform_submission_gate: {
          ...asRecord(asRecord(previous.rag_context)?.platform_submission_gate), status: 'approved',
        } } } : previous)
      setReleaseNotice('Synthetic recovery confirmed. No database row or provider changed.')
      return
    }
    setPublishing(true)
    try {
      const session = await getCurrentSession()
      if (!session) throw new Error('Sign in before reconciling this release.')
      const response = await fetch(`/api/admin/social-content/${id}/reconcile-linkedin-failure`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_updated_at: item.updated_at, work_item_id: candidate.work_item_id }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Recovery was not confirmed.')
      setReleaseNotice(`LinkedIn failure reconciled: ${result.provider_error}. Review the exact receipt before retrying.`)
      await fetchItem({ silent: true })
    } catch (error) {
      setReleaseNotice(error instanceof Error ? error.message : 'Recovery was not confirmed. Refresh evidence.')
      await fetchItem({ silent: true })
    } finally {
      setPublishing(false)
    }
  }
  const handleApprovePlatformSubmission = (platforms?: SocialPlatform[], submitAfterApproval?: boolean) => requestReleaseConfirmation('approve', platforms, submitAfterApproval ?? !platformSubmissionTargets.includes('youtube'))

  const handleConnectYouTube = async () => {
    setConnectingYouTube(true)
    try {
      const session = await getCurrentSession()
      if (!session) {
        showMsg('error', 'Sign in before connecting YouTube')
        return
      }

      const res = await fetch('/api/auth/youtube', {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.auth_url) {
        showMsg('error', data?.error || 'YouTube connection could not start')
        return
      }

      window.location.assign(data.auth_url)
    } catch {
      showMsg('error', 'YouTube connection could not start')
    } finally {
      setConnectingYouTube(false)
    }
  }

  const handleConnectX = async () => {
    setConnectingX(true)
    try {
      const session = await getCurrentSession()
      if (!session) {
        showMsg('error', 'Sign in before connecting X')
        return
      }

      const res = await fetch('/api/auth/x', {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.auth_url) {
        showMsg('error', data?.error || 'X connection could not start')
        return
      }

      window.location.assign(data.auth_url)
    } catch {
      showMsg('error', 'X connection could not start')
    } finally {
      setConnectingX(false)
    }
  }

  const handleRefreshEngagement = async () => {
    setRefreshingEngagement(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch('/api/admin/social-content/engagement/refresh', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ platform: 'linkedin', content_id: id, force: true }),
      })
      const data = await res.json()
      if (!res.ok || data.errors?.length) {
        showMsg('error', data.error || data.errors?.[0]?.message || 'Engagement refresh failed')
        return
      }
      await fetchItem()
      showMsg('success', data.refreshed ? 'Engagement metrics refreshed' : 'No published LinkedIn post found to refresh')
    } catch {
      showMsg('error', 'Engagement refresh failed')
    } finally {
      setRefreshingEngagement(false)
    }
  }

  const canSubmitCommentReply = (comment: SocialCommentInboxItem) => (
    comment.approvalState === 'approved'
    && comment.providerCapability.automaticReply
    && comment.providerCapability.verified
    && comment.providerCapability.humanGateSatisfied
  )

  const commentRefreshPublishes = (item?.publishes ?? []).filter((publish) => (
    COMMENT_REFRESH_SUPPORTED_PLATFORMS.has(publish.platform)
    && publish.status === 'published'
    && Boolean(asString(publish.id))
    && Boolean(asString(publish.platform_post_id))
  ))
  const selectedCommentPublish = commentRefreshPublishes.length === 1
    ? commentRefreshPublishes[0]
    : commentRefreshPublishes.filter((publish) => publish.id === selectedCommentPublishId).length === 1
      ? commentRefreshPublishes.find((publish) => publish.id === selectedCommentPublishId) ?? null
      : null

  const handleCommentInboxAction = async (
    comment: SocialCommentInboxItem | null,
    action: 'refresh_request' | 'draft_response' | 'approve' | 'reject' | 'ignore' | 'submit',
  ) => {
    const actionKey = comment ? `${comment.id}:${action}` : action
    setCommentActionLoading(actionKey)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/engagement/comments`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action,
          comment_id: comment?.id,
          draft_reply: comment ? commentDrafts[comment.id] ?? '' : undefined,
          note: comment && action === 'reject'
            ? commentRevisionNotes[comment.id]?.trim() || 'Rejected from Portfolio post detail review.'
            : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok && res.status !== 409) {
        showMsg('error', data.error || data.message || 'Comment action failed')
        return
      }
      if (Array.isArray(data.comments)) {
        setCommentInboxItems(data.comments)
        setCommentDrafts(Object.fromEntries(data.comments.map((item: SocialCommentInboxItem) => [item.id, item.draftReply])))
        setCommentRevisionNotes((current) => {
          const next = { ...current }
          for (const item of data.comments as SocialCommentInboxItem[]) {
            if (next[item.id] === undefined || (action === 'reject' && item.id === comment?.id && res.ok)) {
              next[item.id] = ''
            }
          }
          return next
        })
      }
      if (data.unavailable) {
        setCommentInboxUnavailable({
          message: asString(data.message) || 'Comment inbox storage is unavailable.',
          recovery: asString(data.recovery) || 'Apply the comment inbox migration to the bound database before validating populated rows.',
        })
      }
      showMsg(res.ok ? 'success' : 'error', data.message || (res.ok ? 'Comment action recorded' : 'Comment action blocked'))
      if (res.ok) {
        await fetchItem({ silent: true })
      }
    } catch {
      showMsg('error', 'Comment action failed')
    } finally {
      setCommentActionLoading(null)
    }
  }

  const handleCommentInboxRefresh = async () => {
    if (!item || commentRefreshInFlightRef.current) return
    const platform = selectedCommentPublish?.platform ?? item.platform
    setCommentRefreshState(null)

    if (!selectedCommentPublish) {
      const platformLabel = PLATFORMS.find((candidate) => candidate.value === platform)?.label ?? platform
      setCommentRefreshState({
        status: 'blocked',
        title: commentRefreshPublishes.length > 1 ? 'Select a published destination' : `${platformLabel} comment refresh is manual`,
        message: commentRefreshPublishes.length > 1
          ? 'Choose one exact published platform row before refreshing comments. No provider request was sent.'
          : `${platformLabel} has no eligible published destination for governed comment ingestion in this panel. Use the provider permalink or the owning ingestion lane; do not substitute the LinkedIn metrics refresh.`,
        errorMessages: [],
        provider: platform,
        fetched: null,
        insertedOrUpserted: null,
        insertedOrUpsertedLabel: 'Inserted/upserted',
        skipped: null,
      })
      return
    }

    commentRefreshInFlightRef.current = true
    setRefreshingCommentInbox(true)
    try {
      const session = await getCurrentSession()
      if (!session) {
        setCommentRefreshState({
          status: 'error',
          title: 'Comment refresh blocked',
          message: 'Admin authentication is required before the governed comment ingestion endpoint can run. Sign in again, then retry from this panel.',
          errorMessages: [],
          provider: platform,
          fetched: null,
          insertedOrUpserted: null,
          insertedOrUpsertedLabel: 'Inserted/upserted',
          skipped: null,
        })
        return
      }

      const res = await fetch('/api/admin/social-content/engagement/refresh', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          platform,
          content_id: id,
          publish_id: selectedCommentPublish.id,
          limit: commentRefreshLimit,
        }),
      })
      const data = await res.json().catch(() => ({}))
      const provider = asString(data.provider) || platform
      const fetched = asFiniteNumber(data.fetched)
      const hasUpserted = data.upserted !== undefined && data.upserted !== null
      const hasInserted = data.inserted !== undefined && data.inserted !== null
      const upserted = asFiniteNumber(data.upserted)
      const inserted = asFiniteNumber(data.inserted)
      const insertedOrUpserted = hasUpserted && upserted !== null
        ? upserted
        : hasInserted && inserted !== null
          ? inserted
          : null
      const insertedOrUpsertedLabel = hasUpserted ? 'Upserted' : hasInserted ? 'Inserted' : 'Inserted/upserted'
      const skipped = asFiniteNumber(data.skipped)
      const cursor = asRecord(data.cursor)
      const errorText = asString(data.error)
      const blockedReason = asString(data.blockedReason)
      const endpointStatus = asString(data.status)
      const endpointErrors: unknown[] = Array.isArray(data.errors) ? data.errors : []
      const errors = endpointErrors
        .map((entry) => sanitizeCommentRefreshError(entry))
        .filter((entry): entry is string => Boolean(entry))
        .slice(0, COMMENT_REFRESH_ERROR_LIMIT)

      const isManualBlocked = endpointStatus === 'manual_blocked'
      const isFailed = endpointStatus === 'failed'

      if (!res.ok || data.ok === false || isManualBlocked || isFailed) {
        setCommentRefreshState({
          status: isManualBlocked ? 'blocked' : 'error',
          title: 'Comment refresh blocked',
          message: [
            errorText || blockedReason || errors[0] || 'The governed comment ingestion endpoint did not complete.',
            getCommentRefreshRecoveryGuidance(platform),
          ].filter(Boolean).join(' '),
          errorMessages: errors,
          provider,
          fetched,
          insertedOrUpserted,
          insertedOrUpsertedLabel,
          skipped,
        })
        return
      }

      if (endpointStatus === 'partial' || errors.length > 0) {
        setCommentRefreshState({
          status: 'partial',
          title: 'Comment refresh partially completed',
          message: [
            'Governed comment ingestion imported the available comments, but the endpoint returned warnings.',
            getCommentRefreshRecoveryGuidance(platform),
          ].join(' '),
          errorMessages: errors,
          provider,
          fetched,
          insertedOrUpserted,
          insertedOrUpsertedLabel,
          skipped,
        })
        await fetchCommentInboxItems()
        return
      }

      const successCopy = buildCommentRefreshSuccessCopy({
        fetched,
        insertedOrUpserted,
        skipped,
        cursor,
        platform,
      })
      setCommentRefreshState({
        status: 'success',
        title: successCopy.title,
        message: successCopy.message,
        errorMessages: [],
        provider,
        fetched,
        insertedOrUpserted,
        insertedOrUpsertedLabel,
        skipped,
      })
      await fetchCommentInboxItems()
    } catch (error) {
      setCommentRefreshState({
        status: 'error',
        title: 'Comment refresh failed',
        message: error instanceof Error
          ? `${error.message} Check provider authorization, YouTube scope, publication reconciliation, and the ingestion lane before retrying.`
          : 'Comment refresh failed. Check provider authorization, YouTube scope, publication reconciliation, and the ingestion lane before retrying.',
        errorMessages: [],
        provider: platform,
        fetched: null,
        insertedOrUpserted: null,
        insertedOrUpsertedLabel: 'Inserted/upserted',
        skipped: null,
      })
    } finally {
      commentRefreshInFlightRef.current = false
      setRefreshingCommentInbox(false)
    }
  }

  const handleRenderDeterministicVisual = async () => {
    const renderState = deterministicVisualRenderOverride ?? item?.deterministic_visual_render
    if (!renderState || renderState.state === 'blocked') return
    setRenderingDeterministicVisual(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/render-deterministic-visual`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          expected_copy_version: renderState.copy_version,
          expected_candidate_id: renderState.candidate_id,
          expected_candidate_hash: renderState.candidate_hash,
          expected_visual_type: renderState.visual_type,
          expected_recipe_version: renderState.inputs.recipe_version,
          ...(id === DETERMINISTIC_VISUAL_BINDING_QA_ID ? {
            qa_state: deterministicVisualQaState,
            qa_visual_recipe: {
              template: deterministicVisualTemplate,
              visual_type: frameworkVisualType,
              aspect_ratio: deterministicVisualAspectRatio,
            },
          } : {}),
        }),
      })

      const data = await res.json()
      if (data.render) {
        setDeterministicVisualRenderOverride(data.render as DeterministicVisualRenderProjection)
      }
      if (!res.ok || !data.item) {
        showMsg('error', data.error || 'Deterministic render is blocked. Follow the recovery action shown below.')
        return
      }
      setItem(prev => prev ? { ...prev, ...data.item } : data.item)
      setDeterministicVisualRenderOverride(data.render ?? data.item.deterministic_visual_render ?? null)
      setSelectedVisualFormat('framework')
      showMsg('success', data.message || (data.idempotent ? 'Deterministic review asset is already current' : 'Deterministic review asset rendered'))
    } catch {
      setDeterministicVisualRenderOverride(current => current ? {
        ...current,
        state: 'blocked',
        code: 'render_unavailable',
        can_render: false,
        summary: 'The deterministic render request could not complete.',
        recovery_action: 'Check the internal preview connection, then reload this Social Content record. No provider fallback is allowed.',
      } : current)
      showMsg('error', 'Deterministic render request failed')
    } finally {
      setRenderingDeterministicVisual(false)
    }
  }

  const handleSaveDeterministicVisualConfiguration = async () => {
    if (
      !item
      || !deterministicVisualTemplate
      || !frameworkVisualType
      || !deterministicVisualAspectRatio
      || deterministicVisualRecipeCombinationIssue({
        template: deterministicVisualTemplate,
        visual_type: frameworkVisualType,
        aspect_ratio: deterministicVisualAspectRatio,
      })
    ) return

    setSavingVisualConfiguration(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          expected_copy_version: deterministicVisualRender?.copy_version || item.copy_revision?.current_version,
          visual_recipe: {
            template: deterministicVisualTemplate,
            visual_type: frameworkVisualType,
            aspect_ratio: deterministicVisualAspectRatio,
          },
          ...(id === DETERMINISTIC_VISUAL_BINDING_QA_ID ? { qa_state: deterministicVisualQaState } : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.item) {
        showMsg('error', data.error || 'Visual configuration could not be saved. Reload this review before retrying.')
        return
      }

      setItem(prev => prev ? { ...prev, ...data.item } : data.item)
      setFrameworkVisualType(data.item.framework_visual_type || '')
      setDeterministicVisualTemplate(data.item.deterministic_visual_render?.inputs.template_id || '')
      setDeterministicVisualAspectRatio(data.item.deterministic_visual_render?.inputs.aspect_ratio || '')
      setDeterministicVisualRenderOverride(data.item.deterministic_visual_render ?? null)
      const projection = data.item.deterministic_visual_render as DeterministicVisualRenderProjection | null
      showMsg(
        projection?.can_render ? 'success' : 'error',
        projection?.can_render
          ? 'Visual recipe saved, rebuilt, and validated. Its exact persisted version is ready to render.'
          : projection?.recovery_action || 'Visual recipe saved. A matching deterministic candidate is required before rendering.',
      )
    } catch {
      showMsg('error', 'Visual configuration save failed. Reload this review before retrying.')
    } finally {
      setSavingVisualConfiguration(false)
    }
  }

  const handleDeterministicVisualPrimaryAction = () => {
    if (deterministicVisualOperatorState === 'dirty') {
      void handleSaveDeterministicVisualConfiguration()
      return
    }
    void handleRenderDeterministicVisual()
  }

  const handleRegenerateAudio = async () => {
    setRegeneratingAudio(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/regenerate-audio`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ voiceover_text: voiceoverText }),
      })

      const data = await res.json()
      showMsg(data.triggered ? 'success' : 'error', data.message)
    } catch {
      showMsg('error', 'Failed to trigger audio regeneration')
    } finally {
      setRegeneratingAudio(false)
    }
  }

  const handleBuildAppScreenshotCarousel = async () => {
    if (!confirm('Build a carousel from Portfolio app screenshots? This captures admin review surfaces, uploads the screenshots, and replaces the current visual asset with a carousel. It will not publish this post.')) return
    setCapturingAppCarousel(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/capture-app-carousel`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      })

      const data = await res.json()
      if (data.success) {
        setItem(prev => prev ? {
          ...prev,
          content_format: 'carousel',
          carousel_slides: data.carousel_slides,
          carousel_slide_urls: data.carousel_slide_urls,
          carousel_pdf_url: data.carousel_pdf_url,
          rag_context: data.rag_context || prev.rag_context,
        } : prev)
        setSelectedVisualFormat('carousel')
        setSelectedSlide(0)
        showMsg('success', `App screenshot carousel built with ${data.slide_count} slides`)
      } else {
        showMsg('error', data.error || 'Failed to build app screenshot carousel')
      }
    } catch {
      showMsg('error', 'Failed to build app screenshot carousel')
    } finally {
      setCapturingAppCarousel(false)
    }
  }

  const handlePrepareAssetPacket = async () => {
    if (!confirm('Prepare the production asset packet with direct Chronicle ingestion? This creates review-only references, Chronicle evidence, b-roll hints, video script, and redaction checks. It will not call providers, publish, schedule, or upload a final video.')) return
    setPreparingAssetPacket(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/prepare-asset-packet`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          chronicle_scope: {
            approved: true,
            source: 'social_content_detail',
            window_label: 'operator-approved current Social Content production review',
          },
        }),
      })

      const data = await res.json()
      if (data.success) {
        setItem(prev => prev ? { ...prev, rag_context: data.rag_context || prev.rag_context } : prev)
        showMsg('success', 'Production asset packet prepared for review')
      } else {
        showMsg('error', data.error || 'Failed to prepare production asset packet')
      }
    } catch {
      showMsg('error', 'Failed to prepare production asset packet')
    } finally {
      setPreparingAssetPacket(false)
    }
  }

  const handlePrepareStageReview = async () => {
    setPreparingStageReview(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/${persistedCurrentGate === 'copy_review' ? 'prepare-copy-review' : 'prepare-stage-review'}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      })
      const data = await res.json()
      if (!res.ok || !data.ok || !data.canonical_href) {
        showMsg('error', data.error || 'Failed to prepare the Decision Queue packet')
        return
      }

      showMsg('success', 'Decision Queue packet prepared for the current internal gate')
      router.push(data.canonical_href)
    } catch {
      showMsg('error', 'Failed to prepare the Decision Queue packet')
    } finally {
      setPreparingStageReview(false)
    }
  }

  const handlePrepareAvatarVideo = async () => {
    if (!confirm('Start the internal HeyGen avatar render for this YouTube draft? This can consume HeyGen credits. It will not upload to YouTube, schedule, create a provider draft, or publish.')) return
    setPreparingAvatarVideo(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/prepare-avatar-video`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          renderApproval: buildVideoRenderApproval(true),
          brollAssetIds: item?.social_video_production?.broll.selectedAssetIds ?? [],
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        showMsg('error', data.error || 'Failed to prepare HeyGen avatar video')
        if (data.social_video_production) {
          setItem(prev => prev ? { ...prev, social_video_production: data.social_video_production } : prev)
        }
        return
      }

      setItem(prev => prev ? {
        ...prev,
        rag_context: data.rag_context || prev.rag_context,
        video_generation_method: 'heygen_avatar',
        social_video_production: data.social_video_production || prev.social_video_production,
      } : prev)
      showMsg('success', 'HeyGen avatar video job created for internal review')
    } catch {
      showMsg('error', 'Failed to prepare HeyGen avatar video')
    } finally {
      setPreparingAvatarVideo(false)
    }
  }

  const handleCreateLinkedInDraft = async () => {
    if (!confirm('Create a LinkedIn-ready draft packet? This queues an internal draft handoff only. It will not publish, schedule, send to LinkedIn, or create a public post.')) return
    setCreatingLinkedInDraft(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/create-linkedin-draft`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          expected_content_updated_at: item?.updated_at,
          privacy_decision_receipt_id: asString(asRecord(item?.rag_context)?.latest_internal_decision_receipt_id),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        showMsg('error', data.blockers?.length ? data.blockers[0] : data.error || 'Failed to create LinkedIn draft')
        return
      }

      setItem(prev => data.item ? { ...prev, ...data.item } : prev)
      showMsg('success', 'LinkedIn draft handoff created')
    } catch {
      showMsg('error', 'Failed to create LinkedIn draft')
    } finally {
      setCreatingLinkedInDraft(false)
    }
  }

  const handleReviewRedaction = async (itemId: string, decision: RedactionReviewDecision) => {
    setReviewingRedactionId(itemId)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch(`/api/admin/social-content/${id}/review-video-redaction`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ item_id: itemId, decision }),
      })

      const data = await res.json()
      if (data.success) {
        setItem(prev => prev ? { ...prev, rag_context: data.rag_context || prev.rag_context } : prev)
        showMsg('success', 'Redaction review updated')
      } else {
        showMsg('error', data.error || 'Failed to update redaction review')
      }
    } catch {
      showMsg('error', 'Failed to update redaction review')
    } finally {
      setReviewingRedactionId(null)
    }
  }

  const handleRegenerateCarousel = async () => {
    if (!item?.carousel_slides) return
    setConvertingFormat(true)
    try {
      const session = await getCurrentSession()
      if (!session) return

      const res = await fetch('/api/admin/social-content/render-carousel', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content_id: id }),
      })

      const data = await res.json()
      if (data.success) {
        setItem(prev => prev ? {
          ...prev,
          carousel_slide_urls: data.carousel_slide_urls,
          carousel_pdf_url: data.carousel_pdf_url,
        } : prev)
        showMsg('success', 'Carousel re-rendered successfully')
      } else {
        showMsg('error', data.error || 'Failed to re-render carousel')
      }
    } catch {
      showMsg('error', 'Failed to re-render carousel')
    } finally {
      setConvertingFormat(false)
    }
  }

  const togglePlatform = (platform: SocialPlatform) => {
    setTargetPlatforms(prev =>
      prev.includes(platform)
        ? prev.filter(p => p !== platform)
        : [...prev, platform]
    )
  }

  if (loading) {
    return <SocialContentDetailLoadingState canonicalHref={recoveryStepHref} />
  }

  if (!item) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <div className="mx-auto w-full max-w-[90rem] space-y-4 px-4 py-6 sm:px-6 lg:px-8">
          <MobileWorkflowSummary
            title="Social content detail"
            currentState="Load blocked"
            owner="Social Content"
            nextAction="Confirm the draft still exists in the canonical queue, then retry the selected approval step."
            waitingOnYou="Yes - confirm draft source"
            blocker={loadError || 'Content not found.'}
            canonicalHref={recoveryStepHref}
            canonicalLabel="Retry selected detail step"
            tone="red"
          />
          <section className="rounded-xl border border-red-500/25 bg-red-950/20 p-4 sm:p-5">
            <p className="text-sm font-semibold text-red-100">Content not found.</p>
            <p className="mt-2 text-sm leading-6 text-red-100/80">
              {loadError || 'The social content detail route did not receive a usable item from the canonical API.'}
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href={backUrl} className="inline-flex items-center rounded-lg border border-gray-700 px-3 py-2 text-sm text-gray-100 transition-colors hover:bg-gray-800">
                Back to Social Content
              </Link>
              <Link href={recoveryStepHref} className="inline-flex items-center rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-red-100 transition-colors hover:bg-red-500/20">
                Retry selected step
              </Link>
            </div>
          </section>
        </div>
      </div>
    )
  }

  const statusCfg = STATUS_CONFIG[item.status] || STATUS_CONFIG.draft
  const hasUnsavedCopyChanges = postText !== (item.post_text || '') || ctaText !== (item.cta_text || '') || ctaUrl !== (item.cta_url || '') || hashtags !== (item.hashtags?.join(', ') || '') || imagePrompt !== (item.image_prompt || '') || voiceoverText !== (item.voiceover_text || '')
  const canReturnCopyToReview = Boolean(item.copy_revision?.has_saved_revision || hasUnsavedCopyChanges)
  const isAcceleratedCampaignReview = isAcceleratedCampaignReviewItem(item)
  const isEditable = (item.status === 'draft' || item.status === 'rejected') && !item.copy_revision?.release_locked && !isAcceleratedCampaignReview
  const enabledPlatformLabels = targetPlatforms
    .map(p => PLATFORMS.find(pl => pl.value === p)?.label || p)
    .join(', ')
  const ragContext = asRecord(item.rag_context)
  const protectedFacebookCalendarDraft = item.platform === 'facebook' && (
    ragContext?.source === 'social_content_calendar_authorization'
    || Object.hasOwn(ragContext ?? {}, 'facebook_evidence_seed_version')
    || Boolean(asString(ragContext?.calendar_item_id))
    || Object.hasOwn(asRecord(ragContext?.calendar_metadata) ?? {}, 'facebook_evidence')
  )
  const facebookSourceProof = asRecord((item as unknown as Record<string, unknown>).facebook_source_proof)
  const facebookSourceVerified = protectedFacebookCalendarDraft
    && facebookSourceProof?.status === 'verified'
    && asString(facebookSourceProof.saved_version) === item.updated_at
    && !hasUnsavedCopyChanges
    && Boolean(asString(facebookSourceProof.source_label) && asString(facebookSourceProof.source_summary))
  const facebookSourcePending = protectedFacebookCalendarDraft
    && facebookSourceProof?.status === 'pending'
    && asString(facebookSourceProof.saved_version) === item.updated_at
  const facebookSourceNextAction = hasUnsavedCopyChanges
    ? 'Save this draft, then recheck its current source evidence.'
    : facebookSourcePending
      ? 'Finish the existing owner authorization and source review before using this draft.'
      : 'Refresh the owner-approved Open Brain source and Facebook research evidence for this saved draft, then reopen its calendar review.'
  const qaFixture = asRecord(ragContext?.qa_fixture)
  const previewFixtureReadOnly = qaFixture?.read_only === true
  const previewFixtureInteractive = qaFixture?.interactive === true
  const isTopicSourceCoveragePreview = asString(qaFixture?.kind) === 'topic_source_coverage_preview'
  const previewFixtureReason = asString(qaFixture?.reason) || 'Preview fixture is read-only.'
  const previewFixtureNextAction = asString(qaFixture?.next_action) || 'Review the evidence, then return to Social Content or the PR handoff.'
  const mobileDecisionReadiness = getSocialContentDecisionReadiness(item)
  const recordedMobileDecision = mobileDecisionReadiness.recorded_decision
  const artifactEvidenceManifest = ragContext?.artifact_evidence_manifest
  const rawMobileDecisionPacket = asRecord(ragContext?.mobile_decision_review)
  const mobileDecisionMode = isBoundSocialContentDecisionRoute({
    review: searchParams.get('review'),
    proposal: searchParams.get('proposal'),
    workItemId: mobileDecisionReadiness.packet?.work_item_id || asString(rawMobileDecisionPacket?.work_item_id),
  })
  const mobileDecisionStep = socialContentGateStep(mobileDecisionReadiness.packet?.current_gate || asString(rawMobileDecisionPacket?.current_gate) || 'copy')
  const isAgentSocialPilot = ragContext?.source === 'agent_ops_social_outreach_goal'
  const agentPilotGoalId = asString(ragContext?.goal_id)
  const agentPilotPacketId = asString(ragContext?.content_packet_id)
  const agentPilotPublishGate = asString(ragContext?.publish_gate)
  const agentPilotVisualBrief = asString(ragContext?.visual_brief)
  const agentPilotProvenance = asStringArray(ragContext?.source_provenance_checklist)
  const agentPilotApprovalChecklist = asStringArray(ragContext?.approval_checklist)
  const agentPilotOpenBrainReferences = asStringArray(ragContext?.open_brain_references)
  const agentPilotCurrentGate = asString(ragContext?.current_gate)
  const agentPilotGateStatus = asString(ragContext?.gate_status)
  const agentPilotChallengerStatus = asString(ragContext?.challenger_status)
  const agentPilotPassToHuman = ragContext?.pass_to_human === true
  const agentPilotRequiredFixes = asStringArray(ragContext?.required_fixes)
  const agentPilotCalibration = asRecord(ragContext?.content_calibration)
  const outlierQaStateParam = searchParams.get('outlierQa')
  const outlierQaState = (
    outlierQaStateParam === 'ready'
    || outlierQaStateParam === 'missing'
    || outlierQaStateParam === 'stale'
    || outlierQaStateParam === 'unauthorized'
  ) ? outlierQaStateParam : null
  const outlierEvidencePacket = outlierQaState
    ? outlierEvidenceCalibrationQaFixture(outlierQaState)
    : agentPilotCalibration?.outlier_evidence_calibration
  const agentPilotReferenceCuration = asRecord(agentPilotCalibration?.reference_curation)
  const isGoldStandardCalibrationReference = agentPilotReferenceCuration?.gold_standard === true || agentPilotCalibration?.gold_standard === true
  const agentPilotCalibrationStatus = asString(agentPilotCalibration?.status)
  const agentPilotLatestRevision = asRecord(agentPilotCalibration?.latest_revision)
  const agentPilotLatestRevisionCreatedAt = asString(agentPilotLatestRevision?.created_at)
  const agentPilotRevisionUnderstanding = asRecord(agentPilotLatestRevision?.shaka_understanding)
  const agentPilotRevisionNotes = asStringArray(agentPilotLatestRevision?.revision_notes)
  const agentPilotRevisionRequest = asString(agentPilotLatestRevision?.operator_request)
  const agentPilotWhatHeard = asString(agentPilotRevisionUnderstanding?.what_i_heard)
  const agentPilotPlannedChanges = asStringArray(agentPilotRevisionUnderstanding?.planned_changes)
  const agentPilotNotChanging = asStringArray(agentPilotRevisionUnderstanding?.not_changing)
  const agentPilotSeparateActions = asStringArray(agentPilotRevisionUnderstanding?.separate_actions)
  const agentPilotQuestionsOrAmbiguity = asStringArray(agentPilotRevisionUnderstanding?.questions_or_ambiguity)
  const hasAgentPilotRevisionReceipt = Boolean(agentPilotLatestRevision)
  const agentPilotPriorPatterns = asRecordArray(agentPilotCalibration?.prior_success_patterns)
  const agentPilotVoicePrinciples = asStringArray(agentPilotCalibration?.voice_principles)
  const agentPilotMissingContextPrompts = asStringArray(agentPilotCalibration?.missing_context_prompts)
  const agentPilotComparisonPrompt = asString(agentPilotCalibration?.comparison_prompt)
  const agentPilotOperatorFeedback = asRecord(agentPilotCalibration?.operator_feedback)
  const agentPilotFeedbackUpdatedAt = asString(agentPilotOperatorFeedback?.updated_at)
  const agentPilotTopicTriggerPacket = asRecord(agentPilotCalibration?.topic_trigger_packet)
  const agentPilotTopicTriggerStatus = asString(agentPilotTopicTriggerPacket?.status)
  const agentPilotTopicTriggerGeneratedAt = asString(agentPilotTopicTriggerPacket?.generated_at)
  const agentPilotTopicTriggerCandidates = asRecordArray(agentPilotTopicTriggerPacket?.candidates)
  const agentPilotTopicTriggerCounts = asRecord(agentPilotTopicTriggerPacket?.source_counts)
  const agentPilotTopicCoverageReport = asRecord(agentPilotTopicTriggerPacket?.coverage_report)
  const activeTopicCoverageReport = topicBacklogCoverageReport ?? agentPilotTopicCoverageReport
  const topicCoverageProducts = asRecordArray(activeTopicCoverageReport?.products)
  const topicCoverageSourceCollections = asRecordArray(activeTopicCoverageReport?.source_collections)
  const topicCoverageBlockers = asStringArray(activeTopicCoverageReport?.blockers)
  const topicCoverageReady = activeTopicCoverageReport?.status === 'ready'
  const displayedTopicBacklogItems = topicBacklogItems.length > 0
    ? topicBacklogItems
    : agentPilotTopicTriggerCandidates
  const usingDraftTopicFallback = topicBacklogItems.length === 0 && agentPilotTopicTriggerCandidates.length > 0
  const productionAssets = getProductionAssets(ragContext)
  const reviewProjection = socialContentReviewProjection(item.platform)
  const instagramPreflightPacket = asRecord(ragContext?.instagram_carousel_preflight) ?? {}
  const instagramCarouselPreflight = isInstagramCarouselCaptureLocked(item) ? projectInstagramCarouselPreflight({
    routes: productionAssets?.app_screenshot_carousel.routes ?? [],
    bindings: instagramPreflightPacket.bindings,
    postText: postText,
    sourceCommit: asString(instagramPreflightPacket.source_commit),
    captureVersion: asString(instagramPreflightPacket.capture_version),
  }) : null
  const redactionGate = getVideoRedactionGate(productionAssets)
  const socialVideoProduction = item.social_video_production
  const isYouTubeTarget = item.platform === 'youtube' || targetPlatforms.includes('youtube')
  const channelVideoPacket = getChannelVideoPacket(item)
  const campaignReviewPacket = getSocialCampaignReviewPacket(item.id, { ...ragContext, script_template_content_version: item.updated_at })
  const youtubePackagingTarget: YouTubePackagingTarget | null = channelVideoPacket
    ? channelVideoPacket.channelLabel === 'YouTube Shorts' ? 'youtube_shorts' : 'youtube'
    : null
  const youtubePackagingEvidence = youtubePackagingTarget
    ? validateYouTubePackagingEvidence(artifactEvidenceManifest, item.updated_at, youtubePackagingTarget)
    : null
  const channelExperimentReview = getChannelExperimentSocialReview(item)
  const socialVideoReviewPackage = asRecord(ragContext?.social_video_review_package) as SocialVideoReviewPackage | null
  const heygenLongFormRecipe = asRecord(ragContext?.heygen_long_form_production_recipe) as HeyGenLongFormProductionRecipe | null
  const socialVideoReviewSourceReceiptIds = asStringArray(ragContext?.social_video_review_source_receipt_ids)
  const socialVideoReviewRightsReceiptIds = asStringArray(ragContext?.social_video_review_rights_receipt_ids)
  const persistedCurrentGate = asString(ragContext?.current_gate)
  const hasCurrentStageDecisionPacket = Boolean(
    mobileDecisionReadiness.packet
    && mobileDecisionReadiness.packet.current_gate === persistedCurrentGate
    && mobileDecisionReadiness.packet.content_updated_at === item.updated_at
    && mobileDecisionReadiness.ready,
  )
  const canPrepareCurrentStageReview = (['visual_review', 'asset_packet', 'privacy'].includes(persistedCurrentGate)
    || (persistedCurrentGate === 'copy_review' && !rawMobileDecisionPacket))
    && !hasCurrentStageDecisionPacket
  const persistedCurrentGateStep = isSocialContentCanonicalGate(persistedCurrentGate)
    ? socialContentGateStep(persistedCurrentGate)
    : null
  const calendarPreparation = item.calendar_preparation ?? null
  const acceleratedCampaignReview = projectAcceleratedCampaignReview({ ...item, has_unsaved_changes: hasUnsavedCopyChanges })
  const calendarPreparationReady = calendarPreparation?.state === 'ready'
  const copyFieldLabel = readOnlySocialVisualBacklogQaFixture ? 'Saved YouTube copy (withheld)' : channelExperimentReview ? 'YouTube Experiment Outline' : channelVideoPacket || campaignReviewPacket?.channel === 'youtube' ? 'Video Script' : 'Post Text'
  const copyLengthGuidance = readOnlySocialVisualBacklogQaFixture
    ? 'Approved copy text is withheld from this local review fixture.'
    : channelVideoPacket
    ? `${channelVideoPacket.channelLabel} review: confirm the full spoken script against the bound duration and receipt version`
    : campaignReviewPacket?.channel === 'youtube'
      ? 'YouTube packaging review: confirm the source-bound hook, storyboard, conclusion, and spoken CTA; final generation remains blocked until every evidence gate passes'
    : channelExperimentReview
      ? 'YouTube experiment review: assess the opening hook and episode outline against the linked evidence and product-proof requirements'
    : reviewProjection.lengthGuidance
  const agentifiedVisualQaPacket = getAgentifiedVisualStrategyQaBySocialContentId(item.id)
  const agentifiedVisualQaReady = Boolean(agentifiedVisualQaPacket?.allQaPassed)
  const agentifiedVisualPrivacyReady = Boolean(agentifiedVisualQaPacket?.privacyRightsFinding?.result === 'pass')
  const platformSubmissionGate = getPlatformSubmissionGate(ragContext)
  const sectionGateReviews = asRecord(ragContext?.section_gate_reviews) ?? {}
  const getSectionGateReview = (gateKey: SectionGateKey) => asRecord(sectionGateReviews[gateKey])
  const getExplicitSectionGateState = (gateKey: SectionGateKey, fallback: GateState): GateState => {
    const status = asString(getSectionGateReview(gateKey)?.status)
    if (status === 'approved') return 'approved'
    if (status === 'rejected') return 'rejected'
    return fallback
  }
  const productionAssetSteps = productionAssets ? [
    { label: 'References', value: `${productionAssets.references.open_brain.length + productionAssets.references.public_sources.length} refs` },
    { label: 'Chronicle evidence', value: `${productionAssets.chronicle_evidence.proposals.length} proposals` },
    { label: 'Framework illustration', value: productionAssets.illustration.status.replace(/_/g, ' ') },
    { label: 'App screenshot carousel', value: `${productionAssets.app_screenshot_carousel.routes.length} routes` },
    { label: 'B-roll', value: `${productionAssets.broll.assets.length} assets` },
    { label: 'Video script', value: productionAssets.video_script.status.replace(/_/g, ' ') },
    { label: 'Privacy/redaction review', value: redactionGate.ready ? 'ready' : `${redactionGate.unresolvedItems.length} unresolved` },
    { label: 'Visual QA', value: productionAssets.visual_qa.status.replace(/_/g, ' ') },
  ] : agentifiedVisualQaPacket ? [
    { label: 'Owner', value: agentifiedVisualQaPacket.ownerDisplayName },
    { label: 'Recommended form', value: agentifiedVisualQaPacket.selectedForm },
    { label: 'Candidate files', value: `${agentifiedVisualQaPacket.candidatePaths.length} ready` },
    { label: 'QA gates', value: `${agentifiedVisualQaPacket.qaFindings.length} passed` },
    { label: 'Privacy/rights', value: agentifiedVisualPrivacyReady ? 'passed' : 'needs review' },
    { label: 'Alt text', value: agentifiedVisualQaPacket.altText ? 'ready' : 'missing' },
    { label: 'Packet date', value: agentifiedVisualQaPacket.reportDate },
    { label: 'Publication boundary', value: 'not authorized' },
  ] : []
  const selectedComparisonReferences = calibrationLibraryReferences
    .filter((reference) => selectedComparisonReferenceIds.includes(reference.id))
  const selectedGoldComparisonCount = selectedComparisonReferences
    .filter((reference) => reference.curation_status === 'gold_standard')
    .length
  const currentDraftComparisonExcerpt = (postText || item?.post_text || '')
    .trim()
    .split(/\n{2,}/)[0]
    ?.slice(0, 360)
    || 'No draft text available yet.'
  const hasCalibrationSuccessExampleInput = calibrationFeedback.success_examples
    .some((example) => (
      example.source_label.trim()
      || example.post_excerpt.trim()
      || example.engagement_signal.trim()
      || example.why_it_worked.trim()
    ))
  const hasCalibrationFeedbackInput = hasCalibrationSuccessExampleInput
    || selectedComparisonReferences.length > 0
    || calibrationFeedback.triggering_event.trim().length > 0
    || calibrationFeedback.prior_post_excerpt.trim().length > 0
    || calibrationFeedback.engagement_signal.trim().length > 0
    || calibrationFeedback.audience_context.trim().length > 0
    || calibrationFeedback.revision_request.trim().length > 0
    || calibrationFeedback.claim_boundaries.trim().length > 0
  const hasAgentPilotCalibrationGuidance = agentPilotPriorPatterns.length > 0
    || agentPilotVoicePrinciples.length > 0
    || agentPilotMissingContextPrompts.length > 0
    || Boolean(agentPilotComparisonPrompt)
  const engagement = asRecord(ragContext?.engagement)
  const engagementLatest = asRecord(engagement?.latest)
  const engagementScore = typeof engagement?.latest_score === 'number' ? engagement.latest_score : null
  const engagementRecommendationLabel = asString(engagement?.recommendation_label)
  const engagementTheme = asString(engagement?.mapped_theme)
  const engagementCapturedAt = asString(engagementLatest?.capturedAt)
  const engagementComments = typeof engagementLatest?.comments === 'number' ? engagementLatest.comments : 0
  const engagementShares = (typeof engagementLatest?.shares === 'number' ? engagementLatest.shares : 0) + (typeof engagementLatest?.reposts === 'number' ? engagementLatest.reposts : 0)
  const engagementReactions = typeof engagementLatest?.reactions === 'number'
    ? engagementLatest.reactions
    : typeof engagementLatest?.likes === 'number'
      ? engagementLatest.likes
      : 0
  const isDraftOnlyPilot = isDraftOnlyReviewContext(ragContext)
  const campaignJitBlocksApproval = campaignReviewPacket?.kind === 'linkedin_visual'
    && campaignReviewPacket.jit?.status === 'blocked_stale_jit'
  const canMarkGoldStandardCalibrationReference = isAgentSocialPilot
    && ['approved', 'published'].includes(item.status)
    && (item.platform === 'linkedin' || targetPlatforms.includes('linkedin'))
    && Boolean(item.post_text?.trim())
  const canApproveAgentPilot = !isAgentSocialPilot || agentPilotPassToHuman
  const videoPrivacyBlocked = Boolean(productionAssets && !redactionGate.ready)
  const acronymClarityIssues = getAcronymClarityIssues([postText, ctaText].filter(Boolean).join('\n'))
  const copyHasBlockingAcronymIssues = !channelExperimentReview && acronymClarityIssues.some((issue) => issue.status === 'needs_expansion')
  const copyQualityGate = validateSocialContentFinalCopyQuality({
    ...item,
    post_text: postText,
    cta_text: ctaText || null,
    voiceover_text: voiceoverText || null,
  })
  const copyHasPromptLeakage = copyQualityGate.status === 'blocked'
  const practitionerQualityGate = validatePractitionerContentQuality({
    ...item,
    post_text: postText,
    cta_text: ctaText || null,
    voiceover_text: voiceoverText || null,
  })
  const practitionerQualityBlocksReview = !channelExperimentReview && !isAcceleratedCampaignReview && practitionerQualityGate.status === 'blocked'
  const copyGateRejected = item.status === 'rejected'
    || agentPilotCalibrationStatus === 'revision_requested'
    || Boolean(asRecord(agentPilotCalibration?.approval_rejection))
  const copyQualityBlocksReview = !channelExperimentReview && copyHasPromptLeakage && !copyGateRejected
  const canApproveCurrentDraft = !item.copy_revision?.release_locked
    && !scheduledFor
    && !isAcceleratedCampaignReview
    && canApproveAgentPilot
    && !copyHasBlockingAcronymIssues
    && !copyQualityBlocksReview
    && !practitionerQualityBlocksReview
    && !campaignJitBlocksApproval
  const approveBlockedTitle = videoPrivacyBlocked
    ? 'Video privacy review required before publish readiness'
    : scheduledFor
      ? 'A planned date is already attached. Review the current release gate before approving copy.'
    : isAcceleratedCampaignReview
      ? 'Campaign review is read-only while activation and external execution remain locked'
    : campaignJitBlocksApproval
      ? 'Refresh the expired JIT evidence and bind it to this copy version before approval'
    : copyQualityBlocksReview
      ? 'Final copy quality gate found internal or production-note leakage'
    : practitionerQualityBlocksReview
      ? practitionerQualityGate.summary
    : copyHasBlockingAcronymIssues
      ? 'Write out known acronyms before approval'
      : canApproveAgentPilot
        ? undefined
        : 'Research/context evidence and challenger QA must pass before approval'
  const canRequestCopyRevision = !item.copy_revision?.release_locked && (isAgentSocialPilot || isDraftOnlyPilot) && (item.status === 'approved' || item.status === 'draft')
  const copyRevisionIsApprovalRollback = item.status === 'approved'
  const copyRevisionDetailsOpen = copyRevisionAction !== null
  const copyFeedbackDetailsOpen = item.status !== 'rejected' && (copyRevisionDetailsOpen || copyRejecting)
  const copyRevisionHasContext = Boolean(copyRevisionRequest.trim() || calibrationFeedback.triggering_event.trim())
  const copyRevisionGenerateButtonLabel = copyRevisionAction === 'generate' && !copyRevisionHasContext
    ? 'Add Feedback'
    : 'Request Revision'
  const copyRevisionActionButtons = canRequestCopyRevision && (copyRejecting || !isEditable) ? (
    <div className="flex w-full flex-col gap-2 sm:w-48">
      <button
        type="button"
        onClick={() => {
          if (copyRejecting) {
            void handleReject({ withCopyFeedback: true })
            return
          }
          handleCopyRevisionAction('generate')
        }}
        disabled={copyRejecting
          ? saving || !copyRevisionRequest.trim()
          : requestingCopyRevision || (copyRevisionAction === 'generate' && !copyRevisionHasContext)}
        className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-48 ${
          copyRevisionAction === 'generate'
            ? 'bg-amber-300 text-slate-950'
            : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
        }`}
      >
        {requestingCopyRevision ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
        {copyRevisionGenerateButtonLabel}
      </button>
      {copyRejecting && (
        <p className="text-xs leading-5 text-emerald-50/75">
          Add feedback and choose Request Revision for Shaka, or choose Reject again to reject without comments.
        </p>
      )}
    </div>
  ) : null
  const copyRevisionFeedbackFields = copyFeedbackDetailsOpen ? (
    <div className="mt-3 rounded-lg border border-amber-500/25 bg-gray-950/35 p-3">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={handleCancelCopyRevision}
          disabled={requestingCopyRevision}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-700 px-2.5 py-1.5 text-xs font-semibold text-gray-300 transition-colors hover:border-gray-600 hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <X className="h-3.5 w-3.5" />
          Cancel feedback
        </button>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <label className="block text-xs font-medium uppercase tracking-[0.12em] text-amber-100/80">
          Triggering event or recent proof
          <textarea
            value={calibrationFeedback.triggering_event}
            onChange={(event) => updateCalibrationFeedback('triggering_event', event.target.value)}
            rows={3}
            className="mt-2 w-full rounded-lg border border-amber-500/25 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-100 placeholder:text-gray-500"
            placeholder="Recent meeting, shipped feature, client-safe project, or completed build that gives this post a reason to exist."
          />
        </label>
        <label className="block text-xs font-medium uppercase tracking-[0.12em] text-amber-100/80">
          Revision feedback for Shaka
          <textarea
            value={copyRevisionRequest}
            onChange={(event) => {
              setCopyRevisionRequest(event.target.value)
              updateCalibrationFeedback('revision_request', event.target.value)
            }}
            rows={3}
            className="mt-2 w-full rounded-lg border border-amber-500/25 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-100 placeholder:text-gray-500"
            placeholder="Optional: what should change before this can be approved?"
          />
        </label>
      </div>
    </div>
  ) : null
  const canEditVisualProduction = isEditable || (item.status === 'approved' && (isDraftOnlyPilot || isYouTubeTarget))
  const visualProductionUnlocked = canEditVisualProduction && isDraftOnlyPilot
  const deterministicVisualRender = deterministicVisualRenderOverride ?? item.deterministic_visual_render ?? null
  const deterministicVisualReceipt = asRecord(deterministicVisualRender?.receipt)
  const deterministicProviderReceipt = asRecord(deterministicVisualReceipt?.provider_receipt)
  const deterministicVisualInputs = deterministicVisualRender?.inputs ?? null
  const deterministicVisualLineage = deterministicVisualInputs?.field_lineage ?? []
  const selectedVisualLineage = deterministicVisualLineage.find((entry) => entry.id === selectedVisualLineageId)
    || deterministicVisualLineage[0]
    || null
  const visualLineageNumberById = new Map(
    deterministicVisualLineage.map((entry, index) => [entry.id, index + 1]),
  )
  const traceHotspots = [
    { id: 'headline', className: 'left-[32%] top-[22%]' },
    { id: 'evidence.0', className: 'left-[74%] top-[23%]' },
    { id: 'node.constraint.body', className: 'left-[20%] top-[68%]' },
    { id: 'node.decision.body', className: 'left-[50%] top-[68%]' },
    { id: 'node.result.body', className: 'left-[81%] top-[68%]' },
  ].filter((hotspot) => deterministicVisualLineage.some((entry) => entry.id === hotspot.id))
  const selectedVisualSourceHref = selectedVisualLineage?.source_type === 'approved_social_content_research_packet'
    && selectedVisualLineage.source_id
    ? `/admin/agents/content-intelligence?section=research&packet=${encodeURIComponent(selectedVisualLineage.source_id)}`
    : null
  const hasDeterministicVisualContract = Boolean(asString(asRecord(asRecord(ragContext?.practitioner_content_quality)?.deterministic_visual)?.system_version))
  const hasApprovedReviewContract = Boolean(deterministicVisualRender?.review_contract)
  const isDarkCastleCorrectionCandidate = id === DARK_CASTLE_VISUAL_QA_ID && deterministicVisualRender?.review_contract?.copy_approval_state === 'pending_human_qa'
  const needsBacklogVisualRecovery = needsSavedCopyVisualRecovery(item)
  const requiresDeterministicVisualContract = id === DARK_CASTLE_SOCIAL_CONTENT_ID || id === DARK_CASTLE_VISUAL_QA_ID || hasDeterministicVisualContract || hasApprovedReviewContract || needsBacklogVisualRecovery
  const frameworkApplication = asRecord(asRecord(ragContext?.practitioner_content_quality)?.framework_application)
  const selectedContentFramework = asRecord(frameworkApplication?.selected_framework)
  const contentFrameworkType = asString(selectedContentFramework?.framework_type)
    || asString(asRecord(item.hormozi_framework)?.framework_type)
  const contentFrameworkStatus = asString(frameworkApplication?.status)
  const persistedVisualFormat: 'framework' | 'carousel' = item.content_format === 'carousel' ? 'carousel' : 'framework'
  const allowedDeterministicVisualTypes = deterministicVisualAllowedTypes(deterministicVisualTemplate)
  const deterministicVisualRecipeIssue = hasDeterministicVisualContract
    ? deterministicVisualRecipeCombinationIssue({
        template: deterministicVisualTemplate || undefined,
        visual_type: frameworkVisualType || undefined,
        aspect_ratio: deterministicVisualAspectRatio || undefined,
      })
    : null
  const hasUnsavedVisualConfiguration = hasDeterministicVisualContract && (
    frameworkVisualType !== (deterministicVisualInputs?.selected_visual_type || item.framework_visual_type || '')
    || deterministicVisualTemplate !== (deterministicVisualInputs?.template_id || '')
    || deterministicVisualAspectRatio !== (deterministicVisualInputs?.aspect_ratio || '')
  )
  const visualFormatDirty = selectedVisualFormat !== persistedVisualFormat
  const deterministicVisualOperatorState = hasApprovedReviewContract && deterministicVisualRender?.state !== 'current'
    ? 'blocked'
    : visualFormatDirty || hasUnsavedVisualConfiguration
    ? 'dirty'
    : deterministicVisualRender?.state === 'current'
      ? 'rendered_current'
      : deterministicVisualRender?.code === 'asset_stale'
        ? 'rendered_stale'
        : deterministicVisualRender?.state === 'ready' && deterministicVisualRenderOverride?.state === 'ready'
          ? 'rebuilt'
          : deterministicVisualRender?.state === 'ready'
            ? 'initial'
            : 'blocked'
  const deterministicVisualPrimaryAction = deterministicVisualOperatorState === 'dirty'
    ? 'Save changes and rebuild candidate'
    : deterministicVisualOperatorState === 'rebuilt' || deterministicVisualOperatorState === 'rendered_stale'
      ? 'Render updated visual'
      : deterministicVisualOperatorState === 'rendered_current'
        ? isDarkCastleCorrectionCandidate ? 'Corrected candidate bound' : hasApprovedReviewContract ? 'Approved composition bound' : 'Render again'
        : deterministicVisualOperatorState === 'initial'
          ? 'Render review visual'
          : 'Render unavailable'
  const deterministicVisualStatusLabel = deterministicVisualOperatorState === 'dirty'
    ? 'Changes not saved'
    : deterministicVisualOperatorState === 'rebuilt'
      ? 'Candidate rebuilt'
      : deterministicVisualOperatorState === 'rendered_current'
        ? isDarkCastleCorrectionCandidate ? 'Current review candidate' : 'Current asset'
        : deterministicVisualOperatorState === 'rendered_stale'
          ? 'Rendered asset stale'
          : deterministicVisualOperatorState === 'initial'
            ? 'Ready to render'
            : 'Render blocked'
  const deterministicVisualStatusSummary = deterministicVisualOperatorState === 'dirty'
    ? 'Save the visible recipe to rebuild its version-bound candidate. The prior asset cannot be approved for these changes.'
    : deterministicVisualOperatorState === 'rebuilt'
      ? 'The saved recipe and rebuilt candidate match. Render the updated visual for review.'
      : deterministicVisualOperatorState === 'rendered_current'
        ? isDarkCastleCorrectionCandidate ? 'The corrected image matches this proposed copy, public captures, and exact PNG hash. Copy and visual approval remain pending.' : hasApprovedReviewContract ? 'The approved gameplay composition matches this copy, evidence fingerprint, source captures, and exact PNG hash.' : 'This asset matches the approved copy, saved recipe, and current candidate.'
        : deterministicVisualOperatorState === 'rendered_stale'
          ? 'The saved recipe is current, but the rendered asset is stale. Render the updated visual before deciding.'
          : deterministicVisualOperatorState === 'initial'
            ? 'The saved recipe is valid and its candidate is ready for the first review render.'
            : deterministicVisualRender?.summary || 'Deterministic render readiness is unavailable.'
  const isCarouselFormat = selectedVisualFormat === 'carousel'
  const isSingleImageFormat = !isCarouselFormat
  const carouselSlideUrls = item.carousel_slide_urls?.length
    ? item.carousel_slide_urls
    : isCarouselFormat
      ? agentifiedVisualQaPacket?.candidateUrls ?? []
      : []
  const visualPreviewImageUrl = versionAssetUrl(
    isSingleImageFormat
      ? requiresDeterministicVisualContract
        ? hasDeterministicVisualContract ? item.image_url || '' : deterministicVisualRender?.state === 'current' ? item.image_url || '' : ''
        : campaignReviewPacket?.kind === 'linkedin_visual'
          ? campaignReviewPacket.visual.publicPath
          : item.image_url || agentifiedVisualQaPacket?.primaryCandidateUrl || ''
      : '',
    item.updated_at,
  )
  const visualPreviewAlt = campaignReviewPacket?.kind === 'linkedin_visual'
    ? campaignReviewPacket.visual.alt
    : isDarkCastleCorrectionCandidate
    ? 'Corrected Dark Castle review candidate: Explore, Try vs computer, and move guidance after Black plays e5'
    : item.image_url
    ? 'Deterministic AmaduTown review asset'
    : agentifiedVisualQaPacket?.altText || 'Amina visual QA candidate'
  const carouselActionLabel = persistedVisualFormat === 'carousel'
    ? 'Rebuild App Screenshot Carousel'
    : 'Switch to App Screenshot Carousel'
  const approveActionLabel = isDraftOnlyPilot ? 'Approve Draft' : 'Approve copy'
  const copyGateRawState: GateState = copyQualityBlocksReview
    ? 'blocked'
    : isDurableCopyApprovedStatus(item.status)
      ? 'approved'
      : copyGateRejected
        ? 'rejected'
        : isEditable
          ? 'in_review'
          : gateStateFromRawStatus(item.status)
  const contextSourcePacketPath = protectedFacebookCalendarDraft ? '' : (asString(ragContext?.launch_packet_path)
    || asString(ragContext?.source_packet_path)
    || asString(ragContext?.source_packet)
    || asString(ragContext?.approved_packet_path))
  const contextSourceLineage = protectedFacebookCalendarDraft ? [] : asStringArray(ragContext?.source_lineage)
  const contextProvenanceEntries = Array.from(new Set([
    ...(protectedFacebookCalendarDraft ? [] : agentPilotProvenance),
    ...contextSourceLineage,
  ]))
  const contextSourceRecorded = protectedFacebookCalendarDraft ? facebookSourceVerified : Boolean(
    (readOnlySocialVisualBacklogQaFixture && previewFixtureReadOnly && qaFixture?.source_context_present === true && qaFixture?.saved_copy_approved === true && item.status === 'approved')
    || contextSourcePacketPath
    || agentPilotPacketId
    || agentPilotGoalId
    || agentPilotProvenance.length
    || channelVideoPacket?.sourceIds.length
    || asString(ragContext?.launch_draft_asset_id)
    || asString(ragContext?.calendar_item_id)
    || contextSourceLineage.length
  )
  const contextCalibrationRecorded = Boolean(
    agentPilotCalibration
    || asString(ragContext?.campaign_name)
    || asString(ragContext?.channel)
    || asString(ragContext?.platform)
    || targetPlatforms.length
    || channelVideoPacket?.channelPacketIds.length
  )
  const contextClaimsRecorded = Boolean(
    agentPilotApprovalChecklist.length
    || agentPilotRequiredFixes.length
    || agentPilotChallengerStatus
    || asString(ragContext?.approval_boundary)
    || channelVideoPacket?.claims.length
  )
  const contextRecorded = contextSourceRecorded && (contextCalibrationRecorded || contextClaimsRecorded || agentPilotPassToHuman)
  const contextMissingAfterCopyApproval = copyGateRawState === 'approved' && !contextRecorded
  const contextSourceState: GateState = protectedFacebookCalendarDraft && !facebookSourceVerified
    ? facebookSourcePending ? 'pending' : 'blocked'
    : contextSourceRecorded
    ? 'approved'
    : contextMissingAfterCopyApproval
      ? 'blocked'
      : 'pending'
  const contextCalibrationState: GateState = contextCalibrationRecorded || contextRecorded
    ? 'approved'
    : contextMissingAfterCopyApproval
      ? 'blocked'
      : 'pending'
  const contextClaimState: GateState = contextClaimsRecorded || contextRecorded
    ? 'approved'
    : contextMissingAfterCopyApproval
      ? 'blocked'
      : 'pending'
  const challengerGateState: GateState = gateStateFromRawStatus(agentPilotChallengerStatus)
  const supportingContextDetails: Array<{ label: string; state: GateState }> = [
    { label: 'Source basis', state: contextSourceState },
    { label: 'Audience and voice', state: contextCalibrationState },
    { label: 'Claims and constraints', state: contextClaimState },
    { label: 'Amina challenger', state: challengerGateState },
  ]
  const supportingContextGateState: GateState = supportingContextDetails.some((gate) => gate.state === 'blocked')
    ? 'blocked'
    : supportingContextDetails.every((gate) => gate.state === 'approved')
      ? 'approved'
      : supportingContextDetails.some((gate) => gate.state === 'in_review')
        ? 'in_review'
        : 'pending'
  const approvedChannelVideoPacket = Boolean(
    channelVideoPacket
    && asString(channelVideoPacket.packet.status) === 'human_qa_approved'
  )
  const visualAssetReady = !visualFormatDirty && !hasUnsavedVisualConfiguration && (approvedChannelVideoPacket || (isCarouselFormat
    ? Boolean(carouselSlideUrls.length)
    : requiresDeterministicVisualContract
      ? deterministicVisualRender?.state === 'current'
      : Boolean(visualPreviewImageUrl)))
  const receiptBackedVisualApproval = !visualFormatDirty && !hasUnsavedVisualConfiguration
    && hasReceiptBackedLinkedInVisualApproval(item)
  const visualAssetsBaseGateState: GateState = approvedChannelVideoPacket ? 'approved' : visualAssetReady ? 'in_review' : 'pending'
  const visualAssetsGateState: GateState = visualFormatDirty || hasUnsavedVisualConfiguration
    ? 'pending'
    : receiptBackedVisualApproval
      ? 'approved'
    : getExplicitSectionGateState('visual_assets', visualAssetsBaseGateState)
  const visualAssetsRejected = visualAssetsGateState === 'rejected'
  const deterministicVisualPrimaryDisabledReason = visualAssetsRejected
    ? 'Visuals were rejected. Resolve the rejection before rebuilding or rendering.'
    : hasApprovedReviewContract
      ? deterministicVisualRender?.state === 'current'
        ? isDarkCastleCorrectionCandidate ? 'This corrected candidate is review-only. Copy and visual approval remain pending; no provider render or external action is available.' : 'This approved composition is review-only. No provider render or external action is available.'
        : deterministicVisualRender?.recovery_action || 'Reconcile the approved visual binding before this gate can advance.'
    : deterministicVisualRecipeIssue
      ? deterministicVisualRecipeIssue
      : deterministicVisualOperatorState === 'blocked'
        ? deterministicVisualRender?.recovery_action || 'Reload deterministic render readiness.'
        : null
  const deterministicVisualPrimaryDisabled = renderingDeterministicVisual
    || savingVisualConfiguration
    || visualAssetsRejected
    || hasApprovedReviewContract
    || Boolean(deterministicVisualRecipeIssue)
    || deterministicVisualOperatorState === 'blocked'
    || (
      deterministicVisualOperatorState !== 'dirty'
      && deterministicVisualOperatorState !== 'rendered_current'
      && !deterministicVisualRender?.can_render
    )
  const assetPacketBaseGateState: GateState = channelVideoPacket && !youtubePackagingEvidence?.ready
    ? 'blocked'
    : productionAssets || agentifiedVisualQaPacket || channelVideoPacket ? 'in_review' : 'pending'
  const assetPacketGateState: GateState = channelVideoPacket && !youtubePackagingEvidence?.ready
    ? 'blocked'
    : getExplicitSectionGateState('asset_packet', assetPacketBaseGateState)
  const assetPacketRejected = assetPacketGateState === 'rejected'
  const privacyBaseGateState: GateState = productionAssets
    ? (redactionGate.ready ? 'in_review' : 'blocked')
    : agentifiedVisualQaPacket
      ? (agentifiedVisualPrivacyReady ? 'in_review' : 'blocked')
      : 'pending'
  const privacyGateState: GateState = getExplicitSectionGateState('privacy', privacyBaseGateState)
  const privacyRejected = privacyGateState === 'rejected'
  const assetPacketReady = receiptBackedVisualApproval || Boolean(productionAssets || agentifiedVisualQaPacket || channelVideoPacket)
    && (!channelVideoPacket || youtubePackagingEvidence?.ready === true)
  const channelVideoPrivacyReceipt = asRecord(asRecord(channelVideoPacket?.receipts)?.privacy)
  const channelVideoPrivacyReady = asString(channelVideoPrivacyReceipt?.status) === 'passed'
  const visualPrivacyReady = receiptBackedVisualApproval || (productionAssets ? redactionGate.ready : channelVideoPacket ? channelVideoPrivacyReady : agentifiedVisualPrivacyReady)
  const linkedinDraftHandoff = asRecord(ragContext?.linkedin_draft_handoff)
  const linkedinDraftWorkItem = asRecord(linkedinDraftHandoff?.work_item) ?? {}
  const linkedinDraftLineage = asRecord(linkedinDraftHandoff?.canonical_decision_lineage)
  const receiptBackedLinkedInReview = !isDraftOnlyPilot
    && (asString(ragContext?.current_gate) === 'platform_submission'
      || asString(linkedinDraftHandoff?.version) === 'linkedin_draft_handoff_v2')
    && (item.platform === 'linkedin' || targetPlatforms.includes('linkedin'))
  const showsLinkedInDraftHandoff = isDraftOnlyPilot || receiptBackedLinkedInReview || asString(linkedinDraftHandoff?.version) === 'linkedin_draft_handoff_v2'
  const decisionPacket = mobileDecisionReadiness.packet
  const decisionCandidate = asRecord(decisionPacket?.candidate_projection)
  const storedCandidate = asRecord(ragContext?.copy_review_candidate_projection)
  const approvedVisualHash = asString(ragContext?.approved_visual_sha256)
  const visualReceipt = asRecord(asRecord(rawMobileDecisionPacket?.receipts)?.visual)
  const submissionGateStatus = asString(asRecord(ragContext?.platform_submission_gate)?.status)
  const receiptBackedBlockers = receiptBackedLinkedInReview ? [
    item.status !== 'approved' ? 'Approved copy is required for this exact Social Content version.' : '',
    item.platform !== 'linkedin' ? 'This record must be a LinkedIn item.' : '',
    asString(ragContext?.current_gate) !== 'platform_submission'
      ? 'The canonical lifecycle has not reached the platform handoff gate.' : '',
    asString(ragContext?.latest_internal_decision_command) !== 'approve_privacy'
      || asString(ragContext?.latest_internal_decision) !== 'approve'
      ? 'The canonical privacy approval is missing or out of order.' : '',
    !recordedMobileDecision
      || recordedMobileDecision.decision !== 'approve'
      || recordedMobileDecision.next_gate !== 'platform_submission'
      || recordedMobileDecision.receipt_id !== asString(ragContext?.latest_internal_decision_receipt_id)
      || decisionPacket?.current_gate !== 'privacy'
      || decisionPacket?.next_gate !== 'platform_submission'
      ? 'The exact immutable privacy decision receipt is missing, stale, or mismatched.' : '',
    !decisionCandidate || !storedCandidate
      || canonicalJson(decisionCandidate) !== canonicalJson(storedCandidate)
      || asString(decisionCandidate.post_text) !== asString(item.post_text)
      || asString(decisionCandidate.cta_text) !== asString(item.cta_text)
      || asString(decisionCandidate.cta_url) !== asString(item.cta_url)
      ? 'The approved candidate projection does not match the current copy.' : '',
    !/^sha256:[a-f0-9]{64}$/.test(approvedVisualHash)
      || asString(decisionCandidate?.visual_sha256) !== approvedVisualHash
      || asString(decisionCandidate?.image_url) !== asString(item.image_url)
      || asString(visualReceipt?.status) !== 'approved'
      || (visualReceipt?.asset_path != null && asString(visualReceipt.asset_path) !== asString(item.image_url))
      || !(asString(visualReceipt?.asset_sha256) === approvedVisualHash
        || asString(visualReceipt?.receipt_id).endsWith(approvedVisualHash))
      ? 'The approved visual receipt does not match the current asset and SHA-256.' : '',
    item.scheduled_for || item.published_at || item.platform_post_id || item.publishes?.length
      || ['approved', 'submitting', 'partially_submitted', 'submitted', 'published', 'uncertain', 'ambiguous'].includes(submissionGateStatus)
      || (linkedinDraftHandoff && linkedinDraftHandoff.external_account_draft_created !== false)
      ? 'Existing provider or publication evidence requires reconciliation.' : '',
  ].filter((blocker): blocker is string => Boolean(blocker)) : []
  const legacyLinkedInDraftBlockers = [
    !isDurableCopyApprovedStatus(item.status) ? 'Copy must be approved first.' : '',
    !visualAssetReady ? 'Choose and generate a visual asset first.' : '',
    visualAssetsGateState !== 'approved' ? 'Approve the visual assets section first.' : '',
    !assetPacketReady ? 'Prepare the asset packet first.' : '',
    assetPacketReady && assetPacketGateState !== 'approved' ? 'Approve the asset packet section first.' : '',
    assetPacketReady && !visualPrivacyReady ? redactionGate.message || 'Resolve privacy and rights review first.' : '',
    assetPacketReady && visualPrivacyReady && privacyGateState !== 'approved' ? 'Approve the privacy review section first.' : '',
  ].filter(Boolean)
  const linkedinDraftBlockers = receiptBackedLinkedInReview ? receiptBackedBlockers : legacyLinkedInDraftBlockers
  const linkedinDraftBaseGateState: GateState = linkedinDraftHandoff && (!receiptBackedLinkedInReview || linkedinDraftBlockers.length === 0)
    ? 'approved'
    : receiptBackedLinkedInReview && linkedinDraftBlockers.length > 0
      ? 'blocked'
      : videoPrivacyBlocked
      ? 'blocked'
      : linkedinDraftBlockers.length === 0
        ? 'in_review'
        : 'pending'
  const linkedinDraftGateState: GateState = isDraftOnlyPilot
    ? getExplicitSectionGateState('linkedin_draft', linkedinDraftBaseGateState)
    : linkedinDraftBaseGateState
  const canCreateLinkedInDraft = (isDraftOnlyPilot && linkedinDraftBlockers.length === 0 && linkedinDraftGateState === 'approved')
    || (receiptBackedLinkedInReview && !linkedinDraftHandoff && linkedinDraftBlockers.length === 0)
  const platformSubmissionTargets = isDraftOnlyPilot ? ['linkedin' as SocialPlatform] : targetPlatforms
  const metaTargets = platformSubmissionTargets.filter(isMetaTarget)
  // Reconcile existing releases separately. A pending row alone must never
  // promote a multi-target item, a draft-only pilot or a carousel approval.
  const checkMetaHandoff = metaTargets.length > 0 && !isDraftOnlyPilot && !isAcceleratedCampaignReview
    && item.content_format === 'single_image' && !item.video_url
    && item.status !== 'scheduled' && item.status !== 'published'
    && !item.publishes?.some(row => row.status === 'published' && row.platform_post_id)
  const historicalSubmissionEvidence = item.status === 'scheduled'
    || item.status === 'published'
    || Boolean(item.platform_post_id || item.published_at)
    || Boolean(item.publishes?.some((publish) => (
      publish.status === 'published'
      || Boolean(publish.platform_post_id)
      || Boolean(publish.platform_post_url)
      || Boolean(publish.published_at)
    )))
  const actualPublishedEvidence = item.status === 'published'
    || Boolean(item.platform_post_id || item.published_at)
    || Boolean(item.publishes?.some((publish) => (
      publish.status === 'published'
      || Boolean(publish.platform_post_id)
      || Boolean(publish.platform_post_url)
      || Boolean(publish.published_at)
    )))
  const acceleratedVisualEvidenceApproved = isAcceleratedVisualId(item.id)
    && acceleratedVisualLifecycle?.content_id === item.id
    && acceleratedVisualLifecycle.content_updated_at === item.updated_at
    && acceleratedVisualLifecycle.approved === true
    && !hasUnsavedCopyChanges
  const platformSubmissionPrerequisiteFailure = lifecyclePrerequisiteFailure(
    deriveSocialContentLifecycleProjection({ item, acceleratedVisualEvidenceApproved }),
    'submit',
  )
  const metaHandoff = checkMetaHandoff && !platformSubmissionPrerequisiteFailure && contextRecorded
    && copyGateRawState === 'approved' && !copyGateRejected && !hasUnsavedCopyChanges
    && visualAssetReady && !videoPrivacyBlocked && !releaseEvidenceUnavailable && !scheduledFor
    && !previewFixtureReadOnly
    ? verifiedMetaDraftHandoff(item, id, platformSubmissionTargets) : null
  const draftHandoffBlockers: Partial<Record<SocialPlatform, string>> = {}
  if (checkMetaHandoff && !metaHandoff) {
    for (const platform of metaTargets) {
      draftHandoffBlockers[platform] = platformSubmissionPrerequisiteFailure?.recovery_action
        ?? 'Refresh evidence and verify the current approval and pending handoff for this channel.'
    }
  }
  const finalPlatformSubmissionApproved = (!checkMetaHandoff || Boolean(metaHandoff))
    && isPlatformSubmissionGateApproved(ragContext, platformSubmissionTargets)
  const platformSubmissionPlan = buildPlatformOrchestrationPlan({
    item,
    targetPlatforms: platformSubmissionTargets,
    publishRecords: item.publishes ?? [],
    platformConfigs,
    copyApproved: isDurableCopyApprovedStatus(item.status),
    productionReady: isDraftOnlyPilot
      ? visualAssetsGateState === 'approved' && assetPacketGateState === 'approved' && privacyGateState === 'approved'
      : !videoPrivacyBlocked,
    redactionReady: isDraftOnlyPilot ? visualPrivacyReady : !videoPrivacyBlocked,
    draftHandoffReady: isDraftOnlyPilot ? Boolean(linkedinDraftHandoff)
      : checkMetaHandoff ? Boolean(metaHandoff) : Boolean(item.publishes?.length),
    draftHandoffBlockers,
    finalSubmissionGateReady: finalPlatformSubmissionApproved,
  })
  const platformNextStages = platformSubmissionPlan.platforms
    .map((platformPlan) => platformPlan.stages.find((stage) => stage.state !== 'complete'))
    .filter((stage): stage is NonNullable<typeof stage> => Boolean(stage))
  const platformSubmissionGateState: GateState = platformSubmissionPlan.allAutomaticSubmissionComplete
    ? 'approved'
    : platformNextStages.some((stage) => stage.state === 'blocked')
      ? 'blocked'
      : platformNextStages.some((stage) => stage.state === 'available')
        ? 'in_review'
        : 'pending'
  const canonicalVisualPrerequisitesReady = hasSocialContentVisualPrerequisites(item, acceleratedVisualEvidenceApproved)
  const currentDeterministicVisualApproved = isSingleImageFormat
    && (hasDeterministicVisualContract || hasApprovedReviewContract)
    && deterministicVisualRender?.state === 'current'
    && visualAssetsGateState === 'approved'
  const visualWorkflowGateState: GateState = isAcceleratedVisualId(item.id)
    ? acceleratedVisualEvidenceApproved ? 'approved' : 'pending'
    : currentDeterministicVisualApproved
    ? 'approved'
    : canonicalVisualPrerequisitesReady
    ? 'approved'
    : visualAssetsGateState === 'approved' && assetPacketGateState === 'approved' && privacyGateState === 'approved'
    ? 'approved'
    : historicalSubmissionEvidence && visualAssetReady && assetPacketReady && visualPrivacyReady
      ? 'approved'
    : [visualAssetsGateState, assetPacketGateState, privacyGateState].some((state) => state === 'blocked' || state === 'rejected')
      ? 'blocked'
      : [visualAssetsGateState, assetPacketGateState, privacyGateState].some((state) => state === 'in_review')
        ? 'in_review'
        : 'pending'
  const metaDraftState: GateState = metaHandoff ? 'approved'
    : item.publishes?.length || submissionGateStatus === 'approved' || gateStateFromRawStatus(agentPilotPublishGate) === 'blocked'
      ? 'blocked' : 'pending'
  const draftGateRawState: GateState = isDraftOnlyPilot
    ? (historicalSubmissionEvidence ? 'approved' : linkedinDraftGateState)
    : checkMetaHandoff ? metaDraftState
    : (historicalSubmissionEvidence || receiptBackedVisualApproval && Boolean(linkedinDraftHandoff)
      ? 'approved' : gateStateFromRawStatus(agentPilotPublishGate))
  const submitGateRawState: GateState = (!checkMetaHandoff && historicalSubmissionEvidence) || finalPlatformSubmissionApproved
    ? 'approved'
    : platformSubmissionGateState
  const statusGateRawState: GateState = actualPublishedEvidence ? 'approved' : 'pending'
  const lifecycleProjection = deriveSocialContentLifecycleProjection({
    item,
    acceleratedVisualEvidenceApproved,
    rawStates: {
      context: contextRecorded ? 'approved' : supportingContextGateState,
      copy: copyGateRawState,
      visuals: visualWorkflowGateState,
      draft: draftGateRawState,
      submit: submitGateRawState,
      status: statusGateRawState,
    },
  })
  const copyGateState = lifecycleProjection.steps.copy.state as GateState
  const copyRejectionResolved = copyGateState === 'rejected'
  const copyReviewCanDecide = isEditable && !copyRejectionResolved
  const effectiveSupportingContextGateState = lifecycleProjection.steps.context.state as GateState
  const effectiveVisualWorkflowGateState = lifecycleProjection.steps.visuals.state as GateState
  const effectiveDraftGateState = lifecycleProjection.steps.draft.state as GateState
  const effectivePlatformSubmissionGateState = lifecycleProjection.steps.submit.state as GateState
  const effectiveStatusGateState = lifecycleProjection.steps.status.state as GateState
  const lifecycleMismatchByStep = lifecycleProjection.steps
  const publicationProjections = (item.publishes ?? []).map((publish) => (
    reconcilePublicationProjectionWithLifecycle({
      projection: derivePublicationProjection({ item, publish }),
      lifecycle: lifecycleProjection,
    })
  ))
  const basePublicationSummary = publicationProjections.length
    ? summarizePublicationProjections(publicationProjections)
    : null
  const releaseSummary = socialReleaseReview(item)
  const modernReleaseEvidence = (releaseSummary.phase === 'Reconcile' && (item.publishes ?? []).some(pub => !['scheduled','publishing'].includes(String(pub.status)))) || ['claimed','submitting','publishing','submitted','uncertain','ambiguous','partially_submitted'].includes(String(asRecord(asRecord(item.rag_context)?.platform_submission_gate)?.status))
  const publicationSummary = basePublicationSummary && (modernReleaseEvidence || releaseEvidenceUnavailable) ? {
    ...basePublicationSummary,
    headline: releaseSummary.label || releaseNotice || basePublicationSummary.headline,
    stateLabel: releaseSummary.phase || 'Reconcile',
    explanation: releaseSummary.phase === 'Confirmed' ? 'The provider confirmed this post.' : 'Review the current provider receipts.',
    nextAction: releaseSummary.phase === 'Confirmed' ? 'View the confirmed post.' : 'Refresh evidence and reconcile the remaining result.',
  } : basePublicationSummary
  const canonicalDecisionQueueHref = hasCurrentStageDecisionPacket && mobileDecisionReadiness.packet?.work_item_id
    ? `/admin/agents/coordination?proposal=${encodeURIComponent(mobileDecisionReadiness.packet.work_item_id)}`
    : `/admin/agents/coordination?source_type=social_content_internal_review&source_id=${encodeURIComponent(item.id)}`
  const reviewGateSummary: Array<{ label: string; state: GateState; step: ApprovalStep }> = [
    {
      label: contextRecorded ? 'Context recorded' : 'Context',
      state: effectiveSupportingContextGateState,
      step: 'context',
    },
    {
      label: 'Copy',
      state: copyGateState,
      step: 'copy',
    },
    {
      label: 'Amina visual QA',
      state: effectiveVisualWorkflowGateState,
      step: 'visuals',
    },
    {
      label: isDraftOnlyPilot ? 'LinkedIn draft' : 'Publish',
      state: effectiveDraftGateState,
      step: 'draft',
    },
    {
      label: 'Platform submit',
      state: effectivePlatformSubmissionGateState,
      step: 'submit',
    },
  ]
  const overallGateState: GateState = reviewGateSummary.some((gate) => gate.state === 'blocked' || gate.state === 'rejected')
    ? 'blocked'
    : reviewGateSummary.every((gate) => gate.state === 'approved')
      ? 'approved'
      : reviewGateSummary.every((gate) => gate.state === 'pending')
        ? 'pending'
        : 'in_review'
  const nextReviewGate = reviewGateSummary.find((gate) => gate.state !== 'approved')
  const rawApprovalStep = searchParams.get('step')
  const requestedApprovalStep: ApprovalStep | null = isApprovalStep(rawApprovalStep) ? rawApprovalStep : null
  const requestedGateState = requestedApprovalStep === 'context'
    ? effectiveSupportingContextGateState
    : requestedApprovalStep === 'copy'
      ? copyGateState
      : requestedApprovalStep === 'visuals'
        ? effectiveVisualWorkflowGateState
        : requestedApprovalStep === 'draft'
          ? effectiveDraftGateState
          : requestedApprovalStep === 'submit'
            ? effectivePlatformSubmissionGateState
            : requestedApprovalStep === 'status'
              ? effectiveStatusGateState
              : null
  const staleCalendarReviewStep = searchParams.get('review') === 'mobile'
    && !mobileDecisionMode
    && requestedApprovalStep
    && requestedGateState === 'approved'
    && persistedCurrentGateStep
    && requestedApprovalStep !== persistedCurrentGateStep
  const activeApprovalStep: ApprovalStep = staleCalendarReviewStep
    ? persistedCurrentGateStep
    : requestedApprovalStep ?? persistedCurrentGateStep ?? nextReviewGate?.step ?? 'copy'
  const currentBoundMobileDecisionReview = mobileDecisionMode
    && hasCurrentStageDecisionPacket
    && activeApprovalStep === mobileDecisionStep
  const copyRejectActionLabel = activeApprovalStep === 'copy'
    ? 'Reject'
    : 'Reject'
  const approvalStepTabs: Array<{
    step: ApprovalStep
    label: string
    description: string
    state: GateState
    displayStateLabel?: string
    displayStateClassName?: string
  }> = [
    {
      step: 'context',
      label: 'Context',
      description: contextRecorded ? 'Source basis recorded' : 'Source basis required',
      state: effectiveSupportingContextGateState,
    },
    {
      step: 'copy',
      label: 'Copy',
      description: 'Post, CTA, hashtags',
      state: copyGateState,
    },
    {
      step: 'visuals',
      label: 'Amina Visuals',
      description: acceleratedVisualEvidenceApproved
        ? 'Approved campaign visuals'
        : currentDeterministicVisualApproved
        ? 'Current visual approved'
        : persistedCurrentGate === 'asset_packet'
          ? 'Asset packet current gate'
        : effectiveVisualWorkflowGateState === 'pending'
          ? 'Strategy not started'
          : 'Strategy, QA, privacy',
      state: effectiveVisualWorkflowGateState,
    },
    {
      step: 'draft',
      label: isDraftOnlyPilot ? 'Draft' : 'Publish gate',
      description: isDraftOnlyPilot ? 'Platform draft handoff' : 'Channel and schedule',
      state: effectiveDraftGateState,
    },
    {
      step: 'submit',
      label: 'Submit',
      description: 'Platform automation',
      state: effectivePlatformSubmissionGateState,
    },
    {
      step: 'status',
      label: 'Status',
      description: publicationSummary?.stateLabel ?? 'Signals and metadata',
      state: effectiveStatusGateState,
      displayStateLabel: publicationSummary?.stateLabel,
      displayStateClassName: publicationSummary
        ? PUBLICATION_TONE_CLASSES[publicationSummary.tone]
        : undefined,
    },
  ]
  const lifecycleBlockedDetail = (step: ApprovalStep) => {
    const mismatch = lifecycleMismatchByStep[step]?.mismatch
    return mismatch
      ? `Lifecycle mismatch: ${mismatch.message} ${mismatch.recoveryAction}`
      : null
  }
  const approvalStepDetails: Record<ApprovalStep, {
    title: string
    body: string
    owner: string
    lastUpdate: string
    nextAction: string
    waitingOnYou: string
  }> = {
    context: {
      title: contextRecorded ? 'Context recorded' : 'Context needs recovery',
      body: contextRecorded
        ? 'This draft already carries its source basis, audience and voice calibration, claim constraints, or challenger record. The UI is projecting that evidence instead of backfilling production state.'
        : 'Context must be completed before copy. Because copy is already approved, this item should be treated as a lifecycle mismatch until the source packet or calibration record is attached.',
      owner: contextRecorded ? 'Shaka / Amina' : 'Shaka',
      lastUpdate: item.updated_at ? new Date(item.updated_at).toLocaleString() : 'Not recorded',
      nextAction: contextRecorded
        ? 'Continue into Amina visual strategy or inspect the canonical Kanban work items.'
        : 'Attach the approved source packet, audience/voice calibration, and claim constraints before further execution.',
      waitingOnYou: contextMissingAfterCopyApproval ? 'Yes - context recovery decision' : 'No',
    },
    copy: {
      title: copyQualityBlocksReview
        ? 'Copy needs revision'
        : copyGateState === 'approved'
        ? 'Copy approved'
        : copyRejectionResolved
          ? 'Copy rejected'
          : 'Copy review',
      body: copyQualityBlocksReview
        ? copyQualityGate.summary
        : copyGateState === 'approved'
        ? 'The post, CTA, hashtags, and acronym clarity have passed editorial review. This does not authorize visual generation, provider handoff, scheduling, or publication.'
        : copyRejectionResolved
          ? 'The last copy review rejected this draft. Revise the public copy, then return it to copy review before downstream visual and platform work can proceed.'
          : 'Review or revise the public copy before downstream visual and platform work can proceed.',
      owner: 'Vambah / Shaka',
      lastUpdate: item.reviewed_by ? new Date(item.updated_at).toLocaleString() : 'Awaiting editorial decision',
      nextAction: copyQualityBlocksReview
        ? copyQualityGate.recoveryAction
        : copyGateState === 'approved'
          ? 'Move to visual strategy and QA.'
          : copyRejectionResolved
            ? 'Edit the draft, then use Return to Copy Review to make it reviewable again.'
            : copyRejecting
              ? 'Complete the copy decision in the gate below.'
              : 'Approve the copy or choose Reject to open optional feedback.',
      waitingOnYou: copyGateState === 'approved'
        ? 'No'
        : copyQualityBlocksReview
          ? 'Yes - revision needed'
          : copyRejectionResolved
            ? 'Yes - copy revision'
            : 'Yes - editorial decision',
    },
    visuals: {
      title: lifecycleBlockedDetail('visuals') ? 'Visual lifecycle mismatch'
        : acceleratedVisualEvidenceApproved
        ? 'Campaign visuals approved'
        : persistedCurrentGate === 'asset_packet'
        ? 'Asset packet review'
        : currentDeterministicVisualApproved
        ? 'Visual asset approved'
        : effectiveVisualWorkflowGateState === 'approved'
        ? 'Visuals and privacy approved'
        : effectiveVisualWorkflowGateState === 'pending'
          ? 'Amina visual strategy not started'
          : agentifiedVisualQaPacket
            ? 'Amina visual strategy ready for human review'
            : 'Amina visual strategy in progress',
      body: lifecycleBlockedDetail('visuals') ?? (acceleratedVisualEvidenceApproved
        ? 'The scheduled campaign raster binding, copy, account, release approval, and zero-fee path match the approved evidence for this record.'
        : persistedCurrentGate === 'asset_packet' && approvedChannelVideoPacket
        ? `The approved, version-bound channel video packet is ready for asset-packet review${calendarPreparationReady ? ', and the linked calendar preparation is ready' : ''}. Provider generation, upload, platform-draft, scheduling, publishing, and external-send authority remain disabled.`
        : currentDeterministicVisualApproved
        ? `The current version-bound provider-none asset is approved under receipt ${asString(deterministicProviderReceipt?.receipt_id) || 'recorded'}. Media packaging and privacy remain separate downstream gates.`
        : agentifiedVisualQaPacket
        ? `${agentifiedVisualQaPacket.ownerDisplayName} selected ${agentifiedVisualQaPacket.selectedForm}, attached source provenance, drafted alt text, and passed agent QA for human visual/privacy review.`
        : 'Amina owns visual form selection, approved asset reuse, original candidate generation when needed, provenance, agent QA, accessibility, rights, and privacy checks before final human visual/privacy review.'),
      owner: 'Amina',
      lastUpdate: currentDeterministicVisualApproved
        ? asString(getSectionGateReview('visual_assets')?.decided_at) || asString(deterministicVisualReceipt?.rendered_at) || new Date(item.updated_at).toLocaleString()
        : agentifiedVisualQaPacket
        ? agentifiedVisualQaPacket.reportDate
        : productionAssets
          ? new Date(item.updated_at).toLocaleString()
          : 'No asset packet recorded',
      nextAction: lifecycleMismatchByStep.visuals.mismatch?.recoveryAction ?? (persistedCurrentGate === 'asset_packet'
        ? 'Review the approved packet, receipt lineage, privacy boundary, and disabled external actions. Record any decision only through the canonical Decision Queue.'
        : currentDeterministicVisualApproved
        ? assetPacketGateState !== 'approved'
          ? 'The current visual is approved. Complete the media package gate before platform draft handoff.'
          : privacyGateState !== 'approved'
            ? 'The current visual is approved. Complete the privacy gate before platform draft handoff.'
            : 'Proceed to governed platform draft handoff.'
        : effectiveVisualWorkflowGateState === 'approved'
          ? 'Proceed to governed platform draft handoff.'
        : agentifiedVisualQaPacket
          ? 'Review the candidate, rationale, provenance, QA findings, and privacy/rights result below, then approve or reject each visual gate.'
          : 'Use the canonical Kanban view to track source research, candidate creation, QA, blockers, and final review readiness.'),
      waitingOnYou: persistedCurrentGate === 'asset_packet'
        ? 'Yes - asset packet review'
        : lifecycleMismatchByStep.visuals.mismatch || [visualAssetsGateState, assetPacketGateState, privacyGateState].some((state) => state === 'blocked' || state === 'rejected')
        ? 'Yes - visual/privacy exception'
        : 'No',
    },
    draft: {
      title: lifecycleBlockedDetail('draft') ? 'Draft lifecycle mismatch' : isDraftOnlyPilot ? 'Platform draft handoff' : 'Publishing gate',
      body: lifecycleBlockedDetail('draft') ?? (isDraftOnlyPilot
        ? 'The platform draft is a separate governed handoff after copy, visuals, asset packet, and privacy are approved.'
        : 'Publishing remains gated by channel, schedule, and explicit submission controls.'),
      owner: isDraftOnlyPilot ? 'Hannibal / Publishing lane' : 'Publishing lane',
      lastUpdate: metaHandoff ? new Date(metaHandoff.created_at).toLocaleString()
        : asString(linkedinDraftHandoff?.created_at) ? new Date(asString(linkedinDraftHandoff?.created_at)).toLocaleString() : 'No platform draft handoff yet',
      nextAction: lifecycleMismatchByStep.draft.mismatch?.recoveryAction ?? (metaHandoff
        ? 'Internal handoff recorded. Review the separate platform submission gate.'
        : draftHandoffBlockers[item.platform] ?? linkedinDraftBlockers[0] ?? 'Create or inspect the governed platform draft.'),
      waitingOnYou: lifecycleMismatchByStep.draft.mismatch || effectiveDraftGateState === 'in_review' ? 'Yes - draft handoff approval' : 'No',
    },
    submit: {
      title: lifecycleBlockedDetail('submit') ? 'Submit lifecycle mismatch' : 'Explicit submit gate',
      body: lifecycleBlockedDetail('submit') ?? 'Provider submission, scheduling, and publication stay behind their own approval boundary. Internal approval does not create background external execution.',
      owner: 'Publishing lane',
      lastUpdate: item.updated_at ? new Date(item.updated_at).toLocaleString() : 'Not recorded',
      nextAction: lifecycleMismatchByStep.submit.mismatch?.recoveryAction ?? (platformNextStages[0]?.label ?? 'No provider submission action is currently available.'),
      waitingOnYou: lifecycleMismatchByStep.submit.mismatch || effectivePlatformSubmissionGateState === 'in_review' ? 'Yes - submit decision' : 'No',
    },
    status: {
      title: publicationSummary?.headline
        ?? (lifecycleBlockedDetail('status') ? 'Status lifecycle mismatch' : 'Publication and signal status'),
      body: publicationSummary?.explanation
        ?? lifecycleBlockedDetail('status')
        ?? 'Signals summarize what happened after provider submission or publication. They should not be confused with copy approval or visual readiness.',
      owner: publicationSummary?.owner ?? 'Publishing / analytics lane',
      lastUpdate: publicationSummary?.lastMaterialUpdate ?? 'No publication signal yet',
      nextAction: publicationSummary?.nextAction
        ?? lifecycleMismatchByStep.status.mismatch?.recoveryAction
        ?? 'Complete the upstream platform handoff before status signals are expected.',
      waitingOnYou: publicationSummary?.waitingOnYou
        ?? (lifecycleMismatchByStep.status.mismatch ? 'Yes - lifecycle recovery' : 'No'),
    },
  }
  const activeApprovalStepDetail = approvalStepDetails[activeApprovalStep]
  const mobileSummaryState = activeApprovalStep === 'status' && publicationSummary
    ? publicationSummary.stateLabel
    : GATE_STATE_CONFIG[approvalStepTabs.find((step) => step.step === activeApprovalStep)?.state ?? overallGateState].label
  const mobileSummaryBlocker = activeApprovalStep === 'copy' && copyRejectionResolved
    ? null
    : activeApprovalStep === 'status'
    ? publicationSummary && ['failed', 'blocked', 'ambiguous'].includes(publicationSummary.state)
      ? publicationSummary.reason ?? publicationSummary.explanation
      : null
    : overallGateState === 'blocked'
      ? activeApprovalStepDetail.body
      : null
  const activeStepParams = new URLSearchParams(searchParams.toString())
  activeStepParams.set('step', activeApprovalStep)
  const activeStepAnchor = persistedCurrentGateStep === activeApprovalStep && isSocialContentCanonicalGate(persistedCurrentGate)
    ? socialContentGateAnchor(persistedCurrentGate)
    : APPROVAL_STEP_SECTION_IDS[activeApprovalStep]
  const activeStepHref = `/admin/social-content/${id}?${activeStepParams.toString()}#${activeStepAnchor}`
  const setApprovalStep = (step: ApprovalStep) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('step', step)
    if (step !== persistedCurrentGateStep) {
      params.delete('review')
      params.delete('proposal')
    }
    const query = params.toString()
    router.replace(`/admin/social-content/${id}${query ? `?${query}` : ''}`, { scroll: false })
  }
  const handleReviewGateJump = (step: ApprovalStep) => {
    setApprovalStep(step)
  }
  const reviewQueueCurrentIndex = reviewQueueItems.findIndex((queueItem) => queueItem.id === item.id)
  const normalizedReviewQueueIndex = reviewQueueCurrentIndex >= 0 ? reviewQueueCurrentIndex : 0
  const previousReviewQueueItem = normalizedReviewQueueIndex > 0 ? reviewQueueItems[normalizedReviewQueueIndex - 1] : null
  const nextReviewQueueItem = normalizedReviewQueueIndex < reviewQueueItems.length - 1
    ? reviewQueueItems[normalizedReviewQueueIndex + 1]
    : null
  const nextDraftReviewQueueItem = reviewQueueItems
    .slice(normalizedReviewQueueIndex + 1)
    .find((queueItem) => queueItem.status === 'draft' || queueItem.status === 'rejected') ?? null
  const remainingReviewDraftCount = reviewQueueItems
    .filter((queueItem) => queueItem.status === 'draft' || queueItem.status === 'rejected')
    .length
  const reviewQueueLabel = getReviewQueueGroupKey(item)?.replace(':', ' ') || 'current content'
  const navigateToReviewQueueItem = (nextId: string) => {
    const params = new URLSearchParams(searchParams.toString())
    params.set('step', 'copy')
    const query = params.toString()
    router.push(`/admin/social-content/${nextId}${query ? `?${query}` : ''}`)
  }
  const handleApproveAndNext = async () => {
    const nextItem = nextDraftReviewQueueItem ?? nextReviewQueueItem
    const approved = await handleApprove()
    if (!approved) return
    if (nextItem) {
      navigateToReviewQueueItem(nextItem.id)
    }
  }
  const copyApprovalPrimaryDisabled = !isEditable || approving || !canApproveCurrentDraft || videoPrivacyBlocked
  const copyApprovalDisabledReason = !isEditable
    ? copyGateState === 'approved'
      ? 'Copy is already approved. Use the revision action only if this draft needs to be reopened.'
      : 'This copy is not editable in the current lifecycle state.'
    : videoPrivacyBlocked
      ? redactionGate.message || 'Video privacy review must be resolved before approval.'
      : !canApproveCurrentDraft
        ? approveBlockedTitle || 'Resolve the copy readiness blockers before approval.'
        : null
  const copyReviewPrimaryLabel = nextDraftReviewQueueItem || nextReviewQueueItem
    ? 'Approve Copy & Next'
    : 'Approve Copy'
  const copyReviewBoundaryCopy = isDraftOnlyPilot
    ? 'Draft-level approval is the legitimate copy gate for this calendar path. It records copy approval and queues only internal reference and visual-review work.'
    : 'This records copy approval and prepares internal publication rows. Provider submission, scheduling, uploads, and public publishing remain behind later gates.'
  const copyGateHeading = copyQualityBlocksReview
    ? 'Copy needs revision'
    : copyGateState === 'approved'
    ? 'Copy approved'
    : copyRejectionResolved
    ? 'Copy decision recorded'
    : copyRejecting
      ? 'Reject or request revision'
      : 'Approve or reject copy'
  const copyGateActionHint = copyRejectionResolved
    ? 'Copy rejection is recorded. Revise the draft before returning it to review.'
    : copyRejecting
      ? null
      : null
  const renderSectionGateControls = (
    gateKey: SectionGateKey,
    label: string,
    state: GateState,
    options: {
      approveLabel?: string
      rejectLabel?: string
      disabled?: boolean
      approveDisabled?: boolean
      rejectDisabled?: boolean
      notePlaceholder?: string
    } = {},
  ) => {
    const review = getSectionGateReview(gateKey)
    const decidedAt = asString(review?.decided_at)
    const note = asString(review?.note)
    const repairStatus = asString(review?.repair_status)
    const isSaving = savingSectionGate === gateKey
    const noteValue = sectionGateNotes[gateKey] || ''
    const isRejecting = sectionGateRejecting[gateKey]
    const isRejected = asString(review?.status) === 'rejected'
    const isRepairPending = isRejected && !isRejecting
    const rejectActionDisabled = isSaving || options.disabled || options.rejectDisabled || isRepairPending
    const rejectSubmitDisabled = rejectActionDisabled || !noteValue.trim()

    return (
      <div className="mt-3 rounded-lg border border-border bg-muted/35 p-3 text-foreground">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{label} decision</p>
            {decidedAt && (
              <p className="mt-1 text-xs text-muted-foreground">
                Last decision: {new Date(decidedAt).toLocaleString()}
              </p>
            )}
            {note && <p className="mt-1 text-xs leading-5 text-muted-foreground">Note: {note}</p>}
          </div>
          <span className={`w-fit rounded-full border px-2 py-0.5 text-[10px] font-semibold ${GATE_STATE_CONFIG[state].className}`}>
            {label}: {GATE_STATE_CONFIG[state].label}
          </span>
        </div>
        {isRepairPending && (
          <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-red-900 dark:text-red-100">{label} revision in progress</p>
                <p className="mt-1 text-xs leading-5 text-red-900/75 dark:text-red-50/75">
                  Controls are locked until the revised section is returned for review.
                </p>
              </div>
              <span className="w-fit rounded-full border border-red-600/40 px-2 py-0.5 text-[10px] font-semibold text-red-900 dark:border-red-400/40 dark:text-red-100">
                {repairStatus || 'requested'}
              </span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-red-950/60">
              <div className="h-full w-2/3 animate-pulse rounded-full bg-red-300" />
            </div>
          </div>
        )}
        {isRejecting && (
          <label className="mt-3 block text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
            Rejection note
            <textarea
              value={noteValue}
              onChange={(event) => setSectionGateNotes((current) => ({ ...current, [gateKey]: event.target.value }))}
              rows={2}
              className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm normal-case leading-6 tracking-normal text-foreground placeholder:text-muted-foreground"
              placeholder={options.notePlaceholder ?? 'What needs to change before this section can be approved?'}
            />
          </label>
        )}
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {isRejecting && (
            <button
              type="button"
              onClick={() => {
                setSectionGateRejecting((current) => ({ ...current, [gateKey]: false }))
                setSectionGateNotes((current) => ({ ...current, [gateKey]: '' }))
              }}
              disabled={isSaving}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!isRejecting) {
                setSectionGateRejecting((current) => ({ ...current, [gateKey]: true }))
                return
              }
              handleSectionGateDecision(gateKey, 'rejected')
            }}
            disabled={isRejecting ? rejectSubmitDisabled : rejectActionDisabled}
            className="inline-flex items-center gap-2 rounded-lg border border-red-600/45 px-3 py-2 text-sm font-semibold text-red-800 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-500/40 dark:text-red-200 dark:hover:bg-red-500/10"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
            {isRepairPending ? 'Rejected' : isRejecting ? 'Submit Rejection' : (options.rejectLabel ?? `Reject ${label}`)}
          </button>
          <button
            type="button"
            onClick={() => handleSectionGateDecision(gateKey, 'approved')}
            disabled={isSaving || options.disabled || options.approveDisabled || isRepairPending}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-600/45 px-3 py-2 text-sm font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/40 dark:text-emerald-200 dark:hover:bg-emerald-500/10"
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            {options.approveLabel ?? `Approve ${label}`}
          </button>
        </div>
      </div>
    )
  }

  if (isTopicSourceCoveragePreview) {
    return (
      <SyntheticTopicSourceCoveragePreview
        item={item}
        backUrl={backUrl}
        reason={previewFixtureReason}
        nextAction={previewFixtureNextAction}
      />
    )
  }

  // A current, receipt-complete Decision Queue packet owns its exact mobile route.
  // Stale or unbound proposals keep the legacy experiment projection read-only.
  if (channelExperimentReview && !currentBoundMobileDecisionReview) {
    const experimentReviewReason = previewFixtureReadOnly
      ? previewFixtureReason
      : 'Persisted channel-native YouTube experiment. Review only.'
    const experimentReviewNextAction = previewFixtureReadOnly
      ? previewFixtureNextAction
      : 'Review the YouTube concept and its evidence requirements. Return to the linked research packet for source decisions; all execution gates remain closed.'
    return (
      <div className="min-h-screen bg-background text-foreground" data-testid="social-content-detail">
        <section
          id="preview-fixture-read-only-notice"
          role="status"
          className="mx-auto mt-4 w-[calc(100%-2rem)] max-w-[90rem] rounded-xl border border-amber-600/40 bg-amber-50 p-4 text-amber-950 sm:w-[calc(100%-3rem)] dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-50"
        >
          <p className="font-semibold">{experimentReviewReason}</p>
          <p className="mt-1 text-sm leading-6 text-amber-900/90 dark:text-amber-100/90">
            No changes, approvals, or rejection decisions can be saved from this route. {experimentReviewNextAction}
          </p>
          <Link href={backUrl} className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-amber-700/45 px-3 py-2 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-200/60 dark:border-amber-300/45 dark:text-amber-50 dark:hover:bg-amber-300/10">
            Back to Social Content
          </Link>
        </section>

        <header data-social-detail-header data-theme-surface="sticky-header" className="sticky top-0 z-40 mt-4 border-b border-border bg-background px-4 py-3 text-card-foreground shadow-md sm:px-6 lg:px-8">
          <div className="mx-auto flex w-full max-w-[90rem] flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
              <Link href={backUrl} aria-label="Back to Social Content" className="shrink-0 rounded-lg border border-border bg-muted p-2 text-foreground transition-colors hover:bg-muted/70">
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div className="min-w-0 [&_nav]:mb-0 [&_nav]:flex-wrap">
                <Breadcrumbs items={[
                  { label: 'Admin', href: '/admin' },
                  { label: 'Social Content', href: '/admin/social-content' },
                  { label: channelExperimentReview.reviewLabel },
                ]} />
              </div>
            </div>
            <div aria-label={`${channelExperimentReview.reviewLabel} state`} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full border border-emerald-600/35 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-800 dark:text-emerald-100">Review only</span>
              <span className={`rounded-full border px-2.5 py-1 font-semibold ${channelExperimentReview.evidenceStatus === 'ready' ? 'border-emerald-600/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-100' : channelExperimentReview.evidenceStatus === 'blocked' ? 'border-red-600/35 bg-red-500/10 text-red-800 dark:text-red-100' : 'border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-100'}`}>
                {channelExperimentReview.evidenceStatus === 'ready' ? 'Evidence ready' : channelExperimentReview.evidenceStatus === 'blocked' ? 'Description blocked' : 'Unscored'}
              </span>
            </div>
          </div>
        </header>

        <main data-social-detail-content className="mx-auto w-full max-w-[90rem] px-4 py-6 sm:px-6 lg:px-8">
          <ChannelExperimentSocialReview item={item} />
        </main>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background text-foreground" data-testid="social-content-detail">
      {/* Toast */}
      <AnimatePresence>
        {message && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className={`fixed top-4 right-4 z-50 px-4 py-2 rounded-lg text-sm font-medium ${
              message.type === 'success'
                ? 'bg-green-900/80 text-green-300 border border-green-700'
                : 'bg-red-900/80 text-red-300 border border-red-700'
            }`}
          >
            {message.text}
          </motion.div>
        )}
      </AnimatePresence>

      {previewFixtureReadOnly && (
        <section
          id="preview-fixture-read-only-notice"
          role="status"
          className="mx-auto mt-4 w-[calc(100%-2rem)] max-w-[90rem] rounded-xl border border-amber-600/40 bg-amber-50 p-4 text-amber-950 sm:w-[calc(100%-3rem)] dark:border-amber-400/40 dark:bg-amber-400/10 dark:text-amber-50"
        >
          <p className="font-semibold">{previewFixtureReason}</p>
          <p className="mt-1 text-sm leading-6 text-amber-900/90 dark:text-amber-100/90">
            No changes, approvals, or rejection decisions can be saved from this route. {previewFixtureNextAction}
          </p>
          <Link href={backUrl} className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-amber-700/45 px-3 py-2 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-200/60 dark:border-amber-300/45 dark:text-amber-50 dark:hover:bg-amber-300/10">
            Back to Social Content
          </Link>
        </section>
      )}
      {previewFixtureInteractive && (
        <section
          role="status"
          className="mx-auto mt-4 w-[calc(100%-2rem)] max-w-[90rem] rounded-xl border border-cyan-600/40 bg-cyan-50 p-4 text-cyan-950 sm:w-[calc(100%-3rem)] dark:border-cyan-400/40 dark:bg-cyan-400/10 dark:text-cyan-50"
        >
          <p className="font-semibold">Synthetic production-equivalent fixture</p>
          <p className="mt-1 text-sm leading-6 text-cyan-900/85 dark:text-cyan-50/85">
            The deterministic render interaction is simulated locally. No shared database row, storage object, media provider, platform draft, schedule, publication, or external send can be created here.
          </p>
        </section>
      )}

      {previewFixtureReadOnly && Boolean(outlierQaState || outlierEvidencePacket) && (
        <div className="mx-auto w-[calc(100%-2rem)] max-w-[90rem] sm:w-[calc(100%-3rem)]">
          <OutlierEvidenceScorecard packet={outlierEvidencePacket} qaState={outlierQaState} />
        </div>
      )}

      <fieldset
        disabled={previewFixtureReadOnly && !readOnlySocialVisualBacklogQaFixture}
        aria-describedby={previewFixtureReadOnly ? 'preview-fixture-read-only-notice' : undefined}
        aria-readonly={readOnlySocialVisualBacklogQaFixture ? true : undefined}
        onClickCapture={(event) => {
          if (!readOnlySocialVisualBacklogQaFixture) return
          const control = (event.target as HTMLElement).closest('button, input, select, textarea')
          if (control && !control.closest('[data-read-only-safe-action]')) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
        onKeyDownCapture={(event) => {
          if (!readOnlySocialVisualBacklogQaFixture || event.key === 'Tab') return
          if ((event.target as HTMLElement).closest('input, select, textarea')) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
        onBeforeInputCapture={(event) => {
          if (readOnlySocialVisualBacklogQaFixture && (event.target as HTMLElement).closest('input, select, textarea')) event.preventDefault()
        }}
        onChangeCapture={(event) => {
          if (readOnlySocialVisualBacklogQaFixture && (event.target as HTMLElement).closest('input, select, textarea')) event.stopPropagation()
        }}
        onSubmitCapture={(event) => {
          if (readOnlySocialVisualBacklogQaFixture) {
            event.preventDefault()
            event.stopPropagation()
          }
        }}
        className={`m-0 min-w-0 w-full border-0 p-0 disabled:[&_button]:cursor-not-allowed disabled:[&_button]:opacity-50 ${readOnlySocialVisualBacklogQaFixture ? '[&_button:not([data-read-only-safe-action])]:cursor-not-allowed [&_button:not([data-read-only-safe-action])]:opacity-50' : ''}`}
      >

      {/* Sticky header — current decision and saved draft controls */}
      <div data-social-detail-header data-theme-surface="sticky-header" className="sticky top-0 z-40 max-h-[40dvh] overflow-y-auto border-b border-border bg-background px-4 py-2 text-card-foreground shadow-md sm:px-6 lg:px-8" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
            <button
              data-read-only-safe-action
              onClick={() => router.push(backUrl)}
              className="shrink-0 rounded-lg border border-border bg-muted p-2 text-foreground transition-colors hover:bg-muted/70"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0 [&_nav]:mb-0 [&_nav]:flex-wrap">
              <Breadcrumbs items={[
                { label: 'Admin', href: '/admin' },
                { label: 'Social Content', href: '/admin/social-content' },
                { label: isEditable ? 'Edit Post' : 'View Post' },
              ]} />
            </div>
            <span
              data-content-status={item.status}
              data-contrast-audit="content-status-badge"
              className={`content-status-badge shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusCfg.bgColor} ${statusCfg.color} ${statusCfg.borderColor}`}
            >
              {statusCfg.label}
            </span>
          </div>
          {isEditable && (
            <button
              onClick={handleSave}
              disabled={saving}
              className="flex items-center gap-1.5 rounded-lg border border-border bg-muted px-3 py-1.5 text-sm text-foreground transition-colors hover:bg-muted/70 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Draft
            </button>
          )}
        </div>
        <div aria-label="Current review action" className="mt-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2 text-sm">
          <span className="min-w-0 break-words font-medium">{activeApprovalStepDetail.title}</span>
          <span className="text-muted-foreground" data-contrast-audit="current-review-state">{mobileSummaryState}</span>
          <a href={activeStepHref} onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            const target = document.getElementById(activeStepAnchor)
            event.preventDefault()
            if (target) {
              if (target instanceof HTMLDetailsElement) target.open = true
              const header = event.currentTarget.closest('[data-social-detail-header]')
              target.style.scrollMarginTop = `${(header?.getBoundingClientRect().height ?? 240) + 16}px`
              target.tabIndex = -1
              target.focus({ preventScroll: true })
              target.scrollIntoView({ block: 'start' })
            } else {
              showMsg('error', 'This decision section is unavailable. Reload the draft and select the approval step again.')
            }
          }} className={`admin-console-button-secondary ${SOCIAL_DECISION_CONTROL_BASE} sm:w-auto`}>Open current decision</a>
          <details className="w-full text-xs leading-5 text-muted-foreground">
            <summary className="cursor-pointer py-1">Next action and blockers</summary>
            <p>{activeApprovalStepDetail.nextAction}</p>
            <p>{activeApprovalStepDetail.waitingOnYou}</p>
            {(activeApprovalStep === 'copy' ? copyApprovalDisabledReason : mobileSummaryBlocker) && <p className="mt-1 text-amber-200">{activeApprovalStep === 'copy' ? copyApprovalDisabledReason : mobileSummaryBlocker}</p>}
          </details>
        </div>
      </div>

      <div data-social-detail-content className="mx-auto w-full max-w-[90rem] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <SocialGateDeepLinkLanding routeId={id} itemId={item.id} gateId={activeStepAnchor} completed={completedGateLandings} />

	        {activeApprovalStep === 'context' && !isAgentSocialPilot && (
	          <section
	            id="social-supporting-context-gate"
	            aria-label="Recorded context and source basis"
	            className="admin-console-card scroll-mt-64 rounded-xl border border-border p-4 sm:p-5"
	          >
	            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
	              <div className="min-w-0">
	                <p className="admin-console-eyebrow">Source basis</p>
	                <h2 className="mt-2 text-lg font-semibold text-foreground">Recorded context and source basis</h2>
	                <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
	                  {protectedFacebookCalendarDraft
	                    ? 'Source proof is checked against the current calendar, research, owner, and saved draft before it appears here.'
	                    : 'This record is bound to the approved campaign packet and attributable source receipts below.'}
	                </p>
	              </div>
	              <span className={`w-fit rounded-full border px-2 py-0.5 text-[10px] font-semibold ${GATE_STATE_CONFIG[supportingContextGateState].className}`}>
	                Context: {contextRecorded ? 'Recorded' : GATE_STATE_CONFIG[supportingContextGateState].label}
	              </span>
	            </div>

	            <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.6fr)]">
	              <div className="rounded-lg border border-border bg-muted/35 p-4">
	                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Provenance</p>
	                {protectedFacebookCalendarDraft ? (
	                  <div className="mt-3 space-y-2 text-sm leading-6 text-foreground" role="status">
	                    {facebookSourceVerified ? (
	                      <>
	                        <p className="font-semibold text-emerald-700 dark:text-emerald-200">Verified Open Brain source for this saved draft</p>
	                        <p className="font-medium">{asString(facebookSourceProof?.source_label)}</p>
	                        <p>{asString(facebookSourceProof?.source_summary)}</p>
	                      </>
	                    ) : (
	                      <>
	                        <p className="font-semibold text-amber-700 dark:text-amber-200">Source evidence {facebookSourcePending ? 'pending' : 'blocked'}</p>
	                        <p>{facebookSourceNextAction}</p>
	                      </>
	                    )}
	                  </div>
	                ) : (
	                <>
	                {contextSourcePacketPath && (
	                  <p className="mt-2 break-all rounded-md border border-border bg-background/45 px-3 py-2 text-xs text-foreground">
	                    Source packet: {contextSourcePacketPath}
	                  </p>
	                )}
	                <ul className="mt-3 space-y-2 text-sm text-foreground">
	                  {contextProvenanceEntries.map((entry) => {
	                    const isPublicSource = /^https?:\/\//i.test(entry)
	                    return (
	                      <li key={entry} className="flex min-w-0 gap-2">
	                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
	                        {isPublicSource ? (
	                          <a href={entry} target="_blank" rel="noreferrer" className="min-w-0 break-all text-blue-700 underline-offset-2 hover:underline dark:text-blue-300">
	                            {entry}
	                          </a>
	                        ) : (
	                          <span className="min-w-0 break-all">{entry}</span>
	                        )}
	                      </li>
	                    )
	                  })}
	                  {contextProvenanceEntries.length === 0 && (
	                    <li className="text-muted-foreground">No attributable source receipts attached.</li>
	                  )}
	                </ul>
	                </>
	                )}
	              </div>

	              <div className="rounded-lg border border-border bg-muted/35 p-4">
	                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Binding</p>
	                <dl className="mt-3 space-y-3 text-sm">
	                  <div>
	                    <dt className="text-xs text-muted-foreground">Channel</dt>
	                    <dd className="mt-1 font-medium text-foreground">
	                      {asString(ragContext?.channel) || asString(ragContext?.platform) || item.platform}
	                    </dd>
	                  </div>
	                  <div>
	                    <dt className="text-xs text-muted-foreground">Approval boundary</dt>
	                    <dd className="mt-1 leading-5 text-foreground">
	                      {asString(ragContext?.approval_boundary) || 'Internal review only.'}
	                    </dd>
	                  </div>
	                </dl>
	              </div>
	            </div>
	          </section>
	        )}

	        {activeApprovalStep === 'copy' && !mobileDecisionMode && (
	          <section
	            id="social-copy-gate"
	            aria-label="Copy review decision gate"
	            className="scroll-mt-64 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 sm:p-5"
	          >
	            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
	              <div className="min-w-0">
	                <div className="flex flex-wrap items-center gap-2">
	                  <p className="admin-console-eyebrow text-emerald-200">Copy Review Decision</p>
	                  <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[10px] font-semibold ${GATE_STATE_CONFIG[copyGateState].className}`}>
	                    Copy: {GATE_STATE_CONFIG[copyGateState].label}
	                  </span>
	                  <span className="rounded-full border border-emerald-400/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-100">
	                    Draft {reviewQueueItems.length ? normalizedReviewQueueIndex + 1 : 1} of {reviewQueueItems.length || 1}
	                  </span>
	                </div>
                <h2 className="mt-2 text-lg font-semibold text-gray-100">{copyGateHeading}</h2>
	              </div>
              <div className="flex w-full flex-col gap-2 sm:w-auto xl:shrink-0">
                <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
                  {copyRejectionResolved ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-red-500/45 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-100 disabled:cursor-not-allowed sm:w-48"
                    >
                      <XCircle className="h-4 w-4" />
                      Rejected
                    </button>
                  ) : (
                    <>
                      {copyQualityBlocksReview && isEditable && <button type="button" onClick={() => { const input=document.getElementById('social-final-post-text'); input?.scrollIntoView({block:'center'}); input?.focus() }} className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-950">Edit final copy</button>}
                      <button
                        type="button"
                        onClick={() => {
	                          if (isDraftOnlyPilot) {
	                            void handleApproveAndNext()
	                            return
	                          }
	                          setShowConfirmModal(true)
	                        }}
	                        disabled={copyApprovalPrimaryDisabled}
	                        title={approveBlockedTitle}
	                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50 sm:w-48"
	                      >
                        {approving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        {copyReviewPrimaryLabel}
                      </button>
                      {isEditable && (
                        <button
                          type="button"
                          onClick={() => void handleReject()}
                          disabled={saving}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-red-500/45 px-4 py-2 text-sm font-semibold text-red-200 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50 sm:w-48"
                        >
                          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                          {copyRejectActionLabel}
                        </button>
                      )}
                      {copyRevisionActionButtons}
                    </>
                  )}
                </div>
                {copyGateActionHint && (
                  <p className="text-xs leading-5 text-emerald-50/75 sm:max-w-[32rem] sm:text-right">
                    {copyGateActionHint}
                  </p>
                )}
                <details className="text-xs leading-5 text-emerald-50/65 sm:max-w-[32rem]">
                  <summary className="cursor-pointer sm:text-right">About copy approval</summary>
                  <p className="mt-2">{copyReviewBoundaryCopy}</p>
                  <p className="mt-2">This does not publish, schedule, upload media, call platform providers, send Gmail, send SMS, or trigger external outreach.</p>
                </details>
              </div>
            </div>
	            {!copyRejectionResolved && copyApprovalDisabledReason && (
	              <p className="mt-2 rounded-md border border-amber-500/25 bg-gray-950/45 px-3 py-2 text-xs leading-5 text-amber-100">
	                {copyQualityBlocksReview ? 'Remove internal draft instructions before approval.' : copyApprovalDisabledReason}
	              </p>
	            )}
	            {copyRevisionFeedbackFields}
	          </section>
	        )}
	        {activeApprovalStep === 'copy' && !mobileDecisionMode && !isAcceleratedCampaignReview && (
	          <PractitionerContentReview item={item} finishedCopy={postText} />
	        )}
	        {isAgentSocialPilot && (
	          <section data-theme-surface="draft-only-packet" className="admin-console-card rounded-xl border border-radiant-gold/25 p-4 sm:p-5">
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,auto)] xl:items-start">
              <div className="min-w-0">
                <p className="admin-console-eyebrow">Agent Ops LinkedIn Pilot</p>
                <h2 className="mt-2 text-xl font-semibold text-foreground">Draft-only content packet</h2>
                <p className="mt-1 max-w-4xl text-sm leading-6 text-muted-foreground">
                  Current state for this draft. Supporting evidence and checklists are collapsed below.
                </p>
              </div>
              <div className="min-w-0 xl:text-right">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Overall</p>
                <span className={`mt-2 inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${GATE_STATE_CONFIG[overallGateState].className}`}>
                  {GATE_STATE_CONFIG[overallGateState].label}
                </span>
	                {nextReviewGate && (
	                  <button
	                    type="button"
	                    onClick={() => {
	                      handleReviewGateJump(nextReviewGate.step)
	                    }}
	                    className="mt-2 inline-flex text-xs text-blue-800 transition-colors hover:text-blue-700 dark:text-blue-300 dark:hover:text-blue-200"
	                  >
                    Next: {nextReviewGate.label}
                  </button>
                )}
              </div>
            </div>

            {!agentPilotPassToHuman && (
              <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm leading-6 text-amber-50">
                <p className="font-semibold">This draft is not ready for human approval yet.</p>
                <p className="mt-1 text-amber-100/85">
                  Current status: {(agentPilotGateStatus || 'research pending').replace(/_/g, ' ')}.
                </p>
                {agentPilotRequiredFixes.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {agentPilotRequiredFixes.slice(0, 4).map((fix) => <li key={fix}>- {fix}</li>)}
                  </ul>
                )}
              </div>
            )}

            <div className="mt-4 rounded-lg border border-border bg-muted/35 p-3">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Review path</p>
	                  <p className="mt-1 text-sm text-muted-foreground">Click a gate to open its review workspace.</p>
	                </div>
	                <nav aria-label="Social content review gates" className="flex flex-wrap gap-2 xl:max-w-4xl xl:justify-end">
	                  {reviewGateSummary.map((gate) => (
	                    <button
	                      key={`${gate.label}-${gate.step}`}
	                      type="button"
	                      onClick={() => {
	                        handleReviewGateJump(gate.step)
	                      }}
	                      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-transform hover:-translate-y-0.5 ${GATE_STATE_CONFIG[gate.state].className} ${
	                        activeApprovalStep === gate.step ? 'ring-1 ring-offset-1 ring-offset-background' : ''
	                      }`}
	                    >
                      {gate.label}: {GATE_STATE_CONFIG[gate.state].label}
                    </button>
                  ))}
                </nav>
              </div>
            </div>

	            {activeApprovalStep === 'context' && (
	            <>
	            <details id="social-supporting-context-gate" className="mt-4 scroll-mt-64 rounded-lg border border-silicon-slate/80 bg-background/35" open={contextMissingAfterCopyApproval}>
              <summary className="cursor-pointer list-none px-4 py-3">
                <span className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-sm font-semibold text-gray-200">
                    {contextRecorded ? 'Recorded context and source basis' : 'Context recovery required'}
                  </span>
                  <span className="flex flex-col gap-1 text-left sm:text-right">
                    <span className={`w-fit rounded-full border px-2 py-0.5 text-[10px] font-semibold sm:ml-auto ${GATE_STATE_CONFIG[supportingContextGateState].className}`}>
                      Context: {contextRecorded ? 'Recorded' : GATE_STATE_CONFIG[supportingContextGateState].label}
                    </span>
                    <span className="text-xs text-gray-500">
                      {supportingContextDetails.map((gate) => `${gate.label} ${GATE_STATE_CONFIG[gate.state].label.toLowerCase()}`).join(' · ')}
                    </span>
                  </span>
                </span>
              </summary>
              <div className="grid gap-3 border-t border-silicon-slate/70 p-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(18rem,0.8fr)]">
                <div className="rounded-lg border border-silicon-slate/80 bg-imperial-navy/35 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Provenance</p>
                  {protectedFacebookCalendarDraft ? (
                    <p className={`mt-3 text-sm leading-6 ${facebookSourceVerified ? 'text-emerald-200' : 'text-amber-200'}`}>
                      {facebookSourceVerified
                        ? `${asString(facebookSourceProof?.source_label)}: ${asString(facebookSourceProof?.source_summary)}`
                        : facebookSourceNextAction}
                    </p>
                  ) : (
                  <>
                  {contextSourcePacketPath && (
                    <p className="mt-2 truncate rounded-md border border-silicon-slate/70 bg-background/35 px-2 py-1 text-xs text-radiant-gold" title={contextSourcePacketPath}>
                      Source packet: {contextSourcePacketPath}
                    </p>
                  )}
                  <ul className="mt-3 space-y-2 text-sm text-gray-300">
                    {contextProvenanceEntries.slice(0, 4).map((entry) => (
                      <li key={entry} className="flex gap-2">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                        <span>{entry}</span>
                      </li>
                    ))}
                    {agentPilotProvenance.length === 0 && contextSourceLineage.length === 0 && (
                      <li className="text-gray-500">No provenance checklist attached.</li>
                    )}
                  </ul>
                  </>
                  )}
                </div>
                <div className="rounded-lg border border-silicon-slate/80 bg-imperial-navy/35 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Review Checklist</p>
                  <ul className="mt-3 space-y-2 text-sm text-gray-300">
                    {agentPilotApprovalChecklist.slice(0, 4).map((entry) => (
                      <li key={entry} className="flex gap-2">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                        <span>{entry}</span>
                      </li>
                    ))}
                    {agentPilotApprovalChecklist.length === 0 && (
                      <li className="text-gray-500">No approval checklist attached.</li>
                    )}
                  </ul>
                </div>
                <div className="rounded-lg border border-silicon-slate/80 bg-imperial-navy/35 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Visual Brief</p>
                  <p className="mt-3 text-sm leading-6 text-gray-300">
                    {agentPilotVisualBrief || 'No visual brief attached.'}
                  </p>
                  {agentPilotPacketId && (
                    <p className="mt-3 truncate text-xs text-gray-500" title={agentPilotPacketId}>
                      Packet {agentPilotPacketId}
                    </p>
                  )}
                </div>
              </div>
            </details>

            {isAgentSocialPilot && (
              <details className="mt-3 rounded-lg border border-silicon-slate/80 bg-background/35">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                  <span className="text-sm font-semibold text-gray-200">Content calibration</span>
                  <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1 text-xs text-amber-200">
                    {(agentPilotCalibrationStatus || 'needs operator context').replace(/_/g, ' ')}
                  </span>
                </summary>
                <div className="border-t border-silicon-slate/70 p-4">
                  <p className="text-sm leading-6 text-gray-300">
                    {agentPilotCalibration
                      ? 'Use this section to revise the draft against prior successful post patterns before it reaches publish review.'
                      : 'No calibration packet was seeded for this draft yet. Add a prior post, engagement signal, audience context, and revision request so Shaka can revise it in context.'}
                  </p>

                  {canMarkGoldStandardCalibrationReference && (
                    <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">Current post as benchmark</p>
                          <p className="mt-1 text-sm leading-6 text-amber-50/85">
                            Mark this approved post as a gold-standard reference when it sounds like you and should guide future Shaka revisions.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleMarkGoldStandard}
                          disabled={savingGoldStandard || isGoldStandardCalibrationReference}
                          className="inline-flex w-fit shrink-0 items-center justify-center gap-2 rounded-lg border border-amber-400/45 px-3 py-2 text-sm font-semibold text-amber-100 transition-colors hover:bg-amber-500/10 disabled:opacity-55"
                        >
                          {savingGoldStandard ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Star className="h-3.5 w-3.5" />}
                          {isGoldStandardCalibrationReference ? 'Gold standard' : 'Mark gold standard'}
                        </button>
                      </div>
                    </div>
                  )}

                  {hasAgentPilotCalibrationGuidance ? (
                    <>
                      <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
                        <div className="grid gap-2">
                          {agentPilotPriorPatterns.slice(0, 3).map((pattern) => {
                            const label = asString(pattern.label)
                            return (
                              <div key={label || asString(pattern.pattern)} className="rounded-md border border-silicon-slate/80 bg-imperial-navy/45 p-3">
                                <p className="text-sm font-semibold text-gray-100">{label || 'Prior success pattern'}</p>
                                <p className="mt-1 text-sm leading-6 text-gray-300">{asString(pattern.pattern)}</p>
                                <p className="mt-2 text-xs leading-5 text-gray-400"><span className="text-amber-300">Why it worked:</span> {asString(pattern.why_it_worked)}</p>
                                <p className="mt-1 text-xs leading-5 text-gray-400"><span className="text-amber-300">Use now:</span> {asString(pattern.reuse_guidance)}</p>
                              </div>
                            )
                          })}
                          {agentPilotPriorPatterns.length === 0 && (
                            <div className="rounded-md border border-silicon-slate/80 bg-imperial-navy/45 p-3 text-sm leading-6 text-gray-300">
                              No prior success patterns are attached yet.
                            </div>
                          )}
                        </div>
                        <div className="grid gap-3">
                          {agentPilotVoicePrinciples.length > 0 && (
                            <div className="rounded-md border border-silicon-slate/80 bg-imperial-navy/45 p-3">
                              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Voice Checks</p>
                              <ul className="mt-2 space-y-1 text-sm text-gray-300">
                                {agentPilotVoicePrinciples.slice(0, 5).map((entry) => <li key={entry}>• {entry}</li>)}
                              </ul>
                            </div>
                          )}
                          {agentPilotMissingContextPrompts.length > 0 && (
                            <div className="rounded-md border border-amber-500/25 bg-amber-500/10 p-3">
                              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">Context to Add</p>
                              <ul className="mt-2 space-y-1 text-sm text-amber-50/90">
                                {agentPilotMissingContextPrompts.slice(0, 4).map((entry) => <li key={entry}>• {entry}</li>)}
                              </ul>
                            </div>
                          )}
                        </div>
                      </div>
                      {agentPilotComparisonPrompt && (
                        <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm leading-6 text-amber-100">
                          {agentPilotComparisonPrompt}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="mt-3 rounded-md border border-silicon-slate/80 bg-imperial-navy/45 p-3 text-sm leading-6 text-gray-300">
                      No calibration notes are attached yet. Start by adding a prior successful post, what made it work, and what should change in this draft.
                    </div>
                  )}

                {hasAgentPilotRevisionReceipt && (
                  <div className="mt-4 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-4">
                    <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-200">Shaka Revision Receipt</p>
                        <p className="mt-1 text-sm leading-6 text-gray-300">
                          Shaka records what he understood before the revised draft replaces the text.
                        </p>
                      </div>
                      {agentPilotLatestRevisionCreatedAt && (
                        <span className="w-fit rounded-full border border-emerald-500/30 px-3 py-1 text-xs text-emerald-100">
                          {new Date(agentPilotLatestRevisionCreatedAt).toLocaleString()}
                        </span>
                      )}
                    </div>
                    {agentPilotRevisionRequest && (
                      <div className="mt-3 rounded-lg border border-emerald-500/20 bg-background/35 p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-200">Your request</p>
                        <p className="mt-2 text-sm leading-6 text-gray-200">{agentPilotRevisionRequest}</p>
                      </div>
                    )}
                    {agentPilotWhatHeard && (
                      <div className="mt-3 rounded-lg border border-emerald-500/20 bg-background/35 p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-200">What I heard</p>
                        <p className="mt-2 text-sm leading-6 text-gray-200">{agentPilotWhatHeard}</p>
                      </div>
                    )}
                    <div className="mt-3 grid gap-3 lg:grid-cols-2">
                      {agentPilotPlannedChanges.length > 0 && (
                        <div className="rounded-lg border border-emerald-500/20 bg-background/35 p-3">
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-200">Planned changes</p>
                          <ul className="mt-2 space-y-1 text-sm leading-6 text-gray-200">
                            {agentPilotPlannedChanges.map((change) => <li key={change}>• {change}</li>)}
                          </ul>
                        </div>
                      )}
                      {agentPilotRevisionNotes.length > 0 && (
                        <div className="rounded-lg border border-emerald-500/20 bg-background/35 p-3">
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-200">What changed</p>
                          <ul className="mt-2 space-y-1 text-sm leading-6 text-gray-200">
                            {agentPilotRevisionNotes.map((note) => <li key={note}>• {note}</li>)}
                          </ul>
                        </div>
                      )}
                      {agentPilotSeparateActions.length > 0 && (
                        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">Separate actions</p>
                          <ul className="mt-2 space-y-1 text-sm leading-6 text-amber-50/90">
                            {agentPilotSeparateActions.map((action) => <li key={action}>• {action}</li>)}
                          </ul>
                        </div>
                      )}
                      {agentPilotNotChanging.length > 0 && (
                        <div className="rounded-lg border border-silicon-slate/80 bg-background/35 p-3">
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Not changing</p>
                          <ul className="mt-2 space-y-1 text-sm leading-6 text-gray-300">
                            {agentPilotNotChanging.map((item) => <li key={item}>• {item}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>
                    {agentPilotQuestionsOrAmbiguity.length > 0 && (
                      <div className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">Questions or ambiguity</p>
                        <ul className="mt-2 space-y-1 text-sm leading-6 text-amber-50/90">
                          {agentPilotQuestionsOrAmbiguity.map((question) => <li key={question}>• {question}</li>)}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-4 rounded-lg border border-silicon-slate/80 bg-imperial-navy/45 p-4">
                  <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-300">Operator Feedback Loop</p>
                      <p className="mt-1 text-sm leading-6 text-gray-300">
                        Add the context Shaka should use to compare this draft against posts that already sounded right and performed well.
                      </p>
                    </div>
                    {agentPilotFeedbackUpdatedAt && (
                      <span className="w-fit rounded-full border border-gray-700 px-3 py-1 text-xs text-gray-400">
                        Saved {new Date(agentPilotFeedbackUpdatedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 rounded-lg border border-silicon-slate/80 bg-background/35 p-3">
                    <label className="mb-3 block text-xs font-medium uppercase tracking-[0.12em] text-gray-500">
                      Triggering event or recent proof
                      <textarea
                        value={calibrationFeedback.triggering_event}
                        onChange={(event) => updateCalibrationFeedback('triggering_event', event.target.value)}
                        disabled={!isEditable}
                        rows={3}
                        className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-200 disabled:opacity-60"
                        placeholder="Recent meeting, shipped feature, client-safe project, Chronicle observation, or build that explains why this post exists now."
                      />
                    </label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Successful Post References</p>
                        <p className="mt-1 text-sm leading-6 text-gray-300">
                          Add posts that sounded right, performed well, or captured the perspective this draft should match.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={addCalibrationSuccessExample}
                        disabled={!isEditable}
                        className="inline-flex w-fit items-center gap-2 rounded-lg border border-amber-500/40 px-3 py-2 text-sm text-amber-200 transition-colors hover:bg-amber-500/10 disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add reference
                      </button>
                    </div>
                    {isAgentSocialPilot && (
                      <div className="mt-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
                        <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-emerald-200">Reusable calibration library</p>
                            <p className="mt-1 text-sm leading-6 text-emerald-50/80">
                              Select up to three approved voice patterns for Shaka to compare against, then add any that need manual editing.
                            </p>
                          </div>
                          {loadingCalibrationLibrary && (
                            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-400/25 px-2 py-0.5 text-xs text-emerald-100">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              Loading
                            </span>
                          )}
                        </div>
                        {calibrationLibraryUnavailable && (
                          <p className="mt-2 text-xs leading-5 text-amber-200">
                            Calibration library unavailable. Manual references still work.
                          </p>
                        )}
                        {!loadingCalibrationLibrary && calibrationLibraryReferences.length === 0 && !calibrationLibraryUnavailable && (
                          <p className="mt-2 text-xs leading-5 text-emerald-50/65">
                            No reusable references are available for this platform yet.
                          </p>
                        )}
                        {calibrationLibraryReferences.length > 0 && (
                          <div className="mt-3 grid gap-2 lg:grid-cols-2">
                            {calibrationLibraryReferences.map((reference) => {
                              const sourceLabel = `${reference.label} (${reference.provenance})`
                              const alreadyAdded = calibrationFeedback.success_examples.some((example) => (
                                example.source_label.trim() === sourceLabel
                                || example.source_label.trim() === reference.label
                                || example.reference_id === reference.id
                              ))
                              const isGoldStandardReference = reference.curation_status === 'gold_standard'
                              const selectedForComparison = selectedComparisonReferenceIds.includes(reference.id)
                              return (
                                <div
                                  key={reference.id}
                                  className={`rounded-lg border p-3 ${selectedForComparison ? 'border-amber-300/60 bg-amber-500/10' : isGoldStandardReference ? 'border-amber-400/35 bg-amber-500/10' : 'border-emerald-400/20 bg-background/35'}`}
                                >
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <p className="text-sm font-semibold text-emerald-50">{reference.label}</p>
                                        {isGoldStandardReference && (
                                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/35 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-100">
                                            <Star className="h-3 w-3" />
                                            Gold
                                          </span>
                                        )}
                                      </div>
                                      <p className={`mt-1 text-xs uppercase tracking-[0.12em] ${isGoldStandardReference ? 'text-amber-100/75' : 'text-emerald-100/70'}`}>
                                        {reference.content_pillar}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={() => toggleCalibrationComparisonReference(reference)}
                                        disabled={!isEditable || (!selectedForComparison && selectedComparisonReferenceIds.length >= 3)}
                                        className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${selectedForComparison ? 'border-amber-300/55 bg-amber-400 text-slate-950' : 'border-amber-400/35 text-amber-100 hover:bg-amber-500/10'}`}
                                      >
                                        {selectedForComparison ? <CheckCircle2 className="h-3 w-3" /> : <Star className="h-3 w-3" />}
                                        {selectedForComparison ? 'Comparing' : 'Compare'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => addCalibrationLibraryReference(reference)}
                                        disabled={!isEditable || alreadyAdded}
                                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-400/35 px-2.5 py-1.5 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/10 disabled:opacity-50"
                                      >
                                        {alreadyAdded ? <CheckCircle2 className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                                        {alreadyAdded ? 'Added fields' : 'Add fields'}
                                      </button>
                                    </div>
                                  </div>
                                  <p className="mt-2 line-clamp-3 text-xs leading-5 text-emerald-50/75">
                                    {reference.why_it_worked}
                                  </p>
                                  <p className="mt-2 text-[11px] leading-5 text-emerald-50/55">
                                    {reference.engagement_signal}
                                  </p>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    {selectedComparisonReferences.length > 0 && (
                      <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-500/5 p-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">Side-by-side comparison packet</p>
                            <p className="mt-1 text-sm leading-6 text-amber-50/80">
                              Shaka will compare this draft against {selectedComparisonReferences.length} selected benchmark{selectedComparisonReferences.length === 1 ? '' : 's'}{selectedGoldComparisonCount ? `, including ${selectedGoldComparisonCount} gold-standard reference${selectedGoldComparisonCount === 1 ? '' : 's'}` : ''}.
                            </p>
                          </div>
                          <span className="w-fit rounded-full border border-amber-300/35 px-3 py-1 text-xs text-amber-100">
                            Draft-only critique
                          </span>
                        </div>
                        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                          <div className="rounded-lg border border-silicon-slate/70 bg-background/35 p-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Current draft opening</p>
                            <p className="mt-2 text-sm leading-6 text-gray-200">{currentDraftComparisonExcerpt}</p>
                          </div>
                          <div className="space-y-2">
                            {selectedComparisonReferences.map((reference) => (
                              <div key={reference.id} className="rounded-lg border border-amber-300/20 bg-background/35 p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-sm font-semibold text-amber-50">{reference.label}</p>
                                  <button
                                    type="button"
                                    onClick={() => toggleCalibrationComparisonReference(reference)}
                                    className="inline-flex items-center rounded-full border border-amber-300/30 px-2.5 py-1 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/10"
                                  >
                                    Remove
                                  </button>
                                </div>
                                <p className="mt-2 text-xs leading-5 text-amber-50/75">{reference.why_it_worked}</p>
                                <p className="mt-1 text-[11px] leading-5 text-amber-50/55">{reference.engagement_signal}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                    <div className="mt-3 grid gap-3">
                      {calibrationFeedback.success_examples.map((example, index) => (
                        <div key={index} className="rounded-lg border border-silicon-slate/80 bg-imperial-navy/45 p-3">
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-300">
                              Reference {index + 1}
                            </p>
                            <button
                              type="button"
                              onClick={() => removeCalibrationSuccessExample(index)}
                              disabled={!isEditable || calibrationFeedback.success_examples.length === 1}
                              className="inline-flex items-center gap-1 rounded-md border border-gray-700 px-2 py-1 text-xs text-gray-400 transition-colors hover:border-red-400/60 hover:text-red-200 disabled:opacity-40"
                              aria-label={`Remove reference ${index + 1}`}
                            >
                              <Trash2 className="h-3 w-3" />
                              Remove
                            </button>
                          </div>
                          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                            <label className="block text-xs font-medium uppercase tracking-[0.12em] text-gray-500">
                              Source or label
                              <input
                                value={example.source_label}
                                onChange={(event) => updateCalibrationSuccessExample(index, 'source_label', event.target.value)}
                                disabled={!isEditable}
                                className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case tracking-normal text-gray-200 disabled:opacity-60"
                                placeholder="LinkedIn post, date, topic, or link"
                              />
                            </label>
                            <label className="block text-xs font-medium uppercase tracking-[0.12em] text-gray-500">
                              Why it worked
                              <input
                                value={example.why_it_worked}
                                onChange={(event) => updateCalibrationSuccessExample(index, 'why_it_worked', event.target.value)}
                                disabled={!isEditable}
                                className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case tracking-normal text-gray-200 disabled:opacity-60"
                                placeholder="Strong comments, better hook, clearer point of view..."
                              />
                            </label>
                            <label className="block text-xs font-medium uppercase tracking-[0.12em] text-gray-500">
                              Engagement signal
                              <textarea
                                value={example.engagement_signal}
                                onChange={(event) => updateCalibrationSuccessExample(index, 'engagement_signal', event.target.value)}
                                disabled={!isEditable}
                                rows={3}
                                className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-200 disabled:opacity-60"
                                placeholder="Views, likes, comments, saves, or why you felt comfortable posting it."
                              />
                            </label>
                            <label className="block text-xs font-medium uppercase tracking-[0.12em] text-gray-500">
                              Post excerpt
                              <textarea
                                value={example.post_excerpt}
                                onChange={(event) => updateCalibrationSuccessExample(index, 'post_excerpt', event.target.value)}
                                disabled={!isEditable}
                                rows={3}
                                className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-200 disabled:opacity-60"
                                placeholder="Paste the passage Shaka should compare against."
                              />
                            </label>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="mt-3 grid gap-3 lg:grid-cols-2">
                    <label className="block text-xs font-medium uppercase tracking-[0.12em] text-gray-500">
                      Overall engagement context
                      <textarea
                        value={calibrationFeedback.engagement_signal}
                        onChange={(event) => updateCalibrationFeedback('engagement_signal', event.target.value)}
                        disabled={!isEditable}
                        rows={3}
                        className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-200 disabled:opacity-60"
                        placeholder="What performance pattern or audience response should Shaka optimize for?"
                      />
                    </label>
                    <label className="block text-xs font-medium uppercase tracking-[0.12em] text-gray-500">
                      Audience and desired reaction
                      <textarea
                        value={calibrationFeedback.audience_context}
                        onChange={(event) => updateCalibrationFeedback('audience_context', event.target.value)}
                        disabled={!isEditable}
                        rows={3}
                        className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-200 disabled:opacity-60"
                        placeholder="Who should this speak to, and what should they feel or do after reading?"
                      />
                    </label>
                    <label className="block text-xs font-medium uppercase tracking-[0.12em] text-gray-500">
                      Revision request
                      <textarea
                        value={calibrationFeedback.revision_request}
                        onChange={(event) => updateCalibrationFeedback('revision_request', event.target.value)}
                        disabled={!isEditable}
                        rows={3}
                        className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-200 disabled:opacity-60"
                        placeholder="What should Shaka change in the next draft?"
                      />
                    </label>
                    <label className="block text-xs font-medium uppercase tracking-[0.12em] text-gray-500 lg:col-span-2">
                      Claims or boundaries to avoid
                      <textarea
                        value={calibrationFeedback.claim_boundaries}
                        onChange={(event) => updateCalibrationFeedback('claim_boundaries', event.target.value)}
                        disabled={!isEditable}
                        rows={3}
                        className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-950/70 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-200 disabled:opacity-60"
                        placeholder="Private details, unsupported claims, client references, or angles that should stay out."
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs leading-5 text-gray-500">
                      Saved feedback stays inside this draft packet and does not publish, schedule, DM, or send anything externally.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSaveCalibrationFeedback}
                        disabled={!isEditable || savingCalibration || !hasCalibrationFeedbackInput}
                        className="inline-flex items-center gap-2 rounded-lg border border-amber-500/40 px-3 py-2 text-sm text-amber-200 transition-colors hover:bg-amber-500/10 disabled:opacity-50"
                      >
                        {savingCalibration ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        Save feedback
                      </button>
                      <button
                        type="button"
                        onClick={handleGenerateCalibrationRevision}
                        disabled={!isEditable || savingCalibration || revisingCalibration || !hasCalibrationFeedbackInput}
                        className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:opacity-50"
                      >
                        {revisingCalibration ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                        Revise with feedback
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              </details>
            )}

	            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
              {agentPilotGoalId && (
                <Link
                  href={`/admin/agents/standup?goal=${encodeURIComponent(agentPilotGoalId)}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-amber-600/45 px-3 py-2 text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-500/40 dark:text-amber-200 dark:hover:bg-amber-500/10"
                >
                  Open goal session <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}
              <Link
                href="/admin/agents/swarm-board"
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-foreground transition-colors hover:border-radiant-gold/45 hover:bg-muted"
              >
                View Kanban tasks <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              {agentPilotOpenBrainReferences.length > 0 && (
                <Link
                  href="/admin/agents/open-brain"
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-foreground transition-colors hover:border-radiant-gold/45 hover:bg-muted"
                >
                  Open Brain references <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}
	            </div>
	            </>
	            )}
	          </section>
	        )}

          {!previewFixtureReadOnly && Boolean(isAgentSocialPilot || outlierQaState || outlierEvidencePacket) && (
            <OutlierEvidenceScorecard packet={outlierEvidencePacket} qaState={outlierQaState} />
          )}

	        {isDraftOnlyPilot && (
	          <section data-theme-surface="campaign-copy-review" className="admin-console-card rounded-xl border border-amber-500/25 p-4">
	            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
	              <div className="min-w-0">
	                <p className="admin-console-eyebrow">Campaign Copy Review</p>
	                <div className="mt-2 flex flex-wrap items-center gap-2">
	                  <h2 className="text-lg font-semibold text-foreground">
	                    Draft {reviewQueueItems.length ? normalizedReviewQueueIndex + 1 : 1} of {reviewQueueItems.length || 1}
	                  </h2>
	                  <span className="rounded-full border border-amber-600/35 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
	                    {loadingReviewQueue ? 'Syncing queue' : `${remainingReviewDraftCount} draft${remainingReviewDraftCount === 1 ? '' : 's'} remaining`}
	                  </span>
	                </div>
	                <p className="mt-1 max-w-3xl truncate text-sm text-muted-foreground">
	                  {getReviewQueueLabel(item, normalizedReviewQueueIndex)}
	                </p>
	                <p className="mt-1 text-xs text-muted-foreground">
	                  {asString(ragContext?.campaign_name) || reviewQueueLabel.replace(/^campaign /, 'Campaign ')}
	                </p>
	              </div>
	              <div className="flex flex-wrap items-center gap-2">
	                <button
	                  data-read-only-safe-action
	                  type="button"
	                  onClick={() => previousReviewQueueItem && navigateToReviewQueueItem(previousReviewQueueItem.id)}
	                  disabled={!previousReviewQueueItem}
	                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground transition-colors hover:border-radiant-gold/45 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
	                >
	                  <ChevronLeft className="h-4 w-4" />
	                  Previous
	                </button>
	                <button
	                  data-read-only-safe-action
	                  type="button"
	                  onClick={() => nextReviewQueueItem && navigateToReviewQueueItem(nextReviewQueueItem.id)}
	                  disabled={!nextReviewQueueItem}
	                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground transition-colors hover:border-radiant-gold/45 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
	                >
	                  Next
	                  <ChevronRight className="h-4 w-4" />
	                </button>
	              </div>
	            </div>
	          </section>
	        )}

		        <div aria-label="Social content approval process" data-theme-surface="approval-process" className="admin-console-card social-approval-process rounded-xl border p-2">
		          <div className="social-approval-step-grid">
		          {approvalStepTabs.map((tab, index) => {
		            const isActive = activeApprovalStep === tab.step
		            return (
		              <div key={tab.step} className="flex min-w-0 items-stretch">
		                <button
	                  data-read-only-safe-action
		                  type="button"
		                  aria-label={`Approval step ${index + 1}: ${tab.label}`}
		                  aria-current={isActive ? 'step' : undefined}
		                  onClick={() => setApprovalStep(tab.step)}
		                  className={`grid min-h-[5.5rem] w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] content-start items-start gap-x-2 gap-y-1 rounded-lg border px-2.5 py-2.5 text-left text-sm font-medium transition-all ${
		                    isActive
		                      ? 'border-green-600/55 bg-green-100 text-green-950 shadow-inner shadow-green-900/10 dark:border-green-500/55 dark:bg-green-600/25 dark:text-green-100 dark:shadow-green-950/30'
		                      : 'border-border bg-background/60 text-muted-foreground hover:border-radiant-gold/40 hover:bg-muted hover:text-foreground'
		                  }`}
		                >
		                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold ${
		                    isActive
		                      ? 'border-green-600/45 bg-green-200 text-green-950 dark:border-green-300/45 dark:bg-green-400/20 dark:text-green-50'
		                      : 'border-border bg-muted text-muted-foreground'
		                  }`}>
		                    {index + 1}
		                  </span>
		                  <span className="min-w-0 self-center">
		                    <span className="block break-words leading-snug">{tab.label}</span>
		                    <span className="mt-0.5 block break-words text-[11px] font-normal leading-snug opacity-75">{tab.description}</span>
		                  </span>
		                  <span className={`col-start-2 w-fit max-w-full whitespace-normal rounded-full border px-1.5 py-0.5 text-[10px] font-semibold leading-snug ${tab.displayStateClassName ?? GATE_STATE_CONFIG[tab.state].className}`}>
		                    {tab.displayStateLabel ?? GATE_STATE_CONFIG[tab.state].label}
		                  </span>
		                </button>
		              </div>
		            )
		          })}
		          </div>
		        </div>
            <details open={canPrepareCurrentStageReview || undefined} data-theme-surface="approval-details" className="rounded-xl border border-border bg-card p-4 text-card-foreground" aria-label="Current approval step details">
              <summary className="cursor-pointer text-sm font-semibold text-foreground">Approval details · {activeApprovalStepDetail.title}</summary>
              <div className="grid gap-3 xl:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,0.9fr))]">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-radiant-gold">What this means</p>
                  <h2 className="mt-1 text-lg font-semibold text-foreground">{activeApprovalStepDetail.title}</h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{activeApprovalStepDetail.body}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/40 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Owner</p>
                  <p className="mt-2 text-sm font-semibold text-foreground">{activeApprovalStepDetail.owner}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/40 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Last update</p>
                  <p className="mt-2 text-sm text-foreground">{activeApprovalStepDetail.lastUpdate}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/40 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Waiting on you?</p>
                  <p className="mt-2 text-sm font-semibold text-foreground">{activeApprovalStepDetail.waitingOnYou}</p>
                </div>
                <div className="rounded-lg border border-border bg-muted/40 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Canonical work</p>
                  <Link
                    href={canonicalDecisionQueueHref}
                    className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-radiant-gold hover:underline"
                  >
                    Decision Queue
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
              <div className="mt-3 rounded-lg border border-border bg-muted/40 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Next action</p>
                <p className="mt-1 text-sm leading-6 text-foreground">{activeApprovalStepDetail.nextAction}</p>
              </div>
              {canPrepareCurrentStageReview && (
                <div className="mt-3 flex flex-col gap-3 rounded-lg border border-radiant-gold/35 bg-radiant-gold/10 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Prepare the current internal decision</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      Creates an idempotent, version-bound Decision Queue packet. Provider calls, uploads, scheduling, publishing, and external sends remain disabled.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="prepare-stage-review"
                    onClick={handlePrepareStageReview}
                    disabled={preparingStageReview}
                    className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-lg border border-radiant-gold/50 bg-radiant-gold px-4 py-2 text-sm font-semibold text-black transition-colors hover:bg-radiant-gold/90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {preparingStageReview ? 'Preparing...' : 'Prepare Decision Queue packet'}
                  </button>
                </div>
              )}
            </details>

	        {/* ================================================================ */}
        {/* SECTION 1: Content (two-col on lg: edit fields + preview)        */}
        {/* ================================================================ */}
	        {(activeApprovalStep === 'copy' || activeApprovalStep === 'visuals') && (
	        <div className={id === DARK_CASTLE_VISUAL_QA_ID || channelVideoPacket || campaignReviewPacket?.channel === 'youtube' || acceleratedCampaignReview ? 'grid grid-cols-1 gap-6' : 'grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,0.45fr)]'}>
	          <div className="min-w-0 space-y-4">
	            {/* Post text */}
	            {activeApprovalStep === 'copy' && (
	            <div id="social-copy-editor" className="scroll-mt-64 rounded-xl border border-gray-800 bg-gray-900 p-4">
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="admin-console-eyebrow">Copy Fields</p>
                  <h2 className="mt-1 text-lg font-semibold text-gray-100">Draft body and metadata</h2>
                </div>
                <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[10px] font-semibold ${GATE_STATE_CONFIG[copyGateState].className}`}>
                  Copy: {GATE_STATE_CONFIG[copyGateState].label}
                </span>
              </div>
              {copyQualityBlocksReview && (
                <div className="mb-3 rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-sm leading-6 text-red-50">
                  <p className="font-semibold">Final copy quality gate blocked approval</p>
                  <p className="mt-1 text-red-50/80">{copyQualityGate.recoveryAction}</p>
                  <ul className="mt-2 space-y-1 text-xs leading-5 text-red-50/75">
                    {copyQualityGate.findings.slice(0, 4).map((finding, index) => (
                      <li key={`${finding.code}-${finding.field}-${index}`}>
                        {finding.label} in {finding.field}: {finding.excerpt}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {isAgentSocialPilot && (
                <div className="mb-4 rounded-lg border border-blue-500/25 bg-blue-500/10 p-3">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-blue-200">
                        <Lightbulb className="h-3.5 w-3.5" />
                        LinkedIn topics from Agentic Backlog
                      </p>
                      <p className="mt-1 text-sm leading-6 text-blue-50/85">
                        Choose an approved, source-backed topic for this draft.
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
                      <span className="rounded-full border border-blue-400/35 px-2 py-0.5 text-[10px] font-semibold text-blue-100">
                        {loadingTopicBacklog ? 'Loading backlog' : `${displayedTopicBacklogItems.length} LinkedIn-ready`}
                      </span>
                      <span className="rounded-full border border-blue-400/25 px-2 py-0.5 text-[10px] text-blue-50/75">
                        Weekday scan
                      </span>
                      {activeTopicCoverageReport && (
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${topicCoverageReady ? 'border-emerald-400/35 text-emerald-100' : 'border-amber-400/35 text-amber-100'}`}>
                          Coverage: {topicCoverageReady ? 'ready' : 'blocked'}
                        </span>
                      )}
                    </div>
                  </div>
                  {topicCoverageProducts.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Required product coverage">
                      {topicCoverageProducts.map((product) => {
                        const ready = asString(product.status) === 'ready'
                        return (
                          <span
                            key={asString(product.product_id)}
                            className={`rounded-full border px-2 py-0.5 text-[10px] ${ready ? 'border-emerald-400/30 text-emerald-100' : 'border-amber-400/35 text-amber-100'}`}
                            title={asString(product.blocker) || `${asStringArray(product.receipt_ids).length} approved receipt(s)`}
                          >
                            {asString(product.label)}: {ready ? 'covered' : 'needs receipt'}
                          </span>
                        )
                      })}
                    </div>
                  )}
                  {topicCoverageSourceCollections.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Approved source scan coverage">
                      {topicCoverageSourceCollections.map((collection) => {
                        const ready = asString(collection.status) === 'ready'
                        const sourceGroup = asString(collection.source_group)
                        return (
                          <span
                            key={sourceGroup}
                            className={`rounded-full border px-2 py-0.5 text-[10px] ${ready ? 'border-blue-400/25 text-blue-50/75' : 'border-amber-400/35 text-amber-100'}`}
                            title={asString(collection.blocker) || `${String(collection.receipt_count ?? 0)} approved receipt(s)`}
                          >
                            {sourceGroup.replace(/_/g, ' ')}: {ready ? String(collection.receipt_count ?? 0) : 'scan blocked'}
                          </span>
                        )
                      })}
                    </div>
                  )}
                  {topicCoverageBlockers.length > 0 && (
                    <details className="mt-2 rounded-lg border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-xs text-amber-50">
                      <summary className="cursor-pointer font-semibold">Resolve {topicCoverageBlockers.length} source coverage blocker(s)</summary>
                      <ul className="mt-2 space-y-1 leading-5 text-amber-50/80">
                        {topicCoverageBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
                      </ul>
                    </details>
                  )}
                  {topicBacklogUnavailable && (
                    <p className="mt-2 text-xs text-amber-200">
                      Backlog migration pending. The central Agentic Backlog will populate this after deployment.
                    </p>
                  )}
                  {!topicBacklogUnavailable && displayedTopicBacklogItems.length === 0 && !loadingTopicBacklog && (
                    <p className="mt-2 text-xs text-blue-50/65">
                      No LinkedIn-filtered topics are available yet. Shaka&apos;s scheduled scan will populate the central Agentic Backlog.
                    </p>
                  )}
                  {usingDraftTopicFallback && agentPilotTopicTriggerGeneratedAt && (
                    <p className="mt-2 text-xs text-blue-50/65">
                      Showing the last draft-local topic packet from {new Date(agentPilotTopicTriggerGeneratedAt).toLocaleString()} until the standing backlog is populated.
                    </p>
                  )}
                  {usingDraftTopicFallback && agentPilotTopicTriggerStatus && (
                    <p className="mt-1 text-xs text-blue-50/60">
                      Packet status: {agentPilotTopicTriggerStatus.replace(/_/g, ' ')}
                    </p>
                  )}
                  {usingDraftTopicFallback && agentPilotTopicTriggerCounts && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {Object.entries(agentPilotTopicTriggerCounts)
                        .filter(([, value]) => Number(value) > 0)
                        .map(([key, value]) => (
                          <span key={key} className="rounded-full border border-blue-400/25 px-2 py-0.5 text-[10px] text-blue-50/75">
                            {key.replace(/_/g, ' ')}: {String(value)}
                          </span>
                        ))}
                    </div>
                  )}
                  {loadingTopicBacklog && displayedTopicBacklogItems.length === 0 && (
                    <div className="mt-3 flex items-center gap-2 text-sm text-blue-50/70">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading central Shaka insight backlog
                    </div>
                  )}
                  {displayedTopicBacklogItems.length > 0 && (
                    <div className="mt-3 grid gap-2">
                      {displayedTopicBacklogItems.map((candidate, index) => {
                        const title = asString(candidate.title) || `Topic ${index + 1}`
                        const sensitivity = asString(candidate.sensitivity) || 'needs_review'
                        const isSelectedTopic = selectedTopicBacklogId === asString(candidate.id)
                        const candidateReceiptsReady = Array.isArray(candidate.source_receipts) && candidate.source_receipts.length > 0 && topicCoverageReady
                        return (
                          <div key={asString(candidate.id) || `${title}-${index}`} className="rounded-lg border border-blue-400/20 bg-background/35 p-3">
                            <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-semibold text-blue-50">{title}</p>
                                  <span className="rounded-full border border-blue-400/25 px-2 py-0.5 text-[10px] text-blue-100">
                                    {sensitivity.replace(/_/g, ' ')}
                                  </span>
                                  {isSelectedTopic && (
                                    <span className="rounded-full border border-emerald-400/35 px-2 py-0.5 text-[10px] text-emerald-100">
                                      Selected
                                    </span>
                                  )}
                                  {asString(candidate.priority_tier) && (
                                    <span className="rounded-full border border-violet-400/25 px-2 py-0.5 text-[10px] text-violet-100">
                                      {asString(candidate.priority_tier)} priority · {String(candidate.priority_score ?? 0)}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1 text-sm leading-6 text-blue-50/85">
                                  {asString(candidate.triggering_event)}
                                </p>
                                {asString(candidate.why_vambah_can_speak) && (
                                  <p className="mt-1 text-xs leading-5 text-blue-50/70">
                                    Why you can speak on it: {asString(candidate.why_vambah_can_speak)}
                                  </p>
                                )}
                                {asString(candidate.suggested_hook) && (
                                  <p className="mt-1 text-xs leading-5 text-blue-50/70">
                                    Hook: {asString(candidate.suggested_hook)}
                                  </p>
                                )}
                                <details className="mt-2 text-xs text-blue-50/70">
                                  <summary className="cursor-pointer font-medium text-blue-100">Receipts and boundaries</summary>
                                  <div className="mt-2 space-y-1.5 border-l border-blue-400/20 pl-3">
                                    <p>{asStringArray(candidate.product_ids).map((id) => id.replace(/_/g, ' ')).join(' · ') || 'No required product tag'}</p>
                                    <p>{Array.isArray(candidate.source_receipts) ? candidate.source_receipts.length : 0} approved source receipt(s)</p>
                                    {asStringArray(candidate.priority_reasons).map((reason) => <p key={reason}>{reason}</p>)}
                                    {asStringArray(candidate.claim_boundaries).map((boundary) => <p key={boundary}>Boundary: {boundary}</p>)}
                                  </div>
                                </details>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleUseTopicTrigger(candidate)}
                                disabled={isSelectedTopic || !candidateReceiptsReady}
                                title={candidateReceiptsReady ? 'Use this source-backed topic' : 'Approve the missing source receipts and required product coverage before selecting this topic'}
                                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-400 px-3 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-blue-300 disabled:opacity-60"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {isSelectedTopic ? 'Selected' : candidateReceiptsReady ? 'Use topic' : 'Receipts required'}
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
              <label htmlFor="social-final-post-text" className="mb-2 block text-sm font-medium text-gray-400">{copyFieldLabel}</label>
              <AutoSizingScriptTextarea
                id="social-final-post-text"
                data-social-script-editor="post-text"
                value={postText}
                onChange={(e) => setPostText(e.target.value)}
                disabled={!isEditable}
                className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-2 text-sm text-gray-200 disabled:opacity-60"
              />
              <div className="flex justify-between mt-1">
                <span className="text-xs text-gray-500">{postText.length} characters</span>
                <span className="text-right text-xs text-gray-500">{copyLengthGuidance}</span>
              </div>
              {item.copy_revision && (item.copy_revision.release_locked || item.status === 'approved') && (
                <button type="button" onClick={() => handleReviewGateJump('submit')} className="mt-3 rounded-lg border border-amber-400/40 px-3 py-2 text-sm text-amber-100">
                  {item.copy_revision.release_locked ? 'Copy locked · Review platform gate' : 'Copy approved · Review platform gate'}
                </button>
              )}
              {copyRejectionResolved && (
                <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">
                        <RefreshCw className="h-3.5 w-3.5" />
                        Copy revision
                      </p>
                      <p className="mt-1 text-sm leading-6 text-amber-50/85">
                        {item.copy_revision?.release_locked
                          ? 'Release evidence locks this copy. Open the platform gate to review its status.'
                          : item.copy_revision?.worker === 'not_configured'
                          ? 'Manual edit needed. No revision worker is connected. Edit the copy above, then return it to review.'
                          : 'Revise the draft above, then return it to copy review. This only reopens editorial review; it does not approve, publish, schedule, or call providers.'}
                      </p>
                      {item.copy_revision?.feedback && <p className="mt-1 text-sm text-amber-100">Feedback: {item.copy_revision.feedback}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={handleReturnCopyToReview}
                      disabled={returningCopyToReview || !postText.trim() || item.copy_revision?.release_locked || (Boolean(item.copy_revision) && !canReturnCopyToReview)}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {returningCopyToReview ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      Return to Copy Review
                    </button>
                    {item.copy_revision && !canReturnCopyToReview && !item.copy_revision.release_locked && <p className="text-xs text-amber-100">Change the copy before returning it to review.</p>}
                  </div>
                </div>
              )}
              {copyHasBlockingAcronymIssues && (
                <div className="mt-4 rounded-lg border border-amber-500/35 bg-amber-500/10 p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">
                        <FileText className="h-3.5 w-3.5" />
                        Copy readiness
                      </p>
                      <p className="mt-1 text-sm leading-6 text-amber-50/85">
                        This draft has a content rule that should be corrected before approval.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExpandKnownAcronyms}
                      disabled={!isEditable}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Write out known acronyms
                    </button>
                  </div>
                  <div className="mt-3 grid gap-2 md:grid-cols-2">
                    {acronymClarityIssues.map((issue) => (
                      <div
                        key={issue.label}
                        className={`rounded-lg border px-3 py-2 ${
                          issue.status === 'ready'
                            ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-50'
                            : 'border-amber-500/25 bg-gray-950/35 text-amber-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-semibold">{issue.label}</p>
                          <span className="rounded-full border border-current/25 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em]">
                            {issue.status === 'ready' ? 'Written out' : 'Needs expansion'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-5 opacity-80">
                          {issue.firstUse} · {issue.context}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-gray-400 mb-1">CTA Text</label>
                  <input
                    type="text"
                    value={ctaText}
                    onChange={(e) => setCtaText(e.target.value)}
                    disabled={!isEditable}
                    placeholder={readOnlySocialVisualBacklogQaFixture ? 'Saved CTA withheld in this local fixture' : "e.g. DM me 'AUDIT' for the free framework"}
                    className="w-full bg-gray-800 text-gray-200 border border-gray-700 rounded-lg px-3 py-2 text-sm disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-400 mb-1">CTA URL</label>
                  <input
                    type="url"
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    disabled={!isEditable}
                    placeholder="https://amadutown.com/..."
                    className="w-full bg-gray-800 text-gray-200 border border-gray-700 rounded-lg px-3 py-2 text-sm disabled:opacity-60"
                  />
                </div>
              </div>
              <div className="mt-4">
                <label className="block text-sm font-medium text-gray-400 mb-1">Hashtags (comma-separated)</label>
                <input
                  type="text"
                  value={hashtags}
                  onChange={(e) => setHashtags(e.target.value)}
                  disabled={!isEditable}
                  placeholder={readOnlySocialVisualBacklogQaFixture ? 'Saved tags withheld in this local fixture' : 'automation, business, AI'}
                  className="w-full bg-gray-800 text-gray-200 border border-gray-700 rounded-lg px-3 py-2 text-sm disabled:opacity-60"
                />
              </div>
	            </div>
	            )}

	            {/* Visual Media section (single image or carousel) */}
	            {activeApprovalStep === 'visuals' && !isAcceleratedCampaignReview && (
	            <>
	            <div id="social-visual-assets-gate" data-theme-surface="visual-assets" className="scroll-mt-64 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
              {item.copy_revision && !item.copy_revision.release_locked && (
                <details className="mb-4 rounded-lg border border-amber-500/30 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-amber-900 dark:text-amber-100">Attach an existing image</summary>
                  <div className="mt-3 space-y-3">
                    <p className="text-xs text-muted-foreground">Use the approved graphic. Attachment keeps copy approval; visual and privacy review remain pending.</p>
                    <label className="block text-sm">Image file<input aria-label="Existing image file" type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={attachingImage} onChange={event=>setSelectedImageFile(event.target.files?.[0]??null)} className="mt-1 block w-full min-w-0 text-xs" /></label>
                    <label className="block text-sm">Or stored image URL<input aria-label="Stored image URL" type="url" value={existingImageUrl} disabled={attachingImage||Boolean(selectedImageFile)} onChange={event=>setExistingImageUrl(event.target.value)} placeholder="Existing social-content storage URL" className="mt-1 w-full min-w-0 rounded border border-border bg-background p-2 text-sm text-foreground placeholder:text-muted-foreground" /></label>
                    <label className="block text-sm">Source or approval reference<input aria-label="Image source or approval reference" value={imageSourceNote} onChange={event=>setImageSourceNote(event.target.value)} disabled={attachingImage} className="mt-1 w-full min-w-0 rounded border border-border bg-background p-2 text-sm text-foreground" /></label>
                    {imageAttachmentError && <p role="alert" className="text-sm text-red-800 dark:text-red-300">{imageAttachmentError}</p>}
                    <button type="button" onClick={()=>void handleAttachExistingImage()} disabled={attachingImage||!imageSourceNote.trim()||(!selectedImageFile&&!existingImageUrl.trim())} className="w-full rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">{attachingImage?'Attaching…':selectedImageFile?'Upload and attach image':'Attach stored image'}</button>
                  </div>
                </details>
              )}
              {canEditVisualProduction && (
                <div data-theme-surface="visual-production" className="mb-4 rounded-lg border border-amber-600/30 bg-amber-50 p-4 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-50">
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
	                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-800 dark:text-amber-200">Visual Production</p>
	                        <p className="mt-1 text-sm leading-6 text-amber-950/90 dark:text-amber-50/90">
                          {hasApprovedReviewContract && deterministicVisualRender?.state === 'current'
                            ? isDarkCastleCorrectionCandidate ? 'Corrected gameplay wording and image are bound for read-only review. Copy and visual approval remain pending; external actions stay off.' : 'Approved copy and gameplay evidence are bound to this provider-free review composition. Visual approval and external actions remain separate.'
                            : hasApprovedReviewContract
                            ? isDarkCastleCorrectionCandidate ? 'The corrected gameplay candidate has an invalid version or evidence binding. Reconcile it before review.' : 'The reviewed gameplay composition has an invalid version or evidence binding. Reconcile it before visual approval.'
                            : requiresDeterministicVisualContract && !hasDeterministicVisualContract
                            ? id === DARK_CASTLE_VISUAL_QA_ID ? 'Corrected copy has no current visual contract. Copy and visual approval remain pending.' : id === DARK_CASTLE_SOCIAL_CONTENT_ID ? 'Approved copy has no current deterministic visual contract. Review the saved copy and separate correction packet before any binding decision.' : needsBacklogVisualRecovery ? 'Approved copy has no current deterministic visual contract. Review this record’s saved copy and evidence before a separate visual decision.' : 'Approved copy has no current deterministic visual contract. Review the exact visual receipt before any binding decision.'
                            : visualProductionUnlocked
	                            ? 'Copy approved. Render the stored deterministic candidate or choose the existing screenshot-carousel path.'
	                            : 'Choose one visual format for this draft. Rendering stays separate from visual approval and publishing.'}
	                        </p>
                      </div>
                      <span className={`inline-flex w-fit shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${GATE_STATE_CONFIG[visualAssetsGateState].className}`}>
                        Visual assets: {GATE_STATE_CONFIG[visualAssetsGateState].label}
                      </span>
                    </div>
		                    <div data-theme-surface="provider-boundary" className="rounded-lg border border-amber-600/25 bg-white/60 px-3 py-2 text-xs leading-5 text-amber-950/80 dark:border-amber-500/20 dark:bg-muted dark:text-amber-50/80">
		                      {(id === DARK_CASTLE_SOCIAL_CONTENT_ID || needsBacklogVisualRecovery) && !hasDeterministicVisualContract
		                        ? 'No visual render or external action is available while this contract is missing. Gemini, HeyGen, n8n media, platform drafts, scheduling, publishing, and external sends stay off.'
		                        : 'Local deterministic review only. Gemini, HeyGen, n8n media, platform drafts, scheduling, publishing, and external sends stay off.'}
		                    </div>
	                    <div data-visual-workflow-step="configure" data-theme-surface="deterministic-recipe" className="mt-3 rounded-lg border border-border bg-white/60 p-3 dark:border-amber-500/25 dark:bg-muted">
	                      <div className="flex flex-wrap items-start justify-between gap-2">
	                        <div>
	                          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-800/80 dark:text-amber-100/70">{hasApprovedReviewContract ? 'A. Inspect visual binding' : 'A. Configure visual'}</p>
	                          <p className="mt-1 text-xs leading-5 text-muted-foreground">{hasApprovedReviewContract ? 'Inspect the review composition and its exact version and source bindings.' : id === DARK_CASTLE_VISUAL_QA_ID ? 'No image is available until the corrected review contract is current.' : 'Choose one deterministic layout for the approved editorial framework.'}</p>
                        </div>
                        {isSingleImageFormat && hasDeterministicVisualContract && (
                          <span title={DETERMINISTIC_VISUAL_RENDER_MODE} className="rounded-full border border-emerald-600/40 bg-emerald-100 px-2 py-1 text-[10px] font-semibold text-emerald-900 dark:border-emerald-300/35 dark:bg-emerald-300/10 dark:text-emerald-100">Active mode · provider-none structured HTML/SVG</span>
                        )}
                      </div>
                      <div className="mt-2 grid gap-3 lg:grid-cols-2">
                        <button
                          type="button"
                          aria-pressed={isSingleImageFormat}
                          aria-disabled={readOnlySocialVisualBacklogQaFixture || undefined}
                          onClick={() => setSelectedVisualFormat('framework')}
                          disabled={visualAssetsRejected}
                          className={`rounded-lg border p-3 text-left transition-colors ${isSingleImageFormat ? 'border-amber-600/55 bg-amber-100 dark:border-amber-400/70 dark:bg-amber-400/10' : 'border-border bg-white/60 hover:border-amber-600/45 dark:border-amber-500/25 dark:bg-muted'}`}
                        >
                          <span className="flex items-start justify-between gap-3">
	                            <span className="flex items-center gap-2 text-sm font-semibold text-foreground"><ImageIcon className="h-4 w-4 text-amber-800 dark:text-amber-200" />Deterministic visual</span>
                            {isSingleImageFormat && <span className="inline-flex items-center gap-1 rounded-full border border-amber-700/45 px-2 py-0.5 text-[10px] font-semibold text-amber-950 dark:border-amber-300/50 dark:text-amber-100"><CheckCircle2 className="h-3 w-3" />Selected</span>}
                          </span>
                          <span className="mt-2 block text-sm leading-6 text-muted-foreground">{hasApprovedReviewContract ? isDarkCastleCorrectionCandidate ? 'Uses the corrected gameplay candidate with exact copy, evidence, source, and PNG bindings. Approval is pending.' : 'Uses the approved gameplay composition with exact copy, evidence, source, and PNG bindings.' : 'Uses a saved template, type, aspect, derived content, and exact version-bound candidate.'}</span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={isCarouselFormat}
                          aria-disabled={readOnlySocialVisualBacklogQaFixture || undefined}
                          onClick={() => setSelectedVisualFormat('carousel')}
                          disabled={visualAssetsRejected}
                          className={`rounded-lg border p-3 text-left transition-colors ${isCarouselFormat ? 'border-blue-600/55 bg-blue-100 dark:border-blue-400/70 dark:bg-blue-400/10' : 'border-border bg-white/60 hover:border-blue-600/45 dark:border-amber-500/25 dark:bg-muted'}`}
                        >
                          <span className="flex items-start justify-between gap-3">
                            <span className="flex items-center gap-2 text-sm font-semibold text-foreground"><LayoutGrid className="h-4 w-4 text-blue-800 dark:text-blue-100" />App screenshot carousel</span>
                            {isCarouselFormat && <span className="inline-flex items-center gap-1 rounded-full border border-blue-700/45 px-2 py-0.5 text-[10px] font-semibold text-blue-950 dark:border-blue-300/50 dark:text-blue-100"><CheckCircle2 className="h-3 w-3" />Selected</span>}
                          </span>
                          <span className="mt-2 block text-sm leading-6 text-muted-foreground">Builds a review carousel from real Portfolio screens without publishing it.</span>
                        </button>
                      </div>
                      {isSingleImageFormat ? hasApprovedReviewContract ? (
                        <div className="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/5 p-3 text-sm text-foreground">
                          <p className="font-semibold">{deterministicVisualRender?.state === 'current' ? isDarkCastleCorrectionCandidate ? 'Corrected gameplay candidate · approval pending' : 'Approved gameplay composition · version-bound review' : 'Gameplay review contract · blocked binding'}</p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">{isDarkCastleCorrectionCandidate ? 'This provider-free candidate uses the corrected copy and three public gameplay captures. The earlier copy approval does not approve this revision.' : 'This provider-free image is bound to the approved copy and three attributable public gameplay captures. A stale or mismatched contract blocks the visual gate.'}</p>
                          <dl className="mt-3 grid gap-2 break-all text-xs sm:grid-cols-2">
                            <div><dt className="text-muted-foreground">Copy version</dt><dd className="font-mono">{deterministicVisualRender?.copy_version}</dd></div>
                            <div><dt className="text-muted-foreground">Evidence fingerprint</dt><dd className="font-mono">{deterministicVisualRender?.review_contract?.evidence_fingerprint}</dd></div>
                            <div><dt className="text-muted-foreground">{isDarkCastleCorrectionCandidate ? 'Earlier source copy approved at' : 'Approved copy at'}</dt><dd>{isDarkCastleCorrectionCandidate ? deterministicVisualRender?.review_contract?.source_copy_approved_at : deterministicVisualRender?.review_contract?.copy_approved_at}</dd></div>
                            {isDarkCastleCorrectionCandidate && <div><dt className="text-muted-foreground">Corrected copy approval</dt><dd>Pending Human QA</dd></div>}
                            <div><dt className="text-muted-foreground">PNG SHA-256</dt><dd className="font-mono">{deterministicVisualRender?.review_contract?.asset_sha256}</dd></div>
                          </dl>
                          <details className="mt-3 text-xs"><summary className="cursor-pointer font-semibold">Public gameplay sources and boundaries</summary>
                            <ul className="mt-2 space-y-2">{deterministicVisualRender?.review_contract?.sources.map((source) => <li key={source.url} className="break-all"><a className="underline" href={source.url} target="_blank" rel="noreferrer">{source.url}</a><br /><span className="font-mono text-muted-foreground">{source.sha256}</span></li>)}</ul>
                            <p className="mt-2 text-muted-foreground">Provider none · upload, platform draft, scheduling, publishing, and external sends disabled.</p>
                          </details>
                        </div>
                      ) : hasDeterministicVisualContract ? (
                        <div className="mt-3 space-y-3">
                          <div className="rounded-lg border border-border bg-background p-3">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="text-xs font-semibold text-foreground">Content framework <span className="font-normal text-muted-foreground">· read-only</span></p>
                                <p className="mt-1 text-sm font-medium capitalize text-foreground">{contentFrameworkType ? contentFrameworkType.replace(/_/g, ' ') : 'Not recorded'}</p>
                              </div>
                              {contentFrameworkStatus && <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold capitalize text-foreground">{contentFrameworkStatus.replace(/_/g, ' ')}</span>}
                            </div>
                            <p className="mt-2 text-xs leading-5 text-muted-foreground">Editorial and persuasion structure already applied to the approved copy. It is separate from the visual template and visual type below.</p>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                            <span><strong className="text-foreground">{DETERMINISTIC_VISUAL_TEMPLATE_OPTIONS.length} deterministic templates currently available</strong> · {DETERMINISTIC_VISUAL_TEMPLATE_OPTIONS.filter((option) => option.allowed_visual_types.length > 0).length} render-enabled</span>
                            <span>Unavailable combinations explain the recovery path.</span>
                          </div>
                          <div className="grid gap-3 lg:grid-cols-3">
                            <label htmlFor="deterministic-visual-template" className="block text-xs font-medium text-foreground">
                              Visual template <span className="font-normal text-muted-foreground">· editable</span>
                              <select
                                id="deterministic-visual-template"
                                value={deterministicVisualTemplate}
                                onChange={(event) => {
                                  const nextTemplate = event.target.value as DeterministicVisualTemplate | ''
                                  setDeterministicVisualTemplate(nextTemplate)
                                  const nextAllowedTypes = deterministicVisualAllowedTypes(nextTemplate)
                                  setFrameworkVisualType(current => nextAllowedTypes.includes(current as FrameworkVisualType) ? current : nextAllowedTypes[0] || '')
                                }}
                                disabled={savingVisualConfiguration}
                                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60"
                              >
                                <option value="">Choose a template</option>
                                {DETERMINISTIC_VISUAL_TEMPLATE_OPTIONS.map((template) => <option key={template.value} value={template.value}>{template.label}{template.allowed_visual_types.length ? '' : ' — unavailable'}</option>)}
                              </select>
                            </label>
                            <label htmlFor="deterministic-visual-type" className="block text-xs font-medium text-foreground">
                              Visual type <span className="font-normal text-muted-foreground">· editable, constrained by template</span>
                            <select
                              id="deterministic-visual-type"
                              value={frameworkVisualType}
                              onChange={(event) => setFrameworkVisualType(event.target.value as FrameworkVisualType | '')}
                              disabled={savingVisualConfiguration || allowedDeterministicVisualTypes.length === 0}
                              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60"
                            >
                              <option value="">Choose a visual type</option>
                              {FRAMEWORK_VISUAL_TYPES.filter((type) => allowedDeterministicVisualTypes.includes(type.value)).map((type) => <option key={type.value} value={type.value}>{type.label} — {type.description}</option>)}
                            </select>
                            </label>
                            <label htmlFor="deterministic-visual-aspect" className="block text-xs font-medium text-foreground">
                              Aspect ratio <span className="font-normal text-muted-foreground">· editable</span>
                              <select
                                id="deterministic-visual-aspect"
                                value={deterministicVisualAspectRatio}
                                onChange={(event) => setDeterministicVisualAspectRatio(event.target.value as DeterministicVisualAspectRatio | '')}
                                disabled={savingVisualConfiguration}
                                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60"
                              >
                                <option value="">Choose an aspect ratio</option>
                                {DETERMINISTIC_VISUAL_ASPECT_RATIO_OPTIONS.map((aspect) => <option key={aspect.value} value={aspect.value}>{aspect.label}</option>)}
                              </select>
                            </label>
                          </div>
                          <p className="text-xs leading-5 text-muted-foreground">{deterministicVisualTemplate ? `${deterministicVisualTemplateLabel(deterministicVisualTemplate)}: ${DETERMINISTIC_VISUAL_TEMPLATE_OPTIONS.find((option) => option.value === deterministicVisualTemplate)?.description}` : 'Choose the template first; it determines which visual types are allowed.'}</p>
                          {deterministicVisualInputs ? (
                            <details aria-label="Effective deterministic visual inputs" className="rounded-lg border border-border bg-background p-3 text-xs text-foreground">
                              <summary className="cursor-pointer font-semibold">Effective persisted inputs <span className="font-normal text-muted-foreground">· read-only until the approved copy packet changes</span></summary>
                              <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                                <div><dt className="text-muted-foreground">Render mode</dt><dd className="font-mono">{deterministicVisualInputs.render_mode}</dd></div>
                                <div><dt className="text-muted-foreground">System</dt><dd className="font-mono">{deterministicVisualInputs.system_version || 'Missing'}</dd></div>
                                <div><dt className="text-muted-foreground">Template</dt><dd className="font-medium">{deterministicVisualInputs.template_label} <span className="font-mono text-muted-foreground">({deterministicVisualInputs.template_id})</span></dd></div>
                                <div><dt className="text-muted-foreground">Aspect</dt><dd className="font-medium">{deterministicVisualInputs.aspect_ratio || 'Missing'}</dd></div>
                                <div><dt className="text-muted-foreground">Selected type</dt><dd className="font-medium capitalize">{deterministicVisualInputs.selected_visual_type?.replace(/_/g, ' ') || 'Missing'}</dd></div>
                                <div><dt className="text-muted-foreground">Candidate type</dt><dd className="font-medium capitalize">{deterministicVisualInputs.candidate_visual_type?.replace(/_/g, ' ') || 'Missing'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Eyebrow</dt><dd>{deterministicVisualInputs.eyebrow || 'Missing'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Headline</dt><dd className="font-medium">{deterministicVisualInputs.headline || 'Missing'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Evidence lines</dt><dd>{deterministicVisualInputs.evidence_lines.length ? deterministicVisualInputs.evidence_lines.join(' · ') : 'Missing'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Result label</dt><dd>{deterministicVisualInputs.result_label || 'Missing'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Argument map</dt><dd>{deterministicVisualInputs.argument_map ? Object.entries(deterministicVisualInputs.argument_map).map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`).join(' · ') : 'Missing'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Nodes</dt><dd className="space-y-1">{deterministicVisualInputs.nodes.length ? deterministicVisualInputs.nodes.map((node) => <span key={node.id} className="block"><strong>{node.label}:</strong> {node.body}</span>) : 'Missing'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Connectors</dt><dd>{deterministicVisualInputs.connectors.length ? deterministicVisualInputs.connectors.map((connector) => `${connector.from} → ${connector.to}: ${connector.label}`).join(' · ') : 'Missing'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Visual rationale</dt><dd>{deterministicVisualInputs.visual_rationale || 'Missing'}</dd></div>
                                <div><dt className="text-muted-foreground">Candidate ID</dt><dd className="break-all font-mono">{deterministicVisualInputs.candidate_id || 'Unavailable'}</dd></div>
                                <div><dt className="text-muted-foreground">Candidate version</dt><dd className="break-all font-mono">{deterministicVisualInputs.candidate_hash || 'Unavailable'}</dd></div>
                                <div><dt className="text-muted-foreground">Copy version</dt><dd className="break-all font-mono">{deterministicVisualInputs.copy_version}</dd></div>
                                <div><dt className="text-muted-foreground">Recipe version</dt><dd className="break-all font-mono">{deterministicVisualInputs.recipe_version || 'Unavailable'}</dd></div>
                                <div className="sm:col-span-2"><dt className="text-muted-foreground">Renderer</dt><dd className="font-mono">{deterministicVisualInputs.renderer_version}</dd></div>
                              </dl>
                              <div className="mt-3 rounded-md border border-border bg-muted/50 p-2 text-muted-foreground">
                                <p className="font-semibold text-foreground">Provenance</p>
                                <p>{Object.entries(deterministicVisualInputs.provenance).map(([key, value]) => `${key.replace(/_/g, ' ')}: ${value}`).join(' · ')}</p>
                              </div>
                              <button type="button" onClick={() => setApprovalStep('copy')} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 font-semibold text-foreground hover:bg-muted">Revise the approved source copy</button>
                            </details>
                          ) : <p className="text-xs text-red-800 dark:text-red-200">Effective deterministic inputs are unavailable. Reload this record before rendering.</p>}
                          <details className="rounded-lg border border-border p-3 text-xs">
                            <summary className="cursor-pointer font-semibold text-foreground">Provider art direction · stored, collapsed, and excluded from this render</summary>
                            <p className="mt-2 leading-5 text-muted-foreground">This field is reserved for a future provider-media or asset-packet handoff. The deterministic render button never reads it and never calls a media provider.</p>
                            <p className="mt-2 whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-muted-foreground">{imagePrompt.trim() || 'No provider art direction is saved.'}</p>
                          </details>
                        </div>
                      ) : requiresDeterministicVisualContract ? (
                        <div className="mt-3 rounded-lg border border-red-500/35 bg-red-500/5 p-3 text-sm text-foreground">
                          <p className="font-semibold">Current deterministic visual contract missing</p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">{deterministicVisualRender?.recovery_action || 'Reload the approved copy and evidence before binding a reviewed visual contract.'}</p>
                          {id === DARK_CASTLE_SOCIAL_CONTENT_ID && <DarkCastleVisualRecovery recordId={id} qaFixture={readOnlyDarkCastleProductionRecoveryQaFixture ? DARK_CASTLE_PRODUCTION_RECOVERY_QA_FIXTURE : undefined} />}
                          {needsBacklogVisualRecovery && id !== DARK_CASTLE_SOCIAL_CONTENT_ID && <SocialVisualContractRecovery recordId={id} qaFixture={readOnlySocialVisualBacklogQaFixture ? SOCIAL_VISUAL_BACKLOG_QA_FIXTURE : undefined} />}
                          {id === DARK_CASTLE_VISUAL_QA_ID && <a className="mt-3 inline-flex min-h-11 items-center rounded-lg border border-border px-3 py-2 font-semibold hover:bg-muted" href={`/admin/social-content/${DARK_CASTLE_VISUAL_QA_ID}?step=visuals&qa_state=current`}>Return to current local review</a>}
                        </div>
                      ) : (
                        <div className="mt-3 space-y-3">
                          <label className="block text-xs text-muted-foreground">Legacy/provider visual type<select value={frameworkVisualType} onChange={(event) => setFrameworkVisualType(event.target.value as FrameworkVisualType | '')} disabled={!canEditVisualProduction} className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60"><option value="">Auto-detect</option>{FRAMEWORK_VISUAL_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label} — {type.description}</option>)}</select></label>
                          <label className="block text-xs text-muted-foreground">Legacy/provider image prompt<textarea value={imagePrompt} onChange={(event) => setImagePrompt(event.target.value)} disabled={!canEditVisualProduction} rows={3} className="mt-1 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground disabled:opacity-60" /></label>
                        </div>
                      ) : <p className="mt-3 text-xs leading-5 text-muted-foreground">No deterministic recipe is used for the screenshot-carousel path. The build action below captures the selected internal review surfaces.</p>}
                    </div>

                    <div data-visual-workflow-step="generate" data-theme-surface="deterministic-validation" className="mt-3 rounded-lg border border-border bg-white/60 p-3 dark:border-amber-500/25 dark:bg-muted">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-800/80 dark:text-amber-100/70">{hasApprovedReviewContract ? 'B. Review bound asset' : 'B. Generate review asset'}</p>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">{hasApprovedReviewContract ? 'The review image is bound in this read-only fixture. No render or provider action is available.' : 'The primary action always advances the visible recipe by one valid step.'}</p>
                        </div>
                        {isSingleImageFormat && <span className="rounded-full border border-emerald-600/40 bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 dark:border-emerald-300/35 dark:bg-emerald-300/10 dark:text-emerald-100">Provider none</span>}
                      </div>
                      {isSingleImageFormat ? (
                        <>
                          <div aria-label="Deterministic visual render status" data-theme-surface="render-status" data-visual-operator-state={deterministicVisualOperatorState} className={`mt-3 rounded-lg border p-3 ${deterministicVisualOperatorState === 'dirty' || deterministicVisualOperatorState === 'blocked' || deterministicVisualOperatorState === 'rendered_stale' ? 'border-red-400/30 bg-red-400/10' : deterministicVisualOperatorState === 'rendered_current' ? 'border-emerald-400/30 bg-emerald-400/10' : 'border-blue-400/30 bg-blue-400/10'}`}>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground" data-contrast-audit="render-summary">{deterministicVisualStatusLabel}</p>
                                <p className="mt-1 text-xs leading-5 text-muted-foreground" data-contrast-audit="render-recovery">{deterministicVisualRecipeIssue || deterministicVisualStatusSummary}</p>
                              </div>
                              <span className="w-fit shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">{deterministicVisualStatusLabel}</span>
                            </div>
                            {deterministicVisualOperatorState === 'rendered_current' && deterministicVisualReceipt && <p className="mt-3 text-xs leading-5 text-emerald-900/80 dark:text-emerald-100/80">Receipt {asString(deterministicProviderReceipt?.receipt_id) || 'recorded'} · provider {asString(deterministicProviderReceipt?.provider) || 'none'} · external call {deterministicProviderReceipt?.external_call === false ? 'false' : 'not allowed'}</p>}
                          </div>
                          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                            <button
                              type="button"
                              data-visual-primary-action
                              onClick={handleDeterministicVisualPrimaryAction}
                              disabled={deterministicVisualPrimaryDisabled}
                              title={deterministicVisualPrimaryDisabledReason || undefined}
                              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {renderingDeterministicVisual || savingVisualConfiguration
                                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                : deterministicVisualOperatorState === 'dirty'
                                  ? <Save className="h-3.5 w-3.5" />
                                  : <ImageIcon className="h-3.5 w-3.5" />}
                              {savingVisualConfiguration ? 'Saving and rebuilding…' : renderingDeterministicVisual ? 'Rendering…' : deterministicVisualPrimaryAction}
                            </button>
                            {deterministicVisualOperatorState === 'rendered_current' && !hasApprovedReviewContract && (
                              <button type="button" onClick={() => document.getElementById('deterministic-visual-template')?.focus()} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted">Change recipe</button>
                            )}
                          </div>
                          {deterministicVisualPrimaryDisabledReason && <p className="mt-2 text-xs leading-5 text-red-800 dark:text-red-200">{deterministicVisualPrimaryDisabledReason}</p>}
                          {deterministicVisualOperatorState === 'rendered_current' && !hasApprovedReviewContract && <p className="mt-2 text-xs leading-5 text-muted-foreground">Render again rechecks the same version-bound recipe; an already-current result remains idempotent.</p>}
                          {!hasApprovedReviewContract && <details aria-label="Why this image will look this way" className="mt-3 rounded-lg border border-border bg-background p-3 text-xs leading-5 text-foreground">
                            <summary className="cursor-pointer font-semibold">Why this image will look this way</summary>
                            <p className="mt-2 text-muted-foreground">{deterministicVisualInputs?.visual_rationale || 'The visual rationale is missing from the approved content packet.'}</p>
                            <p className="mt-2 text-muted-foreground">Visual template {deterministicVisualInputs?.template_label || 'missing'} · {deterministicVisualInputs?.aspect_ratio || 'aspect missing'} · {deterministicVisualInputs?.nodes.length || 0} content nodes · {deterministicVisualInputs?.connectors.length || 0} connectors. The renderer reads these structured fields, never the optional provider art direction.</p>
                          </details>}
                          {visualPreviewImageUrl ? (
                            <div className="mt-3">
                              {(deterministicVisualOperatorState === 'dirty' || deterministicVisualOperatorState === 'rendered_stale') && <p className="mb-2 rounded-lg border border-red-500/35 bg-red-500/5 p-2 text-xs font-semibold text-red-800 dark:text-red-200">Stale asset · visible for comparison, unavailable for approval until the primary action completes.</p>}
                              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <p className="text-sm font-semibold text-foreground">{isDarkCastleCorrectionCandidate ? 'Corrected gameplay candidate' : hasApprovedReviewContract ? 'Approved gameplay composition' : 'Framework illustration'}</p>
                                  <p className="mt-0.5 text-xs text-muted-foreground">The customer-facing image stays clean. Turn trace mode on only when you need to inspect its evidence.</p>
                                </div>
                                {hasApprovedReviewContract && <a href={visualPreviewImageUrl} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted">{isDarkCastleCorrectionCandidate ? 'Open full-size corrected PNG' : 'Open full-size approved PNG'}</a>}
                                {deterministicVisualLineage.length > 0 && (
                                  <button
                                    type="button"
                                    aria-pressed={visualTraceMode}
                                    onClick={() => setVisualTraceMode((current) => !current)}
                                    className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
                                  >
                                    <FileSearch className="h-4 w-4 text-amber-700 dark:text-amber-300" />
                                    {visualTraceMode ? 'Hide source trace' : 'Show source trace'}
                                  </button>
                                )}
                              </div>
                              <div data-media-canvas="framework-illustration" className={`relative min-h-56 w-full overflow-hidden rounded-lg bg-slate-950 ${hasApprovedReviewContract ? 'h-[min(600px,70vw)]' : 'h-[min(400px,70vw)]'}`}>
                                <Image src={visualPreviewImageUrl} alt={visualPreviewAlt} className="object-contain" fill sizes="(max-width: 800px) 100vw, 800px" />
                                {visualTraceMode && deterministicVisualLineage.length > 0 && deterministicVisualAspectRatio === '1.91:1' && traceHotspots.map((hotspot) => {
                                  const lineage = deterministicVisualLineage.find((entry) => entry.id === hotspot.id)
                                  const lineageNumber = visualLineageNumberById.get(hotspot.id)
                                  if (!lineage || !lineageNumber) return null
                                  return (
                                    <button
                                      key={hotspot.id}
                                      type="button"
                                      aria-label={`Trace ${lineage.label}`}
                                      title={`${lineage.label}: ${lineage.proof_status === 'passed' ? 'source proof passed' : lineage.proof_detail}`}
                                      onClick={() => setSelectedVisualLineageId(hotspot.id)}
                                      className={`absolute z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-xs font-bold shadow-lg transition-transform hover:scale-110 focus:outline-none focus:ring-2 focus:ring-amber-300 ${hotspot.className} ${lineage.proof_status === 'passed' ? 'border-white bg-emerald-600 text-white' : 'border-white bg-red-600 text-white'}`}
                                    >
                                      {lineageNumber}
                                    </button>
                                  )
                                })}
                              </div>
                              {visualTraceMode && deterministicVisualLineage.length > 0 && (
                                <section aria-label="Visual source trace" className="mt-3 border-t border-border pt-3">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                      <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><FileSearch className="h-4 w-4 text-amber-700 dark:text-amber-300" />Trace this visual</p>
                                      <p className="mt-1 text-xs leading-5 text-muted-foreground">Every visible phrase must resolve to approved evidence or fixed template language before rendering and approval.</p>
                                    </div>
                                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${deterministicVisualInputs?.lineage_status === 'passed' ? 'border-emerald-600/40 bg-emerald-100 text-emerald-900 dark:bg-emerald-300/10 dark:text-emerald-100' : 'border-red-600/40 bg-red-100 text-red-900 dark:bg-red-300/10 dark:text-red-100'}`}>
                                      {deterministicVisualInputs?.lineage_status === 'passed' ? 'All fields traced' : 'Source proof blocked'}
                                    </span>
                                  </div>
                                  <div className="mt-3 flex gap-2 overflow-x-auto pb-2" aria-label="Visual field sources">
                                    {deterministicVisualLineage.map((entry, index) => (
                                      <button
                                        key={entry.id}
                                        type="button"
                                        onClick={() => setSelectedVisualLineageId(entry.id)}
                                        aria-pressed={selectedVisualLineage?.id === entry.id}
                                        className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${selectedVisualLineage?.id === entry.id ? 'border-amber-600 bg-amber-100 text-amber-950 dark:border-amber-300 dark:bg-amber-300/15 dark:text-amber-100' : 'border-border bg-background text-foreground hover:bg-muted'}`}
                                      >
                                        <span className={entry.proof_status === 'passed' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}>{entry.proof_status === 'passed' ? 'Verified' : 'Blocked'}</span>{' '}
                                        {index + 1}. {entry.label}
                                      </button>
                                    ))}
                                  </div>
                                  {selectedVisualLineage && (
                                    <div className="mt-1 grid gap-3 border-l-2 border-amber-500/60 pl-3 text-xs lg:grid-cols-[minmax(0,1fr)_minmax(260px,0.8fr)]">
                                      <div>
                                        <p className="font-semibold text-foreground">{selectedVisualLineage.label}</p>
                                        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-foreground">“{selectedVisualLineage.text}”</p>
                                        <p className={`mt-2 font-semibold ${selectedVisualLineage.proof_status === 'passed' ? 'text-emerald-800 dark:text-emerald-200' : 'text-red-800 dark:text-red-200'}`}>{selectedVisualLineage.proof_detail}</p>
                                      </div>
                                      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-muted-foreground">
                                        <dt>Derivation</dt><dd className="font-medium text-foreground">{selectedVisualLineage.derivation.replace(/_/g, ' ')}</dd>
                                        <dt>Source</dt><dd className="font-medium text-foreground">{selectedVisualLineage.source_label}</dd>
                                        <dt>Field</dt><dd className="break-all font-mono text-[11px] text-foreground">{selectedVisualLineage.source_path || 'Missing binding'}</dd>
                                        <dt>Receipt</dt><dd className="break-all font-mono text-[11px] text-foreground">{selectedVisualLineage.proof_receipt_id || 'Missing'}</dd>
                                        <dt>Public use</dt><dd className="font-medium text-foreground">{selectedVisualLineage.approved_for_public_use ? 'Approved' : 'Not approved'}</dd>
                                        <dt>Privacy</dt><dd className="font-medium text-foreground">{selectedVisualLineage.disclosure_classification || 'Not recorded'}</dd>
                                        <dt>Redaction</dt><dd className="font-medium text-foreground">{selectedVisualLineage.redaction_status || 'Template language'}{selectedVisualLineage.redaction_receipt_id ? ` · ${selectedVisualLineage.redaction_receipt_id}` : ''}</dd>
                                      </dl>
                                      {selectedVisualSourceHref && (
                                        <div className="lg:col-span-2">
                                          <Link
                                            href={selectedVisualSourceHref}
                                            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-amber-600/50 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-100 dark:border-amber-300/40 dark:bg-amber-300/10 dark:text-amber-100 dark:hover:bg-amber-300/15"
                                          >
                                            <ExternalLink className="h-4 w-4" />
                                            Open exact evidence packet
                                          </Link>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </section>
                              )}
                            </div>
                          ) : <div className="mt-3 flex h-40 items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 p-4 text-center text-sm text-muted-foreground">{requiresDeterministicVisualContract && deterministicVisualRender?.state === 'blocked' ? 'No visual is shown until the exact reviewed contract is current.' : 'Complete the primary action to create the review asset.'}</div>}
                        </>
                      ) : (
                        <>
                          {instagramCarouselPreflight && <section aria-label="Instagram carousel preflight" className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-foreground">
                            <p className="font-semibold">Instagram carousel evidence · {instagramCarouselPreflight.status === 'blocked' ? 'Blocked' : 'Ready for review'}</p>
                            <p className="mt-1 text-xs text-muted-foreground">Review only. Screenshot capture and upload remain locked.</p>
                            <ul className="mt-2 space-y-2 text-xs">{instagramCarouselPreflight.routes.map((route) => <li key={route.route} className="rounded border border-border bg-background p-2"><span className="font-medium">{route.label}</span><span className="ml-2 break-all text-muted-foreground">{route.route}</span><p className="mt-1">Claim: {route.claim || 'Missing'}</p><p className="mt-1 text-amber-800 dark:text-amber-200">{route.blockers.length ? route.blockers.join(' ') : 'Evidence binding complete for review.'}</p></li>)}</ul>
                            {!instagramCarouselPreflight.routes.length && <p className="mt-2 text-xs text-amber-800 dark:text-amber-200">No screenshot routes are proposed.</p>}
                          </section>}
                          <button type="button" onClick={handleBuildAppScreenshotCarousel} disabled={capturingAppCarousel || visualAssetsRejected || Boolean(instagramCarouselPreflight)} title={instagramCarouselPreflight ? 'Instagram capture requires a separate approved implementation after evidence review.' : undefined} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-400 px-3 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-blue-300 disabled:opacity-50">{capturingAppCarousel ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LayoutGrid className="h-3.5 w-3.5" />}{carouselActionLabel}</button>
                          {carouselSlideUrls.length > 0 ? (
                            <div className="mt-3 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-medium text-foreground">Carousel ({carouselSlideUrls.length} slides)</p>
                                <div className="flex flex-wrap gap-2">
                                  {item.carousel_pdf_url && <a href={item.carousel_pdf_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-foreground"><Download className="h-3 w-3" />PDF</a>}
                                  <button type="button" onClick={handleRegenerateCarousel} disabled={convertingFormat || visualAssetsRejected} className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-foreground disabled:opacity-50">{convertingFormat ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}Retry export</button>
                                </div>
                              </div>
                              <div data-media-canvas="carousel-preview" className="relative aspect-square w-full overflow-hidden rounded-lg bg-slate-950"><Image src={carouselSlideUrls[selectedSlide] || carouselSlideUrls[0]} alt={`Slide ${selectedSlide + 1}`} className="object-contain" fill sizes="(max-width: 800px) 100vw, 800px" /></div>
                              <div className="flex gap-2 overflow-x-auto pb-1">{carouselSlideUrls.map((url, index) => <button type="button" key={url} onClick={() => setSelectedSlide(index)} className={`h-16 w-16 flex-shrink-0 overflow-hidden rounded-lg border-2 ${selectedSlide === index ? 'border-purple-500' : 'border-border'}`}><Image src={url} alt={`Slide ${index + 1}`} width={64} height={64} className="h-full w-full object-cover" /></button>)}</div>
                            </div>
                          ) : <div className="mt-3 flex h-40 items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 text-sm text-muted-foreground">Build the carousel to create its review asset.</div>}
                        </>
                      )}
                      {agentifiedVisualQaPacket?.primaryCandidateUrl && (
                        <details className="mt-3 overflow-hidden rounded-lg border border-emerald-400/30 bg-emerald-500/10 p-3">
                          <summary className="cursor-pointer text-xs font-semibold text-emerald-900 dark:text-emerald-100">Amina candidate evidence</summary>
                          <div data-media-canvas="amina-candidate" className="relative mt-3 aspect-[1.91/1] min-h-[220px] w-full overflow-hidden rounded-md bg-slate-950"><Image src={agentifiedVisualQaPacket.primaryCandidateUrl} alt={agentifiedVisualQaPacket.altText || 'Amina visual QA candidate'} className="object-contain" fill sizes="(max-width: 900px) 100vw, 520px" /></div>
                          <p className="mt-3 text-sm font-semibold text-foreground">{agentifiedVisualQaPacket.selectedForm}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{agentifiedVisualQaPacket.recommendation} · QA {agentifiedVisualQaReady ? 'passed' : 'needs review'} · privacy/rights {agentifiedVisualPrivacyReady ? 'passed' : 'blocked'}.</p>
                        </details>
                      )}
                    </div>

                    <div data-visual-workflow-step="decide" className="mt-3 rounded-lg border border-border bg-background p-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-800/80 dark:text-amber-100/70">C. Decide</p>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{isDarkCastleCorrectionCandidate ? 'Copy and visual approval are pending. This read-only candidate has no decision controls.' : 'Approve or reject only the current rendered asset. Dirty, rebuilt, blocked, and stale states remain unavailable.'}</p>
                      {renderSectionGateControls('visual_assets', 'Visual assets', visualAssetsGateState, {
                        approveLabel: 'Approve Visuals',
                        rejectLabel: 'Reject Visuals',
                        approveDisabled: !visualAssetReady,
                        rejectDisabled: !visualAssetReady,
                        notePlaceholder: 'What must change before the visual assets are approved?',
                      })}
                    </div>
                    <details id={channelVideoPacket ? undefined : 'social-asset-packet-gate'} className="mt-4 scroll-mt-64 rounded-lg border border-border bg-background p-3">
                      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-sm font-semibold text-foreground">
                        <span>Next: media package</span>
                        <span className="flex flex-wrap gap-2">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${GATE_STATE_CONFIG[assetPacketGateState].className}`}>Asset packet: {GATE_STATE_CONFIG[assetPacketGateState].label}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${GATE_STATE_CONFIG[privacyGateState].className}`}>Privacy: {GATE_STATE_CONFIG[privacyGateState].label}</span>
                        </span>
                      </summary>
                      <div className="flex flex-col gap-3">
                        <p className="mt-2 text-xs leading-5 text-muted-foreground">Downstream asset packet, b-roll, video, and privacy controls stay collapsed until the review asset decision is clear.</p>
                        {agentifiedVisualQaPacket ? (
                          <div className="rounded-lg border border-emerald-600/30 bg-emerald-100 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-50">
                            <div className="flex items-start gap-2">
                              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
                              <div>
                                <p className="font-semibold">Amina packet attached</p>
                                <p className="mt-1 text-xs leading-5 text-emerald-900/75 dark:text-emerald-50/75">
                                  Candidate, provenance, alt text, QA findings, and privacy/rights result are ready for human review.
                                </p>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={handlePrepareAssetPacket}
                            disabled={preparingAssetPacket || item.status !== 'approved' || assetPacketRejected}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-amber-600/45 px-3 py-2 text-sm font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50 dark:border-amber-400/45 dark:text-amber-100 dark:hover:bg-amber-500/10"
                          >
                            {preparingAssetPacket ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                            Prepare Asset Packet
                          </button>
                        )}
                        {renderSectionGateControls('asset_packet', 'Asset packet', assetPacketGateState, {
                          approveLabel: 'Approve Asset Packet',
                          rejectLabel: 'Reject Asset Packet',
                          approveDisabled: !assetPacketReady,
                          rejectDisabled: !assetPacketReady,
                          notePlaceholder: 'What is missing from the asset packet?',
                        })}
                        {renderSectionGateControls('privacy', 'Privacy', privacyGateState, {
                          approveLabel: 'Approve Privacy Review',
                          rejectLabel: 'Reject Privacy Review',
                          approveDisabled: !assetPacketReady || !visualPrivacyReady,
                          rejectDisabled: !assetPacketReady,
                          notePlaceholder: 'What privacy issue still needs redaction or review?',
                        })}
                      </div>

                  {agentifiedVisualQaPacket && (
                    <div className="mt-4 space-y-4 rounded-lg border border-blue-500/25 bg-blue-500/10 p-4">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-blue-100">
                            <FileText className="h-3.5 w-3.5" />
                            Amina visual QA packet
                          </p>
                          <p className="mt-2 text-sm leading-6 text-blue-50/90">
                            {agentifiedVisualQaPacket.recommendation}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2 lg:justify-end">
                          <span className="rounded-full border border-blue-300/35 bg-blue-300/10 px-2 py-0.5 text-[10px] font-semibold text-blue-100">
                            {agentifiedVisualQaPacket.ownerDisplayName}
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${agentifiedVisualQaReady ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-100' : 'border-amber-400/35 bg-amber-400/10 text-amber-100'}`}>
                            QA {agentifiedVisualQaReady ? 'passed' : 'needs review'}
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${agentifiedVisualPrivacyReady ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-100' : 'border-red-400/35 bg-red-400/10 text-red-100'}`}>
                            Privacy/rights {agentifiedVisualPrivacyReady ? 'passed' : 'blocked'}
                          </span>
                          <span className="rounded-full border border-amber-300/35 bg-amber-300/10 px-2 py-0.5 text-[10px] font-semibold text-amber-100">
                            Human review only
                          </span>
                        </div>
                      </div>

                      {agentifiedVisualQaPacket.primaryCandidateUrl && (
                        <div className="overflow-hidden rounded-lg border border-blue-400/20 bg-gray-950/60">
                          <div className="relative h-[360px] w-full">
                            <Image
                              src={agentifiedVisualQaPacket.primaryCandidateUrl}
                              alt={agentifiedVisualQaPacket.altText || 'Amina visual QA candidate'}
                              className="object-contain"
                              fill
                              sizes="(max-width: 900px) 100vw, 900px"
                            />
                          </div>
                        </div>
                      )}

                      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                        {productionAssetSteps.map((step) => (
                          <div key={step.label} className="rounded-lg border border-blue-400/20 bg-gray-950/45 p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-blue-100/55">{step.label}</p>
                            <p className="mt-1 text-sm text-blue-50">{step.value}</p>
                          </div>
                        ))}
                      </div>

                      <div className="grid gap-3 lg:grid-cols-2">
                        <div className="rounded-lg border border-blue-400/20 bg-gray-950/45 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-blue-100/70">Strategy rationale</p>
                          <p className="mt-2 text-sm leading-6 text-blue-50/85">{agentifiedVisualQaPacket.rationale}</p>
                          <p className="mt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-blue-100/70">Research pattern</p>
                          <p className="mt-1 text-sm leading-6 text-blue-50/80">{agentifiedVisualQaPacket.researchPattern}</p>
                        </div>
                        <div className="rounded-lg border border-blue-400/20 bg-gray-950/45 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-blue-100/70">Provenance</p>
                          <p className="mt-2 text-sm leading-6 text-blue-50/85">
                            Source asset: {agentifiedVisualQaPacket.sourceAsset}
                          </p>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {agentifiedVisualQaPacket.candidateUrls.map((url, index) => (
                              <a
                                key={url}
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-400/25 px-2 py-1 text-xs font-semibold text-blue-100 transition-colors hover:bg-blue-500/10"
                              >
                                Candidate {index + 1}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ))}
                          </div>
                          {agentifiedVisualQaPacket.supportAssets.length > 0 && (
                            <div className="mt-3">
                              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-blue-100/70">Supporting assets</p>
                              <ul className="mt-1 space-y-1 text-xs leading-5 text-blue-50/70">
                                {agentifiedVisualQaPacket.supportAssets.map((asset) => (
                                  <li key={asset} className="break-all">- {asset}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="rounded-lg border border-blue-400/20 bg-gray-950/45 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-blue-100/70">Alt text</p>
                        <p className="mt-2 text-sm leading-6 text-blue-50/85">{agentifiedVisualQaPacket.altText}</p>
                      </div>

                      <div className="grid gap-2 md:grid-cols-2">
                        {agentifiedVisualQaPacket.qaFindings.map((finding) => (
                          <div
                            key={finding.gate}
                            className={`rounded-lg border p-3 ${
                              finding.result === 'pass'
                                ? 'border-emerald-400/25 bg-emerald-400/10'
                                : 'border-red-400/25 bg-red-400/10'
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              {finding.result === 'pass'
                                ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                                : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />}
                              <div>
                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-gray-100">{finding.gate}</p>
                                <p className="mt-1 text-sm leading-6 text-gray-200">{finding.finding}</p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {productionAssets ? (
                    <div className="mt-4 space-y-4">
                      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                        {productionAssetSteps.map((step) => (
                          <div key={step.label} className="rounded-lg border border-gray-700/80 bg-gray-950/50 p-3">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-500">{step.label}</p>
                            <p className="mt-1 text-sm text-gray-100">{step.value}</p>
                          </div>
                        ))}
                      </div>

                      <div className={`rounded-lg border p-3 text-sm leading-6 ${redactionGate.ready ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-50' : 'border-red-500/30 bg-red-500/10 text-red-50'}`}>
                        <div className="flex items-start gap-2">
                          <AlertCircle className={`mt-0.5 h-4 w-4 ${redactionGate.ready ? 'text-emerald-300' : 'text-red-300'}`} />
                          <div>
                            <p className="font-semibold">{redactionGate.ready ? 'Video privacy review ready' : 'Video privacy review required'}</p>
                            <p className="mt-1">
                              {redactionGate.ready
                                ? 'All redaction items have a reviewed decision. Final publish approval remains separate.'
                                : redactionGate.message}
                            </p>
                          </div>
                        </div>
                      </div>

                      {productionAssets.video_redaction_manifest.items.length > 0 && (
                        <div className="space-y-2">
                          {productionAssets.video_redaction_manifest.items.map((redactionItem) => (
                            <div key={redactionItem.id} className="rounded-lg border border-gray-700 bg-gray-950/60 p-3">
                              <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-red-200">
                                      {redactionItem.issue_type.replace(/_/g, ' ')}
                                    </span>
                                    <span className="text-xs text-gray-500">{redactionItem.source.replace(/_/g, ' ')}</span>
                                    <span className="text-xs text-gray-500">{Math.round(redactionItem.confidence * 100)}% confidence</span>
                                  </div>
                                  <p className="mt-2 text-sm text-gray-100">{redactionItem.original_asset.label}</p>
                                  <p className="mt-1 text-xs text-gray-400">{redactionItem.evidence}</p>
                                  <p className="mt-1 text-xs text-gray-500">
                                    Decision: {redactionItem.reviewer_decision ? redactionItem.reviewer_decision.replace(/_/g, ' ') : 'pending'} · Status: {redactionItem.status}
                                  </p>
                                </div>
                                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
                                  {([
                                    ['approve_redaction', 'Approve Blur'],
                                    ['adjust_redaction', 'Adjust'],
                                    ['safe_exception', 'Safe Exception'],
                                    ['reject_clip', 'Reject Clip'],
                                  ] as Array<[RedactionReviewDecision, string]>).map(([decision, label]) => (
                                    <button
                                      key={decision}
                                      type="button"
                                      onClick={() => handleReviewRedaction(redactionItem.id, decision)}
                                      disabled={privacyRejected || reviewingRedactionId === redactionItem.id}
                                      className="rounded-lg border border-gray-700 px-2 py-1 text-xs font-medium text-gray-200 transition-colors hover:bg-gray-800 disabled:opacity-50"
                                    >
                                      {reviewingRedactionId === redactionItem.id ? 'Saving...' : label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                        null
                  )}

                  {isYouTubeTarget && socialVideoProduction && (
                    <div className="mt-4 space-y-4 rounded-lg border border-red-500/25 bg-red-500/10 p-4">
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-red-100">
                            <Youtube className="h-3.5 w-3.5" />
                            YouTube avatar video preparation
                          </p>
                          <p className="mt-2 text-sm leading-6 text-red-50/85">
                            Uses the configured Vambah HeyGen avatar and voice, selected B-roll, and the prepared video script. This panel does not upload, schedule, create a provider draft, or publish.
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2 lg:justify-end">
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            socialVideoProduction.status === 'completed'
                              ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-100'
                              : socialVideoProduction.status === 'blocked' || socialVideoProduction.status === 'failed'
                                ? 'border-red-300/45 bg-red-300/10 text-red-100'
                                : 'border-amber-300/40 bg-amber-300/10 text-amber-100'
                          }`}>
                            {socialVideoProduction.status.replace(/_/g, ' ')}
                          </span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                            socialVideoProduction.broll.status === 'ready'
                              ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-100'
                              : 'border-red-300/45 bg-red-300/10 text-red-100'
                          }`}>
                            B-roll {socialVideoProduction.broll.status}
                          </span>
                        </div>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                        <div className="rounded-lg border border-red-300/20 bg-gray-950/45 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-red-100/60">Avatar</p>
                          <p className="mt-1 break-all text-sm text-red-50">{socialVideoProduction.selectedAvatarId || 'Default missing'}</p>
                        </div>
                        <div className="rounded-lg border border-red-300/20 bg-gray-950/45 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-red-100/60">Voice</p>
                          <p className="mt-1 break-all text-sm text-red-50">{socialVideoProduction.selectedVoiceId || 'Default missing'}</p>
                        </div>
                        <div className="rounded-lg border border-red-300/20 bg-gray-950/45 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-red-100/60">HeyGen job</p>
                          <p className="mt-1 break-all text-sm text-red-50">{socialVideoProduction.job?.id || 'Not created'}</p>
                          {socialVideoProduction.job?.heygenStatus && (
                            <p className="mt-1 text-xs text-red-50/60">{socialVideoProduction.job.heygenStatus}</p>
                          )}
                        </div>
                        <div className="rounded-lg border border-red-300/20 bg-gray-950/45 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-red-100/60">Final assets</p>
                          <p className="mt-1 text-sm text-red-50">
                            {socialVideoProduction.finalVideoUrl ? 'Video ready' : 'Final video pending'}
                          </p>
                          <p className="mt-1 text-xs text-red-50/60">
                            {socialVideoProduction.thumbnailUrl ? 'Thumbnail available' : 'Thumbnail pending'}
                          </p>
                        </div>
                      </div>

                      {socialVideoProduction.broll.candidates.length > 0 ? (
                        <div className="rounded-lg border border-red-300/20 bg-gray-950/45 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-red-100/60">Selected B-roll provenance</p>
                          <ul className="mt-2 space-y-1 text-xs leading-5 text-red-50/75">
                            {socialVideoProduction.broll.candidates.slice(0, 5).map((asset) => (
                              <li key={asset.id} className="break-words">
                                {asset.route || asset.filename} · {asset.route_description || asset.filename}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-red-300/30 bg-gray-950/45 p-3 text-sm text-red-50">
                          No B-roll candidates are attached yet. Prepare the asset packet, then capture or select B-roll from the video-generation B-roll library.
                        </div>
                      )}

                      {(socialVideoProduction.finalVideoUrl || socialVideoProduction.thumbnailUrl) && (
                        <div className="grid gap-2 lg:grid-cols-2">
                          {socialVideoProduction.finalVideoUrl && (
                            <a
                              href={socialVideoProduction.finalVideoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 rounded-lg border border-red-300/25 px-3 py-2 text-sm font-semibold text-red-50 transition-colors hover:bg-red-400/10"
                            >
                              Final video URL
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          {socialVideoProduction.thumbnailUrl && (
                            <a
                              href={socialVideoProduction.thumbnailUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 rounded-lg border border-red-300/25 px-3 py-2 text-sm font-semibold text-red-50 transition-colors hover:bg-red-400/10"
                            >
                              Thumbnail URL
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      )}

                      {(socialVideoProduction.readiness.blockers.length > 0 || socialVideoProduction.readiness.warnings.length > 0) && (
                        <div className="rounded-lg border border-amber-300/25 bg-amber-300/10 p-3 text-sm leading-6 text-amber-50">
                          {socialVideoProduction.readiness.blockers.length > 0 && (
                            <p>{socialVideoProduction.readiness.blockers[0]}</p>
                          )}
                          {socialVideoProduction.readiness.blockers.length === 0 && socialVideoProduction.readiness.warnings.length > 0 && (
                            <p>{socialVideoProduction.readiness.warnings[0]}</p>
                          )}
                        </div>
                      )}

                      <div className="flex flex-col gap-3 rounded-lg border border-red-300/20 bg-gray-950/45 p-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <p className="text-sm font-semibold text-red-50">Next action</p>
                          <p className="mt-1 text-xs leading-5 text-red-50/70">{socialVideoProduction.readiness.nextAction}</p>
                        </div>
                        <button
                          type="button"
                          onClick={handlePrepareAvatarVideo}
                          disabled={preparingAvatarVideo || !socialVideoProduction.readiness.readyForRenderApproval}
                          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-red-500 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {preparingAvatarVideo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Youtube className="h-3.5 w-3.5" />}
                          Prepare HeyGen Avatar Video
                        </button>
                      </div>
                    </div>
	                  )}
	                    </details>
	                  </div>
	                </div>
	              )}
            </div>

            {/* Audio section */}
            <div data-theme-surface="voiceover" className="rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                  <Volume2 className="w-4 h-4" /> Voiceover
                </h3>
                {isEditable && (
                  <button
                    onClick={handleRegenerateAudio}
                    disabled={regeneratingAudio || !voiceoverText}
                    className="flex items-center gap-1 px-2 py-1 bg-emerald-900/50 hover:bg-emerald-900/70 text-emerald-300 rounded-lg text-xs transition-colors disabled:opacity-50"
                  >
                    {regeneratingAudio ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                    Re-record
                  </button>
                )}
              </div>
              {item.voiceover_url ? (
                <audio controls className="w-full mb-3" src={item.voiceover_url}>
                  <track kind="captions" />
                </audio>
              ) : (
                <div className="mb-3 flex h-12 items-center justify-center rounded-lg border border-dashed border-border bg-muted/40 text-xs text-muted-foreground">
                  No voiceover generated yet
                </div>
              )}
              <div>
                <label htmlFor="social-voiceover-script" className="mb-1 block text-xs text-muted-foreground">Voiceover Script</label>
                <AutoSizingScriptTextarea
                  id="social-voiceover-script"
                  data-social-script-editor="voiceover-script"
                  value={voiceoverText}
                  onChange={(e) => setVoiceoverText(e.target.value)}
                  disabled={!isEditable}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground disabled:opacity-60"
                />
              </div>
            </div>

            {/* Source Meeting Traceability */}
            {item.meeting_record && (
              <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
                {/* Meeting header — always visible */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <FileText className="w-4 h-4 text-blue-400 flex-shrink-0" />
                      <h4 className="text-sm font-medium text-gray-200 truncate">
                        {item.meeting_record.meeting_title || `${item.meeting_record.meeting_type?.replace(/_/g, ' ')} meeting`}
                      </h4>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-gray-500 ml-6">
                      <span className="capitalize">{item.meeting_record.meeting_type?.replace(/_/g, ' ')}</span>
                      <span>{new Date(item.meeting_record.meeting_date).toLocaleDateString()} {new Date(item.meeting_record.meeting_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      {item.meeting_record.duration_minutes && (
                        <span>{item.meeting_record.duration_minutes}m</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {item.meeting_record.source_url && (
                      <a
                        href={item.meeting_record.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 bg-blue-500/10 px-2 py-1 rounded-lg border border-blue-500/30 hover:border-blue-500/50 transition-colors"
                      >
                        <ExternalLink className="w-3 h-3" /> Read.AI
                      </a>
                    )}
                    {item.meeting_record.recording_url && (
                      <a
                        href={item.meeting_record.recording_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 px-2 py-1 rounded-lg border border-emerald-500/30 hover:border-emerald-500/50 transition-colors"
                      >
                        <ExternalLink className="w-3 h-3" /> Recording
                      </a>
                    )}
                  </div>
                </div>

                {/* Extracted topic — always visible when present */}
                {item.topic_extracted && (
                  <div className="bg-gray-800 rounded-lg p-3 text-xs text-gray-400">
                    <div className="font-medium text-gray-300 mb-2">Extracted Topic</div>
                    <div className="space-y-1">
                      <div className="break-words"><span className="text-gray-500">Topic:</span> {item.topic_extracted.topic}</div>
                      <div className="break-words"><span className="text-gray-500">Angle:</span> {item.topic_extracted.angle}</div>
                      <div className="break-words"><span className="text-gray-500">Insight:</span> {item.topic_extracted.key_insight}</div>
                      {item.topic_extracted.personal_tie_in && (
                        <div className="break-words"><span className="text-gray-500">Personal tie-in:</span> {item.topic_extracted.personal_tie_in}</div>
                      )}
                      {item.topic_extracted.transcript_evidence && (
                        <div className="mt-2 border-t border-gray-700 pt-2">
                          <span className="text-gray-500">Transcript evidence:</span>
                          <blockquote className="mt-1 pl-3 border-l-2 border-amber-500/50 text-gray-300 italic break-words">
                            {item.topic_extracted.transcript_evidence}
                          </blockquote>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Collapsible deeper context */}
                <button
                  onClick={() => setShowSource(!showSource)}
                  className="flex items-center gap-2 text-xs text-gray-500 hover:text-gray-400 transition-colors"
                >
                  {showSource ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  {showSource ? 'Hide' : 'Show'} full context (framework, RAG, transcript)
                </button>

                {showSource && (
                  <div className="space-y-3 text-xs text-gray-400">
                    {item.hormozi_framework && (() => {
                      const hf = item.hormozi_framework as Record<string, unknown>
                      const entries = Object.entries(hf).filter(([, v]) => v && String(v).trim())
                      if (entries.length === 0) return null
                      return (
                        <div className="bg-gray-800 rounded-lg p-3">
                          <div className="font-medium text-gray-300 mb-1 flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-amber-400" /> Hormozi Framework
                          </div>
                          {entries.map(([key, val]) => (
                            <div key={key} className="break-words">
                              <span className="text-gray-500 capitalize">{key.replace(/_/g, ' ')}:</span>{' '}
                              {String(val)}
                            </div>
                          ))}
                        </div>
                      )
                    })()}
                    {item.rag_context && (
                      <div className="bg-gray-800 rounded-lg p-3">
                        <div className="flex items-center justify-between mb-1">
                          <div className="font-medium text-gray-300">RAG Personal Context</div>
                          <button
                            onClick={() => setExpandedSection('rag')}
                            className="p-1 text-gray-500 hover:text-gray-300 transition-colors"
                            title="Expand"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-xs text-gray-400 whitespace-pre-wrap break-words overflow-y-auto max-h-48">
                          {JSON.stringify(item.rag_context, null, 2)}
                        </div>
                      </div>
                    )}
                    {item.meeting_record.transcript && (
                      <div className="bg-gray-800 rounded-lg p-3">
                        <div className="flex items-center justify-between mb-1">
                          <div className="font-medium text-gray-300">Full transcript</div>
                          <button
                            onClick={() => setExpandedSection('transcript')}
                            className="p-1 text-gray-500 hover:text-gray-300 transition-colors"
                            title="Expand"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-xs text-gray-400 whitespace-pre-wrap break-words overflow-y-auto max-h-48">
                          {item.meeting_record.transcript}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Expanded content modal */}
	            <AnimatePresence>
	              {expandedSection && item?.meeting_record && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/70 backdrop-blur-sm"
                  onClick={() => setExpandedSection(null)}
                >
                  <motion.div
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.95, opacity: 0 }}
                    className="bg-gray-900 border border-gray-700 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between p-4 border-b border-gray-800">
                      <h3 className="text-sm font-semibold text-gray-200">
                        {expandedSection === 'rag' ? 'RAG Personal Context' : 'Full Transcript'}
                      </h3>
                      <button
                        onClick={() => setExpandedSection(null)}
                        className="p-1.5 text-gray-400 hover:text-gray-200 hover:bg-gray-800 rounded-lg transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4">
                      <div className="text-sm text-gray-300 whitespace-pre-wrap break-words leading-relaxed">
                        {expandedSection === 'rag'
                          ? JSON.stringify(item.rag_context, null, 2)
                          : item.meeting_record.transcript
                        }
                      </div>
                    </div>
                  </motion.div>
                </motion.div>
	              )}
	            </AnimatePresence>
	            </>
	            )}
	          </div>

          {/* Right column: Preview */}
          <div className="min-w-0 space-y-4">
            {acceleratedCampaignReview ? (
              <AcceleratedCampaignReview review={acceleratedCampaignReview} contentId={item.id} postText={postText} ctaUrl={ctaUrl} />
            ) : channelExperimentReview && !currentBoundMobileDecisionReview ? (
              <ChannelExperimentSocialReview item={item} />
            ) : campaignReviewPacket?.channel === 'youtube' || channelVideoPacket ? (
              <div
                id={persistedCurrentGate === 'asset_packet' ? socialContentGateAnchor(persistedCurrentGate) : undefined}
                className="scroll-mt-64 space-y-4"
              >
                {persistedCurrentGate === 'asset_packet' && (
                  <section aria-label="Jev asset packet current gate" className={`rounded-xl border p-4 ${youtubePackagingEvidence?.ready ? 'border-blue-600/35 bg-blue-500/10 text-blue-950 dark:border-blue-400/35 dark:text-blue-50' : 'border-red-600/35 bg-red-500/10 text-red-950 dark:border-red-400/35 dark:text-red-50'}`}>
                    <p className="text-xs font-semibold uppercase tracking-[0.14em]">Current internal review</p>
                    <h2 className="mt-1 text-lg font-semibold">Asset packet review</h2>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full border border-emerald-600/40 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-900 dark:text-emerald-100">Social Content: approved</span>
                      <span className={`rounded-full border px-2.5 py-1 font-semibold ${calendarPreparationReady ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100' : 'border-amber-600/40 bg-amber-500/10 text-amber-950 dark:text-amber-100'}`}>
                        Calendar preparation: {calendarPreparationReady ? 'ready' : 'pending'}
                      </span>
                      <span className={`rounded-full border px-2.5 py-1 font-semibold ${youtubePackagingEvidence?.ready ? 'border-blue-600/40 bg-blue-500/10 text-blue-950 dark:text-blue-100' : 'border-red-600/40 bg-red-500/10 text-red-950 dark:text-red-100'}`}>Current gate: asset packet · {youtubePackagingEvidence?.ready ? 'evidence ready' : 'blocked'}</span>
                    </div>
                    <p className="mt-3 text-sm leading-6">
                      {youtubePackagingEvidence?.ready
                        ? 'The version-bound Jev title and actual thumbnail have current scored evidence for internal review.'
                        : 'The Jev package remains on hold until the title and actual thumbnail both have current, attributable, fully scored evidence.'} This state does not enable providers, uploads, platform drafts, scheduling, publishing, credential changes, privacy-boundary changes, or external sends.
                    </p>
                  </section>
                )}
                {campaignReviewPacket?.channel === 'youtube' ? <SocialCampaignReviewPacket packet={campaignReviewPacket} /> : null}
                <ChannelNativeVideoReview item={{ ...item, post_text: postText, voiceover_text: voiceoverText }} />
                {Boolean(artifactEvidenceManifest) && !previewFixtureReadOnly ? (
                  <ArtifactEvidenceTrace
                    manifest={artifactEvidenceManifest}
                    currentContentVersion={item.updated_at}
                    packagingTarget={youtubePackagingTarget ?? undefined}
                    recordedSnapshot={recordedMobileDecision?.artifact_manifest_snapshot ?? item.recorded_internal_decision_receipt?.artifact_manifest_snapshot}
                  />
                ) : null}
              </div>
            ) : readOnlySocialVisualBacklogQaFixture ? (
              <section aria-label="YouTube review preview" className="min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
                <h3 className="flex items-center gap-2 text-sm font-semibold"><Youtube className="h-4 w-4 text-red-700 dark:text-red-300" />YouTube review preview</h3>
                <p className="mt-3 text-sm text-muted-foreground">The saved YouTube copy is approved. Its text and source details are withheld from this local review fixture.</p>
                <p className="mt-2 text-sm text-muted-foreground">No video or thumbnail is bound here. The visual contract is missing, so media and platform actions remain blocked.</p>
              </section>
            ) : (
              <>
                {campaignReviewPacket?.channel === 'linkedin' ? <SocialCampaignReviewPacket packet={campaignReviewPacket} /> : null}
                <LinkedInReviewSurface item={item} hasUnsavedChanges={hasUnsavedCopyChanges} onRefresh={() => fetchItem({ silent: true })} />
                <div data-theme-surface={`${item.platform}-preview-chrome`} className="min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-sm">
              <h3 className="mb-3 flex flex-wrap items-center gap-2 text-sm font-medium text-muted-foreground">
	                {id === DARK_CASTLE_VISUAL_QA_ID ? <Youtube className="h-4 w-4 text-red-700 dark:text-red-300" /> : item.platform === 'instagram' ? <Instagram className="h-4 w-4 text-pink-700 dark:text-pink-300" /> : <Linkedin className="h-4 w-4 text-blue-700 dark:text-blue-300" />}{id === DARK_CASTLE_VISUAL_QA_ID ? 'Corrected YouTube copy candidate' : reviewProjection.previewLabel}
                  <span className="ml-auto rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold text-foreground">Follows Portfolio theme</span>
              </h3>
              <div
                aria-label={reviewProjection.previewAriaLabel}
                data-media-canvas={reviewProjection.previewCanvas}
                className="rounded-lg border border-border bg-background p-4 text-foreground shadow-sm"
              >
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 flex items-center justify-center text-white font-bold text-sm">
                    AT
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-foreground">AmaduTown, LLC</div>
                    <div className="text-xs text-muted-foreground">Just now</div>
                  </div>
                </div>
                <CompactPostPreview key={item.id} text={getFullPostText({ ...item, post_text: postText, cta_text: ctaText, cta_url: ctaUrl, hashtags: hashtags.split(',').map(t => t.trim()).filter(Boolean) })} />
                {item.video_url ? <ReviewedVideoPlayer url={item.video_url} playbackUrl={item.video_playback_url} poster={asString(asRecord(ragContext?.reviewed_video_asset)?.thumbnail_url) || socialVideoProduction?.thumbnailUrl} /> : item.content_format === 'carousel' && carouselSlideUrls.length > 0 ? (
                  <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-border bg-muted">
                    <Image src={carouselSlideUrls[0]} alt="Carousel cover" className="object-contain" fill sizes="(max-width: 600px) 100vw, 600px" />
                    <div className="absolute bottom-2 right-2 bg-black/60 text-white text-[10px] px-1.5 py-0.5 rounded">
                      1/{carouselSlideUrls.length}
                    </div>
                  </div>
                ) : visualPreviewImageUrl ? (
                  <div className="relative aspect-[4/5] w-full overflow-hidden rounded-lg border border-border bg-muted">
                    <Image src={visualPreviewImageUrl} alt={visualPreviewAlt} className="object-contain" fill sizes="(max-width: 600px) 100vw, 600px" />
                  </div>
                ) : null}
              </div>
            </div>
              </>
            )}
          </div>
	        </div>
	        )}

	        {activeApprovalStep === mobileDecisionStep && mobileDecisionMode && (
	          <section id="social-mobile-decision-receipt" className="scroll-mt-28 rounded-xl border border-radiant-gold/35 bg-radiant-gold/5 p-4 sm:p-5" aria-label="Protected mobile Social Content decision">
	            <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
	              <div className="min-w-0">
	                <p className="admin-console-eyebrow">Protected mobile decision</p>
	                <h2 className="mt-1 text-lg font-semibold text-foreground">
	                  {recordedMobileDecision
	                    ? `Decision recorded. Next: ${recordedMobileDecision.next_gate.replace(/_/g, ' ')}.`
	                    : 'One decision. One version. One immutable receipt.'}
	                </h2>
	                <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
	                  This control uses the central Decision Queue packet and advances only one internal review gate. It cannot enable Slack, render or upload media, schedule, publish, send, or change provider credentials.
	                </p>
	              </div>
	              {mobileDecisionReadiness.packet ? (
	                <Link
	                  href={`/admin/agents/coordination?proposal=${encodeURIComponent(mobileDecisionReadiness.packet.work_item_id)}`}
	                  className={`admin-console-button-secondary ${SOCIAL_DECISION_CONTROL_BASE} shrink-0 xl:w-auto`}
	                >
	                  Open Decision Queue
	                  <ExternalLink className="h-4 w-4" />
	                </Link>
	              ) : null}
	            </div>

	            <div className="mt-4 grid gap-3 md:grid-cols-3">
	              <div className="rounded-lg border border-silicon-slate/70 bg-background/35 p-3">
	                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Action</p>
	                <p className="mt-1 text-sm font-semibold text-foreground">
	                  {recordedMobileDecision
	                    ? `${socialContentDecisionLabel(recordedMobileDecision.decision)} recorded`
	                    : 'Record internal review decision'}
	                </p>
	              </div>
	              <div className="rounded-lg border border-silicon-slate/70 bg-background/35 p-3">
	                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Bound value</p>
	                <p className="mt-1 break-all text-xs text-foreground">
	                  {mobileDecisionReadiness.packet?.content_updated_at || item.updated_at}
	                </p>
	              </div>
	              <div className="rounded-lg border border-silicon-slate/70 bg-background/35 p-3">
	                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Expected result</p>
	                <p className="mt-1 text-sm text-foreground">
	                  {recordedMobileDecision
	                    ? `Immutable receipt recorded; the next internal gate is ${recordedMobileDecision.next_gate}.`
	                    : mobileDecisionReadiness.packet
	                    ? `Approve runs the ${mobileDecisionReadiness.packet.current_gate.replace(/_/g, ' ')} command and moves to ${mobileDecisionReadiness.packet.next_gate}; revision returns this stage for repair; hold stays here.`
	                    : 'Actions remain locked until a receipt-complete Decision Queue packet is attached.'}
	                </p>
	              </div>
	            </div>

	            <div className="mt-4 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
	              {SOCIAL_CONTENT_DECISION_RECEIPT_KEYS.map((key) => {
	                const receipt = mobileDecisionReadiness.packet?.receipts[key]
	                const passed = Boolean(receipt && ['approved', 'passed', 'complete'].includes(receipt.status))
	                return (
	                  <div key={key} className={`min-w-0 rounded-lg border px-3 py-2 ${passed ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-red-500/30 bg-red-500/10'}`}>
	                    <div className="flex items-center justify-between gap-2">
	                      <span className="text-xs font-semibold capitalize text-foreground">{key}</span>
	                      <span className={`text-[10px] font-semibold uppercase tracking-[0.12em] ${passed ? 'text-emerald-800 dark:text-emerald-200' : 'text-red-800 dark:text-red-200'}`}>
	                        {passed ? 'ready' : 'blocked'}
	                      </span>
	                    </div>
	                    <p className="mt-1 break-all text-[11px] text-muted-foreground">{receipt?.receipt_id || 'receipt missing'}</p>
	                  </div>
	                )
	              })}
	            </div>

	            <div className="mt-4 rounded-lg border border-blue-500/25 bg-blue-500/10 p-3" aria-readonly="true">
	              <p className="text-xs font-semibold text-blue-900 dark:text-blue-100">Candidate projection is read-only</p>
	              <p className="mt-1 text-xs leading-5 text-blue-800/80 dark:text-blue-100/75">
	                {mobileDecisionReadiness.packet?.candidate_projection
	                  ? `${Object.keys(mobileDecisionReadiness.packet.candidate_projection).length} projected field(s) are attached to the immutable receipt snapshot; these controls cannot edit them.`
	                  : 'No candidate projection is attached. Decision controls cannot create or edit one.'}
	              </p>
	            </div>

	            {recordedMobileDecision ? (
	              <div className="mt-4 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3" role="status">
	                <div className="flex items-start gap-2">
	                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
	                  <div className="min-w-0">
	                    <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">Recorded decision verified</p>
	                    <p className="mt-1 text-xs leading-5 text-emerald-800/85 dark:text-emerald-100/80">
	                      {socialContentDecisionLabel(recordedMobileDecision.decision)} is recorded under immutable receipt{' '}
	                      <span className="break-all font-mono">{recordedMobileDecision.receipt_id}</span>. The content advanced to{' '}
	                      <span className="font-semibold">{recordedMobileDecision.next_gate}</span>; repeat decision controls remain locked and no external action was authorized.
	                    </p>
	                    <p className="mt-1 text-[11px] leading-5 text-emerald-800/70 dark:text-emerald-100/65">
	                      Reviewed version {recordedMobileDecision.reviewed_content_updated_at} · current version {recordedMobileDecision.current_content_updated_at}
	                    </p>
	                  </div>
	                </div>
	              </div>
	            ) : !mobileDecisionReadiness.ready ? (
	              <div className="mt-4 rounded-lg border border-red-500/35 bg-red-500/10 p-3" role="status">
	                <div className="flex items-start gap-2">
	                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-300" />
	                  <div>
	                    <p className="text-sm font-semibold text-red-900 dark:text-red-100">Decision blocked closed</p>
	                    <ul className="mt-1 space-y-1 text-xs leading-5 text-red-800/85 dark:text-red-100/80">
	                      {mobileDecisionReadiness.blockers.map((blocker) => <li key={blocker}>- {blocker}</li>)}
	                    </ul>
	                  </div>
	                </div>
	              </div>
	            ) : null}

	            {recordedMobileDecision ? (
	              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
	                <p className="text-xs leading-5 text-muted-foreground">This panel is now a receipt view. A new decision requires a new version-bound review packet.</p>
	                {recordedMobileDecision.next_gate === 'asset_packet' ? (
	                  <Link
	                    href={`/admin/social-content/${encodeURIComponent(id)}?step=visuals&review=mobile#social-asset-packet-gate`}
	                    className={`admin-console-button-secondary ${SOCIAL_DECISION_CONTROL_BASE} shrink-0 sm:w-auto`}
	                  >
	                    Open asset packet gate
	                    <ChevronRight className="h-4 w-4" />
	                  </Link>
	                ) : null}
	              </div>
	            ) : (
	              <div className="mt-4 grid gap-2 sm:grid-cols-3">
	                {(['approve', 'request_revision', 'hold'] as SocialContentDecision[]).map((decision) => {
	                const isLoading = mobileDecisionAction === decision
	                return (
	                  <button
	                    key={decision}
	                    type="button"
	                    onClick={() => handleMobileDecision(decision)}
	                    disabled={!mobileDecisionReadiness.ready || Boolean(mobileDecisionAction)}
	                    aria-busy={isLoading}
	                    data-decision-action={decision}
	                    data-action-hierarchy={decision === 'approve' ? 'primary' : decision === 'request_revision' ? 'secondary' : 'neutral'}
	                    className={`${SOCIAL_DECISION_ACTION_CLASS[decision]} ${SOCIAL_DECISION_CONTROL_BASE}`}
	                  >
	                    {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : decision === 'approve' ? <CheckCircle2 className="h-4 w-4" /> : decision === 'request_revision' ? <RefreshCw className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
	                    {socialContentDecisionLabel(decision)}
	                  </button>
	                )
	                })}
	              </div>
	            )}
	          </section>
	        )}

	        {/* ================================================================ */}
	        {/* SECTION 2: "Where & When" Publish Panel                          */}
        {/* ================================================================ */}
	        {activeApprovalStep === 'draft' && (
	        <div id="social-draft-approval-gate" className="scroll-mt-64 space-y-6 rounded-xl border-2 border-gray-700 bg-gray-900 p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-lg font-semibold text-gray-200 flex items-center gap-2">
              <Send className="w-5 h-5 text-green-400" />
              {isDraftOnlyPilot ? 'Draft Approval Gate' : receiptBackedLinkedInReview ? 'Internal LinkedIn Handoff' : 'Copy approval & planning'}
            </h2>
            {showsLinkedInDraftHandoff && (
              <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[10px] font-semibold ${GATE_STATE_CONFIG[linkedinDraftGateState].className}`}>
                LinkedIn draft: {GATE_STATE_CONFIG[linkedinDraftGateState].label}
              </span>
            )}
          </div>

          {showsLinkedInDraftHandoff && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">LinkedIn Draft Handoff</p>
                  <p className="mt-2 text-sm leading-6 text-amber-50/90">
                    {receiptBackedLinkedInReview
                      ? 'Create one internal review handoff from the current approved copy, visual, asset packet, and immutable privacy decision. No LinkedIn account draft or provider action is created.'
                      : 'Create the LinkedIn-ready draft packet after copy, visual assets, asset packet, and privacy gates are ready. Public publishing remains locked behind a later approval.'}
                  </p>
                  {linkedinDraftHandoff && (
                    <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm leading-6 text-emerald-50">
                      <p className="font-semibold">Draft packet ready</p>
                      <p className="mt-1 text-emerald-50/80">
                        Created {asString(linkedinDraftHandoff.created_at) ? new Date(asString(linkedinDraftHandoff.created_at)).toLocaleString() : 'for LinkedIn handoff'}.
                        {asString(linkedinDraftWorkItem.id) ? ` Work item ${asString(linkedinDraftWorkItem.id)} is ${asString(linkedinDraftWorkItem.status) || 'assigned'}.` : ''}
                      </p>
                      {asString(linkedinDraftHandoff.version) === 'linkedin_draft_handoff_v2' && (
                        <div className="mt-2 break-all text-xs text-emerald-50/80">
                          <p>Bound version: {asString(linkedinDraftHandoff.source_content_updated_at)}</p>
                          <p>Privacy decision: {asString(linkedinDraftHandoff.privacy_decision_receipt_id)}</p>
                          <p>Approved visual: {asString(linkedinDraftHandoff.approved_visual_sha256)}</p>
                          <p>Canonical lineage: copy → visual review → asset packet → privacy</p>
                          <p>Copy decision: {asString(linkedinDraftLineage?.copy_receipt_id)}</p>
                          <p>Visual decision: {asString(linkedinDraftLineage?.visual_review_receipt_id)}</p>
                          <p>Asset packet decision: {asString(linkedinDraftLineage?.asset_packet_receipt_id)}</p>
                          <p>External account draft: no · Internal review only</p>
                        </div>
                      )}
                    </div>
                  )}
                  {linkedinDraftBlockers.length > 0 && (receiptBackedLinkedInReview || !linkedinDraftHandoff) && (
                    <div className="mt-3 rounded-lg border border-amber-500/25 bg-background/35 p-3 text-sm leading-6 text-amber-50/90">
                      <p className="font-semibold">Still needed</p>
                      <ul className="mt-1 space-y-1">
                        {linkedinDraftBlockers.map((blocker) => <li key={blocker}>- {blocker}</li>)}
                      </ul>
                    </div>
                  )}
                  {isDraftOnlyPilot && renderSectionGateControls('linkedin_draft', 'LinkedIn draft', linkedinDraftGateState, {
                    approveLabel: 'Approve LinkedIn Draft Handoff',
                    rejectLabel: 'Reject LinkedIn Draft Handoff',
                    approveDisabled: linkedinDraftBlockers.length > 0 && !linkedinDraftHandoff,
                    rejectDisabled: linkedinDraftBlockers.length > 0 && !linkedinDraftHandoff,
                    notePlaceholder: 'What must be resolved before LinkedIn draft handoff?',
                  })}
                </div>
                <button
                  type="button"
                  onClick={handleCreateLinkedInDraft}
                  disabled={!canCreateLinkedInDraft || creatingLinkedInDraft}
                  className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed xl:w-auto ${
                    canCreateLinkedInDraft
                      ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                      : 'border border-amber-500/25 bg-gray-950/40 text-amber-100/50'
                  }`}
                >
                  {creatingLinkedInDraft ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
                  {asString(linkedinDraftHandoff?.version) === 'linkedin_draft_handoff_v2'
                    ? 'LinkedIn Handoff Recorded'
                    : linkedinDraftHandoff ? 'Refresh LinkedIn Draft'
                      : receiptBackedLinkedInReview ? 'Create Internal LinkedIn Handoff' : 'Create LinkedIn Draft'}
                </button>
              </div>
            </div>
          )}

          {videoPrivacyBlocked && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm leading-6 text-red-50/90">
              <p className="font-semibold text-red-100">Video privacy review required</p>
              <p className="mt-1">
                {redactionGate.message} Approve redactions, mark safe exceptions, or reject risky clips before this content can become publish-ready.
              </p>
            </div>
          )}

          {/* Platform pills */}
          {!isDraftOnlyPilot && (
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-3">Planned channels</label>
              <div className="flex flex-wrap gap-2">
                {PLATFORMS.map((p) => {
                  const isActive = targetPlatforms.includes(p.value)
                  const colors = PLATFORM_COLORS[p.value] || PLATFORM_COLORS.linkedin
                  return (
                    <button
                      key={p.value}
                      type="button"
                      onClick={() => p.enabled && isEditable && togglePlatform(p.value)}
                      disabled={!isEditable || !p.enabled}
                      className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium border transition-all disabled:cursor-not-allowed ${
                        !p.enabled
                          ? 'opacity-40 bg-gray-800 border-gray-700 text-gray-500'
                          : isActive
                            ? colors.active
                            : colors.inactive
                      }`}
                    >
                      {PLATFORM_ICONS[p.value]}
                      {p.label}
                      {!p.enabled && <span className="text-xs">(coming soon)</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Schedule radio */}
          {!isDraftOnlyPilot && (
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-3">Planned date</label>
              <div className="space-y-3">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="radio"
                    name="schedule"
                    checked={!scheduledFor}
                    onChange={() => setScheduledFor('')}
                    disabled={!isEditable}
                    className="text-green-500 focus:ring-green-500 bg-gray-800 border-gray-600"
                  />
                  <span className="text-sm text-gray-300">No planned date</span>
                </label>
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="radio"
                    name="schedule"
                    checked={!!scheduledFor}
                    onChange={() => {
                      const tomorrow = new Date()
                      tomorrow.setDate(tomorrow.getDate() + 1)
                      tomorrow.setHours(9, 0, 0, 0)
                      setScheduledFor(tomorrow.toISOString().slice(0, 16))
                    }}
                    disabled={!isEditable}
                    className="text-amber-500 focus:ring-amber-500 bg-gray-800 border-gray-600"
                  />
                  <span className="text-sm text-gray-300">Set a planned date</span>
                </label>
                <AnimatePresence>
                  {scheduledFor && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <input
                        type="datetime-local"
                        value={scheduledFor}
                        onChange={(e) => setScheduledFor(e.target.value)}
                        disabled={!isEditable}
                        className="ml-7 bg-gray-800 text-gray-300 border border-gray-700 rounded-lg px-3 py-2 text-sm disabled:opacity-60"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          )}

          {/* Admin Notes */}
          <div>
            <label className="block text-sm font-medium text-gray-400 mb-2">Admin Notes</label>
            <textarea
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              rows={2}
              placeholder="Internal notes about this post..."
              className="w-full bg-gray-800 text-gray-200 border border-gray-700 rounded-lg px-3 py-2 text-sm resize-y"
            />
          </div>

          {/* Action buttons */}
          {isEditable && !mobileDecisionMode && (
            <div className="space-y-2">
            <p className="text-xs text-gray-400">Copy approval advances this draft to visual review. The planned date is a review deadline; release requires separate approval.</p>
            {!canApproveCurrentDraft && approveBlockedTitle && <p role="status" className="text-xs text-amber-200">{approveBlockedTitle}</p>}
            <div className="flex flex-col gap-2 border-t border-gray-700 pt-4 sm:flex-row sm:items-center sm:justify-end">
              {copyReviewCanDecide && (
                <button
                  onClick={() => void handleReject()}
                  disabled={saving}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-900/50 px-4 py-2 text-sm text-red-400 transition-colors hover:bg-red-900/30 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
                  {copyRejectActionLabel}
                </button>
              )}
              <button
                onClick={() => {
                  if (!isDraftOnlyPilot && targetPlatforms.length === 0) {
                    showMsg('error', 'Select at least one platform')
                    return
                  }
                  setShowConfirmModal(true)
                }}
                disabled={!copyReviewCanDecide || approving || !canApproveCurrentDraft || videoPrivacyBlocked}
                title={approveBlockedTitle}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-green-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {approving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                {approveActionLabel}
              </button>
            </div>
            </div>
          )}

          {/* Published state info */}
          {!isEditable && item.published_at && (
            <div className="text-sm text-green-400 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              Published {new Date(item.published_at).toLocaleString()}
            </div>
          )}
          {!isEditable && item.status === 'scheduled' && item.scheduled_for && (
            <div className="text-sm text-amber-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" />
              Scheduled for {new Date(item.scheduled_for).toLocaleString()}
            </div>
          )}
        </div>
        )}

        {/* ================================================================ */}
        {/* SECTION 2A: Platform Submission Path                              */}
        {/* ================================================================ */}
	        {activeApprovalStep === 'submit' && (
	        <div id="social-platform-submission-gate" className="scroll-mt-64 rounded-xl border-2 border-gray-700 bg-gray-900 p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-200">
                <Send className="h-5 w-5 text-blue-300" />
                Platform Submission Path
              </h2>
              <p className="mt-1 text-sm leading-6 text-gray-400">
                Human approval moves the item through draft handoff, final submission gate, then automatic platform submission only where an integration is connected.
              </p>
            </div>
            <span className={`inline-flex w-fit rounded-full border px-2.5 py-1 text-xs font-semibold ${GATE_STATE_CONFIG[platformSubmissionGateState].className}`}>
              Platform execution: {GATE_STATE_CONFIG[platformSubmissionGateState].label}
            </span>
          </div>

          {item.platform === 'youtube' && asString(ragContext?.current_gate) === 'platform_submission' && (
            <Link href={`/admin/social-content/youtube/final-submission-review?content=${encodeURIComponent(id)}`}
              className="mt-4 inline-flex rounded-lg border border-amber-400/50 px-4 py-2 text-sm font-semibold text-amber-100 hover:bg-amber-400/10">
              Prepare internal YouTube Decision Queue packet
            </Link>
          )}

          <div className="mt-4 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs leading-5 text-emerald-50/90">
            {checkMetaHandoff && submissionGateStatus === 'approved' && !metaHandoff
              ? 'Final approval could not be verified for this handoff. Refresh evidence before continuing.'
              : platformSubmissionGate?.status === 'approved'
              ? 'Final approval is recorded. Provider submission still requires a configured integration and an eligible execution state.'
              : 'Until the final submission gate is approved, this path does not generate media, upload files, schedule externally, publish, or create public posts.'}
            {platformSubmissionGate?.status === 'approved' && (!checkMetaHandoff || metaHandoff) ? (
              <span className="mt-1 block text-emerald-100">
                Final submission approved for {(platformSubmissionGate.platforms ?? platformSubmissionTargets).map((platform) => PLATFORMS.find((candidate) => candidate.value === platform)?.label ?? platform).join(', ')}.
              </span>
            ) : null}
          </div>

          <div aria-label="Release evidence" className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <span role="status" className="text-amber-100">{socialReleaseReview(item).label || releaseNotice || 'Review the selected platform before release.'}</span>
            <button type="button" onClick={() => setApprovalStep('status')} disabled={!item.publishes?.length} className="text-blue-200 underline disabled:opacity-50">View receipts</button>
            <button type="button" onClick={() => void refreshReleaseEvidence()} disabled={publishing} className="text-blue-200 underline disabled:opacity-50">Refresh evidence</button>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {platformSubmissionPlan.platforms.map((platformPlan) => {
                  const automaticStage = platformPlan.stages.find((stage) => stage.key === 'automatic_submission')
                  const configurationStage = platformPlan.stages.find((stage) => stage.key === 'platform_configuration')
                  const finalGateStage = platformPlan.stages.find((stage) => stage.key === 'final_submission_gate')
                  const firstIncomplete = platformPlan.stages.find(stage => stage.state !== 'complete')
                  const recoveryStep: ApprovalStep | null = firstIncomplete?.key === 'human_approval' ? 'copy' : firstIncomplete?.key === 'asset_readiness' ? 'visuals' : firstIncomplete?.key === 'platform_draft_handoff' ? 'draft' : null
                  const releaseState = socialReleaseReview(item, platformPlan.platform)
                  const instagramPrerequisiteFailure = platformPlan.platform === 'instagram' ? platformSubmissionPrerequisiteFailure : null
                  const draftBlocker = draftHandoffBlockers[platformPlan.platform]
                  const releaseLocked = publishing || releaseEvidenceUnavailable || releaseState.locked || Boolean(instagramPrerequisiteFailure || draftBlocker)
                  const canSubmitPlatform = !releaseLocked && !releaseState.continuation && automaticStage?.state === 'available'
                  const continuationReady = releaseState.continuation && platformPlan.stages.filter(stage => !['final_submission_gate','automatic_submission'].includes(stage.key)).every(stage => stage.state === 'complete')
                  const canApproveFinalSubmission = !releaseLocked && (continuationReady || (!releaseState.continuation && finalGateStage?.state === 'pending'))
                  const awaitingHandoff = draftBlocker && !platformSubmissionPrerequisiteFailure && !submissionGateStatus
                    && !releaseState.locked && configurationStage?.state === 'complete' && platformPlan.publishStatus === 'pending'
                  const shouldAutoSubmit = platformPlan.automaticSubmissionSupported && !FINAL_GATE_ONLY_PLATFORMS.has(platformPlan.platform)
                  const approveSubmissionLabel = shouldAutoSubmit
                    ? 'Approve & submit'
                    : FINAL_GATE_ONLY_PLATFORMS.has(platformPlan.platform)
                      ? 'Approve final gate'
                      : 'Approve manual handoff'
                  return (
                <div key={platformPlan.platform} className="rounded-lg border border-gray-800 bg-gray-950/45 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-700 bg-gray-900 text-gray-300">
                        {PLATFORM_ICONS[platformPlan.platform] ?? <Send className="h-4 w-4" />}
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-gray-100">{platformPlan.label}</p>
                        <p className="text-xs text-gray-500">
                          {platformPlan.automaticSubmissionSupported ? 'Automatic submission supported' : 'Manual submission required'}
                        </p>
                      </div>
                    </div>
                    {platformPlan.publishStatus ? (
                      <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-[0.68rem] font-semibold text-gray-300">
                        {platformPlan.publishStatus}
                      </span>
                    ) : null}
                  </div>

                  {recoveryStep && (
                    <button type="button" onClick={() => handleReviewGateJump(recoveryStep)} className="mt-3 w-full rounded-lg bg-amber-400 px-3 py-2 text-sm font-semibold text-slate-950">
                      {recoveryStep === 'visuals' ? 'Review assets and privacy' : recoveryStep === 'draft' ? 'Review platform draft' : 'Review current copy'}
                    </button>
                  )}
                  <div className="mt-3 space-y-2">
                    {platformPlan.stages.map((stage) => (
                      <div key={stage.key} className={`rounded-md border px-3 py-2 ${platformStageClass(stage.state)}`}>
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${platformStageDotClass(stage.state)}`} />
                            <span className="truncate text-xs font-semibold">{stage.label}</span>
                          </div>
                          <span className="shrink-0 text-[0.62rem] uppercase tracking-[0.12em] opacity-75">
                            {stage.state}
                          </span>
                        </div>
                        <p className="mt-1 text-[0.68rem] leading-5 opacity-80">{stage.key === 'asset_readiness' && isDraftOnlyPilot && stage.state !== 'complete'
                          ? !visualAssetReady ? 'No linked visual asset. Attach the approved image or video, then review assets and privacy.'
                            : !assetPacketReady ? 'Asset packet is missing. Prepare it from the linked asset, then review privacy and rights.'
                            : !visualPrivacyReady ? (productionAssets ? redactionGate.message : 'Privacy and rights review is not recorded for this asset.')
                            : 'Asset, packet, or privacy approval is pending. Review the visual gate.'
                          : stage.detail}</p>
                      </div>
                    ))}
                  </div>

                  {platformPlan.youtubeReadiness ? (
                    <div className="mt-3 rounded-lg border border-red-500/25 bg-red-950/20 p-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-red-200">
                            YouTube release readiness
                          </p>
                          <p className="mt-1 text-[0.68rem] leading-5 text-red-50/80">
                            {'Context/source basis -> script/copy review -> video/asset/privacy QA -> platform draft/readiness -> final human submission gate -> configured YouTube upload adapter.'}
                          </p>
                        </div>
                        <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-[0.62rem] font-semibold ${
                          platformPlan.youtubeReadiness.ready
                            ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
                            : 'border-amber-500/35 bg-amber-500/10 text-amber-100'
                        }`}>
                          {platformPlan.youtubeReadiness.ready ? 'Ready' : 'Needs review'}
                        </span>
                      </div>
                      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
                        {[
                          ['Title', platformPlan.youtubeReadiness.reviewValues.title],
                          ['Description', platformPlan.youtubeReadiness.reviewValues.description],
                          ['Thumbnail/readiness', platformPlan.youtubeReadiness.reviewValues.thumbnail],
                          ['Final video URL', platformPlan.youtubeReadiness.reviewValues.finalVideoUrl],
                          ['Privacy/rights/redaction', platformPlan.youtubeReadiness.reviewValues.privacyRightsRedaction],
                          ['Visibility', platformPlan.youtubeReadiness.reviewValues.visibility],
                          ['Target channel', platformPlan.youtubeReadiness.reviewValues.targetChannel],
                          ['Provider config', platformPlan.youtubeReadiness.reviewValues.providerConfig],
                        ].map(([label, value]) => (
                          <div key={label} className="rounded-md border border-gray-800 bg-gray-950/50 px-2.5 py-2">
                            <dt className="text-[0.62rem] font-semibold uppercase tracking-[0.12em] text-gray-500">{label}</dt>
                            <dd className="mt-1 line-clamp-2 break-words text-xs leading-5 text-gray-200">
                              {value || 'Missing'}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div className="mt-3 space-y-2">
                        {platformPlan.youtubeReadiness.checks.map((check) => (
                          <div key={check.key} className={`rounded-md border px-3 py-2 ${platformStageClass(check.state)}`}>
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className={`h-2 w-2 shrink-0 rounded-full ${platformStageDotClass(check.state)}`} />
                                <span className="truncate text-xs font-semibold">{check.label}</span>
                              </div>
                              <span className="shrink-0 text-[0.62rem] uppercase tracking-[0.12em] opacity-75">
                                {check.state}
                              </span>
                            </div>
                            <p className="mt-1 text-[0.68rem] leading-5 opacity-80">{check.detail}</p>
                          </div>
                        ))}
                      </div>
                      {platformPlan.youtubeReadiness.checks.some((check) => (
                        check.key === 'configured_youtube_upload_adapter' && check.state === 'blocked'
                      )) ? (
                        <div className="mt-3 flex flex-col gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 sm:flex-row sm:items-center sm:justify-between">
                          <p className="text-xs leading-5 text-amber-50/85">
                            Connect the YouTube channel before final upload. This authorizes the adapter only; it does not submit or publish this item.
                          </p>
                          <button
                            type="button"
                            onClick={handleConnectYouTube}
                            disabled={connectingYouTube}
                            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-2 text-xs font-semibold text-amber-50 transition-colors hover:bg-amber-400/25 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {connectingYouTube ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                            {connectingYouTube ? 'Opening YouTube...' : 'Connect YouTube'}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {platformPlan.platform === 'x' && configurationStage?.state === 'blocked' ? (
                    <div className="mt-3 flex flex-col gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs leading-5 text-amber-50/85">
                        Connect @amadutown before final X submission. This authorizes the adapter only; it does not post this item until the final submit action runs.
                      </p>
                      <button
                        type="button"
                        onClick={handleConnectX}
                        disabled={connectingX}
                        className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-amber-400/50 bg-amber-400/15 px-3 py-2 text-xs font-semibold text-amber-50 transition-colors hover:bg-amber-400/25 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {connectingX ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                        {connectingX ? 'Opening X...' : 'Connect X'}
                      </button>
                    </div>
                  ) : null}

                  {platformPlan.platform === 'instagram' && configurationStage?.state === 'blocked' ? (
                    <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
                      <p className="text-xs font-semibold text-amber-50">
                        Instagram provider setup is blocked.
                      </p>
                      <p className="mt-1 text-xs leading-5 text-amber-50/85">
                        Confirm a Professional Instagram account, Meta Page linkage, access token, IG user/business account ID, and Meta app review or publishing permissions before final handoff. Secrets stay in the approved config path and are not shown here.
                      </p>
                    </div>
                  ) : null}

                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs leading-5 text-gray-400">{instagramPrerequisiteFailure
                      ? `${instagramPrerequisiteFailure.blockers[0]} ${instagramPrerequisiteFailure.recovery_action}`
                      : releaseLocked ? releaseState.label || releaseNotice || draftBlocker || 'Refresh release evidence before continuing.' : platformPlan.nextAction}</p>
                    {canApproveFinalSubmission || awaitingHandoff ? (
                      <button
                        type="button"
                        onClick={() => handleApprovePlatformSubmission([platformPlan.platform], shouldAutoSubmit)}
                        disabled={!canApproveFinalSubmission}
                        title={draftBlocker}
                        className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {approveSubmissionLabel}
                      </button>
                    ) : canSubmitPlatform ? (
                      <button
                        type="button"
                        onClick={() => handleRetryPublish([platformPlan.platform])}
                        disabled={publishing}
                        className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-100 transition-colors hover:bg-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                        Submit to {platformPlan.label}
                      </button>
                    ) : platformPlan.platformPostUrl ? (
                      <a
                        href={platformPlan.platformPostUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/20"
                      >
                        View Post
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        )}

	        {/* ================================================================ */}
	        {/* SECTION 2B: Engagement Metrics                                   */}
	        {/* ================================================================ */}
	        {activeApprovalStep === 'status' && (
	        <div id="social-publication-status-gate" className="scroll-mt-64 space-y-6">
	        {item.linkedin_failure_recovery ? (
	          <section className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4" aria-label="LinkedIn failure reconciliation">
	            <h2 className="text-base font-semibold text-amber-50">LinkedIn failure ready for reconciliation</h2>
	            <p className="mt-2 text-sm text-amber-50/90">{item.linkedin_failure_recovery.error}</p>
	            <p className="mt-2 text-xs text-amber-50/75">The canonical recovery receipt and approved content version match. This records the failed attempt and restores a governed retry control. It does not call LinkedIn, upload, schedule, or publish.</p>
	            <button type="button" onClick={() => void handleReconcileLinkedInFailure()} disabled={publishing}
	              className="mt-3 inline-flex min-h-9 items-center rounded-lg border border-amber-400/50 px-3 py-2 text-xs font-semibold text-amber-50 disabled:opacity-50">
	              Reconcile failed LinkedIn attempt
	            </button>
	          </section>
	        ) : null}
	        {item.schedule_recovery ? (
	          <section id="scheduled-publish-recovery" className="scroll-mt-64 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 sm:p-5" aria-label="Scheduled publication recovery">
	            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
	              <div className="min-w-0">
	                <p className="text-xs font-semibold uppercase tracking-wide text-amber-200">Scheduled publication paused</p>
	                <h2 className="mt-1 text-lg font-semibold text-amber-50">Human schedule decision required</h2>
	                <p className="mt-2 break-words text-sm leading-6 text-amber-50/90">{item.schedule_recovery.stale_reason}</p>
	              </div>
	              <span className="inline-flex w-fit shrink-0 rounded-full border border-amber-400/40 px-2.5 py-1 text-xs font-semibold text-amber-100">
	                No automatic publication
	              </span>
	            </div>

	            <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
	              <div className="min-w-0 rounded-lg border border-amber-500/25 bg-gray-950/35 p-3">
	                <dt className="text-xs font-semibold uppercase tracking-wide text-amber-100/70">Prior scheduled time</dt>
	                <dd className="mt-1 break-words text-sm text-amber-50">{item.schedule_recovery.prior_scheduled_for ? new Date(item.schedule_recovery.prior_scheduled_for).toLocaleString() : 'Unavailable'}</dd>
	              </div>
	              <div className="min-w-0 rounded-lg border border-amber-500/25 bg-gray-950/35 p-3">
	                <dt className="text-xs font-semibold uppercase tracking-wide text-amber-100/70">Owner</dt>
	                <dd className="mt-1 break-words text-sm text-amber-50">{item.schedule_recovery.owner}</dd>
	              </div>
	              <div className="min-w-0 rounded-lg border border-amber-500/25 bg-gray-950/35 p-3 sm:col-span-2">
	                <dt className="text-xs font-semibold uppercase tracking-wide text-amber-100/70">Next action</dt>
	                <dd className="mt-1 break-words text-sm leading-6 text-amber-50">{item.schedule_recovery.next_action}</dd>
	              </div>
	            </dl>

	            {item.schedule_recovery.state === 'blocked' ? (
	              <div className="mt-4 rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-sm leading-6 text-red-100">
	                Recovery controls are disabled until the canonical work-item ambiguity is resolved.
	              </div>
	            ) : (
	              <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
	                <div className="min-w-0 space-y-3">
	                  <label className="block min-w-0">
	                    <span className="text-sm font-semibold text-amber-50">New future schedule</span>
	                    <input
	                      type="datetime-local"
	                      value={recoveryScheduledFor}
	                      min={new Date().toISOString().slice(0, 16)}
	                      onChange={(event) => setRecoveryScheduledFor(event.target.value)}
	                      disabled={Boolean(applyingScheduleRecovery)}
	                      className="mt-2 block min-h-11 w-full min-w-0 rounded-lg border border-amber-500/35 bg-gray-950/50 px-3 py-2 text-sm text-amber-50 disabled:opacity-60"
	                    />
	                  </label>
	                  <label className="flex min-h-11 items-start gap-3 rounded-lg border border-amber-500/25 bg-gray-950/35 p-3 text-sm leading-6 text-amber-50">
	                    <input
	                      type="checkbox"
	                      checked={reconfirmPublicationIntent}
	                      onChange={(event) => setReconfirmPublicationIntent(event.target.checked)}
	                      disabled={Boolean(applyingScheduleRecovery)}
	                      className="mt-1 h-4 w-4 shrink-0"
	                    />
	                    <span>I explicitly reconfirm publication intent for the new future schedule.</span>
	                  </label>
	                </div>
	                <div className="grid w-full gap-2 sm:grid-cols-2 lg:w-auto lg:grid-cols-1">
	                  <button
	                    type="button"
	                    onClick={() => void handleScheduleRecovery('reschedule_reconfirm')}
	                    disabled={Boolean(applyingScheduleRecovery) || !recoveryScheduledFor || !reconfirmPublicationIntent}
	                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-gray-950 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
	                  >
	                    {applyingScheduleRecovery === 'reschedule_reconfirm' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
	                    Reschedule and reconfirm
	                  </button>
	                  <button
	                    type="button"
	                    onClick={() => void handleScheduleRecovery('cancel_scheduled_publication')}
	                    disabled={Boolean(applyingScheduleRecovery)}
	                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-red-500/45 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-100 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
	                  >
	                    {applyingScheduleRecovery === 'cancel_scheduled_publication' ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
	                    Cancel scheduled publication
	                  </button>
	                </div>
	              </div>
	            )}
	          </section>
	        ) : null}
	        {(item.status === 'published' || engagementLatest) && (
	          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-gray-800 bg-gray-900 p-5"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-200">
                  <BarChart3 className="h-5 w-5 text-amber-300" />
                  Automated engagement signal
                </h2>
                <p className="mt-1 text-sm leading-6 text-gray-400">
                  Metrics are refreshed from the configured read-only LinkedIn/Apify path and saved into this draft packet. This does not publish, schedule, DM, or trigger outbound work.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRefreshEngagement}
                disabled={refreshingEngagement}
                className="inline-flex w-fit items-center gap-2 rounded-lg border border-amber-500/40 px-3 py-2 text-sm text-amber-200 transition-colors hover:bg-amber-500/10 disabled:opacity-50"
              >
                {refreshingEngagement ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Refresh metrics
              </button>
            </div>

            {engagementLatest ? (
              <div className="mt-4 grid gap-3 lg:grid-cols-[repeat(4,minmax(0,1fr))]">
                <div className="rounded-lg border border-gray-800 bg-gray-950/45 p-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Score</p>
                  <p className="mt-1 text-2xl font-semibold text-amber-200">{engagementScore ?? 0}</p>
                  <p className="mt-1 text-xs text-gray-500">{engagementRecommendationLabel || 'Keep watching'}</p>
                </div>
                <div className="rounded-lg border border-gray-800 bg-gray-950/45 p-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Comments</p>
                  <p className="mt-1 text-2xl font-semibold text-gray-100">{engagementComments}</p>
                  <p className="mt-1 text-xs text-gray-500">High weight signal</p>
                </div>
                <div className="rounded-lg border border-gray-800 bg-gray-950/45 p-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Shares</p>
                  <p className="mt-1 text-2xl font-semibold text-gray-100">{engagementShares}</p>
                  <p className="mt-1 text-xs text-gray-500">Reposts included</p>
                </div>
                <div className="rounded-lg border border-gray-800 bg-gray-950/45 p-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gray-500">Reactions</p>
                  <p className="mt-1 text-2xl font-semibold text-gray-100">{engagementReactions}</p>
                  <p className="mt-1 text-xs text-gray-500">{engagementCapturedAt ? `Captured ${new Date(engagementCapturedAt).toLocaleString()}` : 'Latest snapshot'}</p>
                </div>
                <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 lg:col-span-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">Mapped backlog theme</p>
                  <p className="mt-1 text-sm leading-6 text-amber-50/90">
                    {engagementTheme || 'No backlog theme mapped yet.'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-gray-800 bg-gray-950/45 p-4 text-sm leading-6 text-gray-400">
                No engagement snapshot has been captured yet. Refresh metrics after the LinkedIn post is published and visible to the configured Apify source.
              </div>
            )}
          </motion.div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-xl border border-gray-800 bg-gray-900 p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-200">
                <MessageSquare className="h-5 w-5 text-amber-300" />
                Comment response panel
              </h2>
              <p className="mt-1 text-sm leading-6 text-gray-400">
                Review imported provider comments and record local reply decisions. This panel does not submit external replies without a verified provider capability and human gate.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href="/admin/social-content/engagement-inbox"
                className="inline-flex min-h-9 items-center justify-center rounded-lg border border-gray-700 px-3 py-2 text-xs font-semibold text-gray-200 transition-colors hover:bg-gray-800"
              >
                Engagement Inbox
              </Link>
              <button
                type="button"
                onClick={() => void handleCommentInboxRefresh()}
                disabled={refreshingCommentInbox || !selectedCommentPublish}
                className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-100 transition-colors hover:bg-amber-500/20 disabled:opacity-60"
              >
                {refreshingCommentInbox ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                {refreshingCommentInbox ? 'Refreshing comments' : 'Refresh comments'}
              </button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 rounded-lg border border-gray-700 bg-gray-950/45 p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="min-w-0 text-xs font-semibold text-gray-300">
              Published destination for comment refresh
              <select
                value={selectedCommentPublish?.id ?? ''}
                onChange={(event) => {
                  setSelectedCommentPublishId(event.target.value)
                  setCommentRefreshState(null)
                }}
                disabled={refreshingCommentInbox || commentRefreshPublishes.length === 0}
                className="mt-1 block min-h-10 w-full rounded-lg border border-gray-600 bg-gray-900 px-3 text-sm text-gray-100 disabled:opacity-60"
              >
                <option value="">Select one published destination</option>
                {commentRefreshPublishes.map((publish) => (
                  <option key={publish.id} value={publish.id}>
                    {PLATFORMS.find((candidate) => candidate.value === publish.platform)?.label ?? publish.platform} · post {publish.platform_post_id}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-gray-300">
              Comment limit
              <select
                value={commentRefreshLimit}
                onChange={(event) => setCommentRefreshLimit(Number(event.target.value))}
                disabled={refreshingCommentInbox || commentRefreshPublishes.length === 0}
                className="mt-1 block min-h-10 w-full rounded-lg border border-gray-600 bg-gray-900 px-3 text-sm text-gray-100 disabled:opacity-60"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
              </select>
            </label>
            <p className="min-w-0 text-xs leading-5 text-gray-400 sm:col-span-2">
              {selectedCommentPublish
                ? <>
                  Selected: {PLATFORMS.find((candidate) => candidate.value === selectedCommentPublish.platform)?.label ?? selectedCommentPublish.platform}
                  {' · published post '}<span className="break-all font-mono text-gray-200">{selectedCommentPublish.platform_post_id}</span>
                  . Refreshing reads this provider and saves comments to the canonical inbox.
                </>
                : commentRefreshPublishes.length > 1
                  ? 'Choose one published platform row before refreshing. The queue item’s original platform is not used as a fallback.'
                  : 'No supported published destination with a provider post ID is available for comment refresh.'}
            </p>
          </div>

          {commentRefreshState ? (
            <div
              className={[
                'mt-4 rounded-lg border p-4',
                commentRefreshState.status === 'success'
                  ? 'border-emerald-500/35 bg-emerald-500/10'
                  : commentRefreshState.status === 'blocked' || commentRefreshState.status === 'partial'
                    ? 'border-amber-500/35 bg-amber-500/10'
                    : 'border-red-500/35 bg-red-500/10',
              ].join(' ')}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                {commentRefreshState.status === 'success' ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-200" />
                ) : (
                  <ShieldAlert className={commentRefreshState.status === 'blocked' || commentRefreshState.status === 'partial' ? 'h-5 w-5 shrink-0 text-amber-200' : 'h-5 w-5 shrink-0 text-red-200'} />
                )}
                <div className="min-w-0 flex-1">
                  <h3 className={[
                    'text-sm font-semibold',
                    commentRefreshState.status === 'success'
                      ? 'text-emerald-100'
                      : commentRefreshState.status === 'blocked' || commentRefreshState.status === 'partial'
                        ? 'text-amber-100'
                        : 'text-red-100',
                  ].join(' ')}
                  >
                    {commentRefreshState.title}
                  </h3>
                  <p className={[
                    'mt-2 break-words text-sm leading-6',
                    commentRefreshState.status === 'success'
                      ? 'text-emerald-50/90'
                      : commentRefreshState.status === 'blocked' || commentRefreshState.status === 'partial'
                        ? 'text-amber-50/90'
                        : 'text-red-50/90',
                  ].join(' ')}
                  >
                    {commentRefreshState.message}
                  </p>
                  {commentRefreshState.errorMessages.length > 0 ? (
                    <div className={[
                      'mt-3 rounded-md border p-3',
                      commentRefreshState.status === 'partial'
                        ? 'border-amber-500/25 bg-amber-500/10'
                        : 'border-red-500/25 bg-red-500/10',
                    ].join(' ')}
                    >
                      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-gray-300">Endpoint warnings</p>
                      <ul className="mt-2 space-y-1 text-xs leading-5 text-gray-100">
                        {commentRefreshState.errorMessages.map((errorMessage) => (
                          <li key={errorMessage} className="break-words">{errorMessage}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    <div className="min-w-0 rounded-md border border-white/10 bg-black/20 p-2">
                      <p className="font-semibold uppercase tracking-[0.12em] text-gray-400">Provider</p>
                      <p className="mt-1 break-words text-gray-100">{commentRefreshState.provider ?? 'Not returned'}</p>
                    </div>
                    <div className="rounded-md border border-white/10 bg-black/20 p-2">
                      <p className="font-semibold uppercase tracking-[0.12em] text-gray-400">Fetched</p>
                      <p className="mt-1 text-gray-100">{commentRefreshState.fetched ?? 'Not returned'}</p>
                    </div>
                    <div className="rounded-md border border-white/10 bg-black/20 p-2">
                      <p className="font-semibold uppercase tracking-[0.12em] text-gray-400">{commentRefreshState.insertedOrUpsertedLabel}</p>
                      <p className="mt-1 text-gray-100">{commentRefreshState.insertedOrUpserted ?? 'Not returned'}</p>
                    </div>
                    <div className="rounded-md border border-white/10 bg-black/20 p-2">
                      <p className="font-semibold uppercase tracking-[0.12em] text-gray-400">Skipped</p>
                      <p className="mt-1 text-gray-100">{commentRefreshState.skipped ?? 'Not returned'}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {commentInboxUnavailable ? (
            <div className="mt-4 rounded-lg border border-amber-500/35 bg-amber-500/10 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <ShieldAlert className="h-5 w-5 shrink-0 text-amber-200" />
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-amber-100">Comment inbox unavailable</h3>
                  <p className="mt-2 text-sm leading-6 text-amber-50">{commentInboxUnavailable.message}</p>
                  <p className="mt-2 break-words text-xs leading-5 text-amber-100/85">{commentInboxUnavailable.recovery}</p>
                  <button
                    type="button"
                    onClick={() => void fetchCommentInboxItems()}
                    className="mt-3 inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/20"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Check
                  </button>
                </div>
              </div>
            </div>
          ) : commentInboxItems.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-gray-700 bg-gray-950/45 p-4 text-sm leading-6 text-gray-400">
              No comment projection is attached to this post yet. Request a refresh or import provider comments through the ingestion lane; unsupported providers should be imported as blocked/manual rows rather than hidden.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {commentInboxItems.map((comment) => {
                const submitReady = canSubmitCommentReply(comment)
                const actionKey = (action: string) => `${comment.id}:${action}`
                const platformName = PLATFORMS.find((platform) => platform.value === comment.platform)?.label ?? comment.platform
                return (
                  <div key={comment.id} className="rounded-lg border border-gray-800 bg-gray-950/45 p-4">
                    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-gray-700 bg-gray-800 px-2.5 py-1 text-xs font-semibold text-gray-200">{platformName}</span>
                          <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-100">{comment.status.replace(/_/g, ' ')}</span>
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-100">Reply {comment.approvalState.replace(/_/g, ' ')}</span>
                          <span className="rounded-full border border-blue-500/35 bg-blue-500/10 px-2.5 py-1 text-xs font-semibold text-blue-100">{comment.classification.label}</span>
                        </div>
                        <p className="mt-3 text-sm font-semibold text-gray-100">{comment.authorDisplayName}</p>
                        <p className="mt-2 break-words text-sm leading-6 text-gray-200">{comment.body}</p>
                        <div className="mt-3 rounded-lg border border-gray-800 bg-gray-900 p-3">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-500">Original post</p>
                          <p className="mt-1 text-sm leading-6 text-gray-200">{comment.postLabel}</p>
                          <p className="mt-1 line-clamp-3 text-xs leading-5 text-gray-500">{comment.postExcerpt}</p>
                        </div>
                        <label className="mt-3 block text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-500">
                          Draft reply
                          <textarea
                            value={commentDrafts[comment.id] ?? ''}
                            onChange={(event) => setCommentDrafts((current) => ({ ...current, [comment.id]: event.target.value }))}
                            rows={3}
                            className="mt-1 w-full resize-y rounded-lg border border-gray-700 bg-gray-950 px-3 py-2 text-sm leading-6 text-gray-100 placeholder:text-gray-600"
                            placeholder="Draft a reviewed reply. This does not send externally."
                          />
                        </label>
                        <label className="mt-3 block text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-500">
                          Revision note
                          <textarea
                            value={commentRevisionNotes[comment.id] ?? ''}
                            onChange={(event) => setCommentRevisionNotes((current) => ({ ...current, [comment.id]: event.target.value }))}
                            rows={2}
                            className="mt-1 w-full resize-y rounded-lg border border-gray-700 bg-gray-950 px-3 py-2 text-sm normal-case leading-6 tracking-normal text-gray-100 placeholder:text-gray-600"
                            placeholder="What should change if this reply is rejected or sent back?"
                          />
                        </label>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => handleCommentInboxAction(comment, 'draft_response')}
                            disabled={commentActionLoading === actionKey('draft_response')}
                            className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-100 hover:bg-blue-500/20 disabled:opacity-60"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Draft Response
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCommentInboxAction(comment, 'approve')}
                            disabled={commentActionLoading === actionKey('approve') || !(commentDrafts[comment.id] ?? '').trim()}
                            className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/20 disabled:opacity-60"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCommentInboxAction(comment, 'reject')}
                            disabled={commentActionLoading === actionKey('reject')}
                            className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-100 hover:bg-red-500/20 disabled:opacity-60"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCommentInboxAction(comment, 'ignore')}
                            disabled={commentActionLoading === actionKey('ignore')}
                            className="inline-flex min-h-9 items-center justify-center rounded-lg border border-gray-700 px-3 py-2 text-xs font-semibold text-gray-300 hover:bg-gray-800 disabled:opacity-60"
                          >
                            Ignore
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCommentInboxAction(comment, 'submit')}
                            disabled={commentActionLoading === actionKey('submit') || !submitReady}
                            title={submitReady ? 'Queue guarded provider submission request' : comment.providerCapability.blocker || comment.providerCapability.recoveryPath}
                            className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-55"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Submit
                          </button>
                        </div>
                      </div>
                      <aside className="min-w-0 rounded-lg border border-gray-800 bg-gray-900 p-3">
                        <div className="flex items-center gap-2">
                          {submitReady ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <ShieldAlert className="h-4 w-4 text-amber-300" />}
                          <p className="text-sm font-semibold text-gray-100">{submitReady ? 'Provider ready' : 'Blocked/manual provider'}</p>
                        </div>
                        <p className="mt-2 break-words text-xs leading-5 text-gray-400">
                          {comment.providerCapability.blocker || comment.providerCapability.recoveryPath}
                        </p>
                        <dl className="mt-3 space-y-2 text-xs leading-5">
                          <div>
                            <dt className="font-semibold uppercase tracking-[0.12em] text-gray-500">Approval state</dt>
                            <dd className="mt-0.5 text-gray-200">{comment.approvalState.replace(/_/g, ' ')}</dd>
                          </div>
                          <div>
                            <dt className="font-semibold uppercase tracking-[0.12em] text-gray-500">Provider comment</dt>
                            <dd className="mt-0.5 break-words text-gray-400">{comment.providerCommentId || 'No provider comment ID imported.'}</dd>
                          </div>
                        </dl>
                        {comment.providerPermalink && (
                          <a
                            href={comment.providerPermalink}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-3 inline-flex min-h-8 items-center gap-2 rounded-lg border border-gray-700 px-2.5 py-1.5 text-xs font-semibold text-gray-200 hover:bg-gray-800"
                          >
                            Provider comment
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <div className="mt-4">
                          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-500">Action history</p>
                          {comment.actionHistory.length ? (
                            <ul className="mt-2 space-y-2">
                              {comment.actionHistory.slice(0, 3).map((event, index) => (
                                <li key={`${event.at}-${index}`} className="rounded-md border border-gray-800 bg-gray-950 px-2.5 py-2 text-xs leading-5 text-gray-400">
                                  <span className="font-semibold text-gray-200">{event.action.replace(/_/g, ' ')}</span>
                                  {event.note ? `: ${event.note}` : ''}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-2 rounded-md border border-gray-800 bg-gray-950 px-2.5 py-2 text-xs leading-5 text-gray-500">No actions recorded.</p>
                          )}
                        </div>
                      </aside>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </motion.div>

        {/* ================================================================ */}
        {/* SECTION 3: Publish Status                                         */}
        {/* ================================================================ */}
        {item.publishes && item.publishes.length > 0 && (
          <motion.div
            initial="hidden"
            animate="visible"
            variants={{ visible: { transition: { staggerChildren: 0.1 } } }}
            id="social-release-receipts"
            className="space-y-3 scroll-mt-24"
          >
            <h2 className="text-lg font-semibold text-gray-200 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-blue-400" />
              Publish Status
            </h2>

            {item.publishes.map((pub: SocialContentPublish, index) => {
              const statusProjection = publicationProjections[index]
              const platformLabel = PLATFORMS.find(p => p.value === pub.platform)?.label || pub.platform
              const receiptState = socialReleaseReview(item, pub.platform)
              const receiptOverride = (receiptState.phase === 'Reconcile' && !['scheduled','publishing'].includes(String(pub.status))) || releaseEvidenceUnavailable || ['claimed','submitting','publishing','submitted','uncertain','ambiguous','partially_submitted'].includes(String(asRecord(asRecord(item.rag_context)?.platform_submission_gate)?.status)) || ['uncertain','ambiguous'].includes(String(pub.status)) || (pub.status === 'failed' && Boolean(pub.platform_post_id || pub.platform_post_url))
              return (
                <motion.article
                  key={pub.id}
                  aria-label={`${platformLabel} publication status`}
                  variants={{
                    hidden: { opacity: 0, y: 12 },
                    visible: { opacity: 1, y: 0 },
                  }}
                  className="rounded-xl border border-gray-800 bg-gray-900 p-4 sm:p-5"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-800 text-gray-400">
                      {PLATFORM_ICONS[pub.platform]}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-gray-500">{platformLabel}</p>
                          <h3 className="mt-1 break-words text-base font-semibold leading-6 text-gray-100">
                            {receiptOverride ? receiptState.label || releaseNotice || 'Refresh release evidence' : statusProjection.headline}
                          </h3>
                        </div>
                        <span
                          role="status"
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${PUBLICATION_TONE_CLASSES[statusProjection.tone]}`}
                        >
                          {receiptOverride ? receiptState.phase || 'Reconcile' : statusProjection.stateLabel}
                        </span>
                      </div>
                      <p className="mt-2 break-words text-sm leading-6 text-gray-300">
                        {receiptOverride ? 'Review the recorded result before another release action.' : statusProjection.explanation}
                      </p>
                    </div>
                  </div>

                  <details className="mt-3 text-xs text-gray-400">
                    <summary className="cursor-pointer">Receipt details</summary>
                  <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-500">Owner</dt>
                      <dd className="mt-1 break-words text-gray-200">{statusProjection.owner}</dd>
                    </div>
                    <div className="min-w-0 sm:col-span-2 xl:col-span-1">
                      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-500">Next action</dt>
                      <dd className="mt-1 break-words leading-6 text-gray-200">{receiptOverride ? 'Refresh evidence and review the provider receipt.' : statusProjection.nextAction}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-500">Waiting on you?</dt>
                      <dd className="mt-1 break-words text-gray-200">{statusProjection.waitingOnYou}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-gray-500">Provider record</dt>
                      <dd className="mt-1 break-words text-gray-400">{statusProjection.rawStatus}</dd>
                    </div>
                  </dl>
                  </details>

                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {(receiptState.locked || releaseEvidenceUnavailable) && <button type="button" onClick={() => void refreshReleaseEvidence()} disabled={publishing} className="text-xs text-blue-200 underline">Refresh evidence</button>}
                    {statusProjection.permalink && (
                      <a
                        href={statusProjection.permalink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-blue-500/35 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-200 hover:bg-blue-500/20"
                      >
                        View post <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {pub.status === 'failed' && !socialReleaseReview(item, pub.platform).locked && !socialReleaseReview(item, pub.platform).continuation && !releaseEvidenceUnavailable && (
                      <button
                        onClick={() => handleRetryPublish([pub.platform as SocialPlatform])}
                        disabled={publishing || videoPrivacyBlocked}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/20 disabled:opacity-50"
                      >
                        {publishing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                        Retry
                      </button>
                    )}
                  </div>
                </motion.article>
              )
            })}
          </motion.div>
        )}

        {/* ================================================================ */}
        {/* SECTION 4: Metadata                                               */}
        {/* ================================================================ */}
	        <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-xs text-gray-500 space-y-1">
	          <div>Created: {new Date(item.created_at).toLocaleString()}</div>
	          <div>Updated: {new Date(item.updated_at).toLocaleString()}</div>
	          <div>ID: <span className="font-mono text-gray-600">{item.id}</span></div>
	        </div>
        </div>
        )}
	      </div>

      {/* ================================================================ */}
      {/* Confirmation Modal                                                */}
      {/* ================================================================ */}
      {releaseConfirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3">
          <section role="dialog" aria-modal="true" aria-labelledby="release-confirm-title" className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-xl border border-amber-500/50 bg-gray-900 p-4 shadow-2xl">
            <h2 id="release-confirm-title" className="text-lg font-semibold text-gray-100">{releaseConfirmation.submit ? 'Confirm public submission' : 'Confirm final platform approval'}</h2>
            <p className="mt-2 text-sm text-amber-100">{releaseConfirmation.platforms.map(platform => PLATFORMS.find(option => option.value === platform)?.label ?? platform).join(', ')}{releaseConfirmation.submit ? ' · Publishes publicly now' : ' · Records approval only'}</p>
            <div className="my-3 min-h-0 overflow-y-auto space-y-3 text-sm text-gray-200">
              <p className="whitespace-pre-wrap break-words">{getFullPostText(releaseConfirmation.reviewed)}</p>
              {releaseConfirmation.reviewed.video_url ? <ReviewedVideoPlayer url={releaseConfirmation.reviewed.video_url} playbackUrl={item.video_playback_url} /> : releaseConfirmation.reviewed.image_url ? <Image src={releaseConfirmation.reviewed.image_url} alt="Reviewed release asset" width={640} height={360} className="max-h-52 w-full object-contain" /> : !releaseConfirmation.reviewed.carousel_slide_urls?.length && !releaseConfirmation.reviewed.carousel_pdf_url ? <p className="text-gray-400">Text only · no attached asset</p> : null}
              {releaseConfirmation.platforms.includes('youtube') && <div><p>{releaseConfirmation.reviewed.youtube_title}</p><p className="whitespace-pre-wrap break-words">{releaseConfirmation.reviewed.youtube_description}</p></div>}
              {releaseConfirmation.reviewed.carousel_pdf_url && <a href={releaseConfirmation.reviewed.carousel_pdf_url} target="_blank" rel="noreferrer" className="block text-blue-200 underline">Reviewed carousel PDF</a>}
              {releaseConfirmation.reviewed.carousel_slide_urls?.map((url, index) => url ? <Image key={index} src={url} alt={`Reviewed slide ${index + 1}`} width={640} height={360} className="max-h-52 w-full object-contain" /> : null)}
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-700 pt-3">
              <button type="button" onClick={() => setReleaseConfirmation(null)} className="rounded-lg border border-gray-600 px-4 py-2 text-sm text-gray-200">Cancel</button>
              <button type="button" onClick={() => void executeConfirmedRelease()} disabled={publishing} className="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">{releaseConfirmation.submit ? 'Confirm and publish' : 'Confirm final approval'}</button>
            </div>
          </section>
        </div>
      )}

      <AnimatePresence>
        {showConfirmModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
            onClick={() => setShowConfirmModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-gray-900 border border-gray-700 rounded-xl p-6 max-w-md w-full shadow-2xl"
            >
              <h3 className="text-lg font-semibold text-gray-200 mb-4">
                {isDraftOnlyPilot ? 'Confirm Draft Approval' : 'Confirm copy approval'}
              </h3>

              <div className="space-y-3 mb-6">
                {isDraftOnlyPilot && (
                  <div className={`rounded-lg border p-3 text-sm ${agentPilotPassToHuman ? 'border-amber-500/30 bg-amber-500/10 text-amber-100' : 'border-red-500/30 bg-red-500/10 text-red-100'}`}>
                    {agentPilotPassToHuman
                      ? 'This draft came from a draft-only Agent Ops pilot. Approving it queues the reference/source handoff and keeps publishing behind a separate action.'
                      : 'This Agent Ops draft has not cleared challenger QA. Close this modal and finish the upstream gate before approving.'}
                  </div>
                )}
                {!isDraftOnlyPilot && (
                  <>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-400">Planned channels</span>
                      <span className="text-gray-200">{enabledPlatformLabels}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-400">Planned date</span>
                      <span className="text-gray-200">
                        {scheduledFor
                          ? new Date(scheduledFor).toLocaleString()
                          : 'None selected'}
                      </span>
                    </div>
                  </>
                )}
                {videoPrivacyBlocked && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-100">
                    Video privacy review is blocking publish approval. Resolve the redaction manifest before continuing.
                  </div>
                )}
              </div>

              <p className="text-xs text-gray-500 mb-6">
                {isDraftOnlyPilot
                  ? 'Any unsaved changes will be saved before approval. Publishing, scheduling, provider generation, and external sends remain blocked.'
                  : 'Any unsaved changes will be saved before copy approval. Visual review and release remain separate.'}
              </p>

              <div className="flex items-center justify-end gap-3">
                <button
                  onClick={() => setShowConfirmModal(false)}
                  className="px-4 py-2 text-gray-400 hover:bg-gray-800 rounded-lg text-sm transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleApprove}
                  disabled={approving || !canApproveCurrentDraft || videoPrivacyBlocked}
                  className="flex items-center gap-2 px-5 py-2 bg-green-600 hover:bg-green-500 text-white rounded-lg text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {approving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {approveActionLabel}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      </fieldset>
      {previewFixtureReadOnly && Boolean(artifactEvidenceManifest) && (
        <div className="mx-auto w-[calc(100%-2rem)] max-w-[90rem] pb-8 sm:w-[calc(100%-3rem)]">
          <ArtifactEvidenceTrace
            manifest={artifactEvidenceManifest}
            currentContentVersion={item.updated_at}
            packagingTarget={youtubePackagingTarget ?? undefined}
            recordedSnapshot={recordedMobileDecision?.artifact_manifest_snapshot ?? item.recorded_internal_decision_receipt?.artifact_manifest_snapshot}
          />
        </div>
      )}
      {channelVideoPacket && socialVideoReviewPackage && (
        <div className="mx-auto w-[calc(100%-2rem)] max-w-[90rem] pb-8 sm:w-[calc(100%-3rem)]">
          <SocialVideoProductionControls
            reviewPackage={socialVideoReviewPackage}
            approvedSourceReceiptIds={socialVideoReviewSourceReceiptIds}
            approvedRightsReceiptIds={socialVideoReviewRightsReceiptIds}
            longFormRecipe={heygenLongFormRecipe}
            expectedContentVersion={item.updated_at}
          />
        </div>
      )}
    </div>
  )
}

function SocialContentDetailAccessGate() {
  const searchParams = useSearchParams()
  const { id } = useParams<{ id: string }>()
  if (isInstagramHandoffReadinessFixture(id)) return <InstagramHandoffReadinessFixture />
  const readOnlyQaFixture = process.env.NODE_ENV !== 'production'
    && (id === DARK_CASTLE_VISUAL_QA_ID || [YOUTUBE_DESCRIPTION_COMPLETION_FIXTURE, SOCIAL_CAMPAIGN_REVIEW_FIXTURE, 'channel_native_video_v2'].includes(searchParams.get('qa_fixture') ?? '')
      || id === FACEBOOK_COMMENT_REFRESH_QA_ID && searchParams.get('qa_fixture') === FACEBOOK_COMMENT_REFRESH_QA_FIXTURE
      || id === '563d3ee1-e5b9-41bb-89f3-9273ea017272' && searchParams.get('qa_fixture') === 'social_lifecycle_reconciliation_v1'
      || id === SOCIAL_CAMPAIGN_REVIEW_IDS.darkCastleLinkedIn && searchParams.get('qa_fixture') === 'linkedin_failure_recovery_v1'
      || id === DARK_CASTLE_SOCIAL_CONTENT_ID && searchParams.get('qa_fixture') === DARK_CASTLE_PRODUCTION_RECOVERY_QA_FIXTURE
      || id === SOCIAL_VISUAL_BACKLOG_QA_ID && searchParams.get('qa_fixture') === SOCIAL_VISUAL_BACKLOG_QA_FIXTURE
      || id === INSTAGRAM_COPY_GATE_QA_ID && searchParams.get('qa_fixture') === INSTAGRAM_COPY_GATE_QA_FIXTURE)

  if (readOnlyQaFixture) return <SocialContentDetailPage />

  return (
    <ProtectedRoute requireAdmin>
      <SocialContentDetailPage />
    </ProtectedRoute>
  )
}

export default function SocialContentDetailRoute() {
  return (
    <Suspense fallback={<SocialContentDetailLoadingState />}>
      <SocialContentDetailAccessGate />
    </Suspense>
  )
}
