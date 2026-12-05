import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), from: vi.fn(), calculateShipping: vi.fn(), insert: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getUser: mocks.getUser } }, supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/printful', () => ({ printful: { calculateShipping: mocks.calculateShipping } }))
import { POST } from './route'

const recipient = { address1: '1 Fiction Way', address2: '', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const items = [{ itemType: 'product', productId: 7, variantId: 9, quantity: 1, printfulVariantId: 999 }]
function request(body: unknown, token = 'synthetic-token') {
  return new NextRequest('http://localhost/api/checkout/shipping', { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body) })
}
function db(price = 20, available = true) {
  mocks.from.mockImplementation((table: string) => {
    if (table === 'product_variants' || table === 'products') return { select: () => ({ eq: () => ({ single: async () => ({
      data: table === 'product_variants'
        ? { id: 9, product_id: 7, price, is_available: available, printful_variant_id: 222, printful_sync_variant_id: 333 }
        : { id: 7, is_print_on_demand: true, printful_product_id: 111 }, error: null }) }) }) }
    if (table === 'merchandise_shipping_quotes') return { insert: mocks.insert }
    throw new Error(`Unexpected table ${table}`)
  })
  mocks.insert.mockImplementation(() => ({ select: () => ({ single: async () => ({
    data: { id: 'quote-1', expires_at: new Date(Date.now() + 15 * 60_000).toISOString() }, error: null,
  }) }) }))
}

describe('POST /api/checkout/shipping', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('MERCHANDISE_QUALIFICATION_HMAC_KEY', 'synthetic-local-only-key-longer-than-32-characters')
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'buyer-1' } }, error: null })
    mocks.calculateShipping.mockResolvedValue([{ rate: '5.50' }])
    db()
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network call') }))
  })
  it('requires an authenticated customer before any quote or provider call', async () => {
    const response = await POST(request({ items, recipient }, ''))
    expect(response.status).toBe(401)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.calculateShipping).not.toHaveBeenCalled()
  })
  it('rejects incomplete address and invalid cart without provider calls', async () => {
    expect((await POST(request({ items: [], recipient }))).status).toBe(400)
    expect((await POST(request({ items, recipient: { ...recipient, zip: '' } }))).status).toBe(400)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.calculateShipping).not.toHaveBeenCalled()
  })
  it('uses only the server mapping and returns a private, bound quote', async () => {
    const response = await POST(request({ items, recipient }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ quote_id: 'quote-1', shipping_cost: 5.5, free_shipping: false })
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    expect(mocks.calculateShipping).toHaveBeenCalledWith(expect.objectContaining({ address1: recipient.address1 }),
      [{ variant_id: 222, quantity: 1 }])
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ customer_id: 'buyer-1', amount_cents: 550, merchandise_subtotal_cents: 2000, provider_rate_cents: 550, source: 'printful' }))
    expect(JSON.stringify(mocks.insert.mock.calls[0][0])).not.toContain(recipient.address1)
  })
  it('free customer quotes still require current provider-rate evidence', async () => {
    db(80)
    const response = await POST(request({ items, recipient }))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ shipping_cost: 0, free_shipping: true })
    expect(mocks.calculateShipping).toHaveBeenCalledTimes(1)
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ amount_cents: 0, provider_rate_cents: 550, source: 'free_threshold' }))
  })
  it('fails closed without minting a quote on provider outage', async () => {
    mocks.calculateShipping.mockRejectedValue(new Error('synthetic outage'))
    const response = await POST(request({ items, recipient }))
    expect(response.status).toBe(503)
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('fails closed on an empty or malformed provider rate', async () => {
    for (const rates of [[], [{ rate: 'not-a-rate' }]]) {
      mocks.calculateShipping.mockResolvedValueOnce(rates)
      const response = await POST(request({ items, recipient }))
      expect(response.status).toBe(503)
    }
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('rejects an unavailable mapping before a provider call or receipt write', async () => {
    db(20, false)
    const response = await POST(request({ items, recipient }))
    expect(response.status).toBe(409)
    expect(mocks.calculateShipping).not.toHaveBeenCalled()
    expect(mocks.insert).not.toHaveBeenCalled()
  })
})
