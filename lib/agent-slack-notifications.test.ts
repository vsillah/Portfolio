import { createClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  listAgentWorkItems: vi.fn(),
  buildAgentMissionControlSnapshot: vi.fn(),
  startAgentRun: vi.fn(),
  recordAgentEvent: vi.fn(),
  endAgentRun: vi.fn(),
  update: vi.fn(),
  getCampaignReviewBacklog: vi.fn(),
}))

// Isolate this unit from the independent calendar register lookup.
vi.mock('@/lib/social-calendar-review-gate', () => ({ calendarReviewBlocker: async () => null, workReviewAllowed: async () => true }))
vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: { from: mocks.from },
}))

vi.mock('@/lib/agent-work-items', () => ({
  listAgentWorkItems: mocks.listAgentWorkItems,
}))

vi.mock('@/lib/agent-mission-control', () => ({
  buildAgentMissionControlSnapshot: mocks.buildAgentMissionControlSnapshot,
}))

vi.mock('@/lib/agent-run', () => ({
  startAgentRun: mocks.startAgentRun,
  recordAgentEvent: mocks.recordAgentEvent,
  endAgentRun: mocks.endAgentRun,
}))
vi.mock('@/lib/campaign-review-backlog', () => ({ getCampaignReviewBacklog: mocks.getCampaignReviewBacklog }))

import { buildAgentSlackNotificationPayload, sendAgentSlackNotification } from '@/lib/agent-slack-notifications'
import { EVIDENCE_REPAIR_CANARY } from '@/lib/evidence-repair-canary'

const ORIGINAL_ENV = process.env

function queryResult(result: unknown, promiseMethods: Array<'select' | 'in' | 'limit' | 'maybeSingle'> = ['limit', 'maybeSingle']) {
  const query: Record<string, unknown> = {
    select: vi.fn(() => (promiseMethods.includes('select') ? Promise.resolve(result) : query)),
    eq: vi.fn(() => query),
    not: vi.fn(() => query),
    gte: vi.fn(() => query),
    lte: vi.fn(() => query),
    in: vi.fn(() => (promiseMethods.includes('in') ? Promise.resolve(result) : query)),
    order: vi.fn(() => query),
    limit: vi.fn(() => (promiseMethods.includes('limit') ? Promise.resolve(result) : query)),
    maybeSingle: vi.fn(() => (promiseMethods.includes('maybeSingle') ? Promise.resolve(result) : query)),
  }
  return query
}

type DeliveryRow = { id: string; status: string; metadata: Record<string, unknown>; outcome: Record<string, unknown>; idempotency_key?: string }
function statefulDelivery(initial: Partial<DeliveryRow> | null = null, failReceipt = false, calendar: Record<string, unknown> | null = null) {
  let row: DeliveryRow | null = initial ? { id: 'run-1', status: 'queued', metadata: {}, outcome: {}, ...initial } : null
  mocks.startAgentRun.mockImplementation(async (input) => {
    row ??= { id: 'run-1', status: input.status, metadata: input.metadata, outcome: {}, idempotency_key: input.idempotencyKey }
    return { id: row.id }
  })
  mocks.from.mockImplementation((table) => {
    if (table === 'social_content_calendar_items' && calendar) return queryResult({ data: calendar, error: null }, ['maybeSingle'])
    let patch: Partial<DeliveryRow> | null = null
    const predicates: Array<(row: DeliveryRow) => boolean> = []
    const query = {
      select: () => query,
      update: (value: Partial<DeliveryRow>) => { patch = value; return query },
      eq: (key: string, value: unknown) => {
        if (key === 'idempotency_key') predicates.push((r) => !r.idempotency_key || r.idempotency_key === value)
        if (key === 'status') predicates.push((r) => r.status === value)
        if (key === 'metadata->>delivery_claim_token') predicates.push((r) => r.metadata.delivery_claim_token === value)
        return query
      },
      in: (_key: string, values: string[]) => { predicates.push((r) => values.includes(r.status)); return query },
      or: (expression: string) => {
        expect(expression).toBe('and(or(outcome->>sent.is.null,outcome->>sent.eq.false),or(outcome->>uncertain.is.null,outcome->>uncertain.eq.false))')
        predicates.push((r) => r.outcome.uncertain !== true && r.outcome.sent !== true)
        return query
      },
      maybeSingle: async () => {
        if (!row || !predicates.every((predicate) => predicate(row!))) return { data: null, error: null }
        if (patch?.outcome?.sent === true && failReceipt) return { data: null, error: { message: 'receipt write failed' } }
        if (patch) row = { ...row, ...patch }
        return { data: structuredClone(row), error: null }
      },
    }
    return query
  })
  return { row: () => row }
}

