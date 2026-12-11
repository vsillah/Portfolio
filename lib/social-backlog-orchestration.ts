import { createHash } from 'crypto'
import type { SocialContentCalendarChannel } from './social-content-calendar'

export const SOCIAL_BACKLOG_POLICY = {
  preparation_lead_days: 6,
  ready_buffer_weeks: 2,
  posts_per_week: 3,
  research_max_age_days: 7,
  side_effects: {
    provider_credentials: false,
    uploads: false,
    external_scheduling: false,
    publication: false,
    slack: false,
    notifications: false,
    production_activation: false,
  },
} as const

export type SocialDiscoveryActivity = {
  source: 'codex_thread' | 'git_commit' | 'github_pr' | 'approved_repository_projection' | 'claude_structured_export'
  source_id: string
  project: string
  title: string
  observed_at: string
  thread_id?: string
  commit_sha?: string
  proof: Array<{ kind: 'commit' | 'pull_request' | 'document' | 'screenshot' | 'release' | 'video'; ref: string; sha256?: string }>
  privacy: 'public_safe' | 'client_safe_summary' | 'private' | 'unreviewed'
  privacy_approved_by?: string
  claim_boundaries: string[]
  topic_key: string
  channel: SocialContentCalendarChannel
  claude_export_approved?: boolean
  claim_type?: 'first_party_accomplishment' | 'comparative'
  accomplishment_receipt?: FirstPartyAccomplishmentReceipt
}

export type FirstPartyAccomplishmentReceipt = {
  receipt_id: string
  repository_path: string
  merged_pr_url: string
  merge_commit_sha: string
  merged_at: string
  artifact_ref: string
  artifact_sha256: string
  approved_by: string
  approved_at: string
  public_safe: true
  raw_content_included: false
}

export type PublicResearchReceipt = {
  topic_key: string
  source_url: string
  observed_at: string
  expires_at: string
  title: string
  attribution: string
  capture_sha256: string
  comparisons: Array<{ source_url: string; views: number; baseline_views: number; capture_sha256: string }>
  outlier_method: string
  receipt_id: string
}

export type ExistingSocialRow = {
  candidate_key?: string
  topic_key?: string
  title?: string
  title_fingerprint?: string
  channel?: SocialContentCalendarChannel
  scheduled_for?: string
  status?: string
  evidence_ready?: boolean
}

export type SocialBacklogInput = {
  now: string
  activities: SocialDiscoveryActivity[]
  research: PublicResearchReceipt[]
  existing_backlog: ExistingSocialRow[]
  existing_calendar: ExistingSocialRow[]
  existing_snapshot_at: string
  claude_export_status: 'approved_structured' | 'absent'
}

export type SocialBacklogBlocker = {
  source_id: string
  reason: string
  owner_action: string
}

export type SocialBacklogCandidate = {
  candidate_key: string
  topic_key: string
  title: string
  channel: SocialContentCalendarChannel
  source_ids: string[]
  proof: SocialDiscoveryActivity['proof']
  privacy: 'public_safe'
  claim_boundaries: string[]
  claim_type: 'first_party_accomplishment' | 'comparative'
  research_receipt_id?: string
  research?: PublicResearchReceipt
  accomplishment_receipt_id?: string
  accomplishment_receipt?: FirstPartyAccomplishmentReceipt
  preparation_due_at: string
  suggested_for: string
  destination: 'social_topic_backlog_and_calendar_review'
  status: 'review_ready'
}

