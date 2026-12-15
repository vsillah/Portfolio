/**
 * Instagram Publishing Module
 *
 * Uses the Instagram Graph API Content Publishing flow. The module is gated by
 * social_content_config and only submits when a public media URL is present.
 */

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

function buildCaption(payload: InstagramPublishPayload) {
  const parts = [payload.postText]
  if (payload.ctaText) parts.push(payload.ctaText)
  if (payload.ctaUrl) parts.push(payload.ctaUrl)
  if (payload.hashtags?.length) {
    parts.push(payload.hashtags.map((tag) => tag.startsWith('#') ? tag : `#${tag}`).join(' '))
  }
  return parts.filter(Boolean).join('\n\n')
}

function graphUrl(apiVersion: string, path: string) {
  return `https://graph.facebook.com/${apiVersion}/${path}`
}

async function postGraph(apiVersion: string, path: string, params: Record<string, string | boolean>) {
  const body = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => body.set(key, String(value)))

  const response = await fetch(graphUrl(apiVersion, path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })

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

async function readImageStatus(apiVersion: string, accessToken: string, creationId: string) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3000)
  try {
    const response = await fetch(graphUrl(apiVersion, `${creationId}?fields=id,status_code`), {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    })
    if (response.status !== 200 || response.redirected) return null
    const data = parseJson(await response.text())
    if (controller.signal.aborted || data?.id !== creationId || 'error' in data || typeof data.status_code !== 'string') return null
    return data.status_code
  } catch {
    // Neither the release receipt nor logs should include provider response details.
    return null
  } finally {
    clearTimeout(timeout)
  }
}

async function waitForImageContainer(apiVersion: string, accessToken: string, creationId: string) {
  if (!/^\d+$/.test(creationId)) throw new Error('Invalid Instagram image container ID')
  // Only repeat status reads. A PUBLISHED container must never be submitted again.
  const maxChecks = 5
  for (let check = 0; check < maxChecks; check++) {
    if (check > 0) await sleep(2000)
    const status = await readImageStatus(apiVersion, accessToken, creationId)
    if (status === 'FINISHED') return
    if (status === 'PUBLISHED') throw new Error('Instagram image already published. Reconcile the release.')
    if (status === 'ERROR' || status === 'EXPIRED') throw new Error(`Instagram image container ${status.toLowerCase()}`)
    if (status !== 'IN_PROGRESS') throw new Error('Instagram image readiness could not be verified')
  }
  throw new Error('Instagram image container was not ready for publish')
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
  const pack = verifiedCarouselPackage(payload.carouselReview)
  if (!accelerated && carousel && (!pack || !payload.releaseClaimId || !payload.instagramAccountId || payload.imageUrl != null || payload.videoUrl != null
    || Date.now() < Date.parse(pack.binding.scheduled_for)
    || payload.postText !== pack.caption || buildCaption(payload) !== pack.caption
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
    const caption = pack?.caption ?? buildCaption(payload)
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
    } else if (payload.imageUrl) {
      creationId = await createImageContainer(apiVersion, igUserId, accessToken, payload.imageUrl, caption)
      if (creationId) await waitForImageContainer(apiVersion, accessToken, creationId)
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
