import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  postScheduleRecoveryDecision,
  SOCIAL_SCHEDULE_RECOVERY_CLIENT_TIMEOUT_MS,
} from './social-schedule-recovery-client'

const decision = {
  action: 'cancel_scheduled_publication' as const,
  work_item_id: 'recovery-1',
  scheduled_for: null,
  reconfirm_publication_intent: false,
}

describe('social schedule recovery client', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('reports only response status and duration for a completed request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })))
    const telemetry = vi.fn()

    const result = await postScheduleRecoveryDecision('/api/recovery', 'token', decision, telemetry)

    expect(result.response.status).toBe(200)
    expect(telemetry).toHaveBeenCalledWith(expect.objectContaining({ response_status: 200, duration_ms: expect.any(Number) }))
    expect(telemetry.mock.calls[0][0]).not.toHaveProperty('url')
    expect(telemetry.mock.calls[0][0]).not.toHaveProperty('access_token')
  })

  it('aborts a hung request at the bounded client deadline', async () => {
    vi.useFakeTimers()
    const telemetry = vi.fn()
    vi.stubGlobal('fetch', vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
    })))

    const pending = postScheduleRecoveryDecision('/api/recovery', 'token', decision, telemetry)
    const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(SOCIAL_SCHEDULE_RECOVERY_CLIENT_TIMEOUT_MS)

    await rejection
    expect(telemetry).toHaveBeenCalledWith(expect.objectContaining({ response_status: 'timeout' }))
  })
})
