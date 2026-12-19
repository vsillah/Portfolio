import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  createAgentWorkItem: vi.fn(),
  currentBrainReceipts: vi.fn(),
  loadFacebookResearchEvidence: vi.fn(),
  verifyFacebookEvidence: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: { from: mocks.from },
}))

vi.mock('@/lib/agent-work-items', () => ({
  createAgentWorkItem: mocks.createAgentWorkItem,
}))
vi.mock('./social-open-brain', async (importOriginal) => ({
  ...await importOriginal<typeof import('./social-open-brain')>(),
  currentBrainReceipts: mocks.currentBrainReceipts,
  brainCitation: (row: { receipt_id: string }) => ({ receipt_id: row.receipt_id }),
  BRAIN_REQUIRED: 'Approved Open Brain evidence required',
}))
vi.mock('./social-facebook-evidence', () => ({
  loadFacebookResearchEvidence: mocks.loadFacebookResearchEvidence,
  verifyFacebookEvidence: mocks.verifyFacebookEvidence,
}))

import {
  authorizeCalendarDraftHandoff,
  rejectCalendarDraftHandoff,
} from './social-content-calendar-handoff'

const auth = { user: { id: 'admin-user' } }

function baseCalendarItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'calendar-1',
    campaign_id: 'campaign-1',
    agent_work_item_id: 'work-source-1',
    social_content_id: null,
    channel: 'linkedin',
    campaign_phase: 'teach',
    title: 'Explain approval gates',
    planned_angle: 'Show why internal draft handoffs reduce publish risk.',
    scheduled_for: '2026-06-25T15:00:00.000Z',
    due_status: 'due_soon',
    authorization_status: 'pending',
    authorization_due_at: '2026-06-24T15:00:00.000Z',
    last_pinged_at: null,
    autonomy_eligible: false,
    metadata: { existing: true },
    created_by: 'admin-user',
    created_at: '2026-06-24T10:00:00.000Z',
    updated_at: '2026-06-24T10:00:00.000Z',
    attraction_campaigns: {
      id: 'campaign-1',
      name: 'Approval Gates Campaign',
      slug: 'approval-gates',
      status: 'active',
      starts_at: '2026-06-24T00:00:00.000Z',
      ends_at: '2026-07-01T00:00:00.000Z',
    },
    agent_work_items: null,
    social_content_queue: null,
    ...overrides,
  }
}

function mockReadCalendarItem(item: Record<string, unknown>) {
  const single = vi.fn(async () => ({ data: item, error: null }))
  const eq = vi.fn(() => ({ single }))
  const select = vi.fn(() => ({ eq }))
  mocks.from.mockReturnValueOnce({ select })
  return { select, eq, single }
}

function mockExistingDraftLookup(data: Record<string, unknown> | null) {
  const maybeSingle = vi.fn(async () => ({ data, error: null }))
  const contains = vi.fn(() => ({ maybeSingle }))
  const select = vi.fn(() => ({ contains }))
  mocks.from.mockReturnValueOnce({ select })
  return { select, contains, maybeSingle }
}

function mockDraftInsert(id = 'social-draft-1') {
  const single = vi.fn(async () => ({ data: { id }, error: null }))
  const select = vi.fn(() => ({ single }))
  const insert = vi.fn(() => ({ select }))
  mocks.from.mockReturnValueOnce({ insert })
  return { insert, select, single }
}

function mockCalendarUpdate(data: Record<string, unknown>) {
  const single = vi.fn(async () => ({ data, error: null }))
  const select = vi.fn(() => ({ single }))
  const is = vi.fn(() => ({ select, eq }))
  const eq = vi.fn(() => ({ select, eq, is }))
  const update = vi.fn(() => ({ eq }))
  mocks.from.mockReturnValueOnce({ update })
  return { update, eq, select, single }
}

