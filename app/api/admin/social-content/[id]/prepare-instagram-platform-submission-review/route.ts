import { calendarReviewConflict } from '@/lib/social-calendar-review-gate'
import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import { socialContentDecisionHref } from '@/lib/social-content-decision-routing'
import { matchesCarouselMedia, verifiedCarouselPackage } from '@/lib/agentified-instagram-carousel'
import { validatePractitionerContentQuality } from '@/lib/social-practitioner-content'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SHA = /^[0-9a-f]{64}$/
const RECEIPT_KINDS = ['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'] as const

type Receipt = {
  receipt_id?: unknown
  status?: unknown
  content_updated_at?: unknown
  evidence_ref?: unknown
  evidence_sha256?: unknown
  asset_count?: unknown
  asset_sha256s?: unknown
}

function validReceipt(value: unknown, expectedVersion: string, kind: typeof RECEIPT_KINDS[number]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const receipt = value as Receipt
  if (typeof receipt.receipt_id !== 'string' || !receipt.receipt_id.trim()) return false
  if (typeof receipt.status !== 'string' || !['approved', 'passed', 'complete'].includes(receipt.status.toLowerCase())) return false
  if (receipt.content_updated_at !== expectedVersion) return false
  if (typeof receipt.evidence_ref !== 'string' || !receipt.evidence_ref.trim()) return false
  if (typeof receipt.evidence_sha256 !== 'string' || !SHA.test(receipt.evidence_sha256.toLowerCase())) return false
  if (kind === 'visual'
    && (receipt.asset_count !== 8
      || !Array.isArray(receipt.asset_sha256s) || receipt.asset_sha256s.length !== 8
      || receipt.asset_sha256s.some((hash) => typeof hash !== 'string' || !SHA.test(hash)))) return false
  return true
}

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!supabaseAdmin) return NextResponse.json({ error: 'Database unavailable' }, { status: 500 })

  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!body || (body.mode !== undefined && body.mode !== 'fresh' && body.mode !== 'reconciliation')) {
    return NextResponse.json({ error: 'Specify fresh review or historical reconciliation.' }, { status: 400 })
  }
  const fresh = body.mode === 'fresh'
  const expectedVersion = body.expected_content_updated_at
  const sourceVersion = body.source_content_updated_at
  const calendarItemId = body.calendar_item_id
  const campaignId = body.campaign_id
  const receipts = body.receipts
  const validIds = typeof calendarItemId === 'string' && UUID.test(calendarItemId)
    && typeof campaignId === 'string' && UUID.test(campaignId)
  const timestamp = z.iso.datetime({ offset: true }).refine(v => !/\.\d{7}/.test(v))
  const validVersions = typeof expectedVersion === 'string' && timestamp.safeParse(expectedVersion).success
    && typeof sourceVersion === 'string' && timestamp.safeParse(sourceVersion).success
    && (fresh ? sourceVersion === expectedVersion : Date.parse(sourceVersion) < Date.parse(expectedVersion))
  const validReceiptObject = receipts !== null && typeof receipts === 'object' && !Array.isArray(receipts)
    && Object.keys(receipts as object).sort().join(',') === [...RECEIPT_KINDS].sort().join(',')
    && RECEIPT_KINDS.every((kind) => validReceipt((receipts as Record<string, unknown>)[kind], expectedVersion as string, kind))
  if (!UUID.test(params.id) || !validIds || !validVersions || !validReceiptObject) {
    return NextResponse.json({ error: 'Exact Instagram version, calendar/campaign bindings, and six attributable receipts are required.' }, { status: 400 })
  }

  const key = `instagram-platform-submission-review:${params.id}:${calendarItemId}:${campaignId}:${expectedVersion}`
  if (fresh) {
    const { data: item, error } = await supabaseAdmin.from('social_content_queue').select('*').eq('id', params.id).single()
    const pack = verifiedCarouselPackage(item?.rag_context?.calendar_metadata?.instagram_carousel)
    if (error || !pack || !matchesCarouselMedia(item, pack) || pack.binding.campaign_id !== campaignId
      || item.rag_context.calendar_item_id !== calendarItemId || validatePractitionerContentQuality(item).status !== 'passed') {
      return NextResponse.json({ error: 'Refresh the approved carousel, source or practitioner packet for this exact calendar item.' }, { status: 409 })
    }
  }
  const conflict = await calendarReviewConflict(supabaseAdmin, params.id, { expectedVersion, calendarId: calendarItemId, channel: 'instagram' })
  if (conflict) return conflict
  const { data, error } = await supabaseAdmin.rpc(fresh ? 'prepare_fresh_instagram_carousel_review' : 'prepare_instagram_platform_submission_review', {
    p_social_content_id: params.id,
    p_calendar_item_id: calendarItemId,
    p_campaign_id: campaignId,
    p_expected_content_updated_at: expectedVersion,
    p_receipts: receipts,
    p_triggered_by_user_id: auth.user.id,
    ...(!fresh && { p_source_content_updated_at: sourceVersion, p_idempotency_key: key }),
  })
  if (error || !data) {
    if (fresh) return NextResponse.json({ error: 'Verify the exact queue and source versions, pristine pending publish row, locks, and six approved receipts.' }, { status: 409 })
    const message = error?.message || 'Failed to prepare Instagram internal review packet.'
    return NextResponse.json({ error: message }, { status: /required|missing|mismatch|stale|duplicate|blocks|identity|drift|existing|carousel|receipt/i.test(message) ? 409 : 500 })
  }
  const packet = data as Record<string, unknown>
  const workItemId = typeof packet.work_item_id === 'string' ? packet.work_item_id : ''
  return NextResponse.json({ ok: true, packet,
    canonical_href: socialContentDecisionHref({ contentId: params.id, workItemId, gate: 'platform_submission' }),
    external_execution: false })
}
