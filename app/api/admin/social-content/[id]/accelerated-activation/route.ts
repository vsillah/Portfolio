import { calendarReviewBlocker, calendarReviewConflict } from '@/lib/social-calendar-review-gate'
import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import { ACCELERATED_INSTAGRAM_ID, INSTAGRAM_CALENDAR_SCOPE, instagramInstant, readInstagramEvidence } from '@/lib/accelerated-instagram-calendar'
import { socialReleaseFingerprint } from '@/lib/social-release-evidence'
import {
  ACCELERATED_ACTIVATION_ITEMS, ACCELERATED_ACTIVATION_SCOPE, ACCELERATED_CAMPAIGN_ID,
  configuredAmaduTownAccount, verifiedZeroFeePath, instagramBinding, hasApprovedAcceleratedVisualLifecycleEvidence,
  evaluateAcceleratedActivation, isAcceleratedActivationId, approvedRasterUrls, approvedMediaBinding,
} from '@/lib/accelerated-campaign-activation'

export const dynamic = 'force-dynamic'

async function readAsset(url: string): Promise<Buffer> {
  const response = await fetch(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000) })
  if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('image/png')) throw new Error('Approved PNG unavailable')
  const length = Number(response.headers.get('content-length') || 0)
  if (length > 12_000_000) throw new Error('Approved PNG too large')
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length > 12_000_000) throw new Error('Approved PNG too large')
  return bytes
}

