import { createPublicKey, verify } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import {
  assertCalendarDraftIdentity, calendarCreative, calendarQueueIds, digest, fingerprint, object, productionReference,
  REVIEW_SEQUENCE, reviewTime, timestamp, type ReviewRow,
} from './social-calendar-five-reviews'
import { verifyFacebookEvidence } from './social-facebook-evidence'
import { facebookMedia, facebookSeedShape, MEDIA_REQUIRED, savedDraftPin } from './social-calendar-production-media'
import { BRAIN_REQUIRED, brainCitation, currentBrainReceipts, publicText } from './social-open-brain'

export const PRODUCTION = 'social-calendar-production/v1'
export const STAGES = ['scope', 'research', 'generation', 'direction', 'challenge'] as const
export const PRODUCTION_REQUIRED = 'Complete the five Agent Ops production handoffs on this calendar work item before independent review.'
const WORK = 'Restore the authorized draft work item and reconcile any cancellation or release history.'
const REGISTRY = 'Verify active Agent Ops registrations and distinct production signing identities for all five roles.'
const copy = z.string().min(1).max(5000).refine(s => s === s.trim()
  && s.split('\n').every(line => !line || publicText(700).safeParse(line).success))
const note = publicText(500)
const outputs = [
  z.strictObject({ objective: note, audience: note, limits: note }),
  z.strictObject({ receipt_id: z.string(), evidence: note, finding: note, claim_boundary: note }),
  z.strictObject({ post_text: copy, rationale: note }),
  z.strictObject({ narrative_direction: note, decision: z.literal('accept') }),
  z.strictObject({ challenge: note, resolution: note, decision: z.literal('accept') }),
]
export function stageOutput(index: number, result: unknown, source: Scope['source']) {
  const output = outputs[index].parse(result)
  if ('receipt_id' in output && (output.receipt_id !== source.receipt_id || !source.approved_summary.includes(output.evidence))) {
    throw Error('Askia must cite the current approved source and a passage from its summary.')
  }
  return output
}

export const workerRuntime = z.enum(['n8n','hermes','opencode','codex'])
export const reference = productionReference.extend({ run_ids: z.array(z.uuid()).max(5) })
export type ProductionReference = z.infer<typeof reference>
export type Scope = Awaited<ReturnType<typeof productionScope>>
export const draftPin = savedDraftPin

const executionFlags = ['external_execution', 'external_execution_enabled', 'publish_enabled', 'publishing_authorized',
  'upload_enabled', 'schedule_enabled', 'provider_actions_enabled', 'provider_generation_enabled', 'outreach_send_enabled',
  'provider_calls', 'approve', 'slack_send', 'sms', 'gmail', 'provider_generation', 'upload', 'external_schedule', 'publish', 'external_post', 'schedule', 'send', 'notify']
function unsafe(row: ReviewRow) {
  return [row, object(row.side_effects)].some(r => executionFlags.some(k => r[k] != null && r[k] !== false))
}

// Rolling review claims and the prepared packet are computed *after* the
// signed production chain. Validate their safety separately, and bind the
// authorization inputs, including every source, instead of mutable accounting.
function workInput(work: ReviewRow) {
  const { updated_at, status, validation_summary, metadata, ...identity } = work
  const { channel_lanes, rolling_review_claims, rolling_review, review_path, side_effects, ...inputs } = object(metadata)
  return { ...identity, metadata: inputs }
}

