import { createHmac } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase'

type Address = { address1?: string; address2?: string; city?: string; state_code?: string; zip?: string; country_code?: string }
type Item = { productId?: number | null; product_id?: number | null; serviceId?: string | null; service_id?: string | null; variantId?: number | null; product_variant_id?: number | null; quantity?: number }

function digest(value: unknown): string | null {
  const key = process.env.MERCHANDISE_QUALIFICATION_HMAC_KEY
  if (!key || key.length < 32) return null
  return createHmac('sha256', key).update(JSON.stringify(value)).digest('hex')
}

const clean = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase()

export function addressFingerprint(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null
  const a = input as Address
  const fields = [a.address1, a.address2, a.city, a.state_code, a.zip, a.country_code].map(clean)
  if (!fields[0] || !fields[2] || !fields[3] || !fields[4] || !fields[5]) return null
  return digest(fields)
}

export function cartFingerprint(input: unknown): string | null {
  if (!Array.isArray(input) || input.length === 0) return null
  const rows = (input as Item[]).map((item) => {
    const productId = item.productId ?? item.product_id
    const serviceId = item.serviceId ?? item.service_id
    const variantId = item.variantId ?? item.product_variant_id
    const quantity = item.quantity
    if (!Number.isSafeInteger(quantity) || !quantity || quantity <= 0) return null
    if (productId != null && Number.isSafeInteger(productId) && productId > 0 && serviceId == null &&
      (variantId == null || (Number.isSafeInteger(variantId) && variantId > 0))) return `p:${productId}:${variantId ?? ''}:${quantity}`
    if (serviceId && typeof serviceId === 'string' && productId == null && variantId == null) return `s:${serviceId}:${quantity}`
    return null
  })
  if (rows.some((row) => row === null)) return null
  return digest(rows.sort())
}

export function reviewRequestKey(userId: string, addressHash: string, cartHash: string, predecessorId?: string): string | null {
  if (!userId || !/^[0-9a-f]{64}$/i.test(addressHash) || !/^[0-9a-f]{64}$/i.test(cartHash)) return null
  return digest(['merchandise-review-request-v1', userId, addressHash, cartHash, predecessorId ?? 'initial'])
}

export async function currentManualReceipt(userId: string, address: unknown, cart: unknown): Promise<string | null> {
  const addressHash = addressFingerprint(address)
  const cartHash = cartFingerprint(cart)
  if (!addressHash || !cartHash) return null
  const { data, error } = await supabaseAdmin.from('merchandise_address_qualification_receipts')
    .select('id, expires_at')
    .eq('customer_id', userId)
    .eq('address_fingerprint', addressHash)
    .eq('cart_fingerprint', cartHash)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
  if (error || !data?.length) return null
  for (const row of data) {
    const receiptId = row.id as string
    const revocation = await supabaseAdmin.from('merchandise_address_qualification_revocations')
      .select('receipt_id').eq('receipt_id', receiptId).maybeSingle()
    if (revocation.error) return null
    if (!revocation.data) return receiptId
  }
  return null
}

export async function verifyBoundReceipt(receiptId: string | null | undefined, userId: string | null | undefined, address: unknown, cart: unknown): Promise<boolean> {
  if (!receiptId || !userId) return false
  const addressHash = addressFingerprint(address)
  const cartHash = cartFingerprint(cart)
  if (!addressHash || !cartHash) return false
  const { data, error } = await supabaseAdmin.from('merchandise_address_qualification_receipts')
    .select('id').eq('id', receiptId).eq('customer_id', userId)
    .eq('address_fingerprint', addressHash).eq('cart_fingerprint', cartHash)
    .gt('expires_at', new Date().toISOString()).maybeSingle()
  if (error || !data) return false
  const revoked = await supabaseAdmin.from('merchandise_address_qualification_revocations')
    .select('receipt_id').eq('receipt_id', receiptId).maybeSingle()
  return !revoked.error && !revoked.data
}
