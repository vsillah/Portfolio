import { supabaseAdmin } from '@/lib/supabase'
import { addressFingerprint, cartFingerprint } from '@/lib/merchandise-qualification-receipts.server'

export async function verifyBoundShippingQuote(
  quoteId: unknown,
  customerId: unknown,
  address: unknown,
  cart: unknown,
  shippingCost: unknown,
): Promise<boolean> {
  if (typeof quoteId !== 'string' || typeof customerId !== 'string' ||
      typeof shippingCost !== 'number' || !Number.isFinite(shippingCost) || shippingCost < 0) return false
  const addressHash = addressFingerprint(address)
  const cartHash = cartFingerprint(cart)
  if (!addressHash || !cartHash) return false
  const amountCents = Math.round(shippingCost * 100)
  if (Math.abs(shippingCost * 100 - amountCents) > 0.00001) return false
  const { data, error } = await supabaseAdmin.from('merchandise_shipping_quotes')
    .select('id').eq('id', quoteId).eq('customer_id', customerId)
    .eq('address_fingerprint', addressHash).eq('cart_fingerprint', cartHash)
    .eq('amount_cents', amountCents).gt('expires_at', new Date().toISOString()).maybeSingle()
  return !error && !!data
}
