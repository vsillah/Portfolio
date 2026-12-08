import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recipientFingerprint, resolvedMerchandiseRecipient } from '@/lib/merchandise-qualification-fingerprint'
import { itemDigest, providerIdentityFingerprint, type MonitorJob } from '@/lib/merchandise-monitor'

const fixture = vi.hoisted(() => ({
  jobs: [] as MonitorJob[], cursor: 0, evidence: false,
  recovery: null as { classification: string; provider_fingerprint: string } | null,
  acceptanceProviderOrderId: null as number | null, rpc: vi.fn(), from: vi.fn(), reads: [] as string[],
  lastEvidenceDigest: '' as string,
}))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: fixture.from, rpc: fixture.rpc } }))
import { runMerchandiseMonitor } from './merchandise-monitor.server'

const now = new Date('2026-12-07T20:00:00.000Z')
const address = { address1: '1 Fiction Lane', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const order = { id: 12, status: 'completed', fulfillment_status: 'processing', printful_order_id: 77,
  tracking_number: null, shipping_address: address, final_amount: 20,
  guest_name: 'Synthetic Customer', guest_email: 'synthetic@example.invalid', user_id: null }
const items = [{ product_id: 5, product_variant_id: 6, service_id: null, printful_variant_id: '106', quantity: 2 }]
const provider = { id: 77, external_id: 'portfolio-order-12', status: 'inprocess',
  recipient: { ...address, name: 'Synthetic Customer', email: 'synthetic@example.invalid' },
  items: [{ variant_id: 106, quantity: 2 }], shipments: [] as Array<{ tracking_number: string }> }
const job: MonitorJob = { order_id: 12, external_id: 'portfolio-order-12', state: 'processing',
  provider_order_id: 77, provider_status: 'inprocess', updated_at: '2026-12-07T19:00:00.000Z', tracking_updated_at: null }

beforeEach(() => {
  vi.clearAllMocks()
  process.env.MERCHANDISE_QUALIFICATION_HMAC_KEY = 'synthetic-monitor-key-with-at-least-32-characters'
  fixture.jobs = [job]
  fixture.cursor = 0
  fixture.evidence = false
  fixture.recovery = null
  fixture.acceptanceProviderOrderId = null
  fixture.reads = []
  fixture.lastEvidenceDigest = ''
  fixture.rpc.mockResolvedValue({ data: 0, error: null })
  fixture.from.mockImplementation((table: string) => {
    fixture.reads.push(table)
    if (!['merchandise_monitor_cursor', 'merchandise_fulfillment_jobs', 'orders', 'order_items',
      'merchandise_monitor_payment_baselines', 'merchandise_monitor_carrier_evidence',
      'merchandise_recovery_cases', 'merchandise_fulfillment_receipts'].includes(table))
      throw new Error(`Unexpected table: ${table}`)
    const filters: Record<string, unknown> = {}
    let after = 0
    let update: Record<string, unknown> | null = null
    const result = () => {
      if (table === 'merchandise_monitor_cursor') {
        if (update) { fixture.cursor = Number(update.last_order_id); return { data: null, error: null } }
        return { data: { last_order_id: fixture.cursor }, error: null }
      }
      if (table === 'merchandise_fulfillment_jobs') return { data: fixture.jobs.filter((row) => row.order_id > after).slice(0, 25), error: null }
      if (table === 'orders') return { data: { ...order, id: filters.id }, error: null }
      if (table === 'order_items') return { data: items, error: null }
      if (table === 'merchandise_monitor_payment_baselines') return { data: {
        approved_total_cents: 2000, item_digest: itemDigest(items)!,
        recipient_digest: recipientFingerprint(address, resolvedMerchandiseRecipient(order))!,
      }, error: null }
      if (table === 'merchandise_recovery_cases') return { data: fixture.recovery, error: null }
      if (table === 'merchandise_fulfillment_receipts') return {
        data: fixture.acceptanceProviderOrderId == null ? [] : [{ provider_order_id: fixture.acceptanceProviderOrderId }], error: null,
      }
      fixture.lastEvidenceDigest = String(filters.tracking_digest ?? '')
      return { data: fixture.evidence ? [{ id: 1 }] : [], error: null }
    }
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { filters[key] = value; return query },
      gt: (_key: string, value: number) => { after = value; return query },
      order: () => query,
      limit: () => query,
      single: async () => result(),
      maybeSingle: async () => result(),
      update: (value: Record<string, unknown>) => {
        if (table !== 'merchandise_monitor_cursor') throw new Error(`Unexpected update: ${table}`)
        update = value; return query
      },
      insert: () => { throw new Error(`Unexpected insert: ${table}`) },
      delete: () => { throw new Error(`Unexpected delete: ${table}`) },
      then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(resolve(result())),
    }
    return query
  })
})

function reader(value = provider) {
  return { getOrder: vi.fn().mockResolvedValue(value), getOrderByExternalId: vi.fn().mockResolvedValue(value),
    createOrder: vi.fn(), updateOrder: vi.fn(), cancelOrder: vi.fn() }
}

