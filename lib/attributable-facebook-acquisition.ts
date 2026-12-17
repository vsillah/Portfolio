import {
  baselineReceiptSha256,
  evaluateAttributablePerformance,
  type Baseline,
  type PerformanceObservation,
  type PerformanceReceipt,
} from './attributable-performance-evidence'
import { validatePublicSignalMeasurement, type PublicSignalMeasurementReceipt } from './social-public-signal-measurement'
import { createHash } from 'node:crypto'

export const FACEBOOK_REQUIRED_OBSERVATIONS = 6
export const FACEBOOK_REQUIRED_COMPARABLES = 5
export const FACEBOOK_DECISION_WINDOW_MS = 7 * 86_400_000

type RecordValue = Record<string, unknown>

export type FacebookTrustedProvenance = {
  authority: 'approved_local_redacted_record'
  exact_bytes_sha256: string
  source_record_id: string
  captured_at: string
  window_start: string
  window_end: string
  source_policy_id: string
  normalized_record_sha256: string
  baseline_receipt_sha256: string
  privacy_cleared: true
  rights_cleared: true
}

export type FacebookRetainedObservation = {
  observation: PerformanceObservation
  trusted_provenance: FacebookTrustedProvenance
}

export type FacebookRedactedCounts = {
  retained_records: number
  eligible_records: number
  zero_metric_records: number
}

export type FacebookAcquisitionBlockerCode =
  | 'missing_candidate'
  | 'missing_comparables'
  | 'malformed_record'
  | 'raw_export_present'
  | 'wrong_platform_or_format'
  | 'noncanonical_object'
  | 'duplicate_object'
  | 'window_not_exactly_seven_days'
  | 'observation_not_current'
  | 'metric_or_denominator_invalid'
  | 'audience_not_measured'
  | 'trusted_provenance_invalid'
  | 'validator_blocked'
  | 'redacted_count_mismatch'
  | 'public_signal_missing_or_invalid'

export type FacebookAcquisitionBlocker = { code: FacebookAcquisitionBlockerCode; count: number }

