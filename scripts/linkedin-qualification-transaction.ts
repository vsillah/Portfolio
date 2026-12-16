import { isDeepStrictEqual as same } from 'node:util'
import { measuredImageBlocker, ownerDecision } from '../lib/linkedin-image-evidence'
import { type ReminderTrace } from '../lib/linkedin-calendar-reminders'
import { approvedLegacyLane, inspectLinkedInEvidence, inspectLinkedInQualification, linkedInImageScope } from '../lib/linkedin-standalone-preparation'
import { buildCalendarCreativeBinding, fingerprint, reviewTime, sha256, timestamp, validateCalendarReviews } from '../lib/social-calendar-five-reviews'
import { IMAGE_POLICY } from '../lib/social-calendar-preparation'
import { type SocialContentCalendarItem } from '../lib/social-content-calendar'
import { hasSocialCopyReleaseEvidence } from '../lib/social-copy-revision'
import { readPractitionerContentQuality } from '../lib/social-practitioner-content'
import { matchesRepositoryApproval, repositoryTimes } from '../lib/social-repository-evidence'
import { type Intake, validTime } from './linkedin-qualification-authority'
import { byId, type Database, readStore, transaction } from './linkedin-qualification-store'

type Row = Record<string, any>
const time = (value: unknown) => reviewTime(timestamp.parse(value))
const join = (c: Row, q: Row) => ({ ...c, social_content_queue: q }) as SocialContentCalendarItem

// Only an explicitly signed repair can advance the approved_at pin. Nothing
// here can modify the source register or manufacture a historical approval.
async function reconcilePins(db: Database, input: Intake, c: Row, q: Row, topic: Row, now: Date) {
  const t = topic.metadata, lane = t.channel_lanes.linkedin, draft = lane.draft_packet
  const pins = q.rag_context.source_receipts
  if (!Array.isArray(pins) || !pins.length || pins.length > 50 || fingerprint(pins) !== input.spec.source_pins_sha256)
    throw Error('Wrong source pins')
  const mirrors = [q.rag_context, t, t.insight, c.metadata, lane, draft, draft.fields, draft.shared_source,
    draft.asset_review_packet, q.rag_context.reviewed_visual_packet].filter(row => row?.source_receipts != null)
  if (mirrors.some(row => !same(row.source_receipts, pins))) throw Error('Inconsistent source lineage')
  const { data } = await readStore(db).from('social_topic_source_receipts').select('*')
    .in('receipt_id', pins.map(pin => pin.receipt_id)).limit(pins.length + 1)
  if (data?.length !== pins.length) throw Error('Missing approval')
  let changed = false
  const updated = pins.map(pin => {
    const row = data.find(row => row.receipt_id === pin.receipt_id)
    if (!row) throw Error('Unknown receipt')
    if (row.source_group !== 'repository_documents' && !row.source_kind.startsWith('approved_repository_')) return pin
    if (!matchesRepositoryApproval(row, now.toISOString()) || !same(pin.product_ids, [row.product_identity])
      || !['source_kind', 'source_id', 'summary_sha256', 'provenance', 'approved_by', 'approval_status',
        'privacy_classification', 'raw_content_included'].every(k => pin[k] === row[k])) throw Error('Unverified repository source')
    if (row.approved_at === pin.approved_at) return pin
    if (!input.spec.rebind || time(row.approved_at) < time(pin.approved_at)
      || time(row.approved_at) > time(input.g.issued_at)) throw Error('Stale or backdated receipt')
    changed = true
    return { ...pin, approved_at: row.approved_at }
  })
  if (changed !== input.spec.rebind) throw Error('Unexpected rebind')
  const repository = data.filter(row => row.source_group === 'repository_documents')
  if (q.rag_context.repository_approvals_sha256 != null || t.prior_linkedin_source_receipts != null)
    throw Error('Existing protected source binding')
  if (repository.length) q.rag_context.repository_approvals_sha256 = repositoryTimes(repository)
  if (changed) t.prior_linkedin_source_receipts = pins
  for (const row of mirrors) row.source_receipts = updated
}