describe('merchandise monitor runner boundary', () => {
  it('reads each bound provider order once, records each observation, and stays quiet on repeat', async () => {
    const api = reader()
    const first = await runMerchandiseMonitor(api, now)
    const second = await runMerchandiseMonitor(api, now)
    expect(first).toMatchObject({ checked: 1, incidentsChanged: 0, nextCursor: 12 })
    expect(second).toMatchObject({ checked: 1, incidentsChanged: 0 })
    expect(api.getOrder).toHaveBeenCalledTimes(2)
    expect(api.getOrderByExternalId).not.toHaveBeenCalled()
    expect(fixture.rpc).toHaveBeenCalledTimes(2)
    expect(fixture.rpc.mock.calls.every(([name, args]) => name === 'record_merchandise_monitor_observation' &&
      args.p_order_id === 12 && args.p_codes.length === 0 && args.p_verified_parity === true)).toBe(true)
    expect(fixture.cursor).toBe(12)
    expect(fixture.reads).not.toContain('payments')
    expect(fixture.reads).not.toContain('refunds')
    expect(fixture.reads).not.toContain('notifications')
    expect(api.createOrder).not.toHaveBeenCalled()
    expect(api.updateOrder).not.toHaveBeenCalled()
    expect(api.cancelOrder).not.toHaveBeenCalled()
  })
  it('uses only external lookup when the provider id is absent', async () => {
    fixture.jobs = [{ ...job, provider_order_id: null }]
    const api = reader()
    await runMerchandiseMonitor(api, now)
    expect(api.getOrder).not.toHaveBeenCalled()
    expect(api.getOrderByExternalId).toHaveBeenCalledExactlyOnceWith(job.external_id)
  })
  it('bounds a runner page to 25 provider reads and observation calls', async () => {
    fixture.jobs = Array.from({ length: 26 }, (_, index) => ({ ...job, order_id: index + 1 }))
    const api = reader()
    const result = await runMerchandiseMonitor(api, now)
    expect(result.checked).toBe(25)
    expect(api.getOrder).toHaveBeenCalledTimes(25)
    expect(fixture.rpc).toHaveBeenCalledTimes(25)
    expect(result.nextCursor).toBe(25)
  })
  it('distinguishes verified 404 from a provider outage without closing parity', async () => {
    const missing = reader()
    missing.getOrder.mockRejectedValueOnce(new Error('Printful API error (404): missing'))
    await runMerchandiseMonitor(missing, now)
    expect(fixture.rpc.mock.lastCall?.[1]).toMatchObject({ p_provider_order_id: null, p_verified_parity: false })
    expect(fixture.rpc.mock.lastCall?.[1].p_codes).not.toContain('provider_read_unavailable')
    fixture.cursor = 0
    const outage = reader()
    outage.getOrder.mockRejectedValueOnce(new Error('synthetic 503 outage'))
    await runMerchandiseMonitor(outage, now)
    expect(fixture.rpc.mock.lastCall?.[1].p_codes).toContain('provider_read_unavailable')
    expect(fixture.rpc.mock.lastCall?.[1].p_verified_parity).toBe(false)
    expect(outage.getOrder).toHaveBeenCalledTimes(1)
  })
  it('wraps the cursor and persists the last observed order', async () => {
    fixture.cursor = 999
    const api = reader()
    const result = await runMerchandiseMonitor(api, now)
    expect(result.nextCursor).toBe(12)
    expect(fixture.cursor).toBe(12)
    expect(api.getOrder).toHaveBeenCalledTimes(1)
  })
  it('binds independent carrier evidence to the current tracking digest', async () => {
    fixture.evidence = true
    const shipped = { ...provider, status: 'fulfilled', shipments: [{ tracking_number: 'SYNTHETIC-123' }] }
    const api = reader(shipped)
    await runMerchandiseMonitor(api, now)
    expect(fixture.lastEvidenceDigest).toMatch(/^[a-f0-9]{64}$/)
    expect(fixture.rpc.mock.lastCall?.[1].p_tracking_digest).toBe(fixture.lastEvidenceDigest)
    expect(fixture.rpc.mock.lastCall?.[1].p_codes).not.toContain('carrier_acceptance_unverified')
    expect(api.getOrder).toHaveBeenCalledTimes(1)
  })
  it('keeps adopted drafts bound to numeric evidence and reports external-reference drift separately', async () => {
    fixture.recovery = { classification: 'existing_unconfirmed_provider_draft', provider_fingerprint: providerIdentityFingerprint(77) }
    fixture.acceptanceProviderOrderId = 77
    const api = reader({ ...provider, external_id: 'provider-generated-draft-ref' })
    await runMerchandiseMonitor(api, now)
    expect(fixture.rpc.mock.lastCall?.[1].p_codes).toContain('provider_external_reference_drift')
    expect(fixture.rpc.mock.lastCall?.[1].p_codes).not.toContain('provider_identity_drift')
    fixture.cursor = 0
    fixture.acceptanceProviderOrderId = 78
    await runMerchandiseMonitor(reader(), now)
    expect(fixture.rpc.mock.lastCall?.[1].p_codes).toContain('historical_provider_identity_drift')
  })
})
