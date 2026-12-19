import { brainLike, BRAIN_REQUIRED } from './social-open-brain'
import { collectSocialTopicSignals, type SourceSignal } from '@/lib/social-topic-backlog'
import { supabaseAdmin } from '@/lib/supabase'
import {
  buildApprovedSourceProjection,
  stableProductIdentity,
  type SocialTopicLifecycleStage,
  type SocialTopicSourceProjection,
} from '@/lib/social-topic-source-receipts'
import {
  buildTrendWorkRelevanceReport,
  collectApprovedPublicMomentumProjections,
  type TrendWorkRelevanceReport,
} from '@/lib/social-trend-work-join'
import { collectDirectGitHubActivityProjections } from '@/lib/social-github-activity'
import { approvedRepositoryEvidenceProjections } from '@/lib/social-repository-evidence'
import { collectOfficialLiveSignalPackets, persistPendingOfficialSignalPackets } from '@/lib/social-official-live-signals'
import { persistPendingPublicSignalMeasurements } from '@/lib/social-public-signal-producer'

export type CoverageSourceKey =
  | 'public_momentum'
  | 'codex_insights'
  | 'repository_documents'
  | 'github_development'
  | 'vercel_deployments'
  | 'operational_records'
  | 'meeting_summaries'
  | 'owned_media_summaries'
  | 'app_prototypes'
  | 'public_catalog'

export type CoverageSourceHealth = {
  key: CoverageSourceKey
  label: string
  status: 'ready' | 'blocked'
  freshness: 'fresh' | 'aging' | 'stale' | 'never'
  last_successful_scan: string | null
  scanned_at: string
  receipt_count: number
  product_count: number
  collector_failure: string | null
  recovery_action: string
}

export type ProductLifecycleCoverage = {
  product_identity: string
  label: string
  current_stage: SocialTopicLifecycleStage | null
  stages: SocialTopicLifecycleStage[]
  receipt_count: number
  source_groups: string[]
  latest_evidence_at: string | null
  gaps: string[]
  historical_gaps: string[]
  priority: boolean
  priority_order: number | null
  priority_source: 'approved_metadata' | 'fallback_seed' | null
}

export type SocialTopicLiveCoverage = {
  version: 'social_topic_live_coverage_v1'
  generated_at: string
  status: 'ready' | 'blocked'
  review_only: true
  source_policy: 'approved_privacy_safe_summaries_and_operational_receipts_only'
  sources: CoverageSourceHealth[]
  products: ProductLifecycleCoverage[]
  receipts: SocialTopicSourceProjection[]
  gaps: string[]
  historical_gaps: string[]
  blockers: string[]
  boundaries: string[]
  trend_work_relevance?: TrendWorkRelevanceReport
  official_signal_intake?: {
    pending_packet_count: number
    excluded: Array<{ source_url: string; reason: string; observed_at: string }>
    blockers: string[]
    measurement?: { packets_scanned: number; receipts_ready: number; outcomes: Array<{ packet_id: string; receipt_id: string | null; reason: string | null; owner: string }>; review_only: true }
  }
}

const SOURCE_LABELS: Record<CoverageSourceKey, string> = {
  public_momentum: 'Approved public news + social trends',
  codex_insights: 'Codex insights + approved Open Brain',
  repository_documents: 'Approved Portfolio repository evidence',
  github_development: 'GitHub development',
  vercel_deployments: 'Vercel deployments',
  operational_records: 'Convex + Supabase approved records',
  meeting_summaries: 'Approved meeting summaries',
  owned_media_summaries: 'Approved owned-media summaries',
  app_prototypes: 'App prototypes',
  public_catalog: 'Public catalog + site',
}

