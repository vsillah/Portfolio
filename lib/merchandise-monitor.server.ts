import { supabaseAdmin } from '@/lib/supabase'
import { classifyMerchandiseObservation, digest, monitorThresholds, type HistoricalDraftIdentity,
  type MonitorBaseline, type MonitorItem, type MonitorJob, type MonitorOrder, type ProviderObservation } from '@/lib/merchandise-monitor'
import { resolvedMerchandiseRecipient } from '@/lib/merchandise-qualification-fingerprint'

export type MerchandiseProviderReader = {
  getOrder(id: number): Promise<ProviderObservation>
  getOrderByExternalId(externalId: string): Promise<ProviderObservation>
}

export async function runMerchandiseMonitor(provider: MerchandiseProviderReader, now = new Date()) {
  const cursor = await supabaseAdmin.from('merchandise_monitor_cursor').select('last_order_id').eq('singleton', true).single()
  if (cursor.error || !cursor.data) throw new Error('Monitor cursor unavailable')
  const fetchJobs = (after: number) => supabaseAdmin.from('merchandise_fulfillment_jobs')
    .select('order_id,external_id,state,provider_order_id,provider_status,updated_at,tracking_updated_at')
    .gt('order_id', after).order('order_id', { ascending: true }).limit(25)
  let jobsResult = await fetchJobs(cursor.data.last_order_id)
  if (jobsResult.error) throw new Error('Fulfillment jobs unavailable')
  if (!jobsResult.data?.length && cursor.data.last_order_id !== 0) jobsResult = await fetchJobs(0)
  if (jobsResult.error) throw new Error('Fulfillment jobs unavailable')
  let incidentsChanged = 0
  let checked = 0
  let lastOrderId = cursor.data.last_order_id
  for (const job of (jobsResult.data ?? []) as MonitorJob[]) {
    const [orderResult, itemsResult, baselineResult, recoveryResult, acceptanceResult] = await Promise.all([
      supabaseAdmin.from('orders').select('id,status,fulfillment_status,printful_order_id,tracking_number,shipping_address,final_amount,guest_name,guest_email,user_id')
        .eq('id', job.order_id).single(),
      supabaseAdmin.from('order_items').select('product_id,product_variant_id,service_id,quantity,printful_variant_id')
        .eq('order_id', job.order_id),
      supabaseAdmin.from('merchandise_monitor_payment_baselines')
        .select('approved_total_cents,item_digest,recipient_digest').eq('order_id', job.order_id).maybeSingle(),
      supabaseAdmin.from('merchandise_recovery_cases')
        .select('classification,provider_fingerprint').eq('order_id', job.order_id).maybeSingle(),
      supabaseAdmin.from('merchandise_fulfillment_receipts')
        .select('provider_order_id,created_at').eq('order_id', job.order_id).eq('event', 'provider_accepted')
        .order('created_at', { ascending: false }).limit(1),
    ])
    if (orderResult.error || !orderResult.data || itemsResult.error || baselineResult.error || recoveryResult.error || acceptanceResult.error)
      throw new Error('Monitor order evidence unavailable')
    const recovery = recoveryResult.data as { classification?: string; provider_fingerprint?: string | null } | null
    const acceptance = (acceptanceResult.data?.[0] ?? null) as { provider_order_id?: number | null } | null
    const historicalDraft: HistoricalDraftIdentity | null = recovery?.classification === 'existing_unconfirmed_provider_draft'
      ? { provider_order_id: orderResult.data.printful_order_id, evidence_provider_fingerprint: recovery.provider_fingerprint ?? null,
          acceptance_provider_order_id: acceptance?.provider_order_id ?? null }
      : null
    const profile = orderResult.data.user_id ? await supabaseAdmin.from('user_profiles')
      .select('full_name,email').eq('id', orderResult.data.user_id).single() : null
    if (profile?.error) throw new Error('Monitor recipient evidence unavailable')
    const recipientIdentity = resolvedMerchandiseRecipient(orderResult.data, profile?.data)
    let observed: ProviderObservation | null = null
    let providerUnavailable = false
    try {
      observed = job.provider_order_id
        ? await provider.getOrder(job.provider_order_id)
        : await provider.getOrderByExternalId(job.external_id)
    } catch (error) {
      // A verified 404 is absence. Any other provider failure is unknown and
      // cannot resolve an incident or establish parity.
      if (!(error instanceof Error) || !/\(404\)/.test(error.message)) providerUnavailable = true
    }
    const preliminary = classifyMerchandiseObservation({
      order: orderResult.data as MonitorOrder, job, items: (itemsResult.data ?? []) as MonitorItem[],
      baseline: baselineResult.data as MonitorBaseline | null, provider: observed, providerUnavailable,
      now, thresholds: monitorThresholds(process.env), recipientIdentity, historicalDraft,
    })
    const evidence = preliminary.trackingDigest ? await supabaseAdmin.from('merchandise_monitor_carrier_evidence')
      .select('id').eq('order_id', job.order_id).eq('tracking_digest', preliminary.trackingDigest).limit(1)
      : { data: [], error: null }
    if (evidence.error) throw new Error('Carrier evidence unavailable')
    const finding = evidence.data?.length ? classifyMerchandiseObservation({
      order: orderResult.data as MonitorOrder, job, items: (itemsResult.data ?? []) as MonitorItem[],
      baseline: baselineResult.data as MonitorBaseline | null, provider: observed, providerUnavailable,
      carrierAccepted: true, now, thresholds: monitorThresholds(process.env), recipientIdentity, historicalDraft,
    }) : preliminary
    const receipt = await supabaseAdmin.rpc('record_merchandise_monitor_observation', {
      p_order_id: job.order_id, p_provider_order_id: observed?.id ?? null,
      p_provider_status: observed?.status ?? null, p_digest: finding.observationDigest,
      p_tracking_digest: finding.trackingDigest, p_codes: finding.codes,
      p_terminal: finding.terminal, p_verified_parity: finding.verifiedParity,
    })
    if (receipt.error) throw new Error('Monitor observation unavailable')
    incidentsChanged += Number(receipt.data ?? 0)
    checked++
    lastOrderId = job.order_id
  }
  if (checked) {
    const saved = await supabaseAdmin.from('merchandise_monitor_cursor')
      .update({ last_order_id: lastOrderId, checked_at: now.toISOString() }).eq('singleton', true)
    if (saved.error) throw new Error('Monitor cursor persistence failed')
  }
  return { checked, incidentsChanged, nextCursor: lastOrderId,
    alertPreparationDigest: incidentsChanged ? digest([lastOrderId, incidentsChanged, now.toISOString().slice(0, 10)]) : null }
}
