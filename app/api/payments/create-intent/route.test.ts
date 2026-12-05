import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  verifyAuth: vi.fn(),
  from: vi.fn(),
  createPaymentIntent: vi.fn(),
  retrievePaymentIntent: vi.fn(),
  qualify: vi.fn(),
  currentQuote: vi.fn(),
}))
vi.mock('@/lib/merchandise-address.server', () => ({ qualifyMerchandiseAddress: mocks.qualify }))
vi.mock('@/lib/merchandise-shipping-quotes.server', () => ({ currentBoundShippingQuote: mocks.currentQuote }))

vi.mock('@/lib/auth-server', () => ({
  verifyAuth: mocks.verifyAuth,
  isAuthError: (result: object) => 'error' in result,
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: {
    from: mocks.from,
  },
}))

vi.mock('@/lib/stripe', () => ({
  stripe: {
    paymentIntents: {
      create: mocks.createPaymentIntent,
      retrieve: mocks.retrievePaymentIntent,
    },
  },
  formatAmountForStripe: (amount: number) => Math.round(amount * 100),
}))

import { POST } from './route'

function request(body: Record<string, unknown>, headers: Record<string, string> = { Authorization: 'Bearer owner-token' }) {
  return new NextRequest('http://localhost/api/payments/create-intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

function orderLookup(order: Record<string, unknown> | null) {
  const filter = {
    single: vi.fn().mockResolvedValue({ data: order, error: order ? null : { message: 'not found' } }),
    not: vi.fn().mockResolvedValue({ data: [], error: null }),
  }
  return {
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue(filter),
    }),
  }
}

