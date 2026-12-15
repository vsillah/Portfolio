/**
 * Instagram Publishing Module
 *
 * Uses the Instagram Graph API Content Publishing flow. The module is gated by
 * social_content_config and only submits when a public media URL is present.
 */

import {
  imageBinding, instagramCaption, instagramDestination, instagramImageAccount, matchesImageFailureKind, noPost, numericId, readinessErrors,
  sameEvidence, singleInstagramImage, type ImageAttempt,
} from '@/lib/instagram-image-release'
import { historicalResolution } from '@/lib/instagram-historical-recovery'
import { socialReleaseFingerprint } from '@/lib/social-release-evidence'
import { nextSocialReleaseVersion } from '@/lib/social-release-safety'
import { supabaseAdmin } from '@/lib/supabase'
import type { PublishStatus, SocialPlatform } from '@/lib/social-content'
import { isDeepStrictEqual } from 'node:util'
import { createHash } from 'node:crypto'
import { carouselFields, verifiedCarouselPackage, type InstagramPackage } from '@/lib/agentified-instagram-carousel'
import { approvedRasterUrls, configuredAmaduTownAccount } from '@/lib/accelerated-campaign-activation'
import { ACCELERATED_INSTAGRAM_ID } from '@/lib/accelerated-instagram-calendar'

export interface InstagramPublishPayload {
  contentId: string
  postText: string
  ctaText?: string | null
  ctaUrl?: string | null
  hashtags?: string[] | null
  imageUrl?: string | null
  videoUrl?: string | null
  carouselSlideUrls?: string[] | null
  carouselSlides?: unknown
  carouselSlideAltTexts?: string[]
  carouselAssetHashes?: string[]
  carouselReview?: InstagramPackage
  instagramAccountId?: string
  releaseClaimId?: string
  imageAttempt?: ImageAttempt
}

export interface InstagramPublishResult {
  success: boolean
  platformPostId?: string
  platformPostUrl?: string
  status?: PublishStatus
  error?: string
}

interface InstagramCredentials {
  access_token?: string
  ig_user_id?: string
  instagram_user_id?: string
  business_account_id?: string
}

interface InstagramSettings {
  graph_api_version?: string
  share_reels_to_feed?: boolean
  max_video_publish_poll_attempts?: number
  video_publish_poll_delay_ms?: number
}

async function getInstagramConfig(): Promise<{
  credentials: InstagramCredentials
  settings: InstagramSettings
} | null> {
  const admin = supabaseAdmin
  if (!admin) return null

  const { data } = await admin
    .from('social_content_config')
    .select('credentials, settings, is_active')
    .eq('platform', 'instagram')
    .single()

  if (!data || !data.is_active) return null

  return {
    credentials: data.credentials as InstagramCredentials,
    settings: data.settings as InstagramSettings,
  }
}

async function updatePublishStatus(
  contentId: string,
  platform: SocialPlatform,
  status: PublishStatus,
  extra?: { platform_post_id?: string; platform_post_url?: string; error_message?: string }
) {
  const admin = supabaseAdmin
  if (!admin) return

  await admin
    .from('social_content_publishes')
    .update({
      status,
      ...(status === 'publishing' || status === 'published' ? { error_message: null } : {}),
      ...(status === 'published' ? { published_at: new Date().toISOString() } : {}),
      ...extra,
    })
    .eq('content_id', contentId)
    .eq('platform', platform)
}

function graphUrl(apiVersion: string, path: string) {
  return `https://graph.facebook.com/${apiVersion}/${path}`
}

async function postGraph(apiVersion: string, path: string, params: Record<string, string | boolean>) {
  const body = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => body.set(key, String(value)))

  const response = await fetch(graphUrl(apiVersion, path), {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })

  const text = await response.text()
  const data = parseJson(text)

  if (!response.ok || response.redirected || !data || 'error' in data) throw new Error('Instagram request failed')

  return data
}

async function getGraph(apiVersion: string, path: string, params: Record<string, string>) {
  const searchParams = new URLSearchParams(params)
  const response = await fetch(`${graphUrl(apiVersion, path)}?${searchParams.toString()}`)
  const text = await response.text()
  const data = parseJson(text)

  if (!response.ok) {
    const message = typeof data.error === 'object' && data.error && 'message' in data.error
      ? String((data.error as { message?: unknown }).message)
      : `Instagram API error (${response.status})`
    throw new Error(message)
  }

  return data
}

