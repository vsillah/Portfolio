// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { brainProjection, SOCIAL_SCOPE } from '@/lib/social-open-brain'
import { fingerprint } from '@/lib/social-calendar-five-reviews'

const syntheticOwner = '00000000-0000-4000-8000-000000000001'
const fixedNow = new Date('2026-12-17T15:00:00.000Z')
const approval = {
  product: 'synthetic_product', scope: SOCIAL_SCOPE, label: 'Synthetic teaching source',
  summary: 'Synthetic public-safe teaching summary.', source_sha256: 'b'.repeat(64),
  artifact_sha256: 'a'.repeat(64), decision_sha256: 'c'.repeat(64), approver: syntheticOwner,
  observed: '2026-12-16T14:00:00.000Z', approved: '2026-12-16T15:00:00.000Z',
}
const source = brainProjection(approval, fixedNow)
const receiptId = source.receipt_id
const sourceSha = source.summary_sha256
const artifactSha = String(source.metadata.artifact_sha256)

const state = vi.hoisted(() => ({
  projectionRows: [] as Array<Array<Record<string, unknown>>>,
  projectionReads: 0,
  activeProjectionIndex: 0,
  history: {
    social_content_calendar_items: [] as unknown[],
    social_content_queue: [] as unknown[],
    agent_work_items: [] as unknown[],
    agent_work_items_source_receipts: [] as unknown[],
  },
}))

const mocks = vi.hoisted(() => ({
  verifyAdmin: vi.fn(),
  isAuthError: vi.fn(),
  from: vi.fn(),
  listAgentWorkItems: vi.fn(),
}))

vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: mocks.isAuthError }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/agent-work-items', () => ({
  getAgentWorkItem: vi.fn(), listAgentWorkItems: mocks.listAgentWorkItems, updateAgentWorkItemMetadata: vi.fn(),
}))
vi.mock('@/lib/social-topic-backlog', () => ({
  hasCurrentBrainSource: vi.fn(() => true),
  runSocialTopicBacklogDiscovery: vi.fn(),
  SocialTopicCoverageError: class SocialTopicCoverageError extends Error {},
}))

import { GET } from '@/app/api/admin/social-content/topic-backlog/route'

function request() {
  return { url: `http://localhost/api/admin/social-content/topic-backlog?facebook_teaching_evaluation=1&receipt_id=${receiptId}` } as never
}

function setHistory(table: keyof typeof state.history, present: boolean) {
  state.history[table] = present ? [{ id: `synthetic-${table}` }] : []
}

function installTransport() {
  mocks.from.mockImplementation((table: string) => ({
    select: vi.fn((fields: string) => {
      if (table === 'social_open_brain_projection') {
        return {
          eq: vi.fn(() => ({ single: vi.fn(async () => {
            state.activeProjectionIndex = Math.min(state.projectionReads++, state.projectionRows.length - 1)
            const rows = state.projectionRows[state.activeProjectionIndex] ?? []
            const row = rows[0]
            return row ? { data: { pins: { [row.receipt_id as string]: fingerprint(row) }, checked_at: fixedNow.toISOString() }, error: null } : { data: null, error: new Error('revoked') }
          }) })),
        }
      }
      if (table === 'social_topic_source_receipts') {
        return { in: vi.fn(async () => ({ data: state.projectionRows[state.activeProjectionIndex] ?? [], error: null })) }
      }
      return {
        or: vi.fn(() => ({ limit: vi.fn(async () => ({ data: state.history[table as keyof typeof state.history] ?? [], error: null })) })),
        contains: vi.fn(() => ({ limit: vi.fn(async () => ({ data: state.history.agent_work_items_source_receipts, error: null })) })),
      }
    }),
  }))
}

describe('Facebook teaching brief rehearsal entry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(fixedNow)
    state.projectionReads = 0
    state.activeProjectionIndex = 0
    state.history.social_content_calendar_items = []
    state.history.social_content_queue = []
    state.history.agent_work_items = []
    state.history.agent_work_items_source_receipts = []
    state.projectionRows = [[source as unknown as Record<string, unknown>]]
    mocks.verifyAdmin.mockResolvedValue({ user: { id: syntheticOwner }, isAdmin: true })
    mocks.isAuthError.mockReturnValue(false)
    mocks.listAgentWorkItems.mockResolvedValue([])
    installTransport()
  })

  afterEach(() => vi.useRealTimers())

  it('admits one isolated Unscored brief with continuity of source and artifact pins', async () => {
    const response = await GET(request())
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.evaluation.status).toBe('Unscored')
    expect(body.evaluation.brief).toMatchObject({ source_receipt_id: receiptId, source_artifact_sha256: artifactSha, topic_version: sourceSha })
    expect(body.evaluation.execution_enabled).toBe(false)
    expect(body.evaluation.approval_eligible).toBe(false)
    expect(body.evaluation.human_qa_eligible).toBe(false)
    expect(body.evaluation.production_handoff).toBe(false)
    expect(body.evaluation.review_handoff).toBe(false)
    expect(body.evaluation.brief).not.toHaveProperty('performance')
    expect(body.evaluation.brief).not.toHaveProperty('measured_outcome')
    expect(mocks.listAgentWorkItems).not.toHaveBeenCalled()
    expect(mocks.from).toHaveBeenCalledTimes(8)
  })

  it.each([
    ['calendar', 'social_content_calendar_items'],
    ['queue', 'social_content_queue'],
    ['work', 'agent_work_items'],
    ['work source_receipts', 'agent_work_items_source_receipts'],
  ] as const)('blocks a duplicate found in the %s history lookup', async (_label, table) => {
    setHistory(table, true)
    const response = await GET(request())
    const body = await response.json()
    expect(response.status).toBe(409)
    expect(body.evaluation.brief).toBeNull()
    expect(body.evaluation.authority_status).toBe('unverified_offline_input')
  })

  it('fails closed when the pinned source is revoked between the two reads', async () => {
    state.projectionRows = [[source as unknown as Record<string, unknown>], []]
    const response = await GET(request())
    const body = await response.json()
    expect(response.status).toBe(409)
    expect(body.evaluation.brief).toBeNull()
  })

  it('fails closed for an expired source projection even when the pin remains', async () => {
    const oldNow = new Date('2026-12-09T15:00:00.000Z')
    const oldSource = brainProjection({ ...approval, observed: '2026-12-08T14:00:00.000Z', approved: '2026-12-08T15:00:00.000Z' }, oldNow)
    state.projectionRows = [[oldSource as unknown as Record<string, unknown>]]
    const response = await GET(request())
    const body = await response.json()
    expect(response.status).toBe(409)
    expect(body.evaluation.brief).toBeNull()
    expect(body.evaluation.authority_status).toBe('unverified_offline_input')
  })
})
