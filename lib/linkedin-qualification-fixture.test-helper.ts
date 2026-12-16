// Synthetic PostgreSQL fixture for the owner CLI and existing due-gate route.
import { randomUUID, generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { CALENDAR_SIDE_EFFECTS } from './social-content-calendar'
import { reviewedSnapshot } from './social-calendar-review-intake'
import { fingerprint, REVIEW_SEQUENCE, sha256 } from './social-calendar-five-reviews'
import { IMAGE_POLICY } from './social-calendar-preparation'
import { approvedRepositoryEvidenceProjections } from './social-repository-evidence'
import { authority, readIntake } from '../scripts/linkedin-qualification-authority'
import { type Database } from '../scripts/linkedin-qualification-store'

type Row = Record<string, any>
const image = 'synthetic image bytes', video = '0000ftyp0000mdat0000moov'
const alt = 'One reviewed queue and its decision owner.\n'
const commit = 'a'.repeat(40)
const migration = (file: string) => readFileSync('supabase/migrations/' + file + '.sql', 'utf8')

function reminder(old: Row, due: boolean) {
  const at = '2026-11-30T11:00:00+00:00', stale = '2026-12-01T06:00:00+00:00'
  const type = due ? 'social_content_calendar_due_gate' : 'social_content_calendar_recalibration'
  const metadata = { goal_id: 'social-content-calendar', requires_approval: true, channel: 'linkedin', campaign_phase: old.campaign_phase,
    campaign_id: null, calendar_item_id: old.id, ...(due ? {
      social_content_id: old.social_content_id, agent_work_item_id: old.agent_work_item_id, scheduled_for: old.scheduled_for,
      due_gate_window: '24h', blocker_kind: 'copy', side_effects: { ...CALENDAR_SIDE_EFFECTS, social_draft_handoff_only: true },
    } : { prior_scheduled_for: old.scheduled_for, recalibrated_at: at, affected_count: 1, affected_calendar_item_ids: [old.id],
      external_execution_enabled: false, side_effects: CALENDAR_SIDE_EFFECTS, recalibration_action: 'move_unreleased_calendar_sequence_forward' }) }
  const w = { id: randomUUID(), source_type: type, source_id: old.id, status: 'queued', owner_runtime: 'codex',
    owner_agent_key: 'chief-of-staff', overlap_group: 'social-content-calendar', active_run_id: randomUUID(),
    created_at: at, updated_at: at, completed_at: null, expected_files: [], touched_files: [], dependency_ids: [], metadata,
    idempotency_key: due ? 'social-content-calendar-due:' + old.id + ':copy:' + old.social_content_id
      : 'social-content-calendar-recalibration:calendar-item:' + old.id + ':' + old.id }
  const run = { id: w.active_run_id, runtime: 'codex', kind: 'agent_work_item', agent_key: w.owner_agent_key, status: 'stale',
    idempotency_key: w.idempotency_key + ':run', trigger_source: 'agent_coordination', subject_type: type, subject_id: old.id,
    started_at: at, stale_after: null, completed_at: stale, updated_at: stale, current_step: 'stale',
    error_message: 'Marked stale by agent run sweep', metadata: { ...metadata, work_item_status: 'queued', owner_agent_key: w.owner_agent_key },
    outcome: { stale_sweep: true, previous_status: 'queued', previous_step: 'Work item queued', stale_after: null } }
  const events = [{ event_type: 'run_started', metadata: { runtime: run.runtime, kind: run.kind } },
    { event_type: 'agent_work_item_created', metadata: { work_item_id: w.id, status: 'queued' } },
    { event_type: 'run_marked_stale', metadata: run.outcome }].map((event, i) =>
    ({ ...event, severity: i === 2 ? 'warning' : 'info', id: randomUUID(), run_id: run.id, occurred_at: i === 2 ? stale : at }))
  return { w, run, events }
}

export async function createDatabase(pg: PGlite, owner: string, rows: Record<string, Row[]>, old: Row) {
  const reminders = [reminder(old, true), reminder(old, false)]
  rows.agent_work_items.push(...reminders.map(item => item.w))
  rows.agent_runs = reminders.map(item => item.run)
  rows.agent_run_events = reminders.flatMap(item => item.events)
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users (id uuid primary key);
    create function test_now() returns timestamptz language sql as $$select current_setting('test.clock')::timestamptz$$;
    set test.clock='2026-12-15T09:30:00.000654Z';
    create table social_content_publishes (id uuid,content_id uuid);
    create table social_content_platform_submission_receipts(id uuid,calendar_item_id uuid,social_content_id uuid);
    create table social_linkedin_handoff_decisions(id uuid,social_content_id uuid);
    create table agent_handoffs(id uuid,work_item_id uuid,run_id uuid);
    create table agent_run_steps(id uuid,run_id uuid);
    create table social_content_decision_receipts(id uuid,agent_work_item_id uuid,agent_run_id uuid);
    create table cost_events(id uuid,agent_run_id uuid);
    create table agent_run_artifacts(id uuid primary key,run_id uuid,ref_id text,artifact_type text,metadata jsonb,created_at timestamptz default test_now());
    create table agent_approvals(id uuid primary key,run_id uuid,approval_type text,status text,decided_by_user_id uuid,
      requested_at timestamptz,decided_at timestamptz,metadata jsonb,decision_notes text);
  `)
  await pg.query('insert into auth.users values ($1)', [owner])
  for (const [table, records] of Object.entries(rows)) {
    const fields = [...new Set(records.flatMap(row => Object.keys(row)))]
    const types = fields.map(key => {
      const v = records.find(row => row[key] != null)?.[key]
      if (key === 'id') return 'uuid primary key'
      if (key === 'dependency_ids') return 'uuid[]'
      if (['updated_at', 'completed_at'].includes(key) && table !== 'social_content_research_packets') return 'timestamptz'
      return typeof v === 'object' ? 'jsonb' : typeof v === 'boolean' ? 'boolean' : typeof v === 'number' ? 'integer' : 'text'
    })
    await pg.exec('create table ' + table + '(' + fields.map((key, i) => key + ' ' + types[i]).join(',') + ')')
    for (const record of records) await pg.query('insert into ' + table + ' values (' + fields.map((_, i) => '$' + (i + 1)).join(',') + ')',
      fields.map((key, i) => types[i] === 'jsonb' ? JSON.stringify(record[key]) ?? null : record[key] ?? null))
  }
  await pg.exec(`alter table agent_runs add column title text, add column triggered_by_user_id uuid;
    alter table agent_work_items add column parent_work_item_id uuid, add column source_run_id uuid;`)
  for (const migrationName of ['20261215190000_social_calendar_review_results', '20261216010000_linkedin_calendar_work_dispositions']) {
    await pg.exec(migration(migrationName).replaceAll('now()', 'test_now()'))
  }
  const db: Database = { query: (sql, params) => pg.query(sql.replaceAll('now()', 'test_now()').replaceAll('clock_timestamp()', 'test_now()'), params) }
  return { db, reminders }
}

export function pinSource(c: Row, q: Row, topic: Row) {
  const row = approvedRepositoryEvidenceProjections('2026-12-15T07:00:00Z')[0]
  const { source_kind, source_id, receipt_id, summary_sha256, approved_by, approval_status, privacy_classification,
    raw_content_included, provenance } = row
  const pins = [{ source_kind, source_id, receipt_id, summary_sha256, approved_by, approval_status, privacy_classification,
    raw_content_included, provenance, approved_at: '2026-12-14T06:00:00Z', product_ids: [row.product_identity] }]
  topic.metadata.source_receipts = topic.metadata.insight.source_receipts = q.rag_context.source_receipts = pins
  delete c.metadata.visual_asset_binding
  c.metadata.source_manifest_sha256 = undefined
  return row
}

export function protectedFiles(dir: string, current: { c: Row; q: Row; topic: Row; work: Row },
  r: Row, a: Row, artifact: Row, caption: string, image_url: string) {
  const { c, q, work, topic } = current
  const owner = generateKeyPairSync('ed25519'), captain = generateKeyPairSync('ed25519')
  const pem = (key: typeof owner) => key.publicKey.export({ format: 'pem', type: 'spki' }).toString()
  const policy = authority.parse({ owner_key: pem(owner), captain_key: pem(captain), account_id: artifact.metadata.candidate.account_id,
    owner: a.decided_by_user_id, authority_version: 'v1', policy_id: 'test-policy', policy_version: 'v1',
    observations_from: '2026-11-01T00:00:00Z', evidence_expires_at: a.metadata.expires_at, original_export_sha256: sha256('synthetic historical export'),
    valid_from: '2026-12-01T00:00:00Z', expires_at: '2026-12-23T00:00:00Z', retention_until: '2026-12-25T00:00:00Z',
    database: { host: 'offline.example.test', port: 5432, user: 'test', database: 'test' } })
  function save(path: string, value: unknown) {
    const bytes = typeof value === 'string' ? value : JSON.stringify(value)
    writeFileSync(join(dir, path), bytes, { mode: 0o600 })
    return sha256(bytes)
  }
  mkdirSync(join(dir, 'review'), { mode: 0o700 })
  const hashes = { 'review/caption.txt': save('review/caption.txt', caption), 'review/alt.txt': save('review/alt.txt', alt),
    'review/walkthrough.mp4': save('review/walkthrough.mp4', video), 'review/example.png': save('review/example.png', image) }
  const proposal = { project: 'Portfolio', channel: 'linkedin', queue: q.id, calendar: c.id, work_item: topic.id,
    calendar_version: '2026-12-15T08:50:00Z', queue_version: '2026-12-15T08:50:00Z', calendar_review_at: '2026-12-15T08:59:00Z',
    commit, external_execution: false, sha256: hashes }
  const proposal_sha256 = save('proposal.json', proposal)
  const signature = (value: unknown, key = owner) => sign(null, Buffer.from(fingerprint(value)), key.privateKey).toString('base64')
  const evidence = { prior_sha256: fingerprint(current), approved_by: policy.owner, approved_at: '2026-12-15T09:05:00Z',
    prior_calendar_version: c.updated_at, prior_queue_version: q.updated_at,
    proposal_calendar_version: proposal.calendar_version, proposal_queue_version: proposal.queue_version,
    proposal_sha256, packet_id: randomUUID(), editorial_revision: 'passed', editorial_challenger: 'passed', approval_status: 'approved',
    editorial_revision_sha256: sha256('revision'), challenger_sha256: sha256('challenge'), external_execution: false,
    practitioner_content_quality: q.rag_context.practitioner_content_quality, experiment_tags: q.rag_context.content_calibration.experiment_tags }
  const spec = { post_sha256: sha256(caption), image_url, image_sha256: sha256(image), alt_text: alt, review_mp4_sha256: sha256(video),
    source_commit: commit, source_pins_sha256: fingerprint(q.rag_context.source_receipts), rebind: true, retire_reminders: true,
    jit_refresh_packet_sha256: sha256('refresh'), jit_refresh_status: c.metadata.jit_refresh_status,
    jit_refreshed_at: c.metadata.jit_refreshed_at, jit_refresh_expires_at: c.metadata.jit_refresh_expires_at, review_checks: c.metadata.review_checks }
  const transition = { prior_sha256: fingerprint(current), proposal_sha256, calendar_id: c.id, queue_id: q.id, topic_id: topic.id,
    handoff_id: work.id, previous_scheduled_for: proposal.calendar_review_at, saved_scheduled_for: c.scheduled_for.replace('Z', '+00:00'),
    approved_by: policy.owner, approved_at: '2026-12-15T08:59:30Z', authorization_sha256: sha256('separate reauthorization'),
    status: 'approved_and_saved', external_execution: false }
  const dateReceipt = (patch: Row) => {
    const evidence = { ...transition, ...patch }
    return save('date-transition.json', { evidence, owner: signature(evidence), captain: signature(evidence, captain) })
  }
  const grant: Row = { purpose: IMAGE_POLICY, action: 'stage', authority_sha256: fingerprint(policy),
    calendar_id: c.id, queue_id: q.id, topic_id: topic.id, handoff_id: work.id, research_id: r.id,
    run_id: a.run_id, artifact_id: artifact.id, approval_id: a.id, issued_at: '2026-12-15T09:10:00Z', expires_at: '2026-12-15T13:00:00Z',
    research_sha256: fingerprint(r), history_sha256: save('measurements.json', artifact.metadata),
    date_transition_sha256: dateReceipt({}),
    replacement_sha256: save('replacement.json', { evidence, owner: signature(evidence), captain: signature(evidence, captain) }),
    original_export_sha256: sha256('synthetic historical export'), proposal_sha256, request_sha256: save('request.json', spec),
    pins_sha256: null, entity_mapping_verified: true, export_schema_verified: true, rights_cleared: true, privacy_cleared: true,
    portfolio_admin_retention_approved: true, rollback_verified: true, external_execution: false }
  function prepareReviews(calendar: Row, queue: Row) {
    save('calendar.json', calendar)
    save('queue.json', queue)
    const manifest_sha256 = save('manifest.json', { snapshot_sha256: reviewedSnapshot(calendar, queue), source_commit: commit,
      verified_file_hashes: hashes, media: [{ path: 'review/example.png', url: image_url, alt_path: 'review/alt.txt' }] })
    let prior_receipt: string | null = null
    const runs = REVIEW_SEQUENCE.map((agent_key, i) => {
      const path = 'result-' + i + '.json', role = 'reviewer-' + i
      const result_sha256 = save(path, { agent_key, role, manifest_sha256, verified_file_hashes: hashes, prior_receipt,
        reviewed_at_utc: '2026-12-15T10:0' + i + ':00Z', verdict: 'PASS', reasons: ['Synthetic check'], required_fixes: [], release_holds: [] })
      prior_receipt = result_sha256
      return { agent_key, role, path, run_id: randomUUID(), result_sha256 }
    })
    grant.action = 'register'
    grant.issued_at = '2026-12-15T11:00:00Z'
    grant.pins_sha256 = save('pins.json', { manifest_sha256, verified_file_hashes: hashes, runs })
  }
  function intake(plan?: string, changes: Row = {}, independent = true) {
    const g = { ...grant, ...changes }
    save('grant.json', { grant: g, owner: signature(g), captain: signature(g, independent ? captain : owner) })
    const decided_at = grant.action === 'stage' ? '2026-12-15T09:20:00Z' : '2026-12-15T11:30:00Z'
    const decision = { grant_sha256: fingerprint(g), plan_sha256: plan, decided_at }
    if (plan) save('decision.json', { decision, signature: signature(decision) })
    return readIntake(policy, dir, !!plan, new Date('2026-12-15T12:00:00Z'))
  }
  return { intake, prepareReviews, save, spec, proposal, grant, dateReceipt }
}
