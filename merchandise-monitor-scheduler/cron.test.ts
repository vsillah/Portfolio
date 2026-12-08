// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSchedulerRequest } from './api/cron'

const target = 'https://amadutown.com/api/cron/merchandise-fulfillment-monitor'
const request = (token = 'scheduler-only') => new Request('https://scheduler.example/api/cron', {
  headers: { authorization: `Bearer ${token}` },
})

describe('dedicated merchandise scheduler', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', 'scheduler-only')
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('MERCHANDISE_MONITOR_SCHEDULER_ENABLED', 'false')
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('rejects missing, wrong, and non-GET credentials without network access', async () => {
    expect((await handleSchedulerRequest(new Request('https://scheduler.example/api/cron'))).status).toBe(401)
    expect((await handleSchedulerRequest(request('portfolio-shared'))).status).toBe(401)
    expect((await handleSchedulerRequest(new Request('https://scheduler.example/api/cron', {
      method: 'POST', headers: { authorization: 'Bearer scheduler-only' },
    }))).status).toBe(405)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('is inert until separately enabled in production', async () => {
    expect(await (await handleSchedulerRequest(request())).json()).toEqual({ enabled: false })
    vi.stubEnv('MERCHANDISE_MONITOR_SCHEDULER_ENABLED', 'true')
    vi.stubEnv('VERCEL_ENV', 'preview')
    expect(await (await handleSchedulerRequest(request())).json()).toEqual({ enabled: false })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('can call only the exact monitor URL with its credential and no redirects', async () => {
    vi.stubEnv('MERCHANDISE_MONITOR_SCHEDULER_ENABLED', 'true')
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 200 }))
    expect(await (await handleSchedulerRequest(request())).json()).toEqual({ delivered: true })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(target, expect.objectContaining({
      method: 'GET', headers: { authorization: 'Bearer scheduler-only' },
      redirect: 'manual', cache: 'no-store',
    }))
  })

  it('does not follow redirects or expose a failed target response', async () => {
    vi.stubEnv('MERCHANDISE_MONITOR_SCHEDULER_ENABLED', 'true')
    vi.mocked(fetch).mockResolvedValueOnce(new Response('private response', { status: 302 }))
    const response = await handleSchedulerRequest(request())
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain('private response')
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
