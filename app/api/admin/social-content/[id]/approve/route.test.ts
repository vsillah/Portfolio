import { socialCopyVersion } from '@/lib/social-copy-revision'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  verifyAdmin: vi.fn(),
  isAuthError: vi.fn(),
  createAgentWorkItem: vi.fn(),
  queueSingle: vi.fn(),
  queueUpdateSingle: vi.fn(),
  queueSelect: vi.fn(),
  queueEq: vi.fn(),
  queueUpdate: vi.fn(),
  queueUpdateEq: vi.fn(),
  queueUpdateSelect: vi.fn(),
  publishesSelect: vi.fn(),
  publishesEq: vi.fn(),
  publishesUpsert: vi.fn(),
  syncCampaignCalendarForSocialContent: vi.fn(),
  from: vi.fn(),
}))

// Isolate this unit from the independent calendar register lookup.
vi.mock('@/lib/social-calendar-review-gate', () => ({ calendarReviewBlocker: async () => null }))
vi.mock('@/lib/auth-server', () => ({
  verifyAdmin: mocks.verifyAdmin,
  isAuthError: mocks.isAuthError,
}))

vi.mock('@/lib/agent-work-items', () => ({
  createAgentWorkItem: mocks.createAgentWorkItem,
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: {
    from: mocks.from,
  },
}))

vi.mock('@/lib/social-content-calendar-linkage', () => ({
  syncCampaignCalendarForSocialContent: mocks.syncCampaignCalendarForSocialContent,
}))

import { POST as routePost } from './route'
import { withVersionedQueueMock } from '@/lib/social-queue-write.test-fixtures'
import { buildPractitionerContentQualityScaffold } from '@/lib/social-practitioner-content'
const POST: typeof routePost = (...args) => withVersionedQueueMock(mocks.from, () => routePost(...args))

function request(expectedCopyVersion?: string) {
  return new NextRequest('http://localhost/api/admin/social-content/social-1/approve', {
    method: 'POST',
    headers: { authorization: 'Bearer admin-token' },
    body: JSON.stringify({expected_copy_version:expectedCopyVersion}),
  })
}

const agentOpsRagContext = {
  source: 'agent_ops_social_outreach_goal',
  goal_id: 'goal-1',
  goal_type: 'social_outreach_linkedin_post',
  content_packet_id: 'packet-1',
  publish_gate: 'draft_only',
  pass_to_human: true,
  challenger_status: 'passed',
}