describe('POST /api/payments/create-intent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.qualify.mockResolvedValue({ qualified: true })
    mocks.currentQuote.mockResolvedValue({ amountCents: 799, merchandiseSubtotalCents: 2000 })
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network request in API test') }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.verifyAuth.mockResolvedValue({ user: { id: 'user-1' }, isAdmin: false })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('requires an order id', async () => {
    const response = await POST(request({}))

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Order ID is required' })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('returns 404 when the order does not exist', async () => {
    mocks.from.mockReturnValue(orderLookup(null))

    const response = await POST(request({ orderId: 99 }))

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Order not found' })
  })

  it('forbids a signed-in user from paying someone else\'s order', async () => {
    mocks.from.mockReturnValue(orderLookup({
      id: 12,
      user_id: 'other-user',
      status: 'pending',
      final_amount: 150,
    }))

    const response = await POST(request({ orderId: 12 }))

    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
  })

  it('rejects orders that are not pending or have a zero total', async () => {
    mocks.from.mockReturnValue(orderLookup({
      id: 12,
      user_id: 'user-1',
      status: 'completed',
      final_amount: 150,
    }))
    const completed = await POST(request({ orderId: 12 }))
    expect(completed.status).toBe(400)
    expect(await completed.json()).toEqual({ error: 'Order is not pending payment' })

    mocks.from.mockReturnValue(orderLookup({
      id: 13,
      user_id: 'user-1',
      status: 'pending',
      final_amount: 0,
    }))
    const zero = await POST(request({ orderId: 13 }))
    expect(zero.status).toBe(400)
    expect(await zero.json()).toEqual({ error: 'Order total must be greater than zero' })
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
  })

  it.each(['address_incomplete', 'address_validation_unavailable'])('blocks payment before any Stripe call when shipping is %s', async (blocker) => {
    mocks.qualify.mockResolvedValue({ qualified: false, blocker })
    const order = { id: 12, user_id: 'user-1', status: 'pending', final_amount: 20,
      shipping_address: null, stripe_payment_intent_id: null }
    mocks.from.mockImplementation((table: string) => table === 'order_items'
      ? { select: () => ({ eq: () => ({ not: async () => ({ data: [
        { product_id: 7, product_variant_id: 9, printful_variant_id: '100', quantity: 1 },
      ], error: null }) }) }) }
      : table === 'product_variants'
        ? { select: () => ({ in: async () => ({ data: [{ id: 9, product_id: 7, is_available: true, printful_variant_id: 100, printful_sync_variant_id: 200 }], error: null }) }) }
        : table === 'products'
          ? { select: () => ({ in: async () => ({ data: [{ id: 7, printful_product_id: 300 }], error: null }) }) }
          : orderLookup(order))
    const response = await POST(request({ orderId: 12 }))
    expect(response.status).toBe(blocker === 'address_validation_unavailable' ? 503 : 409)
    expect(await response.json()).toMatchObject({ blocker })
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
    expect(mocks.retrievePaymentIntent).not.toHaveBeenCalled()
  })

  it('blocks a versioned merchandise order whose items were never saved', async () => {
    mocks.from.mockReturnValue(orderLookup({ id: 12, user_id: 'user-1', status: 'pending', final_amount: 20,
      fulfillment_contract_version: 1, stripe_payment_intent_id: null }))
    const response = await POST(request({ orderId: 12 }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ blocker: 'order_items_missing' })
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
  })

  it.each([null, 'pi_existing'])('blocks an invalid merchandise quote before Stripe create or retrieve: %s', async (existingIntent) => {
    mocks.currentQuote.mockResolvedValue(null)
    const order = { id: 12, user_id: 'user-1', status: 'pending', final_amount: 27.99,
      shipping_address: { address1: 'Fiction Way', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' },
      shipping_cost: 7.99, shipping_quote_id: 'expired-quote', stripe_payment_intent_id: existingIntent }
    mocks.from.mockImplementation((table: string) => table === 'order_items'
      ? { select: () => ({ eq: () => ({
        not: async () => ({ data: [{ product_id: 7, product_variant_id: 9, printful_variant_id: '100', quantity: 1 }], error: null }),
        then: undefined,
        data: [{ product_id: 7, product_variant_id: 9, quantity: 1 }], error: null,
      }) }) }
      : orderLookup(order))
    const response = await POST(request({ orderId: 12 }))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ blocker: 'shipping_quote_invalid' })
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
    expect(mocks.retrievePaymentIntent).not.toHaveBeenCalled()
  })

  it.each([{}, { 'x-guest-email': '   ' }] as Record<string, string>[])('rejects a caller without credentials before any lookup or provider call: %j', async (headers) => {
    const response = await POST(request({ orderId: 12 }, headers))
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'Authentication or guest email required' })
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
  })

  it.each([
    { user_id: 'someone-else', guest_email: 'buyer@example.com' },
    { user_id: null, guest_email: null },
    { user_id: null, guest_email: 'other@example.com' },
  ])('rejects a guest without guest-order ownership: %j', async (ownership) => {
    const update = vi.fn()
    mocks.from.mockReturnValue({ ...orderLookup({ id: 12, status: 'pending', final_amount: 150, ...ownership }), update })
    const response = await POST(request({ orderId: 12 }, { 'x-guest-email': 'buyer@example.com' }))
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ error: 'Unauthorized' })
    expect(update).not.toHaveBeenCalled()
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
  })

  it('rejects an invalid bearer token even with matching guest credentials', async () => {
    mocks.verifyAuth.mockResolvedValue({ error: 'Authentication required', status: 401 })
    const req = request({ orderId: 12 }, { Authorization: 'Bearer invalid', 'x-guest-email': 'buyer@example.com' })
    const response = await POST(req)
    expect(response.status).toBe(401)
    expect(mocks.verifyAuth).toHaveBeenCalledWith(req)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
  })

  it.each(['owner', 'guest'])('creates an intent only after authorizing the %s', async (kind) => {
    mocks.createPaymentIntent.mockResolvedValue({ id: 'pi_authorized', client_secret: 'test_secret' })
    const updateEq = vi.fn().mockResolvedValue({ error: null })
    const update = vi.fn().mockReturnValue({ eq: updateEq })
    const lookup = orderLookup({
      id: 12, user_id: kind === 'owner' ? 'user-1' : null,
      status: 'pending', final_amount: 150, guest_email: kind === 'owner' ? null : 'buyer@example.com',
    })
    mocks.from.mockImplementation((table: string) => table === 'user_profiles'
      ? orderLookup({ email: 'owner@example.com' }) : { ...lookup, update })
    const req = kind === 'owner' ? request({ orderId: 12 })
      : request({ orderId: 12 }, { 'x-guest-email': ' BUYER@EXAMPLE.COM ' })
    const response = await POST(req)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(expect.objectContaining({ clientSecret: 'test_secret', paymentIntentId: 'pi_authorized' }))
    expect(mocks.createPaymentIntent).toHaveBeenCalledWith(expect.objectContaining({
      amount: 15000, currency: 'usd', receipt_email: kind === 'owner' ? 'owner@example.com' : 'buyer@example.com',
      metadata: { orderId: '12', userId: kind === 'owner' ? 'user-1' : 'guest', guestEmail: kind === 'owner' ? '' : 'buyer@example.com' },
    }), { idempotencyKey: 'portfolio-order-12' })
    expect(lookup.select).toHaveBeenCalledWith('id, user_id, guest_email, status, total_amount, discount_amount, discount_code_id, final_amount, tax, stripe_payment_intent_id, shipping_address, shipping_cost, shipping_quote_id, fulfillment_contract_version, qualification_receipt_id')
    expect(update).toHaveBeenCalledWith({ stripe_payment_intent_id: 'pi_authorized' })
    expect(updateEq).toHaveBeenCalledWith('id', 12)
    if (kind === 'owner') expect(mocks.verifyAuth).toHaveBeenCalledWith(req)
    else expect(mocks.verifyAuth).not.toHaveBeenCalled()
  })

  it('reuses a pending order\'s existing PaymentIntent on retry', async () => {
    mocks.retrievePaymentIntent.mockResolvedValue({ id: 'pi_existing', status: 'requires_payment_method', client_secret: 'same_secret' })
    mocks.from.mockReturnValue(orderLookup({
      id: 12, user_id: 'user-1', guest_email: null, status: 'pending', final_amount: 150,
      stripe_payment_intent_id: 'pi_existing',
    }))
    const response = await POST(request({ orderId: 12 }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ clientSecret: 'same_secret', paymentIntentId: 'pi_existing' })
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
  })

  it.each(['12junk', -1, 1.5, '12'])('rejects invalid order id %j without querying or paying', async (orderId) => {
    const response = await POST(request({ orderId }))
    expect(response.status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.createPaymentIntent).not.toHaveBeenCalled()
  })
})
