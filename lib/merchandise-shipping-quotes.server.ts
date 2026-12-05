import { supabaseAdmin } from '@/lib/supabase'
import { addressFingerprint, cartFingerprint } from '@/lib/merchandise-qualification-receipts.server'

export async function currentBoundShippingQuote(
  quoteId: unknown,
  customerId: unknown,
  address: unknown,
  cart: unknown,
): Promise<{ amountCents: number; merchandiseSubtotalCents: number } | null> {
  if (typeof quoteId !== 'string' || typeof customerId !== 'string') return null
  const addressHash = addressFingerprint(address)
  const cartHash = cartFingerprint(cart)
  if (!addressHash || !cartHash) return null
  const { data, error } = await supabaseAdmin.from('merchandise_shipping_quotes')
    .select('id, amount_cents, merchandise_subtotal_cents, provider_rate_cents, source').eq('id', quoteId).eq('customer_id', customerId)
    .eq('address_fingerprint', addressHash).eq('cart_fingerprint', cartHash)
    .gt('expires_at', new Date().toISOString()).maybeSingle()
  if (error || !data || !Number.isSafeInteger(data.amount_cents) || data.amount_cents < 0 ||
      !Number.isSafeInteger(data.merchandise_subtotal_cents) || data.merchandise_subtotal_cents < 0 ||
      !Number.isSafeInteger(data.provider_rate_cents) || data.provider_rate_cents < 0 ||
      !['printful', 'free_threshold'].includes(data.source)) return null
  if (data.source === 'free_threshold' &&
      (data.amount_cents !== 0 || data.merchandise_subtotal_cents < 7500)) return null
  if (data.source === 'printful' && data.amount_cents !== data.provider_rate_cents) return null
  return { amountCents: data.amount_cents, merchandiseSubtotalCents: data.merchandise_subtotal_cents }
}

export async function verifyBoundShippingQuote(
  quoteId: unknown, customerId: unknown, address: unknown, cart: unknown, shippingCost: unknown,
): Promise<boolean> {
  if (typeof shippingCost !== 'number' || !Number.isFinite(shippingCost) || shippingCost < 0) return false
  const quote = await currentBoundShippingQuote(quoteId, customerId, address, cart)
  return !!quote && quote.amountCents === Math.round(shippingCost * 100) &&
    Math.abs(shippingCost * 100 - quote.amountCents) < 0.00001
}
