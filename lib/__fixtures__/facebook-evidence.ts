import {
  ATTRIBUTABLE_PERFORMANCE_VERSION, baselineInputSha256, baselineReceiptSha256,
  DECISION_WINDOW_DAYS, evaluateAttributablePerformance, policyApprovalSha256,
  rawResponseSha256, adaptPlatformObservation, type RawPlatformObservation, type Baseline,
} from '../attributable-performance-evidence'
import { createHash } from 'node:crypto'
import { publicSignalMeasurementReceiptId } from '../social-public-signal-measurement'

const version = '2026-12-16T15:45:13.378Z'
const published = new Date(Date.parse(version) - DECISION_WINDOW_DAYS.facebook.image * 86400000).toISOString()
const receiptId = `coverage:${'7'.repeat(32)}`
const sourceUrl = 'https://www.facebook.com/portfolio/posts/1000'

function observation(id: number, views: number): RawPlatformObservation {
  const raw_response = { synthetic: true, id, views }
  const raw_response_sha256 = rawResponseSha256(raw_response)
  const value: RawPlatformObservation = {
    platform: 'facebook', format: 'image', object_id: String(id), object_url: `https://www.facebook.com/portfolio/posts/${id}`,
    account_id: 'synthetic-account', account_url: 'https://www.facebook.com/portfolio',
    baseline_id: 'synthetic-baseline', baseline_version: 'v1', evidence_version: version,
    source_policy_version: 'v1', observation_grade: 'decision', published_at: published,
    observed_at: version, observation_window: { start: published, end: version },
    raw_response, raw_response_sha256,
    metric: { name: 'views', value: views, denominator_name: 'impressions', denominator: 1000 },
    audience: { subscribers_or_followers: 5000, observed_at: version },
    cohort_id: 'synthetic-cohort', collector_version: 'fixture-v1', scoring_version: ATTRIBUTABLE_PERFORMANCE_VERSION,
    source_class: 'external_creator', source_url: `https://www.facebook.com/portfolio/posts/${id}`,
    provenance: { record_id: `record-${id}`, captured_at: version, method: 'checked-in synthetic fixture' },
    rights: { privacy_cleared: true, rights_cleared: true, rights_basis: 'synthetic fixture' },
    policy: { source_class: 'external_creator', policy_id: 'fixture-policy', policy_version: 'v1', evidence_version: version,
      platform: 'facebook', format: 'image', object_id: String(id), observation_id: `record-${id}`, raw_response_sha256,
      approved: true, expiry_basis: 'approved_source_class_policy', issued_at: version,
      expires_at: '2026-12-20T15:45:13.378Z', approval: { receipt_id: `approval-${id}`, authority_id: 'fixture-owner',
        authority_version: 'v1', policy_sha256: '' } },
    rollback: { historical_record_id: `history-${id}`, supersedes_record_id: null, procedure: 'Discard synthetic derived receipt.' },
  }
  value.policy.approval.policy_sha256 = policyApprovalSha256(value.policy)
  return value
}

