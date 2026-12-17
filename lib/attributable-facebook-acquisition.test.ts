import { describe, expect, it } from 'vitest'
import { makeSyntheticFacebookEvidence } from './__fixtures__/facebook-evidence'
import {
  facebookNormalizedRecordSha256,
  qualifyFacebookAcquisition,
  type FacebookRetainedObservation,
} from './attributable-facebook-acquisition'
import { baselineReceiptSha256, policyApprovalSha256 } from './attributable-performance-evidence'

function retainedFixture() {
  const fixture = makeSyntheticFacebookEvidence()
  const input = fixture.packet.actor_metadata.facebook_performance_input
  const normalized = input.observations
  const baseline = input.baselines[0]
  if (!Array.isArray(normalized) || !baseline || typeof baseline !== 'object') throw new Error('synthetic fixture shape changed')
  const own = normalized.map((item) => {
    const observation = structuredClone(item as Record<string, unknown>) as any
    observation.source_class = 'owned_first_party'
    observation.policy = { ...observation.policy, source_class: 'owned_first_party' }
    observation.policy.approval = { ...observation.policy.approval, policy_sha256: '' }
    observation.policy.approval.policy_sha256 = policyApprovalSha256(observation.policy)
    return observation
  })
  const base = structuredClone(baseline) as any
  const records: FacebookRetainedObservation[] = own.map((observation) => ({
    observation,
    trusted_provenance: {
      authority: 'approved_local_redacted_record',
      exact_bytes_sha256: observation.raw_response_sha256,
      source_record_id: observation.provenance.record_id,
      captured_at: observation.provenance.captured_at,
      window_start: observation.observation_window.start,
      window_end: observation.observation_window.end,
      source_policy_id: observation.policy.policy_id,
      normalized_record_sha256: facebookNormalizedRecordSha256(observation, base),
      baseline_receipt_sha256: '',
      privacy_cleared: true,
      rights_cleared: true,
    } as FacebookRetainedObservation['trusted_provenance']}))
  // The helper intentionally leaves the baseline receipt binding to the test's
  // exact baseline object so a changed baseline cannot be locally rehashed away.
  for (const record of records) record.trusted_provenance.baseline_receipt_sha256 = baselineReceiptSha256(base)
  return { fixture, records, baseline: base }
}

describe('attributable Facebook redacted acquisition', () => {
  it('qualifies only a complete six-observation synthetic cohort through the existing validator', () => {
    const { fixture, records, baseline } = retainedFixture()
    const result = qualifyFacebookAcquisition({
      candidate: records[0], comparables: records.slice(1), baselines: [baseline],
      evaluated_at: '2026-12-17T14:00:00.000Z',
      public_signal: {
        stored: fixture.measurement, submitted: fixture.measurement,
        coverage_identity: 'portfolio-source-gates', official_source_url: 'https://www.facebook.com/portfolio/posts/1000',
      },
    })
    expect(result.status).toBe('Scored')
    expect(result.counts).toMatchObject({ required_observations: 6, required_comparables: 5, supplied_observations: 6, eligible_observations: 6, eligible_comparables: 5 })
    expect(result.validator.status).toBe('Scored')
    expect(result.public_signal.valid).toBe(true)
    expect(result.raw_response_accessed).toBe(false)
    expect(JSON.stringify(result)).not.toContain('record-1000')
  })

  it('separates missing evidence from zero metrics and never upgrades redacted counts', () => {
    const result = qualifyFacebookAcquisition({
      candidate: null, comparables: [], baselines: [], evaluated_at: '2026-12-17T14:00:00.000Z',
      existing_redacted_counts: { retained_records: 0, eligible_records: 0, zero_metric_records: 0 },
    })
    expect(result.status).toBe('Unscored')
    expect(result.qualification).toBe('missing_evidence')
    expect(result.counts).toMatchObject({ missing_observations: 6, zero_metric_observations: 0, eligible_observations: 0 })
    expect(result.redacted_count_check).toMatchObject({ provided: true, matches_structure: true, contributes_to_qualification: false })
    expect(result.public_signal).toMatchObject({ provided: false, valid: false })
  })

  it('rejects digest drift, URL aliases, future baselines, and malformed extras even with five valid comparables', () => {
    const { records, baseline } = retainedFixture()
    const drifted = structuredClone(records[0])
    drifted.observation.metric.value += 1
    const aliased = structuredClone(records[1])
    aliased.observation.object_url = `${aliased.observation.object_url}?utm_source=bad`
    const futureBaseline = { ...baseline, observed_at: '2026-12-18T14:00:00.000Z' }
    const result = qualifyFacebookAcquisition({
      candidate: drifted, comparables: [aliased, ...records.slice(2), null as never],
      baselines: [futureBaseline], evaluated_at: '2026-12-17T14:00:00.000Z',
    })
    expect(result.status).toBe('Unscored')
    expect(result.blockers).toEqual(expect.arrayContaining([
      { code: 'trusted_provenance_invalid', count: 6 },
      { code: 'noncanonical_object', count: 1 },
      { code: 'malformed_record', count: 1 },
    ]))
    expect(result.validator.status).toBe('not_run')
  })
})
