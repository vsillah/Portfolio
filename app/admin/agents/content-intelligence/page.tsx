'use client'

import Link from 'next/link'
import { Fragment, type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  BarChart3,
  CalendarDays,
  ChevronDown,
  CheckCircle2,
  Database,
  ExternalLink,
  FileSearch,
  FileText,
  Film,
  Info,
  Instagram,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  XCircle,
  Youtube,
} from 'lucide-react'
import CampaignResearchBinding from '@/components/admin/CampaignResearchBinding'
import ProtectedRoute from '@/components/ProtectedRoute'
import Breadcrumbs from '@/components/admin/Breadcrumbs'
import Pagination from '@/components/admin/Pagination'
import { getCurrentSession } from '@/lib/auth'
import type { AgentWorkItem } from '@/lib/agent-work-items'
import type { CampaignType } from '@/lib/campaigns'
import { projectReleaseAutomation, rankReleaseAutomation } from '@/lib/release-calendar-automation'
import calendarLayout from './release-calendar-layout.module.css'
import { ReleaseMonthView, currentMonth, releaseDay, shiftMonth, validMonth } from './ReleaseMonthView'
import { ReleaseGanttView } from './ReleaseGanttView'
import {
  CAMPAIGN_PHASE_LABELS,
  SOCIAL_CONTENT_CALENDAR_SOURCE_LABELS,
  SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS,
  SOCIAL_CONTENT_CALENDAR_TEMPLATES,
  calendarApprovalGateSummary,
  calendarMilestoneRationale,
} from '@/lib/social-content-calendar'
import type {
  AutoResearchAdminProjection,
  AutoResearchBacklogReadOnlyResponse,
  AutoResearchContentOpportunity,
} from '@/lib/cross-channel-autoresearch-backlog'

import { ResearchPacketReview, type EvidenceRepairReview, type ReviewableResearchPacket } from '@/components/admin/ResearchPacketReview'
import ChannelExperimentReview from '@/components/admin/ChannelExperimentReview'
import YouTubeDescriptionLibrary from '@/components/admin/YouTubeDescriptionLibrary'
import {
  CHANNEL_EXPERIMENT_PACKET_IDS,
  CHANNEL_EXPERIMENT_REVIEWS,
  type ChannelExperimentPacketId,
} from '@/lib/channel-experiment-review'

type ResearchPacket = ReviewableResearchPacket & {
  id: string
  source_url: string
  platform: string
  creator_name: string | null
  creator_handle: string | null
  title: string | null
  caption: string | null
  thumbnail_url: string | null
  hook_transcript: string | null
  outlier_score: number
  pattern_status: string
  retrieved_at: string
  actor_metadata: Record<string, unknown>
  metrics: Record<string, unknown>
}

type EvidenceForm = {
  source_url: string
  platform: string
  title: string
  creator_name: string
  creator_handle: string
  thumbnail_url: string
  hook_transcript: string
  views: string
  likes: string
  comments: string
  follower_count: string
  retrieval_notes: string
}

type DailyDigest = {
  generated_at: string
  lookback_days: number
  summary: {
    new_research_packets: number
    usable_patterns: number
    shaka_insights: number
    blocked_or_sensitive_items: number
  }
  strongest_patterns: Array<{
    packet_id: string
    title: string
    source_url: string
    platform: string
    creator: string | null
    outlier_score: number
    pattern_status: string
    hook_structure: string | null
    promise_value: string | null
    thumbnail_pattern: string | null
  }>
  recommended_insights: Array<{
    work_item_id: string
    title: string
    status: string
    priority: string
    triggering_event: string | null
    why_vambah_can_speak: string | null
    sensitivity: string
  }>
  suggested_channel_lanes: Array<{
    work_item_id: string
    insight_title: string
    channel: string
    label: string
    status: string
    required_inputs: string[]
  }>
  thumbnail_opportunities: Array<{
    packet_id: string
    title: string
    thumbnail_pattern: string | null
  }>
  blocked_or_sensitive_items: Array<{
    type: string
    id: string
    title: string
    reason: string
  }>
  governance: Record<string, string>
  side_effects: Record<string, boolean>
}

type CalendarItem = {
  id: string
  campaign_id: string | null
  agent_work_item_id: string | null
  social_content_id: string | null
  channel: 'linkedin' | 'youtube' | 'youtube_shorts' | 'instagram' | 'instagram_reels' | 'facebook' | 'tiktok' | 'x' | 'thumbnail'
  campaign_phase: 'tease' | 'teach' | 'proof' | 'offer'
  title: string
  planned_angle: string | null
  scheduled_for: string
  due_status: string
  authorization_status: string
  authorization_due_at: string | null
  autonomy_eligible: boolean
  metadata?: Record<string, unknown> | null
  attraction_campaigns?: { id: string; name: string; slug: string } | null
  agent_work_items?: { id: string; title: string; status: string; preparation_claim?: { status: string | null; claimed_at: string | null } } | null
  social_content_queue?: { id: string; status: string } | null
}

type CampaignOption = {
  id: string
  name: string
  description?: string | null
  campaign_type?: CampaignType
  status: string
  starts_at: string | null
  ends_at: string | null
}

type CalendarForm = {
  title: string
  campaign_id: string
  channel: CalendarItem['channel']
  campaign_phase: CalendarItem['campaign_phase']
  scheduled_for: string
  planned_angle: string
  metadata?: Record<string, unknown>
}

type IntelligenceSection = 'calendar' | 'digest' | 'autoresearch' | 'evidence' | 'research' | 'insights'
type SortDirection = 'asc' | 'desc'
type ResearchSortKey = 'score' | 'retrieved' | 'title'
type InsightSortKey = 'updated' | 'title' | 'priority'
type AutoResearchFeedbackTarget = 'current_backlog_item' | 'next_autoresearch_pass' | 'both'

type AutoResearchTakeaway = {
  label: string
  title: string
  detail: string
}

type AutoResearchReleaseLink = {
  id: string
  title: string
  channel: CalendarItem['channel']
  phase: CalendarItem['campaign_phase']
  scheduledFor: string
  authorizationDueAt: string | null
  approvalLead: string
  authorizationStatus: string
  plannedAngle: string | null
  workItemTitle: string | null
  workItemId: string | null
  socialContentId: string | null
  socialContentStatus: string | null
  templateLabel: string | null
}

type AutoResearchFeedbackHandoff = {
  id: string
  workItemId: string
  workItemTitle: string
  backlogItemId: string
  backlogItemTitle: string | null
  feedbackTarget: AutoResearchFeedbackTarget
  feedback: string
  status: string
  currentGate: string | null
  releaseTitle: string | null
  releaseScheduledFor: string | null
  createdAt: string
  createdBy: string | null
}

type AutoResearchOperatorAction = {
  id: string
  title: string
  channelLabel: string
  badge: string
  tone: 'emerald' | 'amber' | 'blue' | 'slate'
  nextAction: string
  detail: string
  href: string | null
  hrefLabel: string
  releaseLabel: string
  sourceBasis: string
}

type AutoResearchActivationResponse = {
  activation?: {
    itemId: string
    title: string
    records: Array<{
      channel: CalendarItem['channel']
      state: 'inserted' | 'existing' | 'linked' | 'blocked'
      calendarItemId: string | null
      socialContentId: string | null
      providerBlocked: boolean
      manualOnly: boolean
      reason: string
    }>
    summary: {
      requested: number
      insertedCalendarItems: number
      insertedSocialContentRows: number
      reusedCalendarItems: number
      reusedSocialContentRows: number
      blocked: number
    }
  }
  projection?: AutoResearchBacklogReadOnlyResponse
}

const EMPTY_EVIDENCE_FORM: EvidenceForm = {
  source_url: '',
  platform: 'youtube',
  title: '',
  creator_name: '',
  creator_handle: '',
  thumbnail_url: '',
  hook_transcript: '',
  views: '',
  likes: '',
  comments: '',
  follower_count: '',
  retrieval_notes: '',
}

const EMPTY_CALENDAR_FORM: CalendarForm = {
  title: '',
  campaign_id: '',
  channel: 'linkedin',
  campaign_phase: 'tease',
  scheduled_for: '',
  planned_angle: '',
  metadata: {},
}

const CALENDAR_PHASES: Array<{ key: CalendarItem['campaign_phase']; label: string }> = [
  { key: 'tease', label: 'Tease' },
  { key: 'teach', label: 'Teach' },
  { key: 'proof', label: 'Proof' },
  { key: 'offer', label: 'Offer' },
]

const CALENDAR_CHANNEL_LABELS: Record<CalendarItem['channel'], string> = {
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

const AUTORESEARCH_FEEDBACK_TARGET_OPTIONS: Array<{
  value: AutoResearchFeedbackTarget
  label: string
  description: string
}> = [
  {
    value: 'current_backlog_item',
    label: 'Revise this item',
    description: 'Route the note to the linked backlog/content item before draft handoff.',
  },
  {
    value: 'next_autoresearch_pass',
    label: 'Use next pass',
    description: 'Keep the current item intact and feed the instruction into the next AutoResearch cycle.',
  },
  {
    value: 'both',
    label: 'Do both',
    description: 'Revise this item and carry the learning into the next AutoResearch pass.',
  },
]

const SECTION_TABS: Array<{
  key: IntelligenceSection
  label: string
  description: string
}> = [
  {
    key: 'calendar',
    label: 'Release Calendar',
    description: 'Scheduled content releases, template basis, and due authorization gates.',
  },
  {
    key: 'digest',
    label: 'Daily Digest',
    description: 'Read-only summary of what Shaka should review next.',
  },
  {
    key: 'autoresearch',
    label: 'AutoResearch',
    description: 'Cross-channel backlog projection and fail-closed gates.',
  },
  {
    key: 'evidence',
    label: 'Evidence',
    description: 'Free-first source capture and paid-scraper approval boundaries.',
  },
  {
    key: 'research',
    label: 'Research',
    description: 'Creator evidence packets, source transparency, and pattern linking.',
  },
  {
    key: 'insights',
    label: 'Backlog',
    description: 'Central Shaka social topic triggers from Agentic Dashboard.',
  },
]

const TABLE_PAGE_SIZE = 6
const TEMPLATE_PAGE_SIZE = 1
const CALENDAR_PAGE_SIZE = 8
const AUTORESEARCH_BACKLOG_PAGE_SIZE = 1

function currentUrlSearchParams() {
  if (typeof window === 'undefined') return new URLSearchParams()
  return new URLSearchParams(window.location.search)
}

type ContentIntelligencePageProps = {
  searchParams?: Record<string, string | string[] | undefined>
}

function pageSearchParams(searchParams?: ContentIntelligencePageProps['searchParams']) {
  if (!searchParams) return currentUrlSearchParams()
  const values = new URLSearchParams()
  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) value.forEach(item => values.append(key, item))
    else if (value !== undefined) values.set(key, value)
  }
  return values
}

function channelExperimentFixturePacket(searchParams: URLSearchParams): ChannelExperimentPacketId | null {
  if (process.env.NODE_ENV === 'production' || searchParams.get('qa_fixture') !== 'channel_experiments_v1') return null
  const packetId = searchParams.get('packet') as ChannelExperimentPacketId | null
  return packetId && CHANNEL_EXPERIMENT_PACKET_IDS.includes(packetId) ? packetId : null
}

function youtubeDescriptionLibraryFixtureEnabled(searchParams: URLSearchParams) {
  return process.env.NODE_ENV !== 'production' && searchParams.get('qa_fixture') === 'youtube_description_library_v1'
}

function evidenceRepairHumanQaFixtureEnabled(searchParams: URLSearchParams) {
  return process.env.NODE_ENV !== 'production' && searchParams.get('qa_fixture') === 'evidence_repair_human_qa_v1'
}

function EvidenceRepairHumanQaFixture({ revision }: { revision: string }) {
  const [decision, setDecision] = useState<'approve' | 'reject' | 'revise' | null>(null)
  const [reason, setReason] = useState('')
  const [resetKey, setResetKey] = useState(0)
  const outcomeRef = useRef<{ decision: 'approve' | 'reject' | 'revise'; reason: string } | null>(null)
  const packetId = '10000000-0000-4000-8000-000000000001'
  const packetVersion = '2026-11-25T12:00:00.000Z'
  const packet = {
    id: packetId, title: 'Synthetic replacement source for a bounded claim',
    status: 'review_ready', updated_at: packetVersion, pattern_status: 'needs_brand_translation',
    source_url: 'https://example.test/replacement',
    pattern_packet: { source_use_boundary: 'Use only to support the bounded operational claim.' },
    actor_metadata: { evidence_repair_candidate: { candidate_status: decision === 'approve' ? 'human_qa_approved'
      : decision === 'reject' ? 'human_qa_rejected' : decision === 'revise' ? 'revision_requested' : 'human_qa_pending' } },
  }
  const review: EvidenceRepairReview = {
    binding: { caseId: `calendar:10000000-0000-4000-8000-000000000003:repair-packet:${packetId}`,
      packetVersion, bindingHash: 'c'.repeat(64), sourceSha256: 'a'.repeat(64),
      sourceExpiresAt: '2027-11-25T12:00:00.000Z', approvedCopySha256: 'b'.repeat(64),
      claimBoundarySha256: 'd'.repeat(64), contentVersion: '2026-11-25T11:00:00.000Z',
      originalPacketId: '10000000-0000-4000-8000-000000000002', originalPacketVersion: '2026-11-24T12:00:00.000Z' },
    title: packet.title, source_url: packet.source_url,
    source_use_boundary: 'Use only to support the bounded operational claim.',
    supported_claims: ['The handoff included an explicit evidence check.'],
    removed_claims: ['Unverified outcome claim removed from the replacement source.'],
    approval_scope: 'Approval marks this candidate evidence reviewed only. It does not link the source, change approved copy, rerun preparation, or enable external action.',
    slack_review_enabled: false,
    ...(decision ? { terminal_receipt: { id: 'synthetic-local-receipt', decision, reason,
      reviewer_id: 'synthetic-local-reviewer', surface: 'portfolio' as const,
      created_at: '2026-11-25T12:05:00.000Z', external_execution_enabled: false as const } } : {}),
  }
  return <main id="admin-main" className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6 lg:px-8">
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div><p className="text-xs font-semibold uppercase tracking-widest text-cyan-700 dark:text-cyan-200">Privacy-safe local QA fixture</p>
          <h1 className="mt-2 text-2xl font-semibold">Research · Evidence repair Human QA</h1>
          <p className="mt-2 text-sm text-muted-foreground">The existing Research review component with synthetic versioned evidence. Decisions stay in this browser only.</p></div>
        <span className="rounded border border-border px-2 py-1 font-mono text-xs">{revision}</span>
      </div>
      <div className="rounded-lg border border-border bg-card p-4">
        <p className="text-sm font-semibold">{packet.title}</p>
        <p className="mt-1 text-xs text-muted-foreground">Calendar evidence repair · original preserved · external execution locked</p>
        <ResearchPacketReview key={resetKey} packet={packet} onReview={async () => undefined}
          onLoadRepairReview={async () => outcomeRef.current
            ? { ...review, terminal_receipt: { id: 'synthetic-local-receipt',
              decision: outcomeRef.current.decision, reason: outcomeRef.current.reason,
              reviewer_id: 'synthetic-local-reviewer', surface: 'portfolio' as const,
              created_at: '2026-11-25T12:05:00.000Z', external_execution_enabled: false as const } }
            : review}
          onRepairDecision={async (nextDecision, nextReason) => {
            outcomeRef.current = { decision: nextDecision, reason: nextReason }
            setDecision(nextDecision); setReason(nextReason)
          }} />
      </div>
      {decision && <button type="button" className="agent-ops-button-secondary" onClick={() => {
        outcomeRef.current = null; setDecision(null); setReason(''); setResetKey(value => value + 1)
      }}>Reset synthetic fixture</button>}
    </div>
  </main>
}

const YOUTUBE_DESCRIPTION_LIBRARY_FIXTURE = [
  {
    id: '61d0ab8a-29fa-40de-aa7a-49b15c74cafa',
    source_url: 'https://www.youtube.com/watch?v=KjYCEiBTHFo',
    thumbnail_url: 'https://i.ytimg.com/vi/KjYCEiBTHFo/hqdefault.jpg',
    creator_name: 'HelloPM',
    title: "Campaign proposal: The product manager's new operating system",
    caption: 'A review-only Accelerated campaign using strong demand for complete AI product-management education and grounding it in the SAM Loop, the book, and the working Portfolio system.',
    outlier_score: 59,
    metrics: { published_at: '2025-11-04T00:00:00Z', follower_count: 44_700 },
    actor_metadata: {
      public_evidence_snapshot: true,
      collector: 'apify_youtube_public_metadata',
      query: 'AI product management strategy',
      dataset_id: 'GrjOiooP3ld2RIw32',
      cohort_size: 5,
      cohort_median_view_to_follower_ratio: 2.42,
      observed_at: '2026-10-15T00:00:00Z',
      public_summary_only: true,
      source_title: 'AI Product Management - Complete Course - 3.5 hours - Masterclass | AI Agents, RAG, Evals, LLMs.',
      source_description_excerpt: "Become an AI-First Product Manager. Master AI Agents, RAG, and LLMs in this comprehensive 3.5-hour masterclass. Why This Masterclass? The GenAI revolution is fundamentally changing how products are built. Whether you're an aspiring PM or a seasoned leader, this masterclass provides the end-to-end framework you need to build, scale, and evaluate AI-powered products.",
      description_provenance: 'Public YouTube watch-page shortDescription captured 2026-10-17',
      topics: ['ai product management', 'ai agents', 'rag', 'llms'],
    },
  },
  {
    id: '048a80bb-bcfa-48d7-9d90-ce66d36f4523',
    source_url: 'https://www.youtube.com/watch?v=_w-jVw8Uhc0',
    thumbnail_url: 'https://i.ytimg.com/vi/_w-jVw8Uhc0/hqdefault.jpg',
    creator_name: 'Collaboration Simplified',
    title: 'Campaign proposal: The agent harness is the product',
    caption: "A review-only Agentified campaign translating public demand for concrete AI-agent workflows into Vambah's own governed operating-system proof.",
    outlier_score: 52,
    metrics: { published_at: '2025-11-15T00:00:00Z', follower_count: 92_000 },
    actor_metadata: {
      public_evidence_snapshot: true,
      collector: 'apify_youtube_public_metadata',
      query: 'AI agent governance workflow',
      dataset_id: 'UcERfoELJq8xE7sJs',
      cohort_size: 5,
      cohort_median_view_to_follower_ratio: 5.66,
      observed_at: '2026-10-15T00:00:00Z',
      public_summary_only: true,
      source_title: 'NEW Copilot Workflows Agent Will Automate Your Job (Full Tutorial)',
      source_description_excerpt: 'Learn how to use the new Copilot Workflows Agent in Microsoft 365 Copilot with this clear, step-by-step tutorial. Join Shervin Shaffie, a Copilot Principal Engineer at Microsoft, as he turns simple natural-language prompts into powerful automations you can use immediately across Outlook and Teams.',
      description_provenance: 'Public YouTube watch-page shortDescription captured 2026-10-17',
      topics: ['ai agents', 'copilot', 'workflow automation'],
    },
  },
  {
    id: '407df879-a539-40a1-a20e-75de31b9c494',
    source_url: 'https://www.youtube.com/watch?v=C4m8LS2Jzqs',
    thumbnail_url: 'https://i.ytimg.com/vi/C4m8LS2Jzqs/hqdefault.jpg',
    creator_name: 'Cloud & AI Hub',
    title: 'Campaign proposal: Stop counting AI licenses',
    caption: 'A review-only AI Audit Calculator campaign translating demand for practical transformation scorecards into a concrete readiness diagnostic backed by public enterprise adoption signals.',
    outlier_score: 64,
    metrics: { published_at: '2026-05-26T00:00:00Z', follower_count: 1_380 },
    actor_metadata: {
      public_evidence_snapshot: true,
      collector: 'apify_youtube_public_metadata',
      query: 'AI adoption training course business',
      dataset_id: '6r4ajmu7XGjhXvleo',
      cohort_size: 5,
      cohort_median_view_to_follower_ratio: 3.66,
      observed_at: '2026-10-15T00:00:00Z',
      public_summary_only: true,
      source_title: 'AB-731: AI Transformation Leader - All 100 Exam Prep Practice Questions with Answers - Complete Set',
      source_description_excerpt: 'AB-731: AI Transformation Leader - 100 Practice Questions | 2026 Exam Prep. Who should watch this? Candidates preparing for AB-731 certification, business leaders driving AI transformation initiatives, architects and decision-makers aligning AI with business strategy, and anyone looking to understand enterprise AI adoption and governance.',
      description_provenance: 'Public YouTube watch-page shortDescription captured 2026-10-17',
      topics: ['ai transformation', 'ai governance', 'ai leadership'],
    },
  },
].map((packet) => ({
  ...packet,
  platform: 'youtube',
  pattern_status: 'usable_framework',
  status: 'review_ready',
  retrieved_at: '2026-10-17T10:00:00.000Z',
}))

function initialActiveSection(): IntelligenceSection {
  const section = currentUrlSearchParams().get('section') as IntelligenceSection | null
  if (section && SECTION_TABS.some((candidate) => candidate.key === section)) return section
  if (currentUrlSearchParams().get('calendar_item')) return 'calendar'
  return 'calendar'
}

function initialFocusedCalendarItemId() {
  return currentUrlSearchParams().get('calendar_item') || null
}

function initialFocusedResearchPacketId() {
  return currentUrlSearchParams().get('packet') || null
}

const SOCIAL_CONTENT_APPROVAL_STEP_FRAGMENTS = {
  copy: 'social-copy-gate',
  visuals: 'social-visual-assets-gate',
  draft: 'social-draft-approval-gate',
  submit: 'social-platform-submission-gate',
  status: 'social-publication-status-gate',
} as const

function socialContentGateHref(id: string, step: keyof typeof SOCIAL_CONTENT_APPROVAL_STEP_FRAGMENTS = 'copy') {
  return `/admin/social-content/${id}?step=${step}#${SOCIAL_CONTENT_APPROVAL_STEP_FRAGMENTS[step]}`
}

function stringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function numberValue(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function autoResearchVariantScore(channelFit: string) {
  const normalized = channelFit.toLowerCase()
  if (normalized === 'strong') return 3
  if (normalized === 'medium') return 2
  if (normalized === 'emerging') return 1
  return 0
}

function bestAutoResearchVariant(item: AutoResearchAdminProjection) {
  return [...item.variants].sort((left, right) => autoResearchVariantScore(right.channelFit) - autoResearchVariantScore(left.channelFit))[0] ?? null
}

function primaryAutoResearchReleaseLink(releaseLinks: AutoResearchReleaseLink[]) {
  return [...releaseLinks].sort((left, right) => Date.parse(left.scheduledFor) - Date.parse(right.scheduledFor))[0] ?? null
}

function formatAutoResearchGate(gate: AutoResearchAdminProjection['firstBlockedOrPendingGate']) {
  return gate ? gate.replace(/_/g, ' ') : 'internal handoff ready'
}

function formatAutoResearchLabel(value: string) {
  const normalized = value.replace(/_/g, ' ')
  return normalized === 'x' ? 'X' : normalized
}

function formatAutoResearchFeedbackTarget(target: AutoResearchFeedbackTarget) {
  return AUTORESEARCH_FEEDBACK_TARGET_OPTIONS.find((option) => option.value === target)?.label ?? target.replace(/_/g, ' ')
}

function autoResearchFeedbackTarget(value: unknown): AutoResearchFeedbackTarget {
  return value === 'current_backlog_item' || value === 'next_autoresearch_pass' || value === 'both'
    ? value
    : 'both'
}

function autoResearchFeedbackHandoffsForInsights(items: AgentWorkItem[]): AutoResearchFeedbackHandoff[] {
  return items
    .flatMap((item) => {
      const metadata = recordValue(item.metadata)
      const handoffs = Array.isArray(metadata.autoresearch_feedback_handoffs)
        ? metadata.autoresearch_feedback_handoffs
        : []
      return handoffs.map((handoff) => {
        const record = recordValue(handoff)
        return {
          id: stringValue(record.id) ?? `${item.id}-${String(record.created_at ?? record.backlog_item_id ?? 'feedback')}`,
          workItemId: item.id,
          workItemTitle: item.title,
          backlogItemId: stringValue(record.backlog_item_id) ?? 'unknown-backlog-item',
          backlogItemTitle: stringValue(record.backlog_item_title),
          feedbackTarget: autoResearchFeedbackTarget(record.feedback_target),
          feedback: stringValue(record.feedback) ?? '',
          status: stringValue(record.status) ?? 'recorded',
          currentGate: stringValue(record.current_gate),
          releaseTitle: stringValue(record.release_title),
          releaseScheduledFor: stringValue(record.release_scheduled_for),
          createdAt: stringValue(record.created_at) ?? '',
          createdBy: stringValue(record.created_by),
        }
      })
    })
    .filter((handoff) => handoff.feedback.trim().length > 0)
    .sort((left, right) => sortableDate(right.createdAt) - sortableDate(left.createdAt))
}

function buildAutoResearchOperatorActions(
  items: AutoResearchAdminProjection[],
  releaseLinksById: Record<string, AutoResearchReleaseLink[]>,
  feedbackHandoffs: AutoResearchFeedbackHandoff[],
): AutoResearchOperatorAction[] {
  const feedbackByBacklogItem = new Set(feedbackHandoffs.map((handoff) => handoff.backlogItemId))

  return [...items]
    .sort((left, right) => {
      const leftRelease = primaryAutoResearchReleaseLink(releaseLinksById[left.id] ?? [])
      const rightRelease = primaryAutoResearchReleaseLink(releaseLinksById[right.id] ?? [])
      const leftReady = left.firstBlockedOrPendingGate === 'final_submission' ? 0 : 1
      const rightReady = right.firstBlockedOrPendingGate === 'final_submission' ? 0 : 1
      return leftReady - rightReady || sortableDate(leftRelease?.scheduledFor) - sortableDate(rightRelease?.scheduledFor)
    })
    .map((item) => {
      const release = primaryAutoResearchReleaseLink(releaseLinksById[item.id] ?? [])
      const gate = item.firstBlockedOrPendingGate
      const hasFeedback = feedbackByBacklogItem.has(item.id)
      const bestVariant = bestAutoResearchVariant(item)
      const channelLabel = item.variants.map((variant) => formatAutoResearchLabel(variant.channel)).join(' + ')
      const primarySource = item.sourceReferences[0]?.urlOrPath ?? item.sourcePacketPaths[0] ?? 'No source reference attached'
      const fallbackReleaseLabel = item.releaseLinkage?.calendarAssetId
        ?? item.releaseLinkage?.manualPacketPath
        ?? 'No release row'
      const href = release?.socialContentId
        ? `/admin/social-content/${release.socialContentId}`
        : release?.workItemId
          ? `/admin/agents/social-insights/${release.workItemId}`
          : null

      if (gate === 'final_submission') {
        return {
          id: item.id,
          title: item.title,
          channelLabel,
          badge: 'Ready for approval',
          tone: 'emerald',
          nextAction: 'Open the connected content row and approve or revise the final submission direction.',
          detail: item.nextHumanDecision ?? 'Final submission is the next human-controlled gate.',
          href,
          hrefLabel: release?.socialContentId ? 'Open content row' : 'Open work item',
          releaseLabel: release ? formatCalendarDate(release.scheduledFor) : fallbackReleaseLabel,
          sourceBasis: primarySource,
        }
      }

      if (!hasFeedback) {
        return {
          id: item.id,
          title: item.title,
          channelLabel,
          badge: 'Needs operator direction',
          tone: 'amber',
          nextAction: 'Leave commentary for Amina: revise this item, carry it into the next pass, or do both.',
          detail: item.nextHumanDecision ?? `Next gate: ${formatAutoResearchGate(gate)}.`,
          href,
          hrefLabel: release?.socialContentId ? 'Open content row' : 'Open work item',
          releaseLabel: release ? formatCalendarDate(release.scheduledFor) : fallbackReleaseLabel,
          sourceBasis: primarySource,
        }
      }

      if (gate) {
        return {
          id: item.id,
          title: item.title,
          channelLabel,
          badge: 'Gate pending',
          tone: 'blue',
          nextAction: `Clear the ${formatAutoResearchGate(gate)} gate before this can advance.`,
          detail: item.nextHumanDecision ?? 'Amina has feedback; the next gate still needs normal review.',
          href,
          hrefLabel: release?.socialContentId ? 'Open content row' : 'Open work item',
          releaseLabel: release ? formatCalendarDate(release.scheduledFor) : fallbackReleaseLabel,
          sourceBasis: primarySource,
        }
      }

      return {
        id: item.id,
        title: item.title,
        channelLabel,
        badge: 'Monitor learning window',
        tone: 'slate',
        nextAction: 'Wait for directional signals before changing the next AutoResearch pass.',
        detail: bestVariant
          ? `${formatAutoResearchLabel(bestVariant.channel)} ${bestVariant.recommendedFormat.replace(/_/g, ' ')} is the current best-fit variant.`
          : 'No channel variant is attached yet.',
        href,
        hrefLabel: release?.socialContentId ? 'Open content row' : 'Open work item',
        releaseLabel: release ? formatCalendarDate(release.scheduledFor) : fallbackReleaseLabel,
        sourceBasis: primarySource,
      }
    })
}

function calendarApprovalLeadLabel(item: CalendarItem) {
  if (!item.authorization_due_at) return 'approval due not set'
  const release = Date.parse(item.scheduled_for)
  const approval = Date.parse(item.authorization_due_at)
  if (!Number.isFinite(release) || !Number.isFinite(approval)) return 'approval lead unavailable'
  const days = Math.max(0, Math.round((release - approval) / 86_400_000))
  return days === 1 ? '1 day approval lead' : `${days} day approval lead`
}

function autoResearchReleaseLinksForItem(
  item: AutoResearchAdminProjection,
  calendarItems: CalendarItem[],
): AutoResearchReleaseLink[] {
  const channels = new Set(item.variants.map((variant) => variant.channel))
  return calendarItems
    .filter((calendarItem) => {
      const campaignMatches = item.campaign.slug
        ? calendarItem.attraction_campaigns?.slug === item.campaign.slug
        : true
      const phaseMatches = item.campaign.phase ? calendarItem.campaign_phase === item.campaign.phase : true
      return campaignMatches && phaseMatches && channels.has(calendarItem.channel)
    })
    .map((calendarItem) => {
      const metadata = recordValue(calendarItem.metadata)
      const platformDraftHandoff = recordValue(metadata.platform_draft_handoff)
      const socialContentId = calendarItem.social_content_id
        ?? (typeof platformDraftHandoff.social_content_id === 'string' ? platformDraftHandoff.social_content_id : null)
      return {
        id: calendarItem.id,
        title: calendarItem.title,
        channel: calendarItem.channel,
        phase: calendarItem.campaign_phase,
        scheduledFor: calendarItem.scheduled_for,
        authorizationDueAt: calendarItem.authorization_due_at,
        approvalLead: calendarApprovalLeadLabel(calendarItem),
        authorizationStatus: calendarItem.authorization_status,
        plannedAngle: calendarItem.planned_angle,
        workItemTitle: calendarItem.agent_work_items?.title ?? null,
        workItemId: calendarItem.agent_work_item_id,
        socialContentId,
        socialContentStatus: calendarItem.social_content_queue?.status ?? null,
        templateLabel: typeof metadata.template_label === 'string' ? metadata.template_label : null,
      }
    })
}

function buildAutoResearchTakeaways(items: AutoResearchAdminProjection[]): AutoResearchTakeaway[] {
  if (items.length === 0) return []

  const strongest = [...items].sort((left, right) => {
    const leftReady = left.firstBlockedOrPendingGate === null || left.firstBlockedOrPendingGate === 'final_submission' ? 1 : 0
    const rightReady = right.firstBlockedOrPendingGate === null || right.firstBlockedOrPendingGate === 'final_submission' ? 1 : 0
    const leftFit = bestAutoResearchVariant(left)?.channelFit ?? ''
    const rightFit = bestAutoResearchVariant(right)?.channelFit ?? ''
    return rightReady - leftReady || autoResearchVariantScore(rightFit) - autoResearchVariantScore(leftFit)
  })[0]
  const strongestVariant = bestAutoResearchVariant(strongest)
  const improvementItem = items.find((item) => item.improvement.state !== 'none')
    ?? items.find((item) => item.learningWindows?.trackedSignals.length)
    ?? strongest
  const learningSignals = improvementItem.learningWindows?.trackedSignals
    .map((signal) => signal.replace(/_/g, ' '))
    .slice(0, 2)
    .join(', ')
  const blockedItem = items.find((item) => item.firstBlockedOrPendingGate && item.firstBlockedOrPendingGate !== 'final_submission')
    ?? items.find((item) => item.blockers.length > 0)
    ?? strongest
  const channelPriorityItem = items
    .flatMap((item) => item.variants.map((variant) => ({ item, variant })))
    .sort((left, right) => autoResearchVariantScore(right.variant.channelFit) - autoResearchVariantScore(left.variant.channelFit))[0]

  return [
    {
      label: 'Strongest bet',
      title: strongest.title,
      detail: strongestVariant
        ? `Move the ${formatAutoResearchLabel(strongestVariant.channel)} ${formatAutoResearchLabel(strongestVariant.recommendedFormat)} through ${formatAutoResearchGate(strongest.firstBlockedOrPendingGate)}.`
        : `Move this item through ${formatAutoResearchGate(strongest.firstBlockedOrPendingGate)}.`,
    },
    {
      label: 'Improvement lever',
      title: improvementItem.improvement.canBeDecisionGrade ? 'Use the decision-grade signal' : 'Keep the learning loop directional',
      detail: learningSignals
        ? `Review ${learningSignals} before revising the next variant.`
        : 'Use the seven-day learning window before calling the recommendation decision-grade.',
    },
    {
      label: 'Missing gate',
      title: formatAutoResearchGate(blockedItem.firstBlockedOrPendingGate),
      detail: blockedItem.nextHumanDecision ?? 'Clear this gate before draft handoff or provider preparation.',
    },
    {
      label: 'Channel priority',
      title: channelPriorityItem
        ? `${formatAutoResearchLabel(channelPriorityItem.variant.channel)}: ${channelPriorityItem.variant.channelFit}`
        : 'No channel variant',
      detail: channelPriorityItem
        ? `${formatAutoResearchLabel(channelPriorityItem.variant.ctaRole)} CTA; boundary stays ${formatAutoResearchLabel(channelPriorityItem.variant.providerBoundary)}.`
        : 'Add a channel variant before handoff.',
    },
    {
      label: 'Boundary',
      title: 'Internal next step only',
      detail: 'No provider, schedule, publish, or upload action is available from this view.',
    },
  ]
}

function optionalNumber(value: string) {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function errorMessage(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() ? value : fallback
}

function insightFor(item: AgentWorkItem) {
  const metadata = item.metadata ?? {}
  const insight = metadata.insight && typeof metadata.insight === 'object' && !Array.isArray(metadata.insight)
    ? metadata.insight as Record<string, unknown>
    : {}
  return {
    title: stringValue(insight.title) ?? item.title,
    triggeringEvent: stringValue(insight.triggering_event),
    whyVambahCanSpeak: stringValue(insight.why_vambah_can_speak),
    sensitivity: stringValue(insight.sensitivity) ?? 'needs_review',
  }
}

type PrimaryReviewChannel = 'linkedin' | 'youtube' | 'youtube_shorts' | 'instagram_reels' | 'tiktok'

function channelLaneFor(item: AgentWorkItem, channel: PrimaryReviewChannel) {
  const metadata = recordValue(item.metadata)
  const lanes = recordValue(metadata.channel_lanes)
  return recordValue(lanes[channel])
}

function channelLaneStatus(item: AgentWorkItem, channel: PrimaryReviewChannel) {
  return stringValue(channelLaneFor(item, channel).status) ?? 'not_started'
}

function hasChannelReviewDraft(item: AgentWorkItem, channel: PrimaryReviewChannel) {
  return Object.keys(recordValue(channelLaneFor(item, channel).draft_packet)).length > 0
}

function hasPrimaryChannelReviewDrafts(item: AgentWorkItem) {
  return hasChannelReviewDraft(item, 'linkedin')
    && hasChannelReviewDraft(item, 'youtube')
    && hasChannelReviewDraft(item, 'youtube_shorts')
    && hasChannelReviewDraft(item, 'instagram_reels')
    && hasChannelReviewDraft(item, 'tiktok')
}

function suggestedResearchPacketIds(item: AgentWorkItem) {
  return metadataStringArray(recordValue(item.metadata).suggested_research_packet_ids)
}

function hasApprovedResearchPatterns(item: AgentWorkItem) {
  const insight = recordValue(recordValue(item.metadata).insight)
  const patterns = Array.isArray(insight.approved_research_patterns) ? insight.approved_research_patterns : []
  return patterns.some((pattern) => Object.keys(recordValue(pattern)).length > 0)
}

function channelReviewPillClass(status: string) {
  if (status === 'approved') return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
  if (status === 'in_review' || status === 'draft_ready') return 'border-blue-500/35 bg-blue-500/10 text-blue-100'
  if (status === 'blocked') return 'border-red-500/35 bg-red-500/10 text-red-100'
  return 'border-amber-500/35 bg-amber-500/10 text-amber-100'
}

function platformIcon(platform: string) {
  if (platform.includes('youtube')) return <Youtube className="h-4 w-4 text-red-200" />
  if (platform.includes('instagram')) return <Instagram className="h-4 w-4 text-pink-200" />
  return <Film className="h-4 w-4 text-blue-200" />
}

function formatCalendarDate(value: string) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number)
    return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(Date.UTC(year, month - 1, day, 12)))
  }
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? date.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : 'Unscheduled'
}

function calendarTimingState(item: CalendarItem) {
  const scheduledAt = Date.parse(item.scheduled_for)
  const now = Date.now()
  const unresolved = !['authorized', 'not_required'].includes(item.authorization_status)
    && !['completed', 'cancelled'].includes(item.due_status)
  const metadata = recordValue(item.metadata)
  const recalibration = recordValue(metadata.calendar_recalibration)
  const hasRecalibration = Boolean(recalibration.recalibrated_at)

  if (unresolved && Number.isFinite(scheduledAt) && scheduledAt + 2 * 60 * 60 * 1000 < now) {
    return {
      tone: 'border-red-500/35 bg-red-500/10 text-red-100',
      label: 'Stale date',
      detail: 'Release window elapsed before approval. Recalibrate or reject before treating this as active schedule.',
    }
  }
  if (hasRecalibration) {
    return {
      tone: 'border-amber-500/35 bg-amber-500/10 text-amber-100',
      label: 'Recalibrated',
      detail: `Moved from ${typeof recalibration.prior_scheduled_for === 'string' ? formatCalendarDate(recalibration.prior_scheduled_for) : 'an earlier date'} because approval missed the prior window.`,
    }
  }
  if (item.due_status === 'due_soon' || item.due_status === 'due_now') {
    return {
      tone: 'border-amber-500/35 bg-amber-500/10 text-amber-100',
      label: item.due_status === 'due_now' ? 'Due now' : 'Due soon',
      detail: 'Approval is close enough to affect launch timing.',
    }
  }
  if (item.due_status === 'completed') {
    return {
      tone: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100',
      label: 'Learning window',
      detail: 'Release is complete; use the post-release learning window before revising the next pass.',
    }
  }
  return {
    tone: 'border-silicon-slate/70 bg-background/35 text-muted-foreground',
    label: item.due_status.replace(/_/g, ' '),
    detail: item.authorization_due_at ? 'No timing recovery needed yet.' : 'Approval deadline is not set.',
  }
}