function replaceCaption(input: Intake, c: Row, q: Row, topic: Row, work: Row) {
  const { edit, spec, g } = input
  if (!edit) return
  const { caption, evidence } = edit
  const ctx = q.rag_context, t = topic.metadata, m = c.metadata
  // Verify the previous lane before touching any of its receipts. A missing
  // original cannot be repaired by supplying an apparently valid replacement.
  if (evidence.prior_calendar_version !== c.updated_at || evidence.prior_queue_version !== q.updated_at
    || evidence.prior_sha256 !== fingerprint({ c, q, topic, work }) || !approvedLegacyLane(join(c, q), q, topic, true)
    || [c, q, topic, work].some(row => time(row.updated_at) >= time(evidence.approved_at))
    || hasSocialCopyReleaseEvidence(q) || q.status !== 'draft' || q.reviewed_by != null || ctx.copy_revision
    || ctx.deterministic_visual_asset || ctx.linkedin_replacement || t.prior_linkedin_lane
    || ctx.content_calibration?.operator_feedback || ctx.media_review || ctx.campaign_review_handoff
    || Object.values(ctx.section_gate_reviews ?? {}).some(v => !['approved', 'pending'].includes((v as Row).status))
    || evidence.packet_id === m.reviewed_visual_packet_id || caption === q.post_text || sha256(caption) !== spec.post_sha256)
    throw Error('Unverified prior creative')
  const quality = readPractitionerContentQuality({ practitioner_content_quality: evidence.practitioner_content_quality,
    content_calibration: { experiment_tags: evidence.experiment_tags } })
  if (!quality || time(quality.evidence_packet.redaction_receipt.reviewed_at) > time(evidence.approved_at)
    || time(quality.framework_application?.applied_at) > time(evidence.approved_at)) throw Error('Unverified practitioner evidence')
  const visual = { status: 'human_review_ready', packet_id: evidence.packet_id, asset_sha256s: [spec.image_sha256],
    alt_texts: [spec.alt_text], primary_asset: spec.image_url, external_execution: false }
  const receipt = { proposal_sha256: g.proposal_sha256, replacement_sha256: g.replacement_sha256, prior_sha256: evidence.prior_sha256,
    approved_by: evidence.approved_by, approved_at: evidence.approved_at }
  t.prior_linkedin_lane = t.channel_lanes.linkedin
  t.channel_lanes.linkedin = { status: 'approved', selected_for_content_id: q.id, draft_packet: {
    ...receipt, approval_status: evidence.approval_status, channel: 'linkedin', fields: { post_text: caption },
    shared_source: { work_item_id: topic.id, calendar_item_id: c.id, social_content_id: q.id },
    editorial_revision_receipt: { status: evidence.editorial_revision, sha256: evidence.editorial_revision_sha256 },
    orchestration_evidence: { editorial_challenger: { status: evidence.editorial_challenger, sha256: evidence.challenger_sha256 } },
    asset_review_packet: visual,
  } }
  m.reviewed_visual_packet_id = evidence.packet_id
  q.post_text = caption
  ctx.linkedin_replacement = { ...receipt, prior_gates: ctx.section_gate_reviews ?? {}, prior_quality: ctx.practitioner_content_quality ?? null }
  ctx.reviewed_visual_packet = visual
  ctx.section_gate_reviews = Object.fromEntries(Object.keys(ctx.section_gate_reviews ?? {}).map(key => [key, { status: 'pending' }]))
  ctx.media_review = { status: 'pending' }
  ctx.practitioner_content_quality = quality
  ctx.content_calibration = { ...ctx.content_calibration, experiment_tags: quality.engagement_experiment }
}

