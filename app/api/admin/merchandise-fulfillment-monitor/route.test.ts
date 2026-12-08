import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), from: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: (value: unknown) =>
  !!value && typeof value === 'object' && 'error' in value }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }))
import { GET, POST } from './route'

describe('fulfillment queue access', () => {
  it('rejects unauthenticated reads and evidence writes before database access', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Unauthorized', status: 401 })
    const url = 'http://localhost/api/admin/merchandise-fulfillment-monitor'
    expect((await GET(new NextRequest(url))).status).toBe(401)
    expect((await POST(new NextRequest(url, { method: 'POST', body: '{}' }))).status).toBe(401)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('rejects an operator evidence write without attestation', async () => {
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'synthetic-user' } })
    const response = await POST(new NextRequest('http://localhost/api/admin/merchandise-fulfillment-monitor', {
      method: 'POST', body: JSON.stringify({ orderId: 12, evidenceReference: 'CASE-123456', attested: false }),
    }))
    expect(response.status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it('paginates all open incidents before adding recent healthy jobs', async () => {
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'synthetic-user' } })
    mocks.rpc.mockResolvedValue({ data: Array.from({ length: 55 }, (_, index) => ({
      order_id: index + 1, code: 'stale_processing', opened_at: '2026-12-01T00:00:00Z',
    })), error: null })
    mocks.from.mockImplementation((table: string) => {
      if (table === 'merchandise_fulfillment_jobs') return { select: () => ({ in: (_key: string, ids: number[]) =>
        Promise.resolve({ data: ids.map((order_id) => ({ order_id, state: 'processing', provider_status: 'inprocess',
          updated_at: '2026-12-01T00:00:00Z' })), error: null }) }) }
      if (table === 'merchandise_monitor_checkpoints') return { select: () => ({ in: () =>
        Promise.resolve({ data: [], error: null }) }) }
      throw new Error(`Unexpected synthetic table ${table}`)
    })
    const response = await GET(new NextRequest('http://localhost/api/admin/merchandise-fulfillment-monitor?page=1'))
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result).toMatchObject({ page: 1, openCount: 55, hasMore: false })
    expect(result.rows.map((row: { orderId: number }) => row.orderId)).toEqual([51, 52, 53, 54, 55])
    expect(result.rows.every((row: { findings: unknown[] }) => row.findings.length === 1)).toBe(true)
  })
})
