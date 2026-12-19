import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  createAgentWorkItem: vi.fn(),
  prepareCampaignReviewBatch: vi.fn(),
  getCampaignReviewBacklog: vi.fn(),
  runAgentSlackNotificationSweep: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: { from: mocks.from },
}))

vi.mock('@/lib/agent-work-items', () => ({
  createAgentWorkItem: mocks.createAgentWorkItem,
}))

vi.mock('@/lib/campaign-review-backlog', () => ({
  prepareCampaignReviewBatch: mocks.prepareCampaignReviewBatch,
  getCampaignReviewBacklog: mocks.getCampaignReviewBacklog,
}))

vi.mock('@/lib/agent-slack-notification-sweep', () => ({
  runAgentSlackNotificationSweep: mocks.runAgentSlackNotificationSweep,
}))

import { GET, POST } from './route'

function request(url: string, method = 'GET') {
  return new Request(url, {
    method,
    headers: { authorization: 'Bearer cron-secret' },
  })
}

function mockDueGateQuery(items: unknown[]) {
  const query: Record<string, unknown> = {
    not: vi.fn(() => query),
    in: vi.fn(() => query),
    gte: vi.fn(() => query),
    lte: vi.fn(() => query),
    order: vi.fn(() => query),
    range: vi.fn(async () => ({ data: items, error: null })),
  }
  mocks.from.mockReturnValue({ select: vi.fn(() => query) })
  return query
}

