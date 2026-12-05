import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  qualify: vi.fn(),
  currentQuote: vi.fn(),
}))
vi.mock('@/lib/merchandise-address.server', () => ({ qualifyMerchandiseAddress: mocks.qualify }))
vi.mock('@/lib/merchandise-shipping-quotes.server', () => ({ currentBoundShippingQuote: mocks.currentQuote }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
    },
  },
  supabaseAdmin: {
    from: mocks.from,
  },
}))

import { POST } from './route'

function request(body: unknown, token?: string) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  }
  if (token) headers.authorization = `Bearer ${token}`
  return new NextRequest('http://localhost/api/checkout', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

function signedIn() {
  mocks.getUser.mockResolvedValue({
    data: { user: { id: 'user-1' } },
    error: null,
  })
}

describe('POST /api/checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.qualify.mockResolvedValue({ qualified: true })
    mocks.currentQuote.mockResolvedValue({ amountCents: 550, merchandiseSubtotalCents: 2000 })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('requires a signed-in user before creating an order', async () => {
    const missing = await POST(request({ cartItems: [{ itemType: 'product', productId: 1, quantity: 1 }] }))
    expect(missing.status).toBe(401)
    expect(await missing.json()).toMatchObject({
      error: expect.stringContaining('sign in'),
    })
    expect(mocks.getUser).not.toHaveBeenCalled()
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('rejects an invalid session token', async () => {
    mocks.getUser.mockResolvedValue({
      data: { user: null },
      error: { message: 'bad jwt' },
    })

    const response = await POST(request({ cartItems: [{ itemType: 'product', productId: 1, quantity: 1 }] }, 'bad-token'))

    expect(response.status).toBe(401)
    expect(mocks.getUser).toHaveBeenCalledWith('bad-token')
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('rejects an empty cart after authentication', async () => {
    signedIn()

    const response = await POST(request({ cartItems: [] }, 'user-token'))

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Cart is empty' })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('requires a shipping address for merchandise variants', async () => {
    signedIn()
    mocks.qualify.mockResolvedValue({ qualified: false, blocker: 'address_incomplete' })

    const response = await POST(request({
      cartItems: [{
        itemType: 'product',
        productId: 1,
        variantId: 77,
        quantity: 1,
      }],
    }, 'user-token'))

    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      blocker: 'address_incomplete',
    })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it.each(['address_invalid', 'address_correction_required', 'address_validation_unavailable'])('blocks %s before order persistence', async (blocker) => {
    signedIn()
    mocks.qualify.mockResolvedValue({ qualified: false, blocker })
    const response = await POST(request({
      cartItems: [{ itemType: 'product', productId: 1, variantId: 77, quantity: 1 }],
      shippingAddress: { address1: 'synthetic', city: 'synthetic', state_code: 'NY', zip: '10001', country_code: 'US' },
    }, 'user-token'))
    expect(response.status).toBe(blocker === 'address_validation_unavailable' ? 503 : 409)
    expect(await response.json()).toMatchObject({ blocker })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('never creates a chargeable merchandise order when store or mapping is incomplete', async () => {
    signedIn()
    vi.stubEnv('PRINTFUL_STORE_ID', '')
    vi.stubEnv('PRINTFUL_API_KEY', '')
    const insertOrder = vi.fn()
    mocks.from.mockImplementation((table: string) => {
      if (table === 'products') return { select: () => ({ in: async () => ({
        data: [{ id: 1, price: 20, is_print_on_demand: true, printful_product_id: 123 }], error: null,
      }) }) }
      if (table === 'product_variants') return { select: () => ({ in: async () => ({
        data: [{ id: 77, product_id: 1, price: 20, is_available: true, printful_variant_id: 777, printful_sync_variant_id: null }], error: null,
      }) }) }
      if (table === 'orders') return { insert: insertOrder }
      throw new Error(`Unexpected table: ${table}`)
    })
    const response = await POST(request({
      cartItems: [{ itemType: 'product', productId: 1, variantId: 77, quantity: 1 }],
      shippingAddress: { address1: 'Example St', city: 'Example', state_code: 'NY', zip: '10001', country_code: 'US' },
      subtotal: 20, finalTotal: 20,
    }, 'user-token'))
    expect(response.status).toBe(503)
    expect(insertOrder).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })

  it('rejects missing, changed, or expired shipping quotes before order persistence', async () => {
    signedIn()
    mocks.currentQuote.mockResolvedValue(null)
    const response = await POST(request({
      cartItems: [{ itemType: 'product', productId: 1, variantId: 77, quantity: 1 }],
      shippingAddress: { address1: 'Fiction Way', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' },
      shippingQuoteId: 'stale-quote', shippingCost: 0,
    }, 'user-token'))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ blocker: 'shipping_quote_invalid' })
    expect(mocks.currentQuote).toHaveBeenCalledWith('stale-quote', 'user-1', expect.any(Object), expect.any(Array))
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it.each([
    ['sync-only', 777, null],
    ['variant-only', null, 888],
  ])('creates a merchandise order with a %s Printful mapping', async (_label, syncId, variantId) => {
    signedIn()
    vi.stubEnv('PRINTFUL_STORE_ID', '12345')
    vi.stubEnv('PRINTFUL_API_KEY', 'fixture-key')
    const insertOrder = vi.fn()
    const insertItems = vi.fn().mockResolvedValue({ error: null })
    mocks.from.mockImplementation((table: string) => {
      if (table === 'products') return { select: () => ({ in: async () => ({
        data: [{ id: 1, price: 20, is_print_on_demand: true, printful_product_id: 123 }], error: null,
      }) }) }
      if (table === 'product_variants') return { select: () => ({ in: async () => ({
        data: [{ id: 77, product_id: 1, price: 20, is_available: true,
          printful_variant_id: variantId, printful_sync_variant_id: syncId }], error: null,
      }) }) }
      if (table === 'orders') return { insert: (payload: Record<string, unknown>) => {
        insertOrder(payload)
        return { select: () => ({ single: async () => ({ data: { id: 501, ...payload }, error: null }) }) }
      } }
      if (table === 'order_items') return { insert: insertItems }
      if (table === 'user_profiles') return { update: () => ({ eq: async () => ({ error: null }) }) }
      throw new Error(`Unexpected table: ${table}`)
    })
    try {
      const response = await POST(request({
        cartItems: [{ itemType: 'product', productId: 1, variantId: 77, quantity: 1 }],
        shippingAddress: { address1: 'Example St', city: 'Example', state_code: 'NY', zip: '10001', country_code: 'US' },
        subtotal: 1, discountAmount: 999, tax: 999, finalTotal: 1,
        shippingQuoteId: 'quote-1', shippingCost: 999,
      }, 'user-token'))
      expect(response.status).toBe(200)
      expect(insertOrder).toHaveBeenCalledWith(expect.objectContaining({
        fulfillment_contract_version: 1, shipping_quote_id: 'quote-1',
        total_amount: 20, discount_amount: 0, tax: 0, shipping_cost: 5.5, final_amount: 25.5,
      }))
      expect(insertItems).toHaveBeenCalledWith([expect.objectContaining({ printful_variant_id: variantId })])
      mocks.currentQuote.mockResolvedValue({ amountCents: 550, merchandiseSubtotalCents: 3000 })
      const stale = await POST(request({
        cartItems: [{ itemType: 'product', productId: 1, variantId: 77, quantity: 1 }],
        shippingAddress: { address1: 'Example St', city: 'Example', state_code: 'NY', zip: '10001', country_code: 'US' },
        shippingQuoteId: 'quote-1', shippingCost: 5.5,
      }, 'user-token'))
      expect(stale.status).toBe(409)
      expect(await stale.json()).toMatchObject({ blocker: 'shipping_quote_invalid' })
      expect(insertOrder).toHaveBeenCalledTimes(1)
    } finally { vi.unstubAllEnvs() }
  })

  it('creates a pending order and line items for a priced digital product', async () => {
    signedIn()
    const orderInsert = vi.fn()
    const itemInsert = vi.fn().mockResolvedValue({ error: null })
    const productIn = vi.fn().mockResolvedValue({
      data: [{ id: 11, price: 40, is_print_on_demand: false }],
      error: null,
    })

    mocks.from.mockImplementation((table: string) => {
      if (table === 'products') {
        return {
          select: vi.fn(() => ({ in: productIn })),
        }
      }
      if (table === 'orders') {
        return {
          insert: (payload: Record<string, unknown>) => {
            orderInsert(payload)
            return {
              select: () => ({
                single: () => Promise.resolve({
                  data: { id: 501, ...payload },
                  error: null,
                }),
              }),
            }
          },
        }
      }
      if (table === 'order_items') {
        return { insert: itemInsert }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await POST(request({
      cartItems: [{ itemType: 'product', productId: 11, quantity: 2 }],
      subtotal: 80,
      discountAmount: 0,
      finalTotal: 80,
    }, 'user-token'))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.success).toBe(true)
    expect(orderInsert).toHaveBeenCalledWith(expect.objectContaining({
      user_id: 'user-1',
      guest_email: null,
      total_amount: 80,
      final_amount: 80,
      status: 'pending',
    }))
    expect(itemInsert).toHaveBeenCalledWith([
      expect.objectContaining({
        order_id: 501,
        product_id: 11,
        service_id: null,
        quantity: 2,
        price_at_purchase: 40,
      }),
    ])
    expect(productIn).toHaveBeenCalledWith('id', [11])
  })

  it('marks quote-based checkouts as quote_pending without charging a service price', async () => {
    signedIn()
    const orderInsert = vi.fn()
    const itemInsert = vi.fn().mockResolvedValue({ error: null })

    mocks.from.mockImplementation((table: string) => {
      if (table === 'services') {
        return {
          select: vi.fn(() => ({
            in: vi.fn().mockResolvedValue({
              data: [{ id: 'svc-1', price: 1200, is_quote_based: true }],
              error: null,
            }),
          })),
        }
      }
      if (table === 'orders') {
        return {
          insert: (payload: Record<string, unknown>) => {
            orderInsert(payload)
            return {
              select: () => ({
                single: () => Promise.resolve({
                  data: { id: 777, ...payload },
                  error: null,
                }),
              }),
            }
          },
        }
      }
      if (table === 'order_items') {
        return { insert: itemInsert }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const response = await POST(request({
      cartItems: [{ itemType: 'service', serviceId: 'svc-1', quantity: 1 }],
      subtotal: 0,
      discountAmount: 0,
      finalTotal: 0,
      hasQuoteBasedItems: true,
    }, 'user-token'))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.hasQuoteBasedItems).toBe(true)
    expect(orderInsert).toHaveBeenCalledWith(expect.objectContaining({
      status: 'quote_pending',
      user_id: 'user-1',
    }))
    expect(itemInsert).toHaveBeenCalledWith([
      expect.objectContaining({
        order_id: 777,
        service_id: 'svc-1',
        product_id: null,
        price_at_purchase: 0,
      }),
    ])
  })
})
