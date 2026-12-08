import { createHash } from 'node:crypto'
import { cartFingerprint, qualificationDigest, recipientFingerprint, resolvedMerchandiseRecipient,
  MERCHANDISE_RECIPIENT_EMAIL_REQUIRED } from '@/lib/merchandise-qualification-fingerprint'
import { completeShipping } from '@/lib/printful-fulfillment'

export type MonitorOrder = {
  id: number; status: string; fulfillment_status: string | null; printful_order_id: number | null
  tracking_number: string | null; shipping_address: unknown; final_amount: number | null
  guest_name?: string | null; guest_email?: string | null; user_id?: string | null
}
export type MonitorJob = {
  order_id: number; external_id: string; state: string; provider_order_id: number | null
  provider_status: string | null; updated_at: string; tracking_updated_at: string | null
}
export type MonitorItem = { product_id: number | null; product_variant_id: number | null; service_id?: string | null;
  quantity: number; printful_variant_id: string | null }
export type MonitorBaseline = { approved_total_cents: number; item_digest: string; recipient_digest: string }
export type ProviderObservation = {
  id: number; external_id: string; status: string; updated?: number
  recipient?: unknown
  items?: Array<{ variant_id: number; quantity: number }>
  retail_costs?: { total?: string }
  shipments?: Array<{ tracking_number?: string; shipped_at?: number | string; ship_date?: string }>
}
export type HistoricalDraftIdentity = {
  provider_order_id: number | null
  evidence_provider_fingerprint: string | null
  acceptance_provider_order_id: number | null
}
export type MonitorThresholds = { processingHours: number; trackingHours: number; carrierHours: number }
export const DEFAULT_THRESHOLDS: MonitorThresholds = { processingHours: 72, trackingHours: 24, carrierHours: 48 }

export function monitorThresholds(env: NodeJS.ProcessEnv): MonitorThresholds {
  const hours = (key: string, fallback: number) => {
    const n = Number(env[key])
    return Number.isSafeInteger(n) && n >= 1 && n <= 24 * 30 ? n : fallback
  }
  return {
    processingHours: hours('MERCHANDISE_MONITOR_PROCESSING_HOURS', 72),
    trackingHours: hours('MERCHANDISE_MONITOR_TRACKING_HOURS', 24),
    carrierHours: hours('MERCHANDISE_MONITOR_CARRIER_HOURS', 48),
  }
}

export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function itemDigest(items: MonitorItem[]): string | null {
  const value = cartFingerprint(items)
  return value && items.every((row) => Number.isSafeInteger(row.quantity) && row.quantity > 0) ? value : null
}
export function providerIdentityFingerprint(providerOrderId: number): string {
  return createHash('sha256').update(`printful-order:v1:${providerOrderId}`).digest('hex')
}
const ageHours = (date: string | null | undefined, now: Date): number =>
  date && Number.isFinite(Date.parse(date)) ? (now.getTime() - Date.parse(date)) / 3_600_000 : Infinity
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const providerRecipientComplete = (recipient: unknown) => completeShipping(recipient) &&
  typeof (recipient as { name?: unknown }).name === 'string' && !!(recipient as { name: string }).name.trim() &&
  (!MERCHANDISE_RECIPIENT_EMAIL_REQUIRED ||
    (typeof (recipient as { email?: unknown }).email === 'string' && !!(recipient as { email: string }).email.trim()))

