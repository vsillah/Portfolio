import {
  baselineReceiptSha256,
  evaluateAttributablePerformance,
  OUTLIER_SCORE_THRESHOLD,
  ATTRIBUTABLE_PERFORMANCE_VERSION,
  type Baseline,
  type PerformanceObservation,
  type PerformanceReceipt,
} from './attributable-performance-evidence'
import { validatePublicSignalMeasurement } from './social-public-signal-measurement'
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

export type FacebookAcquisitionCoverage = {
  account_id: string
  account_url: string
  official_post_url: string
  current_source_policy_sha256: string
  coverage_receipt_sha256: string
  coverage_identity: string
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
  | 'approved_packet_digest_missing_or_mismatched'
  | 'account_ownership_mismatch'
  | 'baseline_time_invalid'
  | 'raw_key_present'
  | 'outlier_below_threshold'
  | 'baseline_invalid'
  | 'nonperformance_evidence'
  | 'excluded_comparable'
  | 'duplicate_provenance'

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

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]))
  return value
}

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
}

function normalizedRecordSha256(observation: PerformanceObservation, baseline: Baseline | null) {
  return digest({ observation, baseline_receipt_sha256: baseline ? baselineReceiptSha256(baseline) : null })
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

function canonicalFacebookAccount(value: string) {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && parsed.hostname === 'www.facebook.com' && !parsed.port && !parsed.username && !parsed.password && !parsed.search && !parsed.hash
      && /^\/[^/]+\/?$/.test(parsed.pathname)
  } catch { return false }
}

function facebookOwner(value: string) {
  try {
    const parsed = new URL(value)
    return parsed.pathname.split('/').filter(Boolean)[0] ?? null
  } catch { return null }
}

function hasRawOnlyKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasRawOnlyKey)
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(([key, item]) => /^(?:raw_response|raw_export|raw_bytes|access_token|accessToken|credential|secret)$/i.test(key) || hasRawOnlyKey(item))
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
    && proof.captured_at === observation.provenance.captured_at
    && time(proof.captured_at) !== null && proof.privacy_cleared === true && proof.rights_cleared === true
}

