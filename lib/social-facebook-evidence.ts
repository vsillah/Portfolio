import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { brainCitation, currentBrainReceipts } from './social-open-brain'
import { evaluateAttributablePerformance, MINIMUM_MATCHED_COMPARABLES, OUTLIER_SCORE_THRESHOLD, policyApprovalSha256, type PerformanceObservation, type Baseline } from './attributable-performance-evidence'
import { validatePublicSignalMeasurement } from './social-public-signal-measurement'
import { practitionerEvidenceValidation } from './research-practitioner-evidence'

type Row = Record<string, any>
const DAY = 86_400_000
const fail = (): never => { throw Error('Recheck the current Facebook source, research, calendar and saved draft before continuing.') }
const object = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]))
    : value
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
const current = (value: unknown, now: Date) => {
  const at = Date.parse(text(value))
  return Number.isFinite(at) && at <= now.getTime() && at > now.getTime() - 7 * DAY
}
const instant = (value: unknown) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(text(value))
  ? Date.parse(text(value)) : NaN
const url = (value: unknown) => {
  try {
    const parsed = new URL(text(value))
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash || parsed.search
      || !parsed.hostname.includes('.') || parsed.hostname.endsWith('.local')) return ''
    return parsed.toString().replace(/\/$/, '')
  } catch { return '' }
}
const host = (value: string) => new URL(value).hostname.toLowerCase()
// The shared research-source validator lands with the intake lane. Keep this
// narrower canonical form here so this stacked branch fails closed by itself.
const facebookHost = (value: string) => {
  const parsed = new URL(value)
  return ['facebook.com', 'www.facebook.com'].includes(host(value))
    && /^\/[A-Za-z0-9._-]+\/posts\/(?:\d+|pfbid[A-Za-z0-9]+)\/?$/.test(parsed.pathname)
}
const orderedMeasurement = (value: unknown) => {
  const row = object(value)
  return {
    version: row.version, coverage_identity: row.coverage_identity, observed_at: row.observed_at,
    fresh_until: row.fresh_until, sample_size: row.sample_size, formula: row.formula,
    public_attention_score: row.public_attention_score, public_attention_threshold: row.public_attention_threshold,
    relevance_score: row.relevance_score, relevance_threshold: row.relevance_threshold,
    source_receipts: Array.isArray(row.source_receipts) ? row.source_receipts.map((item: unknown) => {
      const source = object(item)
      return {
        receipt_id: source.receipt_id,
        ...(source.source_packet_id != null && { source_packet_id: source.source_packet_id }),
        ...(source.source_fingerprint != null && { source_fingerprint: source.source_fingerprint }),
        source_url: source.source_url, observed_at: source.observed_at,
        ...(source.observed_values != null && { observed_values: {
          public_attention: object(source.observed_values).public_attention, relevance: object(source.observed_values).relevance,
        } }),
        ...(source.required_values != null && { required_values: {
          public_attention: object(source.required_values).public_attention, relevance: object(source.required_values).relevance,
        } }),
        public_attention_score: source.public_attention_score, relevance_score: source.relevance_score,
      }
    }) : null,
    receipt_id: row.receipt_id,
  }
}

