import { isDeepStrictEqual as same } from 'node:util'
import { z } from 'zod'
import { acquireAttributableObservation } from './attributable-performance-acquisition'
import {
  DECISION_WINDOW_DAYS, evaluateAttributablePerformance, MINIMUM_MATCHED_COMPARABLES, OUTLIER_SCORE_THRESHOLD,
  type PerformanceObservation,
} from './attributable-performance-evidence'
import { digest, fingerprint, reviewTime, timestamp } from './social-calendar-five-reviews'
import { IMAGE_POLICY } from './social-calendar-preparation'

export const ANALYTICS_REQUIRED = 'Unscored. Verify the owner-approved LinkedIn image export, first-seven-day engagements and reported impressions, audience, account baseline and at least five matched historical comparisons.'
const BASELINE = 'Unscored. Reconcile each same-account image baseline with five or more distinct seven-day contributions and their original hashes.'
const WINDOW = 'Unscored. Require exact publication times and complete first-seven-day LinkedIn image measurements. Exclude lifetime totals, public counts and directional observations.'
const POLICY = 'Unscored. Renew or reconcile the exact source policy, provenance, rights, privacy and expiry with the owning approval.'
const count = z.number().int().nonnegative()
const measurement = z.strictObject({
  urn: z.string().regex(/^urn:li:(ugcPost|share):[1-9]\d*$/),
  authorUrn: z.string().regex(/^urn:li:person:[\w-]+$/),
  publishedAt: timestamp, permalink: z.url(), mediaType: z.literal('image'),
  analytics: z.strictObject({
    scope: z.literal('first_seven_days'), origin: z.literal('linkedin_reported'),
    start: timestamp, end: timestamp, engagements: count, impressions: count.positive(),
  }),
})
const key = z.string().trim().min(1)
export const ownerDecision = z.strictObject({
  calendar_item_id: z.guid(), social_content_id: z.guid(), content_updated_at: timestamp,
  work_item_id: z.guid(), work_updated_at: timestamp, research_packet_id: z.guid(), research_updated_at: timestamp,
  scope_sha256: digest, artifact_id: z.guid(), snapshot_sha256: digest, policy_id: key, policy_version: key, authority_version: key,
  source_class: z.literal('owned_first_party'), source_route: z.literal('member_export'),
  evidence_kind: z.literal('approved_historical'), purpose: z.literal(IMAGE_POLICY),
  privacy_cleared: z.literal(true), rights_cleared: z.literal(true), retention_approved: z.literal(true),
  external_execution: z.literal(false), expires_at: timestamp,
})
export type OwnerDecision = z.infer<typeof ownerDecision> & { id: string; decided_by_user_id: string; decided_at: string }

// Only the minimum normalized member-export fields may enter the protected
// artifact. Reject unknown fields at every level instead of stripping them.
const code = z.string().regex(/^[a-zA-Z0-9._:-]{1,128}$/)
const identifiers = { baseline_id: code, baseline_version: code, account_id: z.string().regex(/^urn:li:person:[\w-]+$/) }
const medium = { platform: z.literal('linkedin'), format: z.literal('image') }
const metric = { ...medium, metric_name: z.literal('engagements'), denominator_name: z.literal('impressions'),
  metric_value: count, denominator: count.positive() }