async function stageDraft(db: Database, input: Intake, c: Row, q: Row, topic: Row, r: Row, now: Date) {
  const { g, spec } = input, m = c.metadata
  const versions = input.versions!
  if (time(versions.calendar) > time(c.updated_at) || time(versions.queue) > time(q.updated_at)
    || (!input.edit && ((!input.transition && time(versions.calendar) !== time(c.updated_at)) || time(versions.queue) !== time(q.updated_at)))
    || m.visual_asset_binding != null || (q.image_url != null && q.image_url !== spec.image_url)
    || (m.proposal_manifest_sha256 != null && m.proposal_manifest_sha256 !== g.proposal_sha256)
    || Object.values(m.review_checks ?? {}).some(v => !['pass', 'pass_with_jit_refresh'].includes(String(v))))
    throw Error('Conflicting draft evidence')
  await reconcilePins(db, input, c, q, topic, now)
  // Keep the original proposal distinct from the as-yet-uncreated review manifest.
  for (const row of [m, q.rag_context]) {
    if (row.source_manifest_sha256 != null) {
      if (row.source_manifest_sha256 !== g.proposal_sha256) throw Error('Different proposal')
      delete row.source_manifest_sha256
    }
  }
  q.image_url = spec.image_url
  const fields = ['source_url', 'platform', 'pattern_status', 'pattern_packet', 'privacy_notes', 'outlier_score', 'retrieved_at']
  const prior = { research_packet_ids: topic.metadata.research_packet_ids,
    approved_research_patterns: topic.metadata.insight.approved_research_patterns }
  if (topic.metadata.prior_linkedin_research != null || !Array.isArray(prior.research_packet_ids)
    || !Array.isArray(prior.approved_research_patterns) || prior.research_packet_ids.length > 1
    || prior.approved_research_patterns.length !== prior.research_packet_ids.length
    || prior.approved_research_patterns.some((p: Row) => p.packet_id !== prior.research_packet_ids[0] || p.platform !== 'linkedin'))
    throw Error('Ambiguous prior research')
  topic.metadata.prior_linkedin_research = prior
  topic.metadata.research_packet_ids = [r.id]
  topic.metadata.insight.approved_research_patterns = [
    { packet_id: r.id, ...Object.fromEntries(fields.map(key => [key, r[key]])) },
  ]
  Object.assign(m, {
    proposal_manifest_sha256: g.proposal_sha256,
    jit_refresh_status: spec.jit_refresh_status, jit_refresh_packet_sha256: spec.jit_refresh_packet_sha256,
    jit_refreshed_at: spec.jit_refreshed_at, jit_refresh_expires_at: spec.jit_refresh_expires_at,
    review_checks: { ...m.review_checks, ...spec.review_checks },
    visual_asset_binding: { kind: 'single_image', primary_asset: spec.image_url,
      asset_sha256s: [spec.image_sha256], alt_texts: [spec.alt_text], linkedin_image_evidence: {
        approval_id: g.approval_id, snapshot_sha256: fingerprint(input.analytics), research_sha256: fingerprint(r),
      } },
  })
  return buildCalendarCreativeBinding(c, q, {
    media_sha256s: [spec.image_sha256], alt_texts: [spec.alt_text], source_commit: spec.source_commit,
    source_manifest_sha256: g.proposal_sha256, review_mp4_sha256: spec.review_mp4_sha256,
  })
}

