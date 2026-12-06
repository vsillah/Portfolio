import { NextRequest, NextResponse } from 'next/server'
import { verifyAuth, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import { addressFingerprint, cartFingerprint, currentManualReceipt } from '@/lib/merchandise-qualification-receipts.server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const auth = await verifyAuth(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const body = await request.json().catch(() => ({}))
  const receiptId = await currentManualReceipt(auth.user.id, body.shippingAddress, body.cartItems)
  if (receiptId) return NextResponse.json({ approved: true, reviewStatus: 'approved' },
    { headers: { 'Cache-Control': 'private, no-store' } })
  const addressHash = addressFingerprint(body.shippingAddress)
  const cartHash = cartFingerprint(body.cartItems)
  if (!addressHash || !cartHash) return NextResponse.json({ error: 'A complete merchandise address and cart are required' }, { status: 400 })
  const { data: requests, error } = await supabaseAdmin.from('merchandise_address_review_requests')
    .select('id, expires_at').eq('customer_id', auth.user.id)
    .eq('address_fingerprint', addressHash).eq('cart_fingerprint', cartHash)
    .order('created_at', { ascending: false }).limit(1)
  if (error) return NextResponse.json({ error: 'Manual review is unavailable' }, { status: 503 })
  const latest = requests?.[0]
  if (!latest || Date.parse(latest.expires_at) <= Date.now()) return NextResponse.json({ approved: false, reviewStatus: 'renewal_required' },
    { headers: { 'Cache-Control': 'private, no-store' } })
  const { data: receipt, error: receiptError } = await supabaseAdmin.from('merchandise_address_qualification_receipts')
    .select('id').eq('request_id', latest.id).maybeSingle()
  if (receiptError) return NextResponse.json({ error: 'Manual review is unavailable' }, { status: 503 })
  return NextResponse.json({ approved: false, reviewStatus: receipt ? 'renewal_required' : 'pending' },
    { headers: { 'Cache-Control': 'private, no-store' } })
}
