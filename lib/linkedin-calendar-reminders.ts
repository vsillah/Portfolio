import type { SupabaseClient } from '@supabase/supabase-js'
import { isDeepStrictEqual as same } from 'node:util'
import { z } from 'zod'
import { CALENDAR_SIDE_EFFECTS } from './social-content-calendar'
import { digest, fingerprint, reviewTime, timestamp } from './social-calendar-five-reviews'

type Row = Record<string, any>
const guid = z.guid().lowercase()
const time = (v: unknown) => reviewTime(timestamp.parse(v))
const due = 'social_content_calendar_due_gate'
const recalibration = 'social_content_calendar_recalibration'
const common = ['goal_id', 'requires_approval', 'calendar_item_id', 'campaign_id', 'channel', 'campaign_phase', 'side_effects']
const dueFields = ['social_content_id', 'agent_work_item_id', 'scheduled_for', 'due_gate_window', 'blocker_kind', 'blocker_label',
  'blocker_owner', 'blocker_detail', 'approval_action', 'social_content_deep_link', 'rejection_action']
const moveFields = ['prior_scheduled_for', 'affected_calendar_item_ids', 'affected_count', 'recalibration_action',
  'trigger_source', 'recalibrated_at', 'external_execution_enabled']

function reminder(w: Row, old: Row) {
  const m = w.metadata
  if (!guid.safeParse(w.id).success || !guid.safeParse(w.active_run_id).success || w.source_id !== old.id
    || w.owner_agent_key !== 'chief-of-staff' || w.owner_runtime !== 'codex' || w.overlap_group !== 'social-content-calendar'
    || [w.approval_id, w.parent_work_item_id, w.source_run_id, w.branch_name, w.worktree_path, w.pr_number, w.pr_url,
      w.validation_summary, w.blocker_summary].some(field => field != null)
    || ![w.dependency_ids, w.expected_files, w.touched_files].every(field => same(field, []))
    || m?.calendar_item_id !== old.id || m.goal_id !== 'social-content-calendar' || m.requires_approval !== true
    || m.channel !== 'linkedin' || m.campaign_id !== null || m.campaign_phase !== old.campaign_phase
    || Object.keys(m).some(key => ![...common, ...(w.source_type === due ? dueFields : moveFields)].includes(key))) return false
  if (w.source_type === due) return ['copy', 'visual_media'].includes(m.blocker_kind)
    && w.idempotency_key === `social-content-calendar-due:${old.id}:${m.blocker_kind}:${old.social_content_id}`
    && m.social_content_id === old.social_content_id && m.agent_work_item_id === old.agent_work_item_id
    && ['2h', '24h'].includes(m.due_gate_window) && timestamp.safeParse(m.scheduled_for).success
    && same(m.side_effects, { ...CALENDAR_SIDE_EFFECTS, social_draft_handoff_only: true })
  return w.source_type === recalibration && w.idempotency_key === `social-content-calendar-recalibration:calendar-item:${old.id}:${old.id}`
    && m.affected_count === 1 && same(m.affected_calendar_item_ids, [old.id]) && m.external_execution_enabled === false
    && m.recalibration_action === 'move_unreleased_calendar_sequence_forward' && same(m.side_effects, CALENDAR_SIDE_EFFECTS)
    && timestamp.safeParse(m.prior_scheduled_for).success && time(m.recalibrated_at) <= time(old.updated_at)
}

async function read(query: PromiseLike<{ data: Row[] | null; error: unknown }>) {
  const { data, error } = await query
  if (error || !Array.isArray(data)) throw Error('Unavailable reminder evidence')
  return data
}

export type ReminderTrace = { work: Row; run: Row; events: Row[]; disposition?: Row }

