import { beforeEach, describe, expect, it } from 'vitest'
import { recipientFingerprint, resolvedMerchandiseRecipient } from '@/lib/merchandise-qualification-fingerprint'
import { classifyMerchandiseObservation, itemDigest, monitorThresholds, providerIdentityFingerprint,
  type MonitorBaseline, type MonitorItem, type MonitorJob, type MonitorOrder, type ProviderObservation } from './merchandise-monitor'

const now = new Date('2026-12-07T20:00:00.000Z')
const address = { address1: '1 Fiction Lane', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const items: MonitorItem[] = [{ product_id: 5, product_variant_id: 6, printful_variant_id: '106', quantity: 2 }]
const order: MonitorOrder = { id: 12, status: 'completed', fulfillment_status: 'processing', printful_order_id: 77,
  tracking_number: null, shipping_address: address, final_amount: 20,
  guest_name: 'Synthetic Customer', guest_email: 'synthetic@example.invalid' }
const job: MonitorJob = { order_id: 12, external_id: 'portfolio-order-12', state: 'processing', provider_order_id: 77,
  provider_status: 'inprocess', updated_at: '2026-12-07T19:00:00.000Z', tracking_updated_at: null }
const provider: ProviderObservation = { id: 77, external_id: 'portfolio-order-12', status: 'inprocess', recipient: { ...address, name: 'Synthetic Customer', email: 'synthetic@example.invalid' },
  items: [{ variant_id: 106, quantity: 2 }], shipments: [] }
const thresholds = { processingHours: 72, trackingHours: 24, carrierHours: 48 }
let baseline: MonitorBaseline
beforeEach(() => {
  process.env.MERCHANDISE_QUALIFICATION_HMAC_KEY = 'synthetic-monitor-key-with-at-least-32-characters'
  baseline = { approved_total_cents: 2000, item_digest: itemDigest(items)!,
    recipient_digest: recipientFingerprint(address, resolvedMerchandiseRecipient(order))! }
})
const check = (overrides: Partial<Parameters<typeof classifyMerchandiseObservation>[0]> = {}) =>
  classifyMerchandiseObservation({ order, job, items, baseline, provider, now, thresholds, ...overrides })

describe('merchandise reconciliation classification', () => {
  it('is quiet for repeated healthy observations and calls no providers itself', () => {
    expect(check().codes).toEqual([])
    expect(check()).toEqual(check())
    expect(check().verifiedParity).toBe(true)
  })
  it.each([
    ['failed', 'provider_rejected_or_failed'], ['rejected', 'provider_rejected_or_failed'],
    ['canceled', 'provider_cancelled'], ['onhold', 'provider_hold'], ['returned', 'provider_returned'],
  ])('classifies %s without mutation', (status, code) => {
    expect(check({ provider: { ...provider, status } }).codes).toContain(code)
  })
  it('holds historical amounts and detects immutable item, recipient and total drift', () => {
    expect(check({ baseline: null }).codes).toContain('amount_evidence_missing')
    expect(check({ order: { ...order, final_amount: 21 } }).codes).toContain('approved_total_drift')
    expect(check({ items: [{ ...items[0], quantity: 3 }] }).codes).toContain('immutable_item_drift')
    expect(check({ order: { ...order, shipping_address: { ...address, zip: '00001' } } }).codes).toContain('immutable_recipient_drift')
    expect(check({ order: { ...order, guest_name: 'Another Name' } }).codes).toContain('immutable_recipient_drift')
    expect(check({ order: { ...order, guest_email: 'changed@example.invalid' } }).codes).toContain('immutable_recipient_drift')
    expect(check({ order: { ...order, shipping_address: {} } }).codes).toContain('recipient_incomplete')
  })
  it('finds provider item, recipient, and identity parity drift', () => {
    expect(check({ provider: { ...provider, items: [{ variant_id: 106, quantity: 1 }] } }).codes).toContain('provider_item_quantity_drift')
    expect(check({ provider: { ...provider, recipient: { ...address, name: 'Synthetic Customer', email: 'synthetic@example.invalid', zip: '00001' } } }).codes).toContain('provider_recipient_drift')
    expect(check({ provider: { ...provider, recipient: { ...address, name: 'Another Name', email: 'synthetic@example.invalid' } } }).codes).toContain('provider_recipient_drift')
    expect(check({ provider: { ...provider, recipient: { ...address, name: 'Synthetic Customer', email: 'changed@example.invalid' } } }).codes).toContain('provider_recipient_drift')
    expect(check({ provider: { ...provider, id: 78 } }).codes).toContain('provider_identity_drift')
  })
  it('separates adopted-draft external-reference drift from numeric identity drift', () => {
    const adopted = { provider_order_id: 77, evidence_provider_fingerprint: providerIdentityFingerprint(77), acceptance_provider_order_id: 77 }
    const result = check({ historicalDraft: adopted, provider: { ...provider, external_id: 'provider-generated-draft-ref' } })
    expect(result.codes).toContain('provider_external_reference_drift')
    expect(result.codes).not.toContain('provider_identity_drift')
    expect(result.codes).not.toContain('historical_provider_identity_drift')
    expect(check({ historicalDraft: { ...adopted, acceptance_provider_order_id: 78 } }).codes)
      .toContain('historical_provider_identity_drift')
    expect(check({ historicalDraft: { ...adopted, evidence_provider_fingerprint: 'a'.repeat(64) } }).codes)
      .toContain('historical_provider_identity_drift')
  })
  it('classifies stale processing at the boundary and leaves a provider outage unresolved', () => {
    expect(check({ job: { ...job, updated_at: '2026-12-04T20:00:01.000Z' } }).codes).not.toContain('stale_processing')
    expect(check({ job: { ...job, updated_at: '2026-12-04T20:00:00.000Z' } }).codes).toContain('stale_processing')
    expect(check({ provider: null, providerUnavailable: true }).verifiedParity).toBe(false)
    expect(check({ provider: null, providerUnavailable: true }).codes).toContain('provider_read_unavailable')
  })
  it('detects missed webhook, missing tracking and preallocated tracking without carrier acceptance', () => {
    const shipped = { ...provider, status: 'fulfilled', shipments: [{ tracking_number: 'SYNTHETIC-123' }] }
    expect(check({ provider: shipped }).codes).toContain('webhook_loss')
    expect(check({ provider: { ...shipped, shipments: [] }, job: { ...job, updated_at: '2026-12-06T20:00:00.000Z' } }).codes).toContain('missing_tracking')
    const aged = check({ provider: shipped, job: { ...job, tracking_updated_at: '2026-12-05T20:00:00.000Z' } })
    expect(aged.codes).toContain('carrier_acceptance_unverified')
    expect(aged.verifiedParity).toBe(false)
    expect(check({ provider: shipped, job: { ...job, tracking_updated_at: '2026-12-05T20:00:00.000Z' }, carrierAccepted: true }).codes)
      .not.toContain('carrier_acceptance_unverified')
  })
  it('uses bounded configurable thresholds', () => {
    expect(monitorThresholds({ MERCHANDISE_MONITOR_PROCESSING_HOURS: '12', MERCHANDISE_MONITOR_TRACKING_HOURS: '0' } as unknown as NodeJS.ProcessEnv))
      .toEqual({ processingHours: 12, trackingHours: 24, carrierHours: 48 })
  })
  it('closes a delivered state only with matching provider and independent carrier evidence', () => {
    const shipped = { ...provider, status: 'fulfilled', shipments: [{ tracking_number: 'SYNTHETIC-123' }] }
    const delivered = { ...order, fulfillment_status: 'delivered', tracking_number: 'SYNTHETIC-123' }
    const shippedJob = { ...job, state: 'shipped', tracking_updated_at: '2026-12-05T20:00:00.000Z' }
    expect(check({ order: delivered, job: shippedJob, provider: shipped }).terminal).toBe(false)
    expect(check({ order: delivered, job: shippedJob, provider: shipped, carrierAccepted: true }).terminal).toBe(true)
  })
})