const RECOVERY_ACTIONS: Record<CoverageSourceKey, string> = {
  public_momentum: 'Add an approved public-news or social-trend receipt with an HTTPS source, stable topic and product identities, reviewer, and timestamp. Never copy raw private conversations or feeds.',
  codex_insights: 'Approve a privacy-safe Open Brain proposal, then refresh the owner-verified social projection. Never copy raw Codex conversations.',
  repository_documents: 'Review the repository evidence manifest and its approved summaries; never project raw private files, secrets, or unapproved inference.',
  github_development: 'Add a canonical public GitHub repository URL to the app prototype record and restore read-only GitHub API access. Development activity never proves deployment or release.',
  vercel_deployments: 'Record the preview or production deployment receipt on the canonical Agent Ops work item; do not infer deployment from a merged PR.',
  operational_records: 'Project an approved Convex or Supabase product receipt with provenance; do not read private operational rows into Social Content.',
  meeting_summaries: 'Review and approve a privacy-safe meeting summary with provenance and product identity. Never submit a transcript.',
  owned_media_summaries: 'Review and approve a derived owned-media summary in Content Intelligence. Do not expose raw source media or private notes.',
  app_prototypes: 'Add or update the canonical app prototype record with an accurate stage and public-safe description.',
  public_catalog: 'Publish or correct the canonical product, book, service, or public-site record before claiming public release.',
}

const ORDERED_STAGES: SocialTopicLifecycleStage[] = [
  'insight',
  'in_development',
  'preview_deployed',
  'production_deployed',
  'publicly_cataloged',
]

export const FALLBACK_PRIORITY_PRODUCT_IDENTITIES = [
  'dark_castle_chess',
  'accelerated',
  'agentified',
] as const

const FALLBACK_PRIORITY_PRODUCT_LABELS: Record<(typeof FALLBACK_PRIORITY_PRODUCT_IDENTITIES)[number], string> = {
  dark_castle_chess: 'Dark Castle Chess',
  accelerated: 'Accelerated',
  agentified: 'Agentified',
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function asString(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function strings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())) : []
}

function iso(value: unknown, fallback: string) {
  const candidate = asString(value)
  return Number.isFinite(Date.parse(candidate)) ? candidate : fallback
}

function freshness(lastSuccess: string | null, now: string): CoverageSourceHealth['freshness'] {
  if (!lastSuccess) return 'never'
  const age = Date.parse(now) - Date.parse(lastSuccess)
  if (!Number.isFinite(age)) return 'never'
  if (age <= 36 * 60 * 60 * 1000) return 'fresh'
  if (age <= 7 * 24 * 60 * 60 * 1000) return 'aging'
  return 'stale'
}

export function sourceSignalProjection(signal: SourceSignal): SocialTopicSourceProjection[] {
  if (signal.type === 'open_brain' || signal.kind.startsWith('open_brain')) return []
  const stage: SocialTopicLifecycleStage = signal.kind === 'app_prototype'
    ? signal.lifecycle_stage ?? 'preview_deployed'
    : signal.kind === 'amadutown_product' || signal.kind === 'amadutown_book' || signal.kind === 'amadutown_site_material'
      ? 'publicly_cataloged'
      : 'insight'
  const sourceGroup: CoverageSourceKey = signal.kind === 'meeting_summary'
    ? 'meeting_summaries'
    : signal.kind === 'owned_media_summary'
      ? 'owned_media_summaries'
      : signal.kind === 'app_prototype'
        ? 'app_prototypes'
        : 'public_catalog'
  const productIds = signal.product_ids.length > 0
    ? signal.product_ids
    : [stableProductIdentity(signal.label, signal.summary)]
  return productIds.map((productIdentity) => buildApprovedSourceProjection({
    sourceGroup,
    sourceKind: signal.kind,
    sourceId: signal.id,
    productIdentity,
    lifecycleStage: stage,
    label: signal.label,
    approvedSummary: signal.summary,
    privacyClassification: signal.receipt.privacy_classification,
    provenance: signal.receipt.provenance,
    approvedAt: signal.receipt.approved_at,
    approvedBy: signal.receipt.approved_by,
    observedAt: signal.date ?? signal.receipt.approved_at,
  }))
}

