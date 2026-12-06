import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), verifyAuth: vi.fn(), from: vi.fn(), insert: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, verifyAuth: mocks.verifyAuth,
  isAuthError: (value: object) => 'error' in value }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { POST as approve } from './route'
import { POST as revoke } from './revoke/route'
import { POST as requestReview } from '../../address/manual-review/route'
import { POST as reviewStatus } from '../../address/manual-review/status/route'
import { addressFingerprint, cartFingerprint, reviewRequestKey } from '@/lib/merchandise-qualification-receipts.server'

const requestId = '11111111-1111-4111-8111-111111111111'
const idem = '22222222-2222-4222-8222-222222222222'
const receiptId = '33333333-3333-4333-8333-333333333333'
const address = { address1: '1 Fiction Way', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const cart = [{ itemType: 'product', productId: 7, variantId: 9, quantity: 1 }]
const approval = { requestId, idempotencyKey: idem, evidenceReference: 'evidence-fixture-1', attested: true }
function req(path: string, body: unknown) { return new NextRequest(`http://localhost${path}`, { method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }
function query(result: unknown, singleResult: unknown = result, equalities?: Record<string, unknown>) {
  const q: Record<string, any> = { select: () => q,
    eq: (column: string, value: unknown) => { if (equalities) equalities[column] = value; return q },
    gt: () => q, order: () => q,
    then: (resolve: (value: { data: unknown; error: null }) => unknown) => resolve({ data: result, error: null }),
    limit: async () => ({ data: result, error: null }),
    maybeSingle: async () => ({ data: Array.isArray(singleResult) ? singleResult[0] ?? null : singleResult, error: null }),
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
  afterEach(() => {
    expect(fetch).not.toHaveBeenCalled()
    expect(mocks.from.mock.calls.flat().filter((table: string) => table === 'orders' || table.includes('payment'))).toEqual([])
  })
  it('requires customer authentication before making a review request', async () => {
    mocks.verifyAuth.mockResolvedValue({ error: 'Authentication required', status: 401 })
    const response = await requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart }))
    expect(response.status).toBe(401)
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it('deduplicates a current review request for the same customer, address and cart', async () => {
    mocks.from.mockImplementation((table: string) => query(table === 'merchandise_address_review_requests'
      ? [{ id: requestId, expires_at: new Date(Date.now() + 60000).toISOString() }] : []))
    const response = await requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ requestId, status: 'pending' })
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('reports a matching unconsumed request as pending without enabling checkout', async () => {
    mocks.from.mockImplementation((table: string) => query(table === 'merchandise_address_review_requests'
      ? [{ id: requestId, expires_at: new Date(Date.now() + 60000).toISOString() }] : []))
    const response = await reviewStatus(req('/api/address/manual-review/status', { shippingAddress: address, cartItems: cart }))
    expect(await response.json()).toEqual({ approved: false, reviewStatus: 'pending' })
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('reconciles a current approval before creating another request', async () => {
    const current = { id: receiptId, customer_id: 'buyer-1', address_fingerprint: addressFingerprint(address),
      cart_fingerprint: cartFingerprint(cart), expires_at: new Date(Date.now() + 60000).toISOString() }
    mocks.from.mockImplementation((table: string) => query(table === 'merchandise_address_qualification_receipts' ? [current] : null))
    const requested = await requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart }))
    expect(await requested.json()).toEqual({ status: 'approved' })
    const status = await reviewStatus(req('/api/address/manual-review/status', { shippingAddress: address, cartItems: cart }))
    expect(await status.json()).toEqual({ approved: true, reviewStatus: 'approved' })
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it.each(['expired', 'revoked'] as const)('creates one successor after a %s receipt without changing history', async (state) => {
    const old = { id: receiptId, customer_id: 'buyer-1', address_fingerprint: addressFingerprint(address),
      cart_fingerprint: cartFingerprint(cart), request_id: requestId,
      expires_at: new Date(Date.now() + (state === 'expired' ? -60000 : 60000)).toISOString() }
    const latest = { id: requestId, expires_at: new Date(Date.now() + 60000).toISOString() }
    mocks.from.mockImplementation((table: string) => {
      if (table === 'merchandise_address_review_requests') return query([latest])
      if (table === 'merchandise_address_qualification_revocations') return query(null, state === 'revoked' ? { receipt_id: receiptId } : null)
      return query(state === 'revoked' ? [old] : [], old)
    })
    mocks.insert.mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'successor-1' }, error: null }) }) })
    const status = await reviewStatus(req('/api/address/manual-review/status', { shippingAddress: address, cartItems: cart }))
    expect(await status.json()).toEqual({ approved: false, reviewStatus: 'renewal_required' })
    const response = await requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart }))
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ requestId: 'successor-1', status: 'pending' })
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      customer_id: 'buyer-1', address_fingerprint: addressFingerprint(address),
      cart_fingerprint: cartFingerprint(cart),
      request_key: reviewRequestKey('buyer-1', addressFingerprint(address)!, cartFingerprint(cart)!, requestId),
    }))
    expect(JSON.stringify(mocks.insert.mock.calls)).not.toContain('receipt_id')
  })
  it('uses distinct HMAC-bound keys for changed address and cart', async () => {
    const equalities: Record<string, unknown> = {}
    mocks.from.mockImplementation((table: string) => query([], null, table === 'merchandise_address_review_requests' ? equalities : undefined))
    mocks.insert.mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'new-request' }, error: null }) }) })
    const first = await requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart }))
    expect(first.status).toBe(201)
    const firstKey = mocks.insert.mock.calls[0][0].request_key
    const changedAddress = { ...address, zip: '00001' }
    const second = await requestReview(req('/api/address/manual-review', { shippingAddress: changedAddress, cartItems: cart }))
    expect(second.status).toBe(201)
    const secondKey = mocks.insert.mock.calls[1][0].request_key
    expect(secondKey).not.toBe(firstKey)
    expect(equalities.address_fingerprint).toBe(addressFingerprint(changedAddress))
    const changedCart = [{ ...cart[0], quantity: 2 }]
    const third = await requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: changedCart }))
    expect(third.status).toBe(201)
    expect(mocks.insert.mock.calls[2][0].request_key).not.toBe(firstKey)
    expect(equalities.cart_fingerprint).toBe(cartFingerprint(changedCart))
  })
  it('returns the one unique winner for concurrent identical requests', async () => {
    mocks.from.mockImplementation((table: string) => query([], table === 'merchandise_address_review_requests' ? { id: 'winner' } : null))
    let writes = 0
    mocks.insert.mockImplementation(() => ({ select: () => ({ single: async () => {
      writes += 1
      return writes === 1 ? { data: { id: 'winner' }, error: null }
        : { data: null, error: { code: '23505' } }
    } }) }))
    const [first, second] = await Promise.all([
      requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart })),
      requestReview(req('/api/address/manual-review', { shippingAddress: address, cartItems: cart })),
    ])
    expect(first.status).toBe(201)
    expect(second.status).toBe(200)
    expect((await first.json()).requestId).toBe('winner')
    expect((await second.json()).requestId).toBe('winner')
    expect(mocks.insert.mock.calls[0][0].request_key).toBe(mocks.insert.mock.calls[1][0].request_key)
  })
  it('requires reviewer authorization and explicit attestation', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Forbidden', status: 403 })
    expect((await approve(req('/api/admin/merchandise-address-review', approval))).status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'reviewer-1' } })
    expect((await approve(req('/api/admin/merchandise-address-review', { ...approval, attested: false }))).status).toBe(400)
    expect((await approve(req('/api/admin/merchandise-address-review', { ...approval, evidenceReference: '' }))).status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
  })
  it('replays only the same reviewer, evidence and request idempotently', async () => {
    mocks.from.mockImplementation((table: string) => query(table === 'merchandise_address_qualification_revocations'
      ? null : { id: receiptId, request_id: requestId, reviewer_id: 'reviewer-1',
        evidence_reference: approval.evidenceReference, expires_at: new Date(Date.now() + 60000).toISOString() }))
    const response = await approve(req('/api/admin/merchandise-address-review', approval))
    expect(await response.json()).toEqual({ receiptId, replay: true })
    const conflict = await approve(req('/api/admin/merchandise-address-review', { ...approval, evidenceReference: 'other-evidence-1' }))
    expect(conflict.status).toBe(409)
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it.each(['expired', 'revoked'] as const)('refuses replay of a %s qualification', async (state) => {
    mocks.from.mockImplementation((table: string) => query(table === 'merchandise_address_qualification_revocations'
      ? null : { id: receiptId, request_id: requestId, reviewer_id: 'reviewer-1',
        evidence_reference: approval.evidenceReference,
        expires_at: new Date(Date.now() + (state === 'expired' ? -60000 : 60000)).toISOString() },
    table === 'merchandise_address_qualification_revocations' && state === 'revoked' ? { receipt_id: receiptId } : undefined))
    const response = await approve(req('/api/admin/merchandise-address-review', approval))
    expect(response.status).toBe(409)
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('allows an authorized reviewer to issue a new receipt for a successor with fresh evidence', async () => {
    const successorId = '44444444-4444-4444-8444-444444444444'
    const review = { id: successorId, customer_id: 'buyer-1', address, cart,
      address_fingerprint: addressFingerprint(address), cart_fingerprint: cartFingerprint(cart),
      expires_at: new Date(Date.now() + 60000).toISOString() }
    mocks.from.mockImplementation((table: string) => query(table === 'merchandise_address_review_requests' ? review : null,
      table === 'merchandise_address_review_requests' ? review : null))
    mocks.insert.mockReturnValue({ select: () => ({ single: async () => ({ data: {
      id: 'new-receipt', expires_at: new Date(Date.now() + 60000).toISOString() }, error: null }) }) })
    const response = await approve(req('/api/admin/merchandise-address-review', {
      ...approval, requestId: successorId, idempotencyKey: '55555555-5555-4555-8555-555555555555',
      evidenceReference: 'new-evidence-1',
    }))
    expect(response.status).toBe(201)
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      request_id: successorId, customer_id: 'buyer-1', reviewer_id: 'reviewer-1',
      evidence_reference: 'new-evidence-1', source: 'manual',
      address_fingerprint: review.address_fingerprint, cart_fingerprint: review.cart_fingerprint,
    }))
    expect(JSON.stringify(mocks.insert.mock.calls)).not.toContain(address.address1)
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
  it.each(['address', 'cart'] as const)('rejects a changed %s binding before renewal approval', async (changed) => {
    const review = { id: requestId, customer_id: 'buyer-1', address, cart,
      address_fingerprint: addressFingerprint(changed === 'address' ? { ...address, zip: '00001' } : address),
      cart_fingerprint: cartFingerprint(changed === 'cart' ? [{ ...cart[0], quantity: 2 }] : cart),
      expires_at: new Date(Date.now() + 60000).toISOString() }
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
