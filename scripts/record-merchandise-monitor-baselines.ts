import { supabaseAdmin } from '@/lib/supabase'
import { recordMerchandisePaymentBaselinesAtomically } from '@/lib/merchandise-monitor-baseline.server'

const ORDER_IDS = [8, 25] as const
type PreparedOrder = {
  id: number
  final_amount: number | null
  stripe_payment_intent_id: string | null
  guest_name: string | null
  guest_email: string | null
  user_id: string | null
  shipping_address: unknown
}

function failureCode(error: unknown) {
  const message = String(error instanceof Error ? error.message : '').toLowerCase()
  if (message.includes('recipient')) return 'recipient_evidence_mismatch'
  if (message.includes('item')) return 'item_evidence_mismatch'
  if (message.includes('amount') || message.includes('payment')) return 'payment_evidence_mismatch'
  if (message.includes('transaction')) return 'baseline_transaction_failed'
  return 'baseline_preflight_failed'
}

export async function recordPreparedMerchandiseBaselines() {
  if (process.env.MERCHANDISE_MONITOR_ENABLED === 'true') {
    throw new Error('Merchandise monitor must remain disabled during baseline preparation')
  }
  const { data: orders, error } = await supabaseAdmin.from('orders')
    .select('id,final_amount,stripe_payment_intent_id,guest_name,guest_email,user_id,shipping_address')
    .in('id', [...ORDER_IDS])
  if (error || !orders || orders.length !== ORDER_IDS.length) throw new Error('Baseline order evidence unavailable')

  await recordMerchandisePaymentBaselinesAtomically(orders.map((order: PreparedOrder) => ({
    order,
    payment: {
      id: order.stripe_payment_intent_id ?? '',
      amount_received: Math.round(Number(order.final_amount) * 100),
      currency: 'USD',
    },
  })))
  return { orderIds: [...ORDER_IDS], count: ORDER_IDS.length }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  recordPreparedMerchandiseBaselines()
    .then(({ count }) => console.log(JSON.stringify({ ok: true, count, hashesOrSecretsReturned: false })))
    .catch((error) => {
      console.error(JSON.stringify({ ok: false, blocker: failureCode(error), hashesOrSecretsReturned: false }))
      process.exitCode = 1
    })
}
