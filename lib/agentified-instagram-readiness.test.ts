// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instagramCarouselReviews } from './agentified-instagram-review'
import { assessInstagramReservation, snapshotDigests, workshopProof } from './agentified-instagram-readiness'

type Row = Record<string, any>
const [original, reviewed] = instagramCarouselReviews
const registry = instagramCarouselReviews as unknown as Row[]
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const version = '2026-12-16T10:00:00.123456Z'
const observed_at = '2026-12-16T09:00:00Z'
const now = new Date('2026-12-17T10:00:00Z')
const scheduled_for = reviewed.scheduled_for
const earliest_refresh = '2026-12-26T12:00:00-05:00'
const deadline = '2026-12-22T17:00:00.000Z'
const policy = 'approved_first_party_accomplishment'
const owner = 'private-synthetic-approver'
const source_url = 'https://amadutown.com/agentified'
const sources = [source_url, source_url + '/learningplan']
const slides = Array.from({ length: 8 }, (_, i) => ({
  order: i + 1, claim: 'Synthetic claim ' + i, alt_text: 'Synthetic illustration ' + i, asset_sha256: hash('image-' + i),
  source_url: sources[i % 2], source_sha256: hash(sources[i % 2]),
}))
const caption = slides.map(s => s.claim).join('\n\n')
const caption_sha256 = hash(caption + '\n')
const source_manifest_sha256 = hash(JSON.stringify(slides.map(s => [s.order, s.asset_sha256, s.claim, s.source_sha256])))
const testReview = {
  ...reviewed, caption_sha256, source_manifest_sha256,
  source_order_sha256: hash(JSON.stringify(slides.map(s => [s.order, s.source_url, s.source_sha256]))),
  alt_text_sha256: hash(slides.map(s => 'Slide ' + s.order + '\n' + s.alt_text).join('\n\n') + '\n'),
  package_fingerprint: hash([reviewed.source_commit, source_manifest_sha256, caption_sha256, reviewed.mp4_sha256, reviewed.expires_at].join('|')),
}