export function workItemCoverageProjections(rows: Record<string, unknown>[], now: string) {
  const projections: SocialTopicSourceProjection[] = []
  for (const row of rows) {
    const metadata = asRecord(row.metadata)
    const approvedReceipt = asRecord(metadata.source_coverage_receipt)
    const privacy = asString(approvedReceipt.privacy_classification)
    if (
      approvedReceipt.approval_status !== 'approved'
      || approvedReceipt.raw_content_included !== false
      || !['public_safe', 'client_safe_summary'].includes(privacy)
      || !asString(approvedReceipt.provenance)
      || !asString(approvedReceipt.approved_at)
      || !asString(approvedReceipt.approved_by)
      || !asString(approvedReceipt.approved_summary)
    ) continue
    const productIdentity = stableProductIdentity(
      approvedReceipt.product_identity,
      ...strings(approvedReceipt.product_ids),
    )
    if (productIdentity === 'unassigned_product') continue
    const label = asString(approvedReceipt.label) || productIdentity.replace(/_/g, ' ')
    const summary = asString(approvedReceipt.approved_summary)
    const observedAt = iso(row.updated_at, now)
    const approvedBy = asString(approvedReceipt.approved_by)
    const approvedAt = iso(approvedReceipt.approved_at, observedAt)
    const provenance = asString(approvedReceipt.provenance)
    const receiptPriority = asRecord(approvedReceipt.recurring_priority)
    const recurringPriority = receiptPriority.approval_status === 'approved' && typeof receiptPriority.enabled === 'boolean'
      ? receiptPriority
      : null
    const base = {
      sourceId: asString(row.id),
      productIdentity,
      label,
      approvedSummary: summary,
      privacyClassification: privacy as 'public_safe' | 'client_safe_summary',
      approvedAt,
      approvedBy,
      observedAt,
      metadata: {
        agent_work_item_status: row.status,
        approved_source_receipt: true,
        recurring_priority: recurringPriority,
      },
    }
    if (asString(row.branch_name) || row.pr_number || asString(row.pr_url)) {
      projections.push(buildApprovedSourceProjection({
        ...base,
        sourceGroup: 'github_development',
        sourceKind: 'agent_work_item_github',
        lifecycleStage: 'in_development',
        provenance: `${provenance}:agent_work_items:${asString(row.id)}:github`,
        evidenceUrl: asString(row.pr_url) || null,
      }))
    }
    const previewUrl = asString(metadata.vercel_preview_url) || asString(metadata.preview_url)
    const productionUrl = asString(metadata.vercel_production_url) || asString(metadata.production_url)
    if (previewUrl) {
      projections.push(buildApprovedSourceProjection({
        ...base,
        sourceGroup: 'vercel_deployments',
        sourceKind: 'vercel_preview_receipt',
        lifecycleStage: 'preview_deployed',
        provenance: `${provenance}:agent_work_items:${asString(row.id)}:vercel_preview`,
        evidenceUrl: previewUrl,
      }))
    }
    if (productionUrl || row.status === 'deployed') {
      projections.push(buildApprovedSourceProjection({
        ...base,
        sourceGroup: 'vercel_deployments',
        sourceKind: 'vercel_production_receipt',
        lifecycleStage: 'production_deployed',
        provenance: `${provenance}:agent_work_items:${asString(row.id)}:vercel_production`,
        evidenceUrl: productionUrl || null,
      }))
    }
    for (const store of ['convex', 'supabase'] as const) {
      const receipt = asRecord(metadata[`${store}_product_receipt`])
      if (receipt.status !== 'approved' || !asString(receipt.provenance)) continue
      projections.push(buildApprovedSourceProjection({
        ...base,
        sourceGroup: 'operational_records',
        sourceKind: `${store}_approved_product_record`,
        lifecycleStage: receipt.environment === 'production' ? 'production_deployed' : 'preview_deployed',
        approvedSummary: asString(receipt.summary) || summary,
        provenance: asString(receipt.provenance),
        approvedAt: iso(receipt.approved_at, observedAt),
        approvedBy: asString(receipt.approved_by) || approvedBy,
        evidenceUrl: asString(receipt.evidence_url) || null,
      }))
    }
  }
  return projections
}

