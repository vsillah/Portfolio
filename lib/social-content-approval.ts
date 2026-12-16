import { calendarReviewBlocker } from '@/lib/social-calendar-review-gate'
import { assertSocialQueueWritable, assertSocialQueuePublicationClear, updateSocialQueueWithVersion, SocialQueueWriteConflict } from './social-queue-write'
import { isSocialReleaseLocked } from './social-release-safety'
import { isCalendarSocialCopy, socialCopyVersion } from './social-copy-revision'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SocialPlatform } from '@/lib/social-content'
import { createAgentWorkItem } from '@/lib/agent-work-items'
import { syncCampaignCalendarForSocialContent } from '@/lib/social-content-calendar-linkage'
import {
  deriveSocialContentLifecycleProjection,
  hasSubmissionOrPublishEvidence,
  lifecyclePrerequisiteFailure,
  socialContentFinalCopyQualityFailure,
  validateSocialContentFinalCopyQuality,
} from '@/lib/social-content-lifecycle'
import {
  practitionerContentQualityFailure,
  validatePractitionerContentQuality,
} from '@/lib/social-practitioner-content'

// Same release evidence boundary used by the coordinated manual-copy lane, also applied to non-calendar approvals.
function hasSocialCopyReleaseEvidence(item: Record<string, any>): boolean {
  const inFlight = ['scheduled', 'claimed', 'submitting', 'publishing', 'submitted', 'uncertain', 'ambiguous']
  return isSocialReleaseLocked(item.rag_context) || hasSubmissionOrPublishEvidence(item) || Boolean(item.scheduled_for) ||
    inFlight.includes(item.status) || (Array.isArray(item.publishes) && item.publishes.some((row: Record<string, unknown>) => inFlight.includes(String(row.status))))
}

type SocialContentApprovalPayload = Record<string, unknown>

export class SocialContentApprovalError extends Error {
  status: number
  payload: SocialContentApprovalPayload

