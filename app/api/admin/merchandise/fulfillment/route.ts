import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const { data: jobs, error } = await supabaseAdmin.from('merchandise_fulfillment_jobs')
    .select('order_id, state, attempt_count, provider_order_id, provider_status, failure_code, retry_eligible, claimed_at, updated_at, tracking_updated_at')
    .order('updated_at', { ascending: false }).limit(50)
  if (error) return NextResponse.json({ error: 'Fulfillment receipts unavailable' }, { status: 503 })
  const now = Date.now()
  return NextResponse.json({ jobs: (jobs || []).map((job: { order_id: number; state: string; provider_order_id: number | null; retry_eligible: boolean; updated_at: string }) => ({
    ...job,
    stale: job.state === 'processing' && now - new Date(job.updated_at).getTime() > 7 * 86400000,
    retry_blocker: job.provider_order_id ? 'already_submitted' :
      job.retry_eligible ? 'activation_required' : 'provider_reconciliation_required',
  })) }, { headers: { 'Cache-Control': 'private, no-store' } })
}