function parseJson(text: string): Record<string, unknown> {
  if (!text) return {}
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return {}
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function createImageContainer(
  apiVersion: string,
  igUserId: string,
  accessToken: string,
  imageUrl: string,
  caption: string,
  altText?: string | null,
) {
  const data = await postGraph(apiVersion, `${igUserId}/media`, {
    image_url: imageUrl,
    access_token: accessToken,
    ...(altText ? { is_carousel_item: true, alt_text: altText } : { caption, ...(altText === null && { is_carousel_item: true }) }),
  })
  return typeof data.id === 'string' ? data.id : null
}

async function createReelContainer(
  apiVersion: string,
  igUserId: string,
  accessToken: string,
  videoUrl: string,
  caption: string,
  shareToFeed: boolean,
) {
  const data = await postGraph(apiVersion, `${igUserId}/media`, {
    media_type: 'REELS',
    video_url: videoUrl,
    caption,
    share_to_feed: shareToFeed,
    access_token: accessToken,
  })
  return typeof data.id === 'string' ? data.id : null
}

async function createCarouselContainer(
  apiVersion: string,
  igUserId: string,
  accessToken: string,
  childContainerIds: string[],
  caption: string,
) {
  const data = await postGraph(apiVersion, `${igUserId}/media`, {
    media_type: 'CAROUSEL',
    children: childContainerIds.join(','),
    caption,
    access_token: accessToken,
  })
  return typeof data.id === 'string' ? data.id : null
}

async function publishContainer(apiVersion: string, igUserId: string, accessToken: string, creationId: string) {
  const data = await postGraph(apiVersion, `${igUserId}/media_publish`, {
    creation_id: creationId,
    access_token: accessToken,
  })
  return typeof data.id === 'string' ? data.id : null
}

type Account = NonNullable<ReturnType<typeof instagramImageAccount>>

export async function currentImageAccount() {
  const { data, error } = await supabaseAdmin.from('social_content_config')
    .select('platform, credentials, settings, is_active').eq('platform', 'instagram')
  return error ? null : instagramImageAccount(data)
}

// Only accept the two explicitly requested fields, from the exact Graph node.
export async function readInstagramField(account: Account, id: string, field: 'username' | 'status_code') {
  if (!numericId(id)) return null
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3000)
  try {
    const response = await fetch(graphUrl(account.apiVersion, `${id}?fields=id,${field}`), {
      method: 'GET', headers: { Authorization: `Bearer ${account.token}` },
      cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
    if (response.status !== 200 || response.redirected) return null
    const data = parseJson(await response.text())
    if (controller.signal.aborted || data?.id !== id || Object.keys(data).length !== 2 || typeof data[field] !== 'string') return null
    return data[field]
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

async function waitForImageContainer(account: Account, creationId: string) {
  for (let check = 0; check < 5; check++) {
    if (check > 0) await sleep(2000)
    const status = await readInstagramField(account, creationId, 'status_code')
    if (status !== 'IN_PROGRESS') return status
  }
  return 'IN_PROGRESS'
}

type Row = Record<string, any>

async function changeImageReceipt(row: Row, patch: Row) {
  const update = supabaseAdmin.from('social_content_publishes').update(patch)
    .eq('id', row.id).eq('content_id', row.content_id).eq('platform', 'instagram')
    .eq('status', row.status).eq('updated_at', row.updated_at)
    .is('platform_post_id', null).is('platform_post_url', null).is('published_at', null)
  const { data, error } = await (row.error_message == null
    ? update.is('error_message', null) : update.eq('error_message', row.error_message)).select('*').maybeSingle()
  if (error || !data?.updated_at || data.updated_at === row.updated_at) return null
  const expected: Row = { ...row, ...patch, updated_at: data.updated_at }
  if (patch.status === 'published') {
    // Match the toISOString() patch without letting Date.parse truncate nonzero microseconds.
    const utc = typeof data.published_at === 'string'
      && /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3})0*)?(?:Z|\+00:00)$/.exec(data.published_at)
    if (!utc || `${utc[1]}.${(utc[2] ?? '').padEnd(3, '0')}Z` !== patch.published_at) return null
    expected.published_at = data.published_at
  }
  return sameEvidence(data, expected) ? data : null
}

async function ownsImage(item: Row, row: Row, account: Account) {
  const [queue, publish, current] = await Promise.all([
    supabaseAdmin.from('social_content_queue').select('*').eq('id', item.id).single(),
    supabaseAdmin.from('social_content_publishes').select('*').eq('content_id', item.id).eq('platform', 'instagram').single(),
    currentImageAccount(),
  ])
  return !queue.error && !publish.error && sameEvidence(item, queue.data) && sameEvidence(row, publish.data)
    && current?.id === account.id && current.apiVersion === account.apiVersion && current.token === account.token
}

async function publishImage(payload: InstagramPublishPayload): Promise<InstagramPublishResult> {
  const interrupted = 'Instagram image submission unconfirmed. Reconcile the release.'
  const blocked = { success: false, error: interrupted }
  const attempt = payload.imageAttempt
  if (!attempt || !payload.releaseClaimId || !payload.imageUrl) return blocked
  let publishing: Row | null = null
  try {
    const { claimed, receipt } = attempt
    const gate = claimed.rag_context.platform_submission_gate
    const account = await currentImageAccount()
    const prior = gate.instagram_failures?.at(-1)
    if (!account || account.id !== payload.instagramAccountId || account.id !== gate.instagram_account_id
      || gate.instagram_destination !== instagramDestination || gate.status !== 'submitting'
      || gate.release_id !== payload.releaseClaimId || !gate.claimed_at || !claimed.updated_at
      || !gate.approved_by || !gate.approved_at || !gate.approved_version || gate.submit_after_approval !== false
      || gate.approved_fingerprint !== socialReleaseFingerprint(claimed)
      || gate.reconciliation_required || gate.instagram_image || gate.instagram_image_failure || gate.instagram_reconciliation
      || gate.instagram_image_post_id != null || gate.instagram_image_status != null || !noPost(gate)
      || !Array.isArray(gate.platforms) || !gate.platforms.includes('instagram') || !singleInstagramImage(claimed, gate.release_platforms)
      || claimed.id !== payload.contentId || !['approved', 'scheduled'].includes(claimed.status) || !noPost(claimed)
      || claimed.image_url !== payload.imageUrl || claimed.post_text !== payload.postText
      || (claimed.cta_text ?? null) !== (payload.ctaText ?? null) || (claimed.cta_url ?? null) !== (payload.ctaUrl ?? null)
      || !sameEvidence(claimed.hashtags ?? [], payload.hashtags ?? [])
      || !receipt.id || !receipt.updated_at || receipt.content_id !== claimed.id || receipt.platform !== 'instagram' || !noPost(receipt)
      || (prior ? !sameEvidence(prior.receipt, receipt) || gate.instagram_failure_release_id !== prior.image.release_id
        : receipt.status !== 'pending' || receipt.error_message != null)
      || !await ownsImage(claimed, receipt, account)) return blocked

    const historical = prior?.status === 'TERMINAL_NON_DELIVERY'
    const historicalClear = async () => !historical
      || Boolean(await historicalResolution(supabaseAdmin, claimed, [receipt], account.id, prior, 'dispatch'))
    const fresh = () => !historical || Date.now() < Date.parse(gate.instagram_recovery_approval?.expires_at)
    if ((prior && !matchesImageFailureKind(prior, receipt)) || !await historicalClear()
      || (historical && !await ownsImage(claimed, receipt, account)) || !fresh()) return blocked
    publishing = await changeImageReceipt(receipt, { status: 'publishing', error_message: null })
    if (!publishing) return blocked
    const fail = async (error: string) => {
      attempt.outcome = await changeImageReceipt(publishing!, { status: 'failed', error_message: error }) ?? undefined
      return { success: false, error }
    }
    if (await readInstagramField(account, account.id, 'username') !== instagramDestination
      || !await ownsImage(claimed, publishing, account) || !fresh()) return await fail(interrupted)
    const creationId = await createImageContainer(account.apiVersion, account.id, account.token, payload.imageUrl, instagramCaption(payload))
    if (!numericId(creationId) || gate.instagram_failures?.some((f: Row) => f.image.creation_id === creationId)) return await fail(interrupted)

    const image = imageBinding(claimed, publishing, creationId)
    // Retain the ID for the final fenced write even if the checkpoint
    // fails. Only a verified checkpoint version permits polling.
    attempt.checkpoint = { image }
    const context = { ...claimed.rag_context, platform_submission_gate: { ...gate, instagram_image: image } }
    const { data: saved, error } = await supabaseAdmin.from('social_content_queue')
      .update({ rag_context: context, updated_at: nextSocialReleaseVersion(claimed.updated_at) })
      .eq('id', claimed.id).eq('updated_at', claimed.updated_at).eq('status', claimed.status)
      .eq('rag_context->platform_submission_gate->>release_id', payload.releaseClaimId)
      .eq('rag_context->platform_submission_gate->>status', 'submitting')
      .is('rag_context->platform_submission_gate->instagram_image', null)
      .select('*').maybeSingle()
    if (error || !saved?.updated_at || saved.updated_at === claimed.updated_at
      || !sameEvidence(saved, { ...claimed, rag_context: context, updated_at: saved.updated_at })
      || !await ownsImage(saved, publishing, account)) return await fail(interrupted)
    attempt.checkpoint.version = saved.updated_at

    const status = await waitForImageContainer(account, creationId)
    if (status === 'ERROR' || status === 'EXPIRED' || status === 'IN_PROGRESS') {
      attempt.readiness = status
      return await fail(readinessErrors[status])
    }
    attempt.readiness = status === 'PUBLISHED' || status === 'FINISHED' ? status : 'UNVERIFIED'
    if (status !== 'FINISHED') return await fail('Instagram image readiness could not be verified')
    if (!await historicalClear() || !await ownsImage(saved, publishing, account) || !fresh()) return await fail(interrupted)
    const post = await publishContainer(account.apiVersion, account.id, account.token, creationId).catch(() => null)
    if (!numericId(post) || post === creationId) return await fail(interrupted)
    attempt.postId = post
    attempt.outcome = await changeImageReceipt(publishing, {
      status: 'published', error_message: null, published_at: new Date().toISOString(), platform_post_id: post,
    }) ?? undefined
    return attempt.outcome ? { success: true, status: 'published', platformPostId: post } : blocked
  } catch {
    // Never serialize provider exceptions. An unconfirmed write keeps the claim locked.
    if (publishing && !attempt.checkpoint?.version) {
      await changeImageReceipt(publishing, { status: 'failed', error_message: interrupted }).catch(() => null)
    }
    return blocked
  }
}

async function waitForVideoContainer(
  apiVersion: string,
  accessToken: string,
  creationId: string,
  settings: InstagramSettings,
) {
  const attempts = settings.max_video_publish_poll_attempts ?? 5
  const delayMs = settings.video_publish_poll_delay_ms ?? 2000

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const data = await getGraph(apiVersion, creationId, {
      fields: 'status_code',
      access_token: accessToken,
    })
    const statusCode = typeof data.status_code === 'string' ? data.status_code : null
    if (statusCode === 'FINISHED' || statusCode === 'PUBLISHED') return
    if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
      throw new Error(`Instagram Reel container ${statusCode.toLowerCase()}`)
    }
    if (attempt < attempts - 1) await sleep(delayMs)
  }

  throw new Error('Instagram Reel container was not ready for publish')
}