/** Validate the approved research version before any calendar handoff writes. */
export async function loadFacebookResearchEvidence(admin: SupabaseClient, calendar: Row, receiptId: string, now: Date) {
  const meta = object(calendar.metadata)
  const binding = { ...object(meta.facebook_evidence) }
  if (calendar.authorization_status === 'pending' && binding.queue_seed_version == null) {
    binding.queue_seed_version = calendar.updated_at
  }
  if (calendar.channel !== 'facebook' || !/^coverage:[a-f0-9]{32}$/.test(receiptId)
    || meta.open_brain_receipt_id !== receiptId || binding.receipt_id !== receiptId
    || binding.calendar_item_id !== calendar.id || !text(binding.packet_id)
    || !text(binding.packet_version) || !text(binding.owner_id)
    || !text(binding.queue_seed_version) || !text(binding.scope)
    || !Number.isFinite(instant(binding.queue_seed_version)) || instant(binding.queue_seed_version) > now.getTime()
    || !['pending', 'authorized'].includes(calendar.authorization_status)
    || binding.format !== 'image'
    || Object.keys(binding).some(key => !['receipt_id', 'calendar_item_id', 'packet_id', 'packet_version',
      'owner_id', 'queue_seed_version', 'scope', 'topic_key', 'format', 'audience',
      'source_freshness_receipt'].includes(key))
    || (calendar.authorization_status === 'pending' && binding.queue_seed_version !== calendar.updated_at)
    || (calendar.authorization_status === 'authorized'
      && object(meta.platform_draft_handoff).seed_version !== binding.queue_seed_version)
    || binding.scope !== 'first_party_teaching' || meta.cancelled_at || meta.superseded_at
    || calendar.due_status === 'cancelled' || calendar.due_status === 'completed'
    || !Number.isFinite(Date.parse(calendar.scheduled_for)) || Date.parse(calendar.scheduled_for) <= now.getTime()) fail()
  const { data, error } = await admin.from('social_content_research_packets').select('*')
    .eq('id', binding.packet_id).eq('updated_at', binding.packet_version).single()
  const packet = object(data)
  const proof = object(object(packet.pattern_packet).facebook_evidence)
  const actor = object(packet.actor_metadata)
  const operator = object(actor.operator_review)
  const practitioner = object(actor.practitioner_evidence)
  const nestedFreshness = object(actor.source_freshness_receipt)
  const boundFreshness = object(binding.source_freshness_receipt)
  const freshness = Object.keys(nestedFreshness).length ? nestedFreshness : boundFreshness
  if ('source_freshness_receipt' in actor && !Object.keys(nestedFreshness).length) fail()
  if ('source_freshness_receipt' in binding && (!Object.keys(boundFreshness).length
    || Object.keys(boundFreshness).some(key => !['status', 'packet_id', 'evidence_version',
      'source_sha256', 'expires_at'].includes(key)))) fail()
  const sourceSha256 = createHash('sha256').update(text(packet.source_url)).digest('hex')
  if (Object.keys(proof).some(key => ![
    'owner_id', 'scope', 'topic_key', 'format', 'audience', 'rights_status', 'privacy_status',
    'originality_status', 'privacy_classification', 'claim_boundary', 'rights_basis',
    'originality_boundary', 'first_party_receipt_id', 'first_party_proof_sha256', 'expires_at',
    'performance_evaluated_at', 'performance_receipt_sha256', 'public_signal_measurement_receipt',
    'public_signal_measurement_receipt_id',
  ].includes(key))) fail()
  const sourceUrl = url(packet.source_url)
  const performance = object(actor.facebook_performance_input)
  const observations = Array.isArray(performance.observations) ? performance.observations as PerformanceObservation[] : []
  const baselines = Array.isArray(performance.baselines) ? performance.baselines as Baseline[] : []
  const scored = observations.length >= MINIMUM_MATCHED_COMPARABLES + 1
    && current(proof.performance_evaluated_at, now)
    && observations.every(row => row && !('raw_response' in row) && row.platform === 'facebook'
      && row.format === binding.format && row.observation_grade === 'decision'
      && row.performance_weight === 1 && row.evidence_use === 'performance'
      && row.rights?.privacy_cleared === true && row.rights?.rights_cleared === true
      && row.policy?.approved === true && row.policy?.approval?.policy_sha256 === policyApprovalSha256(row.policy)
      && Date.parse(row.policy.expires_at) > now.getTime()
      && current(row.observed_at, now) && Date.parse(row.observation_window?.end) <= now.getTime()
      && Date.parse(row.observation_window?.start) === Date.parse(row.published_at)
      && row.source_url === row.object_url && /^([a-f0-9]{64})$/.test(row.raw_response_sha256))
    ? evaluateAttributablePerformance({ candidate: observations[0],
      comparables: observations.slice(1), baselines,
      evaluated_at: text(proof.performance_evaluated_at) }) : null
  const storedMeasurement = orderedMeasurement(actor.public_signal_measurement_receipt)
  const submittedMeasurement = orderedMeasurement(proof.public_signal_measurement_receipt)
  const measurement = validatePublicSignalMeasurement({
    stored: storedMeasurement,
    submitted: submittedMeasurement,
    coverageIdentity: text(binding.topic_key), officialSourceUrl: sourceUrl, now: now.toISOString(),
  })
  const approvedSource = (await currentBrainReceipts(admin, now).catch(() => fail()))
    .find(row => row.receipt_id === receiptId)
  if (error || packet.id !== binding.packet_id || packet.updated_at !== binding.packet_version
    || packet.platform !== 'facebook' || packet.status !== 'approved' || packet.pattern_status !== 'usable_framework'
    || !sourceUrl || !facebookHost(sourceUrl) || !text(packet.creator_name) || !current(packet.retrieved_at, now)
    || actor.actor_key != null || proof.actor_key != null
    || operator.surface !== 'content_intelligence_research' || operator.decision !== 'approved'
    || operator.reviewed_by !== binding.owner_id || operator.source_url !== packet.source_url
    || operator.pattern_status !== packet.pattern_status || operator.previous_status !== 'review_ready'
    || !current(operator.reviewed_at, now) || !Number.isFinite(instant(operator.packet_version))
    || instant(operator.packet_version) > instant(operator.reviewed_at)
    || instant(operator.reviewed_at) > instant(packet.updated_at)
    || operator.practitioner_evidence_version !== practitioner.saved_at
    || !practitioner.saved_at || !practitionerEvidenceValidation(practitioner, packet.pattern_packet).valid
    || !Number.isFinite(packet.outlier_score) || packet.outlier_score < OUTLIER_SCORE_THRESHOLD
    || !scored || scored.status !== 'Scored' || scored.outlier_verdict !== 'pass'
    || scored.outlier_score! < OUTLIER_SCORE_THRESHOLD || scored.excluded.length
    || scored.included_record_ids.length !== observations.length - 1
    || scored.receipt_sha256 !== proof.performance_receipt_sha256
    || observations[0]?.object_url !== sourceUrl
    || observations.some(row => row.platform !== 'facebook' || row.format !== binding.format
      || row.cohort_id !== observations[0].cohort_id
      || !facebookHost(url(row.object_url)) || row.observed_at > now.toISOString())
    || new Set(observations.map(row => url(row.object_url))).size !== observations.length
    || !measurement.valid
    || proof.owner_id !== binding.owner_id || proof.scope !== binding.scope
    || proof.topic_key !== binding.topic_key || !text(binding.topic_key)
    || proof.format !== binding.format || !text(binding.format)
    || proof.audience !== binding.audience || !text(binding.audience)
    || proof.rights_status !== 'approved' || proof.privacy_status !== 'approved'
    || proof.originality_status !== 'approved' || proof.privacy_classification !== 'public_safe'
    || !text(proof.claim_boundary) || !text(proof.rights_basis) || !text(proof.originality_boundary)
    || proof.first_party_receipt_id !== receiptId || !/^[a-f0-9]{64}$/.test(text(proof.first_party_proof_sha256))
    || !approvedSource || approvedSource.approved_by !== binding.owner_id
    || approvedSource.metadata?.artifact_sha256 !== proof.first_party_proof_sha256
    || approvedSource.privacy_classification !== 'public_safe'
    || !text(packet.privacy_notes)
    || !Number.isFinite(Date.parse(proof.expires_at))
    || Date.parse(proof.expires_at) <= now.getTime()
    || Date.parse(proof.expires_at) > Date.parse(packet.retrieved_at) + 7 * DAY
    || freshness.status !== 'passed' || freshness.evidence_version !== packet.updated_at
    || (Object.keys(boundFreshness).length > 0 && (
      boundFreshness.status !== 'passed' || boundFreshness.packet_id !== packet.id
      || boundFreshness.evidence_version !== packet.updated_at || boundFreshness.source_sha256 !== sourceSha256
      || boundFreshness.expires_at !== freshness.expires_at))
    || !Number.isFinite(instant(freshness.expires_at))
    || instant(freshness.expires_at) <= now.getTime()
    || instant(freshness.expires_at) > Math.min(
      instant(proof.expires_at), instant(measurement.valid ? measurement.receipt.fresh_until : ''),
      ...observations.map(row => instant(row.policy.expires_at)))) fail()
  if (scored === null) throw Error('Facebook performance evidence is unscored.')
  if (measurement.valid === false) throw Error('Facebook public signal measurement is invalid.')
  if (measurement.receipt.receipt_id !== proof.public_signal_measurement_receipt_id) fail()
  return { binding, packet, proof, sourceUrl, performanceReceipt: scored,
    momentumReceipt: measurement.receipt, freshnessReceipt: freshness }
}

