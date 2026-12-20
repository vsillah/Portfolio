import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import { parseManualSocialHandoff } from '@/lib/manual-social-lead-handoff'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const { data, error } = await supabaseAdmin.from('manual_social_lead_handoffs')
    .select('id,platform,profile_url,interaction_url,contact_name,rationale,disposition,review_reason,contact_submission_id,created_at')
    .order('created_at', { ascending: false }).limit(30)
  if (error) return NextResponse.json({ error: 'Handoff review is unavailable in this environment.' }, { status: 503 })
  return NextResponse.json({ handoffs: data })
}

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  let input: ReturnType<typeof parseManualSocialHandoff>
  try { input = parseManualSocialHandoff(await request.json()) }
  catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid handoff.' }, { status: 400 }) }

  const { data, error } = await supabaseAdmin.rpc('record_manual_social_lead_handoff', {
    p_fingerprint: input.fingerprint,
    p_handoff_key: input.handoffKey,
    p_platform: input.platform,
    p_profile_url: input.profileUrl,
    p_interaction_url: input.interactionUrl,
    p_contact_name: input.contactName,
    p_rationale: input.rationale,
    p_identity_verified: input.identityVerified,
    p_follow_up_intent: input.followUpIntent,
  })
  if (error || !data || typeof data !== 'object') {
    console.error('Manual social handoff failed:', error)
    return NextResponse.json({ error: 'Handoff could not be recorded. No outreach was started.' }, { status: 503 })
  }
  return NextResponse.json(data, { status: data.disposition === 'created' ? 201 : 200 })
}