function fixture() {
  const campaign_id = randomUUID(), source_packet_id = randomUUID(), calendar_id = randomUUID()
  const summary = slides.map(s => s.claim).join(' ')
  const source_kind = 'approved_repository_implementation'
  const source_receipt_id = 'coverage:' + hash([source_kind, 'test', 'agentified', 'production_deployed', hash(summary)].join('|')).slice(0, 32)
  const authority = { campaign_id, source_packet_id, source_receipt_id, authorized_at: version, campaign_version: version, source_version: version }
  const { scope, product, title, reference, destination, source_commit, expires_at, manifest_sha256, human_qa_sha256,
    package_fingerprint, visual_human_qa_approved_at } = testReview
  const asset_sha256s = slides.map(s => s.asset_sha256)
  const source_hashes = Object.fromEntries(sources.map(s => [s, hash(s)]))
  const observed = sources.map(url => ({ url, matched: true, http: 200, observed_at, normalized_text_sha256: hash(url) }))
  const renewal = { version: 2, scope, scheduled_for, source_commit, package_fingerprint, manifest_sha256, source_hashes,
    source_manifest_sha256, asset_sha256s, human_qa_sha256, human_qa_scope: 'local_review_only', previous_fingerprint: original.package_fingerprint,
    original_qa_expiry: original.expires_at, expires_at, earliest_refresh, approval_expires_on_change: true, recorded_at: version,
    authority: 'test authorization', authority_ref: 'private-authority', never_auto_publish: true, external_execution: false }
  const accomplishment = { ...workshopProof, public_safe: true, raw_content_included: false, approved_by: owner, approved_at: version, receipt_id: 'test-owner-receipt' }
  const redaction = { status: 'passed', reviewed_by: 'test', reviewed_at: version, unresolved_identifier_types: [], receipt_id: 'test-redaction' }
  const assessmentRefs = ['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'].map(kind => ({ kind, live_receipt: false }))
  const lineage = hash('lineage')
  const verification = { calendar_id, campaign: campaign_id, campaign_status: 'draft', source_packet_id, source_receipt_id, approved_at: version,
    campaign_version: version, source_version: version, scope, expiry: expires_at, source_commit, earliest_refresh,
    scheduled_for, authorization_due_at: deadline, refresh_before: scheduled_for, final_refresh_required: true,
    unlinked: true, unpinged: true, total: 1, queue_count: 0, due_status: 'planned', authorization_status: 'pending', autonomy_eligible: false,
    preparation: 'blocked', retries: '0', external_execution: false, new_provider_calls: 0, new_uploads: 0, new_posts: 0,
    new_external_schedules: 0, new_notifications: 0, lineage, verified_at: '2026-12-16T11:00:00Z', owner_match: true,
    fresh_version: true, renewal_parity: true, original_review_preserved: true, research_status: 'review_ready', performance: 'unscored' }
  const evidence = { authority, renewal, accomplishment, redaction, observed, assessmentRefs, scope: ['Test teaching example only.'],
    source_lineage: lineage, preparation_deadline: deadline, candidate_key: 'test-key' }
  const common = { source_policy: policy, campaign_id, calendar_item_id: calendar_id, external_execution: false,
    release_authorized: false, accomplishment_receipt: accomplishment, renewal }
  const internal = {
    campaign: { id: campaign_id, updated_at: version, status: 'draft', slug: 'test' },
    src: { receipt_id: source_receipt_id, source_id: 'test', source_kind, product_identity: product, lifecycle_stage: 'production_deployed',
      approved_summary: summary, summary_sha256: hash(summary), approved_at: version, approval_status: 'approved', approved_by: owner,
      raw_content_included: false, privacy_classification: 'public_safe', evidence_url: source_url,
      metadata: { ...common, source_packet_id, approved_summary_only: true, raw_private_content_included: false } },
    research: { id: source_packet_id, updated_at: version, status: 'review_ready', platform: 'instagram', source_url,
      pattern_status: 'usable_framework', privacy_notes: 'Public example', metrics: {},
      score_breakdown: { status: 'unscored', outlier_verdict: 'unscored', performance_evidence: false },
      actor_metadata: { ...common, source_receipt_id, observations: observed, original_assessments: assessmentRefs, performance_evidence: 'unscored',
        source_freshness_receipt: { status: 'passed', provenance_status: 'verified_primary_source', source_url, source_sha256: hash(source_url),
          source_hashes, observed_at, evidence_version: version, expires_at, invalid_on_change: true, approved_by: owner,
          authorization_ref: renewal.authority_ref, privacy_clearance: { status: 'cleared', receipt_id: redaction.receipt_id },
          rights_clearance: { status: 'cleared_for_bounded_claim_support' } } },
      pattern_packet: { source_use_boundary: evidence.scope[0], practitioner_evidence: {
        status: 'approved', approval_scope: 'source_owner_unchanged_first_party_evidence_only', supported_claims: slides.map(s => s.claim),
        source_provenance: [{ source_type: source_kind, source_id: source_receipt_id, source_url, approved_for_public_use: true }],
        disclosure_boundary: { classification: 'anonymized' }, redaction_receipt: redaction } } },
    calendar: { id: calendar_id, campaign_id, channel: 'instagram', campaign_phase: 'teach', updated_at: version, scheduled_for,
      title, authorization_due_at: deadline, due_status: 'planned', authorization_status: 'pending', autonomy_eligible: false,
      metadata: { agentified_asset_id: reference, product_identity: product, campaign_slug: 'test', candidate_key: evidence.candidate_key,
        source_receipt_id, research_packet_ids: [source_packet_id], source_policy: policy, accomplishment_receipt_id: accomplishment.receipt_id,
        visual_source_manifest_sha256: source_manifest_sha256, visual_asset_binding: { kind: 'carousel', asset_sha256s, source_manifest_sha256 },
        visual_human_qa_approved_at, preparation_deadline: deadline, preparation_lead_days: 6, human_gate_required: true, review_required: true,
        provider_blocked: true, external_execution_enabled: false, external_execution: false, provider_generation_enabled: false,
        upload_enabled: false, schedule_enabled: false, publish_enabled: false, outreach_send_enabled: false, notifications_enabled: false,
        external_action_locks: { provider_generation: true, render: true, upload: true, schedule: true, publish: true, send: true },
        reservation: { ...renewal, campaign_version: version, source_version: version, source_packet_id,
          state: 'internal_hold_only', release_authorized: false, refresh_before: scheduled_for },
        publish_preparation: { status: 'blocked', retry_count: 0, trigger_at: deadline, scheduled_for,
          preparation_deadline: deadline, evidence_version: lineage, source_lineage: lineage },
        instagram_carousel: { caption, scope, external_execution: false, authorized_at: version, visual_human_qa_approved_at, ordered_slides: slides,
          binding: { campaign_id, campaign_version: version, source_packet_id, source_version: version, source_receipt_id, channel: 'instagram',
            destination, product, title, reference, source_commit, scheduled_for, expires_at, asset_sha256s, manifest_sha256,
            source_manifest_sha256, package_fingerprint, human_qa_sha256 } } } },
  }
  return { snapshot: JSON.parse(JSON.stringify(internal)) as Row, trusted: structuredClone({ evidence, verification }) }
}

