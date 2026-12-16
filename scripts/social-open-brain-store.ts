import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { z } from 'zod'
import type { OpenBrainEventRecord, OpenBrainMemoryRecord, OpenBrainProposalRecord, OpenBrainSourceRecord } from '../lib/open-brain'
import { fingerprintOpenBrainRecord } from '../lib/open-brain-fingerprint'
import { digest, fingerprint, sha256, timestamp } from '../lib/social-calendar-five-reviews'
import { brainProjection, SOCIAL_SCOPE, socialSummary } from '../lib/social-open-brain'

function one<T>(items: T[]) {
  if (items.length !== 1) throw Error('Missing or ambiguous evidence')
  return items[0]
}

function read(home: string, name: string) {
  const file = join(home, name + '.json')
  if (!lstatSync(file).isFile()) throw Error('Missing local register')
  const data = JSON.parse(readFileSync(file, 'utf8'))
  if (!Array.isArray(data)) throw Error('Invalid local register')
  return data
}

// The owner runs this locally, under the same trust boundary as Open Brain.
// Never use generated proposals, wiki overlays or the dashboard snapshot.
export function localSocialProjection(home: string, root: string, approver: string, now: Date) {
  z.uuid().parse(approver)
  const proposals: OpenBrainProposalRecord[] = read(home, 'proposals')
  const memories: OpenBrainMemoryRecord[] = read(home, 'memories')
  const events: OpenBrainEventRecord[] = read(home, 'events')
  const sources: OpenBrainSourceRecord[] = read(home, 'sources')
  const seen = new Set<string>()
  const byArtifact = new Map<string, ReturnType<typeof brainProjection>>()
  let excluded = 0
  for (const proposal of proposals) {
    if (!proposal.proposedMemory.body.includes(SOCIAL_SCOPE)) continue
    try {
      const { id, proposedMemory: m, reviewedAt, reviewedBy } = proposal
      const submitted = JSON.parse(m.body)
      // Count conflicting decisions even if a later record would fail its
      // own disclosure or freshness checks.
      const key = digest.parse(submitted.artifact_sha256)
      if (seen.has(key)) {
        if (byArtifact.delete(key)) excluded++
        throw Error('Ambiguous artifact decision')
      }
      seen.add(key)
      const publicSummary = socialSummary.parse(submitted)
      const approved = timestamp.parse(reviewedAt)
      const memoryId = 'memory:' + id.slice('proposal:'.length)
      const memory = one(memories.filter(item => item.id === memoryId))
      const sourceId = one(proposal.sourceIds)
      const source = one(sources.filter(row => row.id === sourceId))
      const decisions = events.filter(e => e.metadata?.proposalId === id
        && ['proposal_approved', 'proposal_rejected'].includes(e.kind))
      const event = one(decisions)
      const pin = fingerprintOpenBrainRecord([JSON.stringify(proposal)])
      if (!id.startsWith('proposal:') || !z.uuid().safeParse(id.slice(9)).success
        || one(proposals.filter(row => row.id === id)) !== proposal || proposal.status !== 'approved'
        || reviewedBy !== approver || m.privacyTier !== 'public_safe' || m.kind !== 'fact'
        || !sourceId || one(m.sourceIds) !== sourceId || source.privacyTier !== 'public_safe'
        || !['creative_project', 'creative_manuscript', 'runbook'].includes(source.kind)
        || !source.path || !source.summary?.trim() || !source.title?.trim()
        || fingerprint(source) !== publicSummary.source_sha256
        || source.fingerprint !== fingerprintOpenBrainRecord([source.kind, source.id, source.title, source.summary, source.path])
        || fingerprint(memory) !== fingerprint({ ...m, id: memoryId, createdAt: approved, updatedAt: approved,
          fingerprint: fingerprintOpenBrainRecord([m.kind, m.title, m.body, m.privacyTier]) })
        || event.kind !== 'proposal_approved' || event.privacyTier !== 'public_safe' || one(event.sourceIds) !== sourceId
        || event.metadata?.reviewedBy !== approver || event.metadata.proposalFingerprint !== pin
        || event.metadata.memoryKind !== m.kind || !event.id || event.summary !== proposal.reviewReason
        || event.title !== 'Memory proposal approved: ' + m.title
        || event.fingerprint !== fingerprintOpenBrainRecord([event.kind, event.title, event.summary, sourceId, event.createdAt])
        || !(Date.parse(timestamp.parse(source.lastObservedAt)) <= Date.parse(timestamp.parse(proposal.createdAt))
          && Date.parse(proposal.createdAt) <= Date.parse(approved) && Date.parse(approved) <= Date.parse(timestamp.parse(event.createdAt))
          && Date.parse(event.createdAt) <= now.getTime())) throw Error()
      const base = realpathSync(root)
      const path = resolve(base, source.path)
      if (!path.startsWith(base + sep) || realpathSync(path) !== path || !lstatSync(path).isFile()
        || sha256(readFileSync(path)) !== publicSummary.artifact_sha256) throw Error()
      const receipt = brainProjection({ ...publicSummary, label: m.title, approver, approved,
        observed: source.lastObservedAt, decision_sha256: fingerprint([pin, event, memory.fingerprint]) }, now)
      byArtifact.set(key, receipt)
    } catch {
      excluded++
    }
  }
  const rows = [...byArtifact.values()].sort((a, b) => a.receipt_id.localeCompare(b.receipt_id))
  if (rows.length > 60) throw Error('Review the projection size')
  return { rows, excluded }
}