const observation = z.strictObject({
  ...identifiers, channel: medium.platform, format: medium.format, account_url: z.string().regex(/^https:\/\/www\.linkedin\.com\/in\/[\w-]+\/$/),
  observed_at: timestamp, observation_window: z.strictObject({ start: timestamp, end: timestamp }),
  observation_grade: z.literal('decision'), raw_response: measurement, evidence_version: timestamp,
  source_policy_version: code, cohort_id: code, collector_version: code,
  audience: z.strictObject({ observed_at: timestamp, subscribers_or_followers: count.positive() }),
  source_class: z.literal('owned_first_party'), source_url: z.url(),
  provenance: z.strictObject({ record_id: code, captured_at: timestamp, method: z.literal('member_export') }),
  rights: z.strictObject({ privacy_cleared: z.literal(true), rights_cleared: z.literal(true), rights_basis: code }),
  rollback: z.strictObject({ historical_record_id: code, supersedes_record_id: z.null(), procedure: code }),
  policy: z.strictObject({ ...medium, policy_id: code, policy_version: code, evidence_version: timestamp,
    source_class: z.literal('owned_first_party'), object_id: code, observation_id: code, raw_response_sha256: digest,
    approved: z.literal(true), expiry_basis: z.literal('approved_source_class_policy'), issued_at: timestamp, expires_at: timestamp,
    approval: z.strictObject({ receipt_id: z.guid(), authority_id: z.guid(), authority_version: code, policy_sha256: digest }) }),
})
export const retainedImageHistory = z.strictObject({
  candidate: observation, comparables: z.array(observation), baseline_sources: z.array(observation),
  baselines: z.array(z.strictObject({ ...identifiers, ...metric, audience: count.positive(), observed_at: timestamp,
    source_record_id: code, computation_method: z.literal('aggregate_rate'), computation_version: code,
    computed_at: timestamp, input_sha256: digest, receipt_sha256: digest,
    contributions: z.array(z.strictObject({ ...metric, record_id: code, raw_response_sha256: digest, account_id: identifiers.account_id })) })),
})
function unsupported(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(([k, v]) =>
    (['is_test_data', 'synthetic', 'directional', 'lifetime', 'public_counts'].includes(k) && v !== false)
    || (['kind', 'source_route', 'evidence_kind'].includes(k) && v === 'synthetic') || unsupported(v))
}
const unique = (values: unknown[]) => new Set(values).size === values.length
const instant = (v: string) => timestamp.safeParse(v).success ? reviewTime(v) : NaN
const windowMicros = DECISION_WINDOW_DAYS.linkedin.image * 86_400_000_000

