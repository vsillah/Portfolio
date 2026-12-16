import { verifyCalendarProduction } from './social-calendar-production'
import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import {
  calendarCreative, calendarQueueIds, fingerprint, object, REVIEW_REQUIRED, REVIEW_SEQUENCE,
  reviewTime, timestamp, validateCalendarReviews, type ReviewRow,
} from './social-calendar-five-reviews'

const UNAVAILABLE = 'Cannot verify calendar review evidence. Restore the protected review register and recheck.'
const AMBIGUOUS = 'Resolve the missing or ambiguous calendar handoff before Human QA.'
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i

// All three persisted linkage forms are authoritative, including for queue items
// with no calendar source marker. Never infer a pass from client metadata.
async function linkedRows(admin: SupabaseClient, ids: string[]) {
  if (!ids.length) return []
  if (!ids.every(id => uuid.test(id))) throw Error(AMBIGUOUS)
  const filter = 'in.(' + ids.join(',') + ')'
  const { data, error } = await admin.from('social_content_calendar_items').select('*').or([
    'social_content_id.' + filter, 'metadata->>social_content_id.' + filter,
    'metadata->platform_draft_handoff->>social_content_id.' + filter,
  ].join(','))
  if (error || !Array.isArray(data) || data.length >= 1000) throw Error(AMBIGUOUS)
  return data as ReviewRow[]
}

type Assessment = { blocker: string | null; version: string }
export async function assessSavedCalendarReview(admin: SupabaseClient, calendar: ReviewRow, queue: ReviewRow, rows: ReviewRow[], now: Date): Promise<Assessment> {
  const chain = rows.filter(row => row.calendar_item_id === calendar.id && row.social_content_id === queue.id
    && row.content_updated_at === queue.updated_at).sort((a, b) => Number(a.position) - Number(b.position))
  const first = chain[0]
  const version = fingerprint([queue.updated_at, calendarCreative(calendar, queue), chain])
  if (!first || chain.length !== REVIEW_SEQUENCE.length || chain.some((row, index) => row.position !== index + 1
    || row.version !== first.version || fingerprint(row.binding ?? null) !== fingerprint(first.binding ?? null))) {
    return { version, blocker: REVIEW_REQUIRED }
  }
  const blocker = validateCalendarReviews(calendar, queue, {
    version: first.version, binding: first.binding, reviews: chain.map(row => row.review),
  }, now)
  if (blocker) return { version, blocker }
  const missing = await verifyCalendarProduction(admin, calendar, queue, object(first.binding),
    chain.map(row => object(row.review)), now)
  return { version: fingerprint([version, missing]), blocker: missing }
}

// Only canonical internal prepare RPCs bind an otherwise unchanged creative
// to a new queue timestamp. Metadata on the queue alone proves nothing.
async function preparedVersion(admin: SupabaseClient, queue: ReviewRow, rows: ReviewRow[]) {
  const packet = object(object(queue.rag_context).mobile_decision_review)
  const gate = packet.current_gate
  const source = gate === 'copy_review' ? packet.source_content_updated_at : packet.prepared_from_content_updated_at
  if (!['copy_review', 'visual_review', 'asset_packet', 'privacy', 'platform_submission'].includes(String(gate))
    || packet.version !== 'social-content-decision-review/v1' || packet.content_id !== queue.id
    || !timestamp.safeParse(packet.content_updated_at).success || !timestamp.safeParse(source).success
    || ![packet.work_item_id, packet.approval_id, packet.run_id].every(id => uuid.test(String(id)))
    || reviewTime(String(packet.content_updated_at)) !== reviewTime(String(queue.updated_at))
    || reviewTime(String(source)) >= reviewTime(String(queue.updated_at))) return queue
  const versions = [...new Set(rows.filter(row => row.social_content_id === queue.id
    && reviewTime(String(row.content_updated_at)) === reviewTime(String(source))).map(row => row.content_updated_at))]
  if (versions.length !== 1) return queue
  const [approval, work] = await Promise.all([
    admin.from('agent_approvals').select('id,run_id,approval_type,status,metadata').eq('id', packet.approval_id).single(),
    admin.from('agent_work_items').select('id,source_type,source_id,status,approval_id,active_run_id,metadata').eq('id', packet.work_item_id).single(),
  ])
  const a = approval.data, w = work.data
  if (approval.error || work.error || !a || !w || a.id !== packet.approval_id || w.id !== packet.work_item_id
    || a.approval_type !== 'social_content_internal_review' || a.status !== 'pending' || a.run_id !== packet.run_id
    || w.source_type !== a.approval_type || w.source_id !== queue.id || w.status !== 'ready_for_review'
    || w.active_run_id !== a.run_id || w.approval_id !== a.id
    || [a, w].some(row => row.metadata?.external_execution !== false
      || fingerprint(row.metadata.review_packet ?? null) !== fingerprint(packet))) return queue
  if (gate === 'platform_submission' && queue.platform === 'instagram') {
    const context = { ...object(queue.rag_context) }
    if (context.current_gate !== gate) return queue
    // Instagram also writes the gate and an optional review summary. Only
    // a digest match against the exact pre-RPC snapshot permits this case.
    delete context.current_gate
    delete context.platform_submission_review
    return { ...queue, rag_context: context, updated_at: versions[0] }
  }
  return { ...queue, updated_at: versions[0] }
}