// Never pass the URI through a second parser in pg. Match the raw
// authority and path before decoding the password, with no normalization.
export function ownerTarget(input: string, host: string, tenant?: string) {
  const match = /^postgres(?:ql)?:\/\/([a-zA-Z0-9_.-]+):((?:[\w.!~*$&'()+,=-]|%[a-fA-F0-9]{2})+)@([^\s]+)$/.exec(input)
  if (!match || (tenant && match[1] !== tenant)
    || (match[3] !== host + ':5432/postgres' && (tenant || match[3] !== host + '/postgres'))) throw Error('Wrong owner target')
  const password = decodeURIComponent(match[2])
  if (/[\x00-\x1f\x7f]/.test(password)) throw Error('Invalid owner password encoding')
  return { host, port: 5432, database: 'postgres', user: match[1], password }
}

export function checkProjectionTarget(connectionString: string, projectRef: string) {
  if (!/^[a-z0-9]{20}$/.test(projectRef)) throw Error('Wrong owner target')
  return ownerTarget(connectionString, 'db.' + projectRef + '.supabase.co')
}

export class ProjectionCommitUnknown extends Error {}
export type Database = { query: (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; command?: string }> }

// Hold the lock across local verification so a delayed writer cannot replay
// an older export. A rejected/changed input drops out of the current pin set.
export async function syncSocialProjection(db: Database, home: string, root: string, approver: string,
  now = () => new Date(), expectedSnapshot?: string,
  staging?: { count: number; verify: () => Promise<(recheckSchema?: boolean) => Promise<void>> }) {
  let committing = false
  try {
    await db.query('begin')
    const check = await staging?.verify()
    const query = async (sql: string, values?: unknown[]) => {
      await check?.()
      return db.query(sql, values)
    }
    // Same transaction lock as the staging copy writer. The service role
    // needs no UPDATE grant on the protected owner projection.
    await query("select pg_advisory_xact_lock(hashtextextended('portfolio-public-social/v1',0))")
    await query('lock table public.social_open_brain_projection in exclusive mode')
    await check?.(true)
    const at = now()
    const { rows, excluded } = localSocialProjection(home, root, approver, at)
    if (expectedSnapshot && fingerprint({ rows, excluded }) !== expectedSnapshot) throw Error('Recheck changed snapshot')
    // The session exception only authorizes a complete positive projection.
    // Intentional invalidations remain exclusive to the direct owner path.
    if (staging && (!expectedSnapshot || !rows.length || rows.length !== staging.count || excluded)) throw Error('Incomplete approval set')
    const pins: Record<string, string> = {}
    let conflicts = 0
    for (const row of rows) {
      const keys = Object.keys(row).join(',')
      await query(`insert into public.social_topic_source_receipts (${keys})
        select ${keys} from jsonb_populate_record(null::public.social_topic_source_receipts, $1::jsonb)
        on conflict (receipt_id) do nothing`, [JSON.stringify(row)])
      const stored = await query(`select to_jsonb(r) - 'created_at' - 'updated_at' =
        (to_jsonb(jsonb_populate_record(null::public.social_topic_source_receipts, $1::jsonb)) - 'created_at' - 'updated_at') as valid
        from public.social_topic_source_receipts r where receipt_id = $2 for share`, [JSON.stringify(row), row.receipt_id])
      if (stored.rows[0]?.valid === true) pins[row.receipt_id] = fingerprint(row)
      else conflicts++
    }
    if (staging && (conflicts || Object.keys(pins).length !== rows.length)) throw Error('Incomplete receipt set')
    const result = await query(`insert into public.social_open_brain_projection as head (scope, checked_at, pins)
      values ($1,$2,$3::jsonb) on conflict (scope) do update set checked_at = excluded.checked_at, pins = excluded.pins
      where head.checked_at < excluded.checked_at and
        (head.pins <> excluded.pins or head.checked_at <= excluded.checked_at - interval '1 hour') returning scope`,
    [SOCIAL_SCOPE, at.toISOString(), JSON.stringify(pins)])
    const current = await query('select pins, checked_at from public.social_open_brain_projection where scope=$1', [SOCIAL_SCOPE])
    const checkedAt = current.rows[0]?.checked_at
    const checked = checkedAt instanceof Date ? checkedAt.getTime() : Date.parse(String(checkedAt))
    if (current.rows.length !== 1 || fingerprint(current.rows[0].pins) !== fingerprint(pins)
      || !Number.isFinite(checked) || checked > at.getTime()) throw Error('Projection clock conflict')
    if (staging && fingerprint(localSocialProjection(home, root, approver, now())) !== expectedSnapshot)
      throw Error('Approvals changed during sync')
    await check?.(true)
    committing = true
    const ack = await db.query('commit')
    if (ack.command !== 'COMMIT') throw new ProjectionCommitUnknown()
    return { pinned: Object.keys(pins).length, excluded, conflicts, changed: Boolean(result.rows.length) }
  } catch (error) {
    if (committing) throw new ProjectionCommitUnknown()
    await db.query('rollback')
    throw error
  }
}