// Verify every owned image after the release claim, before the first provider container.
async function verifiedImageBytes(pack: InstagramPackage) {
  try {
    for (const slide of pack.ordered_slides) {
      const response = await fetch(slide.asset_url, {
        method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10000),
      })
      if (response.status !== 200 || response.redirected || !response.body
        || !/^image\/(png|jpeg)(;|$)/i.test(response.headers.get('content-type') ?? '')) return false
      const digest = createHash('sha256')
      let size = 0
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 16 * 1024 * 1024) { await reader.cancel(); return false }
        digest.update(value)
      }
      if (!size || digest.digest('hex') !== slide.asset_sha256) return false
    }
    return true
  } catch { return false }
}

export async function publishToInstagram(payload: InstagramPublishPayload): Promise<InstagramPublishResult> {
  const accelerated = payload.contentId === ACCELERATED_INSTAGRAM_ID && payload.carouselReview == null
    && isDeepStrictEqual(payload.carouselSlideUrls, approvedRasterUrls(8))
  const carousel = payload.carouselReview != null || Boolean(payload.carouselSlideUrls?.length)
    || payload.carouselSlideAltTexts != null || payload.carouselAssetHashes != null || payload.carouselSlides != null
  if (!carousel && !payload.videoUrl && payload.imageUrl) return publishImage(payload)
  if (payload.imageAttempt) return { success: false, error: 'Instagram image release shape changed.' }
  const pack = verifiedCarouselPackage(payload.carouselReview)
  if (!accelerated && carousel && (!pack || !payload.releaseClaimId || !payload.instagramAccountId || payload.imageUrl != null || payload.videoUrl != null
    || Date.now() < Date.parse(pack.binding.scheduled_for)
    || payload.postText !== pack.caption || instagramCaption(payload) !== pack.caption
    || !isDeepStrictEqual(payload.carouselSlides, carouselFields(pack).carousel_slides)
    || !isDeepStrictEqual(payload.carouselSlideUrls, pack.ordered_slides.map(s => s.asset_url))
    || !isDeepStrictEqual(payload.carouselSlideAltTexts, pack.ordered_slides.map(s => s.alt_text))
    || !isDeepStrictEqual(payload.carouselAssetHashes, pack.binding.asset_sha256s))) {
    return { success: false, error: 'Instagram carousel media, caption or accessibility evidence changed.' }
  }
  const config = await getInstagramConfig()
  if (!config) {
    const error = 'Instagram is not connected or inactive'
    await updatePublishStatus(payload.contentId, 'instagram', 'failed', { error_message: error })
    return { success: false, error }
  }

  const accessToken = config.credentials.access_token
  const igUserId = config.credentials.ig_user_id
    || config.credentials.instagram_user_id
    || config.credentials.business_account_id
  const apiVersion = config.settings.graph_api_version || 'v20.0'

  if (!accessToken || !igUserId) {
    const error = 'Instagram credentials incomplete — missing access token or Instagram business user ID'
    await updatePublishStatus(payload.contentId, 'instagram', 'failed', { error_message: error })
    return { success: false, error }
  }

  if (pack && (igUserId !== payload.instagramAccountId || !configuredAmaduTownAccount({ ...config, platform: 'instagram', is_active: true }, 'instagram')
    || [config.credentials.instagram_user_id, config.credentials.ig_user_id, config.credentials.business_account_id].some(id => id && id !== igUserId))) {
    return { success: false, error: 'Instagram account changed. Reconcile the release.' }
  }
  if (pack && !await verifiedImageBytes(pack)) return { success: false, error: 'Owned Instagram asset bytes could not be verified.' }
  const hasMedia = accelerated || pack || Boolean(payload.imageUrl || payload.videoUrl)
  if (!hasMedia) {
    const error = 'Instagram publishing requires an image, carousel images, or a Reel video URL'
    await updatePublishStatus(payload.contentId, 'instagram', 'failed', { error_message: error })
    return { success: false, error }
  }

  await updatePublishStatus(payload.contentId, 'instagram', 'publishing')

  try {
    const caption = pack?.caption ?? instagramCaption(payload)
    let creationId: string | null = null

    if (payload.videoUrl && !pack) {
      creationId = await createReelContainer(
        apiVersion,
        igUserId,
        accessToken,
        payload.videoUrl,
        caption,
        config.settings.share_reels_to_feed ?? true,
      )
      if (creationId) {
        await waitForVideoContainer(apiVersion, accessToken, creationId, config.settings)
      }
    } else if (pack) {
      const validChildren: string[] = []
      for (const slide of pack.ordered_slides) {
        if (Date.now() >= Date.parse(pack.binding.expires_at)) throw new Error('Instagram carousel approval expired')
        const child = await createImageContainer(apiVersion, igUserId, accessToken, slide.asset_url, caption, slide.alt_text)
        if (!child || validChildren.includes(child)) throw new Error('Instagram carousel media container creation failed')
        validChildren.push(child)
      }
      if (Date.now() >= Date.parse(pack.binding.expires_at)) throw new Error('Instagram carousel approval expired')
      creationId = await createCarouselContainer(apiVersion, igUserId, accessToken, validChildren, caption)
    } else if (accelerated) {
      const children = await Promise.all(approvedRasterUrls(8).map(url => createImageContainer(apiVersion, igUserId, accessToken, url, caption, null)))
      if (children.some(id => !id)) throw new Error('Instagram carousel media container creation failed')
      creationId = await createCarouselContainer(apiVersion, igUserId, accessToken, children as string[], caption)
    }

    if (!creationId) throw new Error('Instagram media container creation failed')

    if (pack && Date.now() >= Date.parse(pack.binding.expires_at)) throw new Error('Instagram carousel approval expired')
    const platformPostId = await publishContainer(apiVersion, igUserId, accessToken, creationId)
    if (!platformPostId) throw new Error('Instagram media publish failed')

    await updatePublishStatus(payload.contentId, 'instagram', 'published', {
      platform_post_id: platformPostId,
    })

    return { success: true, status: 'published', platformPostId }
  } catch (err) {
    const error = carousel ? 'Instagram carousel submission was interrupted. Reconcile before any further action.'
      : err instanceof Error ? err.message : 'Unknown error during Instagram publish'
    if (!carousel) console.error('[Instagram] Publish error:', err)
    await updatePublishStatus(payload.contentId, 'instagram', 'failed', { error_message: error })
    return { success: false, error }
  }
}