async function currentReview(admin: SupabaseClient, calendar: ReviewRow, queue: ReviewRow, rows: ReviewRow[], now: Date) {
  const relevant = rows.filter(r => r.calendar_item_id === calendar.id && r.social_content_id === queue.id)
  const current = !relevant.length || relevant.some(row => row.content_updated_at === queue.updated_at)
    ? queue : await preparedVersion(admin, queue, relevant)
  return assessSavedCalendarReview(admin, calendar, current, relevant, now)
}

async function publicationHistory(admin: SupabaseClient, ids: unknown[]) {
  const { data, error } = await admin.from('social_content_publishes')
    .select('content_id,platform,status,error_message,platform_post_id,platform_post_url,published_at').in('content_id', ids)
  if (error || !Array.isArray(data) || data.length >= 1000) throw Error(UNAVAILABLE)
  return data as ReviewRow[]
}
function priorAttempt(queue: ReviewRow, rows: ReviewRow[]) {
  const history = rows.filter(row => row.content_id === queue.id)
  return history.length > 1 || history.some(row => row.platform !== queue.platform || row.status !== 'pending'
    || row.error_message != null || row.platform_post_id != null || row.platform_post_url != null || row.published_at != null)
}
const RECONCILE = 'Resolve prior publication or cancellation evidence before another calendar review.'

async function registered(admin: SupabaseClient, calendars: ReviewRow[]) {
  const { data, error } = await admin.from('social_calendar_review_results')
    .select('calendar_item_id,social_content_id,content_updated_at,position,version,binding,review')
    .in('calendar_item_id', calendars.map(c => c.id))
  if (error || !Array.isArray(data) || data.length >= 1000) throw Error(UNAVAILABLE)
  return data as ReviewRow[]
}

export async function campaignCalendarReviews(admin: SupabaseClient, drafts: ReviewRow[], now: Date) {
  const result = new Map<unknown, Assessment>()
  for (let start = 0; start < drafts.length; start += 25) {
    const batch = drafts.slice(start, start + 25)
    try {
      const links = await linkedRows(admin, batch.map(q => String(q.id)))
      if (!links.length) continue
      const [rows, history] = await Promise.all([registered(admin, links), publicationHistory(admin, batch.map(q => q.id))])
      for (const queue of batch) {
        const calendars = links.filter(c => calendarQueueIds(c).includes(queue.id))
        for (const calendar of calendars) {
          const blocker = calendars.length !== 1 ? AMBIGUOUS : priorAttempt(queue, history) ? RECONCILE : null
          result.set(calendar.id, blocker ? { version: fingerprint(blocker), blocker } : await currentReview(admin, calendar, queue, rows, now))
        }
      }
    } catch {
      // Missing evidence is not an early drafting failure. Promotion fails closed.
    }
  }
  return result
}

