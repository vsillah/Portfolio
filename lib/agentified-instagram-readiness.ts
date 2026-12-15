import { createHash } from 'node:crypto'
import { isDeepStrictEqual as same } from 'node:util'
import { verifiedCarouselReservation } from './agentified-instagram-carousel'
import { instagramCarouselReviews } from './agentified-instagram-review'
import { SOCIAL_BACKLOG_POLICY } from './social-backlog-orchestration'

type RecordData = Record<string, any>
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const nonempty = (s: unknown) => typeof s === 'string' && s.trim().length > 0
const policy = 'approved_first_party_accomplishment'
const locks = {
  provider_generation: true, render: true, upload: true, schedule: true, publish: true, send: true,
}
const disabled = {
  external_execution_enabled: false, external_execution: false, provider_generation_enabled: false,
  upload_enabled: false, schedule_enabled: false, publish_enabled: false, outreach_send_enabled: false,
  notifications_enabled: false, human_gate_required: true, review_required: true, provider_blocked: true,
  external_action_locks: locks,
} as const
const expectedRow = {
  channel: 'instagram', authorization_status: 'pending', due_status: 'planned', autonomy_eligible: false,
  social_content_id: null, agent_work_item_id: null, last_pinged_at: null,
} as const
const boundary = {
  mode: 'local_snapshot_only', conversion_allowed: false, external_execution: false, release_authorized: false,
  ...SOCIAL_BACKLOG_POLICY.side_effects,
} as const

export const workshopProof = {
  merged_pr_url: 'https://github.com/vsillah/Portfolio/pull/1240',
  merge_commit_sha: 'aa01eac9298761969e24e13c13a24a5d7ae32b30',
  merged_at: '2026-11-07T14:35:29Z',
  artifact_ref: 'lib/agentified-workshop-content.json',
  artifact_sha256: 'c9085044ded3eb7449ff2fc21fdd683174b7d5c16049c47a37b824ab4de12d6a',
} as const

// Trusted independently of all proposed row values, including the actor.
// Replacing the source, authority and readback together must also fail.
export const snapshotDigests = {
  evidence: '98cd25c093a84010e98083c0b337ef37dde9b958696cfd5035d36ec748dffd6f',
  verification: '6c1c50281842bb676f8e4e40f6901cefdde75e2a9a38089f8a07a78175358053',
} as const

export function blockedReadiness(reason: 'snapshot' | 'history' | 'version' | 'authority' | 'research' | 'locks' | 'expiry') {
  return { ...boundary, status: 'invalid_snapshot', reason, proposal: null } as const
}

