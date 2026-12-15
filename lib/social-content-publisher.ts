import { hasCurrentSocialReleaseApproval, hasIntactSocialReleaseReceipts, socialReleaseFingerprint } from '@/lib/social-release-evidence'
import { hasAmbiguousPublishRowsForRelease, isRetryableLinkedInFailure } from '@/lib/social-linkedin-failure-recovery'
import { ACCELERATED_INSTAGRAM_ID, readInstagramEvidence } from '@/lib/accelerated-instagram-calendar'
import { randomUUID } from 'node:crypto'
import { confirmedSocialPlatforms, hasAmbiguousSocialPublishRows, isSocialReleaseLocked, nextSocialReleaseVersion, socialReleaseGate } from '@/lib/social-release-safety'
import { historicalResolution } from '@/lib/instagram-historical-recovery'
import { publishToFacebook } from '@/lib/publishing/facebook'
import {
  confirmedImageFailure, failureDigest, instagramDestination, instagramImageAccount, noPost, sameEvidence,
  singleInstagramImage, type ImageAttempt,
} from '@/lib/instagram-image-release'
import { publishToInstagram } from '@/lib/publishing/instagram'
import { isStandardInstagramCarousel, verifyInstagramRelease } from '@/lib/instagram-carousel-release'
import { publishToLinkedIn } from '@/lib/publishing/linkedin'
import { publishToTikTok } from '@/lib/publishing/tiktok'
import { publishToX } from '@/lib/publishing/x'
import { publishToYouTube } from '@/lib/publishing/youtube'
import type { SocialPlatform } from '@/lib/social-content'
import { syncCampaignCalendarForSocialContent } from '@/lib/social-content-calendar-linkage'
import { buildPlatformOrchestrationPlan, isPlatformSubmissionGateApproved } from '@/lib/social-platform-orchestration'
import { getProductionAssets, getVideoRedactionGate } from '@/lib/social-production-assets'
import { ACCELERATED_ACTIVATION_ITEMS, ACCELERATED_ACTIVATION_SCOPE, ACCELERATED_EXCLUDED_X_ID, acceleratedCopyHash, approvedRasterHashes, approvedRasterUrls, configuredAmaduTownAccount, hasApprovedAcceleratedVisualLifecycleEvidence, hasExactAcceleratedRasterBinding, isAcceleratedActivationId, matchesApprovedAcceleratedInstant, verifiedZeroFeePath } from '@/lib/accelerated-campaign-activation'
import {
  deriveSocialContentLifecycleProjection,
  lifecyclePrerequisiteFailure,
} from '@/lib/social-content-lifecycle'

type AdminClient = {
  from: (table: string) => unknown
}

type PublishRecord = Record<string, unknown>
type PlatformPublishResult = {
  platform: SocialPlatform | 'unknown'
  result: {
    success?: boolean
    status?: string
    error?: string
    noPostAttempted?: boolean
  }
}

function asQuery(value: unknown): any {
  return value
}

function asPlatform(value: unknown): SocialPlatform | null {
  return typeof value === 'string' && ['linkedin', 'youtube', 'instagram', 'facebook', 'tiktok', 'x'].includes(value)
    ? value as SocialPlatform
    : null
}

function asPlatformList(values: unknown[]): SocialPlatform[] {
  return values.map(asPlatform).filter((platform): platform is SocialPlatform => Boolean(platform))
}

export type PublishSocialContentResult = {
  status: number
  body: Record<string, unknown>
}