describe('social-content-calendar-handoff', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-24T10:00:00.000Z'))
    mocks.createAgentWorkItem.mockResolvedValue({ id: 'work-handoff-1' })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('authorizes a LinkedIn item by creating an internal draft and deduped handoff work item', async () => {
    const item = baseCalendarItem()
    mockReadCalendarItem(item)
    mockExistingDraftLookup(null)
    const draftInsert = mockDraftInsert('social-draft-1')
    const calendarUpdate = mockCalendarUpdate({
      ...item,
      authorization_status: 'authorized',
      social_content_id: 'social-draft-1',
    })

    const result = await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(draftInsert.insert).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'linkedin',
      status: 'draft',
      scheduled_for: null,
      target_platforms: ['linkedin'],
      rag_context: expect.objectContaining({
        source: 'social_content_calendar_authorization',
        calendar_item_id: 'calendar-1',
        campaign_id: 'campaign-1',
        campaign_name: 'Approval Gates Campaign',
        authorization_status: 'authorized',
        authorized_at: '2026-06-24T10:00:00.000Z',
        authorized_by: 'admin-user',
        publish_gate: 'draft_only',
        external_execution_enabled: false,
        platform_submission_orchestration: expect.objectContaining({
          anyAutomaticSubmissionAvailable: false,
          platforms: expect.arrayContaining([
            expect.objectContaining({
              platform: 'linkedin',
              automaticSubmissionSupported: true,
            }),
          ]),
        }),
      }),
    }))
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      priority: 'high',
      status: 'queued',
      ownerAgentKey: 'content-repurposing',
      source: {
        type: 'social_content_calendar_authorization',
        id: 'calendar-1',
        label: 'Explain approval gates',
      },
      metadata: expect.objectContaining({
        social_content_id: 'social-draft-1',
        draft_handoff_only: true,
        external_execution_enabled: false,
        platform_submission_orchestration: expect.objectContaining({
          sideEffectsUntilFinalGate: {
            providerGeneration: false,
            upload: false,
            externalSchedule: false,
            publish: false,
            externalPost: false,
          },
        }),
        side_effects: expect.objectContaining({
          provider_generation: false,
          upload: false,
          external_schedule: false,
          publish: false,
          external_post: false,
          social_content_draft_created: true,
        }),
      }),
      idempotencyKey: 'social-content-calendar-draft-handoff:calendar-1',
    }))
    expect(calendarUpdate.update).toHaveBeenCalledWith(expect.objectContaining({
      authorization_status: 'authorized',
      social_content_id: 'social-draft-1',
      metadata: expect.objectContaining({
        existing: true,
        authorized_at: '2026-06-24T10:00:00.000Z',
        authorized_by: 'admin-user',
        draft_handoff_only: true,
        external_execution_enabled: false,
        platform_draft_handoff: expect.objectContaining({
          kind: 'linkedin_social_content_draft',
          work_item_id: 'work-handoff-1',
          social_content_id: 'social-draft-1',
        }),
        platform_submission_orchestration: expect.objectContaining({
          platforms: expect.arrayContaining([
            expect.objectContaining({ platform: 'linkedin' }),
          ]),
        }),
      }),
    }))
    expect(result).toMatchObject({
      socialContentId: 'social-draft-1',
      handoffWorkItemId: 'work-handoff-1',
      handoffKind: 'linkedin_social_content_draft',
    })
  })

  it('preserves an authoritative text-only X binding with every external action closed', async () => {
    const item = baseCalendarItem({ channel: 'x', metadata: { visual_asset_binding: { kind: 'text_only', primary_asset: null } } })
    mockReadCalendarItem(item)
    mockExistingDraftLookup(null)
    const draftInsert = mockDraftInsert()
    mockCalendarUpdate({ ...item, authorization_status: 'authorized', social_content_id: 'social-draft-1' })

    await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(draftInsert.insert).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'x',
      status: 'draft',
      content_format: 'text_only',
      image_prompt: null,
      scheduled_for: null,
      rag_context: expect.objectContaining({
        external_execution_enabled: false,
        platform_submission_orchestration: expect.objectContaining({
          sideEffectsUntilFinalGate: {
            providerGeneration: false,
            upload: false,
            externalSchedule: false,
            publish: false,
            externalPost: false,
          },
        }),
      }),
    }))
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        external_execution_enabled: false,
        side_effects: expect.objectContaining({
          provider_generation: false,
          upload: false,
          external_schedule: false,
          publish: false,
          external_post: false,
        }),
      }),
    }))
  })

  it.each(['single_image', 'carousel'] as const)('preserves an authoritative %s calendar format', async (kind) => {
    const item = baseCalendarItem({ metadata: { visual_asset_binding: { kind, primary_asset: 'approved-asset.png' } } })
    mockReadCalendarItem(item)
    mockExistingDraftLookup(null)
    const draftInsert = mockDraftInsert()
    mockCalendarUpdate({ ...item, authorization_status: 'authorized', social_content_id: 'social-draft-1' })

    await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(draftInsert.insert).toHaveBeenCalledWith(expect.objectContaining({ content_format: kind }))
  })

  it.each([
    { kind: 'text_only', primary_asset: 'unapproved.png' },
    { kind: 'video', primary_asset: null },
    { kind: 'text-only', primary_asset: null },
  ])('rejects an invalid authoritative binding without creating a draft', async (visual_asset_binding) => {
    const item = baseCalendarItem({ channel: 'x', metadata: { visual_asset_binding } })
    mockReadCalendarItem(item)
    mockExistingDraftLookup(null)

    await expect(authorizeCalendarDraftHandoff('calendar-1', auth)).rejects.toThrow('unsupported format or asset')
    expect(mocks.from).toHaveBeenCalledTimes(2)
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
  })

  it('reuses an existing LinkedIn draft instead of inserting a duplicate', async () => {
    const item = baseCalendarItem()
    mockReadCalendarItem(item)
    const lookup = mockExistingDraftLookup({ id: 'social-existing-1' })
    const calendarUpdate = mockCalendarUpdate({
      ...item,
      authorization_status: 'authorized',
      social_content_id: 'social-existing-1',
    })

    const result = await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(lookup.contains).toHaveBeenCalledWith('rag_context', {
      source: 'social_content_calendar_authorization',
      calendar_item_id: 'calendar-1',
    })
    expect(mocks.from.mock.calls.map((call) => call[0])).toEqual([
      'social_content_calendar_items',
      'social_content_queue',
      'social_content_calendar_items',
    ])
    expect(calendarUpdate.update).toHaveBeenCalledWith(expect.objectContaining({
      social_content_id: 'social-existing-1',
    }))
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ social_content_id: 'social-existing-1' }),
    }))
    expect(result.socialContentId).toBe('social-existing-1')
  })

  it('treats already-authorized calendar handoffs as idempotent without new drafts or work items', async () => {
    const item = baseCalendarItem({
      authorization_status: 'authorized',
      social_content_id: 'social-existing-1',
      metadata: {
        platform_draft_handoff: {
          kind: 'linkedin_social_content_draft',
          work_item_id: 'work-existing-1',
          social_content_id: 'social-existing-1',
        },
      },
    })
    mockReadCalendarItem(item)

    const result = await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(mocks.from).toHaveBeenCalledTimes(1)
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      socialContentId: 'social-existing-1',
      handoffWorkItemId: 'work-existing-1',
      handoffKind: 'linkedin_social_content_draft',
      alreadyAuthorized: true,
    })
  })

  it('authorizes YouTube Shorts calendar items by creating a gated YouTube Social Content draft', async () => {
    const item = baseCalendarItem({
      channel: 'youtube_shorts',
      social_content_id: null,
    })
    mockReadCalendarItem(item)
    mockExistingDraftLookup(null)
    const draftInsert = mockDraftInsert('youtube-draft-1')
    const calendarUpdate = mockCalendarUpdate({
      ...item,
      authorization_status: 'authorized',
      social_content_id: 'youtube-draft-1',
    })

    const result = await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(draftInsert.insert).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'youtube',
      status: 'draft',
      target_platforms: ['youtube'],
      youtube_title: 'Short: Explain approval gates',
      youtube_description: expect.stringContaining('Final video, thumbnail, privacy, and platform submission approvals remain required before upload.'),
      scheduled_for: null,
      rag_context: expect.objectContaining({
        source: 'social_content_calendar_authorization',
        calendar_item_id: 'calendar-1',
        publish_gate: 'platform_review_gated',
        external_execution_enabled: false,
        youtube_release: expect.objectContaining({
          release_type: 'short',
          source_calendar_channel: 'youtube_shorts',
          thumbnail_ready: false,
          final_video_status: 'not_started',
          target_platforms: ['youtube'],
        }),
      }),
    }))
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      objective: expect.stringContaining('Continue in the Social Content draft at /admin/social-content/youtube-draft-1.'),
      metadata: expect.objectContaining({
        channel: 'youtube_shorts',
        social_content_id: 'youtube-draft-1',
        external_execution_enabled: false,
        side_effects: expect.objectContaining({
          publish: false,
          external_post: false,
          social_content_draft_created: true,
        }),
      }),
    }))
    expect(calendarUpdate.update).toHaveBeenCalledWith(expect.objectContaining({
      authorization_status: 'authorized',
      social_content_id: 'youtube-draft-1',
      metadata: expect.objectContaining({
        platform_draft_handoff: expect.objectContaining({
          kind: 'youtube_social_content_draft',
          social_content_id: 'youtube-draft-1',
        }),
        platform_submission_orchestration: expect.objectContaining({
          platforms: expect.arrayContaining([
            expect.objectContaining({
              platform: 'youtube',
              automaticSubmissionSupported: true,
            }),
          ]),
        }),
      }),
    }))
    expect(result).toMatchObject({
      socialContentId: 'youtube-draft-1',
      handoffKind: 'youtube_social_content_draft',
    })
  })

  it('authorizes X calendar items by creating a gated X Social Content draft', async () => {
    const item = baseCalendarItem({
      channel: 'x',
      social_content_id: null,
    })
    mockReadCalendarItem(item)
    mockExistingDraftLookup(null)
    const draftInsert = mockDraftInsert('x-draft-1')
    const calendarUpdate = mockCalendarUpdate({
      ...item,
      authorization_status: 'authorized',
      social_content_id: 'x-draft-1',
    })

    const result = await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(draftInsert.insert).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'x',
      status: 'draft',
      target_platforms: ['x'],
      scheduled_for: null,
      rag_context: expect.objectContaining({
        source: 'social_content_calendar_authorization',
        calendar_item_id: 'calendar-1',
        publish_gate: 'platform_review_gated',
        external_execution_enabled: false,
        platform_submission_orchestration: expect.objectContaining({
          anyAutomaticSubmissionAvailable: false,
          platforms: expect.arrayContaining([
            expect.objectContaining({
              platform: 'x',
              automaticSubmissionSupported: true,
            }),
          ]),
        }),
      }),
    }))
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      objective: expect.stringContaining('Continue in the Social Content draft at /admin/social-content/x-draft-1.'),
      metadata: expect.objectContaining({
        channel: 'x',
        social_content_id: 'x-draft-1',
        external_execution_enabled: false,
        side_effects: expect.objectContaining({
          publish: false,
          external_post: false,
          social_content_draft_created: true,
        }),
      }),
    }))
    expect(calendarUpdate.update).toHaveBeenCalledWith(expect.objectContaining({
      authorization_status: 'authorized',
      social_content_id: 'x-draft-1',
      metadata: expect.objectContaining({
        platform_draft_handoff: expect.objectContaining({
          kind: 'x_social_content_draft',
          social_content_id: 'x-draft-1',
        }),
        platform_submission_orchestration: expect.objectContaining({
          platforms: expect.arrayContaining([
            expect.objectContaining({ platform: 'x' }),
          ]),
        }),
      }),
    }))
    expect(result).toMatchObject({
      socialContentId: 'x-draft-1',
      handoffKind: 'x_social_content_draft',
    })
  })

  it('authorizes only a source-bound Facebook handoff and checks its saved queue before calendar CAS', async () => {
    const receiptId = 'coverage:' + '7'.repeat(32)
    const item = baseCalendarItem({
      channel: 'facebook',
      social_content_id: null,
      metadata: { open_brain_receipt_id: receiptId, facebook_evidence: { owner_id: auth.user.id } },
    })
    mocks.currentBrainReceipts.mockResolvedValue([{ receipt_id: receiptId }])
    mocks.loadFacebookResearchEvidence.mockResolvedValue({ packet: { id: 'research-1', platform: 'facebook' },
      binding: { owner_id: auth.user.id, queue_seed_version: item.updated_at } })
    mocks.verifyFacebookEvidence.mockResolvedValue('a'.repeat(64))
    mockReadCalendarItem(item)
    mocks.from.mockReturnValueOnce({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) })
    mockExistingDraftLookup(null)
    const draftInsert = mockDraftInsert('facebook-draft-1')
    mocks.createAgentWorkItem.mockResolvedValue({ id: 'work-handoff-1', metadata: {} })
    mocks.from.mockReturnValueOnce({ select: () => ({ eq: () => ({ single: async () => ({
      data: { id: 'facebook-draft-1', platform: 'facebook' }, error: null,
    }) }) }) })
    const calendarUpdate = mockCalendarUpdate({
      ...item,
      authorization_status: 'authorized',
      social_content_id: 'facebook-draft-1',
    })

    const result = await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(draftInsert.insert).toHaveBeenCalledWith(expect.objectContaining({
      platform: 'facebook',
      status: 'draft',
      target_platforms: ['facebook'],
      scheduled_for: null,
      rag_context: expect.objectContaining({
        facebook_evidence_seed_version: item.updated_at,
        publish_gate: 'platform_review_gated',
        external_execution_enabled: false,
        platform_submission_orchestration: expect.objectContaining({
          platforms: expect.arrayContaining([
            expect.objectContaining({
              platform: 'facebook',
              automaticSubmissionSupported: true,
            }),
          ]),
        }),
      }),
    }))
    expect(result).toMatchObject({
      socialContentId: 'facebook-draft-1',
      handoffKind: 'facebook_social_content_draft',
    })
    expect(mocks.verifyFacebookEvidence).toHaveBeenCalledOnce()
    expect(calendarUpdate.update).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ facebook_evidence_digest: 'a'.repeat(64) }),
    }))
  })

  it('blocks Facebook without a selected protected source before creating a draft', async () => {
    mockReadCalendarItem(baseCalendarItem({ channel: 'facebook' }))
    await expect(authorizeCalendarDraftHandoff('calendar-1', auth)).rejects.toThrow()
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
  })

  it('does not adopt an orphan Facebook work item', async () => {
    const receiptId = 'coverage:' + '7'.repeat(32)
    mockReadCalendarItem(baseCalendarItem({ channel: 'facebook', metadata: {
      open_brain_receipt_id: receiptId, facebook_evidence: { owner_id: auth.user.id },
    } }))
    mocks.currentBrainReceipts.mockResolvedValue([{ receipt_id: receiptId }])
    mocks.loadFacebookResearchEvidence.mockResolvedValue({ packet: { id: 'research-1' } })
    mocks.from.mockReturnValueOnce({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'orphan-1' }, error: null }) }) }) })
    await expect(authorizeCalendarDraftHandoff('calendar-1', auth)).rejects.toThrow('existing Facebook work handoff')
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
  })

  it('keeps unsupported channels as planning-only handoffs without social queue inserts', async () => {
    const item = baseCalendarItem({
      channel: 'thumbnail',
      social_content_id: null,
    })
    mockReadCalendarItem(item)
    const calendarUpdate = mockCalendarUpdate({
      ...item,
      authorization_status: 'authorized',
    })

    const result = await authorizeCalendarDraftHandoff('calendar-1', auth)

    expect(mocks.from).toHaveBeenCalledTimes(2)
    expect(mocks.createAgentWorkItem).toHaveBeenCalledWith(expect.objectContaining({
      objective: expect.stringContaining('planning/export-readiness inputs only'),
      metadata: expect.objectContaining({
        channel: 'thumbnail',
        social_content_id: null,
        external_execution_enabled: false,
        side_effects: expect.objectContaining({
          publish: false,
          external_post: false,
          social_content_draft_created: false,
        }),
      }),
    }))
    expect(calendarUpdate.update).toHaveBeenCalledWith(expect.objectContaining({
      authorization_status: 'authorized',
      social_content_id: null,
      metadata: expect.objectContaining({
        platform_draft_handoff: expect.objectContaining({
          kind: 'channel_planning_handoff',
          social_content_id: null,
        }),
        platform_submission_orchestration: expect.objectContaining({
          platforms: [],
        }),
      }),
    }))
    expect(result).toMatchObject({
      socialContentId: null,
      handoffKind: 'channel_planning_handoff',
    })
  })

  it('records optional feedback and manual recovery without inventing revision work', async () => {
    const item = baseCalendarItem({ social_content_id: 'social-draft-1' })
    mockReadCalendarItem(item)
    const calendarUpdate = mockCalendarUpdate({ ...item, authorization_status: 'rejected' })
    const result = await rejectCalendarDraftHandoff({ id: 'calendar-1', decisionNote: 'Strengthen the source boundary.', auth })
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(calendarUpdate.update).toHaveBeenCalledWith(expect.objectContaining({
      authorization_status: 'rejected',
      metadata: expect.objectContaining({
        authorization_decision_note: 'Strengthen the source boundary.',
        returned_to_shaka: false,
        revision_work_item_id: null,
        revision_recovery: expect.objectContaining({ state: 'blocked', worker: 'not_configured', review_path: '/admin/social-content/social-draft-1?step=copy#social-copy-gate' }),
      }),
    }))
    expect(calendarUpdate.eq).toHaveBeenCalledWith('authorization_status', 'pending')
    expect(calendarUpdate.eq).toHaveBeenCalledWith('updated_at', item.updated_at)
    expect(result.revisionWorkItemId).toBeNull()
  })

  it('treats already-rejected calendar handoffs as idempotent without duplicate revision work', async () => {
    const item = baseCalendarItem({
      authorization_status: 'rejected',
      metadata: {
        revision_work_item_id: 'work-revision-existing',
      },
    })
    mockReadCalendarItem(item)

    const result = await rejectCalendarDraftHandoff({
      id: 'calendar-1',
      decisionNote: 'Still needs revision.',
      auth,
    })

    expect(mocks.from).toHaveBeenCalledTimes(1)
    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      revisionWorkItemId: 'work-revision-existing',
      alreadyRejected: true,
    })
  })

  it('blocks Slack-style reject attempts after a calendar handoff is already authorized', async () => {
    const item = baseCalendarItem({
      authorization_status: 'authorized',
      social_content_id: 'social-existing-1',
    })
    mockReadCalendarItem(item)

    await expect(rejectCalendarDraftHandoff({
      id: 'calendar-1',
      decisionNote: 'Reject stale button.',
      auth,
    })).rejects.toThrow('Calendar item is already authorized')

    expect(mocks.createAgentWorkItem).not.toHaveBeenCalled()
  })
})