export async function productionScope(admin: SupabaseClient, calendar: ReviewRow, queue: ReviewRow,
  receiptId: string, now: Date) {
  const { context, metadata } = assertCalendarDraftIdentity(calendar, queue)
  const handoff = object(metadata.platform_draft_handoff)
  const workId = z.uuid().parse(handoff.work_item_id)
  const origins = new Set([metadata.source_work_item_id, metadata.work_item_id, calendar.agent_work_item_id,
    context.source_work_item_id, context.linked_agent_work_item_id].filter(id => id != null))
  const originId = metadata.source_work_item_id ?? calendar.agent_work_item_id
  const ids = originId == null ? [workId] : [workId, z.uuid().parse(originId)]
  if (origins.size !== ids.length - 1 || origins.has(workId) || handoff.status !== 'queued'
    || handoff.social_content_id !== queue.id || !z.uuid().safeParse(metadata.authorized_by).success
    || metadata.draft_handoff_only !== true || metadata.external_execution_enabled !== false
    || object(context.platform_submission_gate).prior_gate || [calendar, queue, metadata, context, handoff].some(unsafe)
    || (metadata.open_brain_receipt_id != null && metadata.open_brain_receipt_id !== receiptId)
    || (context.authorized_by != null && context.authorized_by !== metadata.authorized_by)) throw Error(WORK)
  const [receipts, works, registry] = await Promise.all([
    currentBrainReceipts(admin, now).catch(() => []),
    admin.from('agent_work_items').select('*').in('id', ids),
    admin.from('agent_registry').select('id,key,active,runtime').in('key', [...REVIEW_SEQUENCE]),
  ])
  const source = receipts.find(row => row.receipt_id === receiptId)
  if (!source) throw Error(BRAIN_REQUIRED)
  const work = works.data?.find(w => w.id === workId), wm = object(work?.metadata)
  const origin = works.data?.find(w => w.id === originId)
  if (works.error || works.data?.length !== ids.length || !work || (originId != null && !origin)
    || work.source_type !== 'social_content_calendar_authorization' || work.source_id !== calendar.id
    || !['queued','assigned','in_progress','ready_for_review'].includes(work.status)
    || wm.draft_handoff_only !== true || wm.calendar_item_id !== calendar.id || wm.social_content_id !== queue.id
    || wm.channel !== calendar.channel || wm.campaign_id !== calendar.campaign_id || wm.scheduled_for !== calendar.scheduled_for
    || wm.authorized_by !== metadata.authorized_by || wm.external_execution_enabled !== false || work.blocker_summary
    || wm.agent_work_item_id !== calendar.agent_work_item_id || wm.campaign_phase !== calendar.campaign_phase
    || [work, wm, object(origin), object(origin?.metadata)].some(unsafe)
    || (origin && (!['queued','assigned','in_progress','ready_for_review','proposed'].includes(origin.status)
      || origin.blocker_summary))) throw Error(WORK)
  const channel = String(calendar.channel)
  const topic = object(origin?.metadata)
  for (const metadata of [wm, topic]) {
    for (const value of [metadata.channel_lanes, metadata.rolling_review, metadata.rolling_review_claims]) {
      const entry = object(object(value)[channel])
      if (unsafe(entry) || unsafe(object(entry.draft_packet))
        || (entry.selected_for_content_id != null && entry.selected_for_content_id !== queue.id)
        || ['blocked','cancelled','rejected'].includes(String(entry.status))) throw Error(WORK)
    }
  }
  const isTopic = origin?.source_type === 'social_topic_trigger'
  if (isTopic && (object(topic.coverage_report).status !== 'ready'
    || ['dismissed','archived'].includes(String(topic.social_topic_backlog_status))
    || (channel === 'linkedin' && topic.selected_for_social_content_id != null
      && topic.selected_for_social_content_id !== queue.id))) throw Error(WORK)
  let matched = false
  for (const row of [wm, topic, object(topic.insight)]) {
    const cited = row.source_receipts
    if (cited != null && !Array.isArray(cited)) throw Error(BRAIN_REQUIRED)
    if (Array.isArray(cited)) {
      const refs = cited.filter(r => /^open[_-]brain/i.test(r.source_kind) || /^open[_-]brain/i.test(r.source_id))
      if (refs.length) {
        if (new Set(refs.map(r => r.receipt_id)).size !== refs.length
          || !refs.every(r => receipts.some(proof => fingerprint(r) === fingerprint(brainCitation(proof))))
          || !refs.some(r => r.receipt_id === source.receipt_id)) throw Error(BRAIN_REQUIRED)
        if (row === wm || isTopic) matched = true
      }
    }
    if (Array.isArray(row.product_ids) && row.product_ids.length && !row.product_ids.includes(source.product_identity)) throw Error(BRAIN_REQUIRED)
  }
  if (!matched) throw Error(BRAIN_REQUIRED)
  const agents = REVIEW_SEQUENCE.map(key => {
    const agent = registry.data?.find(row => row.key === key)
    const runtime = workerRuntime.safeParse(agent?.runtime)
    if (!agent || agent.active !== true || !z.uuid().safeParse(agent.id).success || !runtime.success) throw Error(REGISTRY)
    return { id: String(agent.id), runtime: runtime.data }
  })
  if (registry.error || registry.data?.length !== agents.length
    || new Set(agents.map(a => a.id)).size !== agents.length) throw Error(REGISTRY)
  const creative = calendarCreative(calendar, queue)
  let media: Awaited<ReturnType<typeof facebookMedia>> = null
  let facebook
  if (channel === 'facebook') {
    const research = digest.parse(await verifyFacebookEvidence(admin, { calendar, queue, work, receiptId, now }))
    media = await facebookMedia(admin, calendar, queue, workId, source, research, receipts, now)
    facebook = { research_sha256: research, seed_shape: facebookSeedShape(calendar, media?.saved ?? queue) }
  }
  const base = { version: PRODUCTION, ...(facebook && { facebook }), work_id: workId, work_sha256: fingerprint([workInput(work), origin ?? null]),
    calendar: creative.calendar, sources: creative.sources,
    authorization_sha256: fingerprint([handoff, metadata.authorized_by, metadata.authorized_at, metadata.open_brain_receipt_id]),
    social_content_id: queue.id, source_sha256: fingerprint(source),
    external_execution: false }
  return { base, agents, source, calendar, queue, work, origin: origin ?? null, media }
}