// Caller has verified the independent approval and immutable review binding. The candidate
// is an already published reference post, never the unpublished queue item.
export function measuredImageBlocker(snapshot: unknown, owner: OwnerDecision, sourceUrl: string, expectedScore: unknown) {
  try {
    if (unsupported(snapshot) || fingerprint(snapshot) !== owner.snapshot_sha256) return POLICY
    const history = retainedImageHistory.parse(snapshot)
    const { candidate, comparables, baselines, baseline_sources: sources } = history
    if (!same(Object.keys(history).sort(), ['baseline_sources', 'baselines', 'candidate', 'comparables'])
      || !candidate || !Array.isArray(comparables) || !Array.isArray(sources) || !Array.isArray(baselines)) return ANALYTICS_REQUIRED
    if (comparables.length < MINIMUM_MATCHED_COMPARABLES) return `Unscored. Found ${comparables.length} comparisons. Require at least ${MINIMUM_MATCHED_COMPARABLES} matched LinkedIn image posts.`
    const observations: PerformanceObservation[] = []
    const approved = instant(owner.decided_at)
    for (const input of [candidate, ...comparables, ...sources]) {
      const result = measurement.safeParse(input.raw_response)
      if (!result.success || input.channel !== 'linkedin' || input.format !== 'image'
        || input.observation_grade !== 'decision' || input.source_class !== 'owned_first_party'
        || input.provenance.method !== 'member_export' || input.account_id !== candidate.account_id
        || input.account_url !== candidate.account_url || !/^https:\/\/www\.linkedin\.com\/in\/[\w%-]+\/$/.test(input.account_url)
        || input.source_url !== result.data.permalink) return WINDOW
      const { publishedAt, analytics } = result.data
      if (input.observation_window.start !== analytics.start || input.observation_window.end !== analytics.end
        || instant(publishedAt) !== instant(analytics.start) || instant(analytics.end) - instant(analytics.start) !== windowMicros
        || !(instant(analytics.end) <= instant(input.observed_at) && instant(input.observed_at) <= instant(input.provenance.captured_at)
          && instant(input.provenance.captured_at) <= approved)
        || !(instant(input.audience.observed_at) >= instant(publishedAt) && instant(input.audience.observed_at) <= instant(input.observed_at))
        || !Number.isSafeInteger(input.audience.subscribers_or_followers) || input.audience.subscribers_or_followers <= 0) return WINDOW
      const p = input.policy
      if (p.approved !== true || p.policy_id !== owner.policy_id || p.policy_version !== owner.policy_version
        || p.approval.receipt_id !== owner.id || p.approval.authority_id !== owner.decided_by_user_id
        || p.approval.authority_version !== owner.authority_version || p.expires_at !== owner.expires_at
        || !(instant(p.issued_at) <= approved) || input.evidence_version !== owner.research_updated_at
        || input.rights.privacy_cleared !== true || input.rights.rights_cleared !== true
        || input.rollback.supersedes_record_id !== null || input.collector_version !== candidate.collector_version) return POLICY
      const { observation } = acquireAttributableObservation(input)
      if (!observation) return POLICY
      observations.push(observation)
    }
    if (observations[0].object_url !== sourceUrl) return 'Unscored. Bind the approved research URL to the historical reference post.'
    if (!unique(observations.map(o => o.object_id)) || !unique(observations.map(o => o.provenance.record_id))
      || !unique(observations.map(o => o.rollback.historical_record_id)) || !unique(observations.map(o => o.raw_response_sha256)))
      return 'Unscored. Remove repeated posts, historical records or retained measurements.'
    const scored = observations.slice(0, 1 + comparables.length)
    const inputs = new Map(observations.slice(scored.length).map(o => [o.provenance.record_id, o]))
    if (!unique(baselines.map(b => b.baseline_id)) || !same(new Set(baselines.map(b => b.baseline_id)), new Set(scored.map(o => o.baseline_id)))
      || !same(new Set(inputs.keys()), new Set(baselines.flatMap(b => b.contributions.map(c => c.record_id))))) return BASELINE
    for (const b of baselines) {
      if (!(instant(b.observed_at) <= instant(b.computed_at) && instant(b.computed_at) <= approved)
        || b.contributions.length < MINIMUM_MATCHED_COMPARABLES || b.contributions.some(c => {
          const o = inputs.get(c.record_id)
          return !o || o.raw_response_sha256 !== c.raw_response_sha256 || o.account_id !== c.account_id
            || o.metric.value !== c.metric_value || o.metric.denominator !== c.denominator
            || instant(o.observed_at) > instant(b.observed_at)
        })) return BASELINE
    }
    const receipt = evaluateAttributablePerformance({
      candidate: scored[0], comparables: scored.slice(1), baselines, evaluated_at: owner.decided_at,
    })
    if (receipt.blockers.some(b => b.includes('baseline')) || receipt.excluded.some(e => e.reason.includes('baseline'))) return BASELINE
    if (receipt.status !== 'Scored' || receipt.excluded.length || receipt.included_record_ids.length !== comparables.length
      || receipt.outlier_score === null || !Number.isFinite(receipt.relative_performance)) return ANALYTICS_REQUIRED
    if (receipt.outlier_score < OUTLIER_SCORE_THRESHOLD || receipt.outlier_verdict !== 'pass')
      return `Measured LinkedIn image outlier score falls below ${OUTLIER_SCORE_THRESHOLD}. Replace the reference or refresh the approved cohort.`
    if (receipt.outlier_score !== expectedScore) return 'Reconcile the saved research score with the recomputed LinkedIn image percentile.'
    return null
  } catch {
    // Neither parser errors nor any retained member data belong in calendar metadata.
    return ANALYTICS_REQUIRED
  }
}
