import { NextRequest, NextResponse } from 'next/server'
import { verifyAuth, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import { completeShipping } from '@/lib/printful-fulfillment'
import { addressFingerprint, cartFingerprint, currentManualReceipt, reviewRequestKey } from '@/lib/merchandise-qualification-receipts.server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const auth = await verifyAuth(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const body = await request.json().catch(() => ({}))
  const address = body.shippingAddress
  const cart = body.cartItems
  if (!completeShipping(address) || !Array.isArray(cart) ||
    !cart.some((item) => item?.itemType === 'product' && item.variantId != null)) {
    return NextResponse.json({ error: 'A complete merchandise address and cart are required' }, { status: 400 })
  }
  const addressHash = addressFingerprint(address)
  const cartHash = cartFingerprint(cart)
  if (!addressHash || !cartHash) return NextResponse.json({ error: 'Unable to bind this request' }, { status: 503 })

  const currentReceipt = await currentManualReceipt(auth.user.id, address, cart)
  if (currentReceipt) return NextResponse.json({ status: 'approved' }, { headers: { 'Cache-Control': 'private, no-store' } })

  // Whitelist fields so unrelated browser state cannot enter the private review queue.
  const safeAddress = {
    address1: String(address.address1).trim(), address2: String(address.address2 ?? '').trim(),
    city: String(address.city).trim(), state_code: String(address.state_code).trim(),
    zip: String(address.zip).trim(), country_code: String(address.country_code).trim(),
  }
  const safeCart = cart.map((item) => ({
    itemType: item.itemType, productId: item.productId ?? null,
    serviceId: item.serviceId ?? null, variantId: item.variantId ?? null,
    quantity: item.quantity,
  }))
  const { data: existing, error: lookupError } = await supabaseAdmin.from('merchandise_address_review_requests')
    .select('id, expires_at').eq('customer_id', auth.user.id).eq('address_fingerprint', addressHash)
    .eq('cart_fingerprint', cartHash)
    .order('created_at', { ascending: false }).limit(1)
  if (lookupError) return NextResponse.json({ error: 'Manual review is unavailable' }, { status: 503 })
  const latest = existing?.[0]
  if (latest && Date.parse(latest.expires_at) > Date.now()) {
    const { data: receipt, error: receiptError } = await supabaseAdmin.from('merchandise_address_qualification_receipts')
      .select('id').eq('request_id', latest.id).maybeSingle()
    if (receiptError) return NextResponse.json({ error: 'Manual review is unavailable' }, { status: 503 })
    if (!receipt) return NextResponse.json({ requestId: latest.id, status: 'pending' },
      { headers: { 'Cache-Control': 'private, no-store' } })
  }
  const requestKey = reviewRequestKey(auth.user.id, addressHash, cartHash, latest?.id)
  if (!requestKey) return NextResponse.json({ error: 'Unable to bind this request' }, { status: 503 })
  const { data, error } = await supabaseAdmin.from('merchandise_address_review_requests').insert({
    customer_id: auth.user.id, address: safeAddress, cart: safeCart,
    address_fingerprint: addressHash, cart_fingerprint: cartHash, request_key: requestKey,
  }).select('id').single()
  if (error?.code === '23505') {
    const { data: winner, error: winnerError } = await supabaseAdmin.from('merchandise_address_review_requests')
      .select('id').eq('request_key', requestKey).maybeSingle()
    if (!winnerError && winner) return NextResponse.json({ requestId: winner.id, status: 'pending' },
      { headers: { 'Cache-Control': 'private, no-store' } })
  }
  if (error || !data) return NextResponse.json({ error: 'Manual review is unavailable' }, { status: 503 })
  return NextResponse.json({ requestId: data.id, status: 'pending' },
    { status: 201, headers: { 'Cache-Control': 'private, no-store' } })
}
