import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ run: vi.fn(), getOrder: vi.fn(), getOrderByExternalId: vi.fn() }))
vi.mock('@/lib/merchandise-monitor.server', () => ({ runMerchandiseMonitor: mocks.run }))
vi.mock('@/lib/printful', () => ({ printful: { getOrder: mocks.getOrder, getOrderByExternalId: mocks.getOrderByExternalId } }))
import { GET } from './route'

describe('merchandise cron authorization and activation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'synthetic-shared-secret'
    process.env.N8N_INGEST_SECRET = 'synthetic-n8n-secret'
    process.env.MERCHANDISE_MONITOR_CRON_SECRET = 'synthetic-monitor-secret'
    delete process.env.MERCHANDISE_MONITOR_ENABLED
    process.env.NEXT_PUBLIC_APP_ENV = 'production'
  })
  const request = (authorization?: string) => new NextRequest('http://localhost/api/cron/merchandise-fulfillment-monitor', {
    headers: authorization ? { authorization } : {},
  })
  it('rejects missing or wrong secrets with zero provider calls', async () => {
    expect((await GET(request())).status).toBe(401)
    expect((await GET(request('Bearer wrong'))).status).toBe(401)
    expect((await GET(request('Bearer synthetic-shared-secret'))).status).toBe(401)
    expect((await GET(request('Bearer synthetic-n8n-secret'))).status).toBe(401)
    expect(mocks.run).not.toHaveBeenCalled()
    expect(mocks.getOrder).not.toHaveBeenCalled()
  })
  it('stays dormant until separately enabled in production', async () => {
    expect((await GET(request('Bearer synthetic-monitor-secret'))).status).toBe(200)
    process.env.MERCHANDISE_MONITOR_ENABLED = 'true'
    process.env.NEXT_PUBLIC_APP_ENV = 'preview'
    expect((await GET(request('Bearer synthetic-monitor-secret'))).status).toBe(200)
    expect(mocks.run).not.toHaveBeenCalled()
  })
  it('delegates to the injected read boundary only when enabled', async () => {
    process.env.MERCHANDISE_MONITOR_ENABLED = 'true'
    mocks.run.mockResolvedValue({ checked: 0, incidentsChanged: 0 })
    const response = await GET(request('Bearer synthetic-monitor-secret'))
    expect(response.status).toBe(200)
    expect(mocks.run).toHaveBeenCalledTimes(1)
    expect(mocks.run.mock.calls[0][0]).toHaveProperty('getOrder')
  })
  it('fails closed when the monitor credential reuses an existing cron or N8N credential', async () => {
    process.env.MERCHANDISE_MONITOR_ENABLED = 'true'
    for (const credential of ['synthetic-shared-secret', 'synthetic-n8n-secret']) {
      process.env.MERCHANDISE_MONITOR_CRON_SECRET = credential
      expect((await GET(request(`Bearer ${credential}`))).status).toBe(401)
    }
    expect(mocks.run).not.toHaveBeenCalled()
  })
})
