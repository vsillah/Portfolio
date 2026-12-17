import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { brainProjection, SOCIAL_SCOPE } from '@/lib/social-open-brain'
import { productionReference, REVIEW_REQUIRED, validateCalendarReviews } from '@/lib/social-calendar-five-reviews'

const mocks = vi.hoisted(() => ({
  verifyAdmin: vi.fn(),
  isAuthError: vi.fn(),
  from: vi.fn(),
  selectLimit: vi.fn(),
  projectionSelectSingle: vi.fn(),
  updateSingle: vi.fn(),
  getAgentWorkItem: vi.fn(),
  listAgentWorkItems: vi.fn(),
  updateAgentWorkItemMetadata: vi.fn(),
  runSocialTopicBacklogDiscovery: vi.fn(),
  currentBrainReceipts: vi.fn(),
}))

vi.mock('@/lib/auth-server', () => ({
  verifyAdmin: mocks.verifyAdmin,
  isAuthError: mocks.isAuthError,
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: {
    from: mocks.from,
  },
}))

vi.mock('@/lib/social-open-brain', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/social-open-brain')>(),
  currentBrainReceipts: mocks.currentBrainReceipts,
}))
vi.mock('@/lib/social-topic-backlog', () => ({
  hasCurrentBrainSource: () => true,
  runSocialTopicBacklogDiscovery: mocks.runSocialTopicBacklogDiscovery,
}))

vi.mock('@/lib/agent-work-items', () => ({
  getAgentWorkItem: mocks.getAgentWorkItem,
  listAgentWorkItems: mocks.listAgentWorkItems,
  updateAgentWorkItemMetadata: mocks.updateAgentWorkItemMetadata,
}))

import { GET, PATCH, POST } from './route'

const centralWorkItem = {
  id: 'work-topic-1',
  title: 'Approval gates create trust',
  objective: 'Make the case for governed AI work.',
  status: 'proposed',
  priority: 'high',
  owner_agent_key: 'chief-of-staff',
  owner_runtime: 'codex',
  source_type: 'social_topic_trigger',
  source_id: 'approval-gates-create-trust',
  source_label: 'Shaka topic trigger',
  source_run_id: null,
  active_run_id: null,
  parent_work_item_id: null,
  branch_name: null,
  worktree_path: null,
  pr_number: null,
  pr_url: null,
  expected_files: [],
  touched_files: [],
  overlap_group: null,
  dependency_ids: [],
  blocker_summary: null,
  validation_summary: null,
  approval_id: null,
  metadata: {
    social_topic_trigger: true,
    source_receipts: [{ receipt_id: 'receipt-1', approval_status: 'approved' }],
    coverage_report: { status: 'ready', blockers: [] },
    channel_lanes: {
      linkedin: {
        status: 'not_started',
        label: 'LinkedIn',
        required_inputs: ['post text'],
      },
    },
    insight: {
      title: 'Approval gates create trust',
      triggering_event: 'A recent shipped feature made approval visible.',
      why_vambah_can_speak: 'Vambah shipped the feature.',
    },
  },
  idempotency_key: 'social-topic-trigger:approval-gates-create-trust',
  created_at: '2026-06-22T12:00:00.000Z',
  updated_at: '2026-06-22T12:00:00.000Z',
  completed_at: null,
}