export async function loadProductionScope(admin: SupabaseClient, calendarId: string, receiptId: string) {
  z.uuid().parse(calendarId)
  const slot = await admin.from('social_content_calendar_items').select('*').eq('id', calendarId).single()
  if (slot.error || slot.data?.id !== calendarId) throw Error()
  const ids = calendarQueueIds(slot.data)
  const id = z.uuid().parse(ids[0])
  if (ids.length !== 1) throw Error()
  const [draft, links, history, submissions] = await Promise.all([
    admin.from('social_content_queue').select('*').eq('id', id).single(),
    admin.from('social_content_calendar_items').select('id').or(
      ['social_content_id', 'metadata->>social_content_id', 'metadata->platform_draft_handoff->>social_content_id']
        .map(key => key + '.eq.' + id).join(',')).limit(2),
    admin.from('social_content_publishes').select('id').eq('content_id', id).limit(1),
    admin.from('social_content_platform_submission_receipts').select('id')
      .or('social_content_id.eq.' + id + ',calendar_item_id.eq.' + calendarId).limit(1),
  ])
  const q = draft.data
  if (draft.error || q?.id !== id || q.status !== 'draft' || q.scheduled_for
    || object(q.rag_context).mobile_decision_review != null
    || links.error || links.data?.length !== 1 || links.data[0].id !== calendarId
    || history.error || history.data?.length !== 0 || submissions.error || submissions.data?.length !== 0) throw Error()
  const scope = await productionScope(admin, slot.data, q, receiptId, new Date())
  if (scope.base.facebook) {
    const reviews = await admin.from('social_calendar_review_results').select('social_content_id')
      .or('social_content_id.eq.' + id + ',calendar_item_id.eq.' + calendarId).limit(1)
    if (reviews.error || reviews.data?.length !== 0 || q.reviewed_by || scope.work.approval_id
      || scope.work.active_run_id || scope.work.status === 'ready_for_review') throw Error(WORK)
  }
  return scope
}