  constructor(status: number, payload: SocialContentApprovalPayload) {
    super(typeof payload.error === 'string' ? payload.error : 'Social content approval failed')
    this.status = status
    this.payload = payload
  }
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function stringValue(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function productionHandoffDefinitions(id: string, ragContext: Record<string, unknown> | null) {
  const commonMetadata = {
    social_content_id: id,
    social_content_href: `/admin/social-content/${id}`,
    goal_id: stringValue(ragContext?.goal_id),
    goal_type: stringValue(ragContext?.goal_type),
    content_packet_id: stringValue(ragContext?.content_packet_id),
    launch_draft_asset_id: stringValue(ragContext?.launch_draft_asset_id),
    launch_packet_path: stringValue(ragContext?.launch_packet_path),
    publish_gate: 'draft_only',
    approval_result: 'human_editorial_approved',
    approval_boundary: 'post_approval_production_handoff_only',
    blocked_actions: [
      'Do not publish or schedule.',
      'Do not send DMs or external outreach.',
      'Do not call image, audio, carousel render, or provider-generation APIs.',
      'Do not mutate production systems outside Agent Ops work-item routing.',
    ],
  }

  return [
    {
      title: 'Attach approved Social Content references',
      ownerAgentKey: 'research-source-register',
      priority: 'high' as const,
      productionLane: 'references',
      objective: [
        'Add the approved draft references and source links to the Social Content packet after human editorial approval.',
        'Confirm public references are safe to cite, source URLs are traceable, and claim boundaries are visible.',
        'Do not publish, schedule, send, call providers, or mutate production systems.',
      ].join(' '),
      requiredActions: [
        'Attach public source/reference links to the approved draft packet.',
        'Mark unsupported or private-derived claims for revision before publish approval.',
        'Record reference placement guidance for the final post or carousel.',
      ],
    },
    {
      title: 'Select Agentified visual strategy and run QA',
      ownerAgentKey: 'strategic-narrative',
      priority: 'medium' as const,
      productionLane: 'visual_strategy_qa',
      objective: [
        'Amina selects the right visual form for the approved draft using recorded context, approved brand/source assets, channel constraints, and public-safe comparable creator patterns.',
        'Reuse or derive from approved assets when suitable; otherwise generate candidates through the bounded internal visual suitability loop.',
        'Apply the consulting_reference_v1 quality standard and target approval in the first or second visual round.',
        'Record rationale, provenance, field-level source bindings, composition novelty, originality and rights checks, desktop/mobile legibility, privacy risks, and pass/fail QA before final human visual review.',
        'Do not publish, schedule, submit to LinkedIn, or call external provider handoff actions.',
      ].join(' '),
      requiredActions: [
        'Search approved Portfolio, Agentified, AmaduTown, and comparable-pattern sources before creating anything new.',
        'Choose the visual form: carousel, framework, diagram, photo-led composition, or no visual if that is the safest channel fit.',
        'For product-centered content, use privacy-safe screenshots, gameplay, workflow evidence, or another inspectable product view; logos, icons, and posters are supporting assets only.',
        'Create or attach a reference-grade candidate with one clear subject, at least three substantive detail sections, an explicit practical value statement, field-level source bindings, and a composition distinct from recent approvals.',
        'Run the agent-led QA gate across brand fit, factual consistency, source traceability, composition novelty, desktop/mobile legibility, alt-text readiness, privacy, rights, quality, and artifacts.',
        'Escalate only rights/privacy uncertainty, unsupported claims, failed QA, low confidence, budget thresholds, or provider/publication boundaries.',
      ],
    },
  ].map((definition) => ({
    ...definition,
    metadata: {
      ...commonMetadata,
      source: 'social_content_production_handoff',
      production_lane: definition.productionLane,
      required_actions: definition.requiredActions,
    },
  }))
}

export async function approveSocialContentItem({
  admin,
  id,
  reviewedByUserId,
  expectedCopyVersion,
}: {
  admin: SupabaseClient
  id: string
  reviewedByUserId: string
  expectedCopyVersion?: unknown
}) {
  const { data: item, error: fetchError } = await admin
    .from('social_content_queue')
    .select('*, publishes:social_content_publishes(*)')
    .eq('id', id)
    .single()

  if (fetchError || !item) {
    throw new SocialContentApprovalError(404, { error: 'Content not found' })
  }

  if (item.status !== 'draft' || hasSocialCopyReleaseEvidence(item)) {
    throw new SocialContentApprovalError(409, { error: 'Copy is already decided or has release evidence. Review its current gate before acting again.' })
  }
  try {
    assertSocialQueueWritable(item)
    await assertSocialQueuePublicationClear(admin, item.id)
  } catch {
    throw new SocialContentApprovalError(409, { error: 'Current copy version is unavailable or release is locked. Reload before approving.' })
  }
  const calendarCopy = isCalendarSocialCopy(item)
  if (calendarCopy) {
    if (typeof expectedCopyVersion !== 'string' || expectedCopyVersion !== socialCopyVersion(item)) throw new SocialContentApprovalError(409, { error: 'Copy changed or version is missing. Reload and approve the current copy.' })
    if (item.status !== 'draft' || hasSocialCopyReleaseEvidence(item)) throw new SocialContentApprovalError(409, { error: 'Copy is already decided or has release evidence. Review its current gate before acting again.' })
    if (typeof item.updated_at !== 'string') throw new SocialContentApprovalError(409, { error: 'Current copy version is unavailable. Reload before approving.' })
    const source = recordValue(item.rag_context)
    if (!source?.calendar_item_id || !source?.campaign_id) throw new SocialContentApprovalError(409, { error: 'Canonical calendar and campaign source are missing. Resolve the calendar link before approval.' })
  }

  if (item.status === 'published') {
    throw new SocialContentApprovalError(400, { error: 'Content is already published' })
  }

  const ragContext = recordValue(item.rag_context)
  const copyQualityFailure = socialContentFinalCopyQualityFailure(
    validateSocialContentFinalCopyQuality({ ...item, rag_context: ragContext }),
  )
  if (copyQualityFailure) {
    throw new SocialContentApprovalError(409, copyQualityFailure)
  }

  const practitionerQualityFailure = practitionerContentQualityFailure(
    validatePractitionerContentQuality({ ...item, rag_context: ragContext }),
  )
  if (practitionerQualityFailure) {
    throw new SocialContentApprovalError(409, practitionerQualityFailure)
  }

  const copyPrerequisiteFailure = lifecyclePrerequisiteFailure(
    deriveSocialContentLifecycleProjection({ item: { ...item, rag_context: ragContext } }),
    'copy',
  )
  if (copyPrerequisiteFailure) {
    throw new SocialContentApprovalError(409, copyPrerequisiteFailure)
  }

  const isAgenticLaunchDraft = ragContext?.source === 'agentic_sales_outreach_launch_draft'
  const isDraftOnlyReview = ragContext?.publish_gate === 'draft_only' || isAgenticLaunchDraft
  const isAgentOpsDraftOnly = ragContext?.source === 'agent_ops_social_outreach_goal' && isDraftOnlyReview

  if (
    isAgentOpsDraftOnly &&
    ragContext.pass_to_human !== true
  ) {
    throw new SocialContentApprovalError(409, {
      error: 'Agent Ops content has not cleared challenger QA for human approval',
      current_gate: typeof ragContext.current_gate === 'string' ? ragContext.current_gate : null,
      challenger_status: typeof ragContext.challenger_status === 'string' ? ragContext.challenger_status : null,
    })
  }

  const reviewBlocker = await calendarReviewBlocker(admin, id, { expectedVersion: item.updated_at })
  if (reviewBlocker) {
    throw new SocialContentApprovalError(409, { error: reviewBlocker, code: 'CALENDAR_REVIEWS_REQUIRED' })
  }

  let updated: Record<string, any>
  try {
    const saved = await updateSocialQueueWithVersion(admin, item, { status: 'approved', reviewed_by: reviewedByUserId })
    updated = saved.data
  } catch (error) {
    if (error instanceof SocialQueueWriteConflict) throw new SocialContentApprovalError(409, { error: error.message })
    throw error
  }

  const calendarLinkage = await syncCampaignCalendarForSocialContent({
    admin,
    socialContentId: id,
    event: {
      type: 'copy_approved',
      at: new Date().toISOString(),
      userId: reviewedByUserId,
    },
  })

  if (isDraftOnlyReview) {
    const productionWorkItems = []
    for (const definition of productionHandoffDefinitions(id, ragContext)) {
      const workItem = await createAgentWorkItem({
        title: definition.title,
        objective: definition.objective,
        priority: definition.priority,
        status: 'assigned',
        ownerAgentKey: definition.ownerAgentKey,
        source: {
          type: 'social_content_approval',
          id,
          label: 'Social Content draft approval',
        },
        expectedFiles: [],
        metadata: definition.metadata,
        idempotencyKey: definition.productionLane === 'references'
          ? `social-content-reference-handoff:${id}`
          : `social-content-production-handoff:${id}:${definition.productionLane}`,
      })
      productionWorkItems.push({
        id: workItem.id,
        title: workItem.title,
        status: workItem.status,
        owner_agent_key: workItem.owner_agent_key,
        production_lane: definition.productionLane,
      })
    }

    return {
      item: updated,
      publish_triggered: false,
      publishes: [],
      calendar_linkage: calendarLinkage,
      reference_work_item: productionWorkItems.find((workItem) => workItem.production_lane === 'references') ?? null,
      production_work_items: productionWorkItems,
    }
  }

  const targetPlatforms: SocialPlatform[] = updated.target_platforms?.length
    ? updated.target_platforms
    : ['linkedin']

  const publishRows = targetPlatforms.map((platform: SocialPlatform) => ({
    content_id: id,
    platform,
    status: 'pending' as const,
  }))

  const { error: insertError } = await admin
    .from('social_content_publishes')
    .upsert(publishRows, { onConflict: 'content_id,platform', ignoreDuplicates: true })

  if (insertError) {
    console.error('Error creating publish records:', insertError)
  }

  const { data: publishes } = await admin
    .from('social_content_publishes')
    .select('*')
    .eq('content_id', id)

  return {
    item: updated,
    publish_triggered: false,
    publishes,
    calendar_linkage: calendarLinkage,
  }
}
