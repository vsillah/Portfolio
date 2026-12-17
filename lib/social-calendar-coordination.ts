import { assertCalendarBudget, CalendarSpendBlocked } from '../scripts/social-calendar-budget'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { startAgentRun } from './agent-run'
import { supabaseAdmin as admin } from './supabase'
import { fingerprint, object, REVIEW_SEQUENCE, reviewTime, timestamp } from './social-calendar-five-reviews'
import {
  assertCoordinationTurn, checkDraftTransition, COORDINATION, coordinationKey, coordinationState, draftPin, generatedProvenance,
  loadProductionScope, MEDIA_PAUSE, PRODUCTION, readProduction, reference, stageInput, stagingTarget, STAGES,
  type ProductionReference, type Scope, type SignedResult,
} from './social-calendar-production'
import { MEDIA_REQUIRED } from './social-calendar-production-media'
import { dispatchCalendarRole } from './social-calendar-role-transport'
import { validateSocialContentFinalCopyQuality } from './social-content-lifecycle'
import { hasSocialCopyReleaseEvidence, isCalendarSocialCopy, prepareManualCopyUpdate, socialCopyVersion } from './social-copy-revision'

const stop = 'Reconcile the staging calendar authorization, saved version and Agent Ops runs. Automatic retry is disabled.'
type Authorization = {
  calendarId: string
  workId: string | null
  draftId: string | null
  actor: string
  seed: string
}

function editable(scope: Scope) {
  const { queue, work, calendar } = scope
  const rag = object(queue.rag_context)
  if (!isCalendarSocialCopy(queue) || rag.calendar_item_id !== calendar.id || calendar.social_content_id !== queue.id
    || rag.authorized_by !== object(calendar.metadata).authorized_by || hasSocialCopyReleaseEvidence(queue) || queue.reviewed_by || work.approval_id || work.active_run_id
    || !['queued', 'assigned', 'in_progress'].includes(work.status)
    || rag.campaign_review_handoff || rag.linkedin_draft_handoff || rag.platform_draft_handoff
    || rag.copy_review_evidence_receipts || rag.copy_review_candidate_projection || object(rag.copy_revision).request_version
    || Object.values(object(rag.section_gate_reviews)).some(g => object(g).status !== 'pending')
    || (rag.platform_submission_gate != null && object(rag.platform_submission_gate).status !== 'pending')) throw Error(stop)
}

