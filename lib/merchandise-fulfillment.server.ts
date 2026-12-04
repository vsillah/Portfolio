import { supabaseAdmin } from '@/lib/supabase'
import { printful } from '@/lib/printful'
import { fulfillmentReadiness, positiveId, type FulfillmentBlocker, type PrintfulSubmissionItem } from '@/lib/printful-fulfillment'

type PaidOrder = {
  id: number; status: string; printful_order_id: number | null; shipping_address: unknown
  guest_email: string | null; guest_name: string | null; user_id: string | null
  total_amount: number | null; shipping_cost: number | null; tax: number | null
}
type MerchandiseItem = { product_id: number; product_variant_id: number; printful_variant_id: string | null; quantity: number }
type VariantRow = { id: number; product_id: number; is_available: boolean; printful_variant_id: number | null; printful_sync_variant_id: number | null }

export type SubmissionOutcome =
  | { state: 'blocked'; blocker: FulfillmentBlocker }
  | { state: 'claimed_elsewhere' }
  | { state: 'accepted'; providerOrderId: number; providerStatus: string; cost: string | null }
  | { state: 'reconciliation_required'; code: string }

/** Only the first paid transition calls this. No provider request precedes an atomic claim. */
export async function submitPaidMerchandise(order: PaidOrder): Promise<SubmissionOutcome> {
  if (order.status !== 'completed' || order.printful_order_id) return { state: 'blocked', blocker: 'already_submitted' }
  const { data: items, error: itemsError } = await supabaseAdmin.from('order_items')
    .select('product_id, product_variant_id, printful_variant_id, quantity')
    .eq('order_id', order.id).not('product_variant_id', 'is', null)
  if (itemsError) throw new Error('Fulfillment items unavailable')
  if (!items?.length) return { state: 'blocked', blocker: 'order_items_missing' }
  const block = async (code: FulfillmentBlocker): Promise<SubmissionOutcome> => {
    const { error } = await supabaseAdmin.rpc('block_merchandise_fulfillment', { p_order_id: order.id, p_code: code })
    if (error) throw new Error('Fulfillment blocker receipt unavailable')
    return { state: 'blocked', blocker: code }
  }
  const merchandiseItems = items as MerchandiseItem[]
  const [{ data: variants, error: variantError }, { data: products, error: productError }] = await Promise.all([
    supabaseAdmin.from('product_variants').select('id, product_id, is_available, printful_variant_id, printful_sync_variant_id')
      .in('id', merchandiseItems.map((item) => item.product_variant_id)),
    supabaseAdmin.from('products').select('id, printful_product_id')
      .in('id', merchandiseItems.map((item) => item.product_id)),
  ])
  if (variantError || productError) return block('provider_reconciliation_required')
  const blocker = fulfillmentReadiness({
    shippingAddress: order.shipping_address, storeId: process.env.PRINTFUL_STORE_ID,
    items: merchandiseItems, variants: variants || [], products: products || [],
  })
  if (blocker || !process.env.PRINTFUL_API_KEY?.trim()) return block(blocker || 'store_unconfigured')

  const { data: claimed, error: claimError } = await supabaseAdmin.rpc('claim_merchandise_fulfillment', { p_order_id: order.id })
  if (claimError) throw new Error('Fulfillment claim unavailable')
  if (!claimed) return { state: 'claimed_elsewhere' }

  const variantMap = new Map(((variants || []) as VariantRow[]).map((row) => [row.id, row]))
  const printfulItems: PrintfulSubmissionItem[] = merchandiseItems.map((item) => {
    const variant = variantMap.get(item.product_variant_id)!
    return positiveId(variant.printful_sync_variant_id)
      ? { sync_variant_id: Number(variant.printful_sync_variant_id), quantity: item.quantity }
      : { variant_id: Number(variant.printful_variant_id), quantity: item.quantity }
  })
  const address = order.shipping_address as Record<string, string>
  let email = order.guest_email || ''
  let name = order.guest_name || 'Customer'
  if (order.user_id) {
    const { data: profile } = await supabaseAdmin.from('user_profiles').select('email, full_name').eq('id', order.user_id).single()
    email = profile?.email || email
    name = profile?.full_name || name
  }
  try {
    const providerOrder = await printful.createOrder(`portfolio-order-${order.id}`, {
      name, email, phone: address.phone || '', address1: address.address1,
      address2: address.address2 || '', city: address.city, state_code: address.state_code,
      country_code: address.country_code, zip: address.zip,
    }, printfulItems, {
      subtotal: String(order.total_amount || 0), shipping: String(order.shipping_cost || 0), tax: String(order.tax || 0),
    })
    if (!positiveId(providerOrder.id)) throw new Error('invalid_provider_result')
    // Printful may return draft after asynchronous cost calculation. Record it
    // for manual reconciliation; never claim that draft means fulfillment.
    if (!['pending', 'inreview', 'inprocess', 'onhold', 'partial', 'fulfilled'].includes(providerOrder.status)) {
      const { error: finishError } = await supabaseAdmin.rpc('finish_merchandise_fulfillment', {
        p_order_id: order.id, p_provider_order_id: providerOrder.id,
        p_provider_status: providerOrder.status, p_failure_code: 'provider_not_confirmed',
      })
      if (finishError) throw new Error('provider_result_persistence_failed')
      return { state: 'reconciliation_required', code: 'provider_not_confirmed' }
    }
    const { data: persisted, error: finishError } = await supabaseAdmin.rpc('finish_merchandise_fulfillment', {
      p_order_id: order.id, p_provider_order_id: providerOrder.id,
      p_provider_status: providerOrder.status || 'accepted', p_failure_code: null,
    })
    if (finishError || !persisted) throw new Error('provider_result_persistence_failed')
    return { state: 'accepted', providerOrderId: providerOrder.id, providerStatus: providerOrder.status || 'unknown', cost: providerOrder.costs?.total ?? null }
  } catch (error) {
    // A timeout or 5xx may follow provider creation. Never resubmit automatically.
    const code = error instanceof Error && error.message === 'provider_result_persistence_failed'
      ? 'provider_result_persistence_failed' : 'provider_result_unknown'
    await supabaseAdmin.rpc('finish_merchandise_fulfillment', {
      p_order_id: order.id, p_provider_order_id: null, p_provider_status: null, p_failure_code: code,
    })
    return { state: 'reconciliation_required', code }
  }
}