export function classifyMerchandiseObservation(input: {
  order: MonitorOrder; job: MonitorJob; items: MonitorItem[]; baseline: MonitorBaseline | null
  provider: ProviderObservation | null; providerUnavailable?: boolean; carrierAccepted?: boolean
  now: Date; thresholds: MonitorThresholds; recipientIdentity?: { name?: string | null; email?: string | null }
  historicalDraft?: HistoricalDraftIdentity | null
}) {
  const { order, job, items, baseline, provider, now, thresholds } = input
  const codes = new Set<string>()
  const localItemDigest = itemDigest(items)
  const localRecipientDigest = recipientFingerprint(order.shipping_address,
    input.recipientIdentity ?? resolvedMerchandiseRecipient(order))
  const elapsedHours = ageHours(job.updated_at, now)
  const terminalStatus = ['delivered', 'cancelled', 'canceled', 'returned', 'failed', 'refunded'].includes(order.fulfillment_status ?? '')
  if (!baseline) codes.add('amount_evidence_missing')
  else {
    if (Math.round(Number(order.final_amount) * 100) !== baseline.approved_total_cents) codes.add('approved_total_drift')
    if (!localItemDigest || localItemDigest !== baseline.item_digest) codes.add('immutable_item_drift')
    if (!localRecipientDigest || localRecipientDigest !== baseline.recipient_digest) codes.add('immutable_recipient_drift')
  }
  if (!completeShipping(order.shipping_address)) codes.add('recipient_incomplete')
  if (!provider) {
    if (input.providerUnavailable) codes.add('provider_read_unavailable')
    else if (elapsedHours >= thresholds.processingHours) codes.add('provider_order_missing')
  } else {
    const expectedProviderId = job.provider_order_id ?? order.printful_order_id
    if (input.historicalDraft) {
      const historical = input.historicalDraft
      const expectedFingerprint = historical.provider_order_id && Number.isSafeInteger(historical.provider_order_id)
        ? providerIdentityFingerprint(historical.provider_order_id) : null
      const adoptionIdentityValid = historical.provider_order_id != null &&
        historical.provider_order_id === order.printful_order_id &&
        historical.provider_order_id === job.provider_order_id &&
        historical.acceptance_provider_order_id === historical.provider_order_id &&
        historical.evidence_provider_fingerprint === expectedFingerprint
      if (!adoptionIdentityValid || provider.id !== historical.provider_order_id)
        codes.add('historical_provider_identity_drift')
      if (provider.external_id !== job.external_id)
        codes.add('provider_external_reference_drift')
    } else if (provider.id !== expectedProviderId || provider.external_id !== job.external_id) {
      codes.add('provider_identity_drift')
    }
    if (job.provider_order_id !== order.printful_order_id) codes.add('portfolio_provider_id_drift')
    const status = provider.status.toLowerCase()
    const localStatus = (order.fulfillment_status ?? '').toLowerCase()
    if (['failed', 'rejected'].includes(status) && localStatus !== 'failed') codes.add('provider_rejected_or_failed')
    if (['canceled', 'cancelled'].includes(status) && !['cancelled', 'canceled'].includes(localStatus)) codes.add('provider_cancelled')
    if (['onhold', 'on_hold', 'hold'].includes(status)) codes.add('provider_hold')
    if (['returned', 'returning'].includes(status) && localStatus !== 'returned') codes.add('provider_returned')
    if (!providerRecipientComplete(provider.recipient)) codes.add('provider_recipient_incomplete')
    else if (localRecipientDigest !== recipientFingerprint(provider.recipient,
      provider.recipient as { name?: string | null; email?: string | null })) codes.add('provider_recipient_drift')
    if (baseline && provider.retail_costs?.total != null) {
      const providerCents = Math.round(Number(provider.retail_costs.total) * 100)
      if (!Number.isSafeInteger(providerCents) || providerCents !== baseline.approved_total_cents)
        codes.add('provider_approved_total_drift')
    }
    const expected = items.filter((item) => item.product_variant_id != null)
      .map((item) => `${item.printful_variant_id}:${item.quantity}`).sort()
    const actual = provider.items?.map((item) => `${item.variant_id}:${item.quantity}`).sort()
    if (!actual || JSON.stringify(expected) !== JSON.stringify(actual)) codes.add('provider_item_quantity_drift')
    const tracking = provider.shipments?.filter((shipment) => !!shipment.tracking_number?.trim()) ?? []
    const hasTracking = tracking.length > 0
    const providerShipped = ['fulfilled', 'partial', 'shipped', 'delivered'].includes(status)
    if (!providerShipped && ['processing', 'awaiting_confirmation', 'submitting'].includes(job.state) && elapsedHours >= thresholds.processingHours)
      codes.add('stale_processing')
    if (providerShipped && !hasTracking && elapsedHours >= thresholds.trackingHours) codes.add('missing_tracking')
    if (hasTracking && !['shipped', 'delivered'].includes(order.fulfillment_status ?? '')) codes.add('webhook_loss')
    if (hasTracking && order.tracking_number && !tracking.some((shipment) => shipment.tracking_number === order.tracking_number))
      codes.add('tracking_parity_drift')
    if (hasTracking && !input.carrierAccepted && ageHours(job.tracking_updated_at ?? job.updated_at, now) >= thresholds.carrierHours)
      codes.add('carrier_acceptance_unverified')
    if (providerShipped && !['shipped', 'delivered'].includes(job.state)) codes.add('job_provider_status_drift')
    const terminalConsistent = (localStatus === 'delivered' && ['fulfilled', 'delivered'].includes(status) && !!input.carrierAccepted) ||
      (['cancelled', 'canceled'].includes(localStatus) && ['cancelled', 'canceled'].includes(status)) ||
      (localStatus === 'returned' && status === 'returned') ||
      (localStatus === 'failed' && ['failed', 'rejected'].includes(status)) ||
      (localStatus === 'refunded' && ['returned', 'cancelled', 'canceled'].includes(status))
    if (terminalStatus && !terminalConsistent)
      codes.add('terminal_parity_drift')
  }
  if (!positive(order.id) || !positive(job.order_id) || order.id !== job.order_id) codes.add('order_identity_drift')
  const sorted = [...codes].sort()
  const trackingNumbers = provider?.shipments?.map((row) => row.tracking_number?.trim()).filter(Boolean).sort() ?? []
  const trackingDigest = trackingNumbers.length ? qualificationDigest(['tracking-v1', trackingNumbers]) : null
  const verifiedParity = Boolean(provider && baseline && !input.providerUnavailable && sorted.length === 0)
  return {
    codes: sorted, terminal: terminalStatus && verifiedParity, verifiedParity,
    elapsedHours: Math.max(0, Math.floor(elapsedHours)),
    trackingDigest,
    observationDigest: digest([order.id, job.state, job.provider_order_id, order.fulfillment_status,
      provider?.status ?? null, localItemDigest, localRecipientDigest, sorted]),
  }
}