type Options = {
  expectedVersion?: unknown
  calendarId?: unknown
  channel?: unknown
  candidate?: ReviewRow
  now?: Date
}
export async function calendarReviewBlocker(admin: SupabaseClient, id: string, options: Options = {}) {
  try {
    const calendars = await linkedRows(admin, [id])
    if (calendars.length > 1) return AMBIGUOUS
    const { data: queue, error } = await admin.from('social_content_queue').select('*').eq('id', id).single()
    if (error || !queue || queue.id !== id) return UNAVAILABLE
    const context = object(queue.rag_context)
    const calendar = calendars[0]
    if (!calendar) {
      return options.calendarId != null || context.calendar_item_id != null || context.source === 'social_content_calendar_authorization'
        || context.source_type === 'social_content_calendar_item' ? AMBIGUOUS : null
    }
    if ((options.expectedVersion != null && options.expectedVersion !== queue.updated_at)
      || (options.calendarId != null && options.calendarId !== calendar.id)
      || (options.channel != null && options.channel !== calendar.channel)) return AMBIGUOUS
    if (options.candidate) {
      const patch = { ...queue, ...options.candidate }
      // Review state is the only context change an approval may accompany.
      const before = object(queue.rag_context), after = object(patch.rag_context)
      if (fingerprint(before.mobile_decision_review ?? null) !== fingerprint(after.mobile_decision_review ?? null)) {
        return 'Use the server-prepared decision packet without editing its evidence.'
      }
      patch.rag_context = { ...after, section_gate_reviews: before.section_gate_reviews }
      if (fingerprint(calendarCreative(calendar, queue)) !== fingerprint(calendarCreative(calendar, patch))) {
        return 'Save changes separately and repeat the five reviews before approving this version.'
      }
    }
    const [rows, history] = await Promise.all([registered(admin, calendars), publicationHistory(admin, [id])])
    if (priorAttempt(queue, history)) return RECONCILE
    return (await currentReview(admin, calendar, queue, rows, options.now ?? new Date())).blocker
  } catch {
    return UNAVAILABLE
  }
}

export async function calendarReviewConflict(admin: SupabaseClient, id: string, options?: Options) {
  const error = await calendarReviewBlocker(admin, id, options)
  return error ? NextResponse.json({ error, code: 'CALENDAR_REVIEWS_REQUIRED', external_execution: false }, { status: 409 }) : null
}

type Work = { id: string; source_type?: unknown; metadata?: unknown }

// A topic trigger can predate the calendar. Its own metadata may have no
// calendar marker at all. The reverse references must be checked as well.
async function workCalendarLinks(admin: SupabaseClient, work: Work) {
  const metadata = object(work.metadata)
  if (!uuid.test(work.id)) throw Error(AMBIGUOUS)
  const refs = ['agent_work_item_id', 'metadata->>source_work_item_id', 'metadata->>work_item_id',
    'metadata->platform_draft_handoff->>work_item_id'].map(key => key + '.eq.' + work.id)
  if (metadata.calendar_item_id != null) {
    if (!uuid.test(String(metadata.calendar_item_id))) throw Error(AMBIGUOUS)
    refs.push('id.eq.' + metadata.calendar_item_id)
  }
  const { data, error } = await admin.from('social_content_calendar_items').select('*').or(refs.join(',')).limit(2)
  if (error || !Array.isArray(data)) throw Error(AMBIGUOUS)
  if (!data.length && (metadata.calendar_item_id != null || work.source_type === 'social_content_calendar_authorization')) throw Error(AMBIGUOUS)
  const contentId = metadata.social_content_id ?? object(metadata.review_packet).content_id ?? object(metadata.draft_packet).social_content_id
  if (!data.length && typeof contentId === 'string') return linkedRows(admin, [contentId])
  return data as ReviewRow[]
}

export async function calendarWork(admin: SupabaseClient, work: Work) {
  try {
    return (await workCalendarLinks(admin, work)).length > 0
  } catch {
    return true
  }
}

export async function workReviewAllowed(admin: SupabaseClient, work: Work) {
  try {
    if (work.source_type === 'social_content_internal_review') {
      const packet = object(object(work.metadata).review_packet)
      return typeof packet.content_id === 'string' && !await calendarReviewBlocker(admin, packet.content_id)
    }
    const calendars = await workCalendarLinks(admin, work)
    if (!calendars.length) return true
    const calendar = calendars[0], metadata = object(work.metadata)
    const ids = calendarQueueIds(calendar)
    if (calendars.length !== 1 || ids.length !== 1 || typeof ids[0] !== 'string'
      || (metadata.social_content_id != null && metadata.social_content_id !== ids[0])
      || (metadata.calendar_item_id != null && metadata.calendar_item_id !== calendar.id)
      || (metadata.channel != null && metadata.channel !== calendar.channel)) return false
    return !await calendarReviewBlocker(admin, ids[0], { calendarId: calendar.id })
  } catch {
    return false
  }
}