export function productionKeys() {
  try {
    const keys = JSON.parse(process.env.SOCIAL_AGENT_PUBLIC_KEYS || '{}')
    const result = REVIEW_SEQUENCE.map(key => {
      if (typeof keys[key] !== 'string' || !keys[key].startsWith('-----BEGIN PUBLIC KEY-----')) throw Error()
      const pub = createPublicKey(keys[key])
      if (pub.asymmetricKeyType !== 'ed25519') throw Error()
      return pub
    })
    if (new Set(result.map(k => k.export({ format: 'pem', type: 'spki' }))).size !== result.length) throw Error()
    return result
  } catch { throw Error(REGISTRY) }
}

const signedResult = z.strictObject({
  run_id: z.uuid(), runtime: workerRuntime, agent_key: z.enum(REVIEW_SEQUENCE), agent_registry_id: z.uuid(),
  input_sha256: digest, predecessor_sha256: digest.nullable(), stage: z.enum(STAGES),
  model: z.string().min(1), provider: z.enum(['openai','anthropic']), output: z.unknown(),
  started_at: timestamp, completed_at: timestamp, signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/),
})
export type SignedResult = z.infer<typeof signedResult>
export function stageInput(scope: Scope, ref: ProductionReference, results: SignedResult[]) {
  const i = results.length
  const { base, calendar, queue, agents } = scope
  if (base.facebook && i >= 3 && (!scope.media || scope.media.generation !== results[2]?.run_id
    || reviewTime(timestamp.parse(scope.media.saved.updated_at)) <= reviewTime(results[2].completed_at))) throw Error(MEDIA_REQUIRED)
  return { ...base, ...(i >= 3 && scope.media && { media_sha256: scope.media.digest }), stage: STAGES[i], runtime: agents[i].runtime, agent_key: REVIEW_SEQUENCE[i], agent_registry_id: agents[i].id,
    ...(ref.coordination_id && { coordination_id: ref.coordination_id }),
    seed_updated_at: ref.seed_updated_at, seed_sha256: ref.seed_sha256,
    predecessor_sha256: i ? fingerprint(results[i - 1]) : null,
    saved_sha256: i >= 3 ? draftPin(calendar, queue) : null }
}

export const operationKey = (input: ReturnType<typeof stageInput>) => PRODUCTION + ':' + fingerprint(input)
export function generatedProvenance(scope: Scope, ref: ProductionReference, generated: SignedResult) {
  return { coordination_id: ref.coordination_id, run_id: generated.run_id, result_sha256: fingerprint(generated),
    seed_sha256: ref.seed_sha256, receipt_id: ref.receipt_id, source_sha256: scope.base.source_sha256,
    external_execution: false }
}

export function checkDraftTransition(scope: Scope, ref: ProductionReference, results: SignedResult[]) {
  const { calendar, queue } = scope
  if (results.length < 3) {
    if (ref.seed_updated_at !== queue.updated_at || ref.seed_sha256 !== draftPin(calendar, queue)) throw Error(WORK)
  } else if (ref.coordination_id && fingerprint(object(queue.rag_context).generated_copy_provenance ?? null)
    !== fingerprint(generatedProvenance(scope, ref, results[2]))) {
    throw Error(WORK)
  } else if (queue.post_text !== object(results[2].output).post_text
    || reviewTime(timestamp.parse(queue.updated_at)) <= reviewTime(results[2].completed_at)) {
    throw Error('Save the exact Nefertiti output on the original Social Content draft before Amina checks it.')
  }
  if (scope.base.facebook && results.length >= 3) {
    const context = object(queue.rag_context)
    const invalidated = reviewTime(timestamp.parse(context.copy_approval_invalidated_at))
    if ((!ref.coordination_id && context.generated_copy_provenance != null)
      || invalidated < reviewTime(results[2].completed_at)
      || invalidated > reviewTime(timestamp.parse((scope.media?.saved ?? queue).updated_at))) throw Error(WORK)
  }
}