export type FacebookAcquisitionResult = {
  status: 'Scored' | 'Unscored'
  qualification: 'performance_evidence' | 'missing_evidence' | 'invalid_evidence'
  counts: {
    required_observations: 6
    required_comparables: 5
    supplied_observations: number
    structurally_valid_observations: number
    missing_observations: number
    zero_metric_observations: number
    eligible_observations: number
    eligible_comparables: number
  }
  blockers: FacebookAcquisitionBlocker[]
  validator: {
    status: 'Scored' | 'Unscored' | 'not_run'
    score: number | null
    outlier_verdict: PerformanceReceipt['outlier_verdict'] | 'not_run'
    included_count: number
    excluded_count: number
    blocker_count: number
    receipt_sha256: string | null
  }
  redacted_count_check: {
    provided: boolean
    matches_structure: boolean | null
    contributes_to_qualification: false
  }
  public_signal: { provided: boolean; valid: boolean; reason: string | null }
  raw_response_accessed: false
  external_actions_enabled: false
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const sha256 = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const time = (value: unknown) => text(value) && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null
const record = (value: unknown): RecordValue | null => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : null

function normalizedRecordSha256(observation: PerformanceObservation, baseline: Baseline | null) {
  const normalized = JSON.stringify({ observation, baseline_receipt_sha256: baseline ? baselineReceiptSha256(baseline) : null })
  return createHash('sha256').update(normalized).digest('hex')
}

export function facebookNormalizedRecordSha256(observation: PerformanceObservation, baseline: Baseline | null) {
  return normalizedRecordSha256(observation, baseline)
}

function canonicalFacebookObject(observation: PerformanceObservation) {
  try {
    const parsed = new URL(observation.object_url)
    if (parsed.protocol !== 'https:' || !['facebook.com', 'www.facebook.com'].includes(parsed.hostname.toLowerCase()) || parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash) return false
    const match = parsed.pathname.match(/^\/([^/]+)\/posts\/(\d+|pfbid[A-Za-z0-9]+)\/?$/)
    return Boolean(match && match[2] === observation.object_id)
  } catch {
    return false
  }
}

function shallowObservation(value: unknown): value is PerformanceObservation {
  const item = record(value)
  const metric = record(item?.metric)
  const audience = record(item?.audience)
  const window = record(item?.observation_window)
  return Boolean(item && item.platform === 'facebook' && item.format === 'image'
    && text(item.object_id) && text(item.object_url) && text(item.account_id) && text(item.account_url)
    && text(item.published_at) && text(item.observed_at) && text(window?.start) && text(window?.end)
    && text(metric?.name) && typeof metric?.value === 'number' && text(metric?.denominator_name)
    && typeof metric?.denominator === 'number' && typeof audience?.subscribers_or_followers === 'number'
    && text(audience?.observed_at) && text(item.raw_response_sha256) && !('raw_response' in item)
    && item.source_class === 'owned_first_party' && record(item.provenance) && record(item.policy) && record(item.rights) && record(item.rollback))
}

function add(counts: Map<FacebookAcquisitionBlockerCode, number>, code: FacebookAcquisitionBlockerCode, amount = 1) {
  counts.set(code, (counts.get(code) ?? 0) + amount)
}

function trusted(recordValue: FacebookRetainedObservation, baseline: Baseline | null) {
  const observation = recordValue.observation
  const proof = recordValue.trusted_provenance
  return proof?.authority === 'approved_local_redacted_record'
    && sha256(proof.exact_bytes_sha256) && proof.exact_bytes_sha256 === observation.raw_response_sha256
    && proof.source_record_id === observation.provenance.record_id
    && proof.source_policy_id === observation.policy.policy_id
    && proof.normalized_record_sha256 === normalizedRecordSha256(observation, baseline)
    && proof.baseline_receipt_sha256 === (baseline ? baselineReceiptSha256(baseline) : '')
    && proof.window_start === observation.observation_window.start
    && proof.window_end === observation.observation_window.end
    && time(proof.captured_at) !== null && proof.privacy_cleared === true && proof.rights_cleared === true
}

function inspect(recordValue: unknown, baseline: Baseline | null, evaluatedAt: number, blockers: Map<FacebookAcquisitionBlockerCode, number>): PerformanceObservation | null {
  const item = record(recordValue)
  if (item && 'raw_response' in item) { add(blockers, 'raw_export_present'); return null }
  if (!item || !shallowObservation(item.observation)) { add(blockers, 'malformed_record'); return null }
  const observation = item.observation
  if (observation.platform !== 'facebook' || observation.format !== 'image') add(blockers, 'wrong_platform_or_format')
  if (!canonicalFacebookObject(observation)) add(blockers, 'noncanonical_object')
  const published = time(observation.published_at)
  const observed = time(observation.observed_at)
  const start = time(observation.observation_window.start)
  const end = time(observation.observation_window.end)
  if (published === null || start !== published || end === null || end - start !== FACEBOOK_DECISION_WINDOW_MS) add(blockers, 'window_not_exactly_seven_days')
  if (observed === null || observed < (end ?? Infinity) || observed > evaluatedAt || evaluatedAt - observed > FACEBOOK_DECISION_WINDOW_MS) add(blockers, 'observation_not_current')
  if (!Number.isFinite(observation.metric.value) || observation.metric.value < 0 || !Number.isFinite(observation.metric.denominator) || observation.metric.denominator <= 0) add(blockers, 'metric_or_denominator_invalid')
  if (!Number.isFinite(observation.audience.subscribers_or_followers) || observation.audience.subscribers_or_followers < 0 || time(observation.audience.observed_at) === null) add(blockers, 'audience_not_measured')
  if (!trusted(item as FacebookRetainedObservation, baseline)) add(blockers, 'trusted_provenance_invalid')
  return observation
}

function summarizeReceipt(receipt: PerformanceReceipt | null) {
  return receipt ? {
    status: receipt.status, score: receipt.score, outlier_verdict: receipt.outlier_verdict,
    included_count: receipt.included_record_ids.length, excluded_count: receipt.excluded.length,
    blocker_count: receipt.blockers.length, receipt_sha256: receipt.receipt_sha256,
  } : { status: 'not_run' as const, score: null, outlier_verdict: 'not_run' as const, included_count: 0, excluded_count: 0, blocker_count: 0, receipt_sha256: null }
}

/**
 * Qualifies only retained, already-normalized redacted observations. It never
 * accepts or reads raw platform responses and never treats redacted counts as
 * performance evidence.
 */
export function qualifyFacebookAcquisition(input: {
  candidate: FacebookRetainedObservation | null
  comparables: FacebookRetainedObservation[]
  baselines: Baseline[]
  evaluated_at: string
  existing_redacted_counts?: FacebookRedactedCounts
  public_signal?: {
    stored: unknown
    submitted: unknown
    coverage_identity: string
    official_source_url: string
  }
}): FacebookAcquisitionResult {
  const blockers = new Map<FacebookAcquisitionBlockerCode, number>()
  const evaluatedAt = time(input.evaluated_at)
  const supplied = (input.candidate ? 1 : 0) + input.comparables.length
  const missing = Math.max(0, FACEBOOK_REQUIRED_OBSERVATIONS - supplied)
  if (!input.candidate) add(blockers, 'missing_candidate')
  if (input.comparables.length < FACEBOOK_REQUIRED_COMPARABLES) add(blockers, 'missing_comparables', FACEBOOK_REQUIRED_COMPARABLES - input.comparables.length)
  if (evaluatedAt === null) add(blockers, 'observation_not_current')
  const seen = new Set<string>()
  const baselineFor = (item: unknown) => {
    const observation = record(item)?.observation as Partial<PerformanceObservation> | undefined
    return input.baselines.find(baseline => baseline.baseline_id === observation?.baseline_id) ?? null
  }
  const observations = [input.candidate, ...input.comparables].map((item) => {
    if (!item) { if (item !== input.candidate) add(blockers, 'malformed_record'); return null }
    return evaluatedAt !== null ? inspect(item, baselineFor(item), evaluatedAt, blockers) : null
  })
  for (const observation of observations) {
    if (!observation) continue
    const key = `${observation.object_id}|${observation.object_url}`
    if (seen.has(key)) add(blockers, 'duplicate_object')
    seen.add(key)
  }
  const valid = observations.filter((item): item is PerformanceObservation => item !== null)
  const zeroMetric = valid.filter(item => item.metric.value === 0).length
  const redacted = input.existing_redacted_counts
  const redactedMatches = redacted ? redacted.retained_records === supplied && redacted.zero_metric_records === zeroMetric : null
  if (redacted && !redactedMatches) add(blockers, 'redacted_count_mismatch')
  const publicSignal = input.public_signal
    ? validatePublicSignalMeasurement({ stored: input.public_signal.stored, submitted: input.public_signal.submitted,
      coverageIdentity: input.public_signal.coverage_identity, officialSourceUrl: input.public_signal.official_source_url,
      now: input.evaluated_at })
    : { valid: false as const, reason: 'measurement_receipt_missing_or_mismatched' }
  if (!publicSignal.valid) add(blockers, 'public_signal_missing_or_invalid')
  let receipt: PerformanceReceipt | null = null
  if (input.candidate && valid.length === supplied && evaluatedAt !== null && blockers.size === 0) {
    receipt = evaluateAttributablePerformance({ candidate: valid[0], comparables: valid.slice(1), baselines: input.baselines, evaluated_at: input.evaluated_at })
    if (receipt.blockers.length) add(blockers, 'validator_blocked', receipt.blockers.length)
  }
  const eligible = receipt?.status === 'Scored' ? valid.length : 0
  const resultStatus = receipt?.status === 'Scored' && publicSignal.valid && blockers.size === 0 ? 'Scored' : 'Unscored'
  return {
    status: resultStatus,
    qualification: resultStatus === 'Scored' ? 'performance_evidence' : missing ? 'missing_evidence' : 'invalid_evidence',
    counts: {
      required_observations: FACEBOOK_REQUIRED_OBSERVATIONS, required_comparables: FACEBOOK_REQUIRED_COMPARABLES,
      supplied_observations: supplied, structurally_valid_observations: valid.length, missing_observations: missing,
      zero_metric_observations: zeroMetric, eligible_observations: eligible, eligible_comparables: Math.max(0, eligible - 1),
    },
    blockers: [...blockers.entries()].map(([code, count]) => ({ code, count })),
    validator: summarizeReceipt(receipt),
    redacted_count_check: { provided: Boolean(redacted), matches_structure: redactedMatches, contributes_to_qualification: false },
    public_signal: { provided: Boolean(input.public_signal), valid: publicSignal.valid, reason: publicSignal.valid ? null : publicSignal.reason },
    raw_response_accessed: false, external_actions_enabled: false,
  }
}