function toDatetimeLocalValue(value: string) {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

function recordValue(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function calendarSourceLabel(url: string) {
  try {
    return SOCIAL_CONTENT_CALENDAR_SOURCE_LABELS[url] || new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function metadataStringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
}

function normalizeSearch(value: string | null | undefined) {
  return (value ?? '').toLowerCase()
}

const CONTENT_INTELLIGENCE_FIELD_BASE_CLASS = 'mt-1 w-full rounded-md border border-silicon-slate/70 bg-background px-3 py-2 normal-case tracking-normal text-foreground shadow-inner outline-none transition [color-scheme:light] placeholder:text-muted-foreground focus:border-radiant-gold/70 focus:ring-2 focus:ring-radiant-gold/20 dark:[color-scheme:dark]'
const CONTENT_INTELLIGENCE_FIELD_CLASS = `${CONTENT_INTELLIGENCE_FIELD_BASE_CLASS} text-sm`
const CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS = `${CONTENT_INTELLIGENCE_FIELD_BASE_CLASS} text-xs`
const CONTENT_INTELLIGENCE_SEARCH_SHELL_CLASS = 'mt-1 flex items-center gap-2 rounded-md border border-silicon-slate/70 bg-background px-3 py-2 shadow-inner transition [color-scheme:light] focus-within:border-radiant-gold/70 focus-within:ring-2 focus-within:ring-radiant-gold/20 dark:[color-scheme:dark]'
const CONTENT_INTELLIGENCE_SEARCH_INPUT_CLASS = 'w-full bg-transparent text-sm normal-case tracking-normal text-foreground outline-none placeholder:text-muted-foreground'

function sortableDate(value: string | null | undefined) {
  const time = value ? new Date(value).getTime() : 0
  return Number.isFinite(time) ? time : 0
}

function sortDirectionMultiplier(direction: SortDirection) {
  return direction === 'asc' ? 1 : -1
}

function templateMetadataFor(
  templateKey: keyof typeof SOCIAL_CONTENT_CALENDAR_TEMPLATES,
  milestoneKey: string,
  campaign?: CampaignOption | null,
) {
  const template = SOCIAL_CONTENT_CALENDAR_TEMPLATES[templateKey]
  const milestone = template.milestones.find((candidate) => candidate.key === milestoneKey)
  if (!milestone) return {}

  const campaignContext = {
    name: campaign?.name || 'Unassigned calendar item',
    description: campaign?.description ?? null,
    campaign_type: campaign?.campaign_type ?? undefined,
  }
  const rationale = calendarMilestoneRationale(campaignContext, template, milestone)

  return {
    generated_from: 'content_intelligence_template_milestone',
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
  }
}

function normalizeAutoResearchBacklogResponse(body: unknown): AutoResearchBacklogReadOnlyResponse | null {
  const candidates = [
    body,
    recordValue(body).projection,
    recordValue(body).backlog,
    recordValue(body).data,
  ]

  for (const candidate of candidates) {
    const record = recordValue(candidate)
    if (Array.isArray(record.items)) {
      return candidate as AutoResearchBacklogReadOnlyResponse
    }
  }

  return null
}

async function readJsonResponse(response: Response): Promise<unknown> {
  const fallback = typeof response.clone === 'function' ? response.clone() : null
  try {
    return await response.json()
  } catch {
    if (!fallback) return {}
    const text = await fallback.text().catch(() => '')
    if (!text.trim()) return {}
    try {
      return JSON.parse(text) as unknown
    } catch {
      return {}
    }
  }
}

export default function ContentIntelligencePage({ searchParams }: ContentIntelligencePageProps) {
  const routeSearchParams = useMemo(() => pageSearchParams(searchParams), [searchParams])
  const [channelExperimentQa, setChannelExperimentQa] = useState<ChannelExperimentPacketId | null>(() => channelExperimentFixturePacket(routeSearchParams))
  const descriptionLibraryQa = youtubeDescriptionLibraryFixtureEnabled(routeSearchParams)
  const evidenceRepairQa = evidenceRepairHumanQaFixtureEnabled(routeSearchParams)

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return
    const syncFixtureFromLocation = () => {
      setChannelExperimentQa(channelExperimentFixturePacket(searchParams ? pageSearchParams(searchParams) : currentUrlSearchParams()))
    }

    syncFixtureFromLocation()
    if (searchParams) return
    window.addEventListener('popstate', syncFixtureFromLocation)
    return () => window.removeEventListener('popstate', syncFixtureFromLocation)
  }, [searchParams])

  if (evidenceRepairQa) return <EvidenceRepairHumanQaFixture revision={routeSearchParams.get('rev') ?? 'working-tree'} />

  if (descriptionLibraryQa) {
    const revision = routeSearchParams.get('rev') ?? 'working-tree'
    return <main id="admin-main" className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-col gap-3 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-200">Privacy-safe local QA fixture</p>
            <h1 className="mt-2 text-2xl font-semibold">Research and Shaka insight queue</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">The exact YouTube description-pattern workspace used on the existing Research surface. Public metadata snapshots expose the real thumbnails, description excerpts, YouTube URLs, score inputs, and gate decisions without mutating production.</p>
          </div>
          <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-card-foreground">
            <p className="font-semibold">Commit-bound review</p>
            <p className="mt-1 font-mono text-muted-foreground">{revision}</p>
          </div>
        </div>
        <div className="mt-5">
          <YouTubeDescriptionLibrary
            researchPackets={YOUTUBE_DESCRIPTION_LIBRARY_FIXTURE}
            initialTopic="AI licenses"
            generatedAt="2026-10-17T12:00:00.000Z"
          />
        </div>
      </div>
    </main>
  }

  if (channelExperimentQa) {
    const revision = routeSearchParams.get('rev') ?? currentUrlSearchParams().get('rev') ?? 'working-tree'
    return <main id="admin-main" className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col gap-3 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-200">Privacy-safe local QA fixture</p>
            <h1 className="mt-2 text-2xl font-semibold">Research and Shaka insight queue</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">The same channel experiment component used inside each Content Intelligence research packet. Static approved-packet summaries replace production reads; all external actions remain unavailable.</p>
          </div>
          <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-card-foreground">
            <p className="font-semibold">Commit-bound review</p>
            <p className="mt-1 font-mono text-muted-foreground">{revision}</p>
          </div>
        </div>

        <nav className="mt-5 grid gap-2 md:grid-cols-3" aria-label="Campaign experiment fixtures">
          {CHANNEL_EXPERIMENT_PACKET_IDS.map(packetId => {
            const campaign = CHANNEL_EXPERIMENT_REVIEWS[packetId]
            const active = packetId === channelExperimentQa
            return <Link
              key={packetId}
              href={`/admin/agents/content-intelligence?section=research&packet=${packetId}&qa_fixture=channel_experiments_v1&rev=${encodeURIComponent(revision)}`}
              onClick={() => setChannelExperimentQa(packetId)}
              aria-current={active ? 'page' : undefined}
              className={`rounded-lg border p-3 text-sm font-semibold ${active ? 'border-cyan-500/70 bg-cyan-500/10 text-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground'}`}
            >{campaign.campaignTitle}</Link>
          })}
        </nav>

        <section className="mt-5 rounded-xl border border-border bg-card p-3 text-card-foreground sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="text-xs text-muted-foreground">Research packet</p><p className="mt-1 font-mono text-xs text-foreground">{channelExperimentQa}</p></div>
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-100">Review-ready source · no mutation</span>
          </div>
          <ChannelExperimentReview packetId={channelExperimentQa} defaultOpen revision={revision} />
        </section>
      </div>
    </main>
  }

  return (
    <ProtectedRoute requireAdmin>
      <ContentIntelligenceContent />
    </ProtectedRoute>
  )
}

function ContentIntelligenceContent() {
  const calendarItemRefs = useRef<Record<string, HTMLElement | null>>({})
  const researchPacketRefs = useRef<Record<string, HTMLTableRowElement | null>>({})
  const [packets, setPackets] = useState<ResearchPacket[]>([])
  const [insights, setInsights] = useState<AgentWorkItem[]>([])
  const [calendarItems, setCalendarItems] = useState<CalendarItem[]>([])
  const [calendarLoadState, setCalendarLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [calendarLoadError, setCalendarLoadError] = useState<string | null>(null)
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [evidenceForm, setEvidenceForm] = useState<EvidenceForm>(EMPTY_EVIDENCE_FORM)
  const [submittingEvidence, setSubmittingEvidence] = useState(false)
  const [evidenceNotice, setEvidenceNotice] = useState<string | null>(null)
  const [bindingTarget, setBindingTarget] = useState('campaign')
  const [selectedPacketId, setSelectedPacketId] = useState('')
  const [selectedInsightId, setSelectedInsightId] = useState('')
  const [linkDecisionNote, setLinkDecisionNote] = useState('')
  const [linkingPattern, setLinkingPattern] = useState(false)
  const [linkingSuggestedInsightId, setLinkingSuggestedInsightId] = useState<string | null>(null)
  const [linkNotice, setLinkNotice] = useState<string | null>(null)
  const [preparingReviewInsightId, setPreparingReviewInsightId] = useState<string | null>(null)
  const [reviewDraftNotice, setReviewDraftNotice] = useState<string | null>(null)
  const [digest, setDigest] = useState<DailyDigest | null>(null)
  const [autoResearchBacklog, setAutoResearchBacklog] = useState<AutoResearchBacklogReadOnlyResponse | null>(null)
  const [autoResearchSearch, setAutoResearchSearch] = useState('')
  const [autoResearchFeedbackNotes, setAutoResearchFeedbackNotes] = useState<Record<string, string>>({})
  const [autoResearchFeedbackTargets, setAutoResearchFeedbackTargets] = useState<Record<string, AutoResearchFeedbackTarget>>({})
  const [autoResearchFeedbackSubmittingId, setAutoResearchFeedbackSubmittingId] = useState<string | null>(null)
  const [autoResearchFeedbackNotice, setAutoResearchFeedbackNotice] = useState<string | null>(null)
  const [autoResearchActivatingId, setAutoResearchActivatingId] = useState<string | null>(null)
  const [autoResearchActivationNotice, setAutoResearchActivationNotice] = useState<string | null>(null)
  const [autoResearchPage, setAutoResearchPage] = useState(1)
  const [activationScopeNote, setActivationScopeNote] = useState('')
  const [requestingActivation, setRequestingActivation] = useState(false)
  const [activationNotice, setActivationNotice] = useState<string | null>(null)
  const [calendarForm, setCalendarForm] = useState<CalendarForm>(EMPTY_CALENDAR_FORM)
  const [calendarNotice, setCalendarNotice] = useState<string | null>(null)
  const [creatingCalendarItem, setCreatingCalendarItem] = useState(false)
  const [calendarCampaignFilter, setCalendarCampaignFilter] = useState('')
  const [calendarContentSearch, setCalendarContentSearch] = useState('')
  const [calendarChannelFilter, setCalendarChannelFilter] = useState('')
  const [calendarPhaseFilter, setCalendarPhaseFilter] = useState('')
  const [calendarAuthorizationFilter, setCalendarAuthorizationFilter] = useState('')
  const [calendarPreparationFilter, setCalendarPreparationFilter] = useState('')
  const [calendarPage, setCalendarPage] = useState(1)
  const [calendarView, setCalendarView] = useState<'list' | 'calendar' | 'gantt'>(() => {
    const view = currentUrlSearchParams().get('view')
    return view === 'calendar' || view === 'gantt' ? view : 'list'
  })
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const month = currentUrlSearchParams().get('month')
    return validMonth(month) ? month : currentMonth()
  })
  const [calendarActionItemId, setCalendarActionItemId] = useState<string | null>(null)
  const [rejectingCalendarItemId, setRejectingCalendarItemId] = useState<string | null>(null)
  const [calendarDecisionNotes, setCalendarDecisionNotes] = useState<Record<string, string>>({})
  const [editingCalendarItemId, setEditingCalendarItemId] = useState<string | null>(null)
  const [calendarEditForms, setCalendarEditForms] = useState<Record<string, CalendarForm>>({})
  const [activeSection, setActiveSection] = useState<IntelligenceSection>(() => initialActiveSection())
  const [focusedCalendarItemId, setFocusedCalendarItemId] = useState<string | null>(() => initialFocusedCalendarItemId())
  const [focusedResearchPacketId, setFocusedResearchPacketId] = useState<string | null>(() => initialFocusedResearchPacketId())
  const [calendarFocusRecovery, setCalendarFocusRecovery] = useState<string | null>(null)
  const [expandedPanels, setExpandedPanels] = useState<Record<string, boolean>>({
    templateLibrary: false,
    calendarPlanner: false,
    digestActivation: false,
    evidenceSources: false,
    evidenceForm: true,
    patternLink: false,
  })
  const [researchSearch, setResearchSearch] = useState(() => initialFocusedResearchPacketId() || '')
  const [researchPlatformFilter, setResearchPlatformFilter] = useState('')
  const [researchPatternFilter, setResearchPatternFilter] = useState('')
  const [researchReviewFilter, setResearchReviewFilter] = useState('')
  const [researchSort, setResearchSort] = useState<ResearchSortKey>('score')
  const [researchSortDirection, setResearchSortDirection] = useState<SortDirection>('desc')
  const [researchPage, setResearchPage] = useState(1)
  const [descriptionLibraryTopic] = useState(() => currentUrlSearchParams().get('description_topic') ?? '')
  const descriptionLibraryGeneratedAt = useRef(new Date().toISOString()).current
  const [templatePage, setTemplatePage] = useState(1)
  const [insightSearch, setInsightSearch] = useState('')
  const [insightStatusFilter, setInsightStatusFilter] = useState('')
  const [insightSort, setInsightSort] = useState<InsightSortKey>('updated')
  const [insightSortDirection, setInsightSortDirection] = useState<SortDirection>('desc')
  const [insightPage, setInsightPage] = useState(1)

  useEffect(() => {
    const searchParams = currentUrlSearchParams()
    const requestedSection = searchParams.get('section') as IntelligenceSection | null
    if (requestedSection && SECTION_TABS.some((candidate) => candidate.key === requestedSection)) {
      setActiveSection(requestedSection)
    }

    const requestedPacketId = searchParams.get('packet')
    if (requestedPacketId) {
      setFocusedResearchPacketId(requestedPacketId)
      setResearchSearch(requestedPacketId)
    }
  }, [])
  useEffect(() => {
    const restore = () => {
      const params = currentUrlSearchParams()
      const month = params.get('month')
      const view = params.get('view')
      setCalendarView(view === 'calendar' || view === 'gantt' ? view : 'list')
      setVisibleMonth(validMonth(month) ? month : currentMonth())
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])
  const setCalendarRoute = (view: 'list' | 'calendar' | 'gantt', month: string) => {
    setCalendarView(view)
    setVisibleMonth(month)
    const url = new URL(window.location.href)
    url.searchParams.set('section', 'calendar')
    url.searchParams.set('view', view)
    url.searchParams.set('month', month)
    window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }
  const autoResearchTakeaways = useMemo(
    () => buildAutoResearchTakeaways(autoResearchBacklog?.items ?? []),
    [autoResearchBacklog],
  )
  const autoResearchReleaseLinksById = useMemo(() => {
    return (autoResearchBacklog?.items ?? []).reduce((linksById, item) => {
      linksById[item.id] = autoResearchReleaseLinksForItem(item, calendarItems)
      return linksById
    }, {} as Record<string, AutoResearchReleaseLink[]>)
  }, [autoResearchBacklog, calendarItems])
  const filteredAutoResearchOpportunities = useMemo(() => {
    const opportunities = autoResearchBacklog?.opportunities ?? []
    const search = normalizeSearch(autoResearchSearch)
    if (!search) return opportunities
    return opportunities.filter((opportunity) => {
      const searchableValues = [
        opportunity.title,
        opportunity.priority,
        opportunity.channel,
        opportunity.recommendedFormat,
        opportunity.campaign.slug,
        opportunity.campaign.phase,
        opportunity.targetAvatarFit,
        opportunity.whyNow,
        opportunity.nextContentMove,
        opportunity.measurementHypothesis,
        opportunity.recommendedImprovement,
        opportunity.requiredGate,
        opportunity.evidenceBasis,
        opportunity.sourceDistanceBoundary,
        opportunity.calendarLinkage.calendarAssetId,
        opportunity.calendarLinkage.socialContentId,
        opportunity.calendarLinkage.workItemId,
        opportunity.calendarLinkage.manualPacketPath,
        opportunity.blockedReason,
      ]
      return searchableValues.some((value) => normalizeSearch(value).includes(search))
    })
  }, [autoResearchBacklog, autoResearchSearch])
  const filteredAutoResearchItems = useMemo(() => {
    const items = autoResearchBacklog?.items ?? []
    const search = normalizeSearch(autoResearchSearch)
    if (!search) return items
    return items.filter((item) => {
      const releaseLinks = autoResearchReleaseLinksById[item.id] ?? []
      const matchingOpportunities = autoResearchBacklog?.opportunities.filter((opportunity) => opportunity.itemId === item.id) ?? []
      const searchableValues = [
        item.title,
        item.targetAvatar,
        item.status,
        item.campaign.slug,
        item.campaign.phase,
        item.releaseLinkage?.calendarAssetId,
        item.releaseLinkage?.socialContentId,
        item.releaseLinkage?.workItemId,
        item.releaseLinkage?.manualPacketPath,
        item.nextHumanDecision,
        ...item.sourcePacketPaths,
        ...item.variants.flatMap((variant) => [
          variant.channel,
          variant.recommendedFormat,
          variant.channelFit,
          variant.ctaRole,
          variant.providerBoundary,
          variant.manualState,
          ...variant.visualNeeds,
        ]),
        ...releaseLinks.flatMap((link) => [
          link.title,
          link.workItemTitle,
          link.socialContentId,
          link.socialContentStatus,
          CALENDAR_CHANNEL_LABELS[link.channel],
          CAMPAIGN_PHASE_LABELS[link.phase],
          link.authorizationStatus,
          link.plannedAngle,
          link.templateLabel,
        ]),
        ...matchingOpportunities.flatMap((opportunity) => [
          opportunity.title,
          opportunity.priority,
          opportunity.channel,
          opportunity.recommendedFormat,
          opportunity.targetAvatarFit,
          opportunity.whyNow,
          opportunity.nextContentMove,
          opportunity.measurementHypothesis,
          opportunity.recommendedImprovement,
          opportunity.requiredGate,
          opportunity.evidenceBasis,
          opportunity.sourceDistanceBoundary,
          opportunity.blockedReason,
        ]),
      ]
      return searchableValues.some((value) => normalizeSearch(value).includes(search))
    })
  }, [autoResearchBacklog, autoResearchReleaseLinksById, autoResearchSearch])
  const autoResearchTotalPages = Math.max(1, Math.ceil(filteredAutoResearchItems.length / AUTORESEARCH_BACKLOG_PAGE_SIZE))
  const pagedAutoResearchItems = useMemo(() => {
    const start = (autoResearchPage - 1) * AUTORESEARCH_BACKLOG_PAGE_SIZE
    return filteredAutoResearchItems.slice(start, start + AUTORESEARCH_BACKLOG_PAGE_SIZE)
  }, [autoResearchPage, filteredAutoResearchItems])
  const autoResearchFeedbackHandoffs = useMemo(
    () => autoResearchFeedbackHandoffsForInsights(insights),
    [insights],
  )
  const autoResearchOperatorActions = useMemo(
    () => buildAutoResearchOperatorActions(filteredAutoResearchItems, autoResearchReleaseLinksById, autoResearchFeedbackHandoffs),
    [autoResearchFeedbackHandoffs, autoResearchReleaseLinksById, filteredAutoResearchItems],
  )

  const authedFetch = useCallback(async (path: string, init: RequestInit = {}) => {
    const session = await getCurrentSession()
    if (!session?.access_token) throw new Error('Missing admin session')
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${session.access_token}`)
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    return fetch(path, {
      ...init,
      headers,
    })
  }, [])

  const loadAutoResearchBacklog = useCallback(async () => {
    try {
      const response = await authedFetch('/api/admin/social-content/intelligence/autoresearch-backlog')
      const body = await readJsonResponse(response)
      if (!response.ok) return
      const projection = normalizeAutoResearchBacklogResponse(body)
      setAutoResearchBacklog((current) => projection ?? current)
    } catch {
      setAutoResearchBacklog((current) => current)
    }
  }, [authedFetch])

  const loadCalendar = useCallback(async () => {
    const rows: CalendarItem[] = []
    const ids = new Set<string>()
    let offset = 0
    let total: number | null = null
    do {
      const response = await authedFetch(`/api/admin/social-content/calendar?limit=100&offset=${offset}&include_agentified_drafts=1`)
      const body = recordValue(await readJsonResponse(response))
      if (!response.ok) throw new Error(errorMessage(body.error, `Calendar HTTP ${response.status}`))
      const page = recordValue(body.page)
      const pageTotal = page.total
      const nextOffset = page.next_offset
      const persistedCount = Array.isArray(body.items)
        ? body.items.filter((item: CalendarItem) => recordValue(item.metadata).agentified_draft !== true).length : 0
      if (!Array.isArray(body.items) || typeof pageTotal !== 'number' || !Number.isSafeInteger(pageTotal) || pageTotal < 0 ||
        (total !== null && total !== pageTotal) || page.offset !== offset ||
        (nextOffset === null ? offset + persistedCount !== pageTotal :
          typeof nextOffset !== 'number' || !Number.isSafeInteger(nextOffset) || persistedCount === 0 || nextOffset !== offset + persistedCount || nextOffset > pageTotal)) {
        throw new Error('Calendar pagination response is inconsistent. Refresh to retry.')
      }
      total = pageTotal
      for (const item of body.items as CalendarItem[]) {
        if (ids.has(item.id)) throw new Error('Calendar returned a duplicate release row. Refresh to retry.')
        ids.add(item.id)
        rows.push(item)
      }
      if (nextOffset === null) break
      offset = nextOffset as number
    } while (true)
    return rows.sort((a, b) => new Date(a.scheduled_for).getTime() - new Date(b.scheduled_for).getTime() || a.id.localeCompare(b.id))
  }, [authedFetch])

  const load = useCallback(async (background = false) => {
    if (!background) setLoading(true)
    setError(null)
    setCalendarLoadState('loading')
    setCalendarLoadError(null)
    try {
      const calendarRequest = loadCalendar().then((items) => {
        setCalendarItems(items)
        setCalendarLoadState('ready')
      }).catch((err) => {
        setCalendarItems([])
        setCalendarLoadError(err instanceof Error ? err.message : 'Failed to load Release Calendar')
        setCalendarLoadState('error')
      })
      const [packetResponse, focusedPacketResponse, insightResponse, digestResponse, , campaignResponse] = await Promise.all([
        authedFetch('/api/admin/social-content/intelligence/research-packets?limit=50'),
        focusedResearchPacketId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(focusedResearchPacketId)
          ? authedFetch(`/api/admin/social-content/intelligence/research-packets?packet_id=${encodeURIComponent(focusedResearchPacketId)}`) : Promise.resolve(null),
        authedFetch('/api/admin/agents/work-items?source_type=social_topic_trigger&limit=12'),
        authedFetch('/api/admin/social-content/intelligence/daily-digest?lookback_days=5&limit=12'),
        calendarRequest,
        authedFetch('/api/admin/campaigns?limit=50'),
      ])
      const packetBody = recordValue(await readJsonResponse(packetResponse))
      const focusedPacketBody = focusedPacketResponse ? recordValue(await readJsonResponse(focusedPacketResponse)) : null
      const insightBody = recordValue(await readJsonResponse(insightResponse))
      const digestBody = recordValue(await readJsonResponse(digestResponse))
      const campaignBody = recordValue(await readJsonResponse(campaignResponse))
      if (!packetResponse.ok) throw new Error(errorMessage(packetBody.error, `Research packets HTTP ${packetResponse.status}`))
      if (focusedPacketResponse && !focusedPacketResponse.ok) throw new Error(errorMessage(focusedPacketBody?.error, `Focused research packet HTTP ${focusedPacketResponse.status}`))
      if (!insightResponse.ok) throw new Error(errorMessage(insightBody.error, `Insights HTTP ${insightResponse.status}`))
      if (!digestResponse.ok) throw new Error(errorMessage(digestBody.error, `Digest HTTP ${digestResponse.status}`))
      if (!campaignResponse.ok) throw new Error(errorMessage(campaignBody.error, `Campaigns HTTP ${campaignResponse.status}`))
      const listedPackets = Array.isArray(packetBody.packets) ? packetBody.packets : []
      const focusedPacket = focusedPacketBody && Array.isArray(focusedPacketBody.packets) ? focusedPacketBody.packets[0] : null
      setPackets(focusedPacket && !listedPackets.some((item: { id: string }) => item.id === focusedPacket.id)
        ? [...listedPackets, focusedPacket] : listedPackets)
      setInsights(Array.isArray(insightBody.work_items) ? insightBody.work_items : [])
      setDigest(digestBody.digest ? digestBody.digest as DailyDigest : null)
      setCampaigns(Array.isArray(campaignBody.data) ? campaignBody.data : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Content Intelligence')
      setPackets([])
      setInsights([])
      setDigest(null)
      setCampaigns([])
    } finally {
      setLoading(false)
    }
  }, [authedFetch, focusedResearchPacketId, loadCalendar])

  useEffect(() => {
    load()
    loadAutoResearchBacklog()
  }, [load, loadAutoResearchBacklog])

  const refreshAll = useCallback(() => {
    load()
    loadAutoResearchBacklog()
  }, [load, loadAutoResearchBacklog])

  const strongestPacket = useMemo(() => packets[0] ?? null, [packets])

  const calendarCampaignOptions = useMemo(() => {
    const options = new Map(campaigns.map((campaign) => [campaign.id, campaign.name]))
    for (const item of calendarItems) {
      if (item.attraction_campaigns?.id) options.set(item.attraction_campaigns.id, item.attraction_campaigns.name)
    }
    return [...options].sort((a, b) => a[1].localeCompare(b[1]))
  }, [calendarItems, campaigns])

  const automationQueue = useMemo(() => rankReleaseAutomation(calendarItems), [calendarItems])
  const calendarExternalFlagged = calendarItems.some(item => projectReleaseAutomation(item).blocker?.startsWith('External execution flag'))

  const filteredCalendarItems = useMemo(() => {
    const search = normalizeSearch(calendarContentSearch)
    return calendarItems.filter((item) => {
      if (calendarView === 'list' && focusedCalendarItemId && item.id === focusedCalendarItemId) return true
      if (calendarCampaignFilter && (item.campaign_id ?? item.attraction_campaigns?.id) !== calendarCampaignFilter) return false
      if (calendarChannelFilter && item.channel !== calendarChannelFilter) return false
      if (calendarPhaseFilter && item.campaign_phase !== calendarPhaseFilter) return false
      if (calendarAuthorizationFilter && item.authorization_status !== calendarAuthorizationFilter) return false
      if (calendarPreparationFilter && projectReleaseAutomation(item).state !== calendarPreparationFilter) return false
      if (search) {
        const metadata = recordValue(item.metadata)
        const rationale = recordValue(metadata.milestone_rationale)
        const sourceLabels = metadataStringArray(metadata.source_labels)
        const searchableValues = [
          item.title,
          item.id,
          item.social_content_id,
          item.planned_angle,
          item.agent_work_items?.title,
          item.social_content_queue?.id,
          item.social_content_queue?.status,
          item.attraction_campaigns?.name,
          item.attraction_campaigns?.slug,
          CALENDAR_CHANNEL_LABELS[item.channel],
          CAMPAIGN_PHASE_LABELS[item.campaign_phase],
          typeof metadata.template_label === 'string' ? metadata.template_label : '',
          typeof metadata.milestone_key === 'string' ? metadata.milestone_key.replace(/_/g, ' ') : '',
          typeof rationale.summary === 'string' ? rationale.summary : '',
          typeof rationale.timing === 'string' ? rationale.timing : '',
          ...sourceLabels,
        ]
        if (!searchableValues.some((value) => normalizeSearch(value).includes(search))) return false
      }
      return true
    })
  }, [
    calendarAuthorizationFilter,
    calendarPreparationFilter,
    calendarView,
    calendarCampaignFilter,
    calendarContentSearch,
    calendarChannelFilter,
    calendarItems,
    calendarPhaseFilter,
    focusedCalendarItemId,
  ])

  const pagedCalendarItems = useMemo(() => {
    const start = (calendarPage - 1) * CALENDAR_PAGE_SIZE
    return filteredCalendarItems.slice(start, start + CALENDAR_PAGE_SIZE)
  }, [calendarPage, filteredCalendarItems])

  const calendarTotalPages = Math.max(1, Math.ceil(filteredCalendarItems.length / CALENDAR_PAGE_SIZE))
  const focusedCalendarItem = calendarItems.find((item) => item.id === focusedCalendarItemId)
  const focusedAgentifiedDraft = recordValue(focusedCalendarItem?.metadata).agentified_draft === true
  const changeCalendarPage = (page: number) => {
    setFocusedCalendarItemId(null)
    setCalendarFocusRecovery(null)
    setCalendarPage(page)
  }

  useEffect(() => {
    if (!focusedCalendarItemId) {
      setCalendarFocusRecovery(null)
      return
    }
    if (!calendarItems.length) return

    const focusedIndex = filteredCalendarItems.findIndex((item) => item.id === focusedCalendarItemId)
    if (focusedIndex === -1) {
      setCalendarFocusRecovery(`Calendar row ${focusedCalendarItemId} is not present in this environment.`)
      return
    }

    setCalendarFocusRecovery(null)
    setActiveSection('calendar')
    if (calendarView === 'calendar') return
    const page = Math.floor(focusedIndex / CALENDAR_PAGE_SIZE) + 1
    setCalendarPage((current) => current === page ? current : page)
  }, [calendarItems, calendarView, filteredCalendarItems, focusedCalendarItemId])

  useEffect(() => {
    if (!focusedCalendarItemId || activeSection !== 'calendar') return
    if (calendarView === 'list' && !pagedCalendarItems.some((item) => item.id === focusedCalendarItemId)) return

    const element = calendarItemRefs.current[focusedCalendarItemId]
    if (!element) return

    window.requestAnimationFrame(() => {
      element.scrollIntoView({ block: 'center', behavior: 'smooth' })
      element.focus({ preventScroll: true })
    })
  }, [activeSection, calendarView, focusedCalendarItemId, pagedCalendarItems])

  useEffect(() => {
    setCalendarPage(1)
  }, [
    calendarAuthorizationFilter,
    calendarPreparationFilter,
    calendarCampaignFilter,
    calendarContentSearch,
    calendarChannelFilter,
    calendarPhaseFilter,
  ])

  useEffect(() => {
    if (calendarPage > calendarTotalPages) {
      setCalendarPage(calendarTotalPages)
    }
  }, [calendarPage, calendarTotalPages])

  const templateTotalPages = Math.max(
    1,
    Math.ceil(SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS.length / TEMPLATE_PAGE_SIZE),
  )

  const pagedTemplateKeys = useMemo(() => {
    const start = (templatePage - 1) * TEMPLATE_PAGE_SIZE
    return SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS.slice(start, start + TEMPLATE_PAGE_SIZE)
  }, [templatePage])

  const activeTemplateKey = pagedTemplateKeys[0] ?? SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS[0]
  const activeTemplate = SOCIAL_CONTENT_CALENDAR_TEMPLATES[activeTemplateKey]

  const togglePanel = useCallback((key: string) => {
    setExpandedPanels((current) => ({ ...current, [key]: !current[key] }))
  }, [])

  const researchPlatforms = useMemo(() => {
    return Array.from(new Set(packets.map((packet) => packet.platform).filter(Boolean))).sort()
  }, [packets])

  const researchPatternStatuses = useMemo(() => {
    return Array.from(new Set(packets.map((packet) => packet.pattern_status).filter(Boolean))).sort()
  }, [packets])

  const filteredResearchPackets = useMemo(() => {
    const search = normalizeSearch(researchSearch)
    const direction = sortDirectionMultiplier(researchSortDirection)
    return packets
      .filter((packet) => {
        if (researchPlatformFilter && packet.platform !== researchPlatformFilter) return false
        if (researchPatternFilter && packet.pattern_status !== researchPatternFilter) return false
        if (researchReviewFilter && packet.status !== researchReviewFilter) return false
        if (!search) return true
        return [
          packet.id,
          packet.title,
          packet.caption,
          packet.creator_name,
          packet.creator_handle,
          packet.source_url,
          packet.hook_transcript,
        ].some((value) => normalizeSearch(value).includes(search))
      })
      .sort((left, right) => {
        if (researchSort === 'score') {
          return (Number(left.outlier_score) - Number(right.outlier_score)) * direction
        }
        if (researchSort === 'retrieved') {
          return (sortableDate(left.retrieved_at) - sortableDate(right.retrieved_at)) * direction
        }
        return (left.title ?? left.caption ?? left.source_url).localeCompare(right.title ?? right.caption ?? right.source_url) * direction
      })
  }, [
    packets,
    researchPatternFilter,
    researchReviewFilter,
    researchPlatformFilter,
    researchSearch,
    researchSort,
    researchSortDirection,
  ])

  const pagedResearchPackets = useMemo(() => {
    const start = (researchPage - 1) * TABLE_PAGE_SIZE
    return filteredResearchPackets.slice(start, start + TABLE_PAGE_SIZE)
  }, [filteredResearchPackets, researchPage])

  const researchTotalPages = Math.max(1, Math.ceil(filteredResearchPackets.length / TABLE_PAGE_SIZE))

  useEffect(() => {
    if (!focusedResearchPacketId || activeSection !== 'research') return
    const focusedIndex = filteredResearchPackets.findIndex((packet) => packet.id === focusedResearchPacketId)
    if (focusedIndex < 0) return

    const page = Math.floor(focusedIndex / TABLE_PAGE_SIZE) + 1
    if (researchPage !== page) {
      setResearchPage(page)
      return
    }

    const element = researchPacketRefs.current[focusedResearchPacketId]
    if (!element) return
    window.requestAnimationFrame(() => {
      element.scrollIntoView({ block: 'center', behavior: 'smooth' })
      element.focus({ preventScroll: true })
    })
  }, [activeSection, filteredResearchPackets, focusedResearchPacketId, researchPage])

  const insightStatuses = useMemo(() => {
    return Array.from(new Set(insights.map((item) => item.status).filter(Boolean))).sort()
  }, [insights])

  const filteredInsights = useMemo(() => {
    const search = normalizeSearch(insightSearch)
    const direction = sortDirectionMultiplier(insightSortDirection)
    const priorityScore: Record<string, number> = {
      urgent: 4,
      high: 3,
      medium: 2,
      low: 1,
    }
    return insights
      .filter((item) => {
        if (insightStatusFilter && item.status !== insightStatusFilter) return false
        if (!search) return true
        const insight = insightFor(item)
        return [
          insight.title,
          insight.triggeringEvent,
          insight.whyVambahCanSpeak,
          item.status,
          item.priority,
        ].some((value) => normalizeSearch(value).includes(search))
      })
      .sort((left, right) => {
        if (insightSort === 'updated') {
          return (sortableDate(left.updated_at) - sortableDate(right.updated_at)) * direction
        }
        if (insightSort === 'priority') {
          return ((priorityScore[left.priority] ?? 0) - (priorityScore[right.priority] ?? 0)) * direction
        }
        return insightFor(left).title.localeCompare(insightFor(right).title) * direction
      })
  }, [
    insightSearch,
    insightSort,
    insightSortDirection,
    insightStatusFilter,
    insights,
  ])

  const pagedInsights = useMemo(() => {
    const start = (insightPage - 1) * TABLE_PAGE_SIZE
    return filteredInsights.slice(start, start + TABLE_PAGE_SIZE)
  }, [filteredInsights, insightPage])

  const insightTotalPages = Math.max(1, Math.ceil(filteredInsights.length / TABLE_PAGE_SIZE))

  useEffect(() => {
    setResearchPage(1)
  }, [researchPatternFilter, researchReviewFilter, researchPlatformFilter, researchSearch, researchSort, researchSortDirection])

  useEffect(() => {
    setInsightPage(1)
  }, [insightSearch, insightSort, insightSortDirection, insightStatusFilter])

  useEffect(() => {
    setAutoResearchPage(1)
  }, [autoResearchSearch])

  useEffect(() => {
    if (autoResearchPage > autoResearchTotalPages) setAutoResearchPage(autoResearchTotalPages)
  }, [autoResearchPage, autoResearchTotalPages])

  const selectedCalendarCampaign = useMemo(() => {
    return campaigns.find((campaign) => campaign.id === calendarForm.campaign_id) ?? null
  }, [calendarForm.campaign_id, campaigns])

  useEffect(() => {
    setSelectedPacketId((current) => current || packets[0]?.id || '')
  }, [packets])

  useEffect(() => {
    setSelectedInsightId((current) => current || insights[0]?.id || '')
  }, [insights])

  const submitRecordedEvidence = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setEvidenceNotice(null)

    const sourceUrl = evidenceForm.source_url.trim()
    if (!sourceUrl) {
      setError('Source URL is required to store recorded evidence.')
      return
    }

    const metrics = {
      views: optionalNumber(evidenceForm.views),
      likes: optionalNumber(evidenceForm.likes),
      comments: optionalNumber(evidenceForm.comments),
      follower_count: optionalNumber(evidenceForm.follower_count),
    }

    setSubmittingEvidence(true)
    try {
      const response = await authedFetch('/api/admin/social-content/intelligence/research-runs', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'recorded_evidence',
          evidence_items: [
            {
              source_url: sourceUrl,
              platform: evidenceForm.platform,
              creator_name: evidenceForm.creator_name.trim() || null,
              creator_handle: evidenceForm.creator_handle.trim() || null,
              title: evidenceForm.title.trim() || null,
              thumbnail_url: evidenceForm.thumbnail_url.trim() || null,
              hook_transcript: evidenceForm.hook_transcript.trim() || null,
              metrics,
              retrieval_method: 'codex_browser',
              retrieval_notes: evidenceForm.retrieval_notes.trim() || null,
            },
          ],
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Evidence store HTTP ${response.status}`)
      setEvidenceForm(EMPTY_EVIDENCE_FORM)
      setEvidenceNotice('Recorded public evidence stored.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to store recorded evidence')
    } finally {
      setSubmittingEvidence(false)
    }
  }, [authedFetch, evidenceForm, load])

  const linkResearchPattern = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setLinkNotice(null)

    if (!selectedPacketId || !selectedInsightId) {
      setError('Choose a research packet and Shaka insight before linking a pattern.')
      return
    }

    setLinkingPattern(true)
    try {
      const response = await authedFetch(`/api/admin/agents/work-items/${selectedInsightId}/research-packets`, {
        method: 'POST',
        body: JSON.stringify({
          packet_ids: [selectedPacketId],
          decision_note: linkDecisionNote.trim() || null,
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Pattern link HTTP ${response.status}`)
      setLinkDecisionNote('')
      setLinkNotice('Research pattern linked to Shaka insight.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to link research pattern')
    } finally {
      setLinkingPattern(false)
    }
  }, [authedFetch, linkDecisionNote, load, selectedInsightId, selectedPacketId])

  const linkSuggestedResearchPattern = useCallback(async (item: AgentWorkItem) => {
    const packetIds = suggestedResearchPacketIds(item)
    if (!packetIds.length) {
      setError('No suggested research packets are available for this Shaka insight.')
      return
    }

    setError(null)
    setLinkNotice(null)
    setLinkingSuggestedInsightId(item.id)
    try {
      const response = await authedFetch(`/api/admin/agents/work-items/${item.id}/research-packets`, {
        method: 'POST',
        body: JSON.stringify({
          packet_ids: packetIds,
          decision_note: 'Linked suggested public research pattern from Content Intelligence backlog.',
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Suggested pattern link HTTP ${response.status}`)
      const linkedPatterns = packets
        .filter((packet) => packetIds.includes(packet.id))
        .map((packet) => ({
          packet_id: packet.id,
          source_url: packet.source_url,
          platform: packet.platform,
          creator_name: packet.creator_name,
          creator_handle: packet.creator_handle,
          title: packet.title,
          outlier_score: packet.outlier_score,
          pattern_status: packet.pattern_status,
        }))
      setInsights((current) => current.map((currentItem) => {
        if (currentItem.id !== item.id) return currentItem
        const nextItem = (body.work_item ?? currentItem) as AgentWorkItem
        const metadata = recordValue(nextItem.metadata)
        const insight = recordValue(metadata.insight)
        const existingPatterns = Array.isArray(insight.approved_research_patterns)
          ? insight.approved_research_patterns
          : []
        return {
          ...nextItem,
          metadata: {
            ...metadata,
            insight: {
              ...insight,
              approved_research_patterns: [
                ...existingPatterns.filter((pattern) => !packetIds.includes(String(recordValue(pattern).packet_id ?? ''))),
                ...linkedPatterns,
              ],
            },
          },
        }
      }))
      setLinkNotice('Suggested research linked to Shaka insight.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to link suggested research')
    } finally {
      setLinkingSuggestedInsightId(null)
    }
  }, [authedFetch, packets])

  const submitAutoResearchFeedback = useCallback(async (
    item: AutoResearchAdminProjection,
    releaseLinks: AutoResearchReleaseLink[],
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault()
    setError(null)
    setAutoResearchFeedbackNotice(null)

    const feedback = (autoResearchFeedbackNotes[item.id] ?? '').trim()
    const target = autoResearchFeedbackTargets[item.id] ?? 'both'
    const primaryRelease = primaryAutoResearchReleaseLink(releaseLinks)
    const workItemId = primaryRelease?.workItemId

    if (!feedback) {
      setError('Add commentary before recording an AutoResearch feedback handoff.')
      return
    }
    if (!workItemId) {
      setError('This AutoResearch item needs a linked Agent Ops work item before feedback can circle back.')
      return
    }

    setAutoResearchFeedbackSubmittingId(item.id)
    try {
      const response = await authedFetch(`/api/admin/agents/work-items/${workItemId}/autoresearch-feedback`, {
        method: 'POST',
        body: JSON.stringify({
          backlog_item_id: item.id,
          backlog_item_title: item.title,
          feedback_target: target,
          feedback,
          current_gate: item.firstBlockedOrPendingGate,
          release_link_id: primaryRelease?.id ?? null,
          release_title: primaryRelease?.title ?? null,
          release_scheduled_for: primaryRelease?.scheduledFor ?? null,
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `AutoResearch feedback HTTP ${response.status}`)
      if (body.work_item) {
        const updatedWorkItem = body.work_item as AgentWorkItem
        setInsights((current) => {
          const exists = current.some((candidate) => candidate.id === updatedWorkItem.id)
          return exists
            ? current.map((candidate) => (candidate.id === updatedWorkItem.id ? updatedWorkItem : candidate))
            : [updatedWorkItem, ...current]
        })
      }
      setAutoResearchFeedbackNotes((current) => ({ ...current, [item.id]: '' }))
      setAutoResearchFeedbackNotice(target === 'current_backlog_item'
        ? 'Feedback recorded for this backlog item.'
        : target === 'next_autoresearch_pass'
          ? 'Feedback recorded for the next AutoResearch pass.'
          : 'Feedback recorded for this item and the next AutoResearch pass.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record AutoResearch feedback')
    } finally {
      setAutoResearchFeedbackSubmittingId(null)
    }
  }, [authedFetch, autoResearchFeedbackNotes, autoResearchFeedbackTargets])

  const activateAutoResearchItem = useCallback(async (item: AutoResearchAdminProjection) => {
    setError(null)
    setAutoResearchActivationNotice(null)
    setAutoResearchActivatingId(item.id)
    try {
      const response = await authedFetch('/api/admin/social-content/intelligence/autoresearch-backlog', {
        method: 'POST',
        body: JSON.stringify({
          item_id: item.id,
          channels: item.variants.map((variant) => variant.channel),
        }),
      })
      const body = await readJsonResponse(response) as AutoResearchActivationResponse & { error?: string }
      if (!response.ok) throw new Error(body.error || `AutoResearch activation HTTP ${response.status}`)
      if (body.projection) {
        setAutoResearchBacklog(body.projection)
      }
      const summary = body.activation?.summary
      const records = body.activation?.records ?? []
      const linkedChannels = records
        .filter((record) => record.calendarItemId)
        .map((record) => CALENDAR_CHANNEL_LABELS[record.channel])
        .join(', ')
      setAutoResearchActivationNotice(summary
        ? `Activated ${body.activation?.title ?? item.title}: ${summary.insertedCalendarItems} calendar created, ${summary.insertedSocialContentRows} draft seeds created, ${summary.reusedCalendarItems + summary.reusedSocialContentRows} reused, ${summary.blocked} manual/provider-blocked. ${linkedChannels ? `Channels: ${linkedChannels}.` : ''}`
        : 'AutoResearch activation completed.')
      await load()
      await loadAutoResearchBacklog()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate AutoResearch backlog item')
    } finally {
      setAutoResearchActivatingId(null)
    }
  }, [authedFetch, load, loadAutoResearchBacklog])

  const prepareChannelReviewDrafts = useCallback(async (insightId: string) => {
    setError(null)
    setReviewDraftNotice(null)
    setPreparingReviewInsightId(insightId)
    try {
      const response = await authedFetch(`/api/admin/agents/work-items/${insightId}/social-channels/prepare-review-drafts`, {
        method: 'POST',
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Review draft HTTP ${response.status}`)
      if (body.work_item) {
        setInsights((current) => current.map((item) => (item.id === insightId ? body.work_item : item)))
      } else {
        await load()
      }
      setReviewDraftNotice('LinkedIn, YouTube, YouTube Shorts, Instagram Reels, and TikTok review drafts are ready for human approval.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to prepare channel review drafts')
    } finally {
      setPreparingReviewInsightId(null)
    }
  }, [authedFetch, load])

  const requestDailyActivationReview = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setActivationNotice(null)
    setRequestingActivation(true)
    try {
      const response = await authedFetch('/api/admin/social-content/intelligence/daily-digest/activation-request', {
        method: 'POST',
        body: JSON.stringify({
          cadence: 'daily',
          lookback_days: digest?.lookback_days ?? 5,
          scope_note: activationScopeNote.trim() || null,
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Activation request HTTP ${response.status}`)
      setActivationScopeNote('')
      setActivationNotice('Daily activation review added to Agentic Dashboard backlog.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request daily activation review')
    } finally {
      setRequestingActivation(false)
    }
  }, [activationScopeNote, authedFetch, digest?.lookback_days])

  const createCalendarItem = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError(null)
    setCalendarNotice(null)

    if (!calendarForm.title.trim() || !calendarForm.scheduled_for) {
      setError('Calendar item title and due time are required.')
      return
    }

    setCreatingCalendarItem(true)
    try {
      const formMetadata = recordValue(calendarForm.metadata)
      const templateKey = typeof formMetadata.template_key === 'string'
        && formMetadata.template_key in SOCIAL_CONTENT_CALENDAR_TEMPLATES
        ? formMetadata.template_key as keyof typeof SOCIAL_CONTENT_CALENDAR_TEMPLATES
        : null
      const milestoneKey = typeof formMetadata.milestone_key === 'string'
        ? formMetadata.milestone_key
        : null
      const metadata = templateKey && milestoneKey
        ? templateMetadataFor(templateKey, milestoneKey, selectedCalendarCampaign)
        : formMetadata
      const response = await authedFetch('/api/admin/social-content/calendar', {
        method: 'POST',
        body: JSON.stringify({
          ...calendarForm,
          campaign_id: calendarForm.campaign_id || null,
          planned_angle: calendarForm.planned_angle.trim() || null,
          scheduled_for: new Date(calendarForm.scheduled_for).toISOString(),
          metadata,
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Calendar create HTTP ${response.status}`)
      setCalendarForm(EMPTY_CALENDAR_FORM)
      setCalendarNotice('Calendar item planned. Human authorization remains pending.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create calendar item')
    } finally {
      setCreatingCalendarItem(false)
    }
  }, [authedFetch, calendarForm, load, selectedCalendarCampaign])

  const applyTemplateMilestone = useCallback((
    templateKey: keyof typeof SOCIAL_CONTENT_CALENDAR_TEMPLATES,
    milestoneKey: string,
  ) => {
    const template = SOCIAL_CONTENT_CALENDAR_TEMPLATES[templateKey]
    const milestone = template.milestones.find((candidate) => candidate.key === milestoneKey)
    if (!milestone) return

    setCalendarForm((current) => {
      const campaign = campaigns.find((candidate) => candidate.id === current.campaign_id) ?? null
      return {
        ...current,
        title: `${milestone.title_prefix}${campaign?.name ? `: ${campaign.name}` : ''}`,
        channel: milestone.channel,
        campaign_phase: milestone.campaign_phase,
        planned_angle: milestone.planned_angle,
        metadata: templateMetadataFor(templateKey, milestone.key, campaign),
      }
    })
    setCalendarNotice(`${template.label}: ${milestone.title_prefix} loaded into the planner.`)
    setExpandedPanels((current) => ({ ...current, calendarPlanner: true }))
  }, [campaigns])

  const authorizeCalendarItem = useCallback(async (item: CalendarItem) => {
    setError(null)
    setCalendarNotice(null)
    setCalendarActionItemId(item.id)
    try {
      const response = await authedFetch(`/api/admin/social-content/calendar/${item.id}/authorize`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Calendar authorize HTTP ${response.status}`)
      setCalendarNotice(body.handoff?.social_content_id
        ? 'Draft handoff authorized and Social Content draft created.'
        : 'Draft handoff authorized for channel planning.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to authorize calendar item')
    } finally {
      setCalendarActionItemId(null)
    }
  }, [authedFetch, load])

  const rejectCalendarItem = useCallback(async (item: CalendarItem) => {
    const decisionNote = calendarDecisionNotes[item.id]?.trim() ?? ''
    if (!decisionNote) {
      setRejectingCalendarItemId(item.id)
      setError('Decision note is required when rejecting a calendar item.')
      return
    }

    setError(null)
    setCalendarNotice(null)
    setCalendarActionItemId(item.id)
    try {
      const response = await authedFetch(`/api/admin/social-content/calendar/${item.id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ decision_note: decisionNote }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Calendar reject HTTP ${response.status}`)
      setCalendarDecisionNotes((current) => ({ ...current, [item.id]: '' }))
      setRejectingCalendarItemId(null)
      setCalendarNotice('Calendar item rejected and returned to Shaka for revision.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject calendar item')
    } finally {
      setCalendarActionItemId(null)
    }
  }, [authedFetch, calendarDecisionNotes, load])

  const beginEditCalendarItem = useCallback((item: CalendarItem) => {
    setEditingCalendarItemId(item.id)
    setCalendarEditForms((current) => ({
      ...current,
      [item.id]: {
        title: item.title,
        campaign_id: item.campaign_id ?? '',
        channel: item.channel,
        campaign_phase: item.campaign_phase,
        scheduled_for: toDatetimeLocalValue(item.scheduled_for),
        planned_angle: item.planned_angle ?? '',
      },
    }))
  }, [])

  const cancelEditCalendarItem = useCallback((id: string) => {
    setEditingCalendarItemId((current) => (current === id ? null : current))
  }, [])

  const updateCalendarEditForm = useCallback((id: string, patch: Partial<CalendarForm>) => {
    setCalendarEditForms((current) => ({
      ...current,
      [id]: {
        ...(current[id] ?? EMPTY_CALENDAR_FORM),
        ...patch,
      },
    }))
  }, [])

  const saveCalendarItemEdits = useCallback(async (item: CalendarItem) => {
    const form = calendarEditForms[item.id]
    if (!form?.title.trim() || !form.scheduled_for) {
      setError('Calendar item title and due time are required.')
      return
    }

    setError(null)
    setCalendarNotice(null)
    setCalendarActionItemId(item.id)
    try {
      const response = await authedFetch(`/api/admin/social-content/calendar/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: form.title.trim(),
          campaign_id: form.campaign_id || null,
          channel: form.channel,
          campaign_phase: form.campaign_phase,
          planned_angle: form.planned_angle.trim() || null,
          scheduled_for: new Date(form.scheduled_for).toISOString(),
          authorization_status: 'pending',
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Calendar update HTTP ${response.status}`)
      setEditingCalendarItemId(null)
      setCalendarNotice(item.authorization_status === 'rejected'
        ? 'Calendar item updated and returned to pending review.'
        : 'Calendar item updated. Human authorization remains pending.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update calendar item')
    } finally {
      setCalendarActionItemId(null)
    }
  }, [authedFetch, calendarEditForms, load])

  return (
    <div className="agent-ops-page min-h-screen overflow-x-hidden px-4 py-5 text-foreground sm:px-5 lg:p-7">
      <div className="mx-auto w-full max-w-7xl min-w-0">
        <Breadcrumbs items={[
          { label: 'Admin Dashboard', href: '/admin' },
          { label: 'Agent Operations', href: '/admin/agents' },
          { label: 'Content Intelligence' },
        ]} />

        <header className="agent-ops-surface-header mb-6 mt-5 flex min-w-0 flex-col gap-4 rounded-xl border p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="agent-ops-eyebrow mb-2">
              <FileSearch size={16} />
              Content Intelligence
            </div>
            <h1 className="text-2xl font-bold sm:text-3xl">Research and Shaka insight queue</h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              Public creator research stays read-only. Shaka insights stay centralized in the Agentic Dashboard backlog, then feed LinkedIn, YouTube, YouTube Shorts, Instagram Reels, and thumbnail lanes.
            </p>
          </div>
          <button
            type="button"
            onClick={refreshAll}
            disabled={loading}
            className="agent-ops-button-secondary w-full justify-center disabled:opacity-60 sm:w-fit"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </header>

        {error ? (
          <div className="mb-6 rounded-lg border border-red-500/35 bg-red-500/10 p-4 text-sm text-red-100">
            {error}
          </div>
        ) : null}

        {activeSection === 'autoresearch' ? null : (
          <div className="mb-6 grid gap-3 md:grid-cols-4">
            <MetricCard label="Research packets" value={packets.length} />
            <MetricCard label="Shaka insights" value={insights.length} />
            <MetricCard label="Top outlier score" value={strongestPacket ? Math.round(Number(strongestPacket.outlier_score)) : 0} />
            <MetricCard label="Paid scraper runs" value={0} tone="amber" />
          </div>
        )}

        <SectionTabs
          activeSection={activeSection}
          onChange={setActiveSection}
          counts={{
            calendar: calendarLoadState === 'ready' ? calendarItems.length : '—',
            digest: digest ? digest.summary.new_research_packets + digest.summary.shaka_insights : 0,
            autoresearch: autoResearchBacklog?.summary.total ?? 0,
            evidence: researchPlatforms.length,
            research: packets.length,
            insights: insights.length,
          }}
        />

        {activeSection === 'calendar' ? (
        <>
        <section className="agent-ops-card mb-6 rounded-lg border border-blue-500/25 bg-blue-500/10 p-4">
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="agent-ops-eyebrow mb-2">
                <Info size={16} />
                Template Research Library
              </div>
              <h2 className="text-lg font-semibold">Source-backed campaign patterns</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Use these templates as planning references before a calendar row is created. They explain the release rhythm and source basis, but they are not scheduled content.
              </p>
            </div>
            <span className="inline-flex w-fit rounded-full border border-blue-300/25 px-2.5 py-1 text-[0.68rem] font-semibold text-blue-100">
              {SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS.length} templates
            </span>
          </div>

          <CollapsiblePanel
            title="Template details"
            panelKey="templateLibrary"
            expanded={expandedPanels.templateLibrary}
            onToggle={togglePanel}
            className="border-blue-500/25 bg-background/25"
            icon={<Info className="h-4 w-4 text-blue-100" />}
            tooltip="Source-backed milestone models available before any campaign plan is generated."
            rightSlot={null}
          >
            <div className="mb-3 flex flex-col gap-2 rounded-lg border border-blue-300/15 bg-background/25 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[0.66rem] font-semibold uppercase tracking-[0.08em] text-blue-100/65">
                  Template {templatePage} of {templateTotalPages}
                </p>
                <p className="truncate text-sm font-semibold text-blue-50">{activeTemplate.label}</p>
              </div>
              <span className="w-fit rounded-full border border-blue-300/20 px-2 py-0.5 text-[0.62rem] font-semibold text-blue-100/75">
                {templatePage} / {templateTotalPages}
              </span>
            </div>
            <div className="grid gap-2">
              {pagedTemplateKeys.map((key) => {
                const template = SOCIAL_CONTENT_CALENDAR_TEMPLATES[key]
                return (
                  <div key={key} className="rounded-lg border border-blue-300/20 bg-background/35 p-3">
                    <p className="text-xs font-semibold text-blue-50">{template.label}</p>
                    <p className="mt-1 line-clamp-3 text-[0.68rem] leading-5 text-blue-100/75">
                      {template.description}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {template.goal_types.slice(0, 2).map((goal) => (
                        <span key={goal} className="rounded-full border border-blue-300/20 px-2 py-0.5 text-[0.62rem] text-blue-100/70">
                          {goal.replace(/_/g, ' ')}
                        </span>
                      ))}
                    </div>
                    <div className="mt-3 space-y-1.5">
                      {template.milestones.map((milestone) => (
                        <div key={milestone.key} className="flex items-center justify-between gap-2 rounded-md border border-blue-300/10 bg-background/25 px-2 py-1.5 text-[0.66rem] text-blue-100/75">
                          <div className="min-w-0">
                            <span className="block font-semibold text-blue-100">
                              {CAMPAIGN_PHASE_LABELS[milestone.campaign_phase]}
                            </span>
                            <span className="block truncate">
                              {CALENDAR_CHANNEL_LABELS[milestone.channel]} · {milestone.recommended_lead_time_days}d lead
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label={`Use ${template.label} ${CAMPAIGN_PHASE_LABELS[milestone.campaign_phase]} milestone`}
                            onClick={() => applyTemplateMilestone(key, milestone.key)}
                            className="shrink-0 rounded-md border border-blue-300/25 px-2 py-1 text-[0.62rem] font-semibold text-blue-50 transition hover:bg-blue-500/20"
                          >
                            Use
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {template.source_urls.map((url) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-blue-300/20 px-2 py-0.5 text-[0.62rem] font-semibold text-blue-100/80 hover:bg-blue-500/20"
                        >
                          {calendarSourceLabel(url)}
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
            <Pagination
              page={templatePage}
              totalPages={templateTotalPages}
              total={SOCIAL_CONTENT_CALENDAR_TEMPLATE_KEYS.length}
              pageSize={TEMPLATE_PAGE_SIZE}
              onPageChange={setTemplatePage}
            />
          </CollapsiblePanel>
        </section>

        <section className="agent-ops-card mb-6 rounded-lg border p-4">
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="agent-ops-eyebrow mb-2">
                <CalendarDays size={16} />
                Content Calendar
              </div>
              <h2 className="text-lg font-semibold">Release dates and approval gates</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Campaign rows show the concrete content, the template basis that shaped it, and the scheduled release date. Authorization prepares internal draft handoffs only.
              </p>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-100">
              <ShieldCheck className="h-3.5 w-3.5" />
              External publishing locked
            </span>
          </div>

          {calendarLoadState === 'loading' ? (
            <p role="status" className="mb-4 rounded-lg border border-blue-500/30 bg-blue-500/10 p-3 text-sm">Loading authenticated release rows…</p>
          ) : calendarLoadState === 'error' ? (
            <div role="alert" className="mb-4 rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-sm">
              <p>Release Calendar unavailable: {calendarLoadError}</p>
              <button type="button" onClick={refreshAll} disabled={loading} className="mt-2 underline disabled:opacity-60">Retry calendar load</button>
            </div>
          ) : null}

          <section aria-label="Release preparation automation" className="mb-4 rounded-lg border border-blue-400/30 bg-blue-500/5 p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Prepare-only automation</h3>
                <p className="mt-1 text-xs text-muted-foreground">Review-ready first, then blocked recovery, eligible, preparing, and planned. Within each state: calendar priority, JIT evidence, trigger, release time, then campaign phase. This view makes no changes.</p>
              </div>
              <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${calendarExternalFlagged ? 'border-red-500/40 bg-red-500/10 text-red-100' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'}`}>
                {calendarExternalFlagged ? 'External flag requires review' : 'Provider, upload, schedule, publish, and send locked'}
              </span>
            </div>
            {automationQueue.length ? (
              <ol className="mt-3 grid gap-2 lg:grid-cols-2" aria-label="Next preparation priorities">
                {automationQueue.slice(0, 6).map(({ row, projection }, index) => (
                  <li key={row.id} className="min-w-0 rounded-md border border-silicon-slate/70 bg-background/40 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-blue-100">#{index + 1}</span>
                      <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-[0.68rem] font-semibold capitalize">{projection.state}</span>
                      <span className="text-[0.68rem] text-muted-foreground">{projection.priorityName} priority</span>
                    </div>
                    <p className="mt-2 break-words text-sm font-semibold">Next: {row.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Prepare by {projection.trigger ? formatCalendarDate(projection.trigger) : 'unavailable'} · {CAMPAIGN_PHASE_LABELS[row.campaign_phase]} phase</p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">{projection.freshness} · {projection.receiptLabel}{projection.receipt ? `: ${projection.receipt.slice(0, 16)}` : ''}</p>
                    {projection.sourceExpiresAt ? <p className="mt-1 break-words text-xs text-muted-foreground">Source expires {formatCalendarDate(projection.sourceExpiresAt)}{projection.sourceLineage ? ` · receipt ${projection.sourceLineage.slice(0, 12)}` : ''}</p> : null}
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{projection.reason}</p>
                    <Link href={projection.recoveryPath} className="mt-2 inline-flex min-h-8 items-center rounded-md border border-blue-400/35 px-2.5 py-1 text-xs font-semibold text-blue-100 hover:bg-blue-500/10">
                      {projection.linkLabel}
                    </Link>
                  </li>
                ))}
              </ol>
            ) : <p className="mt-3 text-xs text-muted-foreground">No preparation priorities. Historical release rows remain in the calendar below.</p>}
          </section>

          <CollapsiblePanel
            title="+ Plan item"
            panelKey="calendarPlanner"
            expanded={expandedPanels.calendarPlanner}
            onToggle={togglePanel}
            className="mb-4 border-radiant-gold/35 bg-radiant-gold/10"
            icon={<Plus className="h-4 w-4 text-radiant-gold" />}
            tooltip="Creates a pending calendar gate only. Use a template milestone above or plan manually."
            rightSlot={(
              <div className="flex flex-wrap justify-end gap-2">
                <span className="inline-flex w-fit rounded-full border border-radiant-gold/35 bg-background/35 px-2.5 py-1 text-[0.68rem] font-semibold text-radiant-gold">
                  Pending internal gate only
                </span>
                {calendarNotice ? (
                  <span className="inline-flex w-fit rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[0.68rem] font-semibold text-emerald-100">
                    {calendarNotice}
                  </span>
                ) : null}
              </div>
            )}
          >
          <form onSubmit={createCalendarItem}>
            {(() => {
              const metadata = recordValue(calendarForm.metadata)
              const templateLabel = typeof metadata.template_label === 'string' ? metadata.template_label : null
              const milestoneKey = typeof metadata.milestone_key === 'string' ? metadata.milestone_key : null
              const sourceLabels = metadataStringArray(metadata.source_labels)
              if (!templateLabel) return null

              return (
                <div className="mb-3 rounded-md border border-radiant-gold/30 bg-background/35 p-2 text-xs text-muted-foreground">
                  <span className="font-semibold text-radiant-gold">Template applied: </span>
                  {templateLabel}{milestoneKey ? ` · ${milestoneKey.replace(/_/g, ' ')}` : ''}
                  {sourceLabels.length > 0 ? (
                    <span className="ml-2 text-muted-foreground">
                      Source: {sourceLabels.slice(0, 2).join(', ')}
                    </span>
                  ) : null}
                </div>
              )
            })()}
            <p className="mb-3 rounded-md border border-radiant-gold/25 bg-background/35 px-3 py-2 text-xs leading-5 text-amber-100/75">
              Manual planning creates a pending internal calendar gate for later human authorization. It does not schedule, publish, upload, or call a provider.
            </p>
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_14rem_12rem]">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Title
                <input
                  required
                  type="text"
                  value={calendarForm.title}
                  onChange={(event) => setCalendarForm((current) => ({ ...current, title: event.target.value }))}
                  className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                />
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Scheduled for
                <input
                  required
                  type="datetime-local"
                  value={calendarForm.scheduled_for}
                  onChange={(event) => setCalendarForm((current) => ({ ...current, scheduled_for: event.target.value }))}
                  className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                />
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Channel
                <select
                  value={calendarForm.channel}
                  onChange={(event) => setCalendarForm((current) => ({ ...current, channel: event.target.value as CalendarItem['channel'] }))}
                  className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                >
                  {Object.entries(CALENDAR_CHANNEL_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-3 grid gap-3 lg:grid-cols-[14rem_1fr]">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Phase
                <select
                  value={calendarForm.campaign_phase}
                  onChange={(event) => setCalendarForm((current) => ({ ...current, campaign_phase: event.target.value as CalendarItem['campaign_phase'] }))}
                  className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                >
                  {CALENDAR_PHASES.map((phase) => (
                    <option key={phase.key} value={phase.key}>{phase.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Campaign
                <select
                  value={calendarForm.campaign_id}
                  onChange={(event) => setCalendarForm((current) => ({ ...current, campaign_id: event.target.value }))}
                  className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                >
                  <option value="">No campaign</option>
                  {campaigns.map((campaign) => (
                    <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Planned angle
              <textarea
                value={calendarForm.planned_angle}
                onChange={(event) => setCalendarForm((current) => ({ ...current, planned_angle: event.target.value }))}
                rows={2}
                className={CONTENT_INTELLIGENCE_FIELD_CLASS}
              />
            </label>
            <div className="mt-3 flex justify-end">
              <button
                type="submit"
                disabled={creatingCalendarItem}
                className="agent-ops-button-primary disabled:opacity-60"
              >
                <Plus size={16} />
                {creatingCalendarItem ? 'Planning...' : 'Plan Item'}
              </button>
            </div>
          </form>
          </CollapsiblePanel>

          <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-6">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground md:col-span-2 xl:col-span-1">
              Content title
              <div className={CONTENT_INTELLIGENCE_SEARCH_SHELL_CLASS}>
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                <input
                  type="search"
                  value={calendarContentSearch}
                  onChange={(event) => setCalendarContentSearch(event.target.value)}
                  placeholder="Search title, work item, angle"
                  className={CONTENT_INTELLIGENCE_SEARCH_INPUT_CLASS}
                />
              </div>
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Campaign
              <select
                value={calendarCampaignFilter}
                onChange={(event) => setCalendarCampaignFilter(event.target.value)}
                className={CONTENT_INTELLIGENCE_FIELD_CLASS}
              >
                <option value="">All campaigns</option>
                {calendarCampaignOptions.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Channel
              <select
                value={calendarChannelFilter}
                onChange={(event) => setCalendarChannelFilter(event.target.value)}
                className={CONTENT_INTELLIGENCE_FIELD_CLASS}
              >
                <option value="">All channels</option>
                {Object.entries(CALENDAR_CHANNEL_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Phase
              <select
                value={calendarPhaseFilter}
                onChange={(event) => setCalendarPhaseFilter(event.target.value)}
                className={CONTENT_INTELLIGENCE_FIELD_CLASS}
              >
                <option value="">All phases</option>
                {CALENDAR_PHASES.map((phase) => (
                  <option key={phase.key} value={phase.key}>{phase.label}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Authorization
              <select
                value={calendarAuthorizationFilter}
                onChange={(event) => setCalendarAuthorizationFilter(event.target.value)}
                className={CONTENT_INTELLIGENCE_FIELD_CLASS}
              >
                <option value="">All states</option>
                <option value="draft">Draft</option>
                <option value="pending">Pending</option>
                <option value="authorized">Authorized</option>
                <option value="rejected">Rejected</option>
                <option value="expired">Expired</option>
                <option value="not_required">Not required</option>
              </select>
            </label>
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Preparation state
              <select value={calendarPreparationFilter} onChange={(event) => setCalendarPreparationFilter(event.target.value)} className={CONTENT_INTELLIGENCE_FIELD_CLASS}>
                <option value="">All preparation states</option>
                <option value="planned">Planned</option>
                <option value="eligible">Eligible</option>
                <option value="preparing">Preparing</option>
                <option value="ready for human review">Ready for human review</option>
                <option value="blocked">Blocked</option>
              </select>
            </label>
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="Release Calendar view" className="inline-flex rounded-lg border border-border p-1">
              <button type="button" aria-pressed={calendarView === 'list'} onClick={() => setCalendarRoute('list', visibleMonth)} className={`min-h-10 rounded-md px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${calendarView === 'list' ? 'bg-blue-500/20 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>List</button>
              <button type="button" aria-pressed={calendarView === 'calendar'} onClick={() => setCalendarRoute('calendar', visibleMonth)} className={`min-h-10 rounded-md px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${calendarView === 'calendar' ? 'bg-blue-500/20 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Calendar</button>
              <button type="button" aria-pressed={calendarView === 'gantt'} onClick={() => setCalendarRoute('gantt', visibleMonth)} className={`min-h-10 rounded-md px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${calendarView === 'gantt' ? 'bg-blue-500/20 text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>Gantt</button>
            </div>
            <p className="text-xs text-muted-foreground">{calendarLoadState === 'ready' ? `${filteredCalendarItems.length} filtered release ${filteredCalendarItems.length === 1 ? 'row' : 'rows'}` : 'Release count unavailable'}</p>
          </div>

          {calendarView === 'list' ? <>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              {calendarLoadState === 'ready' ? `Showing ${pagedCalendarItems.length ? ((calendarPage - 1) * CALENDAR_PAGE_SIZE) + 1 : 0}-${Math.min(calendarPage * CALENDAR_PAGE_SIZE, filteredCalendarItems.length)} of ${filteredCalendarItems.length} release ${filteredCalendarItems.length === 1 ? 'row' : 'rows'}. Search checks content title, work item, planned angle, campaign, template label, and source basis.` : 'Release rows have not been confirmed.'}
            </p>
            <Pagination
              page={calendarPage}
              totalPages={calendarTotalPages}
              total={filteredCalendarItems.length}
              pageSize={CALENDAR_PAGE_SIZE}
              onPageChange={changeCalendarPage}
            />
          </div>

          {focusedCalendarItemId ? (
            <div className={`mb-4 rounded-lg border p-3 text-sm leading-6 ${
              calendarFocusRecovery
                ? 'border-amber-500/35 bg-amber-500/10 text-amber-50'
                : 'border-blue-500/35 bg-blue-500/10 text-blue-50'
            }`}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide">
                    {calendarFocusRecovery ? 'Linked calendar row unavailable' : 'Linked calendar row focused'}
                  </p>
                  <p className="mt-1 break-words">
                    {calendarFocusRecovery ?? (focusedAgentifiedDraft
                      ? 'Review the expanded Agentified Draft below. Copy, visual previews, provenance, and blocked actions are in this calendar row.'
                      : `Opened from a Slack approval reminder for ${focusedCalendarItemId}. Review the expanded row below and use the visible authorize or reject action.`)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFocusedCalendarItemId(null)
                    setCalendarFocusRecovery(null)
                  }}
                  className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-md border border-current/30 px-3 py-1.5 text-xs font-semibold transition hover:bg-white/10"
                >
                  Clear focus
                </button>
              </div>
            </div>
          ) : null}

          <div id="content-calendar-gate" className={`${calendarLayout.queue} scroll-mt-28 overflow-hidden rounded-lg border border-silicon-slate/70 bg-silicon-slate/20`}>
            <div className={`${calendarLayout.header} border-b border-silicon-slate/70 bg-background/35 px-3 py-3 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground`}>
              <span>Release</span>
              <span>Content</span>
              <span>Campaign</span>
              <span>Channel</span>
              <span>Gate</span>
              <span>Actions</span>
            </div>
            <div className="divide-y divide-silicon-slate/70">
              {pagedCalendarItems.length ? pagedCalendarItems.map((item) => (
                <CalendarItemQueueRow
                  key={item.id}
                  item={item}
                  actionItemId={calendarActionItemId}
                  rejectingItemId={rejectingCalendarItemId}
                  decisionNote={calendarDecisionNotes[item.id] ?? ''}
                  editForm={calendarEditForms[item.id] ?? null}
                  isEditing={editingCalendarItemId === item.id}
                  isFocused={focusedCalendarItemId === item.id}
                  campaigns={campaigns}
                  registerRowRef={(element) => {
                    calendarItemRefs.current[item.id] = element
                  }}
                  onAuthorize={authorizeCalendarItem}
                  onBeginEdit={beginEditCalendarItem}
                  onCancelEdit={cancelEditCalendarItem}
                  onEditFormChange={updateCalendarEditForm}
                  onSaveEdit={saveCalendarItemEdits}
                  onBeginReject={(id) => setRejectingCalendarItemId(id)}
                  onDecisionNoteChange={(id, value) => setCalendarDecisionNotes((current) => ({
                    ...current,
                    [id]: value,
                  }))}
                  onReject={rejectCalendarItem}
                  onFocus={(id) => setFocusedCalendarItemId(id)}
                  onClearFocus={(id) => {
                    setFocusedCalendarItemId(null)
                    window.requestAnimationFrame(() => document.getElementById(`calendar-details-trigger-${id}`)?.focus())
                  }}
                />
              )) : (
                <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                  {calendarLoadState === 'loading' ? 'Loading release rows…' : calendarLoadState === 'error' ? 'Release rows could not be loaded. Retry above.' : 'No release rows match the current filters.'}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4">
            <Pagination
              page={calendarPage}
              totalPages={calendarTotalPages}
              total={filteredCalendarItems.length}
              pageSize={CALENDAR_PAGE_SIZE}
              onPageChange={changeCalendarPage}
            />
          </div>
          </> : <>
            {calendarView === 'calendar' ? <ReleaseMonthView
              items={filteredCalendarItems}
              month={visibleMonth}
              onMonthChange={(month) => setCalendarRoute('calendar', month)}
              onOpen={(id) => setFocusedCalendarItemId(id)}
              onClearFilters={() => {
                setCalendarContentSearch('')
                setCalendarCampaignFilter('')
                setCalendarChannelFilter('')
                setCalendarPhaseFilter('')
                setCalendarAuthorizationFilter('')
                setCalendarPreparationFilter('')
              }}
            /> : <ReleaseGanttView
              items={filteredCalendarItems}
              month={visibleMonth}
              onMonthChange={(month) => setCalendarRoute('gantt', month)}
              onOpen={(id) => setFocusedCalendarItemId(id)}
              onClearFilters={() => {
                setCalendarContentSearch('')
                setCalendarCampaignFilter('')
                setCalendarChannelFilter('')
                setCalendarPhaseFilter('')
                setCalendarAuthorizationFilter('')
                setCalendarPreparationFilter('')
              }}
            />}
            {focusedCalendarItem && filteredCalendarItems.some(item => item.id === focusedCalendarItem.id) && (
              calendarView === 'calendar'
                ? releaseDay(focusedCalendarItem.scheduled_for)?.startsWith(`${visibleMonth}-`)
                : releaseDay(focusedCalendarItem.scheduled_for)! >= `${shiftMonth(visibleMonth, -1)}-01` && releaseDay(focusedCalendarItem.scheduled_for)! < `${shiftMonth(visibleMonth, 2)}-01`
            ) ? <div id="content-calendar-gate" className="mt-4 rounded-lg border border-blue-400/40 bg-background/20 p-3">
              <h3 className="mb-2 text-sm font-semibold">Release details</h3>
              <CalendarItemQueueRow
                key={focusedCalendarItem.id}
                item={focusedCalendarItem}
                actionItemId={calendarActionItemId}
                rejectingItemId={rejectingCalendarItemId}
                decisionNote={calendarDecisionNotes[focusedCalendarItem.id] ?? ''}
                editForm={calendarEditForms[focusedCalendarItem.id] ?? null}
                isEditing={editingCalendarItemId === focusedCalendarItem.id}
                isFocused
                campaigns={campaigns}
                registerRowRef={(element) => { calendarItemRefs.current[focusedCalendarItem.id] = element }}
                onAuthorize={authorizeCalendarItem}
                onBeginEdit={beginEditCalendarItem}
                onCancelEdit={cancelEditCalendarItem}
                onEditFormChange={updateCalendarEditForm}
                onSaveEdit={saveCalendarItemEdits}
                onBeginReject={(id) => setRejectingCalendarItemId(id)}
                onDecisionNoteChange={(id, value) => setCalendarDecisionNotes((current) => ({ ...current, [id]: value }))}
                onReject={rejectCalendarItem}
                onFocus={(id) => setFocusedCalendarItemId(id)}
                onClearFocus={() => setFocusedCalendarItemId(null)}
              />
              <button type="button" onClick={() => setFocusedCalendarItemId(null)} className="mt-3 min-h-10 rounded-md border border-border px-3 text-xs font-semibold">Close details</button>
            </div> : null}
          </>}

        </section>
        </>
        ) : null}

        {activeSection === 'digest' ? (
        <section className="agent-ops-card mb-6 rounded-lg border p-4">
          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <div className="agent-ops-eyebrow mb-2">
                <CalendarDays size={16} />
                Daily review digest
              </div>
              <h2 className="text-lg font-semibold">What Shaka should review next</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Read-only digest from public research and central backlog items. Activation, drafting, media generation, upload, schedule, and publish gates stay locked.
              </p>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
              <ShieldCheck className="h-3.5 w-3.5" />
              No side effects
            </span>
          </div>
          <CollapsiblePanel
            title="Activation review"
            panelKey="digestActivation"
            expanded={expandedPanels.digestActivation}
            onToggle={togglePanel}
            className="mb-4 border-radiant-gold/35 bg-radiant-gold/10"
            icon={<CheckCircle2 className="h-4 w-4 text-radiant-gold" />}
            tooltip="Creates a backlog review item only. Cron activation, Apify collection, drafting, media, uploads, scheduling, and publishing remain locked."
            rightSlot={activationNotice ? (
              <span className="inline-flex w-fit rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
                {activationNotice}
              </span>
            ) : null}
          >
          <form onSubmit={requestDailyActivationReview}>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
              <label className="min-w-0 flex-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Activation review note
                <input
                  type="text"
                  value={activationScopeNote}
                  onChange={(event) => setActivationScopeNote(event.target.value)}
                  placeholder="Optional scope guidance before Shaka reviews the daily run."
                  className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                />
              </label>
              <button
                type="submit"
                disabled={requestingActivation}
                className="agent-ops-button-primary shrink-0 disabled:opacity-60"
              >
                <CheckCircle2 size={16} />
                {requestingActivation ? 'Requesting...' : 'Request Daily Activation Review'}
              </button>
            </div>
          </form>
          </CollapsiblePanel>
          {digest ? (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.45fr)]">
              <div className="grid gap-3 md:grid-cols-4">
                <DigestMetric label="New research" value={digest.summary.new_research_packets} />
                <DigestMetric label="Usable patterns" value={digest.summary.usable_patterns} />
                <DigestMetric label="Insights" value={digest.summary.shaka_insights} />
                <DigestMetric label="Blocked/privacy" value={digest.summary.blocked_or_sensitive_items} tone="amber" />
              </div>
              <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 p-3">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Governance</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <DigestPill label="Schedule" value={digest.governance.schedule_activation} />
                  <DigestPill label="Apify" value={digest.governance.apify_collection} />
                  <DigestPill label="Publish" value={digest.governance.publishing} />
                </div>
              </div>
              <DigestList
                title="Strongest patterns"
                empty="No usable patterns in the current lookback."
                items={digest.strongest_patterns.map((pattern) => ({
                  id: pattern.packet_id,
                  title: pattern.title,
                  detail: pattern.hook_structure ?? pattern.promise_value ?? pattern.pattern_status,
                  href: pattern.source_url,
                  meta: `Outlier ${Math.round(Number(pattern.outlier_score))}`,
                }))}
              />
              <DigestList
                title="Recommended insights"
                empty="No Shaka insight backlog items found."
                items={digest.recommended_insights.map((insight) => ({
                  id: insight.work_item_id,
                  title: insight.title,
                  detail: insight.why_vambah_can_speak ?? insight.triggering_event ?? insight.sensitivity,
                  href: `/admin/agents/social-insights/${insight.work_item_id}`,
                  meta: insight.status.replace(/_/g, ' '),
                }))}
              />
              <DigestList
                title="Channel lanes"
                empty="No channel lane suggestions yet."
                items={digest.suggested_channel_lanes.slice(0, 4).map((lane) => ({
                  id: `${lane.work_item_id}-${lane.channel}`,
                  title: `${lane.label}: ${lane.insight_title}`,
                  detail: lane.required_inputs.join(', '),
                  href: `/admin/agents/social-insights/${lane.work_item_id}`,
                  meta: lane.status.replace(/_/g, ' '),
                }))}
              />
              <DigestList
                title="Thumbnail opportunities"
                empty="No thumbnail opportunities in the current lookback."
                items={digest.thumbnail_opportunities.map((item) => ({
                  id: item.packet_id,
                  title: item.title,
                  detail: item.thumbnail_pattern ?? 'Review source thumbnail pattern.',
                  meta: 'thumbnail',
                }))}
              />
            </div>
          ) : (
            <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-4 py-8 text-center text-sm text-muted-foreground">
              {loading ? 'Loading daily digest...' : 'Daily digest is not available yet.'}
            </div>
          )}
        </section>
        ) : null}

        {activeSection === 'autoresearch' ? (
        <section className="agent-ops-card mb-6 rounded-lg border p-3 sm:p-4">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="agent-ops-eyebrow mb-2">
                <FileSearch size={16} />
                Cross-channel AutoResearch
              </div>
              <h2 className="text-lg font-semibold">Decision workspace</h2>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
              <ShieldCheck className="h-3.5 w-3.5" />
              Internal only
            </span>
          </div>

          {autoResearchBacklog ? (
            <div className="space-y-4">
              {autoResearchActivationNotice ? (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3 text-sm text-emerald-100">
                  {autoResearchActivationNotice}
                </div>
              ) : null}

              <section aria-label="AutoResearch decision workspace" className="rounded-lg border border-radiant-gold/30 bg-radiant-gold/10 p-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-radiant-gold/80">Active backlog action</p>
                    <h3 className="text-sm font-semibold text-amber-50">Review this item next</h3>
                  </div>
                  <div className="flex flex-col gap-1 sm:items-end">
                    <span className="text-xs text-amber-100/75">
                      Page {autoResearchPage} of {autoResearchTotalPages}
                    </span>
                    <Pagination
                      page={autoResearchPage}
                      totalPages={autoResearchTotalPages}
                      total={filteredAutoResearchItems.length}
                      pageSize={AUTORESEARCH_BACKLOG_PAGE_SIZE}
                      onPageChange={setAutoResearchPage}
                    />
                  </div>
                </div>
                <p className="mt-2 text-[0.68rem] text-amber-100/75">
                  Showing {pagedAutoResearchItems.length ? ((autoResearchPage - 1) * AUTORESEARCH_BACKLOG_PAGE_SIZE) + 1 : 0}-{Math.min(autoResearchPage * AUTORESEARCH_BACKLOG_PAGE_SIZE, filteredAutoResearchItems.length)} of {filteredAutoResearchItems.length} backlog {filteredAutoResearchItems.length === 1 ? 'item' : 'items'} · {filteredAutoResearchOpportunities.length} ranked {filteredAutoResearchOpportunities.length === 1 ? 'opportunity' : 'opportunities'} match.
                </p>

                <section aria-label="Paginated AutoResearch backlog actions" className="mt-3 space-y-3">
                  <div className="grid gap-4">
                    {pagedAutoResearchItems.length ? pagedAutoResearchItems.map((item) => (
                      <AutoResearchBacklogCard
                        key={item.id}
                        item={item}
                        releaseLinks={autoResearchReleaseLinksById[item.id] ?? []}
                        feedbackNote={autoResearchFeedbackNotes[item.id] ?? ''}
                        feedbackTarget={autoResearchFeedbackTargets[item.id] ?? 'both'}
                        feedbackSubmitting={autoResearchFeedbackSubmittingId === item.id}
                        onFeedbackNoteChange={(value) => setAutoResearchFeedbackNotes((current) => ({ ...current, [item.id]: value }))}
                        onFeedbackTargetChange={(value) => setAutoResearchFeedbackTargets((current) => ({ ...current, [item.id]: value }))}
                        onSubmitFeedback={(event) => submitAutoResearchFeedback(item, autoResearchReleaseLinksById[item.id] ?? [], event)}
                        activationSubmitting={autoResearchActivatingId === item.id}
                        onActivate={() => activateAutoResearchItem(item)}
                      />
                    )) : (
                      <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-4 py-8 text-center text-sm text-muted-foreground">
                        No AutoResearch backlog items match the current search.
                      </div>
                    )}
                  </div>
                </section>

                <label className="mt-3 block min-w-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Backlog search
                  <div className={CONTENT_INTELLIGENCE_SEARCH_SHELL_CLASS}>
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <input
                      type="search"
                      value={autoResearchSearch}
                      onChange={(event) => setAutoResearchSearch(event.target.value)}
                      placeholder="Search title, work item, channel, source"
                      className={CONTENT_INTELLIGENCE_SEARCH_INPUT_CLASS}
                    />
                  </div>
                </label>
              </section>

              <div className="grid gap-3 xl:grid-cols-2">
                <CollapsiblePanel
                  title="Queue summary"
                  panelKey="autoResearchQueueSummary"
                  expanded={Boolean(expandedPanels.autoResearchQueueSummary)}
                  onToggle={togglePanel}
                  className="border-radiant-gold/25 bg-radiant-gold/10"
                  icon={<ListChecks className="h-4 w-4 text-radiant-gold" />}
                  rightSlot={(
                    <span className="rounded-full border border-radiant-gold/40 bg-background/35 px-2.5 py-1 text-[0.68rem] font-semibold text-radiant-gold">
                      {autoResearchOperatorActions.length} actions
                    </span>
                  )}
                >
                  <AutoResearchOperatorActionQueue actions={autoResearchOperatorActions} maxVisible={2} />
                </CollapsiblePanel>

                <CollapsiblePanel
                  title="Feedback follow-through"
                  panelKey="autoResearchFeedbackFollowThrough"
                  expanded={Boolean(expandedPanels.autoResearchFeedbackFollowThrough)}
                  onToggle={togglePanel}
                  className="border-blue-500/25 bg-blue-500/10"
                  icon={<FileText className="h-4 w-4 text-blue-100" />}
                  rightSlot={(
                    <span className="rounded-full border border-blue-400/40 bg-background/35 px-2.5 py-1 text-[0.68rem] font-semibold text-blue-100">
                      {autoResearchFeedbackHandoffs.length} {autoResearchFeedbackHandoffs.length === 1 ? 'handoff' : 'handoffs'}
                    </span>
                  )}
                >
                  <AutoResearchFeedbackFollowThroughPanel handoffs={autoResearchFeedbackHandoffs} framed={false} />
                </CollapsiblePanel>

                <CollapsiblePanel
                  title="Ranked opportunities"
                  panelKey="autoResearchOpportunities"
                  expanded={Boolean(expandedPanels.autoResearchOpportunities)}
                  onToggle={togglePanel}
                  className="border-amber-500/25 bg-amber-500/10"
                  icon={<BarChart3 className="h-4 w-4 text-amber-100" />}
                  rightSlot={(
                    <span className="rounded-full border border-amber-400/35 bg-background/35 px-2.5 py-1 text-[0.68rem] font-semibold text-amber-100">
                      {autoResearchBacklog.opportunity_summary.highPriority} high · {autoResearchBacklog.opportunity_summary.requiresHumanGate} gated
                    </span>
                  )}
                >
                  {filteredAutoResearchOpportunities.length ? (
                    <div className="grid gap-3 xl:grid-cols-2">
                      {filteredAutoResearchOpportunities.slice(0, 6).map((opportunity) => (
                        <AutoResearchOpportunityCard
                          key={opportunity.id}
                          opportunity={opportunity}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-md border border-amber-500/20 bg-background/35 px-3 py-5 text-center text-sm text-amber-100/75">
                      No ranked content opportunities match the current search.
                    </div>
                  )}
                </CollapsiblePanel>

                <CollapsiblePanel
                  title="Recommended next moves"
                  panelKey="autoResearchTakeaways"
                  expanded={Boolean(expandedPanels.autoResearchTakeaways)}
                  onToggle={togglePanel}
                  className="border-blue-500/25 bg-blue-500/10"
                  icon={<Info className="h-4 w-4 text-blue-100" />}
                  rightSlot={(
                    <span className="rounded-full border border-blue-400/35 bg-background/35 px-2.5 py-1 text-[0.68rem] font-semibold text-blue-100">
                      {autoResearchTakeaways.length} moves
                    </span>
                  )}
                >
                  {autoResearchTakeaways.length ? (
                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-5">
                      {autoResearchTakeaways.map((takeaway) => (
                        <div key={`${takeaway.label}-${takeaway.title}`} className="min-w-0 rounded-md border border-blue-500/20 bg-background/35 p-2">
                          <p className="text-[0.65rem] font-semibold uppercase tracking-wide text-blue-100/70">{takeaway.label}</p>
                          <p className="mt-1 break-words text-xs font-semibold text-blue-50">{takeaway.title}</p>
                          <p className="mt-1 text-[0.68rem] leading-5 text-blue-100/75">{takeaway.detail}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-md border border-blue-500/20 bg-background/35 px-3 py-5 text-center text-sm text-blue-100/75">
                      No recommended next moves are available for the current filter.
                    </div>
                  )}
                </CollapsiblePanel>

                <CollapsiblePanel
                  title="Diagnostics and external-action state"
                  panelKey="autoResearchDiagnostics"
                  expanded={Boolean(expandedPanels.autoResearchDiagnostics)}
                  onToggle={togglePanel}
                  className="border-silicon-slate/70 bg-silicon-slate/20"
                  icon={<ShieldCheck className="h-4 w-4 text-emerald-100" />}
                  rightSlot={(
                    <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[0.68rem] font-semibold text-emerald-100">
                      Callable: {autoResearchBacklog.callable_external_actions.length}
                    </span>
                  )}
                >
                  <div className="grid gap-3 md:grid-cols-4">
                    <DigestMetric label="Backlog items" value={autoResearchBacklog.summary.total} />
                    <DigestMetric label="Internal handoff" value={autoResearchBacklog.summary.readyForInternalHandoff} />
                    <DigestMetric label="Blocked/manual" value={autoResearchBacklog.summary.blockedOrManual} tone="amber" />
                    <DigestMetric label="Callable actions" value={autoResearchBacklog.summary.callableExternalActions} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {Object.entries(autoResearchBacklog.side_effects).map(([action, enabled]) => (
                      <span
                        key={action}
                        className={`inline-flex rounded-full border px-2.5 py-1 text-xs ${enabled ? 'border-red-500/35 bg-red-500/10 text-red-100' : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'}`}
                      >
                        {action.replace(/_/g, ' ')}: {enabled ? 'enabled' : 'locked'}
                      </span>
                    ))}
                    <button
                      type="button"
                      disabled
                      className="inline-flex rounded-full border border-silicon-slate/70 px-2.5 py-1 text-xs text-muted-foreground disabled:cursor-not-allowed disabled:opacity-70"
                    >
                      Callable external actions: {autoResearchBacklog.callable_external_actions.length}
                    </button>
                  </div>
                </CollapsiblePanel>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-4 py-10 text-center text-sm text-muted-foreground">
              No AutoResearch backlog projection loaded.
            </div>
          )}
          {autoResearchFeedbackNotice ? (
            <p className="mt-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100">
              {autoResearchFeedbackNotice}
            </p>
          ) : null}
        </section>
        ) : null}

        {activeSection === 'evidence' ? (
        <section className="agent-ops-card mb-6 rounded-lg border p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-lg font-semibold">Free-first evidence layer</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Codex/browser review and public manual evidence are the default research path. Paid scrapers are fallback tools only when a scoped source cannot be captured cheaply.
              </p>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-amber-500/35 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-100">
              <ShieldCheck className="h-3.5 w-3.5" />
              Paid scraper approval required
            </span>
          </div>
          <CollapsiblePanel
            title="Source options"
            panelKey="evidenceSources"
            expanded={expandedPanels.evidenceSources}
            onToggle={togglePanel}
            className="mt-4 border-silicon-slate/70 bg-silicon-slate/10"
            icon={<Database className="h-4 w-4 text-radiant-gold" />}
            tooltip="Free captured evidence is the default. Paid scrapers stay behind scoped cost approval."
          >
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <ActorCard title="Default" actor="Recorded public evidence from Codex/browser review. Cost: $0." />
            <ActorCard title="YouTube fallback" actor="pintostudio/youtube-transcript-scraper only after cost approval" />
            <ActorCard title="YouTube data fallback" actor="streamers/youtube-scraper only after cost approval" />
            <ActorCard title="Instagram/TikTok fallback" actor="apify/instagram-scraper or clockworks/tiktok-scraper only after cost approval" />
          </div>
          </CollapsiblePanel>
          <CollapsiblePanel
            title="Add recorded public evidence"
            panelKey="evidenceForm"
            expanded={expandedPanels.evidenceForm}
            onToggle={togglePanel}
            className="mt-4 border-silicon-slate/70 bg-silicon-slate/20"
            icon={<FileSearch className="h-4 w-4 text-blue-200" />}
            tooltip="Free review packet. No scraper, generation, upload, schedule, or publish action."
            rightSlot={evidenceNotice ? (
              <span className="inline-flex w-fit rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
                {evidenceNotice}
              </span>
            ) : null}
          >
          <form onSubmit={submitRecordedEvidence}>
            <div className="grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_12rem]">
              <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Source URL
                <input
                  required
                  type="url"
                  value={evidenceForm.source_url}
                  onChange={(event) => setEvidenceForm((current) => ({ ...current, source_url: event.target.value }))}
                  placeholder="https://youtube.com/watch?v=..."
                  className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                />
              </label>
              <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Platform
                <select
                  value={evidenceForm.platform}
                  onChange={(event) => setEvidenceForm((current) => ({ ...current, platform: event.target.value }))}
                  className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                >
                  <option value="youtube">YouTube</option>
                  <option value="youtube_shorts">YouTube Shorts</option>
                  <option value="instagram">Instagram</option>
                  <option value="instagram_reels">Instagram Reels</option>
                  <option value="tiktok">TikTok</option>
                  <option value="x">X</option>
                  <option value="linkedin">LinkedIn</option>
                  <option value="other">Other</option>
                </select>
              </label>
            </div>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <EvidenceInput label="Title" value={evidenceForm.title} onChange={(value) => setEvidenceForm((current) => ({ ...current, title: value }))} />
              <EvidenceInput label="Creator" value={evidenceForm.creator_name} onChange={(value) => setEvidenceForm((current) => ({ ...current, creator_name: value }))} />
              <EvidenceInput label="Handle" value={evidenceForm.creator_handle} onChange={(value) => setEvidenceForm((current) => ({ ...current, creator_handle: value }))} />
              <EvidenceInput label="Thumbnail URL" value={evidenceForm.thumbnail_url} onChange={(value) => setEvidenceForm((current) => ({ ...current, thumbnail_url: value }))} />
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-4">
              <EvidenceInput label="Views" type="number" value={evidenceForm.views} onChange={(value) => setEvidenceForm((current) => ({ ...current, views: value }))} />
              <EvidenceInput label="Likes" type="number" value={evidenceForm.likes} onChange={(value) => setEvidenceForm((current) => ({ ...current, likes: value }))} />
              <EvidenceInput label="Comments" type="number" value={evidenceForm.comments} onChange={(value) => setEvidenceForm((current) => ({ ...current, comments: value }))} />
              <EvidenceInput label="Followers" type="number" value={evidenceForm.follower_count} onChange={(value) => setEvidenceForm((current) => ({ ...current, follower_count: value }))} />
            </div>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <EvidenceTextarea label="Hook or first 30 seconds" value={evidenceForm.hook_transcript} onChange={(value) => setEvidenceForm((current) => ({ ...current, hook_transcript: value }))} />
              <EvidenceTextarea label="Notes" value={evidenceForm.retrieval_notes} onChange={(value) => setEvidenceForm((current) => ({ ...current, retrieval_notes: value }))} />
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={submittingEvidence}
                className="agent-ops-button-primary disabled:opacity-60"
              >
                <FileSearch size={16} />
                {submittingEvidence ? 'Storing...' : 'Store Evidence Packet'}
              </button>
            </div>
          </form>
          </CollapsiblePanel>
        </section>
        ) : null}

        {activeSection === 'research' || activeSection === 'insights' ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,0.45fr)]">
          {activeSection === 'research' ? (
          <section className="agent-ops-card rounded-lg border p-4">
            <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Public creator research</h2>
                <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                  <span>Evidence packets and reusable patterns.</span>
                  <InfoTooltip label="Preserves source transparency without copying creator scripts, titles, thumbnails, or visual identity." />
                </div>
              </div>
            </div>
            {loading ? (
              <div className="py-12 text-center text-sm text-muted-foreground">Loading research packets...</div>
            ) : packets.length ? (
              <div className="space-y-4">
                <YouTubeDescriptionLibrary
                  researchPackets={packets}
                  initialTopic={descriptionLibraryTopic}
                  generatedAt={descriptionLibraryGeneratedAt}
                />
                {(
                  <CollapsiblePanel
                    title="Link research patterns"
                    panelKey="patternLink"
                    expanded={expandedPanels.patternLink}
                    onToggle={togglePanel}
                    className="border-radiant-gold/35 bg-radiant-gold/10"
                    icon={<CheckCircle2 className="h-4 w-4 text-radiant-gold" />}
                    tooltip="Adds the reusable pattern to the central backlog item. No draft, media, upload, schedule, or publish action runs."
                    rightSlot={linkNotice ? (
                      <span className="inline-flex w-fit rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
                        {linkNotice}
                      </span>
                    ) : null}
                  >
                  <label className="mb-3 block text-sm">Evidence target
                    <select value={bindingTarget} onChange={e => setBindingTarget(e.target.value)} className={CONTENT_INTELLIGENCE_FIELD_CLASS}>
                      <option value="campaign">Campaign handoffs</option>
                      <option value="social">Shaka social insights</option>
                    </select>
                  </label>
                  {bindingTarget === 'campaign' ? <CampaignResearchBinding packets={packets} calendarItems={calendarItems} authedFetch={authedFetch} onLinked={() => load(true)} /> : <form onSubmit={linkResearchPattern}>
                    <div className="grid gap-3 lg:grid-cols-2">
                      <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Research packet
                        <select
                          value={selectedPacketId}
                          onChange={(event) => setSelectedPacketId(event.target.value)}
                          className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                        >
                          {packets.map((packet) => (
                            <option key={packet.id} value={packet.id}>
                              {(packet.title ?? packet.creator_name ?? packet.source_url).slice(0, 90)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Shaka insight
                        <select
                          value={selectedInsightId}
                          onChange={(event) => setSelectedInsightId(event.target.value)}
                          className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                        >
                          {insights.map((item) => (
                            <option key={item.id} value={item.id}>
                              {insightFor(item).title.slice(0, 90)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="mt-3 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Decision note
                      <textarea
                        value={linkDecisionNote}
                        onChange={(event) => setLinkDecisionNote(event.target.value)}
                        rows={2}
                        placeholder="Why this source pattern is safe and useful for this insight."
                        className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                      />
                    </label>
                    <div className="mt-3 flex justify-end">
                      <button
                        type="submit"
                        disabled={linkingPattern}
                        className="agent-ops-button-primary disabled:opacity-60"
                      >
                        <CheckCircle2 size={16} />
                        {linkingPattern ? 'Linking...' : 'Link Pattern'}
                      </button>
                    </div>
                  </form>}
                  </CollapsiblePanel>
                )}
                <label className="block text-xs font-semibold text-muted-foreground">
                  Review status (up to 50 loaded packets)
                  <select value={researchReviewFilter} onChange={event => setResearchReviewFilter(event.target.value)} className={CONTENT_INTELLIGENCE_FIELD_CLASS}>
                    <option value="">All review states</option>
                    <option value="review_ready">Awaiting review</option>
                    <option value="approved">Approved</option>
                    <option value="rejected">Rejected</option>
                    <option value="archived">Archived</option>
                  </select>
                </label>
                <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_12rem_14rem]">
                  <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Search
                    <span className={CONTENT_INTELLIGENCE_SEARCH_SHELL_CLASS}>
                      <Search className="h-4 w-4 text-muted-foreground" />
                      <input
                        type="search"
                        value={researchSearch}
                        onChange={(event) => setResearchSearch(event.target.value)}
                        placeholder="Title, creator, source, hook..."
                        className={CONTENT_INTELLIGENCE_SEARCH_INPUT_CLASS}
                      />
                    </span>
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Platform
                    <select
                      value={researchPlatformFilter}
                      onChange={(event) => setResearchPlatformFilter(event.target.value)}
                      className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                    >
                      <option value="">All platforms</option>
                      {researchPlatforms.map((platform) => (
                        <option key={platform} value={platform}>{platform.replace(/_/g, ' ')}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Pattern
                    <select
                      value={researchPatternFilter}
                      onChange={(event) => setResearchPatternFilter(event.target.value)}
                      className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                    >
                      <option value="">All pattern states</option>
                      {researchPatternStatuses.map((status) => (
                        <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="overflow-hidden rounded-lg border border-silicon-slate/70 sm:overflow-x-auto">
                  <table className="block w-full max-w-full table-fixed border-collapse divide-y divide-silicon-slate/70 text-sm sm:table">
                    <thead className="hidden bg-silicon-slate/35 text-xs uppercase tracking-wide text-muted-foreground sm:table-header-group">
                      <tr>
                        <th scope="col" className="w-1/2 px-3 py-2 text-left">
                          <SortButton active={researchSort === 'title'} direction={researchSortDirection} onClick={() => {
                            setResearchSort('title')
                            setResearchSortDirection(researchSort === 'title' && researchSortDirection === 'asc' ? 'desc' : 'asc')
                          }}>
                            Source
                          </SortButton>
                        </th>
                        <th scope="col" className="w-[13%] overflow-hidden px-2 py-2 text-left">Platform</th>
                        <th scope="col" className="w-[10%] px-3 py-2 text-right">
                          <SortButton active={researchSort === 'score'} direction={researchSortDirection} onClick={() => {
                            setResearchSort('score')
                            setResearchSortDirection(researchSort === 'score' && researchSortDirection === 'desc' ? 'asc' : 'desc')
                          }}>
                            Outlier
                          </SortButton>
                        </th>
                        <th scope="col" className="w-[15%] px-3 py-2 text-left">Pattern</th>
                        <th scope="col" className="w-[12%] overflow-hidden px-2 py-2 text-right">
                          <SortButton active={researchSort === 'retrieved'} direction={researchSortDirection} onClick={() => {
                            setResearchSort('retrieved')
                            setResearchSortDirection(researchSort === 'retrieved' && researchSortDirection === 'desc' ? 'asc' : 'desc')
                          }}>
                            Retrieved
                          </SortButton>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="block divide-y divide-silicon-slate/60 bg-background/20 sm:table-row-group">
                      {pagedResearchPackets.map((packet) => (
                        <Fragment key={packet.id}>
                        <tr
                          ref={(element) => { researchPacketRefs.current[packet.id] = element }}
                          id={`research-packet-${packet.id}`}
                          tabIndex={focusedResearchPacketId === packet.id ? -1 : undefined}
                          className={`block min-w-0 align-top sm:table-row ${focusedResearchPacketId === packet.id ? 'outline outline-2 outline-offset-[-2px] outline-amber-400/80' : ''}`}
                        >
                          <td className="block w-full min-w-0 overflow-hidden break-words px-3 py-3 sm:table-cell sm:max-w-md">
                            <a href={packet.source_url} target="_blank" rel="noreferrer" className="block break-words font-semibold text-blue-100 hover:text-blue-50">
                              {packet.title ?? packet.caption ?? packet.source_url}
                            </a>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {packet.creator_name ?? packet.creator_handle ?? 'Creator unknown'}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-2 sm:hidden">
                              <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs text-blue-100">
                                {platformIcon(packet.platform)}
                                {packet.platform.replace(/_/g, ' ')}
                              </span>
                              <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-xs text-muted-foreground">
                                {packet.pattern_status.replace(/_/g, ' ')}
                              </span>
                              <span className="text-xs font-semibold text-radiant-gold">Outlier {Math.round(Number(packet.outlier_score))}</span>
                              <span className="text-xs text-muted-foreground">{new Date(packet.retrieved_at).toLocaleDateString()}</span>
                            </div>
                            {packet.hook_transcript ? (
                              <p className="mt-1 line-clamp-2 break-words text-xs leading-5 text-muted-foreground" title={packet.hook_transcript}>
                                Hook: {packet.hook_transcript}
                              </p>
                            ) : null}
                          </td>
                          <td className="hidden overflow-hidden px-2 py-3 sm:table-cell">
                            <span className="inline-flex max-w-full items-center gap-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs text-blue-100">
                              {platformIcon(packet.platform)}
                              {packet.platform.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="hidden px-3 py-3 text-right font-semibold text-radiant-gold sm:table-cell">
                            {Math.round(Number(packet.outlier_score))}
                          </td>
                          <td className="hidden px-3 py-3 sm:table-cell">
                            <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-xs text-muted-foreground">
                              {packet.pattern_status.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="hidden overflow-hidden px-2 py-3 text-right text-xs text-muted-foreground sm:table-cell">
                            {new Date(packet.retrieved_at).toLocaleDateString()}
                          </td>
                        </tr>
                        <tr className="block w-full sm:table-row">
                          <td colSpan={5} className="block w-full px-3 pb-3 sm:table-cell">
                            <ResearchPacketReview packet={packet} onRequestSlackReview={async review => {
                              const response = await authedFetch(`/api/admin/social-content/intelligence/research-packets/${packet.id}/repair-slack-request`, {
                                method: 'POST', body: JSON.stringify({ packet_version: review.binding.packetVersion,
                                  binding_hash: review.binding.bindingHash }),
                              })
                              const body = await response.json()
                              if (!response.ok) throw new Error(body.error || 'Slack delivery is unconfirmed; inspect the request receipt before retrying.')
                              return body.status === 'sent' ? 'Exact review card delivered to the configured Slack channel.'
                                : body.status === 'already_requested' ? 'A request for this exact packet version is already recorded. No duplicate card was sent.'
                                  : `Slack review status: ${body.status}. Inspect the receipt before retrying.`
                            }} onLoadRepairReview={async () => {
                              const response = await authedFetch(`/api/admin/social-content/intelligence/research-packets/${packet.id}/repair-decision`)
                              const body = await response.json()
                              if (!response.ok) throw new Error(body.error || 'Evidence repair review unavailable.')
                              return body as EvidenceRepairReview
                            }} onRepairDecision={async (decision, reason, review) => {
                              const response = await authedFetch(`/api/admin/social-content/intelligence/research-packets/${packet.id}/repair-decision`, {
                                method: 'POST', body: JSON.stringify({ decision, reason,
                                  packet_version: review.binding.packetVersion, binding_hash: review.binding.bindingHash }),
                              })
                              const body = await response.json()
                              if (!response.ok) throw new Error(body.error || 'Evidence repair decision was not confirmed.')
                              const status = decision === 'approve' ? 'human_qa_approved' : decision === 'reject' ? 'human_qa_rejected' : 'revision_requested'
                              setPackets(current => current.map(item => item.id === packet.id ? {
                                ...item, actor_metadata: { ...item.actor_metadata,
                                  evidence_repair_candidate: { ...(item.actor_metadata?.evidence_repair_candidate as Record<string, unknown> ?? {}), candidate_status: status },
                                },
                              } : item))
                            }} onReview={async (decision, note, signalReview) => {
                              const response = await authedFetch(`/api/admin/social-content/intelligence/research-packets/${packet.id}/review`, {
                                method: 'POST',
                                body: JSON.stringify({ decision, note, updated_at: packet.updated_at,
                                  ...(signalReview ? { signal_review: signalReview } : {}) }),
                              })
                              const body = await response.json()
                              if (!response.ok) throw new Error(body.error || 'Unable to save review.')
                              setPackets(current => current.map(item => item.id === packet.id ? body.packet : item))
                            }} onSaveEvidence={async evidence => {
                              const response = await authedFetch(`/api/admin/social-content/intelligence/research-packets/${packet.id}/review`, {
                                method: 'PATCH',
                                body: JSON.stringify({ evidence, updated_at: packet.updated_at }),
                              })
                              const body = await response.json()
                              if (!response.ok) throw new Error(body.error || 'Unable to save practitioner evidence.')
                              setPackets(current => current.map(item => item.id === packet.id ? body.packet : item))
                            }} />
                            <ChannelExperimentReview packetId={packet.id} defaultOpen={focusedResearchPacketId === packet.id} />
                          </td>
                        </tr>
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredResearchPackets.length ? (
                  <Pagination
                    page={researchPage}
                    totalPages={researchTotalPages}
                    total={filteredResearchPackets.length}
                    pageSize={TABLE_PAGE_SIZE}
                    onPageChange={setResearchPage}
                  />
                ) : (
                  <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-4 py-8 text-center text-sm text-muted-foreground">
                    No research packets match the current filters.
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-4 py-12 text-center text-sm text-muted-foreground">
                No research packets have been stored yet. Store free recorded public evidence first; use paid scrapers only after explicit approval.
              </div>
            )}
          </section>
          ) : null}

          {activeSection === 'insights' ? (
          <section className="agent-ops-card rounded-lg border p-4">
            <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Shaka insight backlog</h2>
                <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                  <span>Central Agentic Dashboard work items.</span>
                  <InfoTooltip label="Social Content pages filter this same backlog instead of creating a separate queue." />
                </div>
              </div>
            </div>
            <div className="space-y-4">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_12rem]">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Search
                  <span className={CONTENT_INTELLIGENCE_SEARCH_SHELL_CLASS}>
                    <Search className="h-4 w-4 text-muted-foreground" />
                    <input
                      type="search"
                      value={insightSearch}
                      onChange={(event) => setInsightSearch(event.target.value)}
                      placeholder="Title, triggering event, why now..."
                      className={CONTENT_INTELLIGENCE_SEARCH_INPUT_CLASS}
                    />
                  </span>
                </label>
                <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Status
                  <select
                    value={insightStatusFilter}
                    onChange={(event) => setInsightStatusFilter(event.target.value)}
                    className={CONTENT_INTELLIGENCE_FIELD_CLASS}
                  >
                    <option value="">All states</option>
                    {insightStatuses.map((status) => (
                      <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                </label>
              </div>
              {reviewDraftNotice ? (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
                  {reviewDraftNotice}
                </div>
              ) : null}
              {linkNotice ? (
                <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
                  {linkNotice}
                </div>
              ) : null}
              {insights.length ? (
                <>
                  <div className="overflow-x-auto rounded-lg border border-silicon-slate/70">
                    <table className="min-w-full divide-y divide-silicon-slate/70 text-sm">
                      <thead className="bg-silicon-slate/35 text-xs uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th scope="col" className="px-3 py-2 text-left">
                            <SortButton active={insightSort === 'title'} direction={insightSortDirection} onClick={() => {
                              setInsightSort('title')
                              setInsightSortDirection(insightSort === 'title' && insightSortDirection === 'asc' ? 'desc' : 'asc')
                            }}>
                              Insight
                            </SortButton>
                          </th>
                          <th scope="col" className="px-3 py-2 text-left">Status</th>
                          <th scope="col" className="px-3 py-2 text-left">Channel review</th>
                          <th scope="col" className="px-3 py-2 text-right">
                            <SortButton active={insightSort === 'priority'} direction={insightSortDirection} onClick={() => {
                              setInsightSort('priority')
                              setInsightSortDirection(insightSort === 'priority' && insightSortDirection === 'desc' ? 'asc' : 'desc')
                            }}>
                              Priority
                            </SortButton>
                          </th>
                          <th scope="col" className="px-3 py-2 text-right">
                            <SortButton active={insightSort === 'updated'} direction={insightSortDirection} onClick={() => {
                              setInsightSort('updated')
                              setInsightSortDirection(insightSort === 'updated' && insightSortDirection === 'desc' ? 'asc' : 'desc')
                            }}>
                              Updated
                            </SortButton>
                          </th>
                          <th scope="col" className="px-3 py-2 text-right">Next step</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-silicon-slate/60 bg-background/20">
                        {pagedInsights.map((item) => {
                          const insight = insightFor(item)
                          const linkedinStatus = channelLaneStatus(item, 'linkedin')
                          const youtubeStatus = channelLaneStatus(item, 'youtube')
                          const youtubeShortsStatus = channelLaneStatus(item, 'youtube_shorts')
                          const instagramStatus = channelLaneStatus(item, 'instagram_reels')
                          const tiktokStatus = channelLaneStatus(item, 'tiktok')
                          const hasReviewDrafts = hasPrimaryChannelReviewDrafts(item)
                          const hasApprovedResearch = hasApprovedResearchPatterns(item)
                          const suggestedPacketIds = suggestedResearchPacketIds(item)
                          const isPreparingReview = preparingReviewInsightId === item.id
                          const isLinkingSuggested = linkingSuggestedInsightId === item.id
                          return (
                            <tr key={item.id} className="align-top">
                              <td className="max-w-xl px-3 py-3">
                                <Link href={`/admin/agents/social-insights/${item.id}`} className="font-semibold text-blue-100 hover:text-blue-50">
                                  {insight.title}
                                </Link>
                                {insight.triggeringEvent ? (
                                  <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                                    {insight.triggeringEvent}
                                  </p>
                                ) : null}
                                {insight.whyVambahCanSpeak ? (
                                  <p className="mt-1 line-clamp-1 text-xs text-muted-foreground" title={insight.whyVambahCanSpeak}>
                                    Why now: {insight.whyVambahCanSpeak}
                                  </p>
                                ) : null}
                              </td>
                              <td className="px-3 py-3">
                                <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs text-blue-100">
                                  {item.status.replace(/_/g, ' ')}
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <div className="flex flex-col gap-1.5">
                                  <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-xs ${channelReviewPillClass(linkedinStatus)}`}>
                                    LinkedIn: {linkedinStatus.replace(/_/g, ' ')}
                                  </span>
                                  <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-xs ${channelReviewPillClass(youtubeStatus)}`}>
                                    YouTube: {youtubeStatus.replace(/_/g, ' ')}
                                  </span>
                                  <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-xs ${channelReviewPillClass(youtubeShortsStatus)}`}>
                                    Shorts: {youtubeShortsStatus.replace(/_/g, ' ')}
                                  </span>
                                  <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-xs ${channelReviewPillClass(instagramStatus)}`}>
                                    Instagram: {instagramStatus.replace(/_/g, ' ')}
                                  </span>
                                  <span className={`inline-flex w-fit rounded-full border px-2 py-0.5 text-xs ${channelReviewPillClass(tiktokStatus)}`}>
                                    TikTok: {tiktokStatus.replace(/_/g, ' ')}
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right text-xs font-semibold text-radiant-gold">
                                {item.priority.replace(/_/g, ' ')}
                              </td>
                              <td className="px-3 py-3 text-right text-xs text-muted-foreground">
                                {item.updated_at ? new Date(item.updated_at).toLocaleDateString() : 'Unknown'}
                              </td>
                              <td className="px-3 py-3 text-right">
                                <div className="flex flex-col items-end gap-2">
                                  {!hasApprovedResearch && suggestedPacketIds.length ? (
                                    <button
                                      type="button"
                                      onClick={() => linkSuggestedResearchPattern(item)}
                                      disabled={isLinkingSuggested}
                                      className="inline-flex items-center justify-center gap-2 rounded-lg border border-radiant-gold/45 bg-radiant-gold/10 px-3 py-1.5 text-xs font-semibold text-radiant-gold transition hover:bg-radiant-gold/15 disabled:opacity-60"
                                    >
                                      <CheckCircle2 size={14} />
                                      {isLinkingSuggested ? 'Linking...' : 'Link Suggested Research'}
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => prepareChannelReviewDrafts(item.id)}
                                    disabled={isPreparingReview || !hasApprovedResearch}
                                    title={hasApprovedResearch ? undefined : 'Link an approved research pattern before preparing review drafts.'}
                                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-500/45 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-100 transition hover:bg-blue-500/15 disabled:opacity-60"
                                  >
                                    <FileText size={14} />
                                    {isPreparingReview ? 'Preparing...' : hasReviewDrafts ? 'Refresh Review Drafts' : 'Prepare Review Drafts'}
                                  </button>
                                  {hasReviewDrafts ? (
                                    <Link href={`/admin/agents/social-insights/${item.id}`} className="text-xs text-blue-200 hover:text-blue-100">
                                      Open human review
                                    </Link>
                                  ) : !hasApprovedResearch ? (
                                    <span className="text-[0.68rem] text-muted-foreground">Research link required</span>
                                  ) : (
                                    <span className="text-[0.68rem] text-muted-foreground">No publish action</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {filteredInsights.length ? (
                    <Pagination
                      page={insightPage}
                      totalPages={insightTotalPages}
                      total={filteredInsights.length}
                      pageSize={TABLE_PAGE_SIZE}
                      onPageChange={setInsightPage}
                    />
                  ) : (
                    <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-4 py-8 text-center text-sm text-muted-foreground">
                      No Shaka insight items match the current filters.
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-4 py-10 text-center text-sm text-muted-foreground">
                  No Shaka insight work items found.
                </div>
              )}
            </div>
          </section>
          ) : null}
        </div>
        ) : null}
      </div>
    </div>
  )
}

function SectionTabs({
  activeSection,
  onChange,
  counts,
}: {
  activeSection: IntelligenceSection
  onChange: (section: IntelligenceSection) => void
  counts: Record<IntelligenceSection, number | string>
}) {
  return (
    <nav aria-label="Content intelligence sections" className="mb-4 min-w-0 rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 p-2 sm:mb-6">
      <div className="grid min-w-0 grid-cols-3 gap-1.5 sm:gap-2 md:grid-cols-3 xl:grid-cols-6">
        {SECTION_TABS.map((section) => {
          const isActive = section.key === activeSection
          return (
            <button
              key={section.key}
              type="button"
              onClick={() => onChange(section.key)}
              aria-pressed={isActive}
              title={section.description}
              className={`flex min-h-14 min-w-0 items-center justify-between gap-1.5 rounded-md border px-2 py-1.5 text-left transition sm:min-h-16 sm:gap-3 sm:px-3 sm:py-2 ${
                isActive
                  ? 'border-radiant-gold/55 bg-radiant-gold/15 text-radiant-gold'
                  : 'border-silicon-slate/60 bg-background/30 text-muted-foreground hover:border-white/30 hover:text-foreground'
              }`}
            >
              <span className="min-w-0">
                <span className="block text-[0.72rem] font-semibold leading-4 sm:text-sm">{section.label}</span>
                <span className="mt-0.5 hidden text-[0.68rem] leading-4 opacity-80 sm:block">{section.description}</span>
              </span>
              <span className="shrink-0 rounded-full border border-current/30 px-1.5 py-0.5 text-[0.68rem] font-semibold sm:px-2 sm:text-xs">
                {counts[section.key]}
              </span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}

function gateTone(state: string) {
  if (state === 'approved') return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
  if (state === 'blocked') return 'border-red-500/35 bg-red-500/10 text-red-100'
  if (state === 'manual_review') return 'border-blue-500/35 bg-blue-500/10 text-blue-100'
  return 'border-amber-500/35 bg-amber-500/10 text-amber-100'
}

function opportunityPriorityTone(priority: AutoResearchContentOpportunity['priority']) {
  if (priority === 'high') return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
  if (priority === 'medium') return 'border-amber-500/35 bg-amber-500/10 text-amber-100'
  return 'border-silicon-slate/70 bg-silicon-slate/30 text-muted-foreground'
}

function operatorActionTone(tone: AutoResearchOperatorAction['tone']) {
  if (tone === 'emerald') return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
  if (tone === 'amber') return 'border-amber-500/35 bg-amber-500/10 text-amber-100'
  if (tone === 'blue') return 'border-blue-500/35 bg-blue-500/10 text-blue-100'
  return 'border-silicon-slate/70 bg-silicon-slate/30 text-muted-foreground'
}

function AutoResearchOperatorActionQueue({
  actions,
  maxVisible = 2,
}: {
  actions: AutoResearchOperatorAction[]
  maxVisible?: number
}) {
  const visibleActions = actions.slice(0, maxVisible)
  const hiddenCount = Math.max(0, actions.length - visibleActions.length)
  return (
    <section className="rounded-lg border border-radiant-gold/30 bg-radiant-gold/10 p-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-radiant-gold/80">Operator action queue</p>
          <h3 className="text-sm font-semibold text-radiant-gold">What needs a decision next</h3>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-amber-100/75">
            Use this as the top-level readout before drilling into the backlog cards. It points to the existing content or work-item record and keeps feedback, approval, and signal-waiting separate.
          </p>
        </div>
        <span className="w-fit shrink-0 rounded-full border border-radiant-gold/40 bg-background/35 px-2.5 py-1 text-[0.68rem] font-semibold text-radiant-gold">
          {actions.length} visible
        </span>
      </div>

      {visibleActions.length ? (
        <div className="mt-3 grid gap-2 xl:grid-cols-2">
          {visibleActions.map((action) => (
            <article key={action.id} className="rounded-md border border-radiant-gold/20 bg-background/35 p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-amber-50">{action.title}</p>
                  <p className="mt-1 text-[0.68rem] leading-5 text-amber-100/70">
                    Channels: {action.channelLabel}
                  </p>
                  <p className="mt-1 break-words text-[0.68rem] leading-5 text-amber-100/70">
                    Release: {action.releaseLabel}
                  </p>
                </div>
                <span className={`w-fit shrink-0 rounded-full border px-2 py-0.5 text-[0.62rem] font-semibold ${operatorActionTone(action.tone)}`}>
                  {action.badge}
                </span>
              </div>
              <p className="mt-3 text-xs font-semibold leading-5 text-amber-50">{action.nextAction}</p>
              <p className="mt-1 text-[0.68rem] leading-5 text-amber-100/75">{action.detail}</p>
              <p className="mt-2 break-words rounded-md border border-silicon-slate/60 bg-silicon-slate/20 px-2 py-1.5 font-mono text-[0.65rem] leading-5 text-muted-foreground">
                Source: {action.sourceBasis}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {action.href ? (
                  <Link
                    href={action.href}
                    className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-radiant-gold/45 px-2.5 py-1 text-[0.68rem] font-semibold text-radiant-gold transition hover:border-radiant-gold hover:bg-radiant-gold/10"
                  >
                    {action.hrefLabel}
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                ) : (
                  <span className="inline-flex min-h-8 items-center rounded-md border border-silicon-slate/70 px-2.5 py-1 text-[0.68rem] font-semibold text-muted-foreground">
                    Link a release row first
                  </span>
                )}
                <span className="inline-flex min-h-8 items-center rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 text-[0.68rem] font-semibold text-emerald-100">
                  No external action
                </span>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="mt-3 rounded-md border border-dashed border-radiant-gold/30 bg-background/25 px-3 py-4 text-xs leading-5 text-amber-100/70">
          No AutoResearch actions are visible yet. Load the backlog projection or clear the current filters.
        </div>
      )}
      {hiddenCount > 0 ? (
        <p className="mt-2 text-[0.68rem] leading-5 text-amber-100/70">
          {hiddenCount} more action{hiddenCount === 1 ? '' : 's'} stay available in the paginated backlog list below.
        </p>
      ) : null}
    </section>
  )
}

function AutoResearchFeedbackFollowThroughPanel({
  handoffs,
  framed = true,
}: {
  handoffs: AutoResearchFeedbackHandoff[]
  framed?: boolean
}) {
  const visibleHandoffs = handoffs.slice(0, 3)
  return (
    <section className={framed ? 'rounded-lg border border-blue-500/30 bg-blue-500/10 p-3' : ''}>
      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-blue-100/70">Amina feedback loop</p>
          <h3 className="text-sm font-semibold text-blue-50">Feedback follow-through</h3>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-blue-100/75">
            Recorded commentary is routed back to the linked backlog item, the next AutoResearch pass, or both. This stays internal until a normal content gate authorizes the next action.
          </p>
        </div>
        <span className="w-fit shrink-0 rounded-full border border-blue-400/40 bg-background/35 px-2.5 py-1 text-[0.68rem] font-semibold text-blue-100">
          {handoffs.length} {handoffs.length === 1 ? 'handoff' : 'handoffs'}
        </span>
      </div>

      {visibleHandoffs.length > 0 ? (
        <div className="mt-3 grid gap-2">
          {visibleHandoffs.map((handoff) => (
            <article key={handoff.id} className="rounded-md border border-blue-400/25 bg-background/35 p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="break-words text-xs font-semibold text-blue-50">
                    {handoff.backlogItemTitle ?? handoff.backlogItemId}
                  </p>
                  <p className="mt-1 text-[0.68rem] leading-5 text-blue-100/70">
                    Work item: {handoff.workItemTitle}
                  </p>
                </div>
                <span className="w-fit shrink-0 rounded-full border border-radiant-gold/45 bg-radiant-gold/10 px-2 py-0.5 text-[0.62rem] font-semibold text-radiant-gold">
                  {formatAutoResearchFeedbackTarget(handoff.feedbackTarget)}
                </span>
              </div>
              <blockquote className="mt-2 rounded-md border border-silicon-slate/60 bg-silicon-slate/20 px-3 py-2 text-xs leading-5 text-foreground">
                {handoff.feedback}
              </blockquote>
              <dl className="mt-3 grid gap-2 text-[0.68rem] leading-5 text-blue-100/75 sm:grid-cols-3">
                <div>
                  <dt className="font-semibold uppercase tracking-wide text-blue-100/55">Current gate</dt>
                  <dd>{handoff.currentGate ? handoff.currentGate.replace(/_/g, ' ') : 'Not recorded'}</dd>
                </div>
                <div>
                  <dt className="font-semibold uppercase tracking-wide text-blue-100/55">Release row</dt>
                  <dd>
                    {handoff.releaseTitle ?? 'No release row'}
                    {handoff.releaseScheduledFor ? ` · ${formatCalendarDate(handoff.releaseScheduledFor)}` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="font-semibold uppercase tracking-wide text-blue-100/55">Recorded</dt>
                  <dd>{handoff.createdAt ? formatCalendarDate(handoff.createdAt) : 'Recorded'}</dd>
                </div>
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href={`/admin/agents/social-insights/${handoff.workItemId}`}
                  className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-md border border-blue-400/35 px-2.5 py-1 text-[0.68rem] font-semibold text-blue-100 transition hover:border-blue-300 hover:bg-blue-400/10"
                >
                  Open work item
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="mt-3 rounded-md border border-dashed border-blue-400/30 bg-background/25 px-3 py-4 text-xs leading-5 text-blue-100/70">
          No operator feedback handoffs recorded yet. Use a backlog row&apos;s Operator action panel to tell Amina whether to revise the current item, carry the learning into the next pass, or do both.
        </div>
      )}
    </section>
  )
}

function AutoResearchOpportunityCard({
  opportunity,
}: {
  opportunity: AutoResearchContentOpportunity
}) {
  return (
    <article className="min-w-0 rounded-md border border-amber-500/20 bg-background/35 p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="break-words text-sm font-semibold text-amber-50">{opportunity.title}</p>
          <p className="mt-1 text-[0.68rem] leading-5 text-amber-100/75">
            {formatAutoResearchLabel(opportunity.channel)} · {formatAutoResearchLabel(opportunity.recommendedFormat)}
            {opportunity.campaign.phase ? ` · ${CAMPAIGN_PHASE_LABELS[opportunity.campaign.phase]}` : ''}
          </p>
        </div>
        <span className={`w-fit shrink-0 rounded-full border px-2.5 py-1 text-[0.68rem] font-semibold ${opportunityPriorityTone(opportunity.priority)}`}>
          {opportunity.priority} priority
        </span>
      </div>

      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-[0.62rem] font-semibold uppercase tracking-wide text-amber-100/65">Target-avatar fit</dt>
          <dd className="mt-1 text-[0.68rem] leading-5 text-amber-50">{opportunity.targetAvatarFit}</dd>
        </div>
        <div>
          <dt className="text-[0.62rem] font-semibold uppercase tracking-wide text-amber-100/65">Required gate</dt>
          <dd className="mt-1 text-[0.68rem] leading-5 text-amber-50">
            {formatAutoResearchGate(opportunity.requiredGate)}
          </dd>
        </div>
        <div>
          <dt className="text-[0.62rem] font-semibold uppercase tracking-wide text-amber-100/65">Next content move</dt>
          <dd className="mt-1 text-[0.68rem] leading-5 text-amber-50">{opportunity.nextContentMove}</dd>
        </div>
        <div>
          <dt className="text-[0.62rem] font-semibold uppercase tracking-wide text-amber-100/65">Measurement hypothesis</dt>
          <dd className="mt-1 text-[0.68rem] leading-5 text-amber-50">{opportunity.measurementHypothesis}</dd>
        </div>
      </dl>

      <div className="mt-3 rounded-md border border-amber-500/20 bg-silicon-slate/20 p-2">
        <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-amber-100/65">Evidence boundary</p>
        <p className="mt-1 text-[0.68rem] leading-5 text-amber-100/75">{opportunity.evidenceBasis}</p>
        <p className="mt-1 text-[0.68rem] leading-5 text-amber-100/65">{opportunity.sourceDistanceBoundary}</p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-[0.62rem] text-muted-foreground">
          Improvement: {formatAutoResearchLabel(opportunity.recommendedImprovement)}
        </span>
        <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[0.62rem] font-semibold text-emerald-100">
          No external action
        </span>
      </div>
    </article>
  )
}

function AutoResearchBacklogCard({
  item,
  releaseLinks,
  feedbackNote,
  feedbackTarget,
  feedbackSubmitting,
  onFeedbackNoteChange,
  onFeedbackTargetChange,
  onSubmitFeedback,
  activationSubmitting,
  onActivate,
}: {
  item: AutoResearchAdminProjection
  releaseLinks: AutoResearchReleaseLink[]
  feedbackNote: string
  feedbackTarget: AutoResearchFeedbackTarget
  feedbackSubmitting: boolean
  onFeedbackNoteChange: (value: string) => void
  onFeedbackTargetChange: (value: AutoResearchFeedbackTarget) => void
  onSubmitFeedback: (event: FormEvent<HTMLFormElement>) => void
  activationSubmitting: boolean
  onActivate: () => void
}) {
  const gates = Object.values(item.gates)
  const bestVariant = bestAutoResearchVariant(item)
  const primaryRelease = primaryAutoResearchReleaseLink(releaseLinks)
  const feedbackWorkItemId = primaryRelease?.workItemId ?? null
  const sourceReferences = item.sourceReferences ?? []
  const primarySourceReference = sourceReferences[0] ?? null
  const firstSourcePacket = item.sourcePacketPaths[0] ?? null
  const firstGateState = item.firstBlockedOrPendingGate
    ? item.gates[item.firstBlockedOrPendingGate]?.state ?? 'pending'
    : 'approved'
  const nextGateLabel = formatAutoResearchGate(item.firstBlockedOrPendingGate)
  const connectedContentHref = primaryRelease?.socialContentId ? `/admin/social-content/${primaryRelease.socialContentId}` : null
  return (
    <article className="rounded-lg border border-silicon-slate/70 bg-background/45 p-3 sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="mb-1 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">Generated backlog item</p>
          <p className="break-words text-sm font-semibold">{item.title}</p>
          <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{item.targetAvatar}</p>
        </div>
        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[0.68rem] font-semibold ${gateTone(firstGateState)}`}>
          {item.firstBlockedOrPendingGate ? item.firstBlockedOrPendingGate.replace(/_/g, ' ') : 'ready'}
        </span>
      </div>

      <div aria-label="Mobile action summary" className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)]">
        <section className="rounded-md border border-radiant-gold/35 bg-radiant-gold/10 p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-radiant-gold">Action summary</p>
              <h3 className="mt-1 text-sm font-semibold text-amber-50">{nextGateLabel}</h3>
              <p className="mt-1 text-xs leading-5 text-amber-100/80">
                {item.nextHumanDecision ?? 'Review the connected backlog row before any provider handoff.'}
              </p>
            </div>
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[0.62rem] font-semibold ${feedbackWorkItemId ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100' : 'border-amber-500/35 bg-amber-500/10 text-amber-100'}`}>
              {feedbackWorkItemId ? 'Feedback routable' : 'Needs work-item link'}
            </span>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5 text-[0.68rem]">
            <span className="rounded-full border border-amber-500/25 bg-background/35 px-2 py-1 font-semibold text-amber-50">
              {bestVariant ? `${formatAutoResearchLabel(bestVariant.channel)} · ${bestVariant.recommendedFormat.replace(/_/g, ' ')}` : 'No channel variant'}
            </span>
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 font-semibold text-emerald-50">
              {primaryRelease ? formatCalendarDate(primaryRelease.scheduledFor) : 'No release row'}
            </span>
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-emerald-100/80">
              {primaryRelease?.authorizationDueAt ? `Due ${formatCalendarDate(primaryRelease.authorizationDueAt)}` : 'No approval due'}
            </span>
            {connectedContentHref ? (
              <Link href={connectedContentHref} className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-1 font-semibold text-blue-100 underline-offset-2 hover:underline">
                Content row: {primaryRelease?.socialContentId}
              </Link>
            ) : (
              <span className="rounded-full border border-blue-500/25 bg-blue-500/10 px-2 py-1 text-blue-100/75">
                Content row not connected
              </span>
            )}
          </div>

          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-emerald-100/70">Calendar activation bridge</p>
              <p className="mt-1 text-[0.68rem] leading-5 text-amber-100/70 sm:max-w-sm">
                Creates or reuses internal calendar and draft rows only.
              </p>
            </div>
            <button
              type="button"
              onClick={onActivate}
              disabled={activationSubmitting}
              className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-md border border-emerald-400/55 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:border-emerald-300 hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CalendarDays className="h-3.5 w-3.5" />
              {activationSubmitting ? 'Activating...' : 'Activate internal records'}
            </button>
          </div>
        </section>

        <form onSubmit={onSubmitFeedback} className="rounded-md border border-radiant-gold/35 bg-radiant-gold/10 p-3">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-radiant-gold">Operator action</p>
              <p className="mt-1 text-xs leading-5 text-amber-100/80">
                Route commentary to this item, the next AutoResearch pass, or both.
              </p>
            </div>
          </div>

          <fieldset className="mt-3 grid grid-cols-3 gap-1.5">
            <legend className="sr-only">AutoResearch feedback routing</legend>
            {AUTORESEARCH_FEEDBACK_TARGET_OPTIONS.map((option) => (
              <label
                key={option.value}
                className={`cursor-pointer rounded-md border p-2 transition ${feedbackTarget === option.value ? 'border-radiant-gold/70 bg-radiant-gold/15' : 'border-silicon-slate/60 bg-background/35 hover:border-radiant-gold/45'}`}
              >
                <span className="flex items-center gap-1.5 text-[0.68rem] font-semibold sm:text-xs">
                  <input
                    type="radio"
                    name={`autoresearch-feedback-target-${item.id}`}
                    value={option.value}
                    checked={feedbackTarget === option.value}
                    onChange={() => onFeedbackTargetChange(option.value)}
                    className="h-3.5 w-3.5 accent-radiant-gold"
                  />
                  {option.label}
                </span>
                <span className="mt-1 hidden text-[0.68rem] leading-5 text-muted-foreground sm:block">{option.description}</span>
              </label>
            ))}
          </fieldset>

          <label className="mt-2 block text-xs font-semibold uppercase tracking-wide text-amber-100/80" htmlFor={`autoresearch-feedback-${item.id}`}>
            Commentary for Amina
          </label>
          <textarea
            id={`autoresearch-feedback-${item.id}`}
            rows={2}
            value={feedbackNote}
            onChange={(event) => onFeedbackNoteChange(event.target.value)}
            placeholder="Example: strengthen the CTA, use real Portfolio b-roll, or make this the reference point for the next research pass."
            className={`${CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS} mt-1 min-h-16 resize-y`}
          />
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="hidden text-[0.68rem] leading-5 text-amber-100/70 sm:block">
              Records an internal feedback handoff only. It does not generate media, publish, schedule, upload, or call providers.
            </p>
            <button
              type="submit"
              disabled={!feedbackNote.trim() || !feedbackWorkItemId || feedbackSubmitting}
              className="inline-flex min-h-9 items-center justify-center gap-2 rounded-md border border-radiant-gold/55 px-3 py-2 text-xs font-semibold text-radiant-gold transition hover:border-radiant-gold hover:bg-radiant-gold/10 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {feedbackSubmitting ? 'Recording...' : 'Record feedback handoff'}
            </button>
          </div>
        </form>
      </div>

      <div className="mt-4 hidden gap-3 md:grid md:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-silicon-slate/60 bg-background/35 p-3">
          <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted-foreground">Content</p>
          <p className="mt-1 text-xs font-semibold">
            {bestVariant ? `${formatAutoResearchLabel(bestVariant.channel)} ${bestVariant.recommendedFormat.replace(/_/g, ' ')}` : 'No channel variant'}
          </p>
          <p className="mt-1 text-[0.68rem] leading-5 text-muted-foreground">
            {item.campaign.phase ? `${CAMPAIGN_PHASE_LABELS[item.campaign.phase]} phase` : 'No campaign phase'} · {item.status.replace(/_/g, ' ')}
          </p>
        </div>
        <div className="rounded-md border border-silicon-slate/60 bg-background/35 p-3">
          <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted-foreground">Backlog linkage</p>
          <p className="mt-1 text-xs font-semibold">{item.campaign.slug ?? 'No campaign'}</p>
          <p className="mt-1 text-[0.68rem] leading-5 text-muted-foreground">
            Next gate: {formatAutoResearchGate(item.firstBlockedOrPendingGate)}
          </p>
          {item.releaseLinkage?.calendarAssetId ? (
            <p className="mt-1 break-words font-mono text-[0.65rem] text-muted-foreground">
              {item.releaseLinkage.calendarAssetId}
            </p>
          ) : null}
        </div>
        <div className="rounded-md border border-emerald-500/25 bg-emerald-500/10 p-3">
          <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-emerald-100/65">Due date</p>
          <p className="mt-1 text-xs font-semibold text-emerald-50">
            {primaryRelease ? formatCalendarDate(primaryRelease.scheduledFor) : 'No release row'}
          </p>
          <p className="mt-1 text-[0.68rem] leading-5 text-emerald-100/75">
            {primaryRelease?.authorizationDueAt ? `Approval due ${formatCalendarDate(primaryRelease.authorizationDueAt)}` : 'Approval due not set'}
          </p>
        </div>
        <div className="rounded-md border border-blue-500/25 bg-blue-500/10 p-3">
          <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-blue-100/65">Learning window</p>
          <p className="mt-1 text-xs font-semibold text-blue-50">
            {item.learningWindows ? `${item.learningWindows.directional.replace(/_/g, '-')} + ${item.learningWindows.decision.replace(/_/g, ' ')}` : 'No learning window'}
          </p>
          <p className="mt-1 line-clamp-2 text-[0.68rem] leading-5 text-blue-100/75">
            {item.learningWindows?.visibleSampleBasis ?? 'Add post-release signal basis before optimization.'}
          </p>
        </div>
      </div>

      <div className="mt-4 hidden rounded-md border border-blue-500/25 bg-blue-500/10 p-3 md:block">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-blue-100/70">Reference basis</p>
            <p className="mt-1 break-words text-xs font-semibold text-blue-50">
              {primarySourceReference?.urlOrPath ?? firstSourcePacket ?? 'No source reference attached'}
            </p>
            <p className="mt-1 text-[0.68rem] leading-5 text-blue-100/75">
              {primarySourceReference?.transferablePattern ?? 'Source packets explain why the backlog item exists; they are not generated draft content.'}
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-blue-500/25 px-2 py-0.5 text-[0.62rem] font-semibold text-blue-100/80">
            {primarySourceReference ? `${primarySourceReference.sourceType.replace(/_/g, ' ')} · ${primarySourceReference.confidence}` : 'source packet'}
          </span>
        </div>
        {primarySourceReference?.visibleSignalBasis ? (
          <p className="mt-2 text-[0.68rem] leading-5 text-blue-100/70">
            Signal basis: {primarySourceReference.visibleSignalBasis}
          </p>
        ) : null}
      </div>

      <details className="mt-4 rounded-md border border-silicon-slate/60 bg-background/30 p-3">
        <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Full audit details
        </summary>

        <div className="mt-4">
          <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">Research and pattern basis</p>
          <p className="mt-1 text-[0.68rem] leading-5 text-muted-foreground">
            Source packets explain why the backlog item exists; they are not generated draft content.
          </p>
          <div className="mt-2 space-y-1">
            {sourceReferences.map((source) => (
              <div key={`${source.urlOrPath}-${source.transferablePattern}`} className="rounded-md border border-blue-500/20 bg-blue-500/10 px-2 py-1.5">
                <p className="break-words font-mono text-[0.68rem] text-blue-100/80">{source.urlOrPath}</p>
                <p className="mt-1 text-[0.68rem] leading-5 text-blue-100/70">{source.transferablePattern}</p>
              </div>
            ))}
            {item.sourcePacketPaths.map((path) => (
              <p key={path} className="break-words rounded-md border border-silicon-slate/60 bg-background/35 px-2 py-1.5 font-mono text-[0.68rem] text-muted-foreground">
                {path}
              </p>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div>
            <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">Draft/backlog variants</p>
            <div className="mt-2 space-y-2">
              {item.variants.map((variant) => (
                <div key={`${item.id}-${variant.channel}-${variant.recommendedFormat}`} className="rounded-md border border-silicon-slate/60 bg-background/35 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold">{variant.channel.replace(/_/g, ' ')}</p>
                    <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-[0.62rem] text-muted-foreground">
                      {variant.channelFit}
                    </span>
                  </div>
                  <p className="mt-1 text-[0.68rem] text-muted-foreground">{variant.recommendedFormat.replace(/_/g, ' ')} · {variant.ctaRole.replace(/_/g, ' ')}</p>
                  <p className="mt-1 text-[0.68rem] text-muted-foreground">Provider boundary: {variant.providerBoundary.replace(/_/g, ' ')}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">Gate states</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {gates.map((gate) => (
                <span key={gate.key} className={`rounded-full border px-2 py-0.5 text-[0.62rem] ${gateTone(gate.state)}`}>
                  {gate.key.replace(/_/g, ' ')}: {gate.state.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
            <div className="mt-3 rounded-md border border-silicon-slate/60 bg-background/35 p-2">
              <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">Improvement recommendation</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {item.improvement.state.replace(/_/g, ' ')} · decision-grade {item.improvement.canBeDecisionGrade ? 'available' : 'locked'}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-md border border-emerald-500/25 bg-emerald-500/10 p-2">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[0.68rem] font-semibold uppercase tracking-wide text-emerald-100/80">Release calendar linkage</p>
            <span className="text-[0.68rem] text-emerald-100/70">
              {releaseLinks.length ? `${releaseLinks.length} connected row${releaseLinks.length === 1 ? '' : 's'}` : 'No connected release row'}
            </span>
          </div>
          {releaseLinks.length ? (
            <div className="mt-2 space-y-2">
              {releaseLinks.map((link) => (
                <div key={link.id} className="rounded-md border border-emerald-500/20 bg-background/35 p-2">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="break-words text-xs font-semibold text-emerald-50">{link.title}</p>
                      <p className="mt-1 text-[0.68rem] leading-5 text-emerald-100/75">
                        {CALENDAR_CHANNEL_LABELS[link.channel]} · {CAMPAIGN_PHASE_LABELS[link.phase]} · {link.authorizationStatus.replace(/_/g, ' ')}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-emerald-500/25 px-2 py-0.5 text-[0.62rem] font-semibold text-emerald-100/80">
                      {link.approvalLead}
                    </span>
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div>
                      <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-emerald-100/65">Release date</p>
                      <p className="mt-1 text-[0.68rem] font-semibold text-emerald-50">{formatCalendarDate(link.scheduledFor)}</p>
                    </div>
                    <div>
                      <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-emerald-100/65">Approval due</p>
                      <p className="mt-1 text-[0.68rem] font-semibold text-emerald-50">
                        {link.authorizationDueAt ? formatCalendarDate(link.authorizationDueAt) : 'No approval deadline'}
                      </p>
                    </div>
                  </div>
                  {link.workItemTitle ? (
                    <p className="mt-2 text-[0.68rem] leading-5 text-emerald-100/75">
                      Work item: {link.workItemTitle}
                    </p>
                  ) : null}
                  {link.socialContentId ? (
                    <p className="mt-1 text-[0.68rem] leading-5 text-emerald-100/75">
                      Connected content row:{' '}
                      <Link href={`/admin/social-content/${link.socialContentId}`} className="font-semibold text-emerald-50 hover:text-white">
                        {link.socialContentId}
                      </Link>
                      {link.socialContentStatus ? ` (${link.socialContentStatus.replace(/_/g, ' ')})` : ''}
                    </p>
                  ) : null}
                  {link.templateLabel ? (
                    <p className="mt-1 text-[0.68rem] leading-5 text-emerald-100/65">
                      Template basis: {link.templateLabel}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[0.68rem] leading-5 text-emerald-100/70">
              {item.releaseLinkage?.manualPacketPath
                ? `Planned linkage: ${item.releaseLinkage.calendarAssetId ?? 'manual packet'} via ${item.releaseLinkage.manualPacketPath}. Connect a release-calendar row before external preparation.`
                : 'Add or connect a release-calendar row before this becomes an operator-ready channel backlog item.'}
            </p>
          )}
        </div>
      </details>
    </article>
  )
}

function CollapsiblePanel({
  title,
  panelKey,
  expanded,
  onToggle,
  children,
  className = '',
  icon,
  tooltip,
  rightSlot,
}: {
  title: string
  panelKey: string
  expanded: boolean
  onToggle: (key: string) => void
  children: ReactNode
  className?: string
  icon?: ReactNode
  tooltip?: string
  rightSlot?: ReactNode
}) {
  const contentId = `content-intelligence-${panelKey}`
  return (
    <div className={`rounded-lg border p-3 ${className}`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={() => onToggle(panelKey)}
          aria-expanded={expanded}
          aria-controls={contentId}
          className="inline-flex min-w-0 items-center gap-2 text-left text-sm font-semibold"
        >
          {icon}
          <span>{title}</span>
          {tooltip ? <InfoTooltip label={tooltip} /> : null}
          <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
        {rightSlot ? <div className="flex shrink-0 items-center gap-2">{rightSlot}</div> : null}
      </div>
      {expanded ? (
        <div id={contentId} className="mt-3">
          {children}
        </div>
      ) : null}
    </div>
  )
}

function InfoTooltip({ label }: { label: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-silicon-slate/70 text-muted-foreground"
    >
      <Info className="h-3.5 w-3.5" />
    </span>
  )
}

function SortButton({
  active,
  direction,
  onClick,
  children,
}: {
  active: boolean
  direction: SortDirection
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 font-semibold ${active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
      title={active ? `Sorted ${direction === 'asc' ? 'ascending' : 'descending'}` : 'Sort'}
    >
      {children}
      <ArrowUpDown className="h-3.5 w-3.5" />
    </button>
  )
}

function MetricCard({ label, value, tone = 'slate' }: { label: string; value: number; tone?: 'slate' | 'amber' }) {
  return (
    <div className={`rounded-lg border p-4 ${tone === 'amber' ? 'border-amber-500/30 bg-amber-500/10' : 'border-silicon-slate/70 bg-silicon-slate/20'}`}>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
    </div>
  )
}

function DigestMetric({ label, value, tone = 'slate' }: { label: string; value: number; tone?: 'slate' | 'amber' }) {
  return (
    <div className={`rounded-lg border p-3 ${tone === 'amber' ? 'border-amber-500/30 bg-amber-500/10' : 'border-silicon-slate/70 bg-background/40'}`}>
      <p className="text-[0.68rem] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
    </div>
  )
}

function DigestPill({ label, value }: { label: string; value: string }) {
  return (
    <span className="inline-flex rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-100">
      {label}: {value.replace(/_/g, ' ')}
    </span>
  )
}

function DigestList({
  title,
  empty,
  items,
}: {
  title: string
  empty: string
  items: Array<{ id: string; title: string; detail: string | null; meta?: string; href?: string }>
}) {
  return (
    <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 p-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="mt-3 space-y-2">
        {items.length ? items.map((item) => {
          const body = (
            <>
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium">{item.title}</p>
                {item.meta ? (
                  <span className="shrink-0 rounded-full border border-silicon-slate/70 px-2 py-0.5 text-[0.68rem] text-muted-foreground">
                    {item.meta}
                  </span>
                ) : null}
              </div>
              {item.detail ? <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{item.detail}</p> : null}
            </>
          )
          return item.href ? (
            <Link key={item.id} href={item.href} className="block rounded-md border border-silicon-slate/60 bg-background/35 p-2 transition hover:border-radiant-gold/45">
              {body}
            </Link>
          ) : (
            <div key={item.id} className="rounded-md border border-silicon-slate/60 bg-background/35 p-2">
              {body}
            </div>
          )
        }) : (
          <p className="rounded-md border border-silicon-slate/60 bg-background/35 p-3 text-xs text-muted-foreground">{empty}</p>
        )}
      </div>
    </div>
  )
}

function calendarAuthorizationTone(status: string) {
  if (status === 'authorized') {
    return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100'
  }
  if (status === 'rejected' || status === 'expired') {
    return 'border-red-500/35 bg-red-500/10 text-red-100'
  }
  return 'border-amber-500/35 bg-amber-500/10 text-amber-100'
}

type CalendarItemRowProps = {
  item: CalendarItem
  actionItemId: string | null
  rejectingItemId: string | null
  decisionNote: string
  editForm: CalendarForm | null
  isEditing: boolean
  isFocused: boolean
  campaigns: CampaignOption[]
  registerRowRef: (element: HTMLElement | null) => void
  onAuthorize: (item: CalendarItem) => void
  onBeginEdit: (item: CalendarItem) => void
  onCancelEdit: (id: string) => void
  onEditFormChange: (id: string, patch: Partial<CalendarForm>) => void
  onSaveEdit: (item: CalendarItem) => void
  onBeginReject: (id: string) => void
  onDecisionNoteChange: (id: string, value: string) => void
  onReject: (item: CalendarItem) => void
  onFocus: (id: string) => void
  onClearFocus: (id: string) => void
}

function CalendarItemQueueRow(props: CalendarItemRowProps) {
  const {
    item,
    actionItemId,
    rejectingItemId,
    isEditing,
    isFocused,
    registerRowRef,
    onAuthorize,
    onBeginEdit,
    onBeginReject,
  } = props
  const metadata = recordValue(item.metadata)
  const platformDraftHandoff = recordValue(metadata.platform_draft_handoff)
  const rationale = recordValue(metadata.milestone_rationale)
  const templateLabel = typeof metadata.template_label === 'string' ? metadata.template_label : null
  const rationaleSummary = typeof rationale.summary === 'string'
    ? rationale.summary
    : typeof metadata.campaign_fit_summary === 'string'
      ? metadata.campaign_fit_summary
      : ''
  const handoffWorkItemId = typeof platformDraftHandoff.work_item_id === 'string'
    ? platformDraftHandoff.work_item_id
    : null
  const socialContentId = item.social_content_id
    ?? (typeof platformDraftHandoff.social_content_id === 'string' ? platformDraftHandoff.social_content_id : null)
  const campaignName = item.attraction_campaigns?.name ?? 'No campaign'
  const isPending = item.authorization_status === 'pending'
  const isRejected = item.authorization_status === 'rejected'
  const isBusy = actionItemId === item.id
  const showExpandedWorkflow = isEditing || rejectingItemId === item.id || isFocused
  const gateSummary = calendarApprovalGateSummary(item)
  const timing = calendarTimingState(item)
  const automation = projectReleaseAutomation(item)
  const rowLabel = isFocused ? `Focused calendar row ${item.title}` : `Calendar row ${item.title}`

  if (showExpandedWorkflow) {
    return (
      <div
        ref={registerRowRef}
        id={`calendar-detail-${item.id}`}
        tabIndex={isFocused ? -1 : undefined}
        aria-label={rowLabel}
        className={`bg-background/20 px-3 py-3 outline-none ${
          isFocused ? 'border-l-4 border-amber-400 ring-2 ring-amber-300/60 ring-inset' : ''
        }`}
      >
        <CalendarItemCard {...props} />
      </div>
    )
  }

  return (
    <div
      ref={registerRowRef}
      tabIndex={isFocused ? -1 : undefined}
      aria-label={rowLabel}
      className={`${calendarLayout.row} px-3 py-4 outline-none transition hover:bg-background/30 ${
        isFocused ? 'border-l-4 border-amber-400 ring-2 ring-amber-300/60 ring-inset' : ''
      }`}
    >
      <div className={calendarLayout.release}>
        <p className={`${calendarLayout.cellLabel} mb-1 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground`}>Release</p>
        <p className="font-semibold text-foreground">{formatCalendarDate(item.scheduled_for)}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          {item.authorization_due_at ? `${calendarApprovalLeadLabel(item)} due` : 'No approval deadline'}
        </p>
      </div>
      <div className={calendarLayout.content}>
        <p className={`${calendarLayout.cellLabel} mb-1 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground`}>Content</p>
        <div className="min-w-0">
          <p className="break-words font-semibold leading-5 text-foreground">{item.title}</p>
          {item.planned_angle ? (
            <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">{item.planned_angle}</p>
          ) : null}
          {rationaleSummary ? (
            <p className="mt-1 line-clamp-2 text-[0.68rem] leading-5 text-muted-foreground">{rationaleSummary}</p>
          ) : null}
          <p className="mt-1 break-words text-[0.68rem] leading-5 text-muted-foreground">
            <span className="font-semibold capitalize text-foreground">{automation.state}</span>
            {' · '}Prepare by {automation.trigger ? formatCalendarDate(automation.trigger) : 'unavailable'}
            {' · '}{automation.freshness}
          </p>
          <p className="mt-1 break-words text-[0.68rem] leading-5 text-muted-foreground">
            {automation.receiptLabel}{automation.receipt ? `: ${automation.receipt.slice(0, 16)}` : ''}
            {automation.sourceExpiresAt ? ` · Source expires ${formatCalendarDate(automation.sourceExpiresAt)}` : ''}
          </p>
          {automation.blocker ? <p className="mt-1 break-words text-[0.68rem] leading-5 text-amber-100">{automation.blocker}</p> : null}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {templateLabel ? (
              <span className="max-w-full break-words rounded-full border border-blue-300/20 px-2 py-0.5 text-[0.62rem] font-semibold text-blue-100/80">
                {templateLabel}
              </span>
            ) : null}
            {item.agent_work_items?.title ? (
              <span className="max-w-full break-words rounded-full border border-silicon-slate/70 px-2 py-0.5 text-[0.62rem] text-muted-foreground">
                {item.agent_work_items.title}
              </span>
            ) : null}
          </div>
        </div>
      </div>
      <div className={calendarLayout.campaign}>
        <p className={`${calendarLayout.cellLabel} mb-1 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground`}>Campaign</p>
        <p className="line-clamp-2 break-words text-sm font-medium text-foreground">{campaignName}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-[0.68rem]">
          {item.campaign_id ? (
            <Link href={`/admin/campaigns/${item.campaign_id}`} className="text-blue-200 hover:text-blue-100">
              campaign
            </Link>
          ) : null}
          {item.agent_work_item_id ? (
            <Link href={`/admin/agents/social-insights/${item.agent_work_item_id}`} className="text-blue-200 hover:text-blue-100">
              insight
            </Link>
          ) : null}
        </div>
      </div>
      <div className={calendarLayout.channel}>
        <p className={`${calendarLayout.cellLabel} mb-1 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground`}>Channel</p>
        <p className="font-semibold text-foreground">{CALENDAR_CHANNEL_LABELS[item.channel]}</p>
        <p className="mt-1 text-xs text-muted-foreground">{CAMPAIGN_PHASE_LABELS[item.campaign_phase]}</p>
        <span className={`mt-2 inline-flex max-w-full rounded-full border px-2 py-0.5 text-[0.68rem] font-semibold ${timing.tone}`}>
          {timing.label}
        </span>
      </div>
      <div className={calendarLayout.gate}>
        <p className={`${calendarLayout.cellLabel} mb-1 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground`}>Gate</p>
        <span className={`inline-flex max-w-full rounded-full border px-2 py-0.5 text-[0.68rem] font-semibold ${calendarAuthorizationTone(item.authorization_status)}`}>
          {item.authorization_status.replace(/_/g, ' ')}
        </span>
        <p className="mt-1 text-[0.68rem] font-semibold text-foreground">{gateSummary.label}</p>
        <p className="mt-1 line-clamp-2 text-[0.68rem] leading-5 text-muted-foreground">{gateSummary.action}</p>
      </div>
      <div className={calendarLayout.actions}>
        <p className={`${calendarLayout.cellLabel} mb-1 text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground`}>Actions</p>
        <div className="flex flex-wrap items-start gap-2">
          {(automation.state === 'blocked' || automation.state === 'ready for human review') ? (
            <Link href={automation.recoveryPath} className="inline-flex min-h-8 items-center justify-center rounded-md border border-blue-400/35 px-3 py-1.5 text-xs font-semibold text-blue-100 hover:bg-blue-500/10">
              {automation.state === 'blocked' ? 'Recovery' : 'Review packet'}
            </Link>
          ) : null}
          {socialContentId ? (
            <Link
              href={socialContentGateHref(socialContentId, gateSummary.deepLinkStep)}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-silicon-slate/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-white/30 hover:text-foreground"
            >
              Details
            </Link>
          ) : handoffWorkItemId ? (
            <Link
              href={`/admin/agents/social-insights/${handoffWorkItemId}`}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-silicon-slate/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-white/30 hover:text-foreground"
            >
              Handoff
            </Link>
          ) : metadata.agentified_draft === true ? (
            <button
              type="button"
              id={`calendar-details-trigger-${item.id}`}
              aria-expanded={false}
              aria-controls={`calendar-detail-${item.id}`}
              onClick={() => props.onFocus(item.id)}
              className="inline-flex min-h-8 items-center justify-center rounded-md border border-silicon-slate/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-white/30 hover:text-foreground"
            >
              Details
            </button>
          ) : null}
          {isPending ? (
            <div className="grid gap-2">
              <button
                type="button"
                onClick={() => onBeginEdit(item)}
                disabled={isBusy}
                className="inline-flex min-h-8 items-center justify-center gap-2 rounded-md border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-100 transition hover:bg-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => onAuthorize(item)}
                disabled={isBusy}
                className="inline-flex min-h-8 items-center justify-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {isBusy ? 'Authorizing...' : 'Authorize Draft Handoff'}
              </button>
              <button
                type="button"
                onClick={() => onBeginReject(item.id)}
                disabled={isBusy}
                className="inline-flex min-h-8 items-center justify-center gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-100 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <XCircle className="h-3.5 w-3.5" />
                Reject
              </button>
            </div>
          ) : isRejected ? (
            <div className="grid gap-2 rounded-md border border-red-500/25 bg-red-500/10 p-2">
              <p className="text-[0.68rem] leading-5 text-red-100/85">
                Rejected rows stay locked until the calendar item is revised.
              </p>
              <button
                type="button"
                onClick={() => onBeginEdit(item)}
                disabled={isBusy}
                className="inline-flex min-h-8 items-center justify-center gap-2 rounded-md border border-blue-500/40 bg-blue-500/10 px-3 py-1.5 text-xs font-semibold text-blue-100 transition hover:bg-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit and Return to Review
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function CalendarItemCard({
  item,
  actionItemId,
  rejectingItemId,
  decisionNote,
  editForm,
  isEditing,
  isFocused,
  campaigns,
  onAuthorize,
  onBeginEdit,
  onCancelEdit,
  onEditFormChange,
  onSaveEdit,
  onBeginReject,
  onDecisionNoteChange,
  onReject,
  onClearFocus,
}: CalendarItemRowProps) {
  const campaignName = item.attraction_campaigns?.name ?? 'No campaign'
  const metadata = recordValue(item.metadata)
  const platformDraftHandoff = recordValue(metadata.platform_draft_handoff)
  const rationale = recordValue(metadata.milestone_rationale)
  const templateLabel = typeof metadata.template_label === 'string' ? metadata.template_label : null
  const milestoneKey = typeof metadata.milestone_key === 'string' ? metadata.milestone_key : null
  const sourceLabels = metadataStringArray(metadata.source_labels)
  const rationaleSummary = typeof rationale.summary === 'string'
    ? rationale.summary
    : typeof metadata.campaign_fit_summary === 'string'
      ? metadata.campaign_fit_summary
      : ''
  const rationaleTiming = typeof rationale.timing === 'string' ? rationale.timing : ''
  const hasTemplateBasis = Boolean(templateLabel || milestoneKey || rationaleSummary || rationaleTiming || sourceLabels.length)
  const handoffWorkItemId = typeof platformDraftHandoff.work_item_id === 'string'
    ? platformDraftHandoff.work_item_id
    : null
  const socialContentId = item.social_content_id
    ?? (typeof platformDraftHandoff.social_content_id === 'string' ? platformDraftHandoff.social_content_id : null)
  const isPending = item.authorization_status === 'pending'
  const isRejected = item.authorization_status === 'rejected'
  const showRejectNote = rejectingItemId === item.id && isPending
  const isBusy = actionItemId === item.id
  const canEdit = isPending || isRejected
  const gateSummary = calendarApprovalGateSummary(item)
  const timing = calendarTimingState(item)
  const rejectedDecisionNote = typeof metadata.authorization_decision_note === 'string'
    ? metadata.authorization_decision_note.trim()
    : ''
  return (
    <div className="rounded-md border border-silicon-slate/60 bg-background/35 p-3">
      {isFocused && metadata.agentified_draft === true ? (
        <div className="mb-3 flex justify-end">
          <button type="button" onClick={() => onClearFocus(item.id)} className="rounded-md border border-silicon-slate/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground">
            Close details
          </button>
        </div>
      ) : null}
      {isEditing && editForm ? (
        <div className="space-y-3">
          <label className="block text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
            Title
            <input
              type="text"
              value={editForm.title}
              onChange={(event) => onEditFormChange(item.id, { title: event.target.value })}
              disabled={isBusy}
              className={`${CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS} disabled:opacity-60`}
            />
          </label>
          <label className="block text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
            Scheduled for
            <input
              type="datetime-local"
              value={editForm.scheduled_for}
              onChange={(event) => onEditFormChange(item.id, { scheduled_for: event.target.value })}
              disabled={isBusy}
              className={`${CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS} disabled:opacity-60`}
            />
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
              Channel
              <select
                value={editForm.channel}
                onChange={(event) => onEditFormChange(item.id, { channel: event.target.value as CalendarItem['channel'] })}
                disabled={isBusy}
                className={`${CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS} disabled:opacity-60`}
              >
                {Object.entries(CALENDAR_CHANNEL_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="block text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
              Phase
              <select
                value={editForm.campaign_phase}
                onChange={(event) => onEditFormChange(item.id, { campaign_phase: event.target.value as CalendarItem['campaign_phase'] })}
                disabled={isBusy}
                className={`${CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS} disabled:opacity-60`}
              >
                {CALENDAR_PHASES.map((phase) => (
                  <option key={phase.key} value={phase.key}>{phase.label}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
            Campaign
            <select
              value={editForm.campaign_id}
              onChange={(event) => onEditFormChange(item.id, { campaign_id: event.target.value })}
              disabled={isBusy}
              className={`${CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS} disabled:opacity-60`}
            >
              <option value="">No campaign</option>
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>{campaign.name}</option>
              ))}
            </select>
          </label>
          <label className="block text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
            Planned angle
            <textarea
              value={editForm.planned_angle}
              onChange={(event) => onEditFormChange(item.id, { planned_angle: event.target.value })}
              rows={2}
              disabled={isBusy}
              className={`${CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS} disabled:opacity-60`}
            />
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => onSaveEdit(item)}
              disabled={isBusy}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              {isBusy ? 'Saving...' : 'Save Changes'}
            </button>
            <button
              type="button"
              onClick={() => onCancelEdit(item.id)}
              disabled={isBusy}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-md border border-silicon-slate/70 px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:border-white/30 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="agent-ops-eyebrow mb-1 text-[0.62rem]">Content</p>
              <p className="text-sm font-semibold leading-5">{item.title}</p>
              {item.agent_work_items?.title ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Work item: {item.agent_work_items.title}
                </p>
              ) : null}
            </div>
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[0.68rem] font-semibold ${calendarAuthorizationTone(item.authorization_status)}`}>
              {item.authorization_status.replace(/_/g, ' ')}
            </span>
          </div>
          {item.planned_angle ? (
            <div className="mt-3 rounded-md border border-silicon-slate/60 bg-background/35 p-2">
              <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted-foreground">Planned content angle</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.planned_angle}</p>
            </div>
          ) : null}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-md border border-blue-500/25 bg-blue-500/10 p-2">
              <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-blue-100/75">Release date</p>
              <p className="mt-1 text-xs font-semibold text-blue-50">{formatCalendarDate(item.scheduled_for)}</p>
            </div>
            <div className="rounded-md border border-amber-500/25 bg-amber-500/10 p-2">
              <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-amber-100/75">Approval due</p>
              <p className="mt-1 text-xs font-semibold text-amber-50">
                {item.authorization_due_at ? formatCalendarDate(item.authorization_due_at) : 'No approval deadline'}
              </p>
            </div>
          </div>
          <div className={`mt-3 rounded-md border p-2 ${timing.tone}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[0.62rem] font-semibold uppercase tracking-wide">{timing.label}</span>
              <span className="rounded-full border border-current/25 px-2 py-0.5 text-[0.62rem] font-semibold">
                {gateSummary.label}
              </span>
              {gateSummary.manualOnly ? (
                <span className="rounded-full border border-current/25 px-2 py-0.5 text-[0.62rem] font-semibold">
                  Manual/provider blocked
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[0.68rem] leading-5">{timing.detail}</p>
            <p className="mt-1 text-[0.68rem] leading-5">{gateSummary.action}</p>
          </div>
          {hasTemplateBasis ? (
            <div className="mt-3 rounded-md border border-silicon-slate/60 bg-background/40 p-2">
              <div className="mb-1 flex flex-wrap items-center gap-1.5">
                <p className="text-[0.62rem] font-semibold uppercase tracking-wide text-muted-foreground">Template basis</p>
                {templateLabel ? (
                  <span className="rounded-full border border-blue-300/20 px-2 py-0.5 text-[0.62rem] font-semibold text-blue-100/80">
                    {templateLabel}
                  </span>
                ) : null}
                {milestoneKey ? (
                  <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-[0.62rem] text-muted-foreground">
                    {milestoneKey.replace(/_/g, ' ')}
                  </span>
                ) : null}
              </div>
              {rationaleSummary ? (
                <p className="text-[0.68rem] leading-5 text-muted-foreground">{rationaleSummary}</p>
              ) : null}
              {rationaleTiming ? (
                <p className="mt-1 text-[0.68rem] leading-5 text-muted-foreground">
                  <span className="font-semibold text-foreground/80">Timing: </span>
                  {rationaleTiming}
                </p>
              ) : null}
              {sourceLabels.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {sourceLabels.slice(0, 2).map((label) => (
                    <span key={label} className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-[0.62rem] text-muted-foreground">
                      {label}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {metadata.agentified_draft === true ? <AgentifiedCalendarEvidence item={item} metadata={metadata} /> : null}
          <div className="mt-3 flex flex-wrap gap-2 text-[0.68rem] text-muted-foreground">
            <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5">{CALENDAR_CHANNEL_LABELS[item.channel]}</span>
            <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5">{CAMPAIGN_PHASE_LABELS[item.campaign_phase]}</span>
            <span className="rounded-full border border-silicon-slate/70 px-2 py-0.5">{item.due_status.replace(/_/g, ' ')}</span>
          </div>
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        {item.campaign_id ? (
          <Link href={`/admin/campaigns/${item.campaign_id}`} className="text-blue-200 hover:text-blue-100">
            {campaignName}
          </Link>
        ) : (
          <span className="text-muted-foreground">{campaignName}</span>
        )}
        {item.agent_work_item_id ? (
          <Link href={`/admin/agents/social-insights/${item.agent_work_item_id}`} className="text-blue-200 hover:text-blue-100">
            Insight
          </Link>
        ) : null}
        {item.social_content_id ? (
          <Link href={socialContentGateHref(item.social_content_id, gateSummary.deepLinkStep)} className="text-blue-200 hover:text-blue-100">
            Draft
          </Link>
        ) : null}
        {handoffWorkItemId ? (
          <Link href={`/admin/agents/social-insights/${handoffWorkItemId}`} className="text-blue-200 hover:text-blue-100">
            Handoff
          </Link>
        ) : null}
        {!item.social_content_id && socialContentId ? (
          <Link href={socialContentGateHref(socialContentId, gateSummary.deepLinkStep)} className="text-blue-200 hover:text-blue-100">
            Draft
          </Link>
        ) : null}
      </div>
      {showRejectNote ? (
        <label className="mt-3 block text-[0.68rem] font-semibold uppercase tracking-wide text-muted-foreground">
          Decision note
          <textarea
            value={decisionNote}
            onChange={(event) => onDecisionNoteChange(item.id, event.target.value)}
            rows={2}
            disabled={isBusy || (!isPending && !isRejected)}
            placeholder="What should Shaka revise before this can be authorized?"
            className={`${CONTENT_INTELLIGENCE_FIELD_COMPACT_CLASS} disabled:opacity-60`}
          />
        </label>
      ) : null}
      {!isEditing && isRejected ? (
        <div className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-red-100">Calendar authorization rejected</p>
            <span className="rounded-full border border-red-300/30 px-2 py-0.5 text-[0.68rem] font-semibold text-red-100">
              Rejected
            </span>
          </div>
          {rejectedDecisionNote ? (
            <p className="mt-2 text-[0.68rem] leading-5 text-red-100/85">
              Decision note: {rejectedDecisionNote}
            </p>
          ) : null}
          <p className="mt-2 text-[0.68rem] leading-5 text-red-100/85">
            Authorize and repeat reject are locked until edits are saved and this item returns to pending review.
          </p>
        </div>
      ) : null}
      {isPending || isRejected ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          {canEdit && !isEditing ? (
            <button
              type="button"
              onClick={() => onBeginEdit(item)}
              disabled={isBusy}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-md border border-blue-500/40 bg-blue-500/10 px-3 py-2 text-xs font-semibold text-blue-100 transition hover:bg-blue-500/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Pencil className="h-3.5 w-3.5" />
              {isRejected ? 'Edit and Return to Review' : 'Edit'}
            </button>
          ) : null}
          {isPending ? (
            <>
              <button
                type="button"
                onClick={() => onAuthorize(item)}
                disabled={isBusy || isEditing}
                className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {isBusy ? 'Authorizing...' : 'Authorize Draft Handoff'}
              </button>
              <button
                type="button"
                onClick={() => showRejectNote ? onReject(item) : onBeginReject(item.id)}
                disabled={isBusy || isEditing}
                className="inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-100 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <XCircle className="h-3.5 w-3.5" />
                {showRejectNote ? 'Submit Rejection' : 'Reject'}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function AgentifiedCalendarEvidence({ item, metadata }: { item: CalendarItem; metadata: Record<string, unknown> }) {
  const copy = typeof metadata.approved_source_copy === 'string' ? metadata.approved_source_copy : ''
  const ctaUrl = typeof metadata.cta_url === 'string' ? metadata.cta_url : ''
  const sourcePaths = metadataStringArray(metadata.source_paths)
  const media = (Array.isArray(metadata.preview_media) ? metadata.preview_media : [])
    .map((value) => recordValue(value))
    .filter((value) => typeof value.url === 'string' && value.url.startsWith('/agentified/campaign-review/'))

  return (
    <section aria-label={`Agentified Draft evidence for ${item.title}`} className="mt-3 min-w-0 space-y-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Source-bound Draft evidence</h3>
        <span className="rounded-full border border-amber-400/40 px-2 py-0.5 text-[0.68rem] font-semibold text-amber-100">Inactive Draft</span>
      </div>
      <p className="text-xs leading-5 text-amber-100">{String(metadata.provider_boundary ?? 'External actions are blocked pending review.')}</p>
      <div className="grid min-w-0 gap-3 lg:grid-cols-2">
        <div className="min-w-0 space-y-2 text-xs text-muted-foreground">
          <p><strong>Asset ID:</strong> {String(metadata.agentified_asset_id ?? '')}</p>
          <p><strong>Campaign:</strong> {item.attraction_campaigns?.name ?? ''}</p>
          <p><strong>CTA:</strong> {ctaUrl === 'https://amadutown.com/agentified' ? <a href={ctaUrl} className="break-all text-blue-200 underline">{ctaUrl}</a> : 'Source CTA unavailable; stop review.'}</p>
          <p className="break-all"><strong>Copy source:</strong> {String(metadata.draft_asset_path ?? '')} · SHA-256 {String(metadata.copy_sha256 ?? '')}</p>
          <p className="break-all"><strong>Packet:</strong> {String(metadata.source_packet_path ?? '')} · SHA-256 {String(metadata.source_packet_sha256 ?? '')}</p>
          <p className="break-all"><strong>Visual manifest SHA-256:</strong> {String(metadata.visual_manifest_sha256 ?? '')}</p>
          <p className="break-all"><strong>Source paths:</strong> {sourcePaths.join(', ')}</p>
          <p className="break-all"><strong>Stable calendar ID:</strong> {item.id}</p>
        </div>
        <div className="min-w-0">
          <h4 className="mb-2 text-xs font-semibold text-foreground">Approved source copy</h4>
          {copy ? <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-md border border-silicon-slate/70 bg-background p-3 font-sans text-xs leading-5">{copy}</pre>
            : <p className="text-xs text-red-200">Source copy unavailable; stop review.</p>}
        </div>
      </div>
      <div>
        <h4 className="mb-2 text-xs font-semibold text-foreground">Source-bound visual previews</h4>
        {media.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {media.map((asset) => <div key={String(asset.path)} className="min-w-0 rounded-md border border-silicon-slate/70 p-2">
            {asset.type === 'video'
              ? <video controls preload="metadata" className="max-h-64 w-full" src={String(asset.url)} />
              // eslint-disable-next-line @next/next/no-img-element
              : <img src={String(asset.url)} alt={`${String(metadata.agentified_asset_id ?? 'Agentified')} internal visual preview`} className="max-h-64 w-full object-contain" />}
            <p className="mt-1 break-all text-[0.65rem] text-muted-foreground">{String(asset.path)} · SHA-256 {String(asset.sha256)}</p>
          </div>)}
        </div> : <p className="text-xs text-muted-foreground">No raster asset is bound to this copy-only Draft.</p>}
      </div>
    </section>
  )
}

function ActorCard({ title, actor }: { title: string; actor: string }) {
  return (
    <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Database className="h-4 w-4 text-radiant-gold" />
        {title}
      </div>
      <p className="break-words text-xs leading-5 text-muted-foreground">{actor}</p>
    </div>
  )
}

function EvidenceInput({
  label,
  value,
  onChange,
  type = 'text',
}: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'number'
}) {
  return (
    <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {label}
      <input
        type={type}
        min={type === 'number' ? 0 : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={CONTENT_INTELLIGENCE_FIELD_CLASS}
      />
    </label>
  )
}

function EvidenceTextarea({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      {label}
      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={3}
        className={CONTENT_INTELLIGENCE_FIELD_CLASS}
      />
    </label>
  )
}

function SourceMetric({ label, value }: { label: string; value: number | null }) {
  if (value == null) return null
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-silicon-slate/70 px-2 py-0.5">
      <BarChart3 className="h-3 w-3" />
      {label}: {value.toLocaleString()}
    </span>
  )
}