export function assessInstagramReservation(internal: string, trusted: { evidence: string; verification: string }, now: Date) {
  try {
    if (sha(trusted.evidence) !== snapshotDigests.evidence || sha(trusted.verification) !== snapshotDigests.verification) {
      return blockedReadiness('snapshot')
    }
    const e = JSON.parse(trusted.evidence), v = JSON.parse(trusted.verification)
    if (sha(internal) !== e.internal_packet_sha256) return blockedReadiness('snapshot')
    const { campaign, calendar, src, research } = JSON.parse(internal)
    const { authority, renewal, accomplishment } = e
    const [original, review] = instagramCarouselReviews
    const m = calendar.metadata, held = m.reservation, prep = m.publish_preparation
    const actor = research.actor_metadata, freshness = actor.source_freshness_receipt
    const practitioner = research.pattern_packet.practitioner_evidence
    const slot = Date.parse(review.scheduled_for)
    const refreshStart = slot - 48 * 3600000
    const deadline = slot - SOCIAL_BACKLOG_POLICY.preparation_lead_days * 86400000
    const verified = Date.parse(v.verified_at)
    if (!(Date.parse(authority.authorized_at) <= verified && verified <= +now && +now < slot)
      || Date.parse(renewal.earliest_refresh) !== refreshStart || v.earliest_refresh !== renewal.earliest_refresh
      || v.refresh_before !== review.scheduled_for || v.expiry !== review.expires_at
      || renewal.expires_at !== review.expires_at || freshness.expires_at !== review.expires_at
      || renewal.approval_expires_on_change !== true || freshness.invalid_on_change !== true
      || v.fresh_version !== true) return blockedReadiness('expiry')

    // Aggregate history cannot clear a live release. Preserve unrelated
    // cancellations and require a fresh cross-identity check before conversion.
    if (v.total !== 1 || v.queue_count !== 0 || v.unlinked !== true || v.unpinged !== true
      || v.due_status !== 'planned' || v.authorization_status !== 'pending' || v.autonomy_eligible !== false
      || v.preparation !== 'blocked' || v.retries !== '0' || v.external_execution !== false
      || [v.new_provider_calls, v.new_uploads, v.new_notifications, v.new_external_schedules, v.new_posts].some(n => n !== 0)
      || Object.entries(expectedRow).some(([key, value]) => (calendar[key] ?? null) !== value)
      || prep.status !== 'blocked' || prep.retry_count !== 0 || prep.source_lineage !== v.lineage
      || prep.evidence_version !== e.source_lineage || v.lineage !== e.source_lineage
      || ['prior_gate', 'platform_submission_gate', 'platform_submission_reconciliation', 'platform_draft_handoff',
        'cancelled_at', 'canceled_at', 'schedule_cancelled_at', 'publication_cancelled_at', 'release_id', 'claimed_at']
        .some(key => [m, held, prep, calendar].some(obj => key in obj))) return blockedReadiness('history')

    const pack = verifiedCarouselReservation(m.instagram_carousel, authority, now)
    if (!pack || calendar.id !== v.calendar_id || calendar.id !== actor.calendar_item_id || calendar.id !== src.metadata.calendar_item_id
      || calendar.title !== review.title || m.agentified_asset_id !== review.reference
      || m.product_identity !== review.product || calendar.campaign_phase !== 'teach' || m.candidate_key !== e.candidate_key
      || campaign.id !== authority.campaign_id || campaign.id !== v.campaign || campaign.id !== calendar.campaign_id
      || campaign.id !== actor.campaign_id || campaign.id !== src.metadata.campaign_id || campaign.slug !== m.campaign_slug
      || campaign.updated_at !== v.campaign_version || campaign.updated_at !== authority.campaign_version
      || campaign.updated_at !== held.campaign_version || calendar.updated_at !== authority.authorized_at
      || calendar.scheduled_for !== review.scheduled_for || renewal.scheduled_for !== review.scheduled_for
      || Date.parse(v.scheduled_for) !== slot || Date.parse(prep.scheduled_for) !== slot || held.refresh_before !== review.scheduled_for
      || m.preparation_lead_days !== SOCIAL_BACKLOG_POLICY.preparation_lead_days
      || [calendar.authorization_due_at, m.preparation_deadline, e.preparation_deadline, v.authorization_due_at, prep.trigger_at,
        prep.preparation_deadline].some(value => Date.parse(value) !== deadline)
      || src.receipt_id !== authority.source_receipt_id || src.receipt_id !== v.source_receipt_id
      || src.receipt_id !== actor.source_receipt_id || src.receipt_id !== m.source_receipt_id
      || research.id !== authority.source_packet_id || research.id !== v.source_packet_id || research.id !== held.source_packet_id
      || research.id !== src.metadata.source_packet_id || !same(m.research_packet_ids, [research.id])
      || research.updated_at !== authority.source_version || research.updated_at !== v.source_version
      || research.updated_at !== held.source_version || research.updated_at !== freshness.evidence_version
      || !same(m.visual_asset_binding, { kind: 'carousel', source_manifest_sha256: review.source_manifest_sha256,
        asset_sha256s: pack.binding.asset_sha256s }) || m.visual_human_qa_approved_at !== review.visual_human_qa_approved_at
      || m.visual_source_manifest_sha256 !== review.source_manifest_sha256) return blockedReadiness('version')

    if (v.owner_match !== true || v.renewal_parity !== true || v.original_review_preserved !== true
      || v.scope !== review.scope || renewal.scope !== review.scope || renewal.version !== review.version
      || v.source_commit !== review.source_commit || renewal.source_commit !== review.source_commit
      || renewal.package_fingerprint !== review.package_fingerprint || renewal.manifest_sha256 !== review.manifest_sha256
      || renewal.human_qa_sha256 !== review.human_qa_sha256 || renewal.human_qa_scope !== 'local_review_only'
      || renewal.previous_fingerprint !== original.package_fingerprint || renewal.original_qa_expiry !== original.expires_at
      || renewal.recorded_at !== authority.authorized_at || !nonempty(renewal.authority) || !nonempty(renewal.authority_ref)
      || !same(renewal, src.metadata.renewal) || !same(renewal, actor.renewal)
      || Object.entries(renewal).some(([k, value]) => !same(held[k], value))
      || !same(accomplishment, src.metadata.accomplishment_receipt) || !same(accomplishment, actor.accomplishment_receipt)
      || Object.entries(workshopProof).some(([k, value]) => accomplishment[k] !== value)
      || m.accomplishment_receipt_id !== accomplishment.receipt_id || !nonempty(accomplishment.receipt_id)
      || accomplishment.public_safe !== true || accomplishment.raw_content_included !== false
      || !nonempty(accomplishment.approved_by) || accomplishment.approved_by !== src.approved_by
      || freshness.approved_by !== src.approved_by || freshness.authorization_ref !== renewal.authority_ref
      || src.approved_at !== authority.authorized_at || src.approved_at !== v.approved_at
      || accomplishment.approved_at !== src.approved_at || Date.parse(src.approved_at) < Date.parse(workshopProof.merged_at)
      || src.approval_status !== 'approved' || src.product_identity !== review.product || src.lifecycle_stage !== 'production_deployed'
      || src.source_kind !== 'approved_repository_implementation' || src.privacy_classification !== 'public_safe'
      || src.raw_content_included !== false || src.metadata.raw_private_content_included !== false || src.metadata.approved_summary_only !== true
      || src.summary_sha256 !== sha(src.approved_summary)
      || src.receipt_id !== 'coverage:' + sha([src.source_kind, src.source_id, src.product_identity, src.lifecycle_stage, src.summary_sha256].join('|')).slice(0, 32)
    ) return blockedReadiness('authority')

    // A database default of zero is not an observed result. This branch cannot
    // qualify comparative research, or change the production research gate.
    const claims = pack.ordered_slides.map(s => s.claim)
    const redaction = practitioner.redaction_receipt
    if ([m.source_policy, src.metadata.source_policy, actor.source_policy].some(p => p !== policy)
      || research.status !== 'review_ready' || v.research_status !== research.status || research.platform !== 'instagram'
      || research.pattern_status !== 'usable_framework' || !nonempty(research.privacy_notes)
      || ('outlier_score' in research && research.outlier_score !== 0) || !same(research.metrics, {})
      || [actor.performance_evidence, v.performance, research.score_breakdown.status, research.score_breakdown.outlier_verdict].some(x => x !== 'unscored')
      || research.score_breakdown.performance_evidence !== false
      || !same(practitioner.supported_claims, claims) || src.approved_summary !== claims.join(' ')
      || research.pattern_packet.source_use_boundary !== e.scope.join(' ') || !e.scope.length
      || practitioner.status !== 'approved' || practitioner.approval_scope !== 'source_owner_unchanged_first_party_evidence_only'
      || !same(practitioner.source_provenance, [{ source_type: src.source_kind, source_id: src.receipt_id,
        approved_for_public_use: true, source_url: src.evidence_url }])
      || practitioner.disclosure_boundary.classification !== 'anonymized'
      || !same(redaction, e.redaction) || redaction.status !== 'passed' || !nonempty(redaction.reviewed_by)
      || !same(redaction.unresolved_identifier_types, []) || redaction.reviewed_at !== authority.authorized_at
      || freshness.privacy_clearance.status !== 'cleared' || freshness.privacy_clearance.receipt_id !== redaction.receipt_id
      || freshness.rights_clearance.status !== 'cleared_for_bounded_claim_support'
      || freshness.status !== 'passed' || freshness.provenance_status !== 'verified_primary_source'
      || freshness.source_url !== src.evidence_url || research.source_url !== src.evidence_url
      || freshness.source_sha256 !== renewal.source_hashes[src.evidence_url] || !same(freshness.source_hashes, renewal.source_hashes)
      || !same(actor.observations, e.observed) || e.observed.length !== 2 || Object.keys(renewal.source_hashes).length !== 2
      || !pack.ordered_slides.every(s => renewal.source_hashes[s.source_url] === s.source_sha256
        && e.observed.some((o: RecordData) => o.url === s.source_url && o.http === 200 && o.matched === true
          && o.normalized_text_sha256 === s.source_sha256 && Date.parse(o.observed_at) <= Date.parse(research.updated_at)))
      || !same(actor.original_assessments, e.assessmentRefs) || e.assessmentRefs.length !== 6
      || !e.assessmentRefs.every((a: RecordData) => a.live_receipt === false)
    ) return blockedReadiness('research')

    if (v.campaign_status !== 'draft' || campaign.status !== 'draft' || held.state !== 'internal_hold_only'
      || Object.entries(disabled).some(([key, value]) => !same(m[key], value))
      || renewal.never_auto_publish !== true || v.final_refresh_required !== true
      || ![held.release_authorized, src.metadata.external_execution, src.metadata.release_authorized, actor.release_authorized,
        actor.external_execution, renewal.external_execution].every(flag => flag === false)) return blockedReadiness('locks')

    const refreshState = +now < refreshStart ? 'outside_window' : 'independent_refresh_required'
    return {
      ...boundary, status: 'blocked', verified_as_of: v.verified_at,
      research: { internal_eligible: true, claim_type: 'first_party_accomplishment', scope: 'teaching_example_only',
        source: policy, merged_pr: 1240, status: 'review_ready',
        performance: 'unscored', outlier_qualified: false, comparative_claims: false, publication_approved: false },
      proposal: {
        mode: 'same_row_only', operation: 'conditional_update', required_matches: 1,
        target_scope: 'internal_calendar_intake', requires_new_reviewed_package: true,
        calendar_id: calendar.id, expected_updated_at: calendar.updated_at,
        expected_fingerprint: review.package_fingerprint, expected_lineage: v.lineage,
        expected_manifest_sha256: review.manifest_sha256, expected_source_manifest_sha256: review.source_manifest_sha256,
        expected_campaign_id: campaign.id, expected_campaign_version: campaign.updated_at,
        expected_source_packet_id: research.id, expected_source_version: research.updated_at,
        expected_predicates: { ...expectedRow, metadata: disabled, reservation_scope: review.scope,
          reservation_state: 'internal_hold_only', release_authorized: false, preparation_status: 'blocked' },
        scheduled_for: review.scheduled_for, expires_at: review.expires_at, invalid_on_change: true,
        insert_allowed: false, preserve_history: true, rearm_allowed: false, reschedule_allowed: false,
        on_conflict: 'stop_and_requalify', retain_execution_locks: true,
        preparation_deadline: e.preparation_deadline, refresh_from: renewal.earliest_refresh, refresh_before: review.scheduled_for,
        refresh_state: refreshState,
      },
      blockers: {
        authority: { observed: 'reservation_only', required: 'Obtain separate same-row conversion authority and a newly reviewed hosted intake. Preserve the hold and all prior decisions in history.' },
        history: { observed: 'snapshot_only', required: 'Re-read and lock the row. Check related identities, slot, assets, work, queue, receipts and publish history for duplicates, cancellations, prior attempts or uncertain gates. Stop on any conflict.' },
        campaign: { observed: 'draft', required: 'Independently authorize activation and revalidate the current campaign version and cadence.' },
        assets: { observed: 'local_only', required: 'Verify eight owned hosted image URLs by ordered byte hash, caption and alt text. Keep the MP4 review-only.' },
        research: { observed: 'unscored', required: 'Require approved publication research and all existing outlier checks. A default zero supplies no performance evidence.' },
        refresh: { observed: refreshState, required: 'Within the 48-hour window recheck both sources, privacy, rights and media. Bind the approved digest to the latest version. The observation must precede or match that version.' },
        review: { observed: 'local_assessments_only', required: 'Require independent selection, authorized handoff, copy and section approvals, six immutable receipts and the canonical decision.' },
        release: { observed: 'locked', required: 'Recheck the account, due time and expiry, final approval and one-time release claim. Reconcile ambiguity without retrying.' },
      },
    } as const
  } catch {
    return blockedReadiness('snapshot')
  }
}