describe('/api/admin/social-content/topic-backlog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin-1' }, isAdmin: true })
    mocks.isAuthError.mockReturnValue(false)
    mocks.currentBrainReceipts.mockResolvedValue([])
    mocks.selectLimit.mockResolvedValue({
      data: [
        {
          id: 'topic-1',
          title: 'Approval gates create trust',
          status: 'available',
        },
      ],
      error: null,
    })
    mocks.updateSingle.mockResolvedValue({
      data: {
        id: 'topic-1',
        status: 'selected',
        selected_for_content_id: 'social-1',
      },
      error: null,
    })
    mocks.projectionSelectSingle.mockResolvedValue({
      data: {
        id: 'topic-1',
        metadata: {
          source_receipts: [{ receipt_id: 'receipt-1', approval_status: 'approved' }],
          coverage_report: { status: 'ready', blockers: [] },
        },
      },
      error: null,
    })
    mocks.runSocialTopicBacklogDiscovery.mockResolvedValue({
      backlogItems: [{ id: 'topic-1' }],
      sourceCounts: { meeting: 1 },
      coverageReport: { status: 'ready', products: [] },
      packet: { candidates: [{ id: 'topic-1' }] },
    })
    mocks.listAgentWorkItems.mockResolvedValue([centralWorkItem])
    mocks.getAgentWorkItem.mockResolvedValue(centralWorkItem)
    mocks.updateAgentWorkItemMetadata.mockResolvedValue({
      ...centralWorkItem,
      metadata: {
        ...centralWorkItem.metadata,
        channel_lanes: {
          linkedin: {
            status: 'selected',
            label: 'LinkedIn',
            selected_for_content_id: 'social-1',
            required_inputs: ['post text'],
          },
        },
      },
    })
    mocks.from.mockReturnValue({
      select: vi.fn(() => ({
        or: vi.fn(() => ({ limit: vi.fn(async () => ({ data: [], error: null })) })),
        contains: vi.fn(() => ({ limit: vi.fn(async () => ({ data: [], error: null })) })),
        eq: vi.fn(() => ({
          single: mocks.projectionSelectSingle,
          order: vi.fn(() => ({
            limit: mocks.selectLimit,
          })),
        })),
      })),
      update: vi.fn(() => ({
        eq: vi.fn(() => ({
          select: vi.fn(() => ({
            single: mocks.updateSingle,
          })),
        })),
      })),
    })
  })

  it('lists available Shaka topic backlog entries', async () => {
    const response = await GET(new NextRequest('http://localhost/api/admin/social-content/topic-backlog'))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      source: 'agent_work_items',
      items: [
        {
          id: 'work-topic-1',
          title: 'Approval gates create trust',
          status: 'available',
        },
      ],
    })
    expect(mocks.listAgentWorkItems).toHaveBeenCalledWith(expect.objectContaining({
      sourceType: 'social_topic_trigger',
    }))
  })

  it('requires admin auth before listing entries', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Authentication required', status: 401 })
    mocks.isAuthError.mockReturnValue(true)

    const response = await GET(new NextRequest('http://localhost/api/admin/social-content/topic-backlog'))

    expect(response.status).toBe(401)
    expect(mocks.listAgentWorkItems).not.toHaveBeenCalled()
  })

  describe('unscored Facebook teaching evaluation', () => {
    const owner = '00000000-0000-4000-8000-000000000070'
    const now = new Date()
    const stamp = new Date(now.getTime() - 60_000).toISOString()
    const source = brainProjection({
      label: 'Workshop planning notes', summary: 'The approved checklist identifies a workshop topic.',
      product: 'portfolio', approver: owner, scope: SOCIAL_SCOPE, observed: stamp, approved: stamp,
      source_sha256: 'a'.repeat(64), decision_sha256: 'b'.repeat(64), artifact_sha256: 'c'.repeat(64),
    }, now)
    const request = (params = 'receipt_id=' + source.receipt_id) => GET(new NextRequest(
      'http://localhost/api/admin/social-content/topic-backlog?facebook_teaching_evaluation=1&' + params,
    ))

    beforeEach(() => {
      mocks.verifyAdmin.mockResolvedValue({ user: { id: owner }, isAdmin: true })
      mocks.currentBrainReceipts.mockResolvedValue([source])
    })

    it('rechecks the real projection shape and withholds scored and five-review handoffs', async () => {
      const response = await request()
      const body = await response.json()
      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(body.external_execution).toBe(false)
      expect(body.evaluation).toMatchObject({
        status: 'Unscored', evaluation_only: true, authority_status: 'verified_current_brain_receipt',
        execution_enabled: false, approval_eligible: false, human_qa_eligible: false,
        production_handoff: false, review_handoff: false,
        brief: { source_receipt_id: source.receipt_id, approved_summary: source.approved_summary },
      })
      expect(JSON.stringify(body)).not.toContain(owner)
      for (const input of [body, body.evaluation, body.evaluation.brief]) {
        expect(productionReference.safeParse(input).success).toBe(false)
        expect(validateCalendarReviews({}, {}, input, now)).toBe(REVIEW_REQUIRED)
      }
      expect(mocks.listAgentWorkItems).not.toHaveBeenCalled()
      expect(mocks.currentBrainReceipts).toHaveBeenCalledTimes(2)
    })

    it.each(['receipt_id=malformed', 'receipt_id=', 'receipt_id=' + source.receipt_id + '&receipt_id=another',
      'receipt_id=' + source.receipt_id + '&facebook_teaching_evaluation=1', 'receipt_id=' + source.receipt_id + '&owner_id=other',
    ])('rejects malformed or ambiguous input before lookup (%#)', async params => {
      expect((await request(params)).status).toBe(400)
      expect(mocks.currentBrainReceipts).not.toHaveBeenCalled()
      expect(mocks.from).not.toHaveBeenCalled()
    })

    it('blocks an unknown but well-formed receipt before inspecting history', async () => {
      expect((await request('receipt_id=coverage:' + '2'.repeat(32))).status).toBe(409)
      expect(mocks.from).not.toHaveBeenCalled()
    })

    it.each([
      [], [{ ...source, approved_by: 'other' }], [{ ...source, privacy_classification: 'client_safe_summary' }],
      [source, { ...source, receipt_id: 'coverage:' + '2'.repeat(32), source_id: 'other' }],
    ].map(rows => ({ rows })))('blocks revoked, swapped, private or ambiguous pins (%#)', async ({ rows }) => {
      mocks.currentBrainReceipts.mockResolvedValueOnce([source]).mockResolvedValueOnce(rows)
      const response = await request()
      expect(response.status).toBe(409)
      expect(await response.text()).not.toContain(source.approved_summary)
    })

    it.each(['calendar', 'queue', 'work', 'work array', 'lookup error'])('blocks any existing match or failed read (%s)', async kind => {
      let i = 0
      const failAt = ['calendar', 'queue', 'work', 'work array', 'lookup error'].indexOf(kind) % 4
      const lookup = () => ({ limit: async () => i++ !== failAt ? { data: [], error: null }
        : kind === 'lookup error' ? { data: null, error: { message: 'private sentinel' } }
          : { data: [{ id: 'existing' }], error: null } })
      const select = vi.fn(() => ({ or: lookup, contains: lookup }))
      mocks.from.mockReturnValue({ select })
      const response = await request()
      expect(response.status).toBe(409)
      expect(select.mock.calls).toEqual([['id'], ['id'], ['id'], ['id']])
      const body = await response.json()
      expect(body.evaluation.brief).toBeNull()
      expect(JSON.stringify(body)).not.toContain('private sentinel')
    })
  })

  it('runs a manual backlog refresh without publish side effects', async () => {
    const response = await POST(new NextRequest('http://localhost/api/admin/social-content/topic-backlog', {
      method: 'POST',
    }))

    expect(response.status).toBe(200)
    expect(mocks.runSocialTopicBacklogDiscovery).toHaveBeenCalledWith({
      actorId: 'admin-1',
      triggerSource: 'manual_admin_social_topic_backlog',
    })
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      candidate_count: 1,
      side_effects: {
        provider_generation: false,
        publish: false,
        schedule: false,
        external_post: false,
      },
    })
  })

  it('marks a backlog topic selected for a Social Content draft', async () => {
    const response = await PATCH(new NextRequest('http://localhost/api/admin/social-content/topic-backlog', {
      method: 'PATCH',
      body: JSON.stringify({
        id: 'work-topic-1',
        content_id: 'social-1',
        status: 'selected',
      }),
    }))

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      source: 'agent_work_items',
      item: {
        id: 'work-topic-1',
        status: 'selected',
      },
    })
    expect(mocks.updateAgentWorkItemMetadata).toHaveBeenCalledWith(expect.objectContaining({
      id: 'work-topic-1',
      metadata: expect.objectContaining({
        selected_for_social_content_id: 'social-1',
      }),
    }))
  })

  it('blocks selection when source receipts or required product coverage are missing', async () => {
    mocks.getAgentWorkItem.mockResolvedValueOnce({
      ...centralWorkItem,
      metadata: {
        ...centralWorkItem.metadata,
        source_receipts: [],
        coverage_report: {
          status: 'blocked',
          blockers: ['[product_coverage_receipt_missing:agentified] Approve an Agentified summary.'],
        },
      },
    })

    const response = await PATCH(new NextRequest('http://localhost/api/admin/social-content/topic-backlog', {
      method: 'PATCH',
      body: JSON.stringify({ id: 'work-topic-1', content_id: 'social-1', status: 'selected' }),
    }))

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringContaining('approved source receipts'),
      blockers: [expect.stringContaining('agentified')],
    })
    expect(mocks.updateAgentWorkItemMetadata).not.toHaveBeenCalled()
  })

  it('also blocks the legacy projection fallback when receipt evidence is missing', async () => {
    mocks.getAgentWorkItem.mockResolvedValueOnce(null)
    mocks.projectionSelectSingle.mockResolvedValueOnce({
      data: {
        id: 'topic-1',
        metadata: {
          source_receipts: [],
          coverage_report: {
            status: 'blocked',
            blockers: ['[approved_source_receipts_missing] Approve one sanitized source summary.'],
          },
        },
      },
      error: null,
    })

    const response = await PATCH(new NextRequest('http://localhost/api/admin/social-content/topic-backlog', {
      method: 'PATCH',
      body: JSON.stringify({ id: 'topic-1', content_id: 'social-1', status: 'selected' }),
    }))

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toMatchObject({
      blockers: [expect.stringContaining('approved_source_receipts_missing')],
    })
    expect(mocks.updateSingle).not.toHaveBeenCalled()
  })
})
