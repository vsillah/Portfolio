import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), from: vi.fn(), createOrder: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: (value: object) => 'error' in value }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/printful', () => ({ printful: { createOrder: mocks.createOrder } }))
import { POST } from './route'

function request(orderId?: number) {
  return new NextRequest('http://localhost/api/orders/fulfill', { method: 'POST', body: JSON.stringify({ orderId }) })
}

describe('manual fulfillment recovery gate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin' } })
  })
  it('requires admin authentication before reading a receipt', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Authentication required', status: 401 })
    expect((await POST(request(101))).status).toBe(401)
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it('rejects invalid order IDs before reading a receipt', async () => {
    expect((await POST(request())).status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it.each([
    [{ state: 'reconciliation_required', provider_order_id: null, retry_eligible: false }, 'provider_reconciliation_required'],
    [{ state: 'failed', provider_order_id: null, retry_eligible: true }, 'activation_required'],
    [{ state: 'processing', provider_order_id: 777, retry_eligible: false }, 'already_submitted'],
  ])('keeps retry locked for every review state', async (job, blocker) => {
    const single = vi.fn().mockResolvedValue({ data: job, error: null })
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: single }) }) })
    const response = await POST(request(101))
    expect(response.status).toBe(423)
    expect(await response.json()).toMatchObject({ blocker })
    expect(mocks.createOrder).not.toHaveBeenCalled()
  })
})
