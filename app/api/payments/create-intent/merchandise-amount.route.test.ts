import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ from: vi.fn(), qualify: vi.fn(), quote: vi.fn(),
  create: vi.fn(), retrieve: vi.fn(), access: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/merchandise-address.server', () => ({ qualifyMerchandiseAddress: mocks.qualify }))
vi.mock('@/lib/merchandise-shipping-quotes.server', () => ({ currentBoundShippingQuote: mocks.quote }))
vi.mock('@/lib/order-access', () => ({ verifyOrderCaller: mocks.access, canAccessOrder: () => true }))
vi.mock('@/lib/stripe', () => ({ stripe: { paymentIntents: { create: mocks.create, retrieve: mocks.retrieve } },
  formatAmountForStripe: (value: number) => Math.round(value * 100) }))
import { POST } from './route'

const address = { address1: '1 Fiction Way', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const item = { product_id: 7, service_id: null, product_variant_id: 9,
  printful_variant_id: '222', quantity: 1, price_at_purchase: 20 }
const baseOrder = { id: 12, user_id: 'buyer-1', guest_email: null, status: 'pending',
  total_amount: 20, discount_amount: 0, discount_code_id: null, tax: 0,
  shipping_cost: 5.5, final_amount: 25.5, shipping_quote_id: 'quote-1',
  shipping_address: address, fulfillment_contract_version: 1, qualification_receipt_id: null,
  stripe_payment_intent_id: null }
function request() { return new NextRequest('http://localhost/api/payments/create-intent', { method: 'POST',
  headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: 12 }) }) }
type FixtureOrder = Omit<typeof baseOrder, 'discount_code_id' | 'stripe_payment_intent_id'> & {
  discount_code_id: number | null
  stripe_payment_intent_id: string | null
}
function db(order: FixtureOrder = baseOrder, variantPrice = 20, discountValue?: number) {
  const allItems = [item]
  mocks.from.mockImplementation((table: string) => {
    if (table === 'orders') return { select: () => ({ eq: () => ({ single: async () => ({ data: order, error: null }) }) }),
      update: () => ({ eq: async () => ({ error: null }) }) }
    if (table === 'order_items') return { select: () => ({ eq: () => ({ data: allItems, error: null,
      not: async () => ({ data: allItems, error: null }) }) }) }
    if (table === 'product_variants') return { select: () => ({ in: async () => ({ data: [{ id: 9, product_id: 7,
      price: variantPrice, is_available: true, printful_variant_id: 222, printful_sync_variant_id: 333 }], error: null }) }) }
    if (table === 'products') return { select: () => ({ in: async () => ({ data: [{ id: 7, price: 20,
      printful_product_id: 111 }], error: null }) }) }
    if (table === 'user_profiles') return { select: () => ({ eq: () => ({ single: async () => ({ data: { email: 'fixture@example.invalid' }, error: null }) }) }) }
    if (table === 'discount_codes') return { select: () => ({ eq: () => ({ single: async () => ({
      data: { id: 1, is_active: true, discount_type: 'percentage', discount_value: discountValue,
        valid_from: null, valid_until: null, max_uses: null, used_count: 0,
        applicable_user_ids: null, applicable_product_ids: [7] }, error: null }) }) }) }
    throw new Error(`Unexpected table ${table}`)
  })
}

describe('merchandise PaymentIntent amount boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('PRINTFUL_STORE_ID', '123')
    vi.stubEnv('PRINTFUL_API_KEY', 'synthetic-only')
    mocks.qualify.mockResolvedValue({ qualified: true })
    mocks.quote.mockResolvedValue({ amountCents: 550, merchandiseSubtotalCents: 2000 })
    mocks.access.mockResolvedValue({ user: { id: 'buyer-1' } })
    mocks.create.mockResolvedValue({ id: 'pi-new', client_secret: 'secret' })
    mocks.retrieve.mockResolvedValue({ id: 'pi-existing', client_secret: 'secret', status: 'requires_payment_method', amount: 2550, currency: 'usd' })
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected provider call') }))
    db()
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  it('creates exactly the recomputed amount with an order-bound idempotency key', async () => {
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 2550, currency: 'usd' }),
      { idempotencyKey: 'portfolio-order-12' })
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })
  it.each([
    ['subtotal', { total_amount: 1 }], ['discount', { discount_amount: 1 }],
    ['tax', { tax: 1 }], ['shipping', { shipping_cost: 1 }], ['final', { final_amount: 1 }],
  ])('blocks %s tampering before Stripe', async (_label, patch) => {
    db({ ...baseOrder, ...patch })
    const response = await POST(request())
    expect(response.status).toBe(409)
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.retrieve).not.toHaveBeenCalled()
  })
  it('blocks catalog price drift before Stripe', async () => {
    db(baseOrder, 21)
    const response = await POST(request())
    expect(response.status).toBe(409)
    expect(mocks.create).not.toHaveBeenCalled()
  })
  it('recomputes a current discount and blocks discount-rule drift', async () => {
    const discounted = { ...baseOrder, discount_code_id: 1, discount_amount: 2, final_amount: 23.5 }
    db(discounted, 20, 10)
    expect((await POST(request())).status).toBe(200)
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 2350 }), expect.any(Object))
    mocks.create.mockClear()
    db(discounted, 20, 20)
    expect((await POST(request())).status).toBe(409)
    expect(mocks.create).not.toHaveBeenCalled()
  })
  it('blocks quote drift before any Stripe call', async () => {
    mocks.quote.mockResolvedValue({ amountCents: 999, merchandiseSubtotalCents: 2000 })
    const response = await POST(request())
    expect(response.status).toBe(409)
    expect(mocks.create).not.toHaveBeenCalled()
    expect(mocks.retrieve).not.toHaveBeenCalled()
  })
  it('reuses only an existing intent whose amount still matches the recomputed charge', async () => {
    db({ ...baseOrder, stripe_payment_intent_id: 'pi-existing' })
    expect((await POST(request())).status).toBe(200)
    expect(mocks.retrieve).toHaveBeenCalledWith('pi-existing')
    expect(mocks.create).not.toHaveBeenCalled()
    mocks.retrieve.mockResolvedValue({ id: 'pi-existing', client_secret: 'secret', status: 'requires_payment_method', amount: 1, currency: 'usd' })
    expect((await POST(request())).status).toBe(409)
    expect(mocks.create).not.toHaveBeenCalled()
  })
})
