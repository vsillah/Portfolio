import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { verifyBoundShippingQuote } from './merchandise-shipping-quotes.server'
import { addressFingerprint, cartFingerprint } from './merchandise-qualification-receipts.server'

const address = { address1: '1 Fiction Way', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const cart = [{ itemType: 'product', productId: 7, variantId: 9, quantity: 1 }]

function quoteDb(overrides: Record<string, unknown> = {}) {
  const quote = { id: 'quote-1', customer_id: 'buyer-1', address_fingerprint: addressFingerprint(address),
    cart_fingerprint: cartFingerprint(cart), amount_cents: 799, merchandise_subtotal_cents: 2000,
    provider_rate_cents: 799, source: 'printful',
    expires_at: new Date(Date.now() + 60_000).toISOString(), ...overrides }
  mocks.from.mockImplementation((table: string) => {
    if (table !== 'merchandise_shipping_quotes') throw new Error('Unexpected table')
    const clauses: Record<string, unknown> = {}
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { clauses[key] = value; return query },
      gt: (key: string, value: unknown) => { clauses[key] = value; return query },
      maybeSingle: async () => ({ data: Object.entries(clauses).every(([key, value]) =>
        key === 'expires_at' ? Date.parse(String(quote.expires_at)) > Date.parse(String(value))
          : quote[key as keyof typeof quote] === value) ? quote : null, error: null }),
    }
    return query
  })
}

describe('server-bound merchandise shipping quote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('MERCHANDISE_QUALIFICATION_HMAC_KEY', 'synthetic-local-only-key-longer-than-32-characters')
  })
  it('accepts only the exact current customer, cart, address and amount', async () => {
    quoteDb()
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, cart, 7.99)).toBe(true)
    expect(await verifyBoundShippingQuote('quote-1', 'other', address, cart, 7.99)).toBe(false)
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', { ...address, zip: '00001' }, cart, 7.99)).toBe(false)
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, [{ ...cart[0], quantity: 2 }], 7.99)).toBe(false)
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, cart, 0)).toBe(false)
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, cart, 7.991)).toBe(false)
  })
  it('expires and fails closed without binding key or quote ID', async () => {
    quoteDb({ expires_at: new Date(Date.now() - 1000).toISOString() })
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, cart, 7.99)).toBe(false)
    expect(await verifyBoundShippingQuote(null, 'buyer-1', address, cart, 7.99)).toBe(false)
    vi.stubEnv('MERCHANDISE_QUALIFICATION_HMAC_KEY', '')
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, cart, 7.99)).toBe(false)
  })
  it('rejects a legacy fallback quote even when its address and amount match', async () => {
    quoteDb({ source: 'flat_rate_fallback' })
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, cart, 7.99)).toBe(false)
  })
  it('rejects a free quote without threshold-priced merchandise or provider evidence', async () => {
    quoteDb({ amount_cents: 0, source: 'free_threshold', merchandise_subtotal_cents: 2000 })
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, cart, 0)).toBe(false)
    quoteDb({ provider_rate_cents: null })
    expect(await verifyBoundShippingQuote('quote-1', 'buyer-1', address, cart, 7.99)).toBe(false)
  })
})
