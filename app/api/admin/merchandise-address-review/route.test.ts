import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), verifyAuth: vi.fn(), from: vi.fn(), insert: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, verifyAuth: mocks.verifyAuth,
  isAuthError: (value: object) => 'error' in value }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { POST as approve } from './route'
import { POST as revoke } from './revoke/route'
import { POST as requestReview } from '../../address/manual-review/route'
import { addressFingerprint, cartFingerprint } from '@/lib/merchandise-qualification-receipts.server'

const requestId = '11111111-1111-4111-8111-111111111111'
const idem = '22222222-2222-4222-8222-222222222222'
const receiptId = '33333333-3333-4333-8333-333333333333'
const address = { address1: '1 Fiction Way', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const cart = [{ itemType: 'product', productId: 7, variantId: 9, quantity: 1 }]
const approval = { requestId, idempotencyKey: idem, evidenceReference: 'evidence-fixture-1', attested: true }
function req(path: string, body: unknown) { return new NextRequest(`http://localhost${path}`, { method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }
function query(result: unknown) {
  const q: Record<string, any> = { select: () => q, eq: () => q, gt: () => q, order: () => q,
    limit: async () => ({ data: result, error: null }),
    maybeSingle: async () => ({ data: result, error: null }),
    single: async () => ({ data: result, error: null }),
    insert: mocks.insert }
  return q
}

describe('manual qualification review routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('MERCHANDISE_QUALIFICATION_HMAC_KEY', 'synthetic-local-only-key-longer-than-32-characters')
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'reviewer-1' } })
    mocks.verifyAuth.mockResolvedValue({ user: { id: 'buyer-1' } })
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected provider call') }))
  })
  it('requires customer authentication before making a review request', async () => {
    mocks.verifyAuth.mockResolvedValue({ error: 'Authentication required', status: 401 })
    const response = await requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart }))
    expect(response.status).toBe(401)
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it('deduplicates a current review request for the same customer, address and cart', async () => {
    mocks.from.mockReturnValue(query([{ id: requestId }]))
    const response = await requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ requestId, status: 'pending_or_reviewed' })
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('requires reviewer authorization and explicit attestation', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Forbidden', status: 403 })
    expect((await approve(req('/api/admin/merchandise-address-review', approval))).status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'reviewer-1' } })
    expect((await approve(req('/api/admin/merchandise-address-review', { ...approval, attested: false }))).status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it('replays only the same reviewer, evidence and request idempotently', async () => {
    mocks.from.mockReturnValue(query({ id: receiptId, request_id: requestId,
      reviewer_id: 'reviewer-1', evidence_reference: approval.evidenceReference }))
    const response = await approve(req('/api/admin/merchandise-address-review', approval))
    expect(await response.json()).toEqual({ receiptId, replay: true })
    const conflict = await approve(req('/api/admin/merchandise-address-review', { ...approval, evidenceReference: 'other-evidence-1' }))
    expect(conflict.status).toBe(409)
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('blocks expired or changed requests before receipt creation', async () => {
    const review = { id: requestId, customer_id: 'buyer-1', address, cart,
      address_fingerprint: addressFingerprint(address), cart_fingerprint: cartFingerprint(cart),
      expires_at: new Date(Date.now() - 1000).toISOString() }
    mocks.from.mockImplementation((table: string) => query(table === 'merchandise_address_review_requests' ? review : null))
    const response = await approve(req('/api/admin/merchandise-address-review', approval))
    expect(response.status).toBe(409)
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('records a reviewer-bound revocation without exposing a raw address', async () => {
    mocks.insert.mockResolvedValue({ error: null })
    mocks.from.mockReturnValue(query(null))
    const response = await revoke(req('/api/admin/merchandise-address-review/revoke', { receiptId, reason: 'Synthetic evidence superseded' }))
    expect(response.status).toBe(200)
    expect(mocks.insert).toHaveBeenCalledWith({ receipt_id: receiptId, revoked_by: 'reviewer-1', reason: 'Synthetic evidence superseded' })
    expect(JSON.stringify(mocks.insert.mock.calls[0])).not.toContain(address.address1)
  })
})
