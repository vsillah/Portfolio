import { createHash } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase'
import { recipientFingerprint, resolvedMerchandiseRecipient } from '@/lib/merchandise-qualification-fingerprint'
import { itemDigest, type MonitorItem } from '@/lib/merchandise-monitor'

type PaidOrder = { id: number; final_amount: number | null; shipping_address: unknown; stripe_payment_intent_id: string | null;
  guest_name?: string | null; guest_email?: string | null; user_id?: string | null }

/** Called only after the signed Stripe event and linked PaymentIntent check. */
export async function recordMerchandisePaymentBaseline(order: PaidOrder, payment: {
  id: string; amount_received: number; currency: string
}): Promise<void> {
  if (order.stripe_payment_intent_id !== payment.id || !Number.isSafeInteger(payment.amount_received) ||
    payment.amount_received < 0 || payment.currency.toUpperCase() !== 'USD') throw new Error('Paid amount evidence invalid')
  const { data: items, error: itemsError } = await supabaseAdmin.from('order_items')
    .select('product_id, product_variant_id, service_id, printful_variant_id, quantity').eq('order_id', order.id)
  if (itemsError || !items?.length) throw new Error('Paid item evidence unavailable')
  const itemHash = itemDigest(items as MonitorItem[])
  const profile = order.user_id ? await supabaseAdmin.from('user_profiles')
    .select('full_name,email').eq('id', order.user_id).single() : null
  if (profile?.error) throw new Error('Paid recipient evidence unavailable')
  const recipientHash = recipientFingerprint(order.shipping_address, resolvedMerchandiseRecipient(order, profile?.data))
  if (!itemHash || !recipientHash || Math.round(Number(order.final_amount) * 100) !== payment.amount_received)
    throw new Error('Paid merchandise binding mismatch')
  const baseline = {
    order_id: order.id, approved_total_cents: payment.amount_received, currency: payment.currency.toUpperCase(),
    item_digest: itemHash, recipient_digest: recipientHash,
    payment_intent_digest: createHash('sha256').update(`stripe-payment-intent:v1:${payment.id}`).digest('hex'),
  }
  const { data: prior, error: priorError } = await supabaseAdmin.from('merchandise_monitor_payment_baselines')
    .select('approved_total_cents,currency,item_digest,recipient_digest,payment_intent_digest').eq('order_id', order.id).maybeSingle()
  if (priorError) throw new Error('Paid baseline unavailable')
  if (prior) {
    if (Object.keys(prior).some((key) => prior[key as keyof typeof prior] !== baseline[key as keyof typeof baseline]))
      throw new Error('Immutable paid baseline conflict')
    return
  }
  const { error } = await supabaseAdmin.from('merchandise_monitor_payment_baselines').insert(baseline)
  if (error) {
    // Concurrent signed webhook delivery can race. Verify the winner rather
    // than overwriting its evidence or making another fulfillment submission.
    const replay = await supabaseAdmin.from('merchandise_monitor_payment_baselines')
      .select('approved_total_cents,currency,item_digest,recipient_digest,payment_intent_digest').eq('order_id', order.id).maybeSingle()
    if (replay.error || !replay.data || Object.keys(replay.data).some((key) =>
      replay.data[key as keyof typeof replay.data] !== baseline[key as keyof typeof baseline]))
      throw new Error('Paid baseline persistence failed')
  }
}