// The owner transaction may inspect a queued, never-executed pair for closure.
// Only the terminal form is admissible to the preparation and projection gates.
export async function reminderTrace(admin: SupabaseClient, old: Row, work: Row[], now: Date, owner: string,
  mode: 'terminal' | 'before-closure'): Promise<ReminderTrace[] | null> {
  if (work.length > 2 || new Set(work.map(w => w.source_type)).size !== work.length
    || !work.every(w => reminder(w, old))) return null
  const terminal = mode === 'terminal'
  const runIds = work.map(w => w.active_run_id)
  const runs = await read(admin.from('agent_runs').select('*').or([
    `subject_id.eq.${old.id}`, ...runIds.flatMap(id => [`id.eq.${id}`, `metadata->>source_run_id.eq.${id}`]),
  ].join(',')).limit(3))
  if (runs.length !== work.length || new Set(runIds).size !== work.length) return null
  const traces: ReminderTrace[] = []
  for (const w of work) {
    const run = runs.find(r => r.id === w.active_run_id)
    if (!run || run.kind !== 'agent_work_item' || run.runtime !== 'codex' || run.agent_key !== w.owner_agent_key
      || run.subject_type !== w.source_type || run.subject_id !== old.id || run.trigger_source !== 'agent_coordination'
      || run.idempotency_key !== w.idempotency_key + ':run'
      || !same(run.metadata, { ...w.metadata, work_item_status: 'queued', owner_agent_key: w.owner_agent_key })
      || !same(run.outcome, { stale_sweep: true, previous_status: 'queued', previous_step: 'Work item queued', stale_after: run.stale_after })
      || time(w.created_at) > time(old.updated_at) || time(run.started_at) > time(old.updated_at)
      || w.status !== (terminal ? 'cancelled' : 'queued') || run.status !== (terminal ? 'completed' : 'stale')
      || run.current_step !== (terminal ? 'closed_unexecuted' : 'stale')
      || !terminal && w.completed_at != null) return null
    const [events, dispositions, ...dependencies] = await Promise.all([
      read(admin.from('agent_run_events').select('*').eq('run_id', run.id).order('id').limit(4)),
      read(admin.from('linkedin_calendar_work_dispositions').select('*').or(`work_item_id.eq.${w.id},run_id.eq.${run.id}`).limit(2)),
      ...['agent_run_steps', 'agent_run_artifacts'].map(table =>
        read(admin.from(table).select('id').eq('run_id', run.id).limit(1))),
      read(admin.from('agent_approvals').select('id').or(`run_id.eq.${run.id},metadata->>work_item_id.eq.${w.id}`).limit(1)),
      read(admin.from('agent_handoffs').select('id').or(`run_id.eq.${run.id},work_item_id.eq.${w.id}`).limit(1)),
      read(admin.from('agent_work_items').select('id').or(`parent_work_item_id.eq.${w.id},source_run_id.eq.${run.id},source_id.eq.${w.id}`).limit(1)),
      read(admin.from('agent_work_items').select('id').eq('active_run_id', run.id).neq('id', w.id).limit(1)),
      read(admin.from('agent_work_items').select('id').contains('dependency_ids', [w.id]).limit(1)),
      read(admin.from('social_content_decision_receipts').select('id').or(`agent_work_item_id.eq.${w.id},agent_run_id.eq.${run.id}`).limit(1)),
      read(admin.from('cost_events').select('id').eq('agent_run_id', run.id).limit(1)),
    ])
    const started = events.find(e => e.event_type === 'run_started')
    const created = events.find(e => e.event_type === 'agent_work_item_created')
    const stale = events.find(e => e.event_type === 'run_marked_stale')
    if (dependencies.some(rows => rows.length) || events.length !== 3 || new Set(events.map(e => e.id)).size !== 3
      || !events.every(e => guid.safeParse(e.id).success && e.run_id === run.id)
      || !same(started?.metadata, { runtime: 'codex', kind: 'agent_work_item' })
      || started?.severity !== 'info' || created?.severity !== 'info' || stale?.severity !== 'warning'
      || run.error_message !== 'Marked stale by agent run sweep'
      || ![run.started_at, started?.occurred_at, w.created_at, created?.occurred_at, stale?.occurred_at]
        .every((t, i, a) => !i || time(t) >= time(a[i - 1]))
      || time(stale?.occurred_at) !== time(run.completed_at)
      || time(run.updated_at) < time(run.completed_at) || time(w.updated_at) < time(w.created_at)
      || !same(created?.metadata, { work_item_id: w.id, status: 'queued' }) || !same(stale?.metadata, run.outcome)
      || ![w.updated_at, run.updated_at, run.completed_at, ...events.map(e => e.occurred_at)].every(t => time(t) <= +now * 1000)
      || dispositions.length !== Number(terminal)) return null
    const trace = { work: w, run, events: events.sort((a, b) => a.id.localeCompare(b.id)) }
    if (terminal) {
      const d = dispositions[0]
      if (d.work_item_id !== w.id || d.run_id !== run.id || d.calendar_item_id !== old.id || d.decided_by_user_id !== owner
        || !digest.safeParse(d.authorization_sha256).success || time(d.decided_at) > time(d.recorded_at)
        || ![w.completed_at, w.updated_at, run.updated_at].every(t => time(t) === time(d.recorded_at))
        || [old.updated_at, run.completed_at, d.prior_work_version, d.prior_run_version, ...events.map(e => e.occurred_at)]
          .some(t => time(t) > time(d.decided_at))
        || d.prior_sha256 !== fingerprint({ ...trace,
          work: { ...w, updated_at: d.prior_work_version, status: 'queued', completed_at: null },
          run: { ...run, updated_at: d.prior_run_version, status: 'stale', current_step: 'stale' } })) return null
      traces.push({ ...trace, disposition: d })
    } else traces.push(trace)
  }
  return traces.sort((a, b) => a.work.id.localeCompare(b.work.id))
}
