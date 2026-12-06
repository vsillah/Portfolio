import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

const classifications = new Set([
  'paid_missing_fulfillment_order',
  'existing_unconfirmed_provider_draft',
  'payment_incomplete_no_provider_order',
])
const steps = new Set([
  'address_recovery_planned',
  'draft_adoption_prepared',
  'stale_checkout_cleanup_recommended',
])
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const noStore = { 'Cache-Control': 'private, no-store' }

type CaseRow = {
  id: string; order_id: number; classification: string; payment_intent_masked: string | null
  provider_fingerprint: string | null; reviewer_id: string; rollback_owner_id: string; created_at: string
}

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: noStore })
  const { data, error } = await supabaseAdmin.from('merchandise_recovery_cases')
    .select('id, order_id, classification, payment_intent_masked, provider_fingerprint, reviewer_id, rollback_owner_id, created_at')
    .order('created_at', { ascending: false }).limit(50)
  if (error) return NextResponse.json({ error: 'Recovery cases unavailable' }, { status: 503, headers: noStore })
  const cases = (data || []) as CaseRow[]
  if (!cases.length) return NextResponse.json({ cases: [] }, { headers: noStore })
  const { data: events, error: eventsError } = await supabaseAdmin.from('merchandise_recovery_case_events')
    .select('case_id, state, created_at').in('case_id', cases.map((row) => row.id)).order('id', { ascending: false })
  if (eventsError) return NextResponse.json({ error: 'Recovery state unavailable' }, { status: 503, headers: noStore })
  const latest = new Map<string, string>()
  for (const event of events || []) if (!latest.has(event.case_id)) latest.set(event.case_id, event.state)
  return NextResponse.json({ cases: cases.map((row) => ({
    id: row.id, order_id: row.order_id, classification: row.classification,
    payment_intent_masked: row.payment_intent_masked,
    provider_fingerprint_masked: row.provider_fingerprint ? `${row.provider_fingerprint.slice(0, 8)}…` : null,
    reviewer_id: row.reviewer_id, rollback_owner_id: row.rollback_owner_id,
    created_at: row.created_at, state: latest.get(row.id) || 'review_open',
  })) }, { headers: noStore })
}

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: noStore })
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers: noStore })
  if (body.action === 'open') {
    if (!Number.isSafeInteger(body.orderId) || body.orderId <= 0 || !classifications.has(body.classification)
      || !uuid.test(body.rollbackOwnerId || '') || !uuid.test(body.idempotencyKey || '')
      || (body.evidenceId !== null && body.evidenceId !== undefined && !uuid.test(body.evidenceId))) {
      return NextResponse.json({ error: 'Invalid recovery case binding' }, { status: 400, headers: noStore })
    }
    const { data, error } = await supabaseAdmin.rpc('open_merchandise_recovery_case', {
      p_order_id: body.orderId, p_classification: body.classification,
      p_evidence_id: body.evidenceId || null, p_reviewer_id: auth.user.id,
      p_rollback_owner_id: body.rollbackOwnerId, p_idempotency_key: body.idempotencyKey,
    })
    if (error || !data) return NextResponse.json({ error: 'Current order or evidence does not qualify' }, { status: 409, headers: noStore })
    return NextResponse.json({ caseId: data, state: 'review_open' }, { headers: noStore })
  }
  if (body.action === 'prepare') {
    if (!uuid.test(body.caseId || '') || !steps.has(body.state)) {
      return NextResponse.json({ error: 'Invalid recovery step' }, { status: 400, headers: noStore })
    }
    const { data, error } = await supabaseAdmin.rpc('prepare_merchandise_recovery_step', {
      p_case_id: body.caseId, p_state: body.state, p_reviewer_id: auth.user.id,
    })
    if (error || data !== true) return NextResponse.json({ error: 'Current order or evidence does not qualify' }, { status: 409, headers: noStore })
    return NextResponse.json({ state: body.state }, { headers: noStore })
  }
  return NextResponse.json({ error: 'Unsupported recovery action' }, { status: 400, headers: noStore })
}
