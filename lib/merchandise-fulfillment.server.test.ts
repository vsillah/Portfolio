import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), createOrder: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }))
vi.mock('@/lib/printful', () => ({ printful: { createOrder: mocks.createOrder } }))
import { submitPaidMerchandise } from './merchandise-fulfillment.server'

const order = {
  id: 101, status: 'completed', printful_order_id: null,
  shipping_address: { address1: 'Example St', city: 'Example', state_code: 'NY', zip: '10001', country_code: 'US' },
  guest_email: 'fixture@example.test', guest_name: 'Fixture Buyer', user_id: null,
  total_amount: 20, shipping_cost: 5, tax: 0,
}
const rows: Record<string, unknown[]> = {
  order_items: [{ product_id: 7, product_variant_id: 9, printful_variant_id: '100', quantity: 1 }],
  product_variants: [{ id: 9, product_id: 7, is_available: true, printful_variant_id: 100, printful_sync_variant_id: 200 }],
  products: [{ id: 7, printful_product_id: 300 }],
}
function query(table: string) {
  const chain: any = {}
  for (const method of ['select', 'eq', 'not', 'in']) chain[method] = vi.fn().mockReturnValue(chain)
  chain.then = (resolve: (value: unknown) => void) => resolve({ data: rows[table] || [], error: null })
  return chain
}

describe('paid merchandise submission', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('PRINTFUL_STORE_ID', '12345')
    vi.stubEnv('PRINTFUL_API_KEY', 'fixture-key')
    mocks.from.mockImplementation(query)
    mocks.rpc.mockImplementation(async (name: string) => ({ data: name === 'claim_merchandise_fulfillment' ? true : true, error: null }))
  })

  it('makes zero provider calls when shipping is missing', async () => {
    expect(await submitPaidMerchandise({ ...order, shipping_address: null })).toEqual({ state: 'blocked', blocker: 'shipping_incomplete' })
    expect(mocks.rpc).toHaveBeenCalledWith('block_merchandise_fulfillment', { p_order_id: 101, p_code: 'shipping_incomplete' })
    expect(mocks.createOrder).not.toHaveBeenCalled()
  })

  it('makes zero provider calls when another webhook owns the claim', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: false, error: null })
    expect(await submitPaidMerchandise(order)).toEqual({ state: 'claimed_elsewhere' })
    expect(mocks.createOrder).not.toHaveBeenCalled()
  })

  it.each(['4xx', '5xx'])('records an ambiguous %s provider failure without resubmission', async (kind) => {
    mocks.createOrder.mockRejectedValueOnce(new Error(`provider ${kind} fixture`))
    expect(await submitPaidMerchandise(order)).toEqual({ state: 'reconciliation_required', code: 'provider_result_unknown' })
    expect(mocks.createOrder).toHaveBeenCalledTimes(1)
    expect(mocks.rpc).toHaveBeenCalledWith('finish_merchandise_fulfillment', expect.objectContaining({
      p_provider_order_id: null, p_failure_code: 'provider_result_unknown',
    }))
  })

  it('sends exactly one complete mapped order after a claim', async () => {
    mocks.createOrder.mockResolvedValue({ id: 700, status: 'pending', costs: { total: '10' } })
    expect(await submitPaidMerchandise(order)).toEqual({ state: 'accepted', providerOrderId: 700, providerStatus: 'pending', cost: '10' })
    expect(mocks.createOrder).toHaveBeenCalledWith('portfolio-order-101', expect.objectContaining({ city: 'Example' }),
      [{ sync_variant_id: 200, quantity: 1 }], expect.any(Object))
    expect(mocks.createOrder).toHaveBeenCalledTimes(1)
  })

  it('records a provider draft as reconciliation required, never as confirmed fulfillment', async () => {
    mocks.createOrder.mockResolvedValue({ id: 701, status: 'draft', costs: { total: '10' } })
    expect(await submitPaidMerchandise(order)).toEqual({ state: 'reconciliation_required', code: 'provider_not_confirmed' })
    expect(mocks.rpc).toHaveBeenCalledWith('finish_merchandise_fulfillment', expect.objectContaining({
      p_provider_order_id: 701, p_provider_status: 'draft', p_failure_code: 'provider_not_confirmed',
    }))
    expect(mocks.createOrder).toHaveBeenCalledTimes(1)
  })

  it('makes no provider call for a completed order that already has a provider order', async () => {
    expect(await submitPaidMerchandise({ ...order, printful_order_id: 701 })).toEqual({ state: 'blocked', blocker: 'already_submitted' })
    expect(mocks.createOrder).not.toHaveBeenCalled()
  })
})
