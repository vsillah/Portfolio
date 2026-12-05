import { NextRequest, NextResponse } from 'next/server'
import { verifyAuth, isAuthError } from '@/lib/auth-server'
import { currentManualReceipt } from '@/lib/merchandise-qualification-receipts.server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const auth = await verifyAuth(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const body = await request.json().catch(() => ({}))
  const receiptId = await currentManualReceipt(auth.user.id, body.shippingAddress, body.cartItems)
  return NextResponse.json({ approved: !!receiptId }, { headers: { 'Cache-Control': 'private, no-store' } })
}