export async function readProduction(admin: SupabaseClient, scope: Scope, input: unknown, now: Date) {
  const ref = reference.parse(input)
  const keys = productionKeys()
  const ids = ref.run_ids
  const results: SignedResult[] = []
  if (new Set(ids).size !== ids.length || ref.receipt_id !== scope.source.receipt_id) throw Error(PRODUCTION_REQUIRED)
  if (ids.length) {
    const [runs, artifacts, transfers] = await Promise.all([
      admin.from('agent_runs').select('*').in('id', ids),
      admin.from('agent_run_artifacts').select('*').in('run_id', ids).eq('artifact_type', PRODUCTION),
      admin.from('agent_handoffs').select('*').in('run_id', ids).eq('handoff_type', PRODUCTION),
    ])
    if ([runs, artifacts, transfers].some(r => r.error || r.data?.length !== ids.length)) throw Error(PRODUCTION_REQUIRED)
    let previous = Math.max(reviewTime(ref.seed_updated_at), reviewTime(scope.source.approved_at))
    for (const [i, id] of ids.entries()) {
      const run = runs.data?.find(row => row.id === id)
      const artifact = artifacts.data?.find(row => row.run_id === id)
      const handoff = transfers.data?.find(row => row.run_id === id)
      const expected = stageInput(scope, ref, results)
      const result = signedResult.parse(artifact?.metadata)
      const { signature, ...payload } = result
      const hash = fingerprint(result)
      if (i === 3) {
        checkDraftTransition(scope, ref, results)
        if (reviewTime(timestamp.parse(scope.queue.updated_at)) <= previous) throw Error(PRODUCTION_REQUIRED)
        previous = scope.media?.approved ?? reviewTime(timestamp.parse(scope.queue.updated_at))
      }
      if (run?.status !== 'completed' || [run, object(run.metadata), object(run.outcome), object(handoff),
        object(handoff?.metadata), object(artifact)].some(unsafe) || run.kind !== PRODUCTION || run.subject_type !== 'agent_work_item'
        || run.subject_id !== expected.work_id || run.agent_registry_id !== expected.agent_registry_id
        || run.trigger_source !== 'social_calendar_production_worker' || run.current_step !== 'completed'
        || run.agent_key !== expected.agent_key || run.error_message || run.idempotency_key !== operationKey(expected)
        || run.outcome?.result_sha256 !== hash || run.outcome?.external_execution !== false
        || run.runtime !== expected.runtime || result.runtime !== expected.runtime || run.metadata?.calendar_item_id !== scope.calendar.id || run.metadata?.social_content_id !== scope.queue.id
        || run.metadata?.stage !== expected.stage || run.metadata?.predecessor_sha256 !== expected.predecessor_sha256
        || run.metadata?.external_execution !== false || run.metadata?.input_sha256 !== fingerprint(expected)
        || artifact?.ref_type !== 'social_content_queue' || artifact.ref_id !== scope.queue.id
        || handoff?.work_item_id !== expected.work_id || handoff.status !== 'completed'
        || artifact.idempotency_key !== run.idempotency_key || handoff.idempotency_key !== run.idempotency_key
        || reviewTime(timestamp.parse(handoff.completed_at)) !== reviewTime(result.completed_at)
        || handoff.from_agent_key !== (REVIEW_SEQUENCE[i - 1] ?? null) || handoff.to_agent_key !== expected.agent_key
        || handoff.metadata?.external_execution !== false || handoff.metadata?.result_sha256 !== hash || handoff.metadata?.predecessor_sha256 !== expected.predecessor_sha256
        || result.run_id !== id || result.stage !== expected.stage || result.agent_key !== expected.agent_key
        || result.agent_registry_id !== expected.agent_registry_id || result.input_sha256 !== fingerprint(expected)
        || result.predecessor_sha256 !== expected.predecessor_sha256
        || !verify(null, Buffer.from(fingerprint(payload)), keys[i], Buffer.from(signature, 'base64'))
        || !(reviewTime(timestamp.parse(run.started_at)) <= reviewTime(result.started_at)
          && previous < reviewTime(result.started_at) && reviewTime(result.started_at) < reviewTime(result.completed_at)
          && reviewTime(result.completed_at) <= reviewTime(timestamp.parse(run.completed_at))
          && reviewTime(run.completed_at) <= now.getTime() * 1000)) throw Error(PRODUCTION_REQUIRED)
      if (i === 2 && scope.media && reviewTime(timestamp.parse(scope.media.saved.updated_at)) <= reviewTime(run.completed_at))
        throw Error(MEDIA_REQUIRED)
      stageOutput(i, result.output, scope.source)
      results.push(result)
      previous = reviewTime(run.completed_at)
    }
    if (ids.length === 3 && scope.queue.updated_at !== ref.seed_updated_at
      && reviewTime(timestamp.parse(scope.queue.updated_at)) <= previous) throw Error(PRODUCTION_REQUIRED)
  }
  if (ref.chain_sha256 !== fingerprint(results)) throw Error(PRODUCTION_REQUIRED)
  return results
}

