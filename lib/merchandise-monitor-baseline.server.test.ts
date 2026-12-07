import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recipientFingerprint, resolvedMerchandiseRecipient } from '@/lib/merchandise-qualification-fingerprint'
import { itemDigest } from '@/lib/merchandise-monitor'

const mocks = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), prior: null as Record<string, unknown> | null }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { recordMerchandisePaymentBaseline } from './merchandise-monitor-baseline.server'

const address = { address1: '1 Fiction Lane', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const items = [{ product_id: 5, product_variant_id: 6, service_id: null, printful_variant_id: '106', quantity: 2 }]
const order = { id: 91, final_amount: 20, shipping_address: address, stripe_payment_intent_id: 'pi_synthetic',
  guest_name: 'Synthetic Customer', guest_email: 'synthetic@example.invalid' }
const payment = { id: 'pi_synthetic', amount_received: 2000, currency: 'usd' }

beforeEach(() => {
  vi.clearAllMocks()
  process.env.MERCHANDISE_QUALIFICATION_HMAC_KEY = 'synthetic-monitor-key-with-at-least-32-characters'
  mocks.prior = null
  mocks.insert.mockResolvedValue({ error: null })
  mocks.from.mockImplementation((table: string) => {
    if (table === 'order_items') return { select: () => ({ eq: async () => ({ data: items, error: null }) }) }
    if (table === 'merchandise_monitor_payment_baselines') return {
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mocks.prior, error: null }) }) }),
      insert: mocks.insert,
    }
    throw new Error(`Unexpected synthetic table ${table}`)
  })
})

function expectedBaseline() {
  return {
    approved_total_cents: 2000, currency: 'USD', item_digest: itemDigest(items),
    recipient_digest: recipientFingerprint(address, resolvedMerchandiseRecipient(order)),
    payment_intent_digest: createHash('sha256').update('stripe-payment-intent:v1:pi_synthetic').digest('hex'),
  }
}

describe('immutable merchandise payment baseline', () => {
  it('records a missing baseline once with no provider call', async () => {
    await recordMerchandisePaymentBaseline(order, payment)
    expect(mocks.insert).toHaveBeenCalledWith({ order_id: 91, ...expectedBaseline() })
  })
  it('accepts a matching signed replay without a second insert', async () => {
    mocks.prior = expectedBaseline()
    await recordMerchandisePaymentBaseline(order, payment)
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('rejects a conflicting existing baseline', async () => {
    mocks.prior = { ...expectedBaseline(), approved_total_cents: 1999 }
    await expect(recordMerchandisePaymentBaseline(order, payment)).rejects.toThrow('Immutable paid baseline conflict')
    expect(mocks.insert).not.toHaveBeenCalled()
  })
  it('rejects a missing baseline after an insert failure', async () => {
    mocks.insert.mockResolvedValueOnce({ error: { message: 'synthetic insert failure' } })
    await expect(recordMerchandisePaymentBaseline(order, payment)).rejects.toThrow('Paid baseline persistence failed')
  })
})
