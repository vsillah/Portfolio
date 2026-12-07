import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'

export const dynamic = 'force-dynamic'
const nextAction: Record<string, string> = {
  amount_evidence_missing: 'Review the verified payment receipt; preserve the order unchanged.',
  approved_total_drift: 'Compare the paid receipt and order totals; escalate before fulfillment changes.',
  immutable_item_drift: 'Compare the approved cart and Printful items; escalate.',
  immutable_recipient_drift: 'Compare the approved recipient evidence; escalate privately.',
  recipient_incomplete: 'Review recipient completeness in the protected order record.',
  provider_rejected_or_failed: 'Review the provider rejection and payment state. Do not resubmit.',
  provider_cancelled: 'Review cancellation and refund gates. Do not retry automatically.',
  provider_hold: 'Review the provider hold with the operator.',
  provider_returned: 'Review the return and payment state.',
  stale_processing: 'Review provider processing and current order evidence.',
  missing_tracking: 'Check shipment evidence and tracking with the provider.',
  carrier_acceptance_unverified: 'Verify an independent carrier scan, then record its evidence reference.',
  webhook_loss: 'Review the missed webhook and notification state. Do not notify automatically.',
  tracking_parity_drift: 'Compare provider and Portfolio tracking privately.',
  provider_item_quantity_drift: 'Compare item and quantity bindings; escalate.',
  provider_recipient_drift: 'Compare recipient bindings privately; escalate.',
  provider_read_unavailable: 'Retry the read after provider access recovers.',
}
const genericAction = 'Review the protected order and provider evidence; do not change fulfillment automatically.'
type Checkpoint = { order_id: number; provider_status: string | null; tracking_digest: string | null; checked_at: string; terminal: boolean }
type Job = { order_id: number; state: string; provider_status: string | null; updated_at: string }

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const rawPage = Number(new URL(request.url).searchParams.get('page') ?? 0)
  const page = Number.isSafeInteger(rawPage) && rawPage >= 0 ? Math.min(rawPage, 1000) : 0
  const events = await supabaseAdmin.rpc('list_merchandise_monitor_open_incidents')
  if (events.error)
    return NextResponse.json({ error: 'Fulfillment queue unavailable' }, { status: 503 })
  const findingsByOrder = new Map<number, Array<{ code: string; since: string; nextAction: string }>>()
  for (const event of events.data ?? []) {
    const findings = findingsByOrder.get(event.order_id) ?? []
    findings.push({ code: event.code, since: event.opened_at, nextAction: nextAction[event.code] ?? genericAction })
    findingsByOrder.set(event.order_id, findings)
  }
  const openOrderIds = [...findingsByOrder.keys()].sort((a, b) => {
    const aSince = findingsByOrder.get(a)?.[0]?.since ?? ''
    const bSince = findingsByOrder.get(b)?.[0]?.since ?? ''
    return aSince.localeCompare(bSince) || a - b
  })
  const pageIds = openOrderIds.slice(page * 50, (page + 1) * 50)
  const openJobs = pageIds.length ? await supabaseAdmin.from('merchandise_fulfillment_jobs')
    .select('order_id,state,provider_status,updated_at').in('order_id', pageIds) : { data: [], error: null }
  if (openJobs.error) return NextResponse.json({ error: 'Fulfillment queue unavailable' }, { status: 503 })
  const recentJobs = page === 0 && pageIds.length < 50 ? await supabaseAdmin.from('merchandise_fulfillment_jobs')
    .select('order_id,state,provider_status,updated_at').order('updated_at', { ascending: false }).limit(50)
    : { data: [], error: null }
  if (recentJobs.error) return NextResponse.json({ error: 'Fulfillment queue unavailable' }, { status: 503 })
  const jobsByOrder = new Map<number, Job>()
  for (const job of [...(openJobs.data ?? []), ...(recentJobs.data ?? [])] as Job[]) jobsByOrder.set(job.order_id, job)
  const selectedJobs = [...jobsByOrder.values()].slice(0, 50)
  const checkpoints = selectedJobs.length ? await supabaseAdmin.from('merchandise_monitor_checkpoints')
    .select('order_id,provider_status,tracking_digest,checked_at,terminal')
    .in('order_id', selectedJobs.map((job) => job.order_id)) : { data: [], error: null }
  if (checkpoints.error) return NextResponse.json({ error: 'Fulfillment queue unavailable' }, { status: 503 })
  const checkpointByOrder = new Map<number, Checkpoint>(((checkpoints.data ?? []) as Checkpoint[]).map((row) => [row.order_id, row]))
  const rows = selectedJobs.map((job) => ({
    orderId: job.order_id, status: checkpointByOrder.get(job.order_id)?.provider_status ?? job.provider_status ?? job.state,
    jobState: job.state, checkedAt: checkpointByOrder.get(job.order_id)?.checked_at ?? null,
    terminal: checkpointByOrder.get(job.order_id)?.terminal ?? false,
    canRecordCarrierEvidence: !!checkpointByOrder.get(job.order_id)?.tracking_digest,
    elapsedHours: Math.max(0, Math.floor((Date.now() - Date.parse(job.updated_at)) / 3_600_000)),
    findings: findingsByOrder.get(job.order_id) ?? [],
  })).sort((a, b) => Number(!!b.findings.length) - Number(!!a.findings.length) || b.elapsedHours - a.elapsedHours)
  return NextResponse.json({ rows, page, openCount: openOrderIds.length,
    hasMore: openOrderIds.length > (page + 1) * 50 }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const body = await request.json().catch(() => ({}))
  if (!Number.isSafeInteger(body.orderId) || body.orderId <= 0 || body.attested !== true ||
    typeof body.evidenceReference !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9:/._-]{7,299}$/.test(body.evidenceReference))
    return NextResponse.json({ error: 'Order, evidence reference, and attestation are required' }, { status: 400 })
  const checkpoint = await supabaseAdmin.from('merchandise_monitor_checkpoints')
    .select('tracking_digest').eq('order_id', body.orderId).single()
  if (checkpoint.error || !checkpoint.data?.tracking_digest)
    return NextResponse.json({ error: 'Current verified tracking evidence is unavailable' }, { status: 409 })
  const written = await supabaseAdmin.from('merchandise_monitor_carrier_evidence').insert({
    order_id: body.orderId, tracking_digest: checkpoint.data.tracking_digest,
    evidence_reference: body.evidenceReference, reviewer_id: auth.user.id,
  })
  if (written.error) return NextResponse.json({ error: 'Carrier evidence was not recorded' }, { status: 503 })
  return NextResponse.json({ recorded: true, nextAction: 'Rerun reconciliation; no order or notification was changed.' }, { status: 201 })
}