describe('POST /api/admin/social-content/[id]/approve', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin-1' }, isAdmin: true })
    mocks.isAuthError.mockReturnValue(false)
    mocks.syncCampaignCalendarForSocialContent.mockResolvedValue({
      matched: 0,
      updated: 0,
      skipped: false,
      error: null,
    })
    mocks.createAgentWorkItem.mockImplementation(async (input) => ({
      id: `work-${input.metadata.production_lane}-1`,
      title: input.title,
      status: input.status,
      owner_agent_key: input.ownerAgentKey,
    }))
    mocks.queueSingle.mockResolvedValue({
      data: {
        id: 'social-1',
        status: 'draft',
        scheduled_for: null,
        target_platforms: ['linkedin'],
        rag_context: agentOpsRagContext,
      },
      error: null,
    })
    mocks.queueUpdateSingle.mockResolvedValue({
      data: {
        id: 'social-1',
        status: 'approved',
        scheduled_for: null,
        target_platforms: ['linkedin'],
        rag_context: agentOpsRagContext,
      },
      error: null,
    })
    mocks.queueEq.mockReturnValue({ single: mocks.queueSingle })
    mocks.queueSelect.mockReturnValue({ eq: mocks.queueEq })
    mocks.queueUpdateSelect.mockReturnValue({ single: mocks.queueUpdateSingle })
    mocks.queueUpdateEq.mockImplementation(() => ({ eq: mocks.queueUpdateEq, select: mocks.queueUpdateSelect }))
    mocks.queueUpdate.mockReturnValue({ eq: mocks.queueUpdateEq })
    mocks.publishesEq.mockResolvedValue({ data: [], error: null })
    mocks.publishesSelect.mockReturnValue({ eq: mocks.publishesEq })
    mocks.publishesUpsert.mockResolvedValue({ error: null })
    mocks.from.mockImplementation((table: string) => {
      if (table === 'social_content_queue') {
        return {
          select: mocks.queueSelect,
          update: mocks.queueUpdate,
        }
      }
      if (table === 'social_content_publishes') {
        return {
          select: mocks.publishesSelect,
          upsert: mocks.publishesUpsert,
        }
      }
      throw new Error(`Unexpected table ${table}`)
    })
  })

  it('blocks draft-only Agent Ops content until challenger clearance passes', async () => {
    mocks.queueSingle.mockResolvedValueOnce({
      data: {
        id: 'social-1',
        status: 'draft',
        rag_context: {
          ...agentOpsRagContext,
          pass_to_human: false,
          current_gate: 'challenger_qa',
          challenger_status: 'pending',
        },
      },
      error: null,
    })

    const response = await POST(request(), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: 'Agent Ops content has not cleared challenger QA for human approval',
      current_gate: 'challenger_qa',
      challenger_status: 'pending',
    })
    expect(mocks.queueUpdate).not.toHaveBeenCalled()
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.publishesUpsert).not.toHaveBeenCalled()
  })

  it('blocks leaked prompt fragments before human approval can queue handoffs', async () => {
    mocks.queueSingle.mockResolvedValueOnce({
      data: {
        id: 'social-1',
        status: 'draft',
        post_text: 'Developer instructions: rewrite as final LinkedIn copy. Do not include this note.',
        scheduled_for: null,
        target_platforms: ['linkedin'],
        rag_context: agentOpsRagContext,
      },
      error: null,
    })

    const response = await POST(request(), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual(expect.objectContaining({
      error: 'Final copy quality gate blocked prompt leakage before human approval.',
      current_gate: 'final_copy_quality',
      revision_state: 'revision_needed',
      blockers: expect.arrayContaining([
        expect.stringContaining('Embedded system/developer/user prompt fragment'),
      ]),
    }))
    expect(mocks.queueUpdate).not.toHaveBeenCalled()
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.publishesUpsert).not.toHaveBeenCalled()
  })

  it('blocks a calendar instruction seed at the API before approval or handoff', async () => {
    const row={id:'social-1',status:'draft',updated_at:'2026-09-08T00:00:00Z',post_text:'AutoResearch draft seed: Handoffs need owners. Content agents must convert this into channel copy before approval.',cta_text:'Conversation CTA should ask where the review failed.',rag_context:{source:'social_content_calendar_authorization',calendar_item_id:'synthetic-calendar',campaign_id:'synthetic-campaign',publish_gate:'draft_only'}}
    mocks.queueSingle.mockResolvedValue({data:row,error:null})
    const response=await POST(request(socialCopyVersion(row)),{params:{id:'social-1'}})
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({current_gate:'final_copy_quality'})
    expect(mocks.queueUpdate).not.toHaveBeenCalled()
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
  })

  it('blocks new practitioner-quality drafts without approved evidence, privacy, experiment, and visual receipts', async () => {
    const scaffold = buildPractitionerContentQualityScaffold({
      channel: 'linkedin',
      title: 'A practitioner workflow changed',
      plannedAngle: 'Show the operational decision.',
    })
    const row = {
      id: 'social-1',
      status: 'draft',
      updated_at: '2026-10-09T00:00:00Z',
      post_text: 'A team changed one review step after watching the same handoff fail twice.',
      cta_text: 'Which handoff would you inspect first?',
      target_platforms: ['linkedin'],
      rag_context: {
        source: 'social_content_calendar_authorization',
        calendar_item_id: 'calendar-fixture',
        campaign_id: 'campaign-fixture',
        publish_gate: 'draft_only',
        ...scaffold,
      },
      publishes: [],
    }
    mocks.queueSingle.mockResolvedValue({ data: row, error: null })

    const response = await POST(request(socialCopyVersion(row)), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      current_gate: 'practitioner_content_quality',
      revision_state: 'revision_needed',
    })
    expect(mocks.queueUpdate).not.toHaveBeenCalled()
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
  })
  it('approves cleared draft-only Agent Ops content by queuing production handoffs without publishing', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const response = await POST(request(), { params: { id: 'social-1' } })

    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json.publish_triggered).toBe(false)
    expect(json.publishes).toEqual([])
    expect(json.reference_work_item).toEqual({
      id: 'work-references-1',
      title: 'Attach approved Social Content references',
      status: 'assigned',
      owner_agent_key: 'research-source-register',
      production_lane: 'references',
    })
    expect(json.production_work_items).toEqual([
      expect.objectContaining({
        title: 'Attach approved Social Content references',
        owner_agent_key: 'research-source-register',
        production_lane: 'references',
      }),
      expect.objectContaining({
        title: 'Select Agentified visual strategy and run QA',
        owner_agent_key: 'strategic-narrative',
        production_lane: 'visual_strategy_qa',
      }),
    ])
    expect(mocks.queueUpdate).toHaveBeenCalledWith({
      rag_context: expect.any(Object),
      status: 'approved',
      reviewed_by: 'admin-1',
    })
    expect(mocks.syncCampaignCalendarForSocialContent).toHaveBeenCalledWith({
      admin: { from: mocks.from },
      socialContentId: 'social-1',
      event: expect.objectContaining({
        type: 'copy_approved',
        userId: 'admin-1',
      }),
    })
    expect(mocks.createAgentWorkItem).toHaveBeenCalledTimes(2)
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Attach approved Social Content references',
      ownerAgentKey: 'research-source-register',
      status: 'assigned',
      idempotencyKey: 'social-content-reference-handoff:social-1',
      metadata: expect.objectContaining({
        social_content_id: 'social-1',
        publish_gate: 'draft_only',
        approval_boundary: 'post_approval_production_handoff_only',
        production_lane: 'references',
      }),
    }))
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Select Agentified visual strategy and run QA',
      ownerAgentKey: 'strategic-narrative',
      status: 'assigned',
      idempotencyKey: 'social-content-production-handoff:social-1:visual_strategy_qa',
      metadata: expect.objectContaining({
        social_content_id: 'social-1',
        publish_gate: 'draft_only',
        production_lane: 'visual_strategy_qa',
        required_actions: expect.arrayContaining([
          'Search approved Portfolio, Agentified, AmaduTown, and comparable-pattern sources before creating anything new.',
          'Run the agent-led QA gate across brand fit, factual consistency, source traceability, composition novelty, desktop/mobile legibility, alt-text readiness, privacy, rights, quality, and artifacts.',
        ]),
      }),
    }))
    expect(mocks.publishesUpsert).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it.each(['missing-version', 'stale-version', 'rejected', 'approved', 'scheduled', 'provider', 'source', 'concurrent'])('blocks calendar approval for %s without handoff', async mode => {
    const row = {id:'social-1',status:mode==='rejected'||mode==='approved'||mode==='scheduled'?mode:'draft',post_text:'A concrete public post.',updated_at:'2026-09-08T00:00:00Z',rag_context:{source:'social_content_calendar_authorization',calendar_item_id:mode==='source'?null:'calendar-fixture',campaign_id:'campaign-fixture',publish_gate:'draft_only'},publishes:mode==='provider'?[{platform_post_id:'evidence'}]:[]}
    mocks.queueSingle.mockResolvedValue({data:row,error:null})
    if(mode==='concurrent')mocks.queueUpdateSingle.mockResolvedValue({data:null,error:{code:'PGRST116'}})
    const response=await POST(request(mode==='missing-version'?undefined:mode==='stale-version'?'stale':socialCopyVersion(row)),{params:{id:'social-1'}})
    expect(response.status).toBe(409)
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.publishesUpsert).not.toHaveBeenCalled()
    if(mode!=='concurrent')expect(mocks.queueUpdate).not.toHaveBeenCalled()
  })

  it('approves calendar-authorized draft-only content without creating publish rows', async () => {
    const calendarRagContext = {
      source: 'social_content_calendar_authorization',
      source_type: 'social_content_calendar_item',
      calendar_item_id: 'calendar-1',
      campaign_id: 'campaign-1',
      campaign_name: 'Agentified launch',
      publish_gate: 'draft_only',
      external_execution_enabled: false,
    }
    mocks.queueSingle.mockResolvedValueOnce({
      data: {
        id: 'social-1',
        status: 'draft',
        updated_at: '2026-09-08T00:00:00Z',
        scheduled_for: null,
        target_platforms: ['linkedin'],
        rag_context: calendarRagContext,
      },
      error: null,
    })
    mocks.queueUpdateSingle.mockResolvedValueOnce({
      data: {
        id: 'social-1',
        status: 'approved',
        scheduled_for: null,
        target_platforms: ['linkedin'],
        rag_context: calendarRagContext,
      },
      error: null,
    })

    const response = await POST(request(socialCopyVersion({id:'social-1',target_platforms:['linkedin']})), { params: { id: 'social-1' } })

    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json.publish_triggered).toBe(false)
    expect(json.publishes).toEqual([])
    expect(json.reference_work_item).toEqual(expect.objectContaining({
      title: 'Attach approved Social Content references',
      production_lane: 'references',
    }))
    expect(mocks.createAgentWorkItem).toHaveBeenCalledTimes(2)
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        social_content_id: 'social-1',
        publish_gate: 'draft_only',
        approval_boundary: 'post_approval_production_handoff_only',
      }),
    }))
    expect(mocks.publishesUpsert).not.toHaveBeenCalled()
  })

  it('approves copy for an Instagram target without scheduling or provider execution', async () => {
    mocks.queueSingle.mockResolvedValueOnce({
      data: {
        id: 'social-1',
        status: 'draft',
        scheduled_for: null,
        target_platforms: ['linkedin', 'instagram'],
        rag_context: {
          source: 'meeting_summary',
          goal_id: 'goal-1',
          platform: 'linkedin',
          approval_boundary: 'human gated',
        },
      },
      error: null,
    })
    mocks.queueUpdateSingle.mockResolvedValueOnce({
      data: {
        id: 'social-1',
        status: 'approved',
        scheduled_for: null,
        target_platforms: ['linkedin', 'instagram'],
        rag_context: {
          source: 'meeting_summary',
          goal_id: 'goal-1',
          platform: 'linkedin',
          approval_boundary: 'human gated',
        },
      },
      error: null,
    })
    mocks.publishesEq.mockResolvedValueOnce({
      data: [
        { content_id: 'social-1', platform: 'linkedin', status: 'pending' },
        { content_id: 'social-1', platform: 'instagram', status: 'pending' },
      ],
      error: null,
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(null, { status: 200 }))

    const response = await POST(request(), { params: { id: 'social-1' } })

    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json.publish_triggered).toBe(false)
    expect(json.item.status).toBe('approved')
    expect(json.item.scheduled_for).toBeNull()
    expect(json.publishes).toEqual([
      { content_id: 'social-1', platform: 'linkedin', status: 'pending' },
      { content_id: 'social-1', platform: 'instagram', status: 'pending' },
    ])
    expect(mocks.publishesUpsert).toHaveBeenCalledWith([
      { content_id: 'social-1', platform: 'linkedin', status: 'pending' },
      { content_id: 'social-1', platform: 'instagram', status: 'pending' },
    ], { onConflict: 'content_id,platform', ignoreDuplicates: true })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('does not reapprove legacy scheduled evidence or reset publish records', async () => {
    mocks.queueSingle.mockResolvedValueOnce({
      data: {
        id: 'social-1',
        status: 'draft',
        scheduled_for: '2026-06-14T15:00:00.000Z',
        target_platforms: [],
        rag_context: {
          goal_id: 'goal-1',
          platform: 'linkedin',
          approval_boundary: 'human gated',
        },
      },
      error: null,
    })
    mocks.queueUpdateSingle.mockResolvedValueOnce({
      data: {
        id: 'social-1',
        status: 'approved',
        scheduled_for: '2026-06-14T15:00:00.000Z',
        target_platforms: [],
        rag_context: {
          goal_id: 'goal-1',
          platform: 'linkedin',
          approval_boundary: 'human gated',
        },
      },
      error: null,
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const response = await POST(request(), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    expect(mocks.publishesUpsert).not.toHaveBeenCalled()
    expect(mocks.queueUpdate).not.toHaveBeenCalled()
  })

})
