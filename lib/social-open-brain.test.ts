// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createOpenBrainProposal, recordOpenBrainSource, reviewOpenBrainProposal } from './open-brain'
import { fingerprint, sha256 } from './social-calendar-five-reviews'
import { BRAIN_REQUIRED, currentBrainReceipts, SOCIAL_SCOPE } from './social-open-brain'
import { localSocialProjection, syncSocialProjection } from '../scripts/social-open-brain-store'
import { buildLiveCoverage, sourceSignalProjection } from './social-topic-source-coverage'
import { POST } from '@/app/api/admin/social-content/source-summaries/route'
import { NextRequest } from 'next/server'

vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: vi.fn() } }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: async () => ({ user: { id: 'admin' } }), isAuthError: () => false }))
import { supabaseAdmin } from './supabase'

let root: string
const approver = randomUUID()
const asset = 'reviewed artifact bytes'
const summary = 'This project records handoffs.'
const file = (name: string) => join(root, name)
const collect = (now = new Date()) => localSocialProjection(root, root, approver, now)
async function propose() {
  const source = await recordOpenBrainSource({ id: 'local-only-id', kind: 'creative_project', title: 'Synthetic',
    privacyTier: 'public_safe', summary: 'Local only material', path: 'asset', confidence: 1 }, root)
  const body = JSON.stringify({ scope: SOCIAL_SCOPE, product: 'portfolio', summary,
    source_sha256: fingerprint(source), artifact_sha256: sha256(asset) })
  return createOpenBrainProposal({ kind: 'fact', title: 'Portfolio', privacyTier: 'public_safe', body,
    sourceIds: [source.id], reason: 'Local decision' }, root)
}
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'brain-social-'))
  writeFileSync(file('asset'), asset)
  const proposal = await propose()
  await reviewOpenBrainProposal(proposal.id, 'approved', 'Approved public social scope', approver, root)
})
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

it('projects only explicit approved fields from actual persisted records and never reprojects signals', () => {
  const { rows } = collect()
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ source_group: 'codex_insights', privacy_classification: 'public_safe',
    approved_summary: summary, summary_sha256: sha256(summary), approved_by: approver, raw_content_included: false })
  expect(JSON.stringify(rows)).not.toMatch(/local-only|Local only|asset"|Local decision|artifact bytes/)
  expect(sourceSignalProjection({ type: 'open_brain' } as never)).toEqual([])
  const report = buildLiveCoverage({ generatedAt: new Date().toISOString(), receipts: [...rows, ...rows] })
  expect(report.sources.find(s => s.key === 'codex_insights')).toMatchObject({ status: 'blocked', receipt_count: 0 })
  expect(buildLiveCoverage({ generatedAt: new Date().toISOString(), receipts: rows, brainReceipts: rows })
    .sources.find(s => s.key === 'codex_insights')).toMatchObject({ status: 'ready', receipt_count: 1 })
  expect(localSocialProjection(root, root, randomUUID(), new Date()).rows).toEqual([])
  expect(collect(new Date(Date.now() + 7 * 86400000)).rows).toEqual([])
  expect(collect(new Date(Date.now() - 60000)).rows).toEqual([])
  writeFileSync(file('asset'), 'changed')
  expect(collect().rows).toEqual([])
})
it.each([
  ['proposals','status','pending'], ['memories','body','changed'], ['sources','privacyTier','private'],
  ['sources','path','../escape'], ['events','metadata',{}], ['events','kind','proposal_rejected'],
  ['proposals','reviewedBy','unknown'], ['memories','fingerprint','changed'],
])('excludes changed %s.%s', (table, key, value) => {
  const path = file(table + '.json')
  const rows = JSON.parse(readFileSync(path, 'utf8'))
  rows.at(-1)[key] = value
  writeFileSync(path, JSON.stringify(rows))
  expect(collect().rows).toEqual([])
})
it('does not keep the first decision on a duplicate or revoked artifact', async () => {
  const path = file('proposals.json')
  const [p] = JSON.parse(readFileSync(path, 'utf8'))
  writeFileSync(path, JSON.stringify([p, { ...p, id: 'proposal:' + randomUUID(), status: 'rejected' }]))
  expect(collect().rows).toEqual([])
  const altered = { ...JSON.parse(p.proposedMemory.body), summary: 'invalid @ private' }
  writeFileSync(path, JSON.stringify([p, { ...p, id: 'proposal:' + randomUUID(), status: 'rejected',
    proposedMemory: { ...p.proposedMemory, body: JSON.stringify(altered) } }]))
  expect(collect().rows).toEqual([])
})

it('enforces protected pins, conflict exclusion, replay and invalidation in isolated Postgres', async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
    for (const name of ['20261010153000_social_topic_source_coverage','20261216020000_social_open_brain_projection']) {
      await db.exec(readFileSync('supabase/migrations/' + name + '.sql', 'utf8'))
    }
    const sync = () => syncSocialProjection(db, root, root, approver)
    expect(await sync()).toMatchObject({ pinned: 1, changed: true })
    expect(await sync()).toMatchObject({ pinned: 1, changed: false })
    await db.exec('set role service_role')
    const head = async () => ({ data: (await db.query<{ pins: object; checked_at: string }>('select pins,checked_at::text as checked_at from social_open_brain_projection')).rows[0] })
    const data = await head()
    const client = { from: () => ({ select: () => ({
      eq: () => ({ single: async () => ({ data: { ...data.data, checked_at: new Date(String(data.data.checked_at)).toISOString() } }) }),
      in: async () => ({ data: (await db.query<{ receipt: object }>('select to_jsonb(r) as receipt from social_topic_source_receipts r')).rows.map(r => r.receipt) }),
    }) }) } as never
    expect(await currentBrainReceipts(client, new Date())).toEqual(collect().rows)
    await expect(currentBrainReceipts(client, new Date(Date.now() + 36 * 3600000))).rejects.toThrow(BRAIN_REQUIRED)
    await expect(db.exec("update social_open_brain_projection set pins='{}'")).rejects.toThrow()
    await db.exec("update social_topic_source_receipts set approved_by = 'wrong'")
    await expect(currentBrainReceipts(client, new Date())).rejects.toThrow()
    await db.exec('reset role')
    expect(await sync()).toMatchObject({ conflicts: 1, pinned: 0, changed: true })
    expect((await head()).data.pins).toEqual({})
  } finally { await db.close() }
})
it('rejects unsigned projections from an authenticated admin before storage', async () => {
  const request = new NextRequest('http://localhost/', { method: 'POST',
    body: JSON.stringify({ ...collect().rows[0], title: 'Portfolio' }) })
  expect((await POST(request)).status).toBe(409)
  expect(supabaseAdmin.from).not.toHaveBeenCalled()
})
it('requires an independently pinned direct project target without overrides', async () => {
  const { checkProjectionTarget } = await import('../scripts/social-open-brain-store')
  const project = 'a'.repeat(20)
  const url = 'postgresql://test:synthetic@db.' + project + '.supabase.co/postgres'
  expect(() => checkProjectionTarget(url, project)).not.toThrow()
  expect(() => checkProjectionTarget(url, 'b'.repeat(20))).toThrow()
  expect(() => checkProjectionTarget(url + '?host=other', project)).toThrow()
})
