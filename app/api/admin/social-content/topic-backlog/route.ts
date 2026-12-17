import { NextRequest, NextResponse } from 'next/server'
import { isDeepStrictEqual } from 'node:util'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import {
  getAgentWorkItem,
  listAgentWorkItems,
  updateAgentWorkItemMetadata,
} from '@/lib/agent-work-items'
import {
  normalizeSocialChannelLanes,
  socialTopicBacklogItemFromWorkItem,
  SOCIAL_TOPIC_TRIGGER_SOURCE_TYPE,
} from '@/lib/social-content-intelligence'
import { BRAIN_KIND, BRAIN_REQUIRED, currentBrainReceipts, SOCIAL_SCOPE } from '@/lib/social-open-brain'
import { hasCurrentBrainSource, runSocialTopicBacklogDiscovery, SocialTopicCoverageError } from '@/lib/social-topic-backlog'
import {
  evaluateFacebookTeachingPreparation,
  type FacebookTeachingProof,
} from '@/lib/social-facebook-teaching-evaluation'
import { supabaseAdmin } from '@/lib/supabase'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function isMissingBacklogTable(error: unknown) {
  const record = error && typeof error === 'object' ? error as Record<string, unknown> : null
  const message = error instanceof Error
    ? error.message
    : typeof record?.message === 'string'
      ? record.message
      : String(error ?? '')
  return message.includes('social_topic_backlog') && (
    message.includes('does not exist')
    || message.includes('Could not find the table')
    || message.includes('schema cache')
  )
}

async function assessedItems(items: Array<Record<string, unknown>>) {
  const current = await currentBrainReceipts(supabaseAdmin, new Date()).catch(() => [])
  const checked = items.map(item => {
    const metadata = item.metadata as Record<string, unknown> | null
    const gate = receiptGateFromMetadata(metadata, current)
    const report = gate.ready ? metadata?.coverage_report : { status: 'blocked', blockers: gate.blockers }
    return { ...item, source_receipts: gate.ready ? metadata?.source_receipts : [],
      metadata: { ...metadata, coverage_report: report }, selectable: gate.ready, blockers: gate.blockers }
  })
  const ready = checked.find(item => item.selectable)
  const blockers = [...new Set(checked.flatMap(item => item.blockers))]
  return { items: checked, coverage_report: ready?.metadata.coverage_report ?? { status: 'blocked',
    blockers: blockers.length ? blockers : [current.length ? 'Refresh the topic scan to find an eligible topic.' : BRAIN_REQUIRED] } }
}

function receiptGateFromMetadata(metadata: unknown, current: Awaited<ReturnType<typeof currentBrainReceipts>>) {
  const record = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? metadata as Record<string, unknown>
    : null
  const receipts = Array.isArray(record?.source_receipts) ? record.source_receipts : []
  const coverageReport = record?.coverage_report && typeof record.coverage_report === 'object' && !Array.isArray(record.coverage_report)
    ? record.coverage_report as Record<string, unknown>
    : null
  if (coverageReport?.status === 'ready' && !hasCurrentBrainSource(receipts, current)) {
    return { ready: false, blockers: [BRAIN_REQUIRED] }
  }
  return {
    ready: receipts.length > 0 && coverageReport?.status === 'ready',
    blockers: Array.isArray(coverageReport?.blockers) && (coverageReport?.status === 'ready' || coverageReport.blockers.length)
      ? coverageReport.blockers
      : ['Approved source receipts are missing.'],
  }
}

function receiptGateResponse(blockers: unknown[]) {
  return NextResponse.json({
    error: 'This topic cannot be selected until its approved source receipts and required product coverage report are ready.',
    next_action: 'Run the scheduled source scan after approving the missing sanitized summaries, then select the refreshed topic.',
    blockers,
  }, { status: 409 })
}