async function retire(db: Database, traces: ReminderTrace[], input: Intake) {
  for (const trace of traces) {
    const { work, run } = trace
    await db.query(`update public.agent_work_items set status='cancelled', completed_at=now(), updated_at=now()
      where id=$1 and status='queued' and updated_at=$2`, [work.id, work.updated_at])
    // Preserve the stale outcome, original completion time and event stream.
    await db.query(`update public.agent_runs set status='completed', current_step='closed_unexecuted', updated_at=now()
      where id=$1 and status='stale' and updated_at=$2`, [run.id, run.updated_at])
    await db.query(`insert into public.linkedin_calendar_work_dispositions
      (work_item_id, run_id, calendar_item_id, decided_by_user_id, decided_at, authorization_sha256,
       prior_work_version, prior_run_version, prior_sha256) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [work.id, run.id, work.source_id, input.policy.owner, input.approval!.decided_at,
      fingerprint(input.approval), work.updated_at, run.updated_at, fingerprint(trace)])
  }
}

function stageIdentity(input: Intake) {
  const { g } = input
  return fingerprint({ authority: g.authority_sha256, request: g.request_sha256, history: g.history_sha256,
    original: g.original_export_sha256, replacement: g.replacement_sha256, dateTransition: g.date_transition_sha256, proposal: g.proposal_sha256, research: g.research_sha256,
    run: g.run_id, artifact: g.artifact_id, approval: g.approval_id })
}

async function register(db: Database, input: Intake, metadata: Row) {
  const { g, packet, policy, approval } = input
  await db.query(`insert into public.social_calendar_review_results
    (calendar_item_id,social_content_id,content_updated_at,position,version,binding,review)
    select $1,$2,$3,ord,$4::jsonb->>'version',$4::jsonb->'binding',value
    from jsonb_array_elements($4::jsonb->'reviews') with ordinality t(value,ord)`,
  [g.calendar_id, g.queue_id, packet!.binding.content_updated_at, JSON.stringify(packet)])
  await db.query(`insert into public.agent_approvals
    (id,run_id,approval_type,status,requested_at,decided_by_user_id,decided_at,metadata,decision_notes)
    values ($1,$2,$3,'approved',$4,$5,$6,$7,$8)`, [g.approval_id, g.run_id, IMAGE_POLICY, g.issued_at,
    policy.owner, approval!.decided_at, metadata, fingerprint(approval)])
}

export async function qualify(db: Database, input: Intake) {
  const { g, spec, analytics, packet, policy, approval } = input
  const staging = g.action === 'stage'
  return transaction(db, !!approval, async now => {
    validTime(policy, g, now)
    const [c, q, topic, work, r] = await Promise.all([
      byId(db, 'social_content_calendar_items', g.calendar_id), byId(db, 'social_content_queue', g.queue_id),
      byId(db, 'agent_work_items', g.topic_id), byId(db, 'agent_work_items', g.handoff_id),
      byId(db, 'social_content_research_packets', g.research_id),
    ])
    const expires = policy.evidence_expires_at
    if (c.metadata.authorized_by !== policy.owner || c.agent_work_item_id !== topic.id
      || c.metadata.platform_draft_handoff.work_item_id !== work.id || c.social_content_id !== q.id
      || q.rag_context.source !== 'approved_social_insight_linkedin_lane'
      || fingerprint(r) !== g.research_sha256 || expires !== r.actor_metadata.source_freshness_receipt.expires_at
      || [c, topic, q, work, r].some(row => time(row.updated_at) > time(g.issued_at))
      || time(spec.jit_refreshed_at) > time(g.issued_at) || time(c.scheduled_for) <= +now * 1000
      || (approval && time(approval.decided_at) > +now * 1000)) throw Error('Invalid authorization or version')
    const conflicts = await db.query(`select 1 from public.agent_approvals where id=$1 or run_id=$2 or
      (approval_type=$3 and metadata->>'calendar_item_id'=$4 and metadata->>'content_updated_at'=$5) limit 1`,
    [g.approval_id, g.run_id, IMAGE_POLICY, c.id, q.updated_at])
    if (conflicts.rows.length) throw Error('Existing decision')
    const original = fingerprint({ c, q, topic, work, r })
    if (staging) {
      const { transition, versions } = input
      const changed = time(versions!.scheduled_for) !== time(c.scheduled_for)
      if (changed !== !!transition || (transition && (
        transition.prior_sha256 !== fingerprint({ c, q, topic, work })
        || time(transition.saved_scheduled_for) !== time(c.scheduled_for)
        || time(transition.previous_scheduled_for) >= time(c.scheduled_for)
        || time(work.metadata.scheduled_for) !== time(c.scheduled_for)
        || [c.updated_at, work.updated_at, c.metadata.authorized_at, work.metadata.authorized_at]
          .some(t => time(t) < time(transition.approved_at))))) throw Error('Verify a separately saved date authorization')
      replaceCaption(input, c, q, topic, work)
    }
    if (spec.post_sha256 !== sha256(q.post_text)) throw Error('Unapproved copy')
    const binding = staging ? await stageDraft(db, input, c, q, topic, r, now) : packet!.binding
    const preview = readStore(db, { social_content_queue: q, agent_work_items: topic })
    const inspected = await inspectLinkedInEvidence(preview, join(c, q), now,
      { binding, beforeClosure: staging && spec.retire_reminders })
    if (inspected.state !== 'inspected' || inspected.reviews.length || inspected.work.id !== work.id
      || inspected.r.id !== r.id || inspected.topic?.id !== topic.id) throw Error('Unverified candidate')
    const { held } = inspected
    if (staging && spec.retire_reminders !== !!held?.reminders?.length) throw Error('Wrong reminder scope')
    const scope = linkedInImageScope(join(c, q), q, work, r, binding, topic, held)
    const metadata = ownerDecision.parse({
      calendar_item_id: c.id, social_content_id: q.id, content_updated_at: q.updated_at,
      work_item_id: work.id, work_updated_at: work.updated_at, research_packet_id: r.id, research_updated_at: r.updated_at,
      scope_sha256: scope, artifact_id: g.artifact_id, snapshot_sha256: fingerprint(analytics),
      policy_id: policy.policy_id, policy_version: policy.policy_version, authority_version: policy.authority_version,
      source_class: 'owned_first_party', source_route: 'member_export', evidence_kind: 'approved_historical',
      purpose: IMAGE_POLICY, privacy_cleared: true, rights_cleared: true, retention_approved: true,
      external_execution: false, expires_at: expires,
    })
    const blocker = measuredImageBlocker(analytics, { ...metadata, id: g.approval_id, decided_by_user_id: policy.owner,
      decided_at: g.issued_at }, r.source_url, r.outlier_score)
    if (blocker) throw Error('Unqualified measurements')
    const plan_sha256 = fingerprint({ original, grant: fingerprint(g), metadata, packet, held })
    if (approval && approval.plan_sha256 !== plan_sha256) throw Error('Reviewed plan changed')
    if (staging) {
      const used = await db.query(`select 1 from public.agent_runs where id=$1 or idempotency_key=$2
        union all select 1 from public.agent_run_artifacts where id=$3 limit 1`, [g.run_id, stageIdentity(input), g.artifact_id])
      if (used.rows.length) throw Error('Already staged')
      if (approval) {
        await retire(db, held?.reminders ?? [], input)
        await db.query('update public.agent_work_items set metadata=$1,updated_at=now() where id=$2 and updated_at=$3',
          [topic.metadata, topic.id, topic.updated_at])
        await db.query('update public.social_content_queue set image_url=$1,rag_context=$2,post_text=$3,updated_at=now() where id=$4 and updated_at=$5',
          [q.image_url, q.rag_context, q.post_text, q.id, q.updated_at])
        const savedTopic = await byId(db, 'agent_work_items', topic.id)
        const saved = await byId(db, 'social_content_queue', q.id)
        c.metadata.visual_asset_binding.linkedin_image_evidence.work_sha256 = fingerprint({ work, topic: savedTopic })
        await db.query('update public.social_content_calendar_items set metadata=$1,updated_at=now() where id=$2 and updated_at=$3',
          [c.metadata, c.id, c.updated_at])
        const calendar = await byId(db, 'social_content_calendar_items', c.id)
        const check = await inspectLinkedInEvidence(readStore(db), join(calendar, saved), now, { binding, beforeClosure: false })
        if (check.state !== 'inspected' || check.reviews.length || !same(saved, { ...q, updated_at: saved.updated_at })
          || !same(calendar, { ...c, updated_at: calendar.updated_at }) || !same(savedTopic, { ...topic, updated_at: savedTopic.updated_at })
          || [calendar, saved, savedTopic].some(row => time(row.updated_at) <= time(approval.decided_at)))
          throw Error('Stage changed')
        const savedScope = linkedInImageScope(join(calendar, saved), saved, work, r, {}, savedTopic, check.held)
        await db.query(`insert into public.agent_runs
          (id,kind,runtime,title,status,subject_type,subject_id,triggered_by_user_id,completed_at,idempotency_key,metadata)
          values ($1,$2,'manual','Internal image qualification','completed','social_content_queue',$3,$4,now(),$5,$6)`,
        [g.run_id, IMAGE_POLICY, q.id, policy.owner, stageIdentity(input),
          { scope: savedScope, grant: fingerprint(g), decision: fingerprint(approval), external_execution: false }])
        await db.query(`insert into public.agent_run_artifacts(id,run_id,artifact_type,ref_id,metadata)
          values ($1,$2,$3,$4,$5)`, [g.artifact_id, g.run_id, IMAGE_POLICY, r.id, analytics])
      }
    } else {
      const run = await byId(db, 'agent_runs', g.run_id), artifact = await byId(db, 'agent_run_artifacts', g.artifact_id)
      const first = time(packet!.reviews[0].completed_at)
      if (validateCalendarReviews(c, q, packet, now) || run.kind !== IMAGE_POLICY || run.status !== 'completed'
        || run.runtime !== 'manual' || run.subject_id !== q.id || run.triggered_by_user_id !== policy.owner
        || run.idempotency_key !== stageIdentity(input) || run.metadata.external_execution !== false
        || run.metadata.scope !== linkedInImageScope(join(c, q), q, work, r, {}, topic, held)
        || artifact.run_id !== g.run_id || artifact.ref_id !== r.id || artifact.artifact_type !== IMAGE_POLICY
        || !same(artifact.metadata, analytics) || time(artifact.created_at) !== time(q.updated_at)
        || [artifact.created_at, run.completed_at, topic.updated_at, work.updated_at, r.updated_at].some(t => time(t) >= first)
        || time(packet!.reviews[4].completed_at) >= time(g.issued_at)) throw Error('Unverified saved reviews')
      if (approval) {
        await register(db, input, metadata)
        const verified = await inspectLinkedInQualification(readStore(db), join(c, q), now)
        if (verified.state !== 'ready') throw Error('Registration failed')
      }
    }
    const clock = (await db.query('select clock_timestamp() as checked')).rows[0].checked
    const end = new Date(clock)
    validTime(policy, g, end)
    if (+end >= Date.parse(c.scheduled_for)) throw Error('Deadline passed')
    return { action: g.action, committed: !!approval, plan_sha256, external_execution: false }
  })
}
