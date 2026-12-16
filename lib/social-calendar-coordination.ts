import { randomUUID } from 'node:crypto'
import { startAgentRun } from './agent-run'
import { supabaseAdmin as admin } from './supabase'
import { fingerprint, object, REVIEW_SEQUENCE, reviewTime, timestamp } from './social-calendar-five-reviews'
import {
  assertCoordinationTurn, checkDraftTransition, COORDINATION, coordinationKey, coordinationState, draftPin, generatedProvenance,
  loadProductionScope, PRODUCTION, readProduction, reference, stagingTarget, STAGES,
  type ProductionReference, type Scope, type SignedResult,
} from './social-calendar-production'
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
  let scope = await loadProductionScope(admin, calendarId, receipt)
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
  let ref: ProductionReference = { coordination_id: run.id, receipt_id: receipt, run_ids: [],
    seed_updated_at: timestamp.parse(scope.queue.updated_at), seed_sha256: draftPin(scope.calendar, scope.queue),
    chain_sha256: fingerprint([]) }
  const claim = await admin.from('agent_runs').update({ status: 'running', current_step: STAGES[0],
    outcome: coordinationState(scope, ref) }).eq('id', run.id).eq('status', 'queued').eq('metadata->>nonce', nonce)
    .eq('triggered_by_user_id', actor).eq('subject_id', scope.base.work_id).select('id').single()
  if (claim.error || claim.data?.id !== run.id) throw Error(stop)
  try {
    await assertCoordinationTurn(admin, scope, ref)
    await readProduction(admin, scope, ref, new Date())
    await save(scope, ref, [])
    for (const [index, role] of REVIEW_SEQUENCE.entries()) {
      scope = await loadProductionScope(admin, calendarId, receipt)
      editable(scope)
      await onlyRuns(scope, ref.run_ids)
      await assertCoordinationTurn(admin, scope, ref)
      checkDraftTransition(scope, ref, await readProduction(admin, scope, ref, new Date()))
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
      const done = index === REVIEW_SEQUENCE.length - 1
      const completed = new Date().toISOString()
      const write = await admin.from('agent_runs').update({
        status: done ? 'completed' : 'running', current_step: done ? 'completed' : STAGES[index + 1],
        outcome: coordinationState(scope, next), ...(done && { completed_at: completed }),
      }).eq('id', run.id).eq('status', 'running').eq('current_step', STAGES[index])
        .eq('metadata->>nonce', nonce).eq('triggered_by_user_id', actor).eq('subject_id', scope.base.work_id)
        .eq('outcome', JSON.stringify(previous)).select('id').single()
      if (write.error || write.data?.id !== run.id) throw Error(stop)
      ref = next
    }
    scope = await loadProductionScope(admin, calendarId, receipt)
    await onlyRuns(scope, ref.run_ids)
    const results = await readProduction(admin, scope, ref, new Date())
    await assertCoordinationTurn(admin, scope, ref, Date.now() * 1000 + 1, results)
    return { status: 'awaiting_independent_reviews', run_id: run.id, content_updated_at: scope.queue.updated_at }
  } catch {
    await admin.from('agent_runs').update({ status: 'failed', error_message: stop })
      .eq('id', run.id).eq('status', 'running').eq('metadata->>nonce', nonce)
    throw Error(stop)
  }
}

export async function coordinateAuthorizedDraft(input: Authorization) {
  try {
    return await coordinate(input, process.env.SOCIAL_CALENDAR_RECEIPT_ID || '')
  } catch {
    // The internal authorization is already committed. Never request a
    // replacement authorization or leak provider, artifact or database errors.
    return { status: 'blocked', blocker: stop }
  }
}
