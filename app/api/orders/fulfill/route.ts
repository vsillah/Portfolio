import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

/** Recovery review is read-only until a separate reconciliation and activation gate. */
export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const { orderId } = await request.json().catch(() => ({}))
  if (!Number.isSafeInteger(orderId) || orderId <= 0) {
    return NextResponse.json({ error: 'Valid order ID required' }, { status: 400 })
  }
  const { data: job, error } = await supabaseAdmin.from('merchandise_fulfillment_jobs')
    .select('state, failure_code, retry_eligible, provider_order_id')
    .eq('order_id', orderId).maybeSingle()
  if (error) return NextResponse.json({ error: 'Recovery state unavailable' }, { status: 503 })
  if (!job) return NextResponse.json({ error: 'No fulfillment receipt for this order', blocker: 'receipt_missing' }, { status: 409 })
  return NextResponse.json({
    error: 'Provider reconciliation and separate activation are required before retry',
    blocker: job.provider_order_id ? 'already_submitted' :
      job.retry_eligible ? 'activation_required' : 'provider_reconciliation_required',
    state: job.state,
  }, { status: 423 })
}