export async function publishSocialContentItem(input: {
  admin: AdminClient
  id: string
  targetPlatforms?: SocialPlatform[]
  expectedUpdatedAt?: string
}): Promise<PublishSocialContentResult> {
  const { admin, id, targetPlatforms } = input

  const { data: item, error: fetchError } = await asQuery(admin.from('social_content_queue'))
    .select('*')
    .eq('id', id)
    .single()

  if (fetchError || !item) {
    return { status: 404, body: { error: 'Content not found' } }
  }
  if (id === ACCELERATED_EXCLUDED_X_ID) {
    return { status: 409, body: { error: 'The Accelerated X record is excluded from activation and publishing.' } }
  }

  const instagramEvidence = id === ACCELERATED_INSTAGRAM_ID && item.id === id && item.status === 'scheduled'
    ? await readInstagramEvidence(admin, item) : null
  if (id === ACCELERATED_INSTAGRAM_ID) {
    if ((targetPlatforms && (targetPlatforms.length !== 1 || targetPlatforms[0] !== 'instagram'))
      || !instagramEvidence || !hasApprovedAcceleratedVisualLifecycleEvidence(item, instagramEvidence.config, undefined, instagramEvidence)) {
      return { status: 409, body: { error: 'Instagram calendar, approval or pending receipt is missing or changed.' } }
    }
    if (Date.now() < Date.parse(item.scheduled_for)) {
      return { status: 409, body: { error: 'Accelerated campaign publication is not due yet.' } }
    }
  } else if (isAcceleratedActivationId(id)) {
    const activation = item.rag_context?.accelerated_campaign_activation
    const expected = ACCELERATED_ACTIVATION_ITEMS[id]
    if (expected.channel !== 'linkedin' || !activation || activation.scope !== ACCELERATED_ACTIVATION_SCOPE
      || activation.copy_sha256 !== acceleratedCopyHash(item) || activation.copy_sha256 !== expected.copyHash
      || !matchesApprovedAcceleratedInstant(activation.scheduled_for, expected.scheduledFor)
      || !matchesApprovedAcceleratedInstant(item.scheduled_for, expected.scheduledFor)
      || activation.calendar_item_id !== expected.calendarId || item.platform !== expected.channel
      || !hasExactAcceleratedRasterBinding(item, expected.assetCount)
      || JSON.stringify(activation.asset_urls) !== JSON.stringify(approvedRasterUrls(expected.assetCount))
      || JSON.stringify(activation.asset_sha256) !== JSON.stringify(approvedRasterHashes(expected.assetCount))
      || activation.no_spend !== true || activation.fee_usd !== 0
      || process.env.ACCELERATED_THREE_RECORD_ACTIVATION_ENABLED !== 'true') {
      return { status: 409, body: { error: 'Accelerated campaign release binding is missing or changed.' } }
    }
    if (Date.now() < Date.parse(expected.scheduledFor)) {
      return { status: 409, body: { error: 'Accelerated campaign publication is not due yet.' } }
    }
  }

  if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== item.updated_at) {
    return { status: 409, body: { error: 'Content changed since confirmation. Refresh and review before submitting.' } }
  }

  if (item.status !== 'approved' && item.status !== 'scheduled') {
    return { status: 400, body: { error: 'Content must be approved before publishing' } }
  }

  if (isSocialReleaseLocked(item.rag_context) && socialReleaseGate(item.rag_context).status !== 'approved') {
    return { status: 409, body: { error: 'Release is already submitting or requires reconciliation. No retry was dispatched.' } }
  }

  const redactionGate = getVideoRedactionGate(getProductionAssets(item.rag_context))
  if (!redactionGate.ready) {
    return {
      status: 409,
      body: {
        error: redactionGate.message || 'Video privacy review required before publishing',
        unresolved_redaction_items: redactionGate.unresolvedItems.length,
      },
    }
  }

  const { data: publishes, error: publishesError } = instagramEvidence
    ? { data: instagramEvidence.publishes, error: null }
    : await asQuery(admin.from('social_content_publishes')).select('*').eq('content_id', id)

  if (publishesError || !publishes?.length) {
    return { status: 400, body: { error: 'No publish records found - approve the content first' } }
  }

  const gate = socialReleaseGate(item.rag_context)
  const imageRetry = gate.instagram_failures != null && gate.status === 'approved' && confirmedImageFailure(item, publishes)
  if (imageRetry && (input.expectedUpdatedAt !== item.updated_at || !sameEvidence(targetPlatforms, ['instagram']))) {
    return { status: 409, body: { error: 'An Instagram retry requires separate manual submission of the reviewed version.' } }
  }
  if (!imageRetry && (gate.instagram_failures != null || hasAmbiguousPublishRowsForRelease(item, publishes))) {
    return { status: 409, body: { error: 'Existing provider dispatch requires reconciliation before another release.', reconciliation_required: true } }
  }

  if ((Object.keys(confirmedSocialPlatforms(item.rag_context)).length || publishes.some((row: PublishRecord) => row.status === 'published'))
    && !hasIntactSocialReleaseReceipts(item, publishes)) {
    return { status: 409, body: { error: 'Reviewed content or confirmed receipts changed. Reconciliation required.', reconciliation_required: true } }
  }
  const safeLinkedInRetry = isRetryableLinkedInFailure(item, publishes)
  if (targetPlatforms?.some(platform => !publishes.some((row: PublishRecord) => row.platform === platform
    && (row.status === 'pending' || (imageRetry && platform === 'instagram') || (safeLinkedInRetry && platform === 'linkedin' && row.status === 'failed'))))) {
    return { status: 409, body: { error: 'Select only unsubmitted pending targets. Published targets cannot be repeated.' } }
  }

  // The three scheduled campaign rows carry a complete raster activation receipt
  // instead of the legacy Amina section flags. Verify the live account before
  // projecting that receipt as Visuals approval.
  const acceleratedConfigs = instagramEvidence
    ? { data: [instagramEvidence.config], error: null }
    : isAcceleratedActivationId(id) ? await asQuery(admin.from('social_content_config')).select('*') : null
  if (acceleratedConfigs?.error) {
    return { status: 409, body: { error: 'Accelerated campaign account could not be verified.' } }
  }
  const acceleratedAccountConfig = acceleratedConfigs?.data?.find(
    (row: Record<string, any>) => row.platform === ACCELERATED_ACTIVATION_ITEMS[id as keyof typeof ACCELERATED_ACTIVATION_ITEMS]?.channel,
  ) ?? null
  const acceleratedVisualEvidenceApproved = !!instagramEvidence || (isAcceleratedActivationId(id)
    && hasApprovedAcceleratedVisualLifecycleEvidence(item, acceleratedAccountConfig, acceleratedCopyHash(item)))
  const lifecycleFailure = lifecyclePrerequisiteFailure(
    deriveSocialContentLifecycleProjection({
      item: {
        ...item,
        publishes,
      },
      acceleratedVisualEvidenceApproved,
    }),
    'submit',
  )
  if (lifecycleFailure) {
    return { status: 409, body: lifecycleFailure }
  }

  let pendingPublishes = publishes.filter((publish: PublishRecord) => (
    publish.status === 'pending' || publish.status === 'failed'
  ))

  if (targetPlatforms?.length) {
    pendingPublishes = pendingPublishes.filter((publish: PublishRecord) => (
      targetPlatforms.includes(publish.platform as SocialPlatform)
    ))
  }

  if (!pendingPublishes.length) {
    return {
      status: 200,
      body: {
        message: 'No pending platforms to publish',
        results: publishes.map((publish: PublishRecord) => ({
          platform: publish.platform,
          status: publish.status,
          skipped: true,
        })),
      },
    }
  }

  const publishPlatforms = asPlatformList(pendingPublishes.map((publish: PublishRecord) => publish.platform))
  const carousel = isStandardInstagramCarousel(item, publishPlatforms)
    ? await verifyInstagramRelease(admin, item, publishPlatforms, 'release') : null
  if (isStandardInstagramCarousel(item, publishPlatforms) && (!carousel
    || carousel.accountId !== item.rag_context.platform_submission_gate.instagram_account_id
    || input.expectedUpdatedAt !== item.updated_at)) {
    return { status: 409, body: { error: 'Verify the exact Instagram version, decision receipts, calendar, destination and media before release.' } }
  }
  const { data: platformConfigs } = acceleratedConfigs ?? await asQuery(admin.from('social_content_config')).select('*')
  if (isAcceleratedActivationId(id)) {
    const expected = ACCELERATED_ACTIVATION_ITEMS[id]
    const config = (platformConfigs ?? []).find((row: Record<string, any>) => row.platform === expected.channel)
    if (!configuredAmaduTownAccount(config, expected.channel) || !verifiedZeroFeePath(config)) {
      return { status: 409, body: { error: 'Accelerated campaign account or $0 release path is no longer verified.' } }
    }
  }

  const platformSubmissionPlan = buildPlatformOrchestrationPlan({
    item: item as never,
    targetPlatforms: publishPlatforms,
    publishRecords: publishes as never,
    platformConfigs: platformConfigs ?? [],
    copyApproved: true,
    productionReady: true,
    redactionReady: true,
    draftHandoffReady: true,
    finalSubmissionGateReady: isPlatformSubmissionGateApproved(item.rag_context, publishPlatforms),
  })
  const blockedStages = platformSubmissionPlan.platforms
    .map((platformPlan) => {
      const blockedStage = platformPlan.stages.find((stage) => stage.state === 'blocked')
      return blockedStage ? `${platformPlan.label}: ${blockedStage.detail}` : null
    })
    .filter((blocker): blocker is string => Boolean(blocker))
  const unavailablePlatforms = platformSubmissionPlan.platforms.filter((platformPlan) => {
    const automaticStage = platformPlan.stages.find((stage) => stage.key === 'automatic_submission')
    return automaticStage?.state !== 'available'
  })

  if (blockedStages.length || unavailablePlatforms.length) {
    return {
      status: 409,
      body: {
        error: 'Platform submission requires final approval and connected platform configuration.',
        blockers: blockedStages.length
          ? blockedStages
          : unavailablePlatforms.map((platformPlan) => `${platformPlan.label}: ${platformPlan.nextAction}`),
        platform_submission_orchestration: platformSubmissionPlan,
      },
    }
  }

  if (isAcceleratedActivationId(id)
    ? !acceleratedVisualEvidenceApproved
    : !hasCurrentSocialReleaseApproval(item)) {
    return { status: 409, body: { error: 'Final platform approval does not match the current content version. Reload and approve the release.' } }
  }
  const image = singleInstagramImage(item, publishPlatforms)
  const imageAccount = image ? instagramImageAccount(platformConfigs) : null
  const imageRows = pendingPublishes.filter((r: PublishRecord) => r.platform === 'instagram')
  if (image && (!imageAccount || imageAccount.id !== gate.instagram_account_id || gate.instagram_destination !== instagramDestination
    || gate.instagram_image || gate.instagram_image_failure || gate.instagram_reconciliation || gate.reconciliation_required
    || gate.instagram_image_post_id != null || gate.instagram_image_status != null || !noPost(gate)
    || (!Object.keys(confirmedSocialPlatforms(item.rag_context)).length && (gate.release_id || gate.claimed_at || gate.release_platforms))
    || gate.submit_after_approval !== false || !gate.approved_by || !gate.approved_at || !gate.approved_version
    || !noPost(item) || imageRows.length !== 1 || !imageRows[0].id || !imageRows[0].updated_at
    || (!imageRetry && imageRows[0].error_message != null))) {
    return { status: 409, body: { error: 'Verify the approved Instagram destination and publish receipt before release.' } }
  }
  if (imageRetry?.status === 'TERMINAL_NON_DELIVERY'
    && (!imageAccount || !await historicalResolution(admin, item, publishes, imageAccount.id, imageRetry, 'dispatch'))) {
    return { status: 409, body: { error: 'Instagram historical evidence or duplicate checks changed. No submission started.' } }
  }
  const releaseId = randomUUID()
  const claimedVersion = nextSocialReleaseVersion(item.updated_at)
  const claimedContext = {
    ...item.rag_context,
    platform_submission_gate: { ...socialReleaseGate(item.rag_context), status: 'submitting',
      release_id: releaseId, claimed_at: claimedVersion, release_platforms: publishPlatforms,
      deterministic_failure: null },
  }
  const { data: claimed, error: claimError } = await asQuery(admin.from('social_content_queue'))
    .update({ rag_context: claimedContext, updated_at: claimedVersion })
    .eq('id', id).eq('updated_at', item.updated_at).eq('status', item.status)
    .select('*').maybeSingle()
  if (claimError || !claimed) {
    return { status: 409, body: { error: 'Release claim was not confirmed. Reload before taking another action.', reconciliation_required: true } }
  }

  const ownedVersion = claimed.updated_at
  if (typeof ownedVersion !== 'string') {
    return { status: 409, body: { error: 'Release version unconfirmed. Reconciliation required.', reconciliation_required: true } }
  }

  if (id === ACCELERATED_INSTAGRAM_ID) {
    const [latest, readback] = await Promise.all([
      readInstagramEvidence(admin, claimed),
      asQuery(admin.from('social_content_queue')).select('*').eq('id', id).single(),
    ])
    const current = readback.data
    if (!latest || readback.error || !current || current.id !== id
      || socialReleaseFingerprint({ claimed }) !== socialReleaseFingerprint({ claimed: current })
      || current.rag_context?.platform_submission_gate?.claimed_at !== claimedVersion
      || current.rag_context?.platform_submission_gate?.approved_fingerprint !== item.rag_context.platform_submission_gate.approved_fingerprint
      || !hasApprovedAcceleratedVisualLifecycleEvidence(current, latest.config, undefined, latest, { releaseId, queueVersion: ownedVersion })) {
      return { status: 409, body: { error: 'Instagram release changed at claim. Reconcile before retrying.', reconciliation_required: true } }
    }
  }

  if (carousel) {
    const readback = await asQuery(admin.from('social_content_queue')).select('*').eq('id', id).single()
    const current = readback.data
    if (readback.error || !current || current.updated_at !== ownedVersion
      || current.rag_context?.platform_submission_gate?.release_id !== releaseId
      || socialReleaseFingerprint({ claimed: current }) !== socialReleaseFingerprint({ claimed: { ...item, rag_context: claimedContext, updated_at: ownedVersion } })
      || (await verifyInstagramRelease(admin, current, publishPlatforms, 'claimed'))?.accountId !== carousel.accountId) {
      return { status: 409, body: { error: 'Instagram evidence changed at claim. Reconcile before retrying.', reconciliation_required: true } }
    }
  }
  if (image && !sameEvidence(claimed, { ...item, rag_context: claimedContext, updated_at: ownedVersion })) {
    return { status: 409, body: { error: 'Instagram claim changed. Reconcile the release.', reconciliation_required: true } }
  }
  const imageAttempt: ImageAttempt | undefined = image ? { claimed, receipt: imageRows[0] } : undefined
  const results = await Promise.allSettled(
    pendingPublishes.map(async (publish: PublishRecord): Promise<PlatformPublishResult> => {
      const platform = publish.platform as SocialPlatform
      const payload = {
        contentId: id,
        postText: item.post_text,
        companionPostText: item.companion_post_text,
        ctaText: item.cta_text,
        ctaUrl: item.cta_url,
        hashtags: item.hashtags,
        imageUrl: item.image_url,
        videoUrl: item.video_url,
        carouselSlideUrls: item.carousel_slide_urls,
        youtubeTitle: item.youtube_title,
        youtubeDescription: item.youtube_description,
        ragContext: item.rag_context,
      }

      switch (platform) {
        case 'linkedin':
          return { platform, result: await publishToLinkedIn({ ...payload, releaseClaimId: releaseId } as never) }
        case 'youtube':
          return { platform, result: await publishToYouTube(payload as never) }
        case 'instagram':
          return { platform, result: await publishToInstagram({
            ...payload, releaseClaimId: releaseId, carouselSlides: carousel ? item.carousel_slides : undefined, carouselSlideAltTexts: carousel?.pack.ordered_slides.map(s => s.alt_text),
            carouselAssetHashes: carousel?.pack.binding.asset_sha256s, carouselReview: carousel?.pack, instagramAccountId: carousel?.accountId ?? imageAccount?.id, imageAttempt,
          }) }
        case 'facebook':
          return { platform, result: await publishToFacebook(payload as never) }
        case 'tiktok':
          return { platform, result: await publishToTikTok(payload as never) }
        case 'x':
          return { platform, result: await publishToX(payload as never) }
        default:
          await asQuery(admin.from('social_content_publishes'))
            .update({ status: 'skipped', error_message: `${platform} publishing not yet implemented` })
            .eq('content_id', id)
            .eq('platform', platform)
          return {
            platform,
            result: { success: false, error: `${platform} publishing not yet implemented` },
          }
      }
    }),
  )

  const platformResults = results.map((result): PlatformPublishResult => {
    if (result.status === 'fulfilled') return result.value
    return { platform: 'unknown', result: { success: false, error: result.reason?.message || 'Unknown error' } }
  })
  // A failed or empty provider result cannot prove that no external effect occurred.
  // Retain a queue-wide reconciliation lock even when an adapter marked its row failed.
  const allConfirmed = platformResults.length === pendingPublishes.length && platformResults.every(result =>
    result.result?.success === true && result.result.status !== 'publishing')
  const publishedAt = new Date().toISOString()
  let updatedPublishes: PublishRecord[] | null = null
  try {
    const readback = await asQuery(admin.from('social_content_publishes')).select('*').eq('content_id', id)
    if (readback.error) throw new Error('Publish evidence read failed')
    updatedPublishes = readback.data
  } catch { /* The submitting claim remains the durable safety boundary. */ }
  const failedLinkedIn = platformResults.length === 1 && platformResults[0]?.platform === 'linkedin'
    && platformResults[0].result.noPostAttempted === true
    && typeof platformResults[0].result.error === 'string'
    && platformResults[0].result.error.length > 0
    && publishPlatforms.length === 1 && publishPlatforms[0] === 'linkedin'
    && updatedPublishes?.length === 1 && updatedPublishes[0].platform === 'linkedin'
    && ['pending', 'failed'].includes(String(updatedPublishes[0].status))
    && !updatedPublishes[0].platform_post_id && !updatedPublishes[0].platform_post_url
    && !updatedPublishes[0].published_at && !item.platform_post_id && !item.published_at
    && !item.video_url
    && Object.keys(confirmedSocialPlatforms(item.rag_context)).length === 0
    && (isAcceleratedActivationId(id)
      ? acceleratedVisualEvidenceApproved
      : socialReleaseGate(item.rag_context).approved_fingerprint === socialReleaseFingerprint(item))
  let deterministicFailure: { release_id: string; platform: 'linkedin'; publish_row_id: string; approved_fingerprint: string; error: string } | null = null
  if (failedLinkedIn && updatedPublishes) {
    const row = updatedPublishes[0]
    const error = row.status === 'failed' && typeof row.error_message === 'string' && row.error_message.trim()
      ? row.error_message : platformResults[0].result.error!
    if (row.status === 'pending' && typeof row.updated_at === 'string') {
      const marked = await asQuery(admin.from('social_content_publishes'))
        .update({ status: 'failed', error_message: error })
        .eq('id', row.id).eq('content_id', id).eq('platform', 'linkedin')
        .eq('status', 'pending').eq('updated_at', row.updated_at)
        .is('platform_post_id', null).is('platform_post_url', null).is('published_at', null)
        .select('*').maybeSingle()
      if (!marked.error && marked.data) updatedPublishes = [marked.data]
    }
    if (updatedPublishes[0].status === 'failed' && updatedPublishes[0].error_message === error
      && typeof row.id === 'string' && typeof socialReleaseGate(item.rag_context).approved_fingerprint === 'string') {
      deterministicFailure = { release_id: releaseId, platform: 'linkedin', publish_row_id: row.id,
        approved_fingerprint: socialReleaseGate(item.rag_context).approved_fingerprint as string, error }
    }
  }
  const checkpoint = imageAttempt?.checkpoint
  const imageOutcome = imageAttempt?.outcome
  const imageVerified = checkpoint?.version && imageOutcome && updatedPublishes?.some(row => sameEvidence(row, imageOutcome))
  const readiness = imageAttempt?.readiness
  const selectedPublished = allConfirmed && (!image || Boolean(imageVerified)) && Boolean(updatedPublishes)
    && !hasAmbiguousSocialPublishRows(updatedPublishes!)
    && publishPlatforms.every(platform => updatedPublishes!.filter(row => row.platform === platform
      && row.status === 'published' && typeof row.platform_post_id === 'string' && row.platform_post_id.length > 0).length === 1)
    && Object.entries(confirmedSocialPlatforms(item.rag_context)).every(([platform, id]) =>
      updatedPublishes!.some(row => row.platform === platform && row.status === 'published' && row.platform_post_id === id))
  const confirmedPlatforms = selectedPublished ? Object.fromEntries(updatedPublishes!
    .filter(row => row.status === 'published').map(row => [row.platform, row.platform_post_id])) : confirmedSocialPlatforms(item.rag_context)
  const remainingPlatforms = (updatedPublishes ?? []).filter(row => row.status === 'pending').map(row => row.platform)
  const allPublished = selectedPublished && Boolean(updatedPublishes?.length) && updatedPublishes!.every(row =>
    row.status === 'published' && typeof row.platform_post_id === 'string' && row.platform_post_id.length > 0)
  const finalGate: PublishRecord = {
    ...claimedContext.platform_submission_gate, status: allPublished ? 'submitted' : selectedPublished ? 'partially_submitted' : deterministicFailure ? 'approved' : 'uncertain',
    confirmed_platforms: confirmedPlatforms,
    reconciliation_required: !selectedPublished && !deterministicFailure,
    ...(deterministicFailure ? { deterministic_failure: deterministicFailure } : {}),
    ...(checkpoint && { instagram_image: checkpoint.image }),
    ...(readiness && { instagram_image_status: readiness }),
    ...(imageAttempt?.postId && { instagram_image_post_id: imageAttempt.postId }),
  }
  if (imageVerified && imageOutcome?.status === 'failed' && publishes.length === 1 && updatedPublishes?.length === 1
    && (readiness === 'ERROR' || readiness === 'EXPIRED' || readiness === 'IN_PROGRESS')) {
    finalGate.instagram_image_failure = failureDigest(finalGate, imageOutcome)
  }
  const finalContext = { ...claimedContext, platform_submission_gate: finalGate }
  const finalVersion = checkpoint?.version ?? ownedVersion
  try {
    let completion = asQuery(admin.from('social_content_queue'))
      .update({ rag_context: finalContext, updated_at: nextSocialReleaseVersion(finalVersion),
        ...(allPublished ? { status: 'published', published_at: publishedAt } : {}) })
      .eq('id', id).eq('updated_at', finalVersion)
      .eq('rag_context->platform_submission_gate->>release_id', releaseId)
    if (image) {
      completion = completion.eq('status', item.status)
        .eq('rag_context->platform_submission_gate->>status', 'submitting')
        .eq('rag_context->platform_submission_gate->>approved_fingerprint', gate.approved_fingerprint)
      completion = checkpoint?.version
        ? completion.eq('rag_context->platform_submission_gate->instagram_image->>creation_id', checkpoint.image.creation_id)
        : completion.is('rag_context->platform_submission_gate->instagram_image', null)
    }
    const saved = await completion.select('id').maybeSingle()
    if (saved.error || !saved.data) throw new Error('Release outcome was not saved')
  } catch {
    return { status: 409, body: { error: 'Provider outcome persistence is unconfirmed. Reconcile this release; do not resubmit.',
      reconciliation_required: true, release_id: releaseId, results: platformResults } }
  }

  let calendarLinkage: unknown = null
  if (allPublished) {
    try {
      calendarLinkage = await syncCampaignCalendarForSocialContent({ admin, socialContentId: id,
        event: { type: 'published', at: publishedAt, platforms: asPlatformList(updatedPublishes!.map(row => row.platform)),
          platformPostUrls: updatedPublishes!.map(row => row.platform_post_url).filter((url): url is string => typeof url === 'string') } })
    } catch { calendarLinkage = { error: 'Published release requires calendar reconciliation.' } }
  }
  return { status: selectedPublished ? 200 : 409, body: {
    published: allPublished, selected_published: selectedPublished, remaining_platforms: remainingPlatforms, reconciliation_required: !selectedPublished && !deterministicFailure, release_id: releaseId,
    results: platformResults, publishes: updatedPublishes, calendar_linkage: calendarLinkage,
    ...(!selectedPublished ? { error: deterministicFailure ? deterministicFailure.error : 'Release outcome requires reconciliation. No automatic retry is permitted.' } : {}),
  } }
}