function inspect(recordValue: unknown, baseline: Baseline | null, coverage: FacebookAcquisitionCoverage | null, evaluatedAt: number, blockers: Map<FacebookAcquisitionBlockerCode, number>): PerformanceObservation | null {
  const item = record(recordValue)
  if (hasRawOnlyKey(item)) { add(blockers, 'raw_key_present'); return null }
  if (!item || !shallowObservation(item.observation)) { add(blockers, 'malformed_record'); return null }
  const observation = item.observation
  if (observation.platform !== 'facebook' || observation.format !== 'image') add(blockers, 'wrong_platform_or_format')
  if (!canonicalFacebookObject(observation) || observation.source_url !== observation.object_url) add(blockers, 'noncanonical_object')
  if (!coverage || observation.account_id !== coverage.account_id || observation.account_url !== coverage.account_url || !canonicalFacebookAccount(observation.account_url)
    || facebookOwner(observation.account_url) !== facebookOwner(observation.object_url)) add(blockers, 'account_ownership_mismatch')
  const published = time(observation.published_at)
  const observed = time(observation.observed_at)
  const start = time(observation.observation_window.start)
  const end = time(observation.observation_window.end)
  if (published === null || start !== published || end === null || end - start !== FACEBOOK_DECISION_WINDOW_MS) add(blockers, 'window_not_exactly_seven_days')
  if (observed === null || observed < (end ?? Infinity) || observed > evaluatedAt || evaluatedAt - observed >= FACEBOOK_DECISION_WINDOW_MS) add(blockers, 'observation_not_current')
  if (baseline && (time(baseline.observed_at) === null || time(baseline.computed_at) === null || time(baseline.observed_at)! > time(baseline.computed_at)! || time(baseline.computed_at)! > evaluatedAt)) add(blockers, 'baseline_time_invalid')
  if (!Number.isFinite(observation.metric.value) || observation.metric.value < 0 || !Number.isFinite(observation.metric.denominator) || observation.metric.denominator <= 0) add(blockers, 'metric_or_denominator_invalid')
  if (!Number.isFinite(observation.audience.subscribers_or_followers) || observation.audience.subscribers_or_followers < 0 || time(observation.audience.observed_at) === null || time(observation.audience.observed_at)! > evaluatedAt) add(blockers, 'audience_not_measured')
  const provenance = observation.provenance as RecordValue
  const policy = observation.policy as RecordValue
  const rights = observation.rights as RecordValue
  const rollback = observation.rollback as RecordValue
  if (!text(provenance.record_id) || time(provenance.captured_at) === null || !text(provenance.method)
    || policy.approved !== true || policy.source_class !== 'owned_first_party' || policy.source_class !== observation.source_class
    || policy.platform !== 'facebook' || policy.format !== 'image' || policy.object_id !== observation.object_id
    || policy.observation_id !== provenance.record_id || policy.policy_version !== observation.source_policy_version
    || policy.evidence_version !== observation.evidence_version || observation.scoring_version !== ATTRIBUTABLE_PERFORMANCE_VERSION
    || !text(observation.baseline_id) || !text(observation.baseline_version) || !text(observation.evidence_version) || !text(observation.source_policy_version)
    || !text(observation.cohort_id) || !text(observation.collector_version)
    || policy.expiry_basis !== 'approved_source_class_policy' || time(policy.issued_at) === null
    || time(policy.expires_at) === null || time(policy.issued_at)! > evaluatedAt || time(policy.expires_at)! <= evaluatedAt || time(policy.issued_at)! >= time(policy.expires_at)!
    || rights.privacy_cleared !== true || rights.rights_cleared !== true || !text(rights.rights_basis)
    || !text(rollback.historical_record_id) || !text(rollback.procedure)) add(blockers, 'trusted_provenance_invalid')
  if (!trusted(item as FacebookRetainedObservation, baseline)
    || (time((item as FacebookRetainedObservation).trusted_provenance.captured_at) ?? Infinity) > evaluatedAt
    || (time((item as FacebookRetainedObservation).trusted_provenance.captured_at) ?? -Infinity) < (observed ?? Infinity)) add(blockers, 'trusted_provenance_invalid')
  if (observation.evidence_use !== 'performance' || observation.performance_weight !== 1) add(blockers, 'nonperformance_evidence')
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
  coverage?: FacebookAcquisitionCoverage
  public_signal?: {
    stored: unknown
    submitted: unknown
    coverage_identity: string
    official_source_url: string
  }
}, approvedPacketDigest?: string): FacebookAcquisitionResult {
  const blockers = new Map<FacebookAcquisitionBlockerCode, number>()
  if (hasRawOnlyKey(input.baselines) || hasRawOnlyKey(input.coverage) || hasRawOnlyKey(input.public_signal)) add(blockers, 'raw_key_present')
  const evaluatedAt = time(input.evaluated_at)
  const baselineIds = new Set<string>()
  for (const baseline of input.baselines) {
    const contributions = record(baseline)?.contributions
    const validContributions = Array.isArray(contributions) && contributions.length >= FACEBOOK_REQUIRED_COMPARABLES && contributions.every((item) => {
      const row = record(item)
      return Boolean(row && text(row.record_id) && sha256(row.raw_response_sha256) && text(row.account_id) && row.platform === 'facebook' && row.format === 'image' && text(row.metric_name) && text(row.denominator_name) && typeof row.metric_value === 'number' && row.metric_value >= 0 && typeof row.denominator === 'number' && row.denominator > 0)
    })
    if (!baseline || !text(baseline.baseline_id) || baselineIds.has(baseline.baseline_id) || !validContributions) add(blockers, 'baseline_invalid')
    else baselineIds.add(baseline.baseline_id)
  }
  const supplied = (input.candidate ? 1 : 0) + input.comparables.length
  const missing = Math.max(0, FACEBOOK_REQUIRED_OBSERVATIONS - supplied)
  if (!input.candidate) add(blockers, 'missing_candidate')
  if (input.comparables.length < FACEBOOK_REQUIRED_COMPARABLES) add(blockers, 'missing_comparables', FACEBOOK_REQUIRED_COMPARABLES - input.comparables.length)
  if (evaluatedAt === null) add(blockers, 'observation_not_current')
  const seen = new Set<string>()
  const seenObjectIds = new Set<string>()
  const baselineFor = (item: unknown) => {
    const observation = record(item)?.observation as Partial<PerformanceObservation> | undefined
    return input.baselines.find(baseline => baseline && baseline.baseline_id === observation?.baseline_id) ?? null
  }
  const observations = [input.candidate, ...input.comparables].map((item) => {
    if (!item) { if (item !== input.candidate) add(blockers, 'malformed_record'); return null }
    return evaluatedAt !== null ? inspect(item, baselineFor(item), input.coverage ?? null, evaluatedAt, blockers) : null
  })
  for (const observation of observations) {
    if (!observation) continue
    const key = `${observation.object_id}|${observation.object_url}`
    if (seen.has(key) || seenObjectIds.has(observation.object_id)) add(blockers, 'duplicate_object')
    seen.add(key)
    seenObjectIds.add(observation.object_id)
  }
  const valid = observations.filter((item): item is PerformanceObservation => item !== null)
  const provenanceIds = new Set<string>()
  for (const observation of valid) {
    const id = observation.provenance.record_id
    if (provenanceIds.has(id)) add(blockers, 'duplicate_provenance')
    provenanceIds.add(id)
  }
  const zeroMetric = valid.filter(item => item.metric.value === 0).length
  const redacted = input.existing_redacted_counts
  const redactedMatches = redacted ? redacted.retained_records === supplied && redacted.eligible_records === valid.length && redacted.zero_metric_records === zeroMetric : null
  if (redacted && !redactedMatches) add(blockers, 'redacted_count_mismatch')
  const coverage = input.coverage ?? null
  const candidatePolicy = record(input.candidate?.observation?.policy)
  const candidateApproval = record(candidatePolicy?.approval)
  const coverageValid = !input.candidate || Boolean(coverage && text(coverage.account_id) && canonicalFacebookAccount(coverage.account_url)
    && text(coverage.coverage_identity) && canonicalFacebookObject(input.candidate.observation)
    && coverage.official_post_url === input.candidate.observation.object_url
    && input.candidate.observation.account_id === coverage.account_id
    && input.candidate.observation.account_url === coverage.account_url
    && candidateApproval?.policy_sha256 === coverage.current_source_policy_sha256
    && sha256(coverage.current_source_policy_sha256) && sha256(coverage.coverage_receipt_sha256))
  if (!coverageValid) add(blockers, 'account_ownership_mismatch')
  const publicSignal = input.public_signal
    ? validatePublicSignalMeasurement({ stored: input.public_signal.stored, submitted: input.public_signal.submitted,
      coverageIdentity: input.public_signal.coverage_identity, officialSourceUrl: input.public_signal.official_source_url,
      now: input.evaluated_at })
    : { valid: false as const, reason: 'measurement_receipt_missing_or_mismatched' }
  if (!publicSignal.valid) add(blockers, 'public_signal_missing_or_invalid')
  if (input.public_signal && (!coverage || input.public_signal.coverage_identity !== coverage.coverage_identity || input.public_signal.official_source_url !== coverage.official_post_url)) add(blockers, 'public_signal_missing_or_invalid')
  const packet = {
    candidate: input.candidate, comparables: input.comparables, baselines: input.baselines,
    coverage, public_signal: input.public_signal ?? null,
  }
  if (!sha256(approvedPacketDigest) || approvedPacketDigest !== digest(packet)) add(blockers, 'approved_packet_digest_missing_or_mismatched')
  let receipt: PerformanceReceipt | null = null
  if (input.candidate && valid.length === supplied && evaluatedAt !== null && blockers.size === 0) {
    receipt = evaluateAttributablePerformance({ candidate: valid[0], comparables: valid.slice(1), baselines: input.baselines, evaluated_at: input.evaluated_at })
    if (receipt.blockers.length) add(blockers, 'validator_blocked', receipt.blockers.length)
    if (receipt.excluded.length || receipt.included_record_ids.length !== input.comparables.length
      || new Set(receipt.included_record_ids).size !== input.comparables.length) add(blockers, 'excluded_comparable', Math.max(1, receipt.excluded.length))
    if (receipt.status === 'Scored' && (receipt.outlier_verdict !== 'pass' || (receipt.score ?? 0) < OUTLIER_SCORE_THRESHOLD)) add(blockers, 'outlier_below_threshold')
  }
  const eligible = receipt?.status === 'Scored' ? receipt.included_record_ids.length + 1 : 0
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

/** Computes the digest that must be approved out-of-band before Scored status. */
export function facebookAcquisitionPacketSha256(input: {
  candidate: FacebookRetainedObservation | null
  comparables: FacebookRetainedObservation[]
  baselines: Baseline[]
  coverage?: FacebookAcquisitionCoverage
  public_signal?: { stored: unknown; submitted: unknown; coverage_identity: string; official_source_url: string }
}) {
  return digest({ candidate: input.candidate, comparables: input.comparables, baselines: input.baselines, coverage: input.coverage, public_signal: input.public_signal ?? null })
}