/** Pure synthetic fixture for composed Facebook calendar and coordinator tests. */
export function makeSyntheticFacebookEvidence() {
  const binding = { receipt_id: receiptId, calendar_item_id: 'calendar-1', packet_id: 'research-1',
    packet_version: version, owner_id: 'owner-1', queue_seed_version: version,
    scope: 'first_party_teaching', topic_key: 'portfolio-source-gates', format: 'image', audience: 'portfolio-operators',
    source_freshness_receipt: { status: 'passed', packet_id: 'research-1', evidence_version: version,
      source_sha256: createHash('sha256').update(sourceUrl).digest('hex'), expires_at: '2026-12-20T15:45:13.378Z' } }
  const calendar: Record<string, any> = { id: 'calendar-1', channel: 'facebook', authorization_status: 'pending',
    due_status: 'planned', scheduled_for: '2026-12-24T15:00:00.000Z', social_content_id: 'queue-1',
    agent_work_item_id: 'origin-1', updated_at: version, metadata: { open_brain_receipt_id: receiptId, authorized_by: 'owner-1',
      facebook_evidence: binding, platform_draft_handoff: { work_item_id: 'work-1', social_content_id: 'queue-1', seed_version: version } } }
  const queue: Record<string, any> = { id: 'queue-1', platform: 'facebook', content_format: 'single_image',
    target_platforms: ['facebook'], created_at: version, updated_at: version, scheduled_for: null,
    rag_context: { calendar_item_id: calendar.id, linked_agent_work_item_id: 'origin-1',
      authorized_by: 'owner-1', facebook_evidence_seed_version: version, external_execution_enabled: false } }
  const work: Record<string, any> = { id: 'work-1', metadata: { calendar_item_id: calendar.id, social_content_id: queue.id,
    channel: 'facebook', authorized_by: 'owner-1', source_receipts: [{ receipt_id: receiptId, source_kind: 'open_brain_approved_projection' }],
    research_packet_ids: ['research-1'], external_execution_enabled: false } }
  const observations = [observation(1000, 200), ...Array.from({ length: 5 }, (_, i) => observation(1001 + i, 100))]
  const contributions = Array.from({ length: 5 }, (_, i) => ({ record_id: `baseline-${i}`,
    raw_response_sha256: rawResponseSha256({ synthetic: true, baseline: i }), account_id: 'synthetic-account',
    platform: 'facebook' as const, format: 'image', metric_name: 'views', denominator_name: 'impressions', metric_value: 10, denominator: 200 }))
  const baseline: Baseline = { baseline_id: 'synthetic-baseline', baseline_version: 'v1', platform: 'facebook',
    format: 'image', account_id: 'synthetic-account', metric_name: 'views', denominator_name: 'impressions',
    metric_value: 50, denominator: 1000, audience: 5000, observed_at: version,
    source_record_id: 'synthetic-baseline-source', contributions, input_sha256: '',
    computation_method: 'aggregate_rate', computation_version: 'v1', computed_at: version, receipt_sha256: '' }
  baseline.input_sha256 = baselineInputSha256(baseline)
  baseline.receipt_sha256 = baselineReceiptSha256(baseline)
  const normalized = observations.map(row => adaptPlatformObservation(row).observation!)
  const performance = evaluateAttributablePerformance({ candidate: normalized[0], comparables: normalized.slice(1),
    baselines: [baseline], evaluated_at: '2026-12-17T14:00:00.000Z' })
  const source_receipts = [sourceUrl, 'https://about.fb.com/news/portfolio', 'https://www.facebook.com/portfolio/posts/1001']
    .map((source_url, i) => ({ receipt_id: `public-source:synthetic-facebook-${i}`, source_url,
      observed_at: version, public_attention_score: 0.8, relevance_score: 0.9 }))
  const measurementContent = { version: 'public_signal_measurement_v1' as const,
    coverage_identity: binding.topic_key, observed_at: version, fresh_until: '2026-12-20T15:45:13.378Z',
    sample_size: 3, formula: 'mean_normalized_public_observations_v1' as const, public_attention_score: 0.8,
    public_attention_threshold: 0.65 as const, relevance_score: 0.9, relevance_threshold: 0.65 as const,
    source_receipts }
  const measurement = { ...measurementContent, receipt_id: publicSignalMeasurementReceiptId(measurementContent) }
  const practitioner = { public_use_boundary: 'framework_only',
    framework_receipt: { selected_framework_key: 'facebook_framework',
      application_note: 'Use the observed structure without copying source language.', source_use_confirmed: true },
    revision_note: 'Approved synthetic source framework.', saved_at: '2026-12-16T15:45:10.000Z' }
  const packet: Record<string, any> = { id: 'research-1', updated_at: version, platform: 'facebook', status: 'approved',
    pattern_status: 'usable_framework', source_url: sourceUrl, creator_name: 'Synthetic public creator',
    retrieved_at: version, privacy_notes: 'Synthetic public evidence only.', outlier_score: 85,
    actor_metadata: { public_signal_measurement_receipt: measurement, practitioner_evidence: practitioner,
      operator_review: { surface: 'content_intelligence_research', decision: 'approved', reviewed_by: 'owner-1',
        reviewed_at: '2026-12-16T15:45:12.000Z', previous_status: 'review_ready',
        packet_version: '2026-12-16T15:45:11.000Z', pattern_status: 'usable_framework',
        source_url: sourceUrl, practitioner_evidence_version: practitioner.saved_at },
      facebook_performance_input: { observations: normalized, baselines: [baseline] } },
    pattern_packet: { facebook_framework: { hook: 'A concrete operator question.' },
      facebook_evidence: { owner_id: 'owner-1', scope: binding.scope, topic_key: binding.topic_key,
      format: binding.format, audience: binding.audience, rights_status: 'approved', privacy_status: 'approved',
      originality_status: 'approved', privacy_classification: 'public_safe',
      claim_boundary: 'Teaching claim about source use and owner publication decision only.',
      rights_basis: 'Synthetic fixture; owner cleared.', originality_boundary: 'Structure only; no copied language.',
      first_party_receipt_id: receiptId, first_party_proof_sha256: 'a'.repeat(64),
      expires_at: '2026-12-20T15:45:13.378Z',
      performance_evaluated_at: '2026-12-17T14:00:00.000Z',
      performance_receipt_sha256: performance.receipt_sha256, public_signal_measurement_receipt: measurement,
      public_signal_measurement_receipt_id: measurement.receipt_id } } }
  return { calendar, queue, work, packet, receiptId, version, performance, measurement }
}
