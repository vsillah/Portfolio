import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import { instagramDestination, recoverableImage, sameEvidence } from '@/lib/instagram-image-release'
import { historicalResolution } from '@/lib/instagram-historical-recovery'
import { currentImageAccount, readInstagramField } from '@/lib/publishing/instagram'
import { socialReleaseFingerprint } from '@/lib/social-release-evidence'
import { nextSocialReleaseVersion } from '@/lib/social-release-safety'

export const dynamic = 'force-dynamic'

type Row = Record<string, any>
const conflict = (error = 'Instagram evidence is incomplete or changed. Keep the release locked.') =>
  NextResponse.json({ error, reconciliation_required: true }, { status: 409 })

async function saveGate(item: Row, gate: Row) {
  const prior = item.rag_context.platform_submission_gate
  const context = { ...item.rag_context, platform_submission_gate: gate }
  const update = supabaseAdmin.from('social_content_queue')
    .update({ rag_context: context, updated_at: nextSocialReleaseVersion(item.updated_at) })
    .eq('id', item.id).eq('updated_at', item.updated_at).eq('status', item.status)
    .eq('rag_context->platform_submission_gate->>release_id', prior.release_id)
    .eq('rag_context->platform_submission_gate->>status', 'uncertain')
    .eq('rag_context->platform_submission_gate->>approved_fingerprint', prior.approved_fingerprint)
  const { data, error } = await (prior.instagram_image
    ? update.eq('rag_context->platform_submission_gate->instagram_image->>creation_id', prior.instagram_image.creation_id)
    : update.is('rag_context->platform_submission_gate->instagram_image', null)).select('*').maybeSingle()
  return !error && data?.updated_at && data.updated_at !== item.updated_at
    && sameEvidence(data, { ...item, rag_context: context, updated_at: data.updated_at }) ? data : null
}

async function unchanged(item: Row, rows: Row[]) {
  const [queue, receipts] = await Promise.all([
    supabaseAdmin.from('social_content_queue').select('*').eq('id', item.id).single(),
    supabaseAdmin.from('social_content_publishes').select('*').eq('content_id', item.id),
  ])
  return !queue.error && !receipts.error && sameEvidence(item, queue.data) && sameEvidence(rows, receipts.data)
}

async function closeFailure(item: Row, rows: Row[], resolution: Row) {
  const history = [...(item.rag_context.platform_submission_gate.instagram_failures ?? []), resolution]
  const resolved = await saveGate(item, {
    status: 'confirmed_failure', reconciliation_required: false, confirmed_platforms: {},
    instagram_failures: history, instagram_history_digest: socialReleaseFingerprint({ history }), submit_after_approval: false,
  })
  if (!resolved || !await unchanged(resolved, rows)) return conflict()
  return NextResponse.json({ reconciled: true, status: 'confirmed_failure', updated_at: resolved.updated_at,
    release_id: resolution.image.release_id, fresh_approval_required: true, submit_triggered: false })
}

// No caller-supplied status, container, credentials, or destination. A new
// approval and manual dispatch are separate, version-fenced operations.
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const auth = await verifyAdmin(request)
    if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status })
    if (!supabaseAdmin || !auth.user.id) return conflict()
    const body = await request.json().catch(() => null)
    const fields = ['expected_updated_at', 'release_id', 'publish_row_id', 'expected_publish_updated_at']
    if (!body || Object.keys(body).length !== fields.length || fields.some(k => typeof body[k] !== 'string' || !body[k])) {
      return NextResponse.json({ error: 'Provide only the current release and receipt identifiers and versions.' }, { status: 400 })
    }
    const { data: item, error } = await supabaseAdmin.from('social_content_queue').select('*').eq('id', params.id).single()
    const gate = item?.rag_context?.platform_submission_gate
    if (error || item?.id !== params.id || item.updated_at !== body.expected_updated_at || gate?.release_id !== body.release_id) return conflict()
    const { data: rows, error: readError } = await supabaseAdmin.from('social_content_publishes').select('*').eq('content_id', params.id)
    if (readError || rows?.length !== 1 || rows[0].id !== body.publish_row_id || rows[0].updated_at !== body.expected_publish_updated_at) return conflict()
    if (!gate.instagram_image?.creation_id) {
      const account = await currentImageAccount()
      const evidence = account && await historicalResolution(supabaseAdmin, item, rows, account.id)
      if (!evidence) return conflict('No retained Instagram container. Verified provider non-delivery and a current duplicate audit are required.')
      const current = await currentImageAccount()
      if (!current || !sameEvidence(current, account) || !await unchanged(item, rows)
        || Date.now() >= Date.parse(evidence.expires_at)) return conflict()
      return await closeFailure(item, rows, { ...evidence, resolved_by: auth.user.id, resolved_at: new Date().toISOString() })
    }
    const candidate = recoverableImage(item, rows)
    if (!candidate) return conflict()
    const { image, readiness } = candidate
    const account = await currentImageAccount()
    if (!account || account.id !== image.account_id || await readInstagramField(account, account.id, 'username') !== instagramDestination) return conflict()

    // Serialize observations. A concurrent request or lost result must never
    // replace a possible PUBLISHED observation with a later terminal failure.
    const checking = await saveGate(item, { ...gate, instagram_reconciliation: 'checking' })
    if (!checking || !await unchanged(checking, rows)) return conflict()
    const status = await readInstagramField(account, image.creation_id, 'status_code')
    const current = await currentImageAccount()
    if (!current || current.id !== account.id || current.apiVersion !== account.apiVersion || current.token !== account.token
      || !await unchanged(checking, rows)) return conflict()
    if ((status !== 'EXPIRED' && status !== 'ERROR') || (readiness !== 'IN_PROGRESS' && status !== readiness)) {
      // Still processing can be checked again by an admin on a newer version.
      // Conflicting observations and unknown results cannot be superseded.
      const observed = status === 'PUBLISHED' || status === 'FINISHED' ? status : 'unverified'
      await saveGate(checking, status === 'IN_PROGRESS' && readiness === status
        ? gate : { ...gate, instagram_reconciliation: observed })
      return conflict()
    }

    const resolution = { image, receipt: rows[0], readiness, status, resolved_by: auth.user.id, resolved_at: new Date().toISOString() }
    return await closeFailure(checking, rows, resolution)
  } catch {
    return conflict()
  }
}
