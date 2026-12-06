import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import { addressFingerprint, cartFingerprint } from '@/lib/merchandise-qualification-receipts.server'

export const dynamic = 'force-dynamic'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const evidence = /^[a-zA-Z0-9][a-zA-Z0-9:/._-]{7,299}$/
type ReviewRow = { id: string; [key: string]: unknown }
type ReceiptRow = { id: string; request_id: string; [key: string]: unknown }
type RevocationRow = { receipt_id: string }

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const { data, error } = await supabaseAdmin.from('merchandise_address_review_requests')
    .select('id, customer_id, address, cart, created_at, expires_at')
    .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(50)
  if (error) return NextResponse.json({ error: 'Review queue unavailable' }, { status: 503 })
  const ids = (data ?? []).map((row: ReviewRow) => row.id)
  const { data: receipts, error: receiptError } = ids.length
    ? await supabaseAdmin.from('merchandise_address_qualification_receipts')
      .select('id, request_id, expires_at, reviewer_id, evidence_reference').in('request_id', ids)
    : { data: [], error: null }
  if (receiptError) return NextResponse.json({ error: 'Review queue unavailable' }, { status: 503 })
  const receiptIds = (receipts ?? []).map((row: ReceiptRow) => row.id)
  const { data: revocations, error: revocationError } = receiptIds.length
    ? await supabaseAdmin.from('merchandise_address_qualification_revocations')
      .select('receipt_id').in('receipt_id', receiptIds)
    : { data: [], error: null }
  if (revocationError) return NextResponse.json({ error: 'Review queue unavailable' }, { status: 503 })
  return NextResponse.json({ requests: (data ?? []).map((row: ReviewRow) => ({
    ...row,
    receipt: (receipts ?? []).find((receipt: ReceiptRow) => receipt.request_id === row.id) ?? null,
    revoked: !!(revocations ?? []).find((revocation: RevocationRow) => revocation.receipt_id === (receipts ?? []).find((receipt: ReceiptRow) => receipt.request_id === row.id)?.id),
  })) }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const body = await request.json().catch(() => ({}))
  const { requestId, idempotencyKey, evidenceReference } = body
  if (!uuid.test(requestId ?? '') || !uuid.test(idempotencyKey ?? '') ||
    !evidence.test(evidenceReference ?? '') || body.attested !== true) {
    return NextResponse.json({ error: 'Request, evidence reference, and explicit verification attestation are required' }, { status: 400 })
  }
  const { data: prior, error: priorError } = await supabaseAdmin.from('merchandise_address_qualification_receipts')
    .select('id, request_id, reviewer_id, evidence_reference, expires_at').eq('idempotency_key', idempotencyKey).maybeSingle()
  if (priorError) return NextResponse.json({ error: 'Receipt lookup unavailable' }, { status: 503 })
  if (prior) {
    if (prior.request_id !== requestId || prior.reviewer_id !== auth.user.id || prior.evidence_reference !== evidenceReference) {
      return NextResponse.json({ error: 'Idempotency key belongs to another review' }, { status: 409 })
    }
    if (Date.parse(prior.expires_at) <= Date.now()) return NextResponse.json({ error: 'Qualification expired; a new review is required' }, { status: 409 })
    const { data: revoked, error: revocationError } = await supabaseAdmin.from('merchandise_address_qualification_revocations')
      .select('receipt_id').eq('receipt_id', prior.id).maybeSingle()
    if (revocationError) return NextResponse.json({ error: 'Revocation lookup unavailable' }, { status: 503 })
    return revoked
      ? NextResponse.json({ error: 'Qualification revoked; a new review is required' }, { status: 409 })
      : NextResponse.json({ receiptId: prior.id, replay: true })
  }

  const { data: review, error: reviewError } = await supabaseAdmin.from('merchandise_address_review_requests')
    .select('id, customer_id, address, cart, address_fingerprint, cart_fingerprint, expires_at')
    .eq('id', requestId).single()
  if (reviewError || !review || Date.parse(review.expires_at) <= Date.now() ||
    addressFingerprint(review.address) !== review.address_fingerprint ||
    cartFingerprint(review.cart) !== review.cart_fingerprint) {
    return NextResponse.json({ error: 'Review request is missing, expired, or changed' }, { status: 409 })
  }
  const { data: existing, error: existingError } = await supabaseAdmin.from('merchandise_address_qualification_receipts')
    .select('id').eq('request_id', requestId).limit(1)
  if (existingError) return NextResponse.json({ error: 'Receipt lookup unavailable' }, { status: 503 })
  if (existing?.length) return NextResponse.json({ error: 'This request has already been reviewed' }, { status: 409 })
  const { data: receipt, error } = await supabaseAdmin.from('merchandise_address_qualification_receipts').insert({
    request_id: review.id, customer_id: review.customer_id,
    address_fingerprint: review.address_fingerprint, cart_fingerprint: review.cart_fingerprint,
    source: 'manual', reviewer_id: auth.user.id, evidence_reference: evidenceReference,
    idempotency_key: idempotencyKey, expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  }).select('id, expires_at').single()
  if (error || !receipt) return NextResponse.json({ error: 'Could not issue qualification receipt' }, { status: 503 })
  return NextResponse.json({ receiptId: receipt.id, expiresAt: receipt.expires_at }, { status: 201 })
}