async function facebookTeachingHistory(receiptId: string, topicKey: string, topicVersion: string) {
  const readOne = async (table: string, predicates: string[]) => {
    const { data, error } = await supabaseAdmin.from(table).select('id').or(predicates.join(',')).limit(1)
    if (error || !Array.isArray(data)) throw new Error('history_unavailable')
    return data
  }
  const readSourceReceipt = async () => {
    const { data, error } = await supabaseAdmin.from('agent_work_items')
      .select('id').contains('metadata', { source_receipts: [{ receipt_id: receiptId }] }).limit(1)
    if (error || !Array.isArray(data)) throw new Error('history_unavailable')
    return data
  }
  try {
    const results = await Promise.all([
      readOne('social_content_calendar_items', [
        `metadata->calendar_metadata->>open_brain_receipt_id.eq.${receiptId}`,
        `metadata->calendar_metadata->facebook_evidence->>receipt_id.eq.${receiptId}`,
        `metadata->>open_brain_receipt_id.eq.${receiptId}`,
        `metadata->facebook_evidence->>receipt_id.eq.${receiptId}`,
      ]),
      readOne('social_content_queue', [
        `rag_context->calendar_metadata->>open_brain_receipt_id.eq.${receiptId}`,
        `rag_context->calendar_metadata->facebook_evidence->>receipt_id.eq.${receiptId}`,
        `rag_context->>open_brain_receipt_id.eq.${receiptId}`,
        `rag_context->facebook_evidence->>receipt_id.eq.${receiptId}`,
        `rag_context->>receipt_id.eq.${receiptId}`,
      ]),
      readOne('agent_work_items', [
        `metadata->>open_brain_receipt_id.eq.${receiptId}`,
        `metadata->facebook_evidence->>receipt_id.eq.${receiptId}`,
        `metadata->platform_draft_handoff->>receipt_id.eq.${receiptId}`,
      ]),
      readSourceReceipt(),
    ])
    // Include every status. A cancelled or superseded match still counts.
    const duplicate = results.some(rows => rows.length > 0)
    return {
      history_checked: true,
      calendar_present: results[0].length > 0,
      receipt_id: receiptId,
      topic_key: topicKey,
      topic_version: topicVersion,
      duplicate_history: duplicate,
    }
  } catch {
    return null
  }
}

async function facebookTeachingEvaluation(searchParams: URLSearchParams, actorId: string) {
  const headers = { 'Cache-Control': 'no-store' }
  const receiptId = searchParams.get('receipt_id')
  if (searchParams.size !== 2 || searchParams.get('facebook_teaching_evaluation') !== '1'
    || !receiptId || !/^coverage:[a-f0-9]{32}$/.test(receiptId)) {
    return NextResponse.json({ error: 'This evaluation requires one exact approved coverage receipt.' }, { status: 400, headers })
  }

  // Reuse the protected projection. A refreshed decision can change the receipt
  // ID, so also require a single current pin for the underlying source.
  async function readCurrent() {
    const rows = await currentBrainReceipts(supabaseAdmin, new Date()).catch(() => [])
    const row = rows.find(item => item.receipt_id === receiptId)
    if (!row || row.approved_by !== actorId || row.source_kind !== BRAIN_KIND
      || row.approval_status !== 'approved' || row.privacy_classification !== 'public_safe'
      || row.raw_content_included !== false || row.metadata.scope !== SOCIAL_SCOPE
      || typeof row.metadata.source_sha256 !== 'string' || typeof row.metadata.artifact_sha256 !== 'string'
      || rows.filter(item => item.metadata.source_sha256 === row.metadata.source_sha256).length !== 1) return null
    return row
  }

  const receipt = await readCurrent()
  const history = receipt
    ? await facebookTeachingHistory(receiptId, receipt.source_id, receipt.summary_sha256)
    : null
  let proof: FacebookTeachingProof | null = null
  if (receipt && history && isDeepStrictEqual(receipt, await readCurrent())
    && typeof receipt.metadata.artifact_sha256 === 'string') {
    proof = {
      owner_id: receipt.approved_by, receipt_id: receipt.receipt_id,
      artifact_sha256: receipt.metadata.artifact_sha256, source_id: receipt.source_id,
      source_fingerprint: receipt.summary_sha256, product_identity: receipt.product_identity,
      topic_key: receipt.source_id, topic_version: receipt.summary_sha256,
      approved_summary: receipt.approved_summary, scope: SOCIAL_SCOPE,
      privacy_classification: 'public_safe', raw_content_included: receipt.raw_content_included,
      unique_source_record: true, approved_at: receipt.approved_at,
      expires_at: new Date(Date.parse(receipt.observed_at) + 7 * 86_400_000).toISOString(),
    }
  }
  const evaluation = evaluateFacebookTeachingPreparation({
    now: new Date().toISOString(), requested_owner_id: actorId, proof, history,
    authority: 'server_current_brain_receipt',
  })
  return NextResponse.json({
    evaluation,
    source: 'current_brain_receipt',
    external_execution: false,
    side_effects: { provider_generation: false, upload: false, schedule: false, publish: false, external_post: false },
  }, { status: evaluation.brief ? 200 : 409, headers })
}