describe('same-row Instagram readiness', () => {
  beforeEach(() => {
    registry[1] = testReview
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Network forbidden') }))
  })
  afterEach(() => {
    registry[1] = reviewed
    expect(fetch).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  function snapshots({ snapshot, trusted }: ReturnType<typeof fixture>) {
    const json = JSON.stringify(snapshot)
    return { json, evidence: JSON.stringify({ ...trusted.evidence, internal_packet_sha256: hash(json) }), verification: JSON.stringify(trusted.verification) }
  }

  // Only this test process trusts the synthetic export. Do not store any
  // protected evidence in the fixture, even when testing a verified plan.
  function check(data: ReturnType<typeof fixture>, clock = now) {
    const files = snapshots(data)
    const saved = { ...snapshotDigests }
    Object.assign(snapshotDigests, { evidence: hash(files.evidence), verification: hash(files.verification) })
    try { return assessInstagramReservation(files.json, files, clock) } finally { Object.assign(snapshotDigests, saved) }
  }

  it.each([undefined, 0])('plans only this held row with unscored default %s and no execution', score => {
    const data = fixture()
    data.snapshot.research.outlier_score = score
    const result = check(data)
    expect(result).toMatchObject({
      status: 'blocked', external_execution: false, conversion_allowed: false, release_authorized: false,
      research: { internal_eligible: true, performance: 'unscored', status: 'review_ready', outlier_qualified: false,
        comparative_claims: false, publication_approved: false },
      proposal: { calendar_id: data.snapshot.calendar.id, expected_updated_at: version, expected_fingerprint: testReview.package_fingerprint,
        expected_campaign_id: data.snapshot.campaign.id, expected_source_packet_id: data.snapshot.research.id,
        scheduled_for, required_matches: 1, insert_allowed: false, rearm_allowed: false, preserve_history: true,
        expected_predicates: { authorization_status: 'pending', social_content_id: null, metadata: { publish_enabled: false } } },
      blockers: { campaign: { observed: 'draft' }, assets: { observed: 'local_only' }, refresh: { observed: 'outside_window' },
        history: { observed: 'snapshot_only' }, release: { observed: 'locked' } },
    })
    expect(check(data)).toEqual(result)
    for (const value of [owner, caption, slides[0].alt_text, 'private-authority', source_url]) expect(JSON.stringify(result)).not.toContain(value)
  })

  it('keeps the final refresh mandatory within 48 hours, then rejects elapsed or expired slots', () => {
    const data = fixture()
    expect(check(data, new Date(earliest_refresh))).toMatchObject({ conversion_allowed: false, proposal: { refresh_state: 'independent_refresh_required' } })
    for (const time of [scheduled_for, reviewed.expires_at, observed_at, 'invalid']) expect(check(data, new Date(time)).proposal).toBeNull()
  })

  it.each([
    ['calendar.scheduled_for', '2026-12-28T12:01:00-05:00'], ['calendar.updated_at', version.replace('456', '457')],
    ['campaign.id', randomUUID()], ['campaign.updated_at', observed_at], ['campaign.status', 'active'],
    ['calendar.due_status', 'cancelled'], ['calendar.agent_work_item_id', randomUUID()], ['calendar.social_content_id', randomUUID()],
    ['calendar.metadata.prior_gate', { status: 'uncertain' }], ['calendar.metadata.publication_cancelled_at', version],
    ['calendar.metadata.platform_submission_reconciliation', {}], ['calendar.metadata.publish_preparation.retry_count', 1],
    ['calendar.metadata.research_packet_ids', []], ['calendar.metadata.external_action_locks.upload', false],
    ['calendar.metadata.notifications_enabled', true], ['calendar.metadata.instagram_carousel.ordered_slides.0.alt_text', 'replacement'],
    ['calendar.metadata.instagram_carousel.binding.package_fingerprint', original.package_fingerprint],
    ['research.status', 'approved'], ['research.outlier_score', 92], ['research.metrics', { views: 10 }],
    ['research.score_breakdown.outlier_verdict', 'outlier'], ['research.actor_metadata.source_policy', 'approved_first_party_proof_and_public_research'],
    ['research.actor_metadata.source_freshness_receipt.evidence_version', observed_at],
    ['research.actor_metadata.source_freshness_receipt.expires_at', version],
    ['research.pattern_packet.source_use_boundary', 'Comparative claim'], ['research.pattern_packet.practitioner_evidence.supported_claims', []],
    ['research.pattern_packet.practitioner_evidence.redaction_receipt.unresolved_identifier_types', ['private']],
    ['src.approved_by', 'substitute'], ['src.metadata.raw_private_content_included', true], ['src.approval_status', 'pending'],
    ['src.metadata.accomplishment_receipt.merged_pr_url', 'https://example.org/pull/1240'],
    ['src.metadata.accomplishment_receipt.merge_commit_sha', 'b'.repeat(40)], ['src.metadata.accomplishment_receipt.artifact_sha256', hash('other')],
  ] as const)('blocks altered %s even before the outer file digest check', (path, replacement) => {
    const data = fixture(), keys = path.split('.')
    const field = keys.pop()!
    keys.reduce((row, key) => row[key], data.snapshot)[field] = replacement
    expect(check(data)).toMatchObject({ proposal: null, external_execution: false, conversion_allowed: false })
  })

  it('rejects duplicate, linked, previously attempted and ambiguous snapshots', () => {
    for (const patch of [{ total: 2 }, { queue_count: 1 }, { owner_match: false }, { unlinked: false }, { new_posts: 1 }, { retries: '1' }]) {
      const data = fixture()
      Object.assign(data.trusted.verification, patch)
      expect(check(data).proposal).toBeNull()
    }
    const files = snapshots(fixture())
    expect(assessInstagramReservation(files.json, files, now).proposal).toBeNull()
    expect(assessInstagramReservation('malformed private text', files, now)).toMatchObject({ reason: 'snapshot', proposal: null })
  })

  it('rejects a consistent substituted approver or readback even when all supplied fields agree', () => {
    const files = snapshots(fixture())
    const saved = { ...snapshotDigests }
    Object.assign(snapshotDigests, { evidence: hash(files.evidence), verification: hash(files.verification) })
    try {
      const json = files.json.replaceAll(owner, 'replacement')
      const evidence = files.evidence.replaceAll(owner, 'replacement').replace(hash(files.json), hash(json))
      expect(assessInstagramReservation(json, { ...files, evidence }, now).proposal).toBeNull()
      expect(assessInstagramReservation(files.json, { ...files, verification: files.verification + ' ' }, now).proposal).toBeNull()
      expect(assessInstagramReservation(json, files, now).proposal).toBeNull()
    } finally { Object.assign(snapshotDigests, saved) }
  })
})
