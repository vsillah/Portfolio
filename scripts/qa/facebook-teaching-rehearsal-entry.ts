// Vitest-only in-memory transport for the real protected topic backlog GET.
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { brainProjection, SOCIAL_SCOPE } from '@/lib/social-open-brain'
import { fingerprint, sha256 } from '@/lib/social-calendar-five-reviews'
import type { FacebookTeachingEvaluation } from '@/lib/social-facebook-teaching-evaluation'
import { GET } from '@/app/api/admin/social-content/topic-backlog/route'

export const now = new Date('2026-12-17T15:00:00.000Z')
export const owner = '00000000-0000-4000-8000-000000000001'
const approval = {
  product: 'practice_notebook', scope: SOCIAL_SCOPE, label: 'Practice notebook',
  summary: 'The notebook lists the sources for a draft. The owner chooses whether to publish it.',
  source_sha256: sha256('practice source'), artifact_sha256: sha256('practice artifact'),
  decision_sha256: sha256('practice decision'), approver: owner,
  observed: '2026-12-16T11:00:00.000Z', approved: '2026-12-16T12:00:00.000Z',
} as const
export const source = brainProjection(approval, now)
const receiptId = source.receipt_id
type History = 'social_content_calendar_items' | 'social_content_queue' | 'agent_work_items' | 'agent_work_items_source_receipts'
export const state = {
  reads: 0,
  revokeAfter: Infinity,
  duplicate: null as History | null,
  history: new Map<History, unknown>(),
  actor: owner,
}

const mocks = vi.hoisted(() => ({
  verifyAdmin: vi.fn(),
  isAuthError: vi.fn(),
  from: vi.fn(),
  unrelatedOperation: vi.fn(),
}))

vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: mocks.isAuthError }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/agent-work-items', () => ({
  getAgentWorkItem: mocks.unrelatedOperation,
  listAgentWorkItems: mocks.unrelatedOperation,
  updateAgentWorkItemMetadata: mocks.unrelatedOperation,
}))
vi.mock('@/lib/social-topic-backlog', () => ({
  hasCurrentBrainSource: mocks.unrelatedOperation,
  runSocialTopicBacklogDiscovery: mocks.unrelatedOperation,
  SocialTopicCoverageError: class SocialTopicCoverageError extends Error {},
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  state.reads = 0
  state.revokeAfter = Infinity
  state.duplicate = null
  state.history.clear()
  state.actor = owner
  mocks.verifyAdmin.mockImplementation(async () => ({ user: { id: state.actor }, isAdmin: true }))
  mocks.isAuthError.mockReturnValue(false)
  // Expose only the read operations used by currentBrainReceipts and the four duplicate checks.
  mocks.from.mockImplementation((table: string) => ({
    select(fields: string) {
      if (table === 'social_open_brain_projection' && fields === 'pins,checked_at') {
        return { eq: (key: string, scope: string) => ({ single: async () => {
          if (key !== 'scope' || scope !== SOCIAL_SCOPE) throw Error('Unknown scope')
          const pins = ++state.reads <= state.revokeAfter ? { [receiptId]: fingerprint(source) } : {}
          return { data: { pins, checked_at: new Date().toISOString() }, error: null }
        } }) }
      }
      if (table === 'social_topic_source_receipts' && fields === '*') {
        return { in: async (field: string, ids: string[]) => {
          if (field !== 'receipt_id' || ids.length !== 1 || ids[0] !== receiptId) throw Error('Wrong pin')
          return { data: [source], error: null }
        } }
      }
      if (fields !== 'id' || !['social_content_calendar_items', 'social_content_queue', 'agent_work_items'].includes(table))
        throw Error('Unexpected history read')
      const lookup = (key: History, predicate: unknown) => ({ limit: async (limit: number) => {
        if (limit !== 1) throw Error('Unbounded history read')
        state.history.set(key, predicate)
        return { data: state.duplicate === key ? [{ id: 'synthetic-history' }] : [], error: null }
      } })
      return {
        or: (filter: string) => lookup(table as History, filter.split(',')),
        contains: (column: string, value: unknown) => {
          if (table !== 'agent_work_items' || column !== 'metadata') throw Error('Wrong history binding')
          return lookup('agent_work_items_source_receipts', value)
        },
      }
    },
  }))
})

afterEach(() => {
  vi.useRealTimers()
  expect(mocks.unrelatedOperation).not.toHaveBeenCalled()
})

export async function readBrief(at: Date = now): Promise<FacebookTeachingEvaluation> {
  vi.setSystemTime(at)
  const url = new URL('https://rehearsal.invalid/api/admin/social-content/topic-backlog')
  url.searchParams.set('facebook_teaching_evaluation', '1')
  url.searchParams.set('receipt_id', receiptId)
  const response = await GET(new NextRequest(url))
  const body = await response.json()
  expect(mocks.verifyAdmin).toHaveBeenCalledWith(expect.objectContaining({ method: 'GET', url: url.toString() }))
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(body.external_execution).toBe(false)
  expect(body.side_effects).toEqual({ provider_generation: false, upload: false, schedule: false, publish: false, external_post: false })
  expect(response.status).toBe(body.evaluation.brief ? 200 : 409)
  return body.evaluation
}