// Changing the image or an evidence receipt changes the operation hash. It
// must not give an individual worker a fresh attempt on previously used work.
export async function verifyFacebookRuns(admin: SupabaseClient, scope: Scope, ref: ProductionReference, active?: string) {
  if (!scope.base.facebook) return
  const { data, error } = await admin.from('agent_runs').select('id,kind,status')
    .eq('subject_type', 'agent_work_item').eq('subject_id', scope.base.work_id).in('kind', [PRODUCTION, COORDINATION])
  const expected = [...ref.run_ids, ...(ref.coordination_id ? [ref.coordination_id] : []), ...(active ? [active] : [])]
  const complete = ref.run_ids.length === REVIEW_SEQUENCE.length
  if (error || data?.length !== expected.length || new Set(data.map(row => row.id)).size !== expected.length
    || data.some(row => !expected.includes(row.id)
      || row.kind !== (row.id === ref.coordination_id ? COORDINATION : PRODUCTION)
      || row.status !== (row.id === active || (!complete && row.id === ref.coordination_id) ? 'running' : 'completed'))) throw Error(WORK)
}

export async function verifyCalendarProduction(admin: SupabaseClient, calendar: ReviewRow, queue: ReviewRow,
  binding: ReviewRow, reviews: ReviewRow[], now: Date) {
  const parsed = productionReference.safeParse(binding.production)
  if (!parsed.success) return PRODUCTION_REQUIRED
  try {
    const ref = parsed.data
    const scope = await productionScope(admin, calendar, queue, ref.receipt_id, now)
    if (scope.base.facebook && (!scope.media || scope.media.commit !== binding.source_commit
      || fingerprint(binding.media_sha256s) !== fingerprint([scope.media.asset])
      || fingerprint(binding.alt_texts) !== fingerprint([scope.media.alt]))) throw Error(MEDIA_REQUIRED)
    await verifyFacebookRuns(admin, scope, ref)
    const first = reviewTime(timestamp.parse(reviews[0].completed_at))
    const results = await readProduction(admin, scope, ref, new Date(Math.floor((first - 1) / 1000)))
    if (ref.coordination_id) {
      await assertCoordinationTurn(admin, scope, ref, { beforeReview: first, signed: results })
      if (reviews.some(r => String(r.run_id).toLowerCase() === ref.coordination_id)) return PRODUCTION_REQUIRED
    }
    if (results.some(result => reviews.some(r => String(r.run_id).toLowerCase() === result.run_id.toLowerCase()
      || r.result_sha256 === fingerprint(result)))) return PRODUCTION_REQUIRED
    return null
  } catch (error) {
    return error instanceof Error && [BRAIN_REQUIRED, WORK, REGISTRY, MEDIA_REQUIRED].includes(error.message) ? error.message : PRODUCTION_REQUIRED
  }
}