function dedupeReceipts(receipts: SocialTopicSourceProjection[]) {
  const byId = new Map<string, SocialTopicSourceProjection>()
  for (const receipt of receipts) {
    const existing = byId.get(receipt.receipt_id)
    if (!existing) {
      byId.set(receipt.receipt_id, receipt)
      continue
    }
    const existingPriority = asRecord(asRecord(existing.metadata).recurring_priority)
    const incomingPriority = asRecord(asRecord(receipt.metadata).recurring_priority)
    const incomingHasDecision = incomingPriority.approval_status === 'approved' && typeof incomingPriority.enabled === 'boolean'
    const existingHasDecision = existingPriority.approval_status === 'approved' && typeof existingPriority.enabled === 'boolean'
    const metadata = { ...existing.metadata, ...receipt.metadata }
    if (!incomingHasDecision && existingHasDecision) metadata.recurring_priority = existingPriority
    byId.set(receipt.receipt_id, { ...receipt, metadata })
  }
  return [...byId.values()]
}

type RecurringPriorityConfig = {
  enabled: boolean
  order: number
  source: 'approved_metadata' | 'fallback_seed'
}

export function resolveRecurringPriority(receipts: SocialTopicSourceProjection[]) {
  const explicit = receipts
    .map((receipt) => {
      const metadata = asRecord(receipt.metadata)
      const priority = asRecord(metadata.recurring_priority)
      if (priority.approval_status !== 'approved' || typeof priority.enabled !== 'boolean') return null
      const rawOrder = Number(priority.order)
      return {
        product_identity: receipt.product_identity,
        enabled: priority.enabled,
        order: Number.isFinite(rawOrder) && rawOrder > 0 ? rawOrder : Number.MAX_SAFE_INTEGER,
        observed_at: receipt.observed_at,
      }
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => b.observed_at.localeCompare(a.observed_at))

  const resolved = new Map<string, RecurringPriorityConfig>()
  if (explicit.length === 0) {
    FALLBACK_PRIORITY_PRODUCT_IDENTITIES.forEach((identity, index) => resolved.set(identity, {
      enabled: true,
      order: index + 1,
      source: 'fallback_seed',
    }))
    return resolved
  }
  for (const item of explicit) {
    if (!resolved.has(item.product_identity)) resolved.set(item.product_identity, {
      enabled: item.enabled,
      order: item.order,
      source: 'approved_metadata',
    })
  }
  return resolved
}

function productCoverage(receipts: SocialTopicSourceProjection[]): ProductLifecycleCoverage[] {
  const recurringPriority = resolveRecurringPriority(receipts)
  const byProduct = new Map<string, SocialTopicSourceProjection[]>()
  for (const receipt of receipts) {
    byProduct.set(receipt.product_identity, [...(byProduct.get(receipt.product_identity) ?? []), receipt])
  }
  const products = [...byProduct.entries()].map(([productIdentity, evidence]): ProductLifecycleCoverage => {
    const stages = ORDERED_STAGES.filter((stage) => evidence.some((item) => item.lifecycle_stage === stage))
    const currentStage = stages[stages.length - 1] ?? 'insight'
    const historicalGaps: string[] = []
    const currentIndex = ORDERED_STAGES.indexOf(currentStage)
    for (const stage of ORDERED_STAGES.slice(0, currentIndex)) {
      if (!stages.includes(stage)) historicalGaps.push(`No recorded ${stage.replace(/_/g, ' ')} evidence`)
    }
    if (currentStage !== 'publicly_cataloged') historicalGaps.push('No public catalog/site release evidence')
    const priorityConfig = recurringPriority.get(productIdentity)
    const priority = priorityConfig?.enabled === true
    const fallbackIdentity = productIdentity as (typeof FALLBACK_PRIORITY_PRODUCT_IDENTITIES)[number]
    return {
      product_identity: productIdentity,
      label: FALLBACK_PRIORITY_PRODUCT_IDENTITIES.includes(fallbackIdentity)
        ? FALLBACK_PRIORITY_PRODUCT_LABELS[fallbackIdentity]
        : evidence[0].label,
      current_stage: currentStage,
      stages,
      receipt_count: evidence.length,
      source_groups: [...new Set(evidence.map((item) => item.source_group))].sort(),
      latest_evidence_at: evidence.map((item) => item.observed_at).sort().at(-1) ?? evidence[0].observed_at,
      gaps: [],
      historical_gaps: historicalGaps,
      priority,
      priority_order: priority ? priorityConfig?.order ?? null : null,
      priority_source: priority ? priorityConfig?.source ?? null : null,
    }
  })
  for (const productIdentity of FALLBACK_PRIORITY_PRODUCT_IDENTITIES) {
    if (recurringPriority.get(productIdentity)?.source !== 'fallback_seed') continue
    if (byProduct.has(productIdentity)) continue
    products.push({
      product_identity: productIdentity,
      label: FALLBACK_PRIORITY_PRODUCT_LABELS[productIdentity],
      current_stage: null,
      stages: [],
      receipt_count: 0,
      source_groups: [],
      latest_evidence_at: null,
      gaps: ['No approved privacy-safe source receipt'],
      historical_gaps: [],
      priority: true,
      priority_order: recurringPriority.get(productIdentity)?.order ?? null,
      priority_source: 'fallback_seed',
    })
  }
  return products.sort((a, b) => {
    if (a.priority || b.priority) {
      if (!a.priority) return 1
      if (!b.priority) return -1
      const orderDifference = (a.priority_order ?? Number.MAX_SAFE_INTEGER) - (b.priority_order ?? Number.MAX_SAFE_INTEGER)
      if (orderDifference !== 0) return orderDifference
      return a.label.localeCompare(b.label)
    }
    return (b.latest_evidence_at ?? '').localeCompare(a.latest_evidence_at ?? '')
  })
}

export function buildLiveCoverage(input: {
  generatedAt: string
  receipts: SocialTopicSourceProjection[]
  brainReceipts?: SocialTopicSourceProjection[]
  collectorFailures?: Partial<Record<CoverageSourceKey, string>>
  persistedScans?: Array<Record<string, unknown>>
}): SocialTopicLiveCoverage {
  const receipts = dedupeReceipts([...input.receipts.filter(row => !brainLike(row)), ...(input.brainReceipts ?? [])])
  const persisted = new Map((input.persistedScans ?? []).map((scan) => [asString(scan.source_group), scan]))
  const sources = (Object.keys(SOURCE_LABELS) as CoverageSourceKey[]).map((key): CoverageSourceHealth => {
    const matching = receipts.filter((receipt) => receipt.source_group === key)
    const prior = persisted.get(key)
    const failure = input.collectorFailures?.[key] ?? (key === 'codex_insights' && !matching.length ? BRAIN_REQUIRED : null)
    const latestEvidence = matching.map((item) => item.observed_at).sort().at(-1) ?? null
    const lastSuccess = failure
      ? asString(prior?.last_successful_scan_at) || null
      : input.generatedAt
    return {
      key,
      label: SOURCE_LABELS[key],
      status: failure ? 'blocked' : 'ready',
      freshness: freshness(key === 'codex_insights' ? latestEvidence : lastSuccess || latestEvidence, input.generatedAt),
      last_successful_scan: lastSuccess || latestEvidence,
      scanned_at: input.generatedAt,
      receipt_count: matching.length,
      product_count: new Set(matching.map((item) => item.product_identity)).size,
      collector_failure: failure,
      recovery_action: RECOVERY_ACTIONS[key],
    }
  })
  const products = productCoverage(receipts)
  const trendWorkRelevance = buildTrendWorkRelevanceReport(receipts, input.generatedAt)
  const gaps = products.flatMap((product) => product.gaps.map((gap) => `${product.label}: ${gap}`))
  const historicalGaps = products.flatMap((product) => product.historical_gaps.map((gap) => `${product.label}: ${gap}`))
  const blockers = sources
    .filter((source) => source.status === 'blocked')
    .map((source) => `${source.label}: ${source.collector_failure}`)
  if (receipts.length === 0) blockers.push('No approved source receipts are available. Candidate creation remains blocked.')
  blockers.push(...gaps)
  return {
    version: 'social_topic_live_coverage_v1',
    generated_at: input.generatedAt,
    status: blockers.length > 0 ? 'blocked' : 'ready',
    review_only: true,
    source_policy: 'approved_privacy_safe_summaries_and_operational_receipts_only',
    sources,
    products,
    receipts,
    gaps,
    historical_gaps: historicalGaps,
    blockers,
    boundaries: [
      'Raw Codex conversations, meeting transcripts, owned-media source files, secrets, and unrelated task data are never collected.',
      'A branch or pull request proves development, not deployment.',
      'A preview proves preview deployment, not production or public release.',
      'Candidate creation stays review-only and fails closed without approval, provenance, privacy classification, and receipts.',
      'Trend-to-work joins create backlog candidates only; they never generate copy, approve content, call media providers, create platform drafts, schedule, publish, or post.',
    ],
    trend_work_relevance: trendWorkRelevance,
  }
}

async function readPersistedCoverage() {
  const [receiptResult, scanResult] = await Promise.all([
    supabaseAdmin.from('social_topic_source_receipts').select('*').eq('approval_status', 'approved').order('observed_at', { ascending: false }).limit(500),
    supabaseAdmin.from('social_topic_source_scans').select('*'),
  ])
  return {
    receipts: receiptResult.error ? [] : (receiptResult.data ?? []) as SocialTopicSourceProjection[],
    scans: scanResult.error ? [] : (scanResult.data ?? []) as Array<Record<string, unknown>>,
    receiptReadError: receiptResult.error?.message ?? null,
  }
}

export async function collectLiveSocialTopicCoverage(options: { persist?: boolean } = {}) {
  const generatedAt = new Date().toISOString()
  const collectorFailures: Partial<Record<CoverageSourceKey, string>> = {}
  const [persisted, socialResult, workItemResult, githubResult, momentumResult, officialResult] = await Promise.all([
    readPersistedCoverage(),
    collectSocialTopicSignals().catch((error) => {
      collectorFailures.meeting_summaries = error instanceof Error ? error.message : 'approved_summary_collection_failed'
      return { signals: [] as SourceSignal[], sourceCollections: [] }
    }),
    supabaseAdmin.from('agent_work_items')
      .select('id, title, objective, status, branch_name, pr_number, pr_url, validation_summary, metadata, updated_at')
      .not('status', 'eq', 'cancelled')
      .order('updated_at', { ascending: false })
      .limit(250),
    collectDirectGitHubActivityProjections().catch((error) => {
      collectorFailures.github_development = error instanceof Error ? error.message : 'direct_github_activity_collection_failed'
      return { projections: [], blockers: [], repositories_scanned: 0, private_repositories_rejected: 0, private_repositories_summarized: 0, read_only: true as const }
    }),
    collectApprovedPublicMomentumProjections().catch((error) => {
      collectorFailures.public_momentum = error instanceof Error ? error.message : 'approved_public_momentum_collection_failed'
      return { projections: [], blockers: [], approved_records_scanned: 0, read_only: true as const }
    }),
    collectOfficialLiveSignalPackets({ observedAt: generatedAt }).catch((error) => ({
      packets: [], excluded: [], blockers: [error instanceof Error ? error.message : 'official_signal_collection_failed'],
      read_only: true as const, review_only: true as const,
    })),
  ])

  for (const collection of socialResult.sourceCollections) {
    if (collection.status !== 'blocked') continue
    const key = collection.source_group === 'open_brain'
      ? 'codex_insights'
      : collection.source_group === 'meeting_summaries'
        ? 'meeting_summaries'
        : collection.source_group === 'owned_media_summaries'
          ? 'owned_media_summaries'
          : collection.source_group === 'app_prototypes'
            ? 'app_prototypes'
            : 'public_catalog'
    collectorFailures[key] = collection.blocker ?? `${collection.source_group}_collection_failed`
  }
  if (persisted.receiptReadError) collectorFailures.codex_insights = persisted.receiptReadError
  if (workItemResult.error) {
    collectorFailures.github_development = workItemResult.error.message
    collectorFailures.vercel_deployments = workItemResult.error.message
    collectorFailures.operational_records = workItemResult.error.message
  }
  if (githubResult.blockers.length > 0) collectorFailures.github_development = githubResult.blockers.join(' ')
  if (momentumResult.blockers.length > 0) collectorFailures.public_momentum = momentumResult.blockers.join(' ')
  if (officialResult.blockers.length > 0) collectorFailures.public_momentum = [
    collectorFailures.public_momentum, ...officialResult.blockers,
  ].filter(Boolean).join(' ')

  const liveReceipts = socialResult.signals.flatMap(sourceSignalProjection)
  const workReceipts = workItemResult.error ? [] : workItemCoverageProjections((workItemResult.data ?? []) as Record<string, unknown>[], generatedAt)
  const repositoryReceipts = approvedRepositoryEvidenceProjections(generatedAt)
  const collectedReceipts = [
    ...githubResult.projections,
    ...momentumResult.projections,
    ...repositoryReceipts,
  ]
  // Intake lands in the existing research inbox before any candidate report is
  // projected. Pending packets cannot enter the approved-momentum query.
  if (options.persist) await persistPendingOfficialSignalPackets(officialResult.packets)
  const measurement = options.persist ? await persistPendingPublicSignalMeasurements(generatedAt) : undefined
  const report = buildLiveCoverage({
    brainReceipts: 'brainReceipts' in socialResult ? socialResult.brainReceipts : [],
    generatedAt,
    receipts: [...persisted.receipts, ...liveReceipts, ...workReceipts, ...collectedReceipts],
    collectorFailures,
    persistedScans: persisted.scans,
  })
  report.official_signal_intake = {
    pending_packet_count: officialResult.packets.length,
    excluded: officialResult.excluded,
    blockers: officialResult.blockers,
    ...(measurement ? { measurement } : {}),
  }

  if (options.persist) {
    if (liveReceipts.length > 0 || workReceipts.length > 0 || collectedReceipts.length > 0) {
      const { error } = await supabaseAdmin.from('social_topic_source_receipts')
        .upsert(dedupeReceipts([...liveReceipts, ...workReceipts, ...collectedReceipts]), { onConflict: 'receipt_id' })
      if (error) throw new Error(`coverage_receipt_persist_failed:${error.message}`)
    }
    const scans = report.sources.map((source) => ({
      source_group: source.key,
      status: source.status,
      scanned_at: source.scanned_at,
      last_successful_scan_at: source.last_successful_scan,
      receipt_count: source.receipt_count,
      product_count: source.product_count,
      collector_failure: source.collector_failure,
      recovery_action: source.recovery_action,
      metadata: { freshness: source.freshness, coverage_version: report.version,
        ...(source.key === 'public_momentum' ? { official_signal_intake: report.official_signal_intake } : {}) },
      updated_at: generatedAt,
    }))
    const { error } = await supabaseAdmin.from('social_topic_source_scans')
      .upsert(scans, { onConflict: 'source_group' })
    if (error) throw new Error(`coverage_scan_persist_failed:${error.message}`)
  }

  return report
}
