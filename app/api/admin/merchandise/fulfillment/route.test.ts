import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), from: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: (value: object) => 'error' in value }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { GET } from './route'

const request = () => new NextRequest('http://localhost/api/admin/merchandise/fulfillment')

describe('admin fulfillment receipts', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin' } }) })
  it('does not read receipts without admin authentication', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Forbidden', status: 403 })
    expect((await GET(request())).status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it('reports stale processing and a locked retry without exposing private fields', async () => {
    const order = vi.fn().mockReturnValue({ limit: async () => ({ data: [{
      order_id: 101, state: 'processing', attempt_count: 1, provider_order_id: 700,
      provider_status: 'pending', failure_code: null, retry_eligible: false,
      claimed_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', tracking_updated_at: null,
    }], error: null }) })
    const select = vi.fn().mockReturnValue({ order })
    mocks.from.mockReturnValue({ select })
    const response = await GET(request())
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.jobs[0]).toMatchObject({ stale: true, retry_blocker: 'already_submitted' })
    expect(JSON.stringify(body)).not.toMatch(/address|secret|email|token/i)
  })
})
