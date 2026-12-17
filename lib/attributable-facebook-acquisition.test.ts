import { describe, expect, it } from 'vitest'
import { makeSyntheticFacebookEvidence } from './__fixtures__/facebook-evidence'
import {
  facebookAcquisitionPacketSha256,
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
  const coverage = {
    account_id: records[0].observation.account_id,
    account_url: records[0].observation.account_url,
    official_post_url: records[0].observation.object_url,
    current_source_policy_sha256: records[0].observation.policy.approval.policy_sha256,
    coverage_receipt_sha256: 'd'.repeat(64),
    coverage_identity: 'portfolio-source-gates',
  }
  const public_signal = {
    stored: fixture.measurement, submitted: fixture.measurement,
    coverage_identity: 'portfolio-source-gates', official_source_url: records[0].observation.object_url,
  }
  return { fixture, records, baseline: base, coverage, public_signal }
}

describe('attributable Facebook redacted acquisition', () => {
  it('qualifies only a complete six-observation synthetic cohort through the existing validator', () => {
    const { records, baseline, coverage, public_signal } = retainedFixture()
    const input = {
      candidate: records[0], comparables: records.slice(1), baselines: [baseline],
      evaluated_at: '2026-12-17T14:00:00.000Z',
      coverage, public_signal,
      existing_redacted_counts: { retained_records: 6, eligible_records: 6, zero_metric_records: 0 },
    }
    const result = qualifyFacebookAcquisition(input, facebookAcquisitionPacketSha256(input))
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
    const { records, baseline, coverage, public_signal } = retainedFixture()
    const drifted = structuredClone(records[0])
    drifted.observation.metric.value += 1
    const aliased = structuredClone(records[1])
    aliased.observation.object_id = records[0].observation.object_id
    aliased.observation.object_url = aliased.observation.object_url.replace('www.facebook.com', 'facebook.com')
    aliased.observation.source_url = aliased.observation.object_url
    const mixedPage = structuredClone(records[2])
    mixedPage.observation.account_url = 'https://www.facebook.com/another-page'
    const futureBaseline = { ...baseline, observed_at: '2026-12-18T14:00:00.000Z' }
    const input = {
      candidate: drifted, comparables: [aliased, mixedPage, ...records.slice(3), null as never],
      baselines: [futureBaseline], evaluated_at: '2026-12-17T14:00:00.000Z', coverage, public_signal,
    }
    const result = qualifyFacebookAcquisition(input, facebookAcquisitionPacketSha256({ candidate: records[0], comparables: records.slice(1), baselines: [baseline], coverage, public_signal }))
    expect(result.status).toBe('Unscored')
    expect(result.blockers).toEqual(expect.arrayContaining([
      { code: 'trusted_provenance_invalid', count: 7 },
      { code: 'baseline_time_invalid', count: 6 },
      { code: 'duplicate_object', count: 1 },
      { code: 'account_ownership_mismatch', count: 1 },
      { code: 'malformed_record', count: 1 },
    ]))
    expect(result.validator.status).toBe('not_run')
  })

  it('requires the separate approved packet digest and rejects raw-only keys at any depth', () => {
    const { records, baseline, coverage, public_signal } = retainedFixture()
    const input = { candidate: records[0], comparables: records.slice(1), baselines: [baseline], evaluated_at: '2026-12-17T14:00:00.000Z', coverage, public_signal }
    const missing = qualifyFacebookAcquisition(input)
    expect(missing.status).toBe('Unscored')
    expect(missing.blockers).toContainEqual({ code: 'approved_packet_digest_missing_or_mismatched', count: 1 })

    const rawNested = structuredClone(input)
    ;(rawNested.candidate.trusted_provenance as Record<string, unknown>).raw_response = { forbidden: true }
    const rawResult = qualifyFacebookAcquisition(rawNested, facebookAcquisitionPacketSha256(input))
    expect(rawResult.status).toBe('Unscored')
    expect(rawResult.blockers).toContainEqual({ code: 'raw_key_present', count: 1 })
  })

  it('keeps a measured result below the existing outlier threshold Unscored', () => {
    const { records, baseline, coverage, public_signal } = retainedFixture()
    const candidate = structuredClone(records[0])
    candidate.observation.metric.value = 1
    candidate.trusted_provenance.normalized_record_sha256 = facebookNormalizedRecordSha256(candidate.observation, baseline)
    const input = { candidate, comparables: records.slice(1), baselines: [baseline], evaluated_at: '2026-12-17T14:00:00.000Z', coverage, public_signal }
    const result = qualifyFacebookAcquisition(input, facebookAcquisitionPacketSha256(input))
    expect(result.status).toBe('Unscored')
    expect(result.validator.outlier_verdict).toBe('below_threshold')
    expect(result.blockers).toContainEqual({ code: 'outlier_below_threshold', count: 1 })
  })

  it('rejects unapproved policy fields and null baselines without throwing', () => {
    const { records, baseline, coverage, public_signal } = retainedFixture()
    const unapproved = structuredClone(records[0])
    unapproved.observation.policy.approved = false
    unapproved.trusted_provenance.normalized_record_sha256 = facebookNormalizedRecordSha256(unapproved.observation, baseline)
    const input = { candidate: unapproved, comparables: records.slice(1), baselines: [null as never], evaluated_at: '2026-12-17T14:00:00.000Z', coverage, public_signal }
    const result = qualifyFacebookAcquisition(input, facebookAcquisitionPacketSha256({ ...input, baselines: [baseline] }))
    expect(result.status).toBe('Unscored')
    expect(result.blockers).toEqual(expect.arrayContaining([
      { code: 'trusted_provenance_invalid', count: expect.any(Number) },
    ]))
  })

  it('rejects an otherwise valid extra comparable when the validator excludes it', () => {
    const { records, baseline, coverage, public_signal } = retainedFixture()
    const excluded = structuredClone(records[5])
    excluded.observation.object_id = '2000'
    excluded.observation.object_url = excluded.observation.source_url = 'https://www.facebook.com/portfolio/posts/2000'
    excluded.observation.policy.object_id = '2000'
    excluded.observation.provenance.record_id = 'record-2000'
    excluded.observation.policy.observation_id = 'record-2000'
    excluded.observation.policy.approval = { ...excluded.observation.policy.approval, policy_sha256: '' }
    excluded.observation.policy.approval.policy_sha256 = policyApprovalSha256(excluded.observation.policy)
    excluded.observation.metric.name = 'different_metric'
    excluded.trusted_provenance.source_record_id = 'record-2000'
    excluded.trusted_provenance.normalized_record_sha256 = facebookNormalizedRecordSha256(excluded.observation, baseline)
    const input = { candidate: records[0], comparables: [...records.slice(1), excluded], baselines: [baseline], evaluated_at: '2026-12-17T14:00:00.000Z', coverage, public_signal }
    const result = qualifyFacebookAcquisition(input, facebookAcquisitionPacketSha256(input))
    expect(result.status).toBe('Unscored')
    expect(result.validator.excluded_count).toBeGreaterThan(0)
    expect(result.blockers).toContainEqual({ code: 'excluded_comparable', count: expect.any(Number) })
  })

  it.each([
    ['future policy', (input: any, observation: any) => { observation.policy.issued_at = '2026-12-18T14:00:00.000Z' }],
    ['wrong source class', (_input: any, observation: any) => { observation.policy.source_class = 'external_creator' }],
    ['unversioned observation', (_input: any, observation: any) => { delete observation.scoring_version }],
    ['duplicate attribution', (input: any, observation: any) => {
      observation.provenance.record_id = input.comparables[0].observation.provenance.record_id
      observation.policy.observation_id = observation.provenance.record_id
      input.candidate.trusted_provenance.source_record_id = observation.provenance.record_id
    }],
    ['exactly seven-day-old observation', (input: any, observation: any) => {
      observation.observed_at = observation.observation_window.end = input.candidate.trusted_provenance.window_end = '2026-12-10T14:00:00.000Z'
      observation.published_at = observation.observation_window.start = input.candidate.trusted_provenance.window_start = '2026-12-03T14:00:00.000Z'
    }],
    ['reversed baseline timing', (input: any) => { input.baselines[0].computed_at = '2025-12-17T12:00:00.000Z' }],
  ] as const)('keeps %s Unscored without throwing', (_title, mutate) => {
    const { records, baseline, coverage, public_signal } = retainedFixture()
    const input: any = { candidate: records[0], comparables: records.slice(1), baselines: [baseline], evaluated_at: '2026-12-17T14:00:00.000Z', coverage, public_signal }
    mutate(input, input.candidate.observation)
    input.candidate.observation.policy.approval.policy_sha256 = policyApprovalSha256(input.candidate.observation.policy)
    input.coverage.current_source_policy_sha256 = input.candidate.observation.policy.approval.policy_sha256
    input.baselines[0].receipt_sha256 = baselineReceiptSha256(input.baselines[0])
    for (const item of records) {
      item.trusted_provenance.normalized_record_sha256 = facebookNormalizedRecordSha256(item.observation, input.baselines[0])
      item.trusted_provenance.baseline_receipt_sha256 = input.baselines[0].receipt_sha256
    }
    expect(() => qualifyFacebookAcquisition(input, facebookAcquisitionPacketSha256(input))).not.toThrow()
    expect(qualifyFacebookAcquisition(input, facebookAcquisitionPacketSha256(input)).status).toBe('Unscored')
  })
})
