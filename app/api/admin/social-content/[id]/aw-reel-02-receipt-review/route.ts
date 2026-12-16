import { calendarReviewConflict } from '@/lib/social-calendar-review-gate'
import { NextRequest, NextResponse } from 'next/server'
import { isAuthError, verifyAdmin } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import {
  AW_REEL_02_ID,
  AW_REEL_02_CONTENT_VERSION,
  AW_REEL_02_MP4_SHA256,
  AW_REEL_02_THUMBNAIL_SHA256,
  AW_REEL_02_PLATFORM_IDEMPOTENCY_KEY,
  awReel02ApprovedPacketIds,
  buildAwReel02ReceiptPackets,
  type AwReel02Record,
} from '@/lib/aw-reel-02-receipt-review'

export const dynamic = 'force-dynamic'

const QUEUE_COLUMNS = 'id,status,platform,updated_at,post_text,cta_text,cta_url,youtube_title,youtube_description,video_url,image_url,scheduled_for,published_at,platform_post_id,rag_context'

function conflict(message: string) {
  return NextResponse.json({ error: message, external_execution: false }, { status: 409 })
}

function isConflictMessage(message: string) {
  return /required|missing|mismatch|stale|duplicate|partial|immutable|identity|drift|lock|publication|receipt|version/i.test(message)
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!supabaseAdmin) return NextResponse.json({ error: 'Database unavailable' }, { status: 500 })
  if (params.id !== AW_REEL_02_ID) return NextResponse.json({ error: 'AW-REEL-02 record not found' }, { status: 404 })

  const { data: item, error: itemError } = await supabaseAdmin
    .from('social_content_queue')
    .select(QUEUE_COLUMNS)
    .eq('id', AW_REEL_02_ID)
    .single()
  if (itemError || !item) return NextResponse.json({ error: 'AW-REEL-02 record not found' }, { status: 404 })

  const record = item as unknown as AwReel02Record
  const { data: receipts, error: receiptError } = await supabaseAdmin
    .from('social_content_receipt_review_receipts')
    .select('receipt_id,kind,packet_id,evidence_fingerprint,source_commit,package_receipt_sha256,mp4_sha256,thumbnail_sha256,content_version,content_updated_at')
    .eq('social_content_id', AW_REEL_02_ID)
  if (receiptError) return NextResponse.json({ error: 'Receipt review state unavailable' }, { status: 500 })

  const packets = buildAwReel02ReceiptPackets(record)
  const receiptRows = receipts ?? []
  const recorded = receiptRows.length === 6
  return NextResponse.json({
    social_content_id: AW_REEL_02_ID,
    source_content_updated_at: record.updated_at,
    packets,
    persisted_receipts: receiptRows.map((row: Record<string, unknown>) => ({
      receipt_id: row.receipt_id,
      kind: row.kind,
      packet_id: row.packet_id,
      evidence_fingerprint: row.evidence_fingerprint,
      source_commit: row.source_commit,
      package_receipt_sha256: row.package_receipt_sha256,
      mp4_sha256: row.mp4_sha256,
      thumbnail_sha256: row.thumbnail_sha256,
      content_version: row.content_version,
      content_updated_at: row.content_updated_at,
    })),
    recorded,
    can_record: packets.every((packet) => packet.blockers.length === 0) && !recorded,
    content_version: AW_REEL_02_CONTENT_VERSION,
    external_execution: false,
  })
}

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!supabaseAdmin) return NextResponse.json({ error: 'Database unavailable' }, { status: 500 })
  if (params.id !== AW_REEL_02_ID) return NextResponse.json({ error: 'AW-REEL-02 record not found' }, { status: 404 })

  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const expectedUpdatedAt = typeof body.expected_content_updated_at === 'string' ? body.expected_content_updated_at : ''
  const approvedPacketIds = Array.isArray(body.approved_packet_ids)
    ? body.approved_packet_ids.filter((value): value is string => typeof value === 'string')
    : []
  const expectedPacketIds = awReel02ApprovedPacketIds()
  if (!Number.isFinite(Date.parse(expectedUpdatedAt))
    || approvedPacketIds.length !== expectedPacketIds.length
    || new Set(approvedPacketIds).size !== expectedPacketIds.length
    || approvedPacketIds.some((id) => !expectedPacketIds.includes(id))) {
    return conflict('The exact six AW-REEL-02 packet identities and current content version are required.')
  }

  const reviewConflict = await calendarReviewConflict(supabaseAdmin, params.id, { expectedVersion: expectedUpdatedAt })
  if (reviewConflict) return reviewConflict
  const { data: receiptResult, error: receiptError } = await supabaseAdmin.rpc('record_aw_reel_02_receipt_review', {
    p_social_content_id: AW_REEL_02_ID,
    p_source_content_updated_at: expectedUpdatedAt,
    p_reviewer_id: auth.user.id,
    p_approved_packet_ids: approvedPacketIds,
  })
  if (receiptError || !receiptResult) {
    const message = receiptError?.message || 'AW-REEL-02 receipt review could not be recorded.'
    return isConflictMessage(message) ? conflict(message) : NextResponse.json({ error: message, external_execution: false }, { status: 500 })
  }

  const result = receiptResult as Record<string, unknown>
  const privacyReceiptId = typeof result.privacy_decision_receipt_id === 'string' ? result.privacy_decision_receipt_id : ''
  const contentUpdatedAt = typeof result.content_updated_at === 'string' ? result.content_updated_at : ''
  if (!privacyReceiptId || !contentUpdatedAt) return conflict('The receipt review did not return a bound privacy decision or content version.')

  const { data: platformResult, error: platformError } = await supabaseAdmin.rpc('prepare_aw_reel_02_youtube_platform_submission_review', {
    p_social_content_id: AW_REEL_02_ID,
    p_expected_content_updated_at: contentUpdatedAt,
    p_privacy_decision_receipt_id: privacyReceiptId,
    p_triggered_by_user_id: auth.user.id,
    p_idempotency_key: AW_REEL_02_PLATFORM_IDEMPOTENCY_KEY,
  })
  if (platformError || !platformResult) {
    const message = platformError?.message || 'YouTube platform-submission gate could not be prepared.'
    return isConflictMessage(message) ? conflict(message) : NextResponse.json({ error: message, external_execution: false }, { status: 500 })
  }

  return NextResponse.json({
    ok: true,
    receipt_review: receiptResult,
    platform_submission_gate: platformResult,
    media: { mp4_sha256: AW_REEL_02_MP4_SHA256, thumbnail_sha256: AW_REEL_02_THUMBNAIL_SHA256 },
    external_execution: false,
  })
}
