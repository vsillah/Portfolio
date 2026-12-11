import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }))
import { recordMerchandisePaymentBaselinesAtomically } from './merchandise-monitor-baseline.server'

const address = { address1: '1 Fiction Lane', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const orders = [
  { id: 91, final_amount: 20, shipping_address: address, stripe_payment_intent_id: 'pi_synthetic_91', guest_name: 'Synthetic One', guest_email: 'one@example.invalid' },
  { id: 92, final_amount: 21, shipping_address: address, stripe_payment_intent_id: 'pi_synthetic_92', guest_name: 'Synthetic Two', guest_email: 'two@example.invalid' },
]
const items = [{ product_id: 5, product_variant_id: 6, service_id: null, printful_variant_id: '106', quantity: 1 }]

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('MERCHANDISE_QUALIFICATION_HMAC_KEY', 'synthetic-monitor-key-with-at-least-32-characters')
  mocks.from.mockImplementation((table: string) => {
    if (table === 'order_items') return { select: () => ({ eq: async () => ({ data: items, error: null }) }) }
    throw new Error(`Unexpected synthetic table ${table}`)
  })
  mocks.rpc.mockResolvedValue({ data: 2, error: null })
})

describe('atomic merchandise payment baselines', () => {
  it('derives both digests in the runtime and sends one redacted RPC batch', async () => {
    await recordMerchandisePaymentBaselinesAtomically(orders.map((order) => ({
      order,
      payment: { id: order.stripe_payment_intent_id, amount_received: order.final_amount * 100, currency: 'usd' },
    })))

    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    const [name, args] = mocks.rpc.mock.calls[0]
    expect(name).toBe('record_merchandise_monitor_payment_baselines')
    expect(args.p_baselines).toHaveLength(2)
    expect(args.p_baselines.map((row: { order_id: number }) => row.order_id)).toEqual([91, 92])
    expect(args.p_baselines.every((row: Record<string, unknown>) =>
      typeof row.item_digest === 'string' && /^[a-f0-9]{64}$/.test(row.item_digest as string) &&
      typeof row.recipient_digest === 'string' && /^[a-f0-9]{64}$/.test(row.recipient_digest as string) &&
      typeof row.payment_intent_digest === 'string' && /^[a-f0-9]{64}$/.test(row.payment_intent_digest as string)
    )).toBe(true)
  })

  it('fails closed when the atomic RPC does not accept the complete batch', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: 1, error: null })
    await expect(recordMerchandisePaymentBaselinesAtomically(orders.map((order) => ({
      order,
      payment: { id: order.stripe_payment_intent_id, amount_received: order.final_amount * 100, currency: 'usd' },
    })))).rejects.toThrow('Paid baseline transaction failed')
  })
})
