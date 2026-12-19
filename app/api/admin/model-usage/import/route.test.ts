import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  verifyAdmin: vi.fn(),
  isAuthError: vi.fn(),
  fromMock: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  inIds: vi.fn(),
  insertMock: vi.fn(),
}))

vi.mock('@/lib/auth-server', () => ({
  verifyAdmin: mocks.verifyAdmin,
  isAuthError: mocks.isAuthError,
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: {
    from: mocks.fromMock,
  },
}))

import { buildModelUsageImportPlan } from '@/lib/model-usage'
import { buildModelUsageImportPacketFromRequest } from '@/lib/model-usage-source-readers'
import { POST } from './route'

function request(body: unknown) {
  return new Request('http://localhost/api/admin/model-usage/import', {
    method: 'POST',
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const packet = {
  events: [{
    occurredAt: '2026-06-06T12:00:00.000Z',
    provider: 'codex',
    runtime: 'codex',
    model: 'gpt-5-codex',
    taskCategory: 'coding',
    inputTokens: 1000,
    outputTokens: 200,
    sourceTrace: { type: 'codex_session_import', id: 'session-1' },
  }],
  subscriptionAllocations: [{
    provider: 'codex',
    runtime: 'any',
    accountLabel: 'Codex subscription',
    monthlyCostUsd: 20,
    periodStart: '2026-06-01T00:00:00.000Z',
    periodEnd: '2026-06-30T23:59:59.999Z',
  }],
} as const

describe('POST /api/admin/model-usage/import', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin-user' } })
    mocks.isAuthError.mockReturnValue(false)
    mocks.fromMock.mockReturnValue({ insert: mocks.insertMock, select: mocks.select })
    mocks.select.mockReturnValue({ eq: mocks.eq })
    mocks.eq.mockReturnValue({ in: mocks.inIds })
    mocks.inIds.mockResolvedValue({ data: [], error: null })
    mocks.insertMock.mockResolvedValue({ error: null })
  })

  it.each([true, false])('requires admin auth before database access (dryRun=%s)', async dryRun => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Unauthorized', status: 401 })
    mocks.isAuthError.mockReturnValue(true)

    const response = await POST(request({ ...packet, dryRun }) as never)

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    expect(mocks.fromMock).not.toHaveBeenCalled()
  })

  it('dry-runs import packets without database writes', async () => {
    const response = await POST(request({ ...packet, dryRun: true }) as never)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({
      ok: true,
      dryRun: true,
      eventCount: 1,
      subscriptionAllocationCount: 1,
    })
    expect(body.warnings).toEqual([])
    expect(mocks.inIds).toHaveBeenCalledWith('source_id', ['session-1'])
    expect(mocks.insertMock).not.toHaveBeenCalled()
  })

  it('warns once per imported Codex session while preserving mixed packet counts and missing cost', async () => {
    const sessions = [
      { session_id: 'sol-low', model: 'gpt-6.2-sol', reasoning_effort: 'low', total_tokens: 167744 },
      { session_id: 'astra-high', model: 'gpt-6.3-astra', reasoning_effort: 'high', total_tokens: 215829 },
    ]
    const input = {
      dryRun: true,
      events: [
        { ...packet.events[0], sourceTrace: { type: 'codex_session_import', id: ' sol-low ' } },
        { ...packet.events[0], sourceTrace: { type: 'manual_model_usage_import', id: 'manual' } },
      ],
      sourceFiles: [{ kind: 'codex_session_json' as const, text: JSON.stringify({ sessions }) }],
    }
    const plan = buildModelUsageImportPlan(buildModelUsageImportPacketFromRequest(input))
    expect(plan.eventRows.slice(2)).toMatchObject(sessions.map(session => ({
      model: session.model,
      total_tokens: session.total_tokens,
      raw_metadata: { reasoning_effort: session.reasoning_effort },
      pricing_snapshot: { costMissing: true },
    })))
    mocks.inIds.mockResolvedValueOnce({ data: [{ source_id: 'sol-low' }], error: null })

    const response = await POST(request(input) as never)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      ok: true, dryRun: true, eventCount: 4, subscriptionAllocationCount: 0,
      warnings: ['Codex session sol-low already imported; remove before importing.'],
    })
    expect(mocks.fromMock).toHaveBeenCalledExactlyOnceWith('model_usage_events')
    expect(mocks.select).toHaveBeenCalledExactlyOnceWith('source_id')
    expect(mocks.eq).toHaveBeenCalledExactlyOnceWith('source_type', 'codex_session_import')
    expect(mocks.inIds).toHaveBeenCalledExactlyOnceWith('source_id', ['sol-low', 'astra-high'])
    expect(mocks.insertMock).not.toHaveBeenCalled()
  })

  it('fails the dry run without exposing lookup errors or writing rows', async () => {
    mocks.inIds.mockResolvedValueOnce({ data: null, error: { message: 'internal database detail' } })
    const response = await POST(request({ ...packet, dryRun: true }) as never)
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({
      error: 'Could not check for previously imported Codex sessions. Retry the dry run before importing.',
    })
    expect(mocks.insertMock).not.toHaveBeenCalled()
  })

  it('inserts reviewed event and allocation rows', async () => {
    const response = await POST(request(packet) as never)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({
      ok: true,
      dryRun: false,
      insertedEvents: 1,
      insertedSubscriptionAllocations: 1,
    })
    expect(mocks.select).not.toHaveBeenCalled()
    expect(mocks.fromMock).toHaveBeenCalledWith('model_usage_events')
    expect(mocks.fromMock).toHaveBeenCalledWith('model_usage_subscription_allocations')
    expect(mocks.insertMock).toHaveBeenNthCalledWith(1, [
      expect.objectContaining({
        provider: 'codex',
        model: 'gpt-5-codex',
        total_tokens: 1200,
        scrubbed: true,
      }),
    ])
  })

  it('dry-runs source-specific packets without provider side effects', async () => {
    const response = await POST(request({
      dryRun: true,
      sourcePackets: [{
        kind: 'gemini_usage_export',
        sourceId: 'gemini-row-1',
        model: 'gemini-2.5-flash',
        taskCategory: 'research',
        inputTokens: 1000,
        outputTokens: 200,
        costUsd: 0.01,
      }],
    }) as never)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({
      ok: true,
      dryRun: true,
      eventCount: 1,
      subscriptionAllocationCount: 0,
    })
    expect(mocks.fromMock).not.toHaveBeenCalled()
  })

  it('dry-runs reviewed source files through the import route without provider side effects', async () => {
    const response = await POST(request({
      dryRun: true,
      sourceFiles: [{
        kind: 'openai_usage_jsonl',
        clientLabel: 'Portfolio',
        text: JSON.stringify({
          id: 'openai-row-1',
          model: 'gpt-4o-mini',
          prompt_tokens: 1000,
          completion_tokens: 200,
          cost_usd: 0.004,
        }),
      }],
    }) as never)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({
      ok: true,
      dryRun: true,
      eventCount: 1,
      subscriptionAllocationCount: 0,
    })
    expect(mocks.fromMock).not.toHaveBeenCalled()
  })

  it('inserts source-specific packets when reviewed without events arrays', async () => {
    const response = await POST(request({
      sourcePackets: [{
        kind: 'openai_usage_export',
        sourceId: 'openai-row-1',
        taskCategory: 'automation',
        inputTokens: 1_000_000,
        outputTokens: 100_000,
      }],
    }) as never)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({
      ok: true,
      dryRun: false,
      insertedEvents: 1,
      insertedSubscriptionAllocations: 0,
      warnings: [],
    })
    expect(mocks.fromMock).toHaveBeenCalledTimes(1)
    expect(mocks.select).not.toHaveBeenCalled()
    expect(mocks.fromMock).toHaveBeenCalledWith('model_usage_events')
    expect(mocks.insertMock).toHaveBeenCalledTimes(1)
    expect(mocks.insertMock).toHaveBeenCalledWith([
      expect.objectContaining({
        provider: 'openai',
        runtime: 'api',
        model: 'gpt-4o-mini',
        task_category: 'automation',
        input_tokens: 1_000_000,
        output_tokens: 100_000,
        total_tokens: 1_100_000,
        cost_usd: 0.21,
        source_type: 'openai_usage_export',
        source_id: 'openai-row-1',
        cost_basis: 'metered',
        pricing_snapshot: expect.objectContaining({
          sourcePacketKind: 'openai_usage_export',
          importPacket: true,
        }),
        scrubbed: true,
      }),
    ])
  })

  it('rejects source-specific packets that include raw prompt-like metadata', async () => {
    const response = await POST(request({
      sourcePackets: [{
        kind: 'openai_usage_export',
        sourceId: 'openai-row-1',
        inputTokens: 1000,
        outputTokens: 100,
        sourceMetadata: { prompt: 'private instruction text' },
      }],
    }) as never)

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: expect.stringContaining('not allowed'),
    })
    expect(mocks.fromMock).not.toHaveBeenCalled()
  })

  it('rejects packets that include raw prompt-like metadata', async () => {
    const response = await POST(request({
      events: [{
        provider: 'codex',
        model: 'gpt-5-codex',
        sourceMetadata: { transcript: 'private meeting text' },
      }],
    }) as never)

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: expect.stringContaining('not allowed'),
    })
    expect(mocks.fromMock).not.toHaveBeenCalled()
  })
})