// This is the operator's one-shot authorization record. Its outcome is never
// counted as a role's signed output, a review or a new approval.
export const COORDINATION = 'social-calendar-coordination/staging-v1'
export const coordinationKey = (id: unknown) => COORDINATION + ':' + id
export function stagingTarget(calendarId: unknown, receiptId: string) {
  return process.env.SOCIAL_CALENDAR_COORDINATION === 'staging'
    && process.env.NEXT_PUBLIC_APP_ENV === 'staging'
    && process.env.NEXT_PUBLIC_SUPABASE_URL === 'https://xxissfhcdjivuhxwjyhv.supabase.co'
    && !process.env.VERCEL_ENV && !process.env.VERCEL && !process.env.VERCEL_URL && !process.env.VERCEL_TARGET_ENV
    && process.env.SOCIAL_CALENDAR_TARGET_ID === calendarId && z.uuid().safeParse(calendarId).success
    && process.env.SOCIAL_CALENDAR_RECEIPT_ID === receiptId && /^coverage:[a-f0-9]{32}$/.test(receiptId)
}

export const MEDIA_PAUSE = 'awaiting_facebook_media'
export function coordinationState(scope: Scope, ref: ProductionReference, paused = false) {
  const queue = paused && scope.media ? scope.media.saved : scope.queue
  return { production: ref, external_execution: false, draft_sha256: draftPin(scope.calendar, queue),
    content_updated_at: queue.updated_at, ...(!paused && scope.media && { media_sha256: scope.media.digest }) }
}

export async function assertCoordinationTurn(admin: SupabaseClient, scope: Scope, ref: ProductionReference,
  { beforeReview, signed, paused = false }: { beforeReview?: number; signed?: SignedResult[]; paused?: boolean } = {}) {
  if (paused && (!ref.coordination_id || !scope.base.facebook || ref.run_ids.length !== 3 || beforeReview != null)) throw Error(WORK)
  if (!ref.coordination_id) {
    if (object(scope.queue.rag_context).generated_copy_provenance != null
        || process.env.SOCIAL_CALENDAR_COORDINATION === 'staging') throw Error(WORK)
    return
  }
  const finished = beforeReview != null
  if (!finished && !stagingTarget(scope.calendar.id, ref.receipt_id)) throw Error(WORK)
  const { data: run, error } = await admin.from('agent_runs').select('*').eq('id', ref.coordination_id).single()
  if (error || run?.id !== ref.coordination_id || run.kind !== COORDINATION || run.runtime !== 'manual'
    || run.idempotency_key !== coordinationKey(scope.calendar.id) || run.subject_type !== 'agent_work_item'
    || run.subject_id !== scope.base.work_id || run.triggered_by_user_id !== object(scope.calendar.metadata).authorized_by
    || run.trigger_source !== 'social_calendar_authorization' || run.agent_key != null || run.error_message
    || run.metadata?.external_execution !== false || run.metadata?.calendar_item_id !== scope.calendar.id
    || run.metadata?.social_content_id !== scope.queue.id || run.metadata?.base_sha256 !== fingerprint(scope.base)
    || run.status !== (finished ? 'completed' : 'running')
    || run.current_step !== (finished ? 'completed' : paused ? MEDIA_PAUSE : STAGES[ref.run_ids.length])
    || (scope.base.facebook && !finished && (run.completed_at != null || (run.stale_after != null && reviewTime(timestamp.parse(run.stale_after)) <= Date.now() * 1000)))
    || [run, object(run.metadata), object(run.outcome)].some(unsafe)
    || fingerprint(run.outcome) !== fingerprint(coordinationState(scope, ref, paused))
    || (finished && (!signed || signed.length !== REVIEW_SEQUENCE.length
      || !(reviewTime(timestamp.parse(run.started_at)) <= reviewTime(signed[0].started_at)
        && reviewTime(signed[signed.length - 1].completed_at) <= reviewTime(timestamp.parse(run.completed_at))
        && reviewTime(run.completed_at) < beforeReview)))) throw Error(WORK)
  return run
}