function copyPatch(scope: Scope, ref: ProductionReference, generated: SignedResult) {
  const current = { ...scope.queue, id: String(scope.queue.id) }
  const post_text = object(generated.output).post_text
  if (generated.stage !== 'generation' || generated.run_id !== ref.run_ids[2] || typeof post_text !== 'string'
    || scope.queue.post_text === post_text || object(scope.queue.rag_context).generated_copy_provenance != null
    || validateSocialContentFinalCopyQuality({ ...current, post_text }).status !== 'passed'
    || /\b(?:sample|synthetic|test|demo|mock|placeholder)\s+(?:data|fixture|record)|\b(?:receipt[_ -]?id|source[_ -]?id|sha256|review.only|internal (?:draft|note)|agent instructions?|production note|QA fixture|open-brain:|coverage:)|\b[a-f\d]{32,}\b|\b[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\b/i.test(post_text)) throw Error(stop)
  const patch = prepareManualCopyUpdate({ current, patch: { post_text },
    expectedVersion: socialCopyVersion(current), actor: generated.agent_key, now: new Date().toISOString() })
  // Only the generated post and normal invalidations can change. Never detach
  // an asset, replace a decision, or issue a new approval in this operation.
  if ('image_url' in patch || 'status' in patch || !patch.rag_context) throw Error(stop)
  const rag_context = { ...object(patch.rag_context), generated_copy_provenance: generatedProvenance(scope, ref, generated) }
  return { post_text, rag_context }
}

// The staging-only invoker function locks and compares the same records the
// application verified. It obtains the text from the persisted signed artifact.
async function save(scope: Scope, ref: ProductionReference, results: SignedResult[]) {
  const patch = results.length ? copyPatch(scope, ref, results[2]) : null
  const { data, error } = await admin.rpc('staging_calendar_generated_copy', {
    p_control: ref.coordination_id, p_queue: scope.queue, p_calendar: scope.calendar,
    p_work: scope.work, p_origin: scope.origin, p_receipt: scope.source, p_pin: scope.base.source_sha256,
    p_signed: results, p_context: patch ? structuredClone(patch.rag_context) : null,
  })
  if (error || data?.id !== scope.queue.id || data.saved !== Boolean(patch)) throw Error(stop)
  if (!patch) return scope
  const fresh = await loadProductionScope(admin, String(scope.calendar.id), ref.receipt_id)
  const version = timestamp.parse(data.updated_at)
  const expected = { ...scope.queue, ...patch, updated_at: version }
  if (fresh.queue.updated_at !== version || reviewTime(version) <= reviewTime(ref.seed_updated_at)
    || fingerprint(fresh.base) !== fingerprint(scope.base)
    || draftPin(fresh.calendar, fresh.queue) !== draftPin(scope.calendar, expected)) throw Error(stop)
  checkDraftTransition(fresh, ref, await readProduction(admin, fresh, ref, new Date()))
  editable(fresh)
  return fresh
}

async function onlyRuns(scope: Scope, ids: string[]) {
  const { data, error } = await admin.from('agent_runs').select('id,status')
    .eq('kind', PRODUCTION).eq('subject_type', 'agent_work_item').eq('subject_id', scope.base.work_id)
  if (error || data?.length !== ids.length || data.some((r: { id: string; status: string }) => r.status !== 'completed' || !ids.includes(r.id))) throw Error(stop)
}

async function coordinate(input: Authorization, receipt: string) {
  const { calendarId, actor } = input
  if (!stagingTarget(calendarId, receipt) || process.env.SOCIAL_AGENT_SIGNING_KEY_FILE) throw Error(stop)
  assertCalendarBudget()
  const scope = await loadProductionScope(admin, calendarId, receipt)
  editable(scope)
  if (scope.queue.post_text !== input.seed || scope.queue.id !== input.draftId || scope.base.work_id !== input.workId
    || object(scope.calendar.metadata).authorized_by !== actor || object(scope.queue.rag_context).generated_copy_provenance != null)
    throw Error(stop)
  await onlyRuns(scope, [])
  const nonce = randomUUID()
  const run = await startAgentRun({ runtime: 'manual', status: 'queued', kind: COORDINATION,
    title: 'Staging calendar authorization', subject: { type: 'agent_work_item', id: scope.base.work_id },
    triggeredByUserId: actor, triggerSource: 'social_calendar_authorization', idempotencyKey: coordinationKey(calendarId),
    metadata: { nonce, external_execution: false, calendar_item_id: calendarId,
      social_content_id: input.draftId, base_sha256: fingerprint(scope.base) } })
  const ref: ProductionReference = { coordination_id: run.id, receipt_id: receipt, run_ids: [],
    seed_updated_at: timestamp.parse(scope.queue.updated_at), seed_sha256: draftPin(scope.calendar, scope.queue),
    chain_sha256: fingerprint([]) }
  const claim = await admin.from('agent_runs').update({ status: 'running', current_step: STAGES[0],
    outcome: coordinationState(scope, ref) }).eq('id', run.id).eq('status', 'queued').eq('metadata->>nonce', nonce)
    .eq('triggered_by_user_id', actor).eq('subject_id', scope.base.work_id).select('id').single()
  if (claim.error || claim.data?.id !== run.id) throw Error(stop)
  return progress(scope, ref, actor, nonce)
}

async function progress(scope: Scope, ref: ProductionReference, actor: string, nonce: string) {
  const runId = ref.coordination_id!
  const calendarId = String(scope.calendar.id)
  const receipt = ref.receipt_id
  const workId = scope.base.work_id
  try {
    await assertCoordinationTurn(admin, scope, ref)
    await readProduction(admin, scope, ref, new Date())
    if (!ref.run_ids.length) await save(scope, ref, [])
    for (let index = ref.run_ids.length; index < REVIEW_SEQUENCE.length; index++) {
      const role = REVIEW_SEQUENCE[index]
      scope = await loadProductionScope(admin, calendarId, receipt)
      editable(scope)
      await onlyRuns(scope, ref.run_ids)
      await assertCoordinationTurn(admin, scope, ref)
      const prior = await readProduction(admin, scope, ref, new Date())
      checkDraftTransition(scope, ref, prior)
      stageInput(scope, ref, prior)
      const priorState = fingerprint(ref)
      const next = reference.parse(await dispatchCalendarRole(role, ref))
      if (next.run_ids.length !== index + 1 || fingerprint(ref) !== priorState
        || fingerprint({ ...next, run_ids: next.run_ids.slice(0, -1), chain_sha256: ref.chain_sha256 }) !== priorState) throw Error(stop)
      scope = await loadProductionScope(admin, calendarId, receipt)
      editable(scope)
      await assertCoordinationTurn(admin, scope, ref)
      await onlyRuns(scope, next.run_ids)
      const previous = coordinationState(scope, ref)
      const signed = await readProduction(admin, scope, next, new Date())
      if (index === 2) scope = await save(scope, next, signed)
      else checkDraftTransition(scope, next, signed)
      const pause = index === 2 && Boolean(scope.base.facebook)
      const done = index === REVIEW_SEQUENCE.length - 1
      const completed = new Date().toISOString()
      const write = await admin.from('agent_runs').update({
        status: done ? 'completed' : 'running', current_step: done ? 'completed' : pause ? MEDIA_PAUSE : STAGES[index + 1],
        outcome: coordinationState(scope, next), ...(done && { completed_at: completed }),
      }).eq('id', runId).eq('status', 'running').eq('current_step', STAGES[index])
        .eq('metadata->>nonce', nonce).eq('triggered_by_user_id', actor).eq('subject_id', scope.base.work_id)
        .eq('outcome', JSON.stringify(previous)).select('id').single()
      if (write.error || write.data?.id !== runId) throw Error(stop)
      ref = next
      if (pause) {
        await assertCoordinationTurn(admin, scope, ref, { paused: true })
        return { status: MEDIA_PAUSE, run_id: runId, content_updated_at: scope.queue.updated_at,
          blocker: 'Finalize the approved Facebook image and alt text on this saved copy before resuming Amina.' }
      }
    }
    scope = await loadProductionScope(admin, calendarId, receipt)
    await onlyRuns(scope, ref.run_ids)
    const results = await readProduction(admin, scope, ref, new Date())
    await assertCoordinationTurn(admin, scope, ref, { beforeReview: Date.now() * 1000 + 1, signed: results })
    return { status: 'awaiting_independent_reviews', run_id: runId, content_updated_at: scope.queue.updated_at }
  } catch {
    await admin.from('agent_runs').update({ status: 'failed', error_message: stop })
      .eq('id', runId).eq('status', 'running').eq('metadata->>nonce', nonce)
    throw Error(stop)
  }
}

export async function coordinateAuthorizedDraft(input: Authorization) {
  try {
    return await coordinate(input, process.env.SOCIAL_CALENDAR_RECEIPT_ID || '')
  } catch (error) {
    if (error instanceof CalendarSpendBlocked) return { status: 'blocked', blocker: error.message }
    // The internal authorization is already committed. Never request a
    // replacement authorization or leak provider, artifact or database errors.
    return { status: 'blocked', blocker: stop }
  }
}

// Operator-only local continuation. The persisted control supplies the chain.
// A losing or ambiguous claim must never fail another coordinator's run.
export async function resumeFacebookProduction(calendarId: string, controlId: string, finalVersion: string) {
  try {
    const receipt = process.env.SOCIAL_CALENDAR_RECEIPT_ID || ''
    if (!stagingTarget(calendarId, receipt) || process.env.SOCIAL_AGENT_SIGNING_KEY_FILE
      || !z.uuid().safeParse(controlId).success || !timestamp.safeParse(finalVersion).success) throw Error(stop)
    assertCalendarBudget()
    const scope = await loadProductionScope(admin, calendarId, receipt)
    editable(scope)
    if (!scope.base.facebook || scope.queue.updated_at !== finalVersion) throw Error(stop)
    if (!scope.media) throw Error(MEDIA_REQUIRED)
    const { data, error } = await admin.from('agent_runs').select('outcome').eq('id', controlId)
      .eq('status', 'running').eq('current_step', MEDIA_PAUSE).single()
    if (error || !data) throw Error(stop)
    const ref = reference.parse(data.outcome?.production)
    if (ref.coordination_id !== controlId || ref.receipt_id !== receipt || ref.run_ids.length !== 3) throw Error(stop)
    const run = await assertCoordinationTurn(admin, scope, ref, { paused: true })
    await onlyRuns(scope, ref.run_ids)
    const signed = await readProduction(admin, scope, ref, new Date())
    checkDraftTransition(scope, ref, signed)
    stageInput(scope, ref, signed)
    const nonce = z.uuid().parse(run?.metadata?.nonce)
    const actor = z.uuid().parse(run?.triggered_by_user_id)
    const claim = await admin.from('agent_runs').update({ current_step: STAGES[3], outcome: coordinationState(scope, ref) })
      .eq('id', controlId).eq('kind', COORDINATION).eq('status', 'running').eq('current_step', MEDIA_PAUSE)
      .eq('triggered_by_user_id', actor).eq('subject_id', scope.base.work_id).eq('metadata->>nonce', nonce)
      .eq('outcome', JSON.stringify(coordinationState(scope, ref, true))).select('id').single()
    if (claim.error || claim.data?.id !== controlId) throw Error(stop)
    return await progress(scope, ref, actor, nonce)
  } catch (error) {
    if (error instanceof CalendarSpendBlocked) return { status: 'blocked', blocker: error.message }
    return { status: 'blocked', blocker: error instanceof Error && error.message === MEDIA_REQUIRED ? MEDIA_REQUIRED : stop }
  }
}