describe('/api/cron/social-content-calendar-due-gates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'cron-secret'
    process.env.N8N_INGEST_SECRET = ''
    vi.stubEnv('SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED', 'false')
    mocks.runAgentSlackNotificationSweep.mockResolvedValue({ sentCount: 0, dryRun: true })
    mocks.prepareCampaignReviewBatch.mockResolvedValue({
      rows: [],
      prepared_items: [],
      blocked_items: [],
      prepared_count: 0,
    })
    mocks.getCampaignReviewBacklog.mockResolvedValue({ rows: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it('rejects unauthenticated cron requests', async () => {
    const response = await GET(new Request('http://localhost/api/cron/social-content-calendar-due-gates') as never)

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('leaves pending scoped carousel slots untouched and silent, including after expiry', async () => {
    vi.stubEnv('SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED', 'true')
    mockDueGateQuery([1, -24].map(hours => ({
      id: 'carousel-' + hours, campaign_id: 'campaign-1', channel: 'instagram', authorization_status: 'pending',
      scheduled_for: new Date(Date.now() + hours * 3600000).toISOString(),
      due_status: 'planned', metadata: { instagram_carousel: { scope: 'internal_calendar_intake' } },
    })))
    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)
    expect(response.status).toBe(200)
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.prepareCampaignReviewBatch).not.toHaveBeenCalled()
    expect(mocks.runAgentSlackNotificationSweep).not.toHaveBeenCalled()
    expect(mocks.from).toHaveBeenCalledTimes(1)
  })

  it('keeps scoped Facebook intake silent without suppressing ordinary Facebook reminders', async () => {
    const scheduled_for = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    mockDueGateQuery([
      { id: 'scoped-facebook', channel: 'facebook', authorization_status: 'pending',
        scheduled_for, due_status: 'planned', metadata: { facebook_evidence: { packet_id: 'packet-1' } } },
      { id: 'retained-facebook', channel: 'facebook', authorization_status: 'pending',
        scheduled_for, due_status: 'planned', metadata: { facebook_evidence_digest: null } },
      { id: 'ordinary-facebook', channel: 'facebook', authorization_status: 'pending',
        scheduled_for, due_status: 'planned', metadata: {} },
    ])
    const response = await GET(request('http://localhost/api/cron/social-content-calendar-due-gates?dry_run=1') as never)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ candidate_count: 1,
      candidates: [expect.objectContaining({ id: 'ordinary-facebook' })] })
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
  })

  it('supports dry-run due-gate scans without creating work items', async () => {
    const scheduledFor = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    const query = mockDueGateQuery([
      {
        id: 'calendar-1',
        title: 'Authorize tomorrow post',
        campaign_id: 'campaign-1',
        agent_work_item_id: 'work-social-1',
        social_content_id: null,
        channel: 'linkedin',
        campaign_phase: 'teach',
        scheduled_for: scheduledFor,
        authorization_status: 'pending',
        metadata: {},
      },
    ])

    const response = await GET(request('http://localhost/api/cron/social-content-calendar-due-gates?dry_run=1') as never)

    expect(response.status).toBe(200)
    expect(query.in).toHaveBeenCalledWith('authorization_status', ['pending', 'authorized'])
    expect(query.gte).toHaveBeenCalledWith('scheduled_for', expect.any(String))
    expect(query.lte).toHaveBeenCalledWith('scheduled_for', expect.any(String))
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.runAgentSlackNotificationSweep).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'immediate',
      kinds: ['social_calendar_approval_due'],
      dryRun: true,
      goalId: 'social-content-calendar',
    }))
    expect(await response.json()).toMatchObject({
      ok: true,
      dry_run: true,
      candidate_count: 1,
      pinged_count: 0,
      candidates: [expect.objectContaining({
        id: 'calendar-1',
        due_gate_window: '2h',
        kind: 'platform_draft_handoff',
        owner: 'Shaka / Vambah',
      })],
      side_effects: { publish: false, external_post: false },
    })
  })

  it('selects an authorized draft before its calendar event at the preparation deadline', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-10-14T12:00:00Z'))
    mockDueGateQuery([{
      id: 'calendar-early', title: 'Early review', campaign_id: 'campaign-1',
      social_content_id: 'social-early', channel: 'linkedin', campaign_phase: 'teach',
      scheduled_for: '2026-10-20T12:00:00Z', authorization_status: 'authorized', metadata: {},
      social_content_queue: { id: 'social-early', status: 'draft', social_content_publishes: [] },
    }])
    const response = await GET(request('http://localhost/api/cron/social-content-calendar-due-gates?dry_run=1') as never)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      preparation_count: 0,
      candidates: [expect.objectContaining({ id: 'calendar-early', gate_type: 'publish_preparation' })],
    })
  })

  it('does not retry or write an unchanged blocked evidence version at event time', async () => {
    const lineage = 'evidence-v1'
    mockDueGateQuery([{
      id: 'calendar-unchanged', title: 'Blocked review', campaign_id: 'campaign-1',
      social_content_id: 'social-unchanged', channel: 'linkedin', campaign_phase: 'teach',
      scheduled_for: new Date(Date.now()).toISOString(), authorization_status: 'authorized',
      metadata: { publish_preparation: { status: 'blocked', evidence_version: lineage, retry_count: 2 } },
      social_content_queue: { id: 'social-unchanged', status: 'draft', social_content_publishes: [] },
    }])
    mocks.getCampaignReviewBacklog.mockResolvedValue({ rows: [{ id: 'calendar-unchanged', state: 'blocked', lineage, reason: 'Source evidence observed: 0; required: 1.' }] })
    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)
    expect(response.status).toBe(200)
    expect(mocks.prepareCampaignReviewBatch).not.toHaveBeenCalled()
    expect(mocks.from).toHaveBeenCalledTimes(1)
    expect(mocks.runAgentSlackNotificationSweep).not.toHaveBeenCalled()
  })

  it('checks a changed blocked evidence version once and records its bounded retry', async () => {
    const item = {
      id: 'calendar-changed', title: 'Changed review', campaign_id: 'campaign-1',
      social_content_id: 'social-changed', channel: 'linkedin', campaign_phase: 'teach',
      scheduled_for: new Date(Date.now()).toISOString(), authorization_status: 'authorized',
      metadata: { publish_preparation: { status: 'blocked', evidence_version: 'evidence-v1', retry_count: 1 } },
      social_content_queue: { id: 'social-changed', status: 'draft', social_content_publishes: [] },
    }
    const query = mockDueGateQuery([item])
    const update = vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) }))
    mocks.from.mockReturnValueOnce({ select: vi.fn(() => query) }).mockReturnValue({ update })
    mocks.getCampaignReviewBacklog.mockResolvedValue({ rows: [{ id: item.id, state: 'blocked', lineage: 'evidence-v2', reason: 'Approved packets observed: 0; required: 1.', href: '/admin/social-content/social-changed?step=copy' }] })
    mocks.prepareCampaignReviewBatch.mockResolvedValue({ rows: [{ id: item.id, state: 'blocked', lineage: 'evidence-v2', reason: 'Approved packets observed: 0; required: 1.', href: '/admin/social-content/social-changed?step=copy' }], prepared_items: [], blocked_items: [] })
    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)
    expect(response.status).toBe(200)
    expect(mocks.prepareCampaignReviewBatch).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ publish_preparation: expect.objectContaining({ evidence_version: 'evidence-v2', retry_count: 2, status: 'blocked' }) }) }))
  })

  it('creates a deduped Agent Ops work item for due authorization without publishing', async () => {
    const scheduledFor = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    const selectQuery: Record<string, unknown> = {
      data: [
        {
          id: 'calendar-1',
          title: 'Authorize tomorrow post',
          campaign_id: 'campaign-1',
          agent_work_item_id: 'work-social-1',
          social_content_id: null,
          channel: 'linkedin',
          campaign_phase: 'teach',
          scheduled_for: scheduledFor,
          authorization_status: 'pending',
          metadata: {},
        },
      ],
      error: null,
      not: vi.fn(() => selectQuery),
      in: vi.fn(() => selectQuery),
      gte: vi.fn(() => selectQuery),
      lte: vi.fn(() => selectQuery),
      order: vi.fn(() => selectQuery),
      range: vi.fn(async () => ({ data: selectQuery.data, error: null })),
    }
    const updateEq = vi.fn(async () => ({ data: null, error: null }))
    const update = vi.fn(() => ({ eq: updateEq }))
    mocks.from
      .mockReturnValueOnce({ select: vi.fn(() => selectQuery) })
      .mockReturnValue({ update })
    mocks.createAgentWorkItem.mockResolvedValue({ id: 'work-due-gate' })
    mocks.runAgentSlackNotificationSweep.mockResolvedValue({ sentCount: 1, results: [{ sent: true, deliveredCalendarItemIds: ['calendar-1'], slackChannel: 'CSTAGING', slackMessageTs: '1770000000.000001' }] })

    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)

    expect(response.status).toBe(200)
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Authorize content calendar item: Authorize tomorrow post',
      priority: 'urgent',
      ownerAgentKey: 'chief-of-staff',
      source: {
        type: 'social_content_calendar_due_gate',
        id: 'calendar-1',
        label: 'Authorize tomorrow post',
      },
      metadata: expect.objectContaining({
        approval_action: 'Authorize or complete the internal draft handoff before launch timing is trusted.',
        blocker_kind: 'platform_draft_handoff',
        blocker_owner: 'Shaka / Vambah',
        side_effects: expect.objectContaining({ publish: false, external_post: false }),
      }),
      idempotencyKey: 'social-content-calendar-due:calendar-1:platform_draft_handoff:unlinked',
    }))
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        external_execution_enabled: false,
        due_gate_pings: expect.objectContaining({
          '2h': expect.objectContaining({
            work_item_id: 'work-due-gate',
            schedule_key: expect.stringContaining(`scheduled_for=${scheduledFor}`),
            scheduled_for: scheduledFor,
            authorization_due_at: null,
          }),
        }),
      }),
    }))
    expect(mocks.runAgentSlackNotificationSweep.mock.invocationCallOrder[0]).toBeLessThan(
      update.mock.invocationCallOrder[0],
    )
    expect(await response.json()).toMatchObject({
      ok: true,
      dry_run: false,
      pinged_count: 1,
      side_effects: {
        publish: false,
        external_post: false,
        internal_work_items_created: 1,
        slack_notification_requested: true,
      },
    })
  })

  it('prepares one receipt-backed Human QA package and dedupes duplicate due rows', async () => {
    const scheduledFor = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
    const authorizedDraft = {
      id: 'calendar-instagram-overdue',
      title: 'Authorized Instagram launch post',
      campaign_id: 'campaign-1',
      agent_work_item_id: 'work-social-1',
      social_content_id: 'social-instagram-draft',
      channel: 'instagram',
      campaign_phase: 'offer',
      scheduled_for: scheduledFor,
      authorization_status: 'authorized',
      metadata: {},
      social_content_queue: {
        id: 'social-instagram-draft',
        status: 'draft',
        platform: 'instagram',
        target_platforms: ['instagram'],
        rag_context: { source: 'social_content_calendar_authorization' },
        social_content_publishes: [],
      },
    }
    const selectQuery: Record<string, unknown> = {
      data: [authorizedDraft, { ...authorizedDraft }],
      not: vi.fn(() => selectQuery),
      in: vi.fn(() => selectQuery),
      gte: vi.fn(() => selectQuery),
      lte: vi.fn(() => selectQuery),
      order: vi.fn(() => selectQuery),
      range: vi.fn(async () => ({ data: selectQuery.data, error: null })),
    }
    const updateEq = vi.fn(async () => ({ data: null, error: null }))
    const update = vi.fn(() => ({ eq: updateEq }))
    mocks.from
      .mockReturnValueOnce({ select: vi.fn(() => selectQuery) })
      .mockReturnValue({ update })
    mocks.prepareCampaignReviewBatch.mockResolvedValue({
      rows: [{ id: 'calendar-instagram-overdue', state: 'ready', reason: '', href: '/admin/agents/social-insights/work-social-1?channel=instagram', lineage: 'source-v1' }],
      blocked_items: [],
      prepared_count: 1,
      prepared_items: [{
        calendar_item_id: 'calendar-instagram-overdue',
        social_content_id: 'social-instagram-draft',
        work_item_id: 'work-social-1',
        review_path: '/admin/agents/social-insights/work-social-1?channel=instagram',
        content_version: 'content-v1',
        lineage: 'source-v1',
      }],
    })
    mocks.runAgentSlackNotificationSweep.mockResolvedValue({ sentCount: 1, results: [{ sent: true }] })

    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)

    expect(response.status).toBe(200)
    expect(selectQuery.in).toHaveBeenCalledWith('authorization_status', ['pending', 'authorized'])
    expect(selectQuery.gte).toHaveBeenCalledWith('scheduled_for', expect.any(String))
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.prepareCampaignReviewBatch).toHaveBeenCalledTimes(1)
    expect(mocks.prepareCampaignReviewBatch).toHaveBeenCalledWith('campaign-1', expect.objectContaining({
      calendarItemIds: ['calendar-instagram-overdue'],
      dueOnly: true,
    }))
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        external_execution_enabled: false,
        publish_preparation: expect.objectContaining({
          status: 'ready',
          work_item_id: 'work-social-1',
          social_content_id: 'social-instagram-draft',
          content_version: 'content-v1',
          source_lineage: 'source-v1',
        }),
      }),
    }))
    expect(mocks.runAgentSlackNotificationSweep).toHaveBeenCalledWith(expect.objectContaining({
      kinds: ['social_calendar_preparation'], calendarItemIds: ['calendar-instagram-overdue'], dryRun: true,
    }))
    expect(mocks.from.mock.calls.every(([table]) => table === 'social_content_calendar_items')).toBe(true)
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      candidate_count: 1,
      pinged_count: 0,
      preparation_count: 1,
      prepared: [{
        calendar_item_id: 'calendar-instagram-overdue',
        social_content_id: 'social-instagram-draft',
        work_item_id: 'work-social-1',
        content_version: 'content-v1',
      }],
      side_effects: {
        provider_generation: false,
        upload: false,
        external_schedule: false,
        publish: false,
        external_post: false,
        internal_work_items_created: 0,
      },
    })
  })

  it('persists concrete preparation checks and a Social Content recovery route', async () => {
    vi.stubEnv('SOCIAL_CALENDAR_PREPARATION_NOTIFICATIONS_ENABLED', 'true')
    const scheduledFor = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    const items = [{
      id: 'calendar-blocked-quality',
      title: 'Blocked practitioner packet',
      campaign_id: 'campaign-1',
      social_content_id: 'social-blocked-quality',
      channel: 'linkedin',
      campaign_phase: 'teach',
      scheduled_for: scheduledFor,
      authorization_status: 'authorized',
      metadata: {},
      social_content_queue: {
        id: 'social-blocked-quality',
        status: 'draft',
        social_content_publishes: [],
      },
    }]
    const selectQuery: Record<string, unknown> = {
      not: vi.fn(() => selectQuery),
      in: vi.fn(() => selectQuery),
      gte: vi.fn(() => selectQuery),
      lte: vi.fn(() => selectQuery),
      order: vi.fn(() => selectQuery),
      range: vi.fn(async () => ({ data: items, error: null })),
    }
    const updateEq = vi.fn(async () => ({ data: null, error: null }))
    const update = vi.fn(() => ({ eq: updateEq }))
    mocks.from.mockReturnValueOnce({ select: vi.fn(() => selectQuery) }).mockReturnValue({ update })
    mocks.prepareCampaignReviewBatch.mockResolvedValue({
      rows: [{ id: 'calendar-blocked-quality', state: 'eligible', reason: '', lineage: 'quality-v1' }],
      prepared_items: [],
      blocked_items: [{
        calendar_item_id: 'calendar-blocked-quality',
        reason: '[redaction_not_passed] Record a passing redaction receipt. [visual_candidate_not_ready] Create an HTML/SVG visual candidate and place it in the existing in-review lifecycle.',
        recovery_action: '/admin/social-content/social-blocked-quality?step=copy',
      }],
      prepared_count: 0,
    })

    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)

    expect(response.status).toBe(200)
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        publish_preparation: expect.objectContaining({
          status: 'blocked',
          blocker: expect.stringContaining('[redaction_not_passed]'),
          recovery_action: '/admin/social-content/social-blocked-quality?step=copy',
        }),
      }),
    }))
    expect(mocks.runAgentSlackNotificationSweep).toHaveBeenCalledWith(expect.objectContaining({
      kinds: ['social_calendar_preparation'], calendarItemIds: ['calendar-blocked-quality'], dryRun: false,
      calendarBlockerReceipt: { blockedAt: expect.any(String), evidenceVersion: 'missing:calendar-blocked-quality' },
    }))
    await expect(response.json()).resolves.toMatchObject({
      preparation_count: 0,
      preparation_blocked_count: 1,
      preparation_blocked: [expect.objectContaining({
        calendar_item_id: 'calendar-blocked-quality',
        recovery_action: '/admin/social-content/social-blocked-quality?step=copy',
      })],
    })
  })

  it('recalibrates missed unreleased calendar dates without external execution', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-15T12:00:00.000Z'))
    const missedItem = {
      id: 'calendar-missed-1',
      title: 'Missed X campaign post',
      campaign_id: 'campaign-recalibrate',
      agent_work_item_id: 'work-social-1',
      social_content_id: null,
      channel: 'x',
      campaign_phase: 'tease',
      scheduled_for: '2026-08-14T12:00:00.000Z',
      authorization_status: 'pending',
      due_status: 'past_due',
      metadata: {},
    }
    const selectQuery: Record<string, unknown> = {
      data: [missedItem],
      not: vi.fn(() => selectQuery),
      in: vi.fn(() => selectQuery),
      gte: vi.fn(() => selectQuery),
      lte: vi.fn(() => selectQuery),
      order: vi.fn(() => selectQuery),
      range: vi.fn(async () => ({ data: selectQuery.data, error: null })),
    }
    const recalibrationQuery: Record<string, unknown> = {
      eq: vi.fn(() => recalibrationQuery),
      gte: vi.fn(() => recalibrationQuery),
      order: vi.fn(async () => ({
        data: [
          {
            id: 'calendar-missed-1',
            scheduled_for: '2026-08-14T12:00:00.000Z',
            authorization_status: 'pending',
            due_status: 'past_due',
            metadata: {
              due_gate_pings: {
                '24h': { pinged_at: '2026-08-13T12:00:00.000Z', work_item_id: 'work-old-24h' },
                '2h': { pinged_at: '2026-08-14T10:00:00.000Z', work_item_id: 'work-old-2h' },
              },
            },
          },
          {
            id: 'calendar-bound-instagram',
            scheduled_for: '2026-08-16T11:00:00.000Z',
            authorization_status: 'pending',
            due_status: 'planned',
            metadata: { instagram_carousel: { scope: 'internal_calendar_intake' } },
          },
          {
            id: 'calendar-future-1',
            scheduled_for: '2026-08-16T12:00:00.000Z',
            authorization_status: 'pending',
            due_status: 'planned',
            metadata: { source: 'calendar' },
          },
          {
            id: 'calendar-bound-facebook', channel: 'facebook',
            scheduled_for: '2026-08-16T13:00:00.000Z', authorization_status: 'pending',
            due_status: 'planned', metadata: { facebook_evidence: { packet_id: 'expired' } },
          },
          {
            id: 'calendar-retained-facebook', channel: 'facebook',
            scheduled_for: '2026-08-16T14:00:00.000Z', authorization_status: 'pending',
            due_status: 'planned', metadata: { facebook_evidence_digest: null },
          },
          {
            id: 'calendar-authorized-1',
            scheduled_for: '2026-08-17T12:00:00.000Z',
            authorization_status: 'authorized',
            due_status: 'planned',
            metadata: {},
          },
        ],
        error: null,
      })),
    }
    const updateEq = vi.fn(async () => ({ data: null, error: null }))
    const update = vi.fn(() => ({ eq: updateEq }))
    mocks.from
      .mockReturnValueOnce({ select: vi.fn(() => selectQuery) })
      .mockReturnValueOnce({ select: vi.fn(() => recalibrationQuery) })
      .mockReturnValue({ update })
    mocks.createAgentWorkItem.mockResolvedValue({ id: 'work-recalibration' })
    mocks.runAgentSlackNotificationSweep.mockResolvedValue({ sentCount: 1, results: [{ sent: true, deliveredCalendarItemIds: ['calendar-1'], slackChannel: 'CSTAGING', slackMessageTs: '1770000000.000001' }] })

    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)

    expect(response.status).toBe(200)
    expect(recalibrationQuery.eq).toHaveBeenCalledWith('campaign_id', 'campaign-recalibrate')
    expect(recalibrationQuery.gte).toHaveBeenCalledWith('scheduled_for', '2026-08-14T12:00:00.000Z')
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Recalibrate X calendar sequence: Missed X campaign post',
      priority: 'urgent',
      ownerAgentKey: 'chief-of-staff',
      source: {
        type: 'social_content_calendar_recalibration',
        id: 'calendar-missed-1',
        label: 'Missed X campaign post',
      },
      idempotencyKey: 'social-content-calendar-recalibration:campaign-recalibrate:calendar-missed-1',
      metadata: expect.objectContaining({
        affected_calendar_item_ids: ['calendar-missed-1', 'calendar-future-1'],
        affected_count: 2,
        recalibration_action: 'move_unreleased_calendar_sequence_forward',
        external_execution_enabled: false,
        side_effects: expect.objectContaining({ publish: false, external_post: false }),
      }),
    }))
    expect(update).toHaveBeenCalledTimes(2)
    expect(mocks.createAgentWorkItem).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(mocks.createAgentWorkItem.mock.calls)).not.toContain('calendar-bound-facebook')
    expect(JSON.stringify(mocks.createAgentWorkItem.mock.calls)).not.toContain('calendar-retained-facebook')
    expect(update).toHaveBeenNthCalledWith(1, expect.objectContaining({
      scheduled_for: '2026-08-16T12:00:00.000Z',
      authorization_due_at: '2026-08-15T12:00:00.000Z',
      due_status: 'due_soon',
      metadata: expect.objectContaining({
        due_gate_pings: {},
        due_gate_ping_history: [
          expect.objectContaining({
            reason: 'schedule_recalibrated',
            due_gate_pings: {
              '24h': { pinged_at: '2026-08-13T12:00:00.000Z', work_item_id: 'work-old-24h' },
              '2h': { pinged_at: '2026-08-14T10:00:00.000Z', work_item_id: 'work-old-2h' },
            },
          }),
        ],
        external_execution_enabled: false,
        calendar_recalibration: expect.objectContaining({
          work_item_id: 'work-recalibration',
          reason: 'missed_unreleased_calendar_approval',
        }),
      }),
    }))
    expect(update).toHaveBeenNthCalledWith(2, expect.objectContaining({
      scheduled_for: '2026-08-18T12:00:00.000Z',
      authorization_due_at: '2026-08-17T12:00:00.000Z',
      due_status: 'planned',
      metadata: expect.objectContaining({
        source: 'calendar',
        external_execution_enabled: false,
      }),
    }))
    expect(mocks.runAgentSlackNotificationSweep).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'immediate',
      kinds: ['social_calendar_approval_due'],
      goalId: 'social-content-calendar',
      triggerSource: 'manual_social_content_calendar_due_gates',
    }))
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      candidate_count: 1,
      pinged_count: 0,
      preparation_count: 0,
      recalibrated_count: 1,
      recalibrated: [{
        anchor_calendar_item_id: 'calendar-missed-1',
        work_item_id: 'work-recalibration',
        affected_count: 2,
        updates: [
          {
            calendar_item_id: 'calendar-missed-1',
            prior_scheduled_for: '2026-08-14T12:00:00.000Z',
            scheduled_for: '2026-08-16T12:00:00.000Z',
          },
          {
            calendar_item_id: 'calendar-future-1',
            prior_scheduled_for: '2026-08-16T12:00:00.000Z',
            scheduled_for: '2026-08-18T12:00:00.000Z',
          },
        ],
      }],
      side_effects: {
        publish: false,
        external_post: false,
        internal_work_items_created: 1,
        internal_calendar_recalibration: 2,
        slack_notification_requested: true,
      },
    })
  })

  it('re-detects a recalibrated pending row when legacy ping metadata belongs to the old schedule', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-22T08:00:00.000Z'))
    const scheduledFor = '2026-08-23T07:30:16.971Z'
    mockDueGateQuery([
      {
        id: 'calendar-recalibrated-pending',
        title: 'The speed problem is becoming a trust problem',
        campaign_id: 'campaign-recalibrated',
        agent_work_item_id: 'work-social-1',
        social_content_id: null,
        channel: 'linkedin',
        campaign_phase: 'teach',
        scheduled_for: scheduledFor,
        authorization_due_at: '2026-08-22T07:30:16.971Z',
        authorization_status: 'pending',
        due_status: 'due_soon',
        metadata: {
          due_gate_pings: {
            '24h': { pinged_at: '2026-08-19T07:30:16.971Z', work_item_id: 'work-old-24h' },
            '2h': { pinged_at: '2026-08-19T05:30:16.971Z', work_item_id: 'work-old-2h' },
          },
          calendar_recalibration: {
            recalibrated_at: '2026-08-22T02:00:00.000Z',
            prior_scheduled_for: '2026-08-19T07:30:16.971Z',
            shifted_by_ms: 4 * 24 * 60 * 60 * 1000,
          },
        },
      },
    ])

    const response = await GET(request('http://localhost/api/cron/social-content-calendar-due-gates?dry_run=1') as never)

    expect(response.status).toBe(200)
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.runAgentSlackNotificationSweep).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'immediate',
      kinds: ['social_calendar_approval_due'],
      dryRun: true,
    }))
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      dry_run: true,
      candidate_count: 1,
      pinged_count: 0,
      candidates: [{
        id: 'calendar-recalibrated-pending',
        due_gate_window: '24h',
        gate_type: 'authorization',
        scheduled_for: scheduledFor,
      }],
      side_effects: { publish: false, external_post: false },
    })
  })

  it('does not duplicate a ping already recorded for the same recalibrated schedule', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-23T06:00:00.000Z'))
    const scheduledFor = '2026-08-23T07:30:16.971Z'
    const authorizationDueAt = '2026-08-22T07:30:16.971Z'
    mockDueGateQuery([
      {
        id: 'calendar-recalibrated-pending',
        title: 'The speed problem is becoming a trust problem',
        campaign_id: 'campaign-recalibrated',
        agent_work_item_id: 'work-social-1',
        social_content_id: null,
        channel: 'linkedin',
        campaign_phase: 'teach',
        scheduled_for: scheduledFor,
        authorization_due_at: authorizationDueAt,
        authorization_status: 'pending',
        due_status: 'due_now',
        metadata: {
          due_gate_pings: {
            '2h': {
              pinged_at: '2026-08-23T05:45:00.000Z',
              work_item_id: 'work-current-2h',
              schedule_key: `scheduled_for=${scheduledFor}|authorization_due_at=${authorizationDueAt}`,
              scheduled_for: scheduledFor,
              authorization_due_at: authorizationDueAt,
            },
          },
          calendar_recalibration: {
            recalibrated_at: '2026-08-22T02:00:00.000Z',
            prior_scheduled_for: '2026-08-19T07:30:16.971Z',
            shifted_by_ms: 4 * 24 * 60 * 60 * 1000,
          },
        },
      },
    ])

    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)

    expect(response.status).toBe(200)
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.runAgentSlackNotificationSweep).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      candidate_count: 0,
      pinged_count: 0,
      recalibrated_count: 0,
      side_effects: {
        publish: false,
        external_post: false,
        internal_work_items_created: 0,
        slack_notification_requested: false,
      },
    })
  })

  it('pages past recorded old rows so a newer actionable preparation item is not starved', async () => {
    const oldScheduledFor = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString()
    const actionableScheduledFor = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const recordedRows = Array.from({ length: 50 }, (_, index) => ({
      id: `calendar-recorded-${index}`,
      title: `Recorded preparation ${index}`,
      campaign_id: 'campaign-1',
      agent_work_item_id: null,
      social_content_id: `social-recorded-${index}`,
      channel: 'instagram',
      campaign_phase: 'teach',
      scheduled_for: oldScheduledFor,
      authorization_status: 'authorized',
      metadata: {
        publish_preparation: {
          status: 'ready', work_item_id: `work-recorded-${index}`,
          social_content_id: `social-recorded-${index}`,
          content_version: `version-${index}`,
          prepared_at: oldScheduledFor,
          source_lineage: `source-${index}`,
          evidence_version: `source-${index}`,
          source_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
          source_freshness_status: 'fresh',
          trigger_at: new Date(Date.parse(oldScheduledFor) - 6 * 86400000).toISOString(),
          scheduled_for: oldScheduledFor,
        },
      },
      social_content_queue: {
        id: `social-recorded-${index}`,
        status: 'draft',
        social_content_publishes: [],
      },
    }))
    const actionableRow = {
      id: 'calendar-actionable-newer',
      title: 'Prepare newer Instagram item',
      campaign_id: 'campaign-1',
      agent_work_item_id: null,
      social_content_id: 'social-actionable-newer',
      channel: 'instagram',
      campaign_phase: 'offer',
      scheduled_for: actionableScheduledFor,
      authorization_status: 'authorized',
      metadata: {},
      social_content_queue: {
        id: 'social-actionable-newer',
        status: 'draft',
        social_content_publishes: [],
      },
    }
    const firstPage = mockDueGateQuery(recordedRows)
    const secondPage: Record<string, unknown> = {
      not: vi.fn(() => secondPage),
      in: vi.fn(() => secondPage),
      gte: vi.fn(() => secondPage),
      lte: vi.fn(() => secondPage),
      order: vi.fn(() => secondPage),
      range: vi.fn(async () => ({ data: [actionableRow], error: null })),
    }
    const updateEq = vi.fn(async () => ({ data: null, error: null }))
    const update = vi.fn(() => ({ eq: updateEq }))
    mocks.from
      .mockReturnValueOnce({ select: vi.fn(() => firstPage) })
      .mockReturnValueOnce({ select: vi.fn(() => secondPage) })
      .mockReturnValue({ update })
    mocks.prepareCampaignReviewBatch.mockResolvedValue({
      rows: [{ id: 'calendar-actionable-newer', state: 'ready', reason: '', href: '/admin/agents/social-insights/work-actionable-newer?channel=instagram', lineage: 'source-v2' }],
      blocked_items: [],
      prepared_count: 1,
      prepared_items: [{ calendar_item_id: 'calendar-actionable-newer', social_content_id: 'social-actionable-newer', work_item_id: 'work-actionable-newer', review_path: '/admin/agents/social-insights/work-actionable-newer?channel=instagram', content_version: 'content-v2', lineage: 'source-v2' }],
    })
    mocks.runAgentSlackNotificationSweep.mockResolvedValue({ sentCount: 1, results: [{ sent: true, deliveredCalendarItemIds: ['calendar-1'], slackChannel: 'CSTAGING', slackMessageTs: '1770000000.000001' }] })

    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)

    expect(response.status).toBe(200)
    expect(firstPage.range).toHaveBeenCalledWith(0, 49)
    expect(secondPage.range).toHaveBeenCalledWith(50, 99)
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(mocks.prepareCampaignReviewBatch).toHaveBeenCalledWith('campaign-1', expect.objectContaining({ calendarItemIds: ['calendar-actionable-newer'], dueOnly: true }))
    await expect(response.json()).resolves.toMatchObject({
      scanned_count: 51,
      candidate_count: 1,
      preparation_count: 1,
      prepared: [{
        calendar_item_id: 'calendar-actionable-newer',
        social_content_id: 'social-actionable-newer',
        work_item_id: 'work-actionable-newer',
        content_version: 'content-v2',
      }],
      side_effects: { publish: false, external_post: false },
    })
  })
  it.each(['partial', 'failed', 'unlinked', 'deduped'])('records only actual rendered and linked receipts for %s delivery', async (mode) => {
    const items = Array.from({ length: 8 }, (_, index) => ({
      id: `calendar-${index}`, title: `Gate ${index}`, channel: 'linkedin', campaign_id: 'campaign-1',
      scheduled_for: new Date(Date.now() + 3600000).toISOString(), authorization_status: 'pending', metadata: {},
    }))
    const query = mockDueGateQuery(items)
    const updateEq = vi.fn(async () => ({ data: null, error: null }))
    const update = vi.fn(() => ({ eq: updateEq }))
    mocks.from.mockReturnValue({ select: vi.fn(() => query), update })
    mocks.createAgentWorkItem.mockResolvedValue({ id: 'work-1' })
    const delivered = mode === 'partial' || mode === 'deduped'
    mocks.runAgentSlackNotificationSweep.mockResolvedValue({
      ok: delivered, sentCount: mode === 'partial' ? 1 : 0,
      results: [{ sent: mode === 'partial' || mode === 'unlinked', deduped: mode === 'deduped',
        deliveredCalendarItemIds: ['calendar-0', 'calendar-1', 'calendar-2', 'calendar-3', 'calendar-4', 'foreign-id'],
        slackChannel: mode === 'unlinked' ? null : 'CSTAGING', slackMessageTs: mode === 'unlinked' ? null : '1770000000.000001' }],
    })
    const response = await POST(request('http://localhost/api/cron/social-content-calendar-due-gates', 'POST') as never)
    expect(response.status).toBe(200)
    expect(update).toHaveBeenCalledTimes(delivered ? 5 : 0)
    expect(updateEq.mock.calls.map((call) => (call as unknown[])[1])).toEqual(delivered ? items.slice(0, 5).map((item) => item.id) : [])
    expect(mocks.runAgentSlackNotificationSweep).toHaveBeenCalledWith(expect.objectContaining({ calendarItemIds: items.map((item) => item.id) }))
    expect(await response.json()).toMatchObject({ pinged_count: delivered ? 5 : 0, work_item_count: 8, notification_incomplete: true })
  })

  it('rejects ambiguous hosted provenance before calendar reads or writes', async () => {
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('NEXT_PUBLIC_APP_ENV', '')
    vi.stubEnv('APP_ENV', '')
    const response = await GET(request('http://localhost/api/cron/social-content-calendar-due-gates') as never)
    expect(response.status).toBe(500)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
  })

})