async function current(id: string) {
  const admin = supabaseAdmin
  if (!admin) return { error: 'Server configuration unavailable.' }
  const expected = ACCELERATED_ACTIVATION_ITEMS[id as keyof typeof ACCELERATED_ACTIVATION_ITEMS]
  if (id === ACCELERATED_INSTAGRAM_ID) {
    const { data: item, error } = await admin.from('social_content_queue').select('*').eq('id', id).maybeSingle()
    const evidence = !error && item && await readInstagramEvidence(admin, item)
    if (!evidence) return { error: 'Current Instagram activation evidence could not be read.' }
    const result = await evaluateAcceleratedActivation({ id, item, ...evidence, readAsset })
    return { result, item }
  }
  const [itemRead, calendarRead, publishesRead, configRead] = await Promise.all([
    admin.from('social_content_queue').select('*').eq('id', id).maybeSingle(),
    admin.from('social_content_calendar_items').select('*').eq('social_content_id', id),
    admin.from('social_content_publishes').select('*').eq('content_id', id),
    admin.from('social_content_config').select('*').eq('platform', expected.channel).maybeSingle(),
  ])
  if (itemRead.error || calendarRead.error || publishesRead.error || configRead.error) return { error: 'Current activation evidence could not be read.' }
  const calendars = calendarRead.data ?? []
  const calendar = calendars.length === 1 && calendars[0].id === expected.calendarId ? calendars[0] : null
  const result = await evaluateAcceleratedActivation({
    id, item: itemRead.data, calendar, publishes: publishesRead.data ?? [], config: configRead.data, readAsset,
  })
  if (calendars.length !== 1) result.blockers.push('Exactly one approved calendar item must be linked.')
  result.ready = result.blockers.length === 0
  return { result, item: itemRead.data }
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!isAcceleratedActivationId(params.id)) return NextResponse.json({ error: 'Outside approved campaign scope.' }, { status: 404 })
  const state = await current(params.id)
  if ('error' in state) return NextResponse.json({ error: state.error }, { status: 503 })
  const enabled = process.env.ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED === 'true'
  const result = state.result!
  if (result.ready && enabled) {
    const blocker = await calendarReviewBlocker(supabaseAdmin, params.id, { expectedVersion: state.item?.updated_at })
    if (blocker) return NextResponse.json({ ...result, ready: false, blockers: [blocker] })
  }
  return NextResponse.json({
    ...result, ready: result.ready && enabled,
    blockers: enabled ? result.blockers : [...result.blockers, 'Campaign activation is disabled in this deployment.'],
    scope: params.id === ACCELERATED_INSTAGRAM_ID ? INSTAGRAM_CALENDAR_SCOPE : ACCELERATED_ACTIVATION_SCOPE,
    campaignId: ACCELERATED_CAMPAIGN_ID,
  })
}

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
  if (!isAcceleratedActivationId(params.id)) return NextResponse.json({ error: 'Outside approved campaign scope.' }, { status: 404 })
  if (process.env.ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED !== 'true') return NextResponse.json({ error: 'Campaign activation is disabled.' }, { status: 409 })
  const expected = ACCELERATED_ACTIVATION_ITEMS[params.id]
  const instagram = params.id === ACCELERATED_INSTAGRAM_ID
  const scope = instagram ? INSTAGRAM_CALENDAR_SCOPE : ACCELERATED_ACTIVATION_SCOPE
  const body = await request.json().catch(() => null)
  if (!body || body.scope !== scope || body.campaign_id !== ACCELERATED_CAMPAIGN_ID
    || body.content_id !== params.id || body.calendar_item_id !== expected.calendarId
    || body.channel !== expected.channel
    || (instagram ? (body.approve_scheduled_publication !== true || !instagramInstant(body.scheduled_for)
      || !/^[a-f0-9]{64}$/.test(body.expected_preparation_version)
      || typeof body.expected_calendar_updated_at !== 'string' || !/^[a-f0-9]{64}$/.test(body.expected_evidence_sha256))
      : body.scheduled_for !== expected.scheduledFor)
    || body.copy_sha256 !== expected.copyHash || typeof body.expected_updated_at !== 'string') {
    return NextResponse.json({ error: 'Exact approved activation binding is required.' }, { status: 400 })
  }
  const state = await current(params.id)
  if ('error' in state) return NextResponse.json({ error: state.error }, { status: 503 })
  const result = state.result!
  if (!result.ready || !('assetHashes' in result) || !state.item || state.item.updated_at !== body.expected_updated_at) {
    return NextResponse.json({ error: 'Activation evidence changed or is incomplete.', blockers: result.blockers }, { status: 409 })
  }
  const scheduledFor = expected.scheduledFor ?? result.scheduledFor
  if (!scheduledFor || (instagram && (scheduledFor !== instagramInstant(body.scheduled_for)
    || result.preparationVersion !== body.expected_preparation_version
    || result.calendarUpdatedAt !== body.expected_calendar_updated_at
    || result.evidenceSha256 !== body.expected_evidence_sha256))) {
    return NextResponse.json({ error: 'Instagram calendar or approved evidence changed.' }, { status: 409 })
  }

  // HTTPS verification can take seconds. Re-read before reserving the unique, insert-only receipt.
  if (instagram) {
    const latest = await currentInstagramBinding(state.item)
    if (!latest || latest.evidenceSha256 !== body.expected_evidence_sha256 || latest.scheduledFor !== scheduledFor
      || process.env.ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED !== 'true' || Date.parse(scheduledFor) <= Date.now()) {
      return NextResponse.json({ error: 'Instagram release changed during verification.' }, { status: 409 })
    }
  }
  const conflict = await calendarReviewConflict(supabaseAdmin, params.id, {
    expectedVersion: state.item.updated_at, calendarId: expected.calendarId, channel: expected.channel, candidate: approvedMediaBinding(expected.assetCount),
  })
  if (conflict) return conflict
  const now = new Date().toISOString()
  // A failed queue CAS leaves a pending receipt for reconciliation. Never upsert or rearm it.
  const insert = supabaseAdmin.from('social_content_publishes')
    .insert({ content_id: params.id, platform: expected.channel, status: 'pending' })
  const { data: pending, error: publishError } = await (instagram ? insert.select('*').single() : insert)
  if (publishError || (instagram && (process.env.ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED !== 'true'
    || !pending?.id || !pending.updated_at || pending.status !== 'pending'
    || pending.error_message != null || pending.platform_post_id != null || pending.platform_post_url != null || pending.published_at != null
    || pending.content_id !== params.id || pending.platform !== 'instagram' || Date.parse(scheduledFor) <= Date.now()))) {
    return NextResponse.json({ error: 'Publish receipt could not be confirmed. No schedule was saved.' }, { status: 409 })
  }
  const assetUrls = approvedRasterUrls(expected.assetCount)
  const mediaBinding = approvedMediaBinding(expected.assetCount)
  const context = state.item.rag_context as Record<string, unknown>
  const nextContext = {
    ...context,
    accelerated_campaign_activation: {
      scope, campaign_id: ACCELERATED_CAMPAIGN_ID,
      calendar_item_id: expected.calendarId, channel: expected.channel,
      scheduled_for: scheduledFor, copy_sha256: expected.copyHash,
      ...(instagram && {
        approve_scheduled_publication: true, content_updated_at: state.item.updated_at,
        preparation_version: body.expected_preparation_version,
        calendar_updated_at: body.expected_calendar_updated_at, evidence_sha256: body.expected_evidence_sha256,
        publish_id: pending.id, publish_updated_at: pending.updated_at,
      }),
      asset_sha256: result.assetHashes,
      asset_urls: assetUrls,
      source_manifest_sha256: '6cc68cc04befaeee4e946db98c3610d3152e5cec56dc63fa6f1b00047ba34297',
      jit_packet_sha256: '039488c2ef7fa22f6872617f70060893c49d03ee0936170379a44a2e1f9a18b8',
      activated_at: now, activated_by: auth.user.id,
      fee_usd: 0, no_spend: true,
    },
  }
  const candidate = { ...state.item, ...mediaBinding, status: 'scheduled', scheduled_for: scheduledFor, reviewed_by: auth.user.id, rag_context: nextContext }
  const approvedContext = {
    ...nextContext,
    platform_submission_gate: {
      status: 'approved', approved_at: now, approved_by: auth.user.id,
      approved_version: state.item.updated_at, approved_fingerprint: socialReleaseFingerprint(candidate),
      platforms: [expected.channel], submit_after_approval: false,
      decision_note: instagram ? 'Approve only this version of the Instagram calendar release.' : 'Exact three-record Accelerated campaign schedule only; no immediate submission.',
    },
  }
  const { data: saved, error: saveError } = await supabaseAdmin.from('social_content_queue')
    .update({ ...mediaBinding, status: 'scheduled', scheduled_for: scheduledFor, reviewed_by: auth.user.id, rag_context: approvedContext })
    .eq('id', params.id).eq('status', 'draft').eq('updated_at', body.expected_updated_at)
    .is('scheduled_for', null).select(instagram ? '*' : 'id, status, scheduled_for, updated_at').maybeSingle()
  if (saveError || !saved) return NextResponse.json({ error: 'Schedule claim was not confirmed. Reconcile the pending receipt before retrying.' }, { status: 409 })
  if (instagram) {
    const evidence = await readInstagramEvidence(supabaseAdmin, saved)
    if (!evidence || saved.id !== params.id || !hasApprovedAcceleratedVisualLifecycleEvidence(saved, evidence.config, undefined, evidence)) {
      return NextResponse.json({ error: 'Instagram schedule evidence changed. Reconcile before retrying.', reconciliation_required: true }, { status: 409 })
    }
  }
  const { id, status, scheduled_for, updated_at } = saved
  return NextResponse.json({ scheduled: true, item: { id, status, scheduled_for, updated_at }, scope, platform: expected.channel, fee_usd: 0 })
}

async function currentInstagramBinding(reviewed: Record<string, unknown>) {
  const { data: item, error } = await supabaseAdmin.from('social_content_queue').select('*')
    .eq('id', reviewed.id).eq('status', 'draft').eq('updated_at', reviewed.updated_at).is('scheduled_for', null).maybeSingle()
  if (error || !item || socialReleaseFingerprint({ item }) !== socialReleaseFingerprint({ item: reviewed })) return null
  const evidence = await readInstagramEvidence(supabaseAdmin, item)
  if (!evidence || evidence.publishes.length || !configuredAmaduTownAccount(evidence.config, 'instagram')
    || !verifiedZeroFeePath(evidence.config)) return null
  return instagramBinding(item, evidence, Date.now())
}