const DAY = 86_400_000
const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const validTime = (value: string) => Number.isFinite(Date.parse(value))
const topic = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')
const canonical = (value: string) => {
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return ''
    url.hash = ''
    url.search = ''
    return url.toString().replace(/\/$/, '')
  } catch { return '' }
}
const dayKey = (value: string) => new Date(value).toISOString().slice(0, 10)
const weekKey = (value: string) => {
  const date = new Date(`${dayKey(value)}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return dayKey(date.toISOString())
}

function researchBlocker(receipt: PublicResearchReceipt | undefined, nowMs: number) {
  if (!receipt) return 'Public research receipt is missing.'
  const observed = Date.parse(receipt.observed_at)
  const expires = Date.parse(receipt.expires_at)
  if (!canonical(receipt.source_url) || !receipt.title.trim() || !receipt.attribution.trim() || !receipt.receipt_id.trim() || !/^[a-f0-9]{64}$/i.test(receipt.capture_sha256)) return 'Public research attribution is incomplete.'
  if (!Number.isFinite(observed) || !Number.isFinite(expires) || observed > nowMs || expires <= nowMs || expires <= observed || expires - observed > SOCIAL_BACKLOG_POLICY.research_max_age_days * DAY) return 'Public research receipt is stale or has an invalid expiry.'
  const comparisons = receipt.comparisons
  if (!receipt.outlier_method.trim() || comparisons.length < 3 || new Set(comparisons.map((item) => canonical(item.source_url))).size !== comparisons.length || comparisons.some((item) => !canonical(item.source_url) || !/^[a-f0-9]{64}$/i.test(item.capture_sha256) || !Number.isFinite(item.views) || !Number.isFinite(item.baseline_views) || item.views < 0 || item.baseline_views <= 0) || !comparisons.some((item) => item.views / item.baseline_views >= 2)) return 'Attributable public outlier comparison is incomplete or unqualified.'
  return null
}

function accomplishmentBlocker(activity: SocialDiscoveryActivity, nowMs: number) {
  const receipt = activity.accomplishment_receipt
  if (!receipt) return 'Approved first-party accomplishment receipt is missing.'
  const mergedAt = Date.parse(receipt.merged_at)
  const approvedAt = Date.parse(receipt.approved_at)
  if (activity.source !== 'github_pr' && activity.source !== 'git_commit') return 'First-party accomplishment source is not a merged implementation PR or commit.'
  if (!receipt.receipt_id.trim() || !receipt.repository_path.trim() || !/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(receipt.merged_pr_url)
    || !/^[a-f0-9]{40}$/i.test(receipt.merge_commit_sha) || !receipt.artifact_ref.trim()
    || !/^[a-f0-9]{64}$/i.test(receipt.artifact_sha256)
    || !Number.isFinite(mergedAt) || mergedAt > nowMs || !Number.isFinite(approvedAt) || approvedAt > nowMs || approvedAt < mergedAt
    || receipt.public_safe !== true || receipt.raw_content_included !== false
    || !receipt.approved_by.trim() || receipt.approved_by !== activity.privacy_approved_by
    || !activity.proof.some((proof) => proof.kind === 'pull_request' && proof.ref === receipt.merged_pr_url)
    || !activity.proof.some((proof) => proof.kind === 'commit' && proof.ref === receipt.merge_commit_sha)
    || !activity.proof.some((proof) => proof.ref === receipt.artifact_ref && proof.sha256 === receipt.artifact_sha256)) return 'First-party accomplishment receipt lacks matching merged proof, artifact digest, or public-safe approval.'
  return null
}

function proofBlocker(activity: SocialDiscoveryActivity) {
  if (!activity.proof.length) return 'First-party proof is missing.'
  if (activity.proof.some((proof) => !proof.ref.trim() || (proof.kind === 'commit' && !/^[a-f0-9]{7,40}$/i.test(proof.ref)) || (proof.kind !== 'commit' && !proof.sha256 && !canonical(proof.ref)))) return 'First-party proof has an invalid reference or digest.'
  if (activity.source === 'codex_thread' && !activity.thread_id) return 'Codex task metadata lacks a thread id.'
  if (activity.source === 'git_commit' && !activity.commit_sha) return 'Git activity lacks a commit id.'
  if (activity.source === 'claude_structured_export' && !activity.claude_export_approved) return 'Claude structured export lacks explicit approval.'
  return null
}

export function planSocialBacklog(input: SocialBacklogInput) {
  const nowMs = Date.parse(input.now)
  if (!Number.isFinite(nowMs)) throw new Error('Valid now timestamp required')
  const snapshotMs = Date.parse(input.existing_snapshot_at)
  if (!Number.isFinite(snapshotMs) || snapshotMs > nowMs || nowMs - snapshotMs > DAY) throw new Error('Current existing backlog and calendar snapshot required')

  const blockers: SocialBacklogBlocker[] = []
  if (input.claude_export_status === 'absent') blockers.push({ source_id: 'claude', reason: 'Approved Claude structured export is absent.', owner_action: 'Approve and provide a structured Claude work export or leave Claude out of discovery.' })

  const existingKeys = new Set([...input.existing_backlog, ...input.existing_calendar].flatMap((row) => [topic(row.topic_key || ''), topic(row.candidate_key || '')]).filter(Boolean))
  const existingTitles = new Set([...input.existing_backlog, ...input.existing_calendar].map((row) => row.title_fingerprint || (row.title ? sha(topic(row.title)) : '')).filter(Boolean))
  const occupied = new Set(input.existing_calendar.filter((row) => row.channel && validTime(row.scheduled_for || '')).map((row) => `${row.channel}:${dayKey(row.scheduled_for!)}`))
  const weekCounts = new Map<string, number>()
  const addWeek = (date: string) => weekCounts.set(weekKey(date), (weekCounts.get(weekKey(date)) || 0) + 1)
  input.existing_calendar.filter((row) => row.channel && validTime(row.scheduled_for || '') && !['cancelled'].includes(row.status || '')).forEach((row) => addWeek(row.scheduled_for!))
  const bufferStart = nowMs + SOCIAL_BACKLOG_POLICY.preparation_lead_days * DAY
  const bufferEnd = bufferStart + SOCIAL_BACKLOG_POLICY.ready_buffer_weeks * 7 * DAY
  const readyCount = input.existing_calendar.filter((row) => row.evidence_ready && validTime(row.scheduled_for || '') && Date.parse(row.scheduled_for!) >= bufferStart && Date.parse(row.scheduled_for!) < bufferEnd).length
  const needed = Math.max(0, SOCIAL_BACKLOG_POLICY.posts_per_week * SOCIAL_BACKLOG_POLICY.ready_buffer_weeks - readyCount)
  const candidates: SocialBacklogCandidate[] = []
  const seen = new Set<string>()
  const seenTitles = new Set<string>()

  for (const activity of [...input.activities].sort((a, b) => a.source_id.localeCompare(b.source_id))) {
    const key = topic(activity.topic_key)
    const reject = (reason: string, owner_action: string) => blockers.push({ source_id: activity.source_id, reason, owner_action })
    if (!key || !activity.title.trim() || !activity.project.trim() || !validTime(activity.observed_at) || Date.parse(activity.observed_at) > nowMs) { reject('Attributable activity metadata is incomplete.', 'Verify project, title, timestamp and stable topic identity.'); continue }
    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/i.test(activity.title)) { reject('Activity title contains private contact data.', 'Use a sanitized, approved title.'); continue }
    if (activity.source === 'claude_structured_export' && input.claude_export_status !== 'approved_structured') { reject('Claude source is not an approved structured export.', 'Obtain explicit export approval and a structured receipt.'); continue }
    const proofError = proofBlocker(activity)
    if (proofError) { reject(proofError, 'Attach a verifiable first-party commit, PR, document, screenshot or release.'); continue }
    if (activity.privacy !== 'public_safe' || !activity.privacy_approved_by?.trim()) { reject('Public-safe privacy classification is not approved.', 'Have the owner approve a sanitized public-safe summary; keep private material out.'); continue }
    if (!activity.claim_boundaries.length || activity.claim_boundaries.some((boundary) => !boundary.trim())) { reject('Claim boundaries are missing.', 'Record what the source does and does not establish.'); continue }
    const candidateKey = `topic-${sha(`${activity.project}:${key}`).slice(0, 40)}`
    const titleKey = topic(activity.title)
    if (existingKeys.has(key) || existingKeys.has(candidateKey) || seen.has(key) || existingTitles.has(sha(titleKey)) || seenTitles.has(titleKey)) { reject('Topic already exists in the backlog, calendar or this run.', 'Review the existing Social Content record instead of adding another.'); continue }
    const claimType = activity.claim_type || 'comparative'
    if (claimType !== 'first_party_accomplishment' && claimType !== 'comparative') { reject('Claim type is not supported.', 'Use an explicit first-party accomplishment or comparative claim type.'); continue }
    if (claimType === 'first_party_accomplishment') {
      const accomplishmentError = accomplishmentBlocker(activity, nowMs)
      if (accomplishmentError) { reject(accomplishmentError, 'Record a verified merged PR, matching first-party artifact digest, and explicit public-safe approval.'); continue }
    } else {
      const receipt = input.research.find((item) => topic(item.topic_key) === key)
      const researchError = researchBlocker(receipt, nowMs)
      if (researchError) { reject(researchError, 'Record fresh public sources, attribution and at least three comparable outlier URLs.'); continue }
    }
    if (candidates.length >= needed) { reject('Two-week evidence-ready buffer is already filled.', 'Recheck after the next calendar slot is consumed.'); continue }
    let slot: Date | null = null
    for (let days = SOCIAL_BACKLOG_POLICY.preparation_lead_days; days < SOCIAL_BACKLOG_POLICY.preparation_lead_days + 14; days++) {
      const next = new Date(nowMs + days * DAY)
      const weekday = next.getUTCDay()
      if (![1, 3, 5].includes(weekday)) continue
      const date = next.toISOString()
      if (occupied.has(`${activity.channel}:${dayKey(date)}`) || (weekCounts.get(weekKey(date)) || 0) >= SOCIAL_BACKLOG_POLICY.posts_per_week) continue
      slot = next
      break
    }
    if (!slot) { reject('No open calendar slot in the two-week buffer.', 'Clear a calendar conflict or adjust the cadence in an approved plan.'); continue }
    const scheduled = slot.toISOString()
    occupied.add(`${activity.channel}:${dayKey(scheduled)}`)
    addWeek(scheduled)
    seen.add(key)
    seenTitles.add(titleKey)
    const receipt = input.research.find((item) => topic(item.topic_key) === key)
    candidates.push({
      candidate_key: candidateKey,
      topic_key: key,
      title: activity.title,
      channel: activity.channel,
      source_ids: [activity.source_id],
      proof: activity.proof,
      privacy: 'public_safe',
      claim_boundaries: activity.claim_boundaries,
      claim_type: claimType,
      ...(claimType === 'first_party_accomplishment'
        ? { accomplishment_receipt_id: activity.accomplishment_receipt!.receipt_id, accomplishment_receipt: activity.accomplishment_receipt! }
        : { research_receipt_id: receipt!.receipt_id, research: receipt! }),
      preparation_due_at: new Date(slot.getTime() - SOCIAL_BACKLOG_POLICY.preparation_lead_days * DAY).toISOString(),
      suggested_for: scheduled,
      destination: 'social_topic_backlog_and_calendar_review',
      status: 'review_ready',
    })
  }

  if (candidates.length < needed) blockers.push({ source_id: 'buffer_gap', reason: `${needed - candidates.length} evidence-ready review slot(s) still lack qualified candidates.`, owner_action: 'Collect approved first-party accomplishment receipts or fresh public comparison receipts for more distinct topics.' })

  const proposedBacklogRows = candidates.map((candidate) => ({
    candidate_key: candidate.candidate_key,
    title: candidate.title,
    source_type: 'portfolio_work' as const,
    source_ids: candidate.source_ids,
    sensitivity: candidate.privacy,
    claim_boundaries: candidate.claim_boundaries,
    status: 'available' as const,
    metadata: {
      source_policy: candidate.claim_type === 'first_party_accomplishment' ? 'approved_first_party_accomplishment' : 'approved_first_party_proof_and_public_research',
      proof: candidate.proof,
      ...(candidate.claim_type === 'first_party_accomplishment' ? { accomplishment_receipt: candidate.accomplishment_receipt } : { public_research: candidate.research }),
      preparation_due_at: candidate.preparation_due_at,
      review_required: true,
    },
  }))
  const proposedCalendarRows = candidates.map((candidate) => ({
    channel: candidate.channel,
    campaign_phase: 'teach' as const,
    title: candidate.title,
    scheduled_for: candidate.suggested_for,
    due_status: 'planned' as const,
    authorization_status: 'pending' as const,
    autonomy_eligible: false as const,
    metadata: {
      source: 'social_backlog_orchestration_dry_run_v1',
      candidate_key: candidate.candidate_key,
      ...(candidate.claim_type === 'first_party_accomplishment' ? { accomplishment_receipt_id: candidate.accomplishment_receipt_id } : { research_receipt_id: candidate.research_receipt_id }),
      preparation_due_at: candidate.preparation_due_at,
      review_required: true,
    },
  }))

  return {
    version: 'social_backlog_orchestration_dry_run_v1' as const,
    generated_at: input.now,
    policy: SOCIAL_BACKLOG_POLICY,
    existing_ready_count: readyCount,
    target_ready_count: 6,
    projected_ready_count: readyCount + candidates.length,
    candidates,
    proposed_backlog_rows: proposedBacklogRows,
    proposed_calendar_rows: proposedCalendarRows,
    blockers,
    actions: candidates.length ? ['Review candidates in the existing Social Content backlog, then create pending calendar items through its normal workflow.'] : [],
    side_effects_performed: [] as string[],
  }
}
