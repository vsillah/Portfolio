import { supabaseAdmin } from '@/lib/supabase'
import { addressFingerprint, cartFingerprint, qualificationDigest } from '@/lib/merchandise-qualification-fingerprint'
export { addressFingerprint, cartFingerprint } from '@/lib/merchandise-qualification-fingerprint'

export function reviewRequestKey(userId: string, addressHash: string, cartHash: string, predecessorId?: string): string | null {
  if (!userId || !/^[0-9a-f]{64}$/i.test(addressHash) || !/^[0-9a-f]{64}$/i.test(cartHash)) return null
  return qualificationDigest(['merchandise-review-request-v1', userId, addressHash, cartHash, predecessorId ?? 'initial'])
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
