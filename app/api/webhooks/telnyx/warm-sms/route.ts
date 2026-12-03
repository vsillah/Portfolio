import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { verifyAndParseWarmSmsTelnyxEvent } from '@/lib/warm-sms-telnyx-inbound'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  if (!supabaseAdmin) return NextResponse.json({ status: 'unavailable' }, { status: 503 })
  try {
    const event = verifyAndParseWarmSmsTelnyxEvent({
      rawBody: await request.text(),
      signature: request.headers.get('telnyx-signature-ed25519'),
      timestamp: request.headers.get('telnyx-timestamp'),
      nowMs: Date.now(),
      config: {
        assignedProfileId: process.env.WARM_SMS_TELNYX_ASSIGNED_PROFILE_ID,
        rejectedDuplicateProfileId: process.env.WARM_SMS_TELNYX_UNUSED_DUPLICATE_PROFILE_ID,
        publicKeyBase64: process.env.WARM_SMS_TELNYX_WEBHOOK_PUBLIC_KEY,
        phoneHmacKey: process.env.WARM_SMS_PHONE_HMAC_KEY,
      },
    })
    const { data, error } = await supabaseAdmin.rpc('warm_sms_ingest_telnyx_event', {
      p_event_id: event.eventId,
      p_profile_id: event.profileId,
      p_message_id: event.messageId,
      p_occurred_at: event.occurredAt,
      p_event_kind: event.kind,
      p_delivery_status: event.deliveryStatus,
      p_phone_fingerprint: event.phoneFingerprint,
      p_payload_digest: event.payloadDigest,
    })
    if (error || (data !== 'recorded' && data !== 'duplicate')) {
      return NextResponse.json({ status: 'receipt_unavailable' }, { status: 503 })
    }
    return NextResponse.json({ status: data })
  } catch (error) {
    const observed = error instanceof Error ? error.message : ''
    const code = /^webhook_[a-z_]+$/.test(observed) ? observed : 'webhook_invalid'
    const status = code.includes('signature') || code.includes('timestamp') ? 401
      : code.includes('profile') ? 403 : 400
    // Never log raw body, signing material, phone, or message text.
    return NextResponse.json({ status: 'rejected', code }, { status })
  }
}