export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAdmin(request)
    if (isAuthError(authResult)) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const { searchParams } = new URL(request.url)
    if (searchParams.has('facebook_teaching_evaluation')) {
      return facebookTeachingEvaluation(searchParams, authResult.user.id)
    }
    const status = searchParams.get('status') || 'available'
    const limit = Math.min(Math.max(parseInt(searchParams.get('limit') || '8', 10), 1), 24)

    const workItems = await listAgentWorkItems({
      sourceType: SOCIAL_TOPIC_TRIGGER_SOURCE_TYPE,
      limit,
    })
    const mappedItems = workItems
      .map(socialTopicBacklogItemFromWorkItem)
      .filter((item) => status === 'all' || item.status === status)

    if (mappedItems.length > 0) {
      return NextResponse.json({
        ...await assessedItems(mappedItems),
        source: 'agent_work_items',
      })
    }

    const { data, error } = await supabaseAdmin
      .from('social_topic_backlog')
      .select('*')
      .eq('status', status)
      .order('last_seen_at', { ascending: false })
      .limit(limit)

    if (error) {
      if (isMissingBacklogTable(error)) {
        return NextResponse.json({
          items: [], coverage_report: { status: 'blocked', blockers: ['Restore the Social Content backlog and refresh source coverage.'] },
          unavailable: true,
          error: 'Social topic backlog migration has not been applied yet',
        })
      }
      throw new Error(error.message)
    }

    return NextResponse.json(await assessedItems(data ?? []))
  } catch (error) {
    console.error('[social-topic-backlog] list failed:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch social topic backlog' },
      { status: 500 },
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAdmin(request)
    if (isAuthError(authResult)) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const result = await runSocialTopicBacklogDiscovery({
      actorId: authResult.user.id,
      triggerSource: 'manual_admin_social_topic_backlog',
    })

    return NextResponse.json({
      success: true,
      items: result.backlogItems,
      source_counts: result.sourceCounts,
      coverage_report: result.coverageReport,
      candidate_count: result.packet.candidates.length,
      side_effects: {
        provider_generation: false,
        publish: false,
        schedule: false,
        external_post: false,
      },
    })
  } catch (error) {
    console.error('[social-topic-backlog] refresh failed:', error)
    if (error instanceof SocialTopicCoverageError) {
      return NextResponse.json({
        error: 'Topic backlog refresh is blocked until the required approved source receipts are available.',
        blockers: error.coverageReport.blockers,
        coverage_report: error.coverageReport,
      }, { status: 422 })
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to refresh social topic backlog' },
      { status: 500 },
    )
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const authResult = await verifyAdmin(request)
    if (isAuthError(authResult)) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const body = await request.json().catch(() => ({})) as {
      id?: string
      content_id?: string
      status?: string
    }
    if (!body.id) {
      return NextResponse.json({ error: 'Topic backlog id is required' }, { status: 400 })
    }

    const nextStatus = body.status || 'selected'
    if (!['available', 'selected', 'used', 'dismissed', 'archived'].includes(nextStatus)) {
      return NextResponse.json({ error: 'Invalid topic backlog status' }, { status: 400 })
    }

    const update: Record<string, unknown> = {
      status: nextStatus,
      updated_at: new Date().toISOString(),
    }
    if (body.content_id) {
      update.selected_for_content_id = body.content_id
      update.selected_at = new Date().toISOString()
    }

    const current = await currentBrainReceipts(supabaseAdmin, new Date()).catch(() => [])
    const workItem = await getAgentWorkItem(body.id)
    if (workItem?.source_type === SOCIAL_TOPIC_TRIGGER_SOURCE_TYPE || workItem?.metadata?.social_topic_trigger === true) {
      const receiptGate = receiptGateFromMetadata(workItem.metadata, current)
      if (!receiptGate.ready) {
        return receiptGateResponse(receiptGate.blockers)
      }
      const lanes = normalizeSocialChannelLanes(workItem.metadata?.channel_lanes)
      lanes.linkedin = {
        ...lanes.linkedin,
        status: nextStatus === 'selected' || nextStatus === 'used' ? 'selected' : 'not_started',
        selected_for_content_id: body.content_id ?? lanes.linkedin.selected_for_content_id ?? null,
        updated_at: new Date().toISOString(),
      }
      const updated = await updateAgentWorkItemMetadata({
        id: workItem.id,
        metadata: {
          ...(workItem.metadata ?? {}),
          channel_lanes: lanes,
          selected_for_social_content_id: body.content_id ?? null,
          social_topic_backlog_status: nextStatus,
        },
        note: `LinkedIn lane marked ${nextStatus} from Social Content topic picker.`,
      })
      return NextResponse.json({
        success: true,
        item: socialTopicBacklogItemFromWorkItem(updated),
        source: 'agent_work_items',
      })
    }

    const { data: projectionItem, error: projectionError } = await supabaseAdmin
      .from('social_topic_backlog')
      .select('id, metadata')
      .eq('id', body.id)
      .single()

    if (projectionError) {
      throw new Error(projectionError.message)
    }

    const projectionGate = receiptGateFromMetadata(projectionItem?.metadata, current)
    if (!projectionGate.ready) {
      return receiptGateResponse(projectionGate.blockers)
    }

    const { data, error } = await supabaseAdmin
      .from('social_topic_backlog')
      .update(update)
      .eq('id', body.id)
      .select('*')
      .single()

    if (error) {
      throw new Error(error.message)
    }

    return NextResponse.json({ success: true, item: data })
  } catch (error) {
    console.error('[social-topic-backlog] update failed:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update social topic backlog item' },
      { status: 500 },
    )
  }
}