/** Stable immutable source binding; copy and media versions are checked separately by the saved-version gate. */
export async function verifyFacebookEvidence(
  admin: SupabaseClient,
  input: { calendar: Row; queue: Row; work: Row; receiptId: string; now: Date },
): Promise<string> {
  const { calendar, queue, work, receiptId, now } = input
  const { binding, packet, proof, sourceUrl, performanceReceipt, momentumReceipt, freshnessReceipt } =
    await loadFacebookResearchEvidence(admin, calendar, receiptId, now)
  const wm = object(work.metadata)
  const qm = object(queue.rag_context)
  const handoff = object(object(calendar.metadata).platform_draft_handoff)
  const receipts = await currentBrainReceipts(admin, now).catch(() => fail())
  const receipt = receipts.find(row => row.receipt_id === receiptId)
  const citation = receipt && brainCitation(receipt)
  const citations = Array.isArray(wm.source_receipts) ? wm.source_receipts : []
  if (!citation || work.id !== handoff.work_item_id || queue.id !== calendar.social_content_id
    || handoff.social_content_id !== queue.id || wm.calendar_item_id !== calendar.id
    || wm.social_content_id !== queue.id || wm.channel !== 'facebook'
    || wm.authorized_by !== binding.owner_id || calendar.metadata.authorized_by !== binding.owner_id
    || queue.platform !== 'facebook' || queue.content_format !== 'single_image'
    || !Array.isArray(queue.target_platforms) || queue.target_platforms.length !== 1
    || queue.target_platforms[0] !== 'facebook' || queue.scheduled_for != null
    || qm.calendar_item_id !== calendar.id || qm.linked_agent_work_item_id !== calendar.agent_work_item_id
    || qm.authorized_by !== binding.owner_id || qm.facebook_evidence_seed_version !== binding.queue_seed_version
    || !Number.isFinite(instant(queue.created_at)) || instant(queue.created_at) < instant(binding.queue_seed_version)
    || instant(queue.created_at) > now.getTime() + 60_000
    || !Number.isFinite(instant(queue.updated_at)) || instant(queue.updated_at) < instant(queue.created_at)
    || citations.length !== 1 || digest(citations[0]) !== digest(citation)
    || !Array.isArray(wm.research_packet_ids) || wm.research_packet_ids.length !== 1
    || wm.research_packet_ids[0] !== packet.id
    || wm.external_execution_enabled !== false || qm.external_execution_enabled !== false) fail()
  const verified = digest({
    calendar_id: calendar.id, scheduled_for: calendar.scheduled_for, work_id: work.id,
    queue_id: queue.id, queue_seed_version: binding.queue_seed_version,
    owner_id: binding.owner_id, receipt_id: receiptId, receipt: citation,
    packet_id: packet.id, packet_version: packet.updated_at, source_url: sourceUrl,
    topic_key: binding.topic_key, format: binding.format, audience: binding.audience,
    outlier_score: packet.outlier_score, performance_receipt_sha256: performanceReceipt.receipt_sha256,
    momentum_receipt_id: momentumReceipt.receipt_id, freshness_receipt: freshnessReceipt, proof,
  })
  if (calendar.authorization_status === 'authorized'
    && object(calendar.metadata).facebook_evidence_digest !== verified) fail()
  return verified
}
