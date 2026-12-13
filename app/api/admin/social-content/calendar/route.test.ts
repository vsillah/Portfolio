import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  verifyAdmin: vi.fn(),
  isAuthError: vi.fn(),
  from: vi.fn(),
}))

vi.mock('@/lib/auth-server', () => ({
  verifyAdmin: mocks.verifyAdmin,
  isAuthError: mocks.isAuthError,
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: { from: mocks.from },
}))

import { GET, POST } from './route'
import { EVIDENCE_REPAIR_CANARY } from '@/lib/evidence-repair-canary'

function request(url: string, body?: Record<string, unknown>) {
  return new Request(url, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer admin-token', 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
}

function listQuery(data: unknown[] = []) {
  const query: Record<string, unknown> = {
    data,
    error: null,
    count: data.length,
    order: vi.fn(() => query),
    range: vi.fn(() => query),
    not: vi.fn(() => query),
    eq: vi.fn(() => query),
    gte: vi.fn(() => query),
    lte: vi.fn(() => query),
    lt: vi.fn(() => query),
  }
  mocks.from.mockReturnValue({ select: vi.fn(() => query) })
  return query
}

describe('/api/admin/social-content/calendar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin-user' } })
    mocks.isAuthError.mockReturnValue(false)
  })

  it('requires admin auth when listing calendar items', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Unauthorized', status: 401 })
    mocks.isAuthError.mockReturnValue(true)

    const response = await GET(request('http://localhost/api/admin/social-content/calendar') as never)

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('reports an unavailable source instead of presenting a false empty calendar', async () => {
    const query = listQuery()
    query.error = { code: 'PGRST205', message: 'table unavailable' }
    const response = await GET(request('http://localhost/api/admin/social-content/calendar?include_agentified_drafts=1') as never)
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: expect.stringContaining('source is unavailable') })
  })

  it('returns a legitimate empty source with a zero total', async () => {
    listQuery()
    const response = await GET(request('http://localhost/api/admin/social-content/calendar') as never)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ items: [], page: { total: 0, next_offset: null } })
  })

  it('projects the exact X regression row from the authenticated source', async () => {
    const row = {
      id: 'af8ed285-69f4-4036-8201-1aa66827bb48',
      social_content_id: 'd0046271-92ba-4c7f-a009-197b44562f48',
      title: 'What decision are we producing around?', channel: 'x',
      metadata: { content_format: 'text_only', copy_sha256: '27bb316edd3e3f772d05031e44a38cc4966cfa15b6076b027a0d812ada59e29b' },
    }
    listQuery([row])
    const response = await GET(request('http://localhost/api/admin/social-content/calendar') as never)
    expect(mocks.verifyAdmin).toHaveBeenCalled()
    expect(await response.json()).toMatchObject({ items: [row], page: { total: 1 } })
  })

  it('filters by campaign, channel, phase, due window, and authorization state', async () => {
    const query = listQuery([{ id: 'calendar-1', title: 'Tease item' }])

    const response = await GET(request(
      'http://localhost/api/admin/social-content/calendar?campaign_id=campaign-1&channel=youtube_shorts&campaign_phase=teach&authorization_status=pending&due_window=24h',
    ) as never)

    expect(response.status).toBe(200)
    expect(mocks.from).toHaveBeenCalledWith('social_content_calendar_items')
    expect(query.eq).toHaveBeenCalledWith('campaign_id', 'campaign-1')
    expect(query.eq).toHaveBeenCalledWith('channel', 'youtube_shorts')
    expect(query.eq).toHaveBeenCalledWith('campaign_phase', 'teach')
    expect(query.eq).toHaveBeenCalledWith('authorization_status', 'pending')
    expect(query.gte).toHaveBeenCalledWith('scheduled_for', expect.any(String))
    expect(query.lte).toHaveBeenCalledWith('scheduled_for', expect.any(String))
    expect(await response.json()).toMatchObject({
      items: [{ id: 'calendar-1' }],
      side_effects: { publish: false, external_post: false },
    })
  })

  it('supports the bounded 500-row research lineage lookup', async () => {
    const query = listQuery()

    const response = await GET(request(
      'http://localhost/api/admin/social-content/calendar?limit=999',
    ) as never)

    expect(response.status).toBe(200)
    expect(query.range).toHaveBeenCalledWith(0, 499)
  })

  it('keeps 90 canonical persisted releases plus ten immutable Agentified drafts after canary exclusion', async () => {
    const persisted = Array.from({ length: 90 }, (_, index) => ({
      id: `historical-or-live-${index}`,
      scheduled_for: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      metadata: {},
    }))
    const retained = EVIDENCE_REPAIR_CANARY.calendarIds.map((id, index) => ({
      id, scheduled_for: new Date(Date.UTC(2026, 4, index + 1)).toISOString(), metadata: {},
    }))
    let rows = [...persisted, ...retained]
    let start = 0
    let end = 99
    const query: Record<string, unknown> = {
      not: vi.fn((_column: string, _operator: string, value: string) => {
        const excluded = new Set(value.slice(1, -1).split(','))
        rows = rows.filter(row => !excluded.has(row.id))
        return query
      }),
      order: vi.fn(() => query),
      range: vi.fn((from: number, to: number) => { start = from; end = to; return query }),
      then: (resolve: (value: unknown) => void) => resolve({ data: rows.slice(start, end + 1), count: rows.length, error: null }),
    }
    mocks.from.mockReturnValue({ select: vi.fn(() => query) })

    const response = await GET(request('http://localhost/api/admin/social-content/calendar?limit=100&include_agentified_drafts=1') as never)
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.page.total).toBe(90)
    expect(query.not).toHaveBeenCalledWith('id', 'in', `(${EVIDENCE_REPAIR_CANARY.calendarIds.join(',')})`)
    expect(body.items).toHaveLength(100)
    expect(body.items.filter((item: { id: string }) => item.id.startsWith('historical-or-live-'))).toHaveLength(90)
    expect(body.items.every((item: { id: string }) => !EVIDENCE_REPAIR_CANARY.calendarIds.includes(item.id as typeof EVIDENCE_REPAIR_CANARY.calendarIds[number]))).toBe(true)
    expect(body.side_effects).toEqual(expect.objectContaining({ publish: false, external_post: false }))
  })

  it('returns only claim state and time from linked work metadata', async () => {
    listQuery([{
      id: 'calendar-claim', channel: 'linkedin', scheduled_for: '2026-11-30T15:00:00.000Z',
      agent_work_items: {
        id: 'work-1', title: 'Draft', status: 'in_progress', priority: 'high',
        metadata: { private_note: 'do not expose', rolling_review_claims: { linkedin: {
          status: 'preparing', claimed_at: '2026-11-24T14:58:00.000Z', claim_token: 'private-token',
        } } },
      },
    }])
    const body = await (await GET(request('http://localhost/api/admin/social-content/calendar') as never)).json()
    expect(body.items[0].agent_work_items).toEqual({
      id: 'work-1', title: 'Draft', status: 'in_progress', priority: 'high',
      preparation_claim: { status: 'preparing', claimed_at: '2026-11-24T14:58:00.000Z' },
    })
    expect(JSON.stringify(body)).not.toContain('private-token')
    expect(JSON.stringify(body)).not.toContain('do not expose')
  })

  it('pages more than 100 persisted releases without gaps or duplicates', async () => {
    const rows = Array.from({ length: 125 }, (_, index) => ({
      id: `release-${String(index).padStart(3, '0')}`,
      scheduled_for: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      metadata: {},
    }))
    let start = 0
    let end = 0
    const query: Record<string, unknown> = {
      order: vi.fn(() => query),
      range: vi.fn((from: number, to: number) => { start = from; end = to; return query }),
      not: vi.fn(() => query),
      then: (resolve: (value: unknown) => void) => resolve({ data: rows.slice(start, end + 1), count: rows.length, error: null }),
    }
    mocks.from.mockReturnValue({ select: vi.fn(() => query) })

    const first = await (await GET(request('http://localhost/api/admin/social-content/calendar?limit=100&offset=0') as never)).json()
    const second = await (await GET(request('http://localhost/api/admin/social-content/calendar?limit=100&offset=100') as never)).json()

    expect(first.page).toEqual({ offset: 0, limit: 100, total: 125, next_offset: 100 })
    expect(second.page).toEqual({ offset: 100, limit: 100, total: 125, next_offset: null })
    expect([...first.items, ...second.items].map((item: { id: string }) => item.id)).toEqual(rows.map((row) => row.id))
    expect(query.order).toHaveBeenCalledWith('id', { ascending: true })
  })

  it('projects ten inactive Agentified Drafts only for the calendar review request', async () => {
    listQuery()
    const response = await GET(request(
      'http://localhost/api/admin/social-content/calendar?include_agentified_drafts=1',
    ) as never)
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.items).toHaveLength(10)
    expect(new Set(body.items.map((item: { id: string }) => item.id)).size).toBe(10)
    expect(body.items.every((item: { authorization_status: string; autonomy_eligible: boolean; metadata: { external_execution_enabled: boolean } }) =>
      item.authorization_status === 'draft' && item.autonomy_eligible === false && item.metadata.external_execution_enabled === false)).toBe(true)
    const carousel = body.items.find((item: { metadata: { agentified_asset_id: string } }) => item.metadata.agentified_asset_id === 'AW-IG-CAR-01')
    expect(carousel.metadata.approved_source_copy).toContain('## AW-IG-CAR-01')
    expect(carousel.metadata.copy_sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(carousel.metadata.preview_media).toHaveLength(7)
  })

  it('preserves a persisted AW-REEL-02 owner and suppresses the duplicate draft projection', async () => {
    const persisted = {
      id: 'db-row',
      title: 'Agentified L16 makes missing evidence and human disposition visible',
      channel: 'youtube_shorts',
      scheduled_for: '2026-12-14T17:00:00.000Z',
      authorization_status: 'pending',
      autonomy_eligible: false,
      metadata: {
        agentified_asset_id: 'AW-REEL-02',
        campaign_slug: 'agentified-trust-scale-2026-07',
        external_execution_enabled: false,
        external_action_locks: { upload: true, schedule: true, publish: true, send: true },
      },
    }
    listQuery([persisted])

    const first = await GET(request(
      'http://localhost/api/admin/social-content/calendar?include_agentified_drafts=1',
    ) as never)
    const second = await GET(request(
      'http://localhost/api/admin/social-content/calendar?include_agentified_drafts=1',
    ) as never)
    const firstBody = await first.json()
    const secondBody = await second.json()

    expect(first.status).toBe(200)
    expect(firstBody.items).toHaveLength(10)
    expect(firstBody.items.find((item: { id: string }) => item.id === 'db-row')).toEqual(persisted)
    expect(firstBody.items.filter((item: { metadata?: { agentified_asset_id?: string } }) =>
      item.metadata?.agentified_asset_id === 'AW-REEL-02')).toHaveLength(1)
    expect(firstBody.items.filter((item: { id?: string; metadata?: { agentified_asset_id?: string } }) =>
      item.metadata?.agentified_asset_id === 'AW-REEL-02' && item.id !== 'db-row')).toHaveLength(0)
    expect(firstBody.items.filter((item: { id: string }) => item.id.startsWith('agentified-draft:')))
      .toHaveLength(9)
    expect(firstBody.items.filter((item: { id: string }) => item.id.startsWith('agentified-draft:'))
      .every((item: { metadata: { external_execution_enabled: boolean; external_action_locks: Record<string, boolean> } }) =>
        item.metadata.external_execution_enabled === false
        && Object.values(item.metadata.external_action_locks).every((locked) => locked === true))).toBe(true)
    expect(secondBody.items.map((item: { id: string }) => item.id)).toEqual(firstBody.items.map((item: { id: string }) => item.id))
    expect(mocks.from).toHaveBeenCalledTimes(2)
  })

  it('creates a pending calendar item without external side effects', async () => {
    const single = vi.fn(async () => ({
      data: { id: 'calendar-new', title: 'Teach item', authorization_status: 'pending' },
      error: null,
    }))
    const select = vi.fn(() => ({ single }))
    const insert = vi.fn(() => ({ select }))
    mocks.from.mockReturnValue({ insert })

    const response = await POST(request('http://localhost/api/admin/social-content/calendar', {
      campaign_id: 'campaign-1',
      title: 'Teach item',
      channel: 'linkedin',
      campaign_phase: 'teach',
      scheduled_for: '2026-06-25T14:00:00.000Z',
      planned_angle: 'Teach the campaign framework.',
    }) as never)

    expect(response.status).toBe(201)
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      campaign_id: 'campaign-1',
      title: 'Teach item',
      channel: 'linkedin',
      campaign_phase: 'teach',
      authorization_status: 'pending',
      autonomy_eligible: false,
      created_by: 'admin-user',
      metadata: expect.objectContaining({
        external_execution_enabled: false,
      }),
    }))
    expect(await response.json()).toMatchObject({
      ok: true,
      item: { id: 'calendar-new' },
      side_effects: {
        provider_generation: false,
        upload: false,
        publish: false,
        external_post: false,
      },
    })
  })
})
