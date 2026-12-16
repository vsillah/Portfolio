// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest'
import { approvedRepositoryEvidenceProjections, matchesRepositoryApproval } from './social-repository-evidence'
import { collectLiveSocialTopicCoverage } from './social-topic-source-coverage'
import { persistApprovedSourceProjections } from './social-topic-source-receipts'
import { collectApprovedTrendWorkRelevance } from './social-trend-work-join'

const mocks = vi.hoisted(() => ({ from: vi.fn(), write: vi.fn(), registered: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/social-topic-backlog', () => ({ collectSocialTopicSignals: async () => ({ signals: [], sourceCollections: [] }) }))
vi.mock('@/lib/social-github-activity', () => ({ collectDirectGitHubActivityProjections: async () => ({ projections: [], blockers: [] }) }))
vi.mock('@/lib/social-official-live-signals', () => ({
  collectOfficialLiveSignalPackets: async () => ({ packets: [], excluded: [], blockers: [] }),
  persistPendingOfficialSignalPackets: async () => undefined,
}))
vi.mock('@/lib/social-public-signal-producer', () => ({ persistPendingPublicSignalMeasurements: async () => undefined }))

const approved = '2026-03-01T14:00:00.001234+00:00', later = '2026-12-01T01:00:00Z'
const registered = approvedRepositoryEvidenceProjections(approved)
registered[0].observed_at = '2026-02-25T12:34:56Z'
registered[0].metadata.recurring_priority = { approval_status: 'approved', enabled: true, decided_at: approved }
let recent: typeof registered
beforeEach(() => {
  vi.clearAllMocks()
  recent = []
  mocks.registered.mockImplementation((key, ids) => {
    expect(key).toBe('receipt_id')
    expect(ids).toEqual(registered.map(row => row.receipt_id))
    return { data: structuredClone(registered) }
  })
  mocks.from.mockImplementation(table => ({
    select() { return this }, not() { return this }, eq() { return this }, order() { return this },
    limit(n: number) { return { data: table === 'social_topic_source_receipts' ? recent.slice(0, n) : [] } },
    in: mocks.registered, upsert: table === 'social_topic_source_receipts' ? mocks.write : () => ({}),
  }))
})

it('retains original dates and priority outside the latest 500 under concurrent coverage and trend scans', async () => {
  const trend = await collectApprovedTrendWorkRelevance(later)
  const [coverage, again] = await Promise.all([
    collectLiveSocialTopicCoverage({ persist: true }),
    collectLiveSocialTopicCoverage({ persist: true }),
  ])
  expect(mocks.registered).toHaveBeenCalledTimes(3)
  for (const result of [coverage, again]) {
    expect(result.receipts).toHaveLength(registered.length)
    expect(result.receipts).toContainEqual(registered[0])
  }
  expect(trend.source_receipt_count).toBe(registered.length)
  await persistApprovedSourceProjections(registered)
  expect(mocks.write).not.toHaveBeenCalled()
})

it('fails closed on drift, revocation or disappearance even with an older approved row in the recent page', async () => {
  recent = registered
  mocks.registered.mockImplementation(() => ({ data: [{ ...registered[0], approval_status: 'revoked' },
    { ...registered[1], approved_summary: 'Changed.' }] }))
  const coverage = await collectLiveSocialTopicCoverage({ persist: true })
  expect(coverage.receipts).toHaveLength(0)
  expect(coverage.sources.find(row => row.key === 'repository_documents')?.status).toBe('blocked')
  expect((await collectApprovedTrendWorkRelevance(later)).source_receipt_count).toBe(0)
  expect(mocks.write).not.toHaveBeenCalled()
})

it.each([{ approved_by: '' }, { provenance: 'other' }, { metadata: {} }, { raw_content_included: true },
  { summary_sha256: 'a'.repeat(64) }, { approved_at: '2030-01-02T03:04:05Z' }, { observed_at: later },
  { approved_at: null }, { privacy_classification: 'other' }])('rejects invalid registered evidence %j', patch => {
  expect(matchesRepositoryApproval({ ...registered[0], ...patch } as typeof registered[number], later)).toBe(false)
})
