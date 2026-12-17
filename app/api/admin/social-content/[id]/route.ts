import { videoPlayback } from '@/lib/video-media-archive'
import { DARK_CASTLE_PRODUCTION_RECOVERY_QA_FIXTURE, DARK_CASTLE_SOCIAL_CONTENT_ID, DARK_CASTLE_VISUAL_QA_ID } from '@/lib/social-approved-visual-contract'
import { darkCastleProductionRecoveryQaFixture, darkCastleVisualQaFixture, darkCastleVisualQaFixtureEnabled, type DarkCastleVisualQaState } from '@/lib/social-dark-castle-visual-qa-fixture'
import { socialVisualBacklogQaFixture, socialVisualBacklogQaFixtureEnabled } from '@/lib/social-visual-backlog-qa-fixture'
import { SOCIAL_VISUAL_BACKLOG_QA_FIXTURE, SOCIAL_VISUAL_BACKLOG_QA_ID } from '@/lib/social-visual-contract-recovery'
import { hasSocialCopyReleaseEvidence, isCalendarSocialCopy, prepareSocialImageAttachment, prepareManualCopyUpdate, socialCopyVersion, withSocialCopyRevision } from '@/lib/social-copy-revision'
import { NextRequest, NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { extractMeetingTitle, extractMeetingSourceUrl } from '@/lib/social-content'
import { ACCELERATED_INSTAGRAM_ID, readInstagramEvidence } from '@/lib/accelerated-instagram-calendar'
import { getHeyGenConfigByType, getHeyGenDefaults } from '@/lib/heygen-config'
import {
  buildSocialVideoProductionProjection,
  getSocialVideoProductionState,
  type SocialVideoGenerationJobProjection,
} from '@/lib/social-video-production'
import {
  deriveSocialContentLifecycleProjection,
  isDurableCopyApprovedStatus,
  lifecyclePrerequisiteFailure,
  socialContentFinalCopyQualityFailure,
  validateSocialContentFinalCopyQuality,
} from '@/lib/social-content-lifecycle'
import {
  practitionerContentQualityFailure,
  validatePractitionerContentQuality,
} from '@/lib/social-practitioner-content'
import {
  isPractitionerContentQaFixtureId,
  practitionerContentQaFixture,
  type PractitionerContentQaScriptSize,
} from '@/lib/social-practitioner-content-qa-fixture'
import {
  isTopicSourceCoverageQaFixtureId,
  topicSourceCoverageQaFixture,
} from '@/lib/social-topic-source-coverage-qa-fixture'
import {
  deterministicVisualBindingQaFixture,
  isDeterministicVisualBindingQaFixtureId,
  parseDeterministicVisualQaState,
} from '@/lib/social-deterministic-visual-qa-fixture'
import {
  channelNativeVideoQaFixture,
  isChannelNativeVideoQaFixtureId,
} from '@/lib/social-channel-video-qa-fixture'
import {
  CHANNEL_EXPERIMENT_SOCIAL_DETAIL_FIXTURE,
  YOUTUBE_DESCRIPTION_COMPLETION_FIXTURE,
  YOUTUBE_DESCRIPTION_COMPLETION_QA_ID,
  channelExperimentSocialContentQaFixture,
  isChannelExperimentSocialContentId,
  youtubeDescriptionCompletionQaFixture,
} from '@/lib/social-channel-experiment-qa-fixture'
import {
  SOCIAL_CAMPAIGN_REVIEW_FIXTURE,
  SOCIAL_CAMPAIGN_REVIEW_IDS,
  getSocialCampaignReviewPacket,
  socialCampaignReviewQaFixture,
} from '@/lib/social-campaign-review-assets'
import {
  buildDeterministicVisualRecipePatch,
  DeterministicVisualRenderError,
  projectDeterministicVisualRender,
} from '@/lib/social-deterministic-visual'
import type { DeterministicVisualRecipeSelection } from '@/lib/social-deterministic-visual-recipe'
import {
  buildScheduleRecoveryProjection,
  createSupabaseSocialScheduleRecoveryRepository,
} from '@/lib/social-schedule-recovery'
import { historicalLinkedInFailureCandidate, isRetryableLinkedInFailure } from '@/lib/social-linkedin-failure-recovery'
import { readVerifiedSocialContentDecisionReceipt } from '@/lib/social-content-recorded-decision'
import { persistedChannelExperimentReviewForItem } from '@/lib/channel-experiment-review'
import { isDeepStrictEqual } from 'node:util'
import { calendarReviewBlocker, calendarReviewConflict } from '@/lib/social-calendar-review-gate'
import { isFacebookCalendarDraft, projectFacebookSourceProof } from '@/lib/social-facebook-source-proof'
import { projectSocialCalendarPreparation } from '@/lib/social-calendar-preparation'
import { isAcceleratedCampaignReviewItem } from '@/lib/social-accelerated-campaign-review'
import { hasApprovedAcceleratedVisualLifecycleEvidence, isAcceleratedActivationId, isAcceleratedCampaignRecordId } from '@/lib/accelerated-campaign-activation'
import { SOCIAL_LIFECYCLE_RECONCILIATION_QA_FIXTURE, SOCIAL_LIFECYCLE_RECONCILIATION_QA_ID, socialLifecycleReconciliationQaFixture } from '@/lib/social-lifecycle-reconciliation-qa-fixture'
import { INSTAGRAM_COPY_GATE_QA_FIXTURE, INSTAGRAM_COPY_GATE_QA_ID, instagramCopyGateQaFixture, type InstagramCopyGateQaState } from '@/lib/social-instagram-copy-gate-qa-fixture'
import {
  FACEBOOK_COMMENT_REFRESH_QA_FIXTURE,
  FACEBOOK_COMMENT_REFRESH_QA_ID,
  facebookCommentRefreshQaFixture,
} from '@/lib/social-comment-refresh-qa-fixture'

export const dynamic = 'force-dynamic'

function withDeterministicVisualProjection<T extends Record<string, unknown>>(item: T, storageAvailable = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)) {
  return {
    ...withSocialCopyRevision(item),
    deterministic_visual_render: projectDeterministicVisualRender({
      item: item as never,
      copyVersion: socialCopyVersion(item),
      storageAvailable,
      releaseLocked: hasSocialCopyReleaseEvidence(item),
    }),
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : []
}

function sectionGateApprovalTarget(bodyRagContext: unknown): 'visuals' | 'draft' | null {
  const reviews = asRecord(asRecord(bodyRagContext)?.section_gate_reviews)
  if (!reviews) return null
  const approvedKeys = ['visual_assets', 'asset_packet', 'privacy', 'linkedin_draft']
    .filter((key) => asString(asRecord(reviews[key])?.status) === 'approved')
  if (approvedKeys.includes('linkedin_draft')) return 'draft'
  return approvedKeys.length ? 'visuals' : null
}

const FINAL_COPY_FIELDS = new Set([
  'post_text',
  'cta_text',
  'voiceover_text',
  'youtube_title',
  'youtube_description',
])

function mapVideoGenerationJob(row: Record<string, unknown> | null): SocialVideoGenerationJobProjection | null {
  if (!row) return null
  return {
    id: asString(row.id),
    heygenVideoId: asString(row.heygen_video_id) || null,
    heygenStatus: asString(row.heygen_status) || null,
    videoUrl: asString(row.video_url) || null,
    videoShareUrl: asString(row.video_share_url) || null,
    thumbnailUrl: asString(row.thumbnail_url) || null,
    avatarId: asString(row.avatar_id) || null,
    voiceId: asString(row.voice_id) || null,
    brollAssetIds: asStringArray(row.broll_asset_ids),
    createdAt: asString(row.created_at) || null,
    updatedAt: asString(row.updated_at) || null,
  }
}

/**
 * GET /api/admin/social-content/[id]
 * Get a single social content item with its source meeting record
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    if (process.env.NODE_ENV !== 'production'
      && params.id === INSTAGRAM_COPY_GATE_QA_ID
      && request.nextUrl.searchParams.get('qa_fixture') === INSTAGRAM_COPY_GATE_QA_FIXTURE) {
      const requested = request.nextUrl.searchParams.get('qa_state')
      const state: InstagramCopyGateQaState = requested === 'date_blocked' || requested === 'visual_pending' || requested === 'eligible' ? requested : 'copy_ready'
      return NextResponse.json({ item: instagramCopyGateQaFixture(state), fixture: true, fixture_state: state })
    }
    if (process.env.NODE_ENV !== 'production'
      && params.id === FACEBOOK_COMMENT_REFRESH_QA_ID
      && request.nextUrl.searchParams.get('qa_fixture') === FACEBOOK_COMMENT_REFRESH_QA_FIXTURE) {
      const fixtureItem = facebookCommentRefreshQaFixture()
      return NextResponse.json({
        item: withDeterministicVisualProjection({ ...fixtureItem }),
        fixture: true,
        integration_note: 'Synthetic read-only Facebook destination review. No provider request or database write is connected.',
      })
    }
    if (process.env.NODE_ENV !== 'production'
      && params.id === SOCIAL_LIFECYCLE_RECONCILIATION_QA_ID
      && request.nextUrl.searchParams.get('qa_fixture') === SOCIAL_LIFECYCLE_RECONCILIATION_QA_FIXTURE) {
      return NextResponse.json({ item: socialLifecycleReconciliationQaFixture(), fixture: true,
        integration_note: 'Synthetic read-only lifecycle review. No production data or provider is connected.' })
    }
    if (params.id === SOCIAL_VISUAL_BACKLOG_QA_ID
      && request.nextUrl.searchParams.get('qa_fixture') === SOCIAL_VISUAL_BACKLOG_QA_FIXTURE
      && socialVisualBacklogQaFixtureEnabled()) {
      return NextResponse.json({
        item: socialVisualBacklogQaFixture(),
        fixture: true,
        fixture_state: 'missing',
        integration_note: 'Read-only local projection using placeholder copy. No database row, visual binding, provider, or external action is changed.',
      })
    }
    if (params.id === DARK_CASTLE_SOCIAL_CONTENT_ID
      && request.nextUrl.searchParams.get('qa_fixture') === DARK_CASTLE_PRODUCTION_RECOVERY_QA_FIXTURE
      && darkCastleVisualQaFixtureEnabled()) {
      return NextResponse.json({
        item: darkCastleProductionRecoveryQaFixture(),
        fixture: true,
        fixture_state: 'missing',
        integration_note: 'Read-only local projection of the production missing-contract state. No database record or provider is changed.',
      })
    }
    if (params.id === DARK_CASTLE_VISUAL_QA_ID && darkCastleVisualQaFixtureEnabled()) {
      const requested = request.nextUrl.searchParams.get('qa_state')
      const state: DarkCastleVisualQaState = requested === 'missing' || requested === 'stale' || requested === 'mismatch' ? requested : 'current'
      return NextResponse.json({
        item: darkCastleVisualQaFixture(state), fixture: true, fixture_state: state,
        integration_note: 'Read-only production-equivalent Dark Castle visual gate. No database record, provider, platform draft, upload, schedule, publication, or external send is changed.',
      })
    }
    if (isDeterministicVisualBindingQaFixtureId(params.id)) {
      const fixtureState = parseDeterministicVisualQaState(request.nextUrl.searchParams.get('qa_state'))
      return NextResponse.json({
        item: deterministicVisualBindingQaFixture(fixtureState),
        fixture: true,
        fixture_state: fixtureState,
        integration_note: 'Synthetic production-equivalent deterministic visual fixture. Its render action does not write shared storage, database records, provider drafts, schedules, publications, or external sends.',
      })
    }
    if (isTopicSourceCoverageQaFixtureId(params.id)) {
      const fixtureState = request.headers.get('x-portfolio-topic-coverage-state') === 'blocked'
        ? 'blocked'
        : 'ready'
      return NextResponse.json({
        item: topicSourceCoverageQaFixture(fixtureState),
        fixture: true,
        fixture_state: fixtureState,
        integration_note: 'Synthetic preview-only topic source coverage fixture. No shared row, provider call, upload, schedule, publication, or external send is represented.',
      })
    }
    if (isPractitionerContentQaFixtureId(params.id)) {
      const fixtureState = request.nextUrl.searchParams.get('qa_state') === 'blocked'
        || request.headers.get('x-portfolio-qa-state') === 'blocked'
        ? 'blocked'
        : 'ready'
      const requestedScriptSize = request.headers.get('x-portfolio-qa-script-size')
      const fixtureScriptSize: PractitionerContentQaScriptSize = requestedScriptSize === 'short'
        || requestedScriptSize === 'medium'
        || requestedScriptSize === 'over-cap'
        || requestedScriptSize === 'complete'
        ? requestedScriptSize
        : 'complete'
      return NextResponse.json({
        item: practitionerContentQaFixture(fixtureState, fixtureScriptSize),
        fixture: true,
        fixture_state: fixtureState,
        fixture_script_size: fixtureScriptSize,
        integration_note: 'Synthetic preview-only practitioner content fixture. No shared row, provider call, upload, schedule, or publication action is represented.',
      })
    }
    const { id } = params

    if (process.env.NODE_ENV !== 'production'
      && id === SOCIAL_CAMPAIGN_REVIEW_IDS.darkCastleLinkedIn
      && request.nextUrl.searchParams.get('qa_fixture') === 'linkedin_failure_recovery_v1') {
      const item = socialCampaignReviewQaFixture(id)
      const retryable = request.nextUrl.searchParams.get('qa_state') === 'retryable'
      item.status = 'scheduled'
      item.scheduled_for = '2026-10-30T20:30:00.000Z'
      item.publishes = [{ id: 'qa-publish-1', content_id: id, platform: 'linkedin', status: retryable ? 'failed' : 'pending',
        error_message: retryable ? 'LinkedIn image upload failed; approved media must not be dropped' : 'Scheduled publish did not complete.',
        platform_post_id: null, platform_post_url: null, published_at: null } as never]
      item.release_retry = retryable ? ['linkedin'] : []
      item.linkedin_failure_recovery = retryable ? null : { work_item_id: 'qa-recovery-1', publish_row_id: 'qa-publish-1',
        error: 'LinkedIn image upload failed; approved media must not be dropped', release_id: 'qa-release-1',
        approved_fingerprint: 'qa-fingerprint' }
      item.rag_context = { ...(asRecord(item.rag_context) ?? {}), platform_submission_gate: {
        status: retryable ? 'approved' : 'uncertain', approved_at: '2026-10-30T19:00:00.000Z',
        approved_by: 'qa-reviewer', platforms: ['linkedin'],
      }, qa_fixture: { kind: 'linkedin_failure_recovery', read_only: true,
        reason: 'Synthetic read-only recovery presentation. No production record or provider is connected.' } }
      return NextResponse.json({ item, fixture: true, fixture_state: retryable ? 'retryable' : 'blocked' })
    }

    if (
      process.env.NODE_ENV !== 'production'
      && request.nextUrl.searchParams.get('qa_fixture') === SOCIAL_CAMPAIGN_REVIEW_FIXTURE
      && getSocialCampaignReviewPacket(id)
    ) {
      const item = socialCampaignReviewQaFixture(id)
      if (request.nextUrl.searchParams.get('stage_review_state') === 'asset_packet') {
        item.status = 'approved'
        item.rag_context = {
          ...(asRecord(item.rag_context) ?? {}),
          current_gate: 'asset_packet',
          latest_internal_decision_receipt_id: 'qa-copy-decision-receipt',
          qa_fixture: {
            ...(asRecord(asRecord(item.rag_context)?.qa_fixture) ?? {}),
            reason: 'Read-only current-gate projection. Packet preparation is displayed but no shared record or external system is changed.',
          },
        }
      }
      return NextResponse.json({
        item,
        fixture: true,
        fixture_state: request.nextUrl.searchParams.get('stage_review_state') === 'asset_packet'
          ? 'asset_packet_review_missing'
          : 'repository_bound_review',
        integration_note: 'Development-only repository projection. It does not read or write production data, call providers, render or upload media, create platform drafts, schedule, publish, send externally, change credentials, or spend money.',
      })
    }

    if (
      process.env.NODE_ENV !== 'production'
      && request.nextUrl.searchParams.get('qa_fixture') === YOUTUBE_DESCRIPTION_COMPLETION_FIXTURE
      && id === YOUTUBE_DESCRIPTION_COMPLETION_QA_ID
    ) {
      return NextResponse.json({
        item: youtubeDescriptionCompletionQaFixture(id),
        fixture: true,
        fixture_state: 'youtube_description_evidence_ready',
        integration_note: 'Privacy-safe read-only projection of the repaired Jev YouTube description and its evidence gate. No production read or write, provider call, rendering, upload, platform draft, scheduling, publishing, or external send occurs.',
      })
    }

    if (
      process.env.NODE_ENV !== 'production'
      && request.nextUrl.searchParams.get('qa_fixture') === 'channel_native_video_v2'
      && isChannelNativeVideoQaFixtureId(id)
    ) {
      const videoPackageState = request.nextUrl.searchParams.get('video_package_state') === 'blocked' ? 'blocked' : 'ready'
      const packagingState = request.nextUrl.searchParams.get('packaging_state') === 'missing_thumbnail' ? 'missing_thumbnail' : 'bound'
      return NextResponse.json({
        item: channelNativeVideoQaFixture(id, videoPackageState, packagingState),
        fixture: true,
        fixture_state: packagingState === 'missing_thumbnail'
          ? 'repository_bound_review_missing_thumbnail'
          : videoPackageState === 'blocked' ? 'repository_bound_review_blocked' : 'repository_bound_review',
        integration_note: 'Development-only privacy-safe fixture. It does not read or write production data, call providers, upload media, create platform drafts, schedule, publish, send externally, change credentials, or spend money.',
      })
    }

    const authResult = await verifyAdmin(request)
    if (isAuthError(authResult)) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    if (
      request.nextUrl.searchParams.get('qa_fixture') === CHANNEL_EXPERIMENT_SOCIAL_DETAIL_FIXTURE
      && isChannelExperimentSocialContentId(id)
    ) {
      const item = channelExperimentSocialContentQaFixture(id)
      return NextResponse.json({
        item,
        fixture: true,
        fixture_state: item.platform === 'youtube' ? 'review_only_youtube_experiment' : 'review_only_linkedin_control',
        integration_note: `Privacy-safe read-only ${item.platform === 'youtube' ? 'YouTube experiment projection' : 'LinkedIn control projection'}. It does not read or write a production Social Content row, call providers, render or upload media, create platform drafts, schedule, publish, send externally, change credentials, or spend money.`,
      })
    }

    if (request.nextUrl.searchParams.get('qa_fixture') === 'channel_native_video_v2' && isChannelNativeVideoQaFixtureId(id)) {
      const videoPackageState = request.nextUrl.searchParams.get('video_package_state') === 'blocked' ? 'blocked' : 'ready'
      const packagingState = request.nextUrl.searchParams.get('packaging_state') === 'missing_thumbnail' ? 'missing_thumbnail' : 'bound'
      return NextResponse.json({
        item: channelNativeVideoQaFixture(id, videoPackageState, packagingState),
        fixture: true,
        fixture_state: packagingState === 'missing_thumbnail'
          ? 'repository_bound_review_missing_thumbnail'
          : videoPackageState === 'blocked' ? 'repository_bound_review_blocked' : 'repository_bound_review',
        integration_note: 'Explicit read-only Human-QA binding to the repository video packet. It does not write shared data, call providers, upload media, create platform drafts, schedule, publish, send externally, change credentials, or spend money.',
      })
    }

    const { data, error } = await supabaseAdmin
      .from('social_content_queue')
      .select('*')
      .eq('id', id)
      .single()

    if ((error || !data) && isChannelNativeVideoQaFixtureId(id)) {
      return NextResponse.json({
        item: channelNativeVideoQaFixture(id),
        fixture: true,
        fixture_state: 'repository_bound_review',
        integration_note: 'Production-equivalent read-only fallback for the approved repository video packet. It does not write shared data, call providers, upload media, create platform drafts, schedule, publish, send externally, change credentials, or spend money.',
      })
    }

    if (error || !data) {
      return NextResponse.json({ error: 'Content not found' }, { status: 404 })
    }

    const facebookSourceProof = isFacebookCalendarDraft(data)
      ? await projectFacebookSourceProof(supabaseAdmin, { queue: data, ownerId: authResult.user.id, now: new Date() })
      : null

    // Keep account configuration and release evidence on the server. The detail page
    // receives only a version-bound result for the three approved activation IDs.
    let acceleratedVisualLifecycle = null
    if (id === ACCELERATED_INSTAGRAM_ID && data.status === 'scheduled') {
      const evidence = await readInstagramEvidence(supabaseAdmin, data)
      acceleratedVisualLifecycle = {
        content_id: id,
        content_updated_at: data.updated_at,
        approved: !!evidence && hasApprovedAcceleratedVisualLifecycleEvidence(data, evidence.config, undefined, evidence),
      }
    } else if (isAcceleratedActivationId(id)) {
      const { data: config, error: configError } = await supabaseAdmin
        .from('social_content_config')
        .select('*')
        .eq('platform', data.platform)
        .maybeSingle()
      acceleratedVisualLifecycle = {
        content_id: id,
        content_updated_at: data.updated_at,
        approved: !configError && hasApprovedAcceleratedVisualLifecycleEvidence(data, config),
      }
    }

    if (persistedChannelExperimentReviewForItem(data)) {
      return NextResponse.json({
        item: data,
        fixture: false,
        fixture_state: 'persisted_review_only_youtube_experiment',
        integration_note: 'Persisted review-only YouTube experiment projection. It reads the authorized Social Content row but does not load provider configuration, write shared data, render or upload media, create a platform draft, schedule, publish, send externally, change credentials, or spend money.',
      })
    }

    const recordedInternalDecisionReceipt = await readVerifiedSocialContentDecisionReceipt(
      supabaseAdmin,
      data,
    )

    let meetingRecord = null
    if (data.meeting_record_id) {
      const { data: meeting } = await supabaseAdmin
        .from('meeting_records')
        .select('id, meeting_type, meeting_date, transcript, raw_notes, recording_url, structured_notes, key_decisions, attendees, duration_minutes')
        .eq('id', data.meeting_record_id)
        .single()
      if (meeting) {
        const notes = meeting.structured_notes as Record<string, unknown> | null
        meetingRecord = {
          ...meeting,
          meeting_title: extractMeetingTitle(meeting.raw_notes, notes),
          source_url: extractMeetingSourceUrl(meeting.raw_notes),
        }
      }
    }

    // Load per-platform publish records
    const { data: publishes } = await supabaseAdmin
      .from('social_content_publishes')
      .select('*')
      .eq('content_id', id)
      .order('created_at', { ascending: true })

    const { data: linkedCalendarItem, error: linkedCalendarError } = await supabaseAdmin
      .from('social_content_calendar_items')
      .select('id, social_content_id, authorization_status, due_status, scheduled_for, metadata, updated_at')
      .eq('social_content_id', id)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (linkedCalendarError) {
      console.error('Error loading Social Content calendar preparation projection:', linkedCalendarError)
    }
    const calendarPreparation = projectSocialCalendarPreparation(linkedCalendarItem, id)
    if (calendarPreparation?.state === 'ready') {
      const blocker = await calendarReviewBlocker(supabaseAdmin, id, { expectedVersion: data.updated_at, calendarId: calendarPreparation.calendar_item_id })
      if (blocker) {
        calendarPreparation.state = 'blocked'
        calendarPreparation.reused_existing_approved_packet = false
        calendarPreparation.campaign_review_metadata = { blocker }
      }
    }

    const recoveryRepository = createSupabaseSocialScheduleRecoveryRepository(supabaseAdmin)
    const recoveryItems = await recoveryRepository.readRecoveryItems(id)
    const scheduleRecovery = buildScheduleRecoveryProjection(recoveryItems, id)

    const [defaults, avatars, voices] = await Promise.all([
      getHeyGenDefaults(),
      getHeyGenConfigByType('avatar'),
      getHeyGenConfigByType('voice'),
    ])
    const socialVideoState = getSocialVideoProductionState(data.rag_context)
    let socialVideoJob: SocialVideoGenerationJobProjection | null = null
    if (socialVideoState?.video_generation_job_id) {
      const { data: job } = await supabaseAdmin
        .from('video_generation_jobs')
        .select('id, heygen_video_id, heygen_status, video_url, video_share_url, thumbnail_url, avatar_id, voice_id, broll_asset_ids, created_at, updated_at')
        .eq('id', socialVideoState.video_generation_job_id)
        .maybeSingle()
      const playback = job?.video_url ? await videoPlayback(supabaseAdmin, job.video_url) : null
      socialVideoJob = mapVideoGenerationJob(job ? { ...job, video_url: playback?.playback_url || null } : null)
    }
    const mediaPlayback = data.video_url ? await videoPlayback(supabaseAdmin, data.video_url) : null
    const socialVideoProduction = buildSocialVideoProductionProjection({
      item: { ...data, video_url: mediaPlayback?.playback_url || null },
      defaults,
      favoriteAvatars: avatars.filter((asset) => asset.is_favorite),
      favoriteVoices: voices.filter((asset) => asset.is_favorite),
      job: socialVideoJob,
    })

    return NextResponse.json({
      accelerated_visual_lifecycle: acceleratedVisualLifecycle,
      item: {
        ...withDeterministicVisualProjection(data),
        video_playback_url: mediaPlayback?.playback_url || null,
        video_media_blocker: mediaPlayback?.media_blocker || null,
        meeting_record: meetingRecord,
        publishes: publishes || [],
        release_retry: isRetryableLinkedInFailure(data, publishes || []) ? ['linkedin'] : [],
        linkedin_failure_recovery: historicalLinkedInFailureCandidate(data, publishes || [], recoveryItems as unknown as Record<string, unknown>[]),
        social_video_production: socialVideoProduction,
        schedule_recovery: scheduleRecovery,
        recorded_internal_decision_receipt: recordedInternalDecisionReceipt,
        calendar_preparation: calendarPreparation,
        ...(facebookSourceProof ? { facebook_source_proof: facebookSourceProof } : {}),
      },
    })
  } catch (error) {
    console.error('Error in GET /api/admin/social-content/[id]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * PUT /api/admin/social-content/[id]
 * Update a social content item (edit text, change status, add notes)
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    if (isDeterministicVisualBindingQaFixtureId(params.id)) {
      const body = await request.json()
      const recipe = asRecord(body.visual_recipe) as unknown as DeterministicVisualRecipeSelection | null
      if (recipe) {
        try {
          const current = deterministicVisualBindingQaFixture(parseDeterministicVisualQaState(asString(body.qa_state)))
          const recipePatch = buildDeterministicVisualRecipePatch({ item: current, selection: recipe })
          const prepared = prepareManualCopyUpdate({
            current: current as never,
            patch: recipePatch,
            expectedVersion: body.expected_copy_version,
            actor: 'synthetic-reviewer',
            now: '2026-10-11T12:00:00.000Z',
          })
          const item = withDeterministicVisualProjection({ ...current, ...prepared }, true)
          return NextResponse.json({
            item,
            fixture: true,
            message: 'Synthetic deterministic recipe rebuilt. No shared storage, database, provider, draft, schedule, publication, or external send was used.',
          })
        } catch (error) {
          const renderError = error instanceof DeterministicVisualRenderError ? error : null
          return NextResponse.json({
            error: error instanceof Error ? error.message : 'Visual recipe rebuild blocked.',
            code: renderError?.code,
            recovery_action: renderError?.recoveryAction,
            fixture: true,
            blocked: true,
          }, { status: renderError?.status ?? 409 })
        }
      }

      const requestedRag = asRecord(body.rag_context)
      const requestedReviews = asRecord(requestedRag?.section_gate_reviews)
      const requestedVisualReview = asRecord(requestedReviews?.visual_assets)
      const decision = asString(requestedVisualReview?.status)
      const note = asString(requestedVisualReview?.note)
      if ((decision === 'approved' || decision === 'rejected') && (decision === 'approved' || note)) {
        const qaRecipe = asRecord(body.qa_visual_recipe) as unknown as DeterministicVisualRecipeSelection | null
        const current = deterministicVisualBindingQaFixture('current', qaRecipe ?? undefined)
        const currentRag = asRecord(current.rag_context) ?? {}
        const item = {
          ...current,
          rag_context: {
            ...currentRag,
            section_gate_reviews: {
              visual_assets: {
                status: decision,
                decided_at: asString(requestedVisualReview?.decided_at) || '2026-10-11T12:05:00.000Z',
                decided_by: 'synthetic-reviewer',
                note: note || null,
                repair_status: decision === 'rejected' ? 'requested' : null,
                repair_requested_at: decision === 'rejected'
                  ? asString(requestedVisualReview?.repair_requested_at) || '2026-10-11T12:05:00.000Z'
                  : null,
              },
            },
          },
        }
        return NextResponse.json({
          item,
          fixture: true,
          persisted: false,
          message: decision === 'approved'
            ? 'Synthetic visual approval simulated for this browser session only.'
            : 'Synthetic visual rejection simulated for this browser session only.',
        })
      }

      return NextResponse.json({
        error: 'Synthetic preview fixture accepts only a visual recipe rebuild or a non-persistent visual decision.',
        fixture: true,
        blocked: true,
      }, { status: 409 })
    }
    if (isPractitionerContentQaFixtureId(params.id) || isTopicSourceCoverageQaFixtureId(params.id)) {
      return NextResponse.json({
        error: 'Synthetic preview fixture is read-only.',
        fixture: true,
        blocked: true,
      }, { status: 409 })
    }
    const authResult = await verifyAdmin(request)
    if (isAuthError(authResult)) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    const { id } = params
    const body = await request.json()
    const visualRecipe = asRecord(body.visual_recipe) as unknown as DeterministicVisualRecipeSelection | null
    if (visualRecipe && ('rag_context' in body || 'framework_visual_type' in body)) {
      return NextResponse.json({ error: 'Save a visual recipe separately from raw visual fields.' }, { status: 400 })
    }

    const allowedFields = [
      'post_text', 'cta_text', 'cta_url', 'hashtags',
      'image_prompt', 'voiceover_text', 'platform',
      'status', 'scheduled_for', 'admin_notes',
      'rag_context',
      'framework_visual_type', 'target_platforms',
      'video_generation_method', 'youtube_title', 'youtube_description',
    ]

    const sanitized: Record<string, unknown> = {}
    for (const key of allowedFields) {
      if (key in body) sanitized[key] = body[key]
    }

    if (sanitized.status === 'approved' || sanitized.status === 'rejected') {
      sanitized.reviewed_by = authResult.user.id
    }

    if (Object.keys(sanitized).length === 0 && body.attach_existing_image !== true && !visualRecipe) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 })
    }

    if (body.attach_existing_image === true && Object.keys(sanitized).length) return NextResponse.json({error:'Attach the image separately from copy or approval changes.'},{status:400})
    const updatesFinalCopy = Object.keys(sanitized).some((key) => FINAL_COPY_FIELDS.has(key))
    let lifecycleTarget: 'copy' | 'visuals' | 'draft' | null = sanitized.status === 'approved'
      ? 'copy'
      : sectionGateApprovalTarget(sanitized.rag_context)

    let currentForUpdate: Record<string, unknown> | null = null
    {
      const { data: currentItem, error: currentError } = await supabaseAdmin
        .from('social_content_queue')
        .select('*, publishes:social_content_publishes(*)')
        .eq('id', id)
        .single()

      if (currentError || !currentItem) {
        return NextResponse.json({ error: 'Content not found' }, { status: 404 })
      }

      if (persistedChannelExperimentReviewForItem(currentItem)) {
        return NextResponse.json({
          error: 'This channel-native YouTube experiment is review-only.',
          blocked: true,
          persisted: false,
        }, { status: 409 })
      }

      if (isAcceleratedCampaignRecordId(id) || isAcceleratedCampaignReviewItem(currentItem)) {
        return NextResponse.json({
          error: 'Accelerated campaign drafts are review-only here. Changes and external actions require their separate campaign gates.',
          blocked: true,
          persisted: false,
        }, { status: 409 })
      }

      if (body.attach_existing_image === true && !isCalendarSocialCopy(currentItem)) return NextResponse.json({error:'Existing-image attachment requires a calendar draft.'},{status:400})
      currentForUpdate = currentItem
      {
        if (typeof currentItem.updated_at !== 'string') return NextResponse.json({ error: 'Current copy version is unavailable. Reload before saving.' }, { status: 409 })
        try {
          if (visualRecipe) {
            Object.assign(sanitized, buildDeterministicVisualRecipePatch({ item: currentItem, selection: visualRecipe }))
          }
          const prepared = body.attach_existing_image === true
            ? prepareSocialImageAttachment({current:currentItem,url:body.image_url,sourceNote:body.image_source_note,expectedVersion:body.expected_copy_version,actor:authResult.user.id,now:new Date().toISOString(),storageOrigin:process.env.NEXT_PUBLIC_SUPABASE_URL || ''})
            : prepareManualCopyUpdate({ current: currentItem, patch: sanitized, expectedVersion: body.expected_copy_version, actor: authResult.user.id, now: new Date().toISOString() })
          Object.assign(sanitized, prepared)
          lifecycleTarget = sanitized.status === 'approved' ? 'copy' : sectionGateApprovalTarget(sanitized.rag_context)
        } catch (error) {
          return NextResponse.json({ error: error instanceof Error ? error.message : 'Copy revision blocked' }, { status: 409 })
        }
      }
      const candidateItem = {
        ...currentItem,
        ...sanitized,
      }
      if (sanitized.status === 'approved' || (updatesFinalCopy && isDurableCopyApprovedStatus(candidateItem.status))) {
        const copyQualityFailure = socialContentFinalCopyQualityFailure(
          validateSocialContentFinalCopyQuality(candidateItem),
        )
        if (copyQualityFailure) {
          return NextResponse.json(copyQualityFailure, { status: 409 })
        }
        const practitionerFailure = practitionerContentQualityFailure(
          validatePractitionerContentQuality(candidateItem),
        )
        if (practitionerFailure) {
          return NextResponse.json(practitionerFailure, { status: 409 })
        }
      }

      const projection = deriveSocialContentLifecycleProjection({
        item: candidateItem,
      })
      if (lifecycleTarget) {
        const failure = lifecyclePrerequisiteFailure(projection, lifecycleTarget)
        if (failure) {
          return NextResponse.json(failure, { status: 409 })
        }
      }
    }

    const incomingContext = asRecord(sanitized.rag_context)
    const existingContext = asRecord(currentForUpdate?.rag_context)
    const promotesReview = ['pass_to_human', 'human_review_ready', 'mobile_decision_review', 'platform_submission_gate']
      .some(key => incomingContext?.[key] != null && !isDeepStrictEqual(incomingContext[key], existingContext?.[key])
        && (incomingContext[key] === true || key === 'mobile_decision_review' || asRecord(incomingContext[key])?.status === 'approved'))
      || Object.values(asRecord(incomingContext?.section_gate_reviews) ?? {}).some(value => asRecord(value)?.status === 'approved')
    if (lifecycleTarget || promotesReview || ['scheduled', 'publishing', 'published'].includes(String(sanitized.status))
      || sanitized.scheduled_for != null || (updatesFinalCopy && isDurableCopyApprovedStatus(currentForUpdate?.status))) {
      const conflict = await calendarReviewConflict(supabaseAdmin, id, { expectedVersion: currentForUpdate?.updated_at, candidate: sanitized })
      if (conflict) return conflict
    }

    // A save with no changes must not consume a reviewed queue version.
    if (currentForUpdate && isCalendarSocialCopy(currentForUpdate)
      && Object.entries(sanitized).every(([key, value]) => key === 'updated_at' || isDeepStrictEqual(currentForUpdate?.[key], value))) {
      return NextResponse.json({ item: withDeterministicVisualProjection(currentForUpdate) })
    }
    let update = supabaseAdmin.from('social_content_queue').update(sanitized).eq('id', id)
    if (currentForUpdate) {
      update = update.eq('updated_at', currentForUpdate.updated_at)
    }
    const { data, error } = await update.select('*').single()
    if (error?.code === 'PGRST116' && currentForUpdate) {
      return NextResponse.json({ error: 'Copy changed during this update. Reload before retrying.' }, { status: 409 })
    }

    if (error) {
      console.error('Error updating social content:', error)
      return NextResponse.json({ error: 'Failed to update content' }, { status: 500 })
    }

    return NextResponse.json({ item: withDeterministicVisualProjection(data) })
  } catch (error) {
    console.error('Error in PUT /api/admin/social-content/[id]:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