describe('Agent Ops Slack notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...ORIGINAL_ENV, NEXT_PUBLIC_APP_ENV: 'production', APP_ENV: 'production', VERCEL_ENV: 'production', NEXT_PUBLIC_BASE_URL: 'https://amadutown.com', SLACK_AGENT_OPS_NOTIFICATIONS_ENABLED: 'true', SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED: 'true', SLACK_BOT_TOKEN: 'xoxb-test', SLACK_AGENT_OPS_CHANNEL_ID: 'CAGENTOPS' }
    const deliveryQuery: Record<string, unknown> = { select: vi.fn(() => deliveryQuery), eq: vi.fn(() => deliveryQuery), in: vi.fn(() => deliveryQuery), or: vi.fn(() => deliveryQuery), maybeSingle: vi.fn(async () => ({ data: { id: 'run-1' }, error: null })) }
    mocks.update.mockReturnValue(deliveryQuery)
    mocks.from.mockReturnValue({ ...queryResult({ data: null, error: null }), update: mocks.update })
    mocks.startAgentRun.mockResolvedValue({ id: 'run-1' })
    mocks.recordAgentEvent.mockResolvedValue({ id: 'event-1' })
    mocks.endAgentRun.mockResolvedValue(undefined)
    mocks.getCampaignReviewBacklog.mockResolvedValue({ rows: [{ id: 'calendar-prepare', state: 'ready', lineage: 'evidence-v1', content_version: 'content-v1', source_expires_at: '2026-11-26T00:00:00.000Z' }] })
    mocks.buildAgentMissionControlSnapshot.mockResolvedValue({
      high_signal_ai_insights: [],
    })
    mocks.listAgentWorkItems.mockResolvedValue([
      {
        id: 'work-1',
        title: 'Blocked staging approval',
        objective: 'Resolve the blocker',
        status: 'blocked',
        priority: 'high',
        owner_agent_key: null,
        active_run_id: 'trace-1',
        source_run_id: null,
        blocker_summary: 'Needs owner decision',
        validation_summary: 'Assign owner',
        metadata: {},
        updated_at: '2026-05-23T10:00:00.000Z',
      },
    ])
  })

  afterEach(() => {
    process.env = ORIGINAL_ENV
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('fails closed before DB mutation when delivery is not enabled', async () => {
    delete process.env.SLACK_AGENT_OPS_NOTIFICATIONS_ENABLED
    await expect(sendAgentSlackNotification({ kind: 'blockers' })).rejects.toThrow('disabled')
    expect(mocks.startAgentRun).not.toHaveBeenCalled()
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('dedupes repeated mobile notification packets in the same window', async () => {
    mocks.from.mockReturnValueOnce(queryResult({
      data: {
        id: 'existing-run',
        status: 'completed',
        outcome: { sent: true, slack_channel: 'CAGENTOPS', slack_message_ts: '1770000000.000001' },
        metadata: { item_count: 2, text: 'Existing Slack packet' },
      },
      error: null,
    }))

    const result = await sendAgentSlackNotification({ kind: 'goal_decisions' })

    expect(result).toMatchObject({
      runId: 'existing-run',
      skipped: true,
      deduped: true,
      itemCount: 2,
      text: 'Existing Slack packet',
    })
    expect(mocks.listAgentWorkItems).toHaveBeenCalled()
    expect(mocks.startAgentRun).not.toHaveBeenCalled()
  })

  it('posts linked Block Kit payloads through the bot', async () => {
    process.env.SLACK_AGENT_OPS_WEBHOOK_URL = 'https://hooks.slack.test/agent'
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)

    const result = await sendAgentSlackNotification({ kind: 'standup_blockers', targetAgentKeys: [] })

    expect(result.sent).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://slack.com/api/chat.postMessage',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining("Today's standup blockers"),
      }),
    )
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'completed',
    }))
  })

  it('includes goal tasks that require approval even when they are assigned', async () => {
    mocks.listAgentWorkItems.mockResolvedValue([
      {
        id: 'goal-task-1',
        title: 'Draft n8n workflow proposal',
        objective: 'Create the workflow proposal packet',
        status: 'assigned',
        priority: 'high',
        owner_agent_key: 'automation-systems',
        active_run_id: 'trace-goal-1',
        source_run_id: null,
        blocker_summary: null,
        validation_summary: 'Needs operator approval before activation',
        metadata: {
          goal_id: 'automation:meeting-intake-follow-up-drafts',
          goal_title: 'Automate meeting intake to follow-up drafts',
          requires_approval: true,
        },
        updated_at: '2026-05-23T10:00:00.000Z',
      },
      {
        id: 'goal-task-2',
        title: 'Unrelated goal task',
        objective: 'No decision needed',
        status: 'assigned',
        priority: 'medium',
        owner_agent_key: 'chief-of-staff',
        active_run_id: null,
        source_run_id: null,
        blocker_summary: null,
        validation_summary: null,
        metadata: {
          goal_id: 'automation:other-goal',
          requires_approval: true,
        },
        updated_at: '2026-05-23T10:00:00.000Z',
      },
    ])

    const payload = await sendAgentSlackNotification({
      kind: 'goal_decisions',
      goalId: 'automation:meeting-intake-follow-up-drafts',
    })

    expect(payload).toMatchObject({
      itemCount: 1,
      text: 'Goal tasks needing a decision: 1 item(s).',
    })
    expect(mocks.startAgentRun).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        notification_kind: 'goal_decisions',
        goal_id: 'automation:meeting-intake-follow-up-drafts',
        item_count: 1,
      }),
    }))
  })

  it('prefers bot-token delivery so Slack threads can be traced back to Portfolio', async () => {
    process.env.SLACK_BOT_TOKEN = 'xoxb-test'
    process.env.SLACK_AGENT_OPS_CHANNEL_ID = 'CAGENTOPS'
    process.env.SLACK_AGENT_OPS_WEBHOOK_URL = 'https://hooks.slack.test/agent'
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await sendAgentSlackNotification({ kind: 'blockers', actorLabel: 'admin' })

    expect(result.sent).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://slack.com/api/chat.postMessage',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer xoxb-test' }),
        body: expect.stringContaining('"channel":"CAGENTOPS"'),
      }),
    )
    expect(mocks.recordAgentEvent).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        delivery_mode: 'bot',
        slack_channel: 'CAGENTOPS',
        slack_message_ts: '1770000000.000001',
        slack_thread_ts: '1770000000.000001',
      }),
    }))
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      outcome: expect.objectContaining({
        delivery_mode: 'bot',
        slack_channel: 'CAGENTOPS',
        slack_thread_ts: '1770000000.000001',
      }),
    }))
  })

  it('limits work item notification cards to one primary action and one context action', async () => {
    process.env.SLACK_AGENT_OPS_WEBHOOK_URL = 'https://hooks.slack.test/agent'
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)

    await sendAgentSlackNotification({ kind: 'blockers' })

    const payload = JSON.parse(fetchMock.mock.calls[0][1].body)
    const actionBlock = payload.blocks.find((block: { type?: string; elements?: unknown[] }) => block.type === 'actions')
    expect(actionBlock.elements).toHaveLength(2)
    expect(JSON.stringify(actionBlock)).toContain('work.assign')
    expect(JSON.stringify(actionBlock)).toContain('Open trace')
  })

  it('builds stale-run Slack cards with mobile triage and trace links', async () => {
    process.env.SLACK_AGENT_OPS_WEBHOOK_URL = 'https://hooks.slack.test/agent'
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)
    mocks.from
      .mockReturnValueOnce(queryResult({
        data: [
          {
            id: 'run-stale',
            title: 'Production smoke stale',
            runtime: 'codex',
            status: 'stale',
            current_step: 'Waiting on recovery',
            error_message: 'No heartbeat',
            started_at: '2026-05-25T10:00:00.000Z',
          },
        ],
        error: null,
      }))
      .mockReturnValueOnce(queryResult({ data: null, error: null }))

    const result = await sendAgentSlackNotification({ kind: 'stale_runs', actorLabel: 'admin' })

    expect(result).toMatchObject({ sent: true, itemCount: 1 })
    const body = fetchMock.mock.calls[0][1].body as string
    expect(body).toContain('Stale or failed Agent Ops runs')
    expect(body).toContain('run.ask_shaka')
    expect(body).toContain('/admin/agents/runs/run-stale')
  })

  it('allows Slack approval only for low-risk deployment research proposals', async () => {
    mocks.from
      .mockReturnValueOnce(queryResult({
        data: [
          {
            id: 'approval-low-risk',
            run_id: 'run-low-risk',
            approval_type: 'vercel_deployment_research_proposal',
            status: 'pending',
            metadata: {},
          },
        ],
        error: null,
      }))
      .mockReturnValueOnce(queryResult({
        data: [
          {
            id: 'run-low-risk',
            title: 'Research Vercel deployment risk',
            current_step: 'Review packet evidence',
            status: 'waiting_for_approval',
          },
        ],
        error: null,
      }, ['in']))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'pending_approvals' })

    expect(payload).toMatchObject({
      itemCount: 1,
      text: '1 pending Agent Ops approval(s) need review.',
    })
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('agent_approval_approve')
    expect(blocks).toContain('approval.approve')
    expect(blocks).toContain('Approve Research Vercel deployment risk?')
    expect(blocks).not.toContain('open_decision')
  })

  it('routes protected approval types to Portfolio instead of one-tap Slack approval', async () => {
    mocks.from
      .mockReturnValueOnce(queryResult({
        data: [
          {
            id: 'approval-protected',
            run_id: 'run-protected',
            approval_type: 'n8n_workflow_activation',
            status: 'pending',
            metadata: {},
          },
        ],
        error: null,
      }))
      .mockReturnValueOnce(queryResult({
        data: [
          {
            id: 'run-protected',
            title: 'Activate production workflow',
            current_step: 'Waiting for human approval',
            status: 'waiting_for_approval',
          },
        ],
        error: null,
      }, ['in']))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'pending_approvals' })

    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Primary action: open Portfolio because this approval crosses a protected boundary.')
    expect(blocks).toContain('open_decision')
    expect(blocks).toContain('/admin/agents/coordination?approvalRunId=run-protected#vercel-autoresearch-approval-gate')
    expect(blocks).toContain('Open gate')
    expect(blocks).toContain('approval.ask_shaka')
    expect(blocks).not.toContain('agent_approval_approve')
    expect(blocks).not.toContain('approval.approve')
  })

  it('omits internal Instagram intakes from independent reminder sweeps', async () => {
    mocks.from.mockReturnValueOnce(queryResult({
      data: ['pending', 'authorized'].map(authorization_status => ({
        id: 'bound-' + authorization_status, channel: 'instagram', title: 'Synthetic',
        scheduled_for: new Date(Date.now() + 3600000).toISOString(), authorization_status, due_status: 'planned',
        metadata: { instagram_carousel: { scope: 'internal_calendar_intake' } },
      })), error: null,
    }))
    expect(await buildAgentSlackNotificationPayload({ kind: 'social_calendar_approval_due' })).toMatchObject({ itemCount: 0 })
  })

  it('omits scoped Facebook approval rows even with stale or malformed evidence and keeps ordinary reminders', async () => {
    const scheduled_for = new Date(Date.now() + 3600000).toISOString()
    mocks.from.mockReturnValueOnce(queryResult({ data: [
      { id: 'facebook-pending', channel: 'facebook', title: 'Scoped pending',
        scheduled_for, authorization_status: 'pending', due_status: 'planned',
        metadata: { facebook_evidence: { packet_id: 'stale' } } },
      { id: 'facebook-blocked', channel: 'facebook', title: 'Scoped blocked',
        scheduled_for, authorization_status: 'authorized', due_status: 'planned',
        metadata: { facebook_evidence_digest: 'retained' } },
      { id: 'facebook-ordinary', channel: 'facebook', title: 'Ordinary reminder',
        scheduled_for, authorization_status: 'pending', due_status: 'planned', metadata: {} },
    ], error: null }))
    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_calendar_approval_due' })
    expect(payload.itemCount).toBe(1)
    expect(payload.renderedCalendarItemIds).toEqual(['facebook-ordinary'])
    expect(JSON.stringify(payload.blocks)).not.toContain('Scoped')
    mocks.from.mockReturnValueOnce(queryResult({ data: [
      { id: 'facebook-only', channel: 'facebook', title: 'Scoped only',
        scheduled_for, authorization_status: 'pending', due_status: 'planned',
        metadata: { facebook_evidence_digest: null } },
    ], error: null }))
    expect(await buildAgentSlackNotificationPayload({ kind: 'social_calendar_approval_due' }))
      .toMatchObject({ itemCount: 0 })
  })

  it('keeps governed calendar media gates link-only with exact gate links', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-15T12:00:00.000Z'))
    process.env.NEXT_PUBLIC_BASE_URL = 'https://amadutown.com'
    mocks.from.mockReturnValueOnce(queryResult({
      data: [{
        id: 'calendar-approval-1',
        title: 'Agentified TikTok proof cutdown',
        campaign_id: 'campaign-1',
        agent_work_item_id: 'work-1',
        social_content_id: 'social-1',
        channel: 'tiktok',
        campaign_phase: 'proof',
        scheduled_for: '2026-08-15T13:00:00.000Z',
        authorization_status: 'pending',
        due_status: 'due_now',
        metadata: {
          provider_blocked: true,
          provider_boundary: 'TikTok direct post remains manual until app review is approved.',
        },
        social_content_queue: {
          id: 'social-1',
          status: 'draft',
          platform: 'tiktok',
          target_platforms: ['tiktok'],
          social_content_publishes: [],
        },
      }],
      error: null,
    }))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_calendar_approval_due' })

    expect(payload).toMatchObject({
      itemCount: 1,
      text: '1 Content Intelligence calendar approval(s) shown.',
      dedupeKey: expect.stringMatching(/^social_calendar_approval_due:[a-f0-9]{16}$/),
    })
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Content calendar approvals are due')
    expect(blocks).toContain('Agentified TikTok proof cutdown')
    expect(blocks).toContain('Visual/media readiness')
    expect(blocks).toContain('Integration Captain / Vambah')
    expect(blocks).toContain('Provider/manual path is visible and fail-closed.')
    expect(blocks).not.toContain('social_calendar_draft_handoff.approve')
    expect(blocks).not.toContain('social-calendar-approval/v1')
    expect(payload.renderedCalendarItemIds).toEqual(['calendar-approval-1'])
    expect(blocks).not.toContain('Authorize handoff')
    expect(blocks).not.toContain('Reject')
    expect(blocks).not.toContain('do not publish, schedule externally, upload, or call providers')
    expect(blocks).toContain('/admin/social-content/social-1?step=visuals#social-visual-assets-gate')
    expect(blocks).not.toContain('approval.approve')
    expect(blocks).not.toContain('agent_approval_approve')
  })

  it('keeps stale calendar rows visible as recovery reminders without sending approvals', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-15T12:00:00.000Z'))
    process.env.NEXT_PUBLIC_BASE_URL = 'https://amadutown.com'
    mocks.from.mockReturnValueOnce(queryResult({
      data: [{
        id: 'calendar-stale-1',
        title: 'Stale LinkedIn launch post',
        campaign_id: 'campaign-1',
        agent_work_item_id: 'work-1',
        social_content_id: null,
        channel: 'linkedin',
        campaign_phase: 'offer',
        scheduled_for: '2026-08-14T12:00:00.000Z',
        authorization_status: 'pending',
        due_status: 'past_due',
        metadata: {},
        social_content_queue: null,
      }],
      error: null,
    }))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_calendar_approval_due' })

    expect(payload.itemCount).toBe(1)
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Stale LinkedIn launch post')
    expect(blocks).toContain('Window: `stale`')
    expect(blocks).toContain('Release window elapsed before approval.')
    expect(blocks).toContain('/admin/agents/content-intelligence?section=calendar')
    expect(blocks).toContain('Review recovery')
    expect(blocks).not.toContain('social_calendar_draft_handoff.approve')
    expect(blocks).not.toContain('approval.approve')
  })

  it('surfaces overdue or near-due Social Content publish blockers without Slack approval controls', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'https://amadutown.com'
    const scheduledFor = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    mocks.from
      .mockReturnValueOnce(queryResult({
        data: [
          {
            id: 'social-x-due',
            topic_extracted: { topic: 'Agentified X thread' },
            platform: 'x',
            target_platforms: ['x'],
            status: 'scheduled',
            scheduled_for: scheduledFor,
            post_text: 'Approved X copy',
            rag_context: null,
          },
        ],
        error: null,
      }))
      .mockReturnValueOnce(queryResult({
        data: [
          {
            content_id: 'social-x-due',
            platform: 'x',
            status: 'pending',
            platform_post_url: null,
          },
        ],
        error: null,
      }, ['in']))
      .mockReturnValueOnce(queryResult({
        data: [
          {
            platform: 'x',
            is_active: true,
            credentials: { access_token: 'redacted-test-token' },
            settings: { profile_handle: 'amadutown' },
          },
        ],
        error: null,
      }, ['select']))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_publish_gate_due' })

    expect(payload).toMatchObject({
      itemCount: 1,
      text: '1 overdue or near-due Social Content item(s) need human QA before scheduled publishing.',
    })
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Scheduled Social Content needs human QA')
    expect(blocks).toContain('Agentified X thread')
    expect(blocks).toContain('Approve X platform submission as a separate gate.')
    expect(blocks).toContain('/admin/social-content/social-x-due?step=submit#social-platform-submission-gate')
    expect(blocks).toContain('Review gate')
    expect(blocks).not.toContain('approval.approve')
    expect(blocks).not.toContain('agent_approval_approve')
  })

  it('does not alert when the provider publish record is already complete', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'https://amadutown.com'
    mocks.from
      .mockReturnValueOnce(queryResult({
        data: [
          {
            id: 'social-published-row',
            topic_extracted: { topic: 'Already posted item' },
            platform: 'x',
            target_platforms: ['x'],
            status: 'scheduled',
            scheduled_for: '2026-08-05T20:00:00.000Z',
            post_text: 'Approved X copy',
            rag_context: null,
          },
        ],
        error: null,
      }))
      .mockReturnValueOnce(queryResult({
        data: [
          {
            content_id: 'social-published-row',
            platform: 'x',
            status: 'published',
            platform_post_url: 'https://x.com/amadutown/status/1',
          },
        ],
        error: null,
      }, ['in']))
      .mockReturnValueOnce(queryResult({
        data: [
          {
            platform: 'x',
            is_active: true,
            credentials: { access_token: 'redacted-test-token' },
            settings: { profile_handle: 'amadutown' },
          },
        ],
        error: null,
      }, ['select']))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_publish_gate_due' })

    expect(payload).toMatchObject({
      itemCount: 0,
      text: 'No overdue or near-due Social Content publish gates need human QA.',
    })
    expect(JSON.stringify(payload.blocks)).not.toContain('Already posted item')
  })

  it('surfaces gate-approved stale X rows as recovery attention without approving or publishing', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'https://amadutown.com'
    process.env.SOCIAL_CONTENT_SCHEDULED_PUBLISH_STALE_HOURS = '999'
    const scheduledFor = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString()
    mocks.from
      .mockReturnValueOnce(queryResult({
        data: [{
          id: 'social-x-stale-approved',
          topic_extracted: { topic: 'Stale approved X post' },
          platform: 'x',
          target_platforms: ['x'],
          status: 'scheduled',
          scheduled_for: scheduledFor,
          post_text: 'Approved X copy ready for provider submission.',
          rag_context: {
            platform_submission_gate: {
              status: 'approved',
              approved_at: '2026-08-13T12:00:00.000Z',
              approved_by: 'admin-1',
              platforms: ['x'],
            },
          },
        }],
        error: null,
      }))
      .mockReturnValueOnce(queryResult({
        data: [{
          content_id: 'social-x-stale-approved',
          platform: 'x',
          status: 'pending',
          platform_post_url: null,
        }],
        error: null,
      }, ['in']))
      .mockReturnValueOnce(queryResult({
        data: [{
          platform: 'x',
          is_active: true,
          credentials: { access_token: 'redacted-test-token' },
          settings: { profile_handle: 'amadutown' },
        }],
        error: null,
      }, ['select']))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_publish_gate_due' })

    expect(payload.itemCount).toBe(1)
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Stale approved X post')
    expect(blocks).toContain('Stale X schedule')
    expect(blocks).toContain('Reschedule and reconfirm, or cancel, in Social Content.')
    expect(blocks).toContain('This reminder does not approve or publish the item.')
    expect(blocks).toContain('Review recovery')
    expect(blocks).toContain('/admin/social-content/social-x-stale-approved?step=status#social-publication-status-gate')
    expect(blocks).not.toContain('open_social_content_submission_gate')
    expect(blocks).not.toContain('approval.approve')
    expect(blocks).not.toContain('agent_approval_approve')
  })

  it('does not classify a near-due gate-approved ready X row as blocked', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'https://amadutown.com'
    const scheduledFor = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    mocks.from
      .mockReturnValueOnce(queryResult({
        data: [{
          id: 'social-x-near-ready',
          topic_extracted: { topic: 'Near-due ready X post' },
          platform: 'x',
          target_platforms: ['x'],
          status: 'scheduled',
          scheduled_for: scheduledFor,
          post_text: 'Approved X copy ready for provider submission.',
          rag_context: {
            platform_submission_gate: {
              status: 'approved',
              approved_at: '2026-08-13T12:00:00.000Z',
              approved_by: 'admin-1',
              platforms: ['x'],
            },
          },
        }],
        error: null,
      }))
      .mockReturnValueOnce(queryResult({
        data: [{
          content_id: 'social-x-near-ready',
          platform: 'x',
          status: 'pending',
          platform_post_url: null,
        }],
        error: null,
      }, ['in']))
      .mockReturnValueOnce(queryResult({
        data: [{
          platform: 'x',
          is_active: true,
          credentials: { access_token: 'redacted-test-token' },
          settings: { profile_handle: 'amadutown' },
        }],
        error: null,
      }, ['select']))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_publish_gate_due' })

    expect(payload).toMatchObject({
      itemCount: 0,
      text: 'No overdue or near-due Social Content publish gates need human QA.',
    })
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).not.toContain('Near-due ready X post')
    expect(blocks).not.toContain('Stale X schedule')
  })

  it('uses a capped 30-day lookback, orders overdue blockers first, and dedupes queue rows', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'https://amadutown.com'
    process.env.SOCIAL_CONTENT_GATE_REMINDER_LOOKBACK_HOURS = '9999'
    const now = Date.now()
    const overdueAt = new Date(now - 20 * 24 * 60 * 60 * 1000).toISOString()
    const upcomingAt = new Date(now + 2 * 60 * 60 * 1000).toISOString()
    const queueQuery = queryResult({
      data: [
        {
          id: 'social-upcoming',
          topic_extracted: { topic: 'Upcoming blocked item' },
          platform: 'x',
          target_platforms: ['x'],
          status: 'scheduled',
          scheduled_for: upcomingAt,
          post_text: 'Upcoming copy',
          rag_context: null,
        },
        {
          id: 'social-overdue',
          topic_extracted: { topic: 'Overdue blocked item' },
          platform: 'x',
          target_platforms: ['x'],
          status: 'scheduled',
          scheduled_for: overdueAt,
          post_text: 'Overdue copy',
          rag_context: null,
        },
        {
          id: 'social-overdue',
          topic_extracted: { topic: 'Duplicate overdue item' },
          platform: 'x',
          target_platforms: ['x'],
          status: 'scheduled',
          scheduled_for: overdueAt,
          post_text: 'Duplicate copy',
          rag_context: null,
        },
      ],
      error: null,
    })
    mocks.from
      .mockReturnValueOnce(queueQuery)
      .mockReturnValueOnce(queryResult({
        data: [
          { content_id: 'social-overdue', platform: 'x', status: 'pending', platform_post_url: null },
          { content_id: 'social-upcoming', platform: 'x', status: 'pending', platform_post_url: null },
        ],
        error: null,
      }, ['in']))
      .mockReturnValueOnce(queryResult({
        data: [{
          platform: 'x',
          is_active: true,
          credentials: { access_token: 'redacted-test-token' },
          settings: { profile_handle: 'amadutown' },
        }],
        error: null,
      }, ['select']))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_publish_gate_due' })
    const blocks = JSON.stringify(payload.blocks)
    const gteCalls = (queueQuery.gte as { mock: { calls: unknown[][] } }).mock.calls
    const lookbackStart = new Date(String(gteCalls[0][1])).getTime()

    expect(payload.itemCount).toBe(2)
    expect(now - lookbackStart).toBeGreaterThanOrEqual(30 * 24 * 60 * 60 * 1000 - 1000)
    expect(now - lookbackStart).toBeLessThanOrEqual(30 * 24 * 60 * 60 * 1000 + 1000)
    expect(blocks.indexOf('Overdue blocked item')).toBeLessThan(blocks.indexOf('Upcoming blocked item'))
    expect(blocks).not.toContain('Duplicate overdue item')
    expect(blocks).toContain('720-hour safety lookback')
  })

  it('surfaces high-priority comment attention with canonical Portfolio review links', async () => {
    process.env.NEXT_PUBLIC_BASE_URL = 'https://amadutown.com'
    mocks.from.mockReturnValueOnce(queryResult({
      data: [
        {
          id: 'comment-1', updated_at: '2026-09-08T00:00:00Z',
          content_id: 'social-post-1',
          publish_id: 'publish-1',
          platform: 'linkedin',
          author_display_name: 'Community Builder',
          body: 'Can this help a small nonprofit respond faster?',
          classification_status: 'needs_response',
          priority: 'high',
          status: 'visible',
          response_approval_state: 'pending',
          reply_submission_state: 'draft',
          proposed_reply_text: 'Yes. Start with the intake map, then decide which replies deserve automation.',
          provider_capability: {
            supports_reply_submission: true,
            external_submission_enabled: true,
          },
          captured_at: '2026-08-06T14:00:00.000Z',
          metadata: {
            post_title: 'Agentified operating model',
            policy_decision: {
              classification: 'low_risk_acknowledgement',
              human_qa_required: false,
              auto_send: { eligible: true, can_send_now: true },
            },
          },
        },
      ],
      error: null,
    }))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_comment_attention_due' })

    expect(payload).toMatchObject({
      itemCount: 1,
      text: '1 Social Content comment(s) need attention.',
    })
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Social comments need attention')
    expect(blocks).toContain('Agentified operating model')
    expect(blocks).toContain('LinkedIn')
    expect(blocks).toContain('needs_response')
    expect(blocks).toContain('draft')
    expect(blocks).toContain('/admin/social-content/engagement-inbox?comment=comment-1&post=social-post-1&review=reply&source=slack#social-comment-review-gate')
    expect(blocks).toContain('Open gate')
    expect(blocks).toContain('social_comment_reply.approve')
    expect(blocks).toContain('social_comment_reply.reject')
    expect(blocks).toContain('15-minute hold')
  })

  it('routes unverified provider comment replies to Portfolio review instead of Slack approval', async () => {
    mocks.from.mockReturnValueOnce(queryResult({
      data: [
        {
          id: 'comment-manual',
          content_id: 'social-post-2',
          publish_id: 'publish-2',
          platform: 'instagram',
          body: 'Where do I sign up?',
          classification_status: 'needs_response',
          priority: 'high',
          status: 'visible',
          response_approval_state: 'pending',
          reply_submission_state: 'draft',
          proposed_reply_text: 'Open the intake form from the profile link.',
          provider_capability: {
            supports_reply_submission: true,
            external_submission_enabled: false,
          },
          metadata: {
            post_title: 'Instagram launch post',
            policy_decision: {
              classification: 'low_risk_acknowledgement',
              human_qa_required: false,
              auto_send: { eligible: true, can_send_now: true },
            },
          },
        },
      ],
      error: null,
    }))

    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_comment_attention_due' })

    expect(payload.itemCount).toBe(1)
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Portfolio review required')
    expect(blocks).toContain('Open gate')
    expect(blocks).toContain('/admin/social-content/engagement-inbox?comment=comment-manual&post=social-post-2&review=reply&source=slack#social-comment-review-gate')
    expect(blocks).not.toContain('social_comment_reply.approve')
    expect(blocks).not.toContain('social_comment_reply.reject')
  })

  it('uses review-ready work item actions for owned cards waiting on inspection', async () => {
    mocks.listAgentWorkItems.mockResolvedValue([
      {
        id: 'work-review',
        title: 'Review deployment trace',
        objective: 'Inspect the trace before merge',
        status: 'ready_for_review',
        priority: 'high',
        owner_agent_key: 'chief-of-staff',
        active_run_id: 'run-review',
        source_run_id: null,
        blocker_summary: null,
        validation_summary: 'Tests passed',
        metadata: {},
        updated_at: '2026-05-23T11:00:00.000Z',
      },
      {
        id: 'work-merge',
        title: 'Merge approved automation branch',
        objective: 'Confirm branch can be merged',
        status: 'ready_for_merge',
        priority: 'medium',
        owner_agent_key: 'automation-systems',
        active_run_id: null,
        source_run_id: 'run-merge',
        blocker_summary: null,
        validation_summary: 'Approval checkpoint created',
        metadata: {},
        updated_at: '2026-05-23T10:00:00.000Z',
      },
      {
        id: 'work-blocked',
        title: 'Blocked card should not appear',
        objective: 'This is not ready for review',
        status: 'blocked',
        priority: 'urgent',
        owner_agent_key: 'integration-captain',
        active_run_id: 'run-blocked',
        source_run_id: null,
        blocker_summary: 'Waiting on env',
        validation_summary: null,
        metadata: {},
        updated_at: '2026-05-23T12:00:00.000Z',
      },
    ])

    const payload = await buildAgentSlackNotificationPayload({ kind: 'review_ready' })

    expect(payload).toMatchObject({
      itemCount: 2,
      text: 'Review-ready Agent Ops work: 2 item(s).',
    })
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Review-ready Agent Ops work')
    expect(blocks).toContain('work.revision')
    expect(blocks).toContain('agent_work_revision')
    expect(blocks).toContain('/admin/agents/runs/run-review')
    expect(blocks).toContain('/admin/agents/runs/run-merge')
    expect(blocks).not.toContain('work.acknowledge')
    expect(blocks).not.toContain('work.assign')
    expect(blocks).not.toContain('Blocked card should not appear')
  })

  it('sends selected-agent standup questions even when no work cards match', async () => {
    process.env.SLACK_AGENT_OPS_WEBHOOK_URL = 'https://hooks.slack.test/agent'
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)
    mocks.listAgentWorkItems.mockResolvedValue([])

    const result = await sendAgentSlackNotification({
      kind: 'selected_agent_question',
      message: 'What changed since the last standup?',
      targetAgentKeys: ['chief-of-staff', 'research-source-register'],
    })

    expect(result).toMatchObject({
      sent: true,
      itemCount: 0,
      text: 'Standup question for selected agents: 2 agent(s) asked.',
    })
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(JSON.stringify(payload.blocks)).toContain('What changed since the last standup?')
    expect(JSON.stringify(payload.blocks)).toContain('Shaka (Zulu) - Chief of Staff')
    expect(JSON.stringify(payload.blocks)).toContain('Askia Muhammad (Songhai) - Research Source Register')
    expect(JSON.stringify(payload.blocks)).toContain('No active Kanban cards are currently assigned')
    expect(JSON.stringify(payload.blocks)).toContain('/admin/agents/standup')
  })

  it('sends high-signal insight packets with mobile-safe research actions', async () => {
    process.env.SLACK_AGENT_OPS_WEBHOOK_URL = 'https://hooks.slack.test/agent'
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)
    mocks.buildAgentMissionControlSnapshot.mockResolvedValueOnce({
      high_signal_ai_insights: [
        {
          contentId: 'content-1',
          title: 'Anyone can launch an agent now',
          theme: 'Agentic Operating System',
          score: 87,
          recommendation: 'expand',
          recommendationLabel: 'Expand with adjacent AutoResearch',
          ownerAgentKey: 'research-source-register',
          bestContentHref: '/admin/social-content/content-1',
          bestContentUrl: 'https://linkedin.com/posts/example',
          sourcePrdHref: '/docs/agentic-content-research-prds/01-agentic-operating-system-overview.md',
          capturedAt: '2026-06-04T10:00:00.000Z',
          metrics: {
            impressions: 1200,
            views: null,
            reactions: 42,
            likes: 40,
            comments: 9,
            shares: 3,
            reposts: 2,
            engagementRate: 0.0467,
          },
        },
      ],
    })

    const result = await sendAgentSlackNotification({ kind: 'high_signal_insights' })

    expect(result).toMatchObject({
      sent: true,
      itemCount: 1,
      text: expect.stringContaining('High-signal AI insights'),
    })
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body)
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Draft AutoResearch')
    expect(blocks).toContain('insight.draft_autoresearch')
    expect(blocks).toContain('Ask Shaka')
    expect(blocks).toContain('/admin/social-content/content-1')
  })
  it.each(['failed', 'cancelled'])('retries a %s record after a definite rejection', async (status) => {
    const db = statefulDelivery({ status, outcome: { sent: false } })
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ ok: false, error: 'channel_not_found' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)
    const first = await sendAgentSlackNotification({ kind: 'blockers' })
    expect(first).toMatchObject({ ok: false, sent: false, deduped: false, uncertain: false })
    expect(db.row()?.status).toBe('failed')
    expect(await sendAgentSlackNotification({ kind: 'blockers' })).toMatchObject({ ok: true, sent: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(db.row()?.outcome.slack_message_ts).toBe('1770000000.000001')
  })

  it.each(['timeout', 'malformed', 'missing_ts', 'missing_channel', 'wrong_channel', 'missing_ok', 'http_error', 'internal_error'])('fences uncertain %s without webhook fallback or force retry', async (failure) => {
    const db = statefulDelivery()
    process.env.SLACK_AGENT_OPS_WEBHOOK_URL = 'https://hooks.slack.test/fallback'
    const bodies: Record<string, unknown> = {
      malformed: null, missing_ts: { ok: true, channel: 'CAGENTOPS' }, missing_channel: { ok: true, ts: '1770000000.000001' },
      wrong_channel: { ok: true, channel: 'CWRONG', ts: '1770000000.000001' }, missing_ok: {}, http_error: null, internal_error: { ok: false, error: 'internal_error' },
    }
    const fetchMock = failure === 'timeout' ? vi.fn().mockRejectedValue(new Error('timeout')) : vi.fn().mockResolvedValue({ ok: failure !== 'http_error', json: async () => bodies[failure] })
    vi.stubGlobal('fetch', fetchMock)
    expect(await sendAgentSlackNotification({ kind: 'blockers' })).toMatchObject({ ok: false, sent: false, uncertain: true })
    expect(db.row()?.outcome.uncertain).toBe(true)
    expect(await sendAgentSlackNotification({ kind: 'blockers', force: true })).toMatchObject({ sent: false, uncertain: true, deduped: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('allows only one concurrent delivery claim', async () => {
    statefulDelivery()
    let resolveFetch!: (value: unknown) => void
    const fetchMock = vi.fn(() => new Promise((resolve) => { resolveFetch = resolve }))
    vi.stubGlobal('fetch', fetchMock)
    const first = sendAgentSlackNotification({ kind: 'blockers' })
    const secondRequest = sendAgentSlackNotification({ kind: 'blockers', force: true })
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const second = await secondRequest
    expect(second.reason).toContain('Another caller owns')
    expect(second).toMatchObject({ sent: false, deduped: false, uncertain: true })
    resolveFetch({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    expect(await first).toMatchObject({ sent: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('requires a linked bot transport even when a webhook exists', async () => {
    delete process.env.SLACK_BOT_TOKEN
    process.env.SLACK_AGENT_OPS_WEBHOOK_URL = 'https://hooks.slack.test/agent'
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(sendAgentSlackNotification({ kind: 'blockers' })).rejects.toThrow('webhook')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('renders only five selected calendar IDs and exposes copy review separately from handoff', async () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({
      id: `calendar-${index}`, title: `Review ${index}`, channel: 'linkedin', scheduled_for: new Date(Date.now() + 3600000).toISOString(),
      authorization_status: 'pending', due_status: 'due_now', metadata: {}, social_content_id: index === 0 ? null : `social-${index}`,
      social_content_queue: index === 0 ? null : { id: `social-${index}`, status: 'draft', social_content_publishes: [] },
    }))
    mocks.from.mockReturnValueOnce(queryResult({ data: rows, error: null }))
    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_calendar_approval_due' })
    expect(payload.renderedCalendarItemIds).toEqual(rows.slice(0, 5).map((row) => row.id))
    expect(payload.itemCount).toBe(5)
    expect(payload.text).toContain('More may need review')
    const blocks = JSON.stringify(payload.blocks)
    expect(blocks).toContain('Review copy')
    expect(blocks).toContain('/admin/social-content/social-1?step=copy#social-copy-gate')
    expect(blocks).toContain('social_calendar_draft_handoff.approve')
    const approveValues = payload.blocks.flatMap((block) => block.type === 'actions' ? block.elements.filter((element) => element.action_id === 'social_calendar_draft_handoff_approve').map((element) => JSON.parse(element.value!)) : [])
    expect(approveValues).toEqual([expect.objectContaining({ calendarItemId: 'calendar-0', sourceEnvironment: 'production' })])
    expect(blocks).not.toContain('social-5')
  })

  it('keeps uncertain identity across hourly rollover, changed prose, and deployment origin', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-06T12:00:00Z'))
    statefulDelivery()
    const fetchMock = vi.fn().mockRejectedValue(new Error('uncertain'))
    vi.stubGlobal('fetch', fetchMock)
    await sendAgentSlackNotification({ kind: 'blockers' })
    vi.setSystemTime(new Date('2026-09-07T12:00:00Z'))
    process.env.NEXT_PUBLIC_BASE_URL = 'https://new-deployment.example.test'
    const items = await mocks.listAgentWorkItems()
    mocks.listAgentWorkItems.mockResolvedValue(items.map((item: Record<string, unknown>) => ({ ...item, title: 'Updated display title', blocker_summary: 'New explanation of same gate' })))
    expect(await sendAgentSlackNotification({ kind: 'blockers', force: true })).toMatchObject({ sent: false, uncertain: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('serializes both atomic receipt guards into one PostgREST filter', async () => {
    const urls: URL[] = []
    const databaseFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      urls.push(url)
      return new Response(JSON.stringify(init?.method === 'PATCH' ? { id: 'run-1' } : null), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    const client = createClient('https://mock-db.example.test', 'mock-key', { global: { fetch: databaseFetch }, auth: { persistSession: false, autoRefreshToken: false } })
    mocks.from.mockImplementation((table) => client.from(table))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) }))
    expect(await sendAgentSlackNotification({ kind: 'blockers' })).toMatchObject({ sent: true })
    const claim = urls.find((url) => url.searchParams.has('or'))!
    expect(claim.searchParams.getAll('or')).toEqual(['(and(or(outcome->>sent.is.null,outcome->>sent.eq.false),or(outcome->>uncertain.is.null,outcome->>uncertain.eq.false)))'])
    expect(claim.searchParams.get('status')).toBe('in.(queued,failed,cancelled)')
  })

  it('never resends after Slack accepts but receipt persistence fails', async () => {
    const db = statefulDelivery(null, true)
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)
    await expect(sendAgentSlackNotification({ kind: 'blockers' })).rejects.toThrow('receipt persistence')
    expect(db.row()?.status).toBe('running')
    expect(await sendAgentSlackNotification({ kind: 'blockers', force: true })).toMatchObject({ sent: false, uncertain: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  function preparationRow() {
    return {
      id: 'calendar-prepare', title: 'Source-backed workshop lesson', channel: 'linkedin',
      campaign_id: 'campaign-prepare',
      scheduled_for: '2026-11-30T15:00:00.000Z', due_status: 'planned', authorization_status: 'authorized',
      social_content_id: 'social-prepare', agent_work_item_id: 'work-prepare',
      social_content_queue: { id: 'social-prepare', status: 'draft' },
      metadata: { jit_refresh_status: 'fresh', external_execution_enabled: false,
        publish_preparation: {
          status: 'ready', content_version: 'content-v1', social_content_id: 'social-prepare',
          prepared_at: '2026-11-24T16:00:00.000Z', source_lineage: 'evidence-v1', evidence_version: 'evidence-v1',
          source_expires_at: '2026-11-26T00:00:00.000Z', source_freshness_status: 'fresh',
          scheduled_for: '2026-11-30T15:00:00.000Z', trigger_at: '2026-11-24T15:00:00.000Z',
          review_path: '/admin/social-content/social-prepare?step=copy',
        },
      },
    }
  }

  it('does not notify a retained synthetic calendar canary even with a ready receipt', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const row = { ...preparationRow(), id: EVIDENCE_REPAIR_CANARY.calendarIds[1] }
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) })
    const payload = await buildAgentSlackNotificationPayload({ kind: 'social_calendar_preparation', calendarItemIds: [row.id] })
    expect(payload.itemCount).toBe(0)
    expect(payload.renderedCalendarItemIds).toEqual([])
  })

  it('keeps internal-only preparation receipts silent for ready and blocked notifications', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const row = preparationRow()
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) })
    const blockedAt = '2026-11-25T11:59:00.000Z'
    for (const status of ['ready', 'blocked']) {
      Object.assign(row.metadata.publish_preparation, { notifications_enabled: false, status, blocked_at: blockedAt, blocker: 'Needs work' })
      const payload = await buildAgentSlackNotificationPayload({ kind: 'social_calendar_preparation', calendarItemIds: [row.id],
        calendarBlockerReceipt: { blockedAt, evidenceVersion: 'evidence-v1' } })
      expect(payload.itemCount).toBe(0)
    }
  })

  it('omits scoped Facebook preparation payloads before ready or blocked receipt handling', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const row: Record<string, any> = { ...preparationRow(), channel: 'facebook' }
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) })
    for (const marker of [{ facebook_evidence: null }, { facebook_evidence_digest: 'stale' }]) {
      for (const status of ['ready', 'blocked']) {
        row.metadata = { ...preparationRow().metadata, ...marker,
          publish_preparation: { ...preparationRow().metadata.publish_preparation, status,
            blocked_at: '2026-11-25T11:59:00.000Z', blocker: 'Stale proof' } }
        const payload = await buildAgentSlackNotificationPayload({ kind: 'social_calendar_preparation',
          calendarItemIds: [row.id], calendarBlockerReceipt: {
            blockedAt: '2026-11-25T11:59:00.000Z', evidenceVersion: 'evidence-v1',
          } })
        expect(payload.itemCount).toBe(0)
        expect(payload.renderedCalendarItemIds).toEqual([])
      }
    }
    expect(mocks.getCampaignReviewBacklog).not.toHaveBeenCalled()
    row.metadata = { ...preparationRow().metadata,
      publish_preparation: { ...preparationRow().metadata.publish_preparation,
        status: 'blocked', blocked_at: '2026-11-25T11:59:00.000Z', blocker: 'Ordinary recovery' } }
    const ordinary = await buildAgentSlackNotificationPayload({ kind: 'social_calendar_preparation',
      calendarItemIds: [row.id], calendarBlockerReceipt: {
        blockedAt: '2026-11-25T11:59:00.000Z', evidenceVersion: 'evidence-v1',
      } })
    expect(ordinary).toMatchObject({ itemCount: 1, renderedCalendarItemIds: [row.id] })
  })

  it('builds exact ready and blocker links from persisted preparation receipts only', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const ready = preparationRow()
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: ready, error: null }) }) }) })
    const input = { kind: 'social_calendar_preparation' as const, calendarItemIds: ['calendar-prepare'] }
    const payload = await buildAgentSlackNotificationPayload(input)
    expect(payload).toMatchObject({ itemCount: 1, renderedCalendarItemIds: ['calendar-prepare'],
      dedupeKey: 'social_calendar_preparation:calendar-prepare:ready:content-v1' })
    expect(payload.text).toContain('Source-backed workshop lesson (LinkedIn)')
    expect(payload.text).toContain('Release:')
    expect(JSON.stringify(payload.blocks)).toContain('https://amadutown.com/admin/social-content/social-prepare?step=copy')

    const blocked: Record<string, any> = structuredClone(ready)
    blocked.metadata.publish_preparation = { ...blocked.metadata.publish_preparation,
      status: 'blocked', blocker: 'Approved source expired; replace it before review.',
      blocked_at: '2026-11-25T11:59:00.000Z', evidence_version: 'evidence-v2',
      recovery_action: '/admin/agents/social-insights/work-prepare?channel=linkedin' }
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: blocked, error: null }) }) }) })
    const blockerPayload = await buildAgentSlackNotificationPayload({ ...input,
      calendarBlockerReceipt: { blockedAt: '2026-11-25T11:59:00.000Z', evidenceVersion: 'evidence-v2' } })
    expect(blockerPayload).toMatchObject({ itemCount: 1,
      dedupeKey: 'social_calendar_preparation:calendar-prepare:blocked:evidence-v2' })
    expect(blockerPayload.text).toContain('Approved source expired')
    expect(JSON.stringify(blockerPayload.blocks)).toContain('https://amadutown.com/admin/agents/social-insights/work-prepare?channel=linkedin')
  })

  it('rejects historical and version-drifted blockers before any delivery claim or network call', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const blocked: Record<string, any> = preparationRow()
    blocked.metadata.publish_preparation = { ...blocked.metadata.publish_preparation,
      status: 'blocked', blocker: 'Source evidence expired.', blocked_at: '2026-10-15T12:00:00.000Z',
      evidence_version: 'evidence-october', recovery_action: '/admin/social-content/social-prepare?step=copy' }
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    const db = statefulDelivery(null, false, blocked)
    const input = { kind: 'social_calendar_preparation' as const, calendarItemIds: ['calendar-prepare'] }
    const currentCycle = { blockedAt: '2026-11-25T12:00:00.000Z', evidenceVersion: 'evidence-october' }
    expect((await buildAgentSlackNotificationPayload({ ...input, calendarBlockerReceipt: currentCycle })).itemCount).toBe(0)
    await expect(sendAgentSlackNotification({ ...input, calendarBlockerReceipt: currentCycle })).rejects.toThrow('No current')
    expect((await buildAgentSlackNotificationPayload({ ...input, calendarBlockerReceipt: {
      blockedAt: '2026-10-15T12:00:00.000Z', evidenceVersion: 'current-cycle-version',
    } })).itemCount).toBe(0)
    expect(db.row()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('delivers a fresh cycle-bound blocker while leaving stale source evidence blocked', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const blocked: Record<string, any> = preparationRow()
    blocked.metadata.jit_refresh_status = 'stale'
    blocked.metadata.publish_preparation = { ...blocked.metadata.publish_preparation,
      status: 'blocked', blocker: 'Approved source expired; replace it before review.',
      blocked_at: '2026-11-25T12:00:00.000Z', evidence_version: 'evidence-v2',
      recovery_action: '/admin/social-content/social-prepare?step=copy' }
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)
    statefulDelivery(null, false, blocked)
    const result = await sendAgentSlackNotification({ kind: 'social_calendar_preparation', calendarItemIds: ['calendar-prepare'],
      calendarBlockerReceipt: { blockedAt: '2026-11-25T12:00:00.000Z', evidenceVersion: 'evidence-v2' } })
    expect(result).toMatchObject({ sent: true, deliveredCalendarItemIds: ['calendar-prepare'] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('rejects a current-cycle blocker if its evidence version changes after the claim', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const blocked: Record<string, any> = preparationRow()
    blocked.metadata.publish_preparation = { ...blocked.metadata.publish_preparation,
      status: 'blocked', blocker: 'Check approved source.', blocked_at: '2026-11-25T12:00:00.000Z',
      evidence_version: 'evidence-v2', recovery_action: '/admin/social-content/social-prepare?step=copy' }
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    const db = statefulDelivery(null, false, blocked)
    const start = mocks.startAgentRun.getMockImplementation()!
    mocks.startAgentRun.mockImplementation(async (input) => {
      const run = await start(input)
      blocked.metadata.publish_preparation.evidence_version = 'evidence-v3'
      return run
    })
    const result = await sendAgentSlackNotification({ kind: 'social_calendar_preparation', calendarItemIds: ['calendar-prepare'],
      calendarBlockerReceipt: { blockedAt: '2026-11-25T12:00:00.000Z', evidenceVersion: 'evidence-v2' } })
    expect(result).toMatchObject({ sent: false, skipped: true, reason: expect.stringContaining('could not be verified') })
    expect(db.row()?.status).toBe('failed')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('suppresses missing, unauthorized, unbound, stale, and externally unlocked preparation', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const input = { kind: 'social_calendar_preparation' as const, calendarItemIds: ['calendar-prepare'] }
    for (const change of [
      (row: ReturnType<typeof preparationRow>) => { row.authorization_status = 'pending' },
      (row: ReturnType<typeof preparationRow>) => { row.metadata.publish_preparation.content_version = '' },
      (row: ReturnType<typeof preparationRow>) => { row.metadata.publish_preparation.source_expires_at = '2026-11-25T12:00:00.000Z' },
      (row: ReturnType<typeof preparationRow>) => { row.metadata.jit_refresh_status = 'stale' },
      (row: ReturnType<typeof preparationRow>) => { row.metadata.external_execution_enabled = true },
      (row: ReturnType<typeof preparationRow>) => { row.metadata.publish_preparation.review_path = '/admin/agents/swarm-board' },
    ]) {
      const row = preparationRow(); change(row)
      mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }) })
      expect((await buildAgentSlackNotificationPayload(input)).itemCount).toBe(0)
    }
  })
  it('rejects changed live source lineage before a ready notification claim', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    const delivery = statefulDelivery(null, false, preparationRow())
    mocks.getCampaignReviewBacklog.mockResolvedValue({ rows: [{ id: 'calendar-prepare', state: 'blocked', lineage: 'evidence-v2' }] })
    const input = { kind: 'social_calendar_preparation' as const, calendarItemIds: ['calendar-prepare'] }
    expect((await buildAgentSlackNotificationPayload(input)).itemCount).toBe(0)
    await expect(sendAgentSlackNotification(input)).rejects.toThrow('No current')
    expect(delivery.row()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('dedupes one immutable ready version and gives a changed version a new delivery identity', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)
    const input = { kind: 'social_calendar_preparation' as const, calendarItemIds: ['calendar-prepare'] }
    const first = statefulDelivery(null, false, preparationRow())
    expect(await sendAgentSlackNotification(input)).toMatchObject({ sent: true, deliveredCalendarItemIds: ['calendar-prepare'] })
    const firstKey = first.row()?.idempotency_key
    expect(await sendAgentSlackNotification(input)).toMatchObject({ sent: false, deduped: true, deliveredCalendarItemIds: ['calendar-prepare'] })
    expect(await sendAgentSlackNotification({ ...input, goalId: 'another-goal', targetAgentKeys: ['different-agent'] }))
      .toMatchObject({ sent: false, deduped: true, deliveredCalendarItemIds: ['calendar-prepare'] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const revised = preparationRow(); revised.metadata.publish_preparation.content_version = 'content-v2'
    mocks.getCampaignReviewBacklog.mockResolvedValue({ rows: [{ id: 'calendar-prepare', state: 'ready', lineage: 'evidence-v1', content_version: 'content-v2', source_expires_at: '2026-11-26T00:00:00.000Z' }] })
    const second = statefulDelivery(null, false, revised)
    expect(await sendAgentSlackNotification(input)).toMatchObject({ sent: true })
    expect(second.row()?.idempotency_key).not.toBe(firstKey)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('rejects a changed preparation version between sweep preview and send', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    process.env.SLACK_AGENT_OPS_NOTIFICATIONS_ENABLED = 'false'
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    const db = statefulDelivery(null, false, preparationRow())
    await expect(sendAgentSlackNotification({ kind: 'social_calendar_preparation', calendarItemIds: ['calendar-prepare'],
      dedupeKey: 'social_calendar_preparation:calendar-prepare:ready:old-version' }))
      .rejects.toThrow('receipt changed')
    expect(db.row()).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('releases an unsent claim when the persisted packet changes before delivery', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    const calendar = preparationRow()
    const db = statefulDelivery(null, false, calendar)
    const start = mocks.startAgentRun.getMockImplementation()!
    mocks.startAgentRun.mockImplementation(async (input) => {
      const run = await start(input)
      calendar.metadata.publish_preparation.content_version = 'content-v2'
      return run
    })
    const result = await sendAgentSlackNotification({ kind: 'social_calendar_preparation', calendarItemIds: ['calendar-prepare'] })
    expect(result).toMatchObject({ sent: false, skipped: true, reason: expect.stringContaining('could not be verified') })
    expect(db.row()?.status).toBe('failed')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fences an uncertain calendar notification and does not retry the Slack call', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    const fetchMock = vi.fn().mockRejectedValue(new Error('synthetic transport failure'))
    vi.stubGlobal('fetch', fetchMock)
    const db = statefulDelivery(null, false, preparationRow())
    const input = { kind: 'social_calendar_preparation' as const, calendarItemIds: ['calendar-prepare'] }
    expect(await sendAgentSlackNotification(input)).toMatchObject({ sent: false, uncertain: true })
    expect(db.row()?.status).toBe('running')
    expect(await sendAgentSlackNotification(input)).toMatchObject({ sent: false, uncertain: true, skipped: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps calendar preparation disabled without any delivery claim or network call', async () => {
    process.env.SLACK_AGENT_OPS_NOTIFICATIONS_ENABLED = 'true'
    process.env.SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED = 'false'
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    await expect(sendAgentSlackNotification({ kind: 'social_calendar_preparation', calendarItemIds: ['calendar-prepare'] }))
      .rejects.toThrow('disabled')
    expect(mocks.from).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('delivers calendar preparation with its dedicated flag while global Slack stays disabled', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T12:00:00.000Z'))
    process.env.SLACK_AGENT_OPS_NOTIFICATIONS_ENABLED = 'false'
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, channel: 'CAGENTOPS', ts: '1770000000.000001' }) })
    vi.stubGlobal('fetch', fetchMock)
    statefulDelivery(null, false, preparationRow())
    expect(await sendAgentSlackNotification({ kind: 'social_calendar_preparation', calendarItemIds: ['calendar-prepare'] }))
      .toMatchObject({ sent: true, deliveredCalendarItemIds: ['calendar-prepare'] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('keeps unrelated Slack kinds disabled when only calendar preparation is enabled', async () => {
    process.env.SLACK_AGENT_OPS_NOTIFICATIONS_ENABLED = 'false'
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    await expect(sendAgentSlackNotification({ kind: 'blockers' })).rejects.toThrow('disabled')
    expect(mocks.from).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

})
