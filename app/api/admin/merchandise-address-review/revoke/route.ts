import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'

export const dynamic = 'force-dynamic'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const body = await request.json().catch(() => ({}))
  if (!uuid.test(body.receiptId ?? '') || typeof body.reason !== 'string' ||
    body.reason.trim().length < 8 || body.reason.length > 300) {
    return NextResponse.json({ error: 'Receipt and revocation reason are required' }, { status: 400 })
  }
  const { error } = await supabaseAdmin.from('merchandise_address_qualification_revocations')
    .insert({ receipt_id: body.receiptId, revoked_by: auth.user.id, reason: body.reason.trim() })
  if (error) return NextResponse.json({ error: 'Could not revoke receipt' }, { status: 503 })
  return NextResponse.json({ revoked: true })
}
