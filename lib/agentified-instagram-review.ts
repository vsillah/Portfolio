import { deterministicSha256Hex as digest } from '@/lib/deterministic-sha256.mjs'

// Reviewed content only. Add a separately reviewed version for changed
// artifacts or renewed evidence. No calendar or release authority lives here.
const originalReview = {
  version: 1, product: 'agentified', reference: 'AW-IG-CAR-01', title: 'Who checked?',
  destination: '@amadutown',
  source_commit: '4552fb97dd7bd463b1ca7034204ed78a2d134df4',
  package_fingerprint: 'b1f02196be64d5492bff5519c8af8196be6a68af23bdd3710ace330ce9eeecce',
  manifest_sha256: 'a25199ff30e944e8698966b4a9d13e4c5498ce94beecc5a261bc0a42fdeb5be4',
  source_manifest_sha256: 'e56a62927f2057b7bba6c6c1cf36fea7a3e9f5d18165001caaad2ee39be621ba',
  human_qa_sha256: '58228458d8e5a5b7a9a280f66bf86a1ea187ac071812ff2a12ae33b6af21ed1b',
  source_order_sha256: '5a8ac08cdf4f43d298ab4c15c488587b8ac73fd76393ee6cc91a2ad63e880b4e',
  caption_sha256: 'd007940d73ffd1cf2ef59aba435ab14b5ba8fab5d37b5fa306702e1bebb7858a',
  alt_text_sha256: 'c350f77d2003dc6b42d5e193927ef3eb145bfab21a1746761def80a3ec48c868',
  expires_at: '2026-12-21T18:00:00-05:00',
} as const

// Renew the unchanged evidence for one internal hold. The original QA receipt
// and its expiry remain intact. Only version 1 can match ordinary intake.
export const instagramCarouselReviews = [originalReview, {
  ...originalReview,
  version: 2,
  scope: 'internal_calendar_reservation',
  source_commit: 'fed965e6015e3f864f3a11dba72bf27b883492d3',
  package_fingerprint: 'fce7e8bd5c0278854b9d13f95e0eb88165705d2e28a86808a638e604d44adaf6',
  mp4_sha256: '7b333712767f0aa22e3da091bbe4184420878ed81410f6df741963fce14b1b60',
  visual_human_qa_approved_at: '2026-12-15T05:12:43.057Z',
  scheduled_for: '2026-12-28T12:00:00-05:00',
  expires_at: '2026-12-28T18:00:00-05:00',
}] as const

type Row = Record<string, any>
export function matchesReviewedInstagramContent(pack: Row | undefined, now: Date) {
  if (!pack || pack.scope !== 'internal_calendar_intake' || pack.external_execution !== false) return false
  const reviews = instagramCarouselReviews.filter(r => r.version === 1 && r.package_fingerprint === pack.binding?.package_fingerprint)
  return reviews.length === 1 && matchesInstagramReviewEvidence(pack, reviews[0], now)
}

// Shared evidence comparison only. Each caller checks its own scope and authority.
export function matchesInstagramReviewEvidence(pack: Row, review: typeof instagramCarouselReviews[number], now: Date) {
  const binding = pack.binding
  const slides: Row[] = pack.ordered_slides
  if (!instagramCarouselReviews.includes(review) || pack.external_execution !== false
    || pack.scope !== (review.version === 1 ? 'internal_calendar_intake' : review.scope)
    || binding?.channel !== 'instagram' || !Array.isArray(slides) || slides.length !== 8
    || !Array.isArray(binding.asset_sha256s) || binding.asset_sha256s.length !== 8
    || !slides.every((s, i) => s?.order === i + 1 && s.asset_sha256 === binding.asset_sha256s[i]
      && typeof s.claim === 'string' && typeof s.alt_text === 'string' && typeof s.source_url === 'string'
      && typeof s.asset_sha256 === 'string' && typeof s.source_sha256 === 'string')
    || pack.caption !== slides.map(s => s.claim).join('\n\n')) return false
  return binding.package_fingerprint === review.package_fingerprint
    && binding.title === review.title && binding.reference === review.reference
    && binding.product === review.product && binding.destination === review.destination
    && binding.source_commit === review.source_commit && binding.human_qa_sha256 === review.human_qa_sha256
    && binding.manifest_sha256 === review.manifest_sha256 && binding.source_manifest_sha256 === review.source_manifest_sha256
    && typeof binding.expires_at === 'string' && typeof binding.scheduled_for === 'string'
    && Date.parse(binding.expires_at) <= Date.parse(review.expires_at)
    && Date.parse(binding.expires_at) > Math.max(+now, Date.parse(binding.scheduled_for))
    && digest(JSON.stringify(slides.map(s => [s.order, s.asset_sha256, s.claim, s.source_sha256]))) === review.source_manifest_sha256
    && digest(JSON.stringify(slides.map(s => [s.order, s.source_url, s.source_sha256]))) === review.source_order_sha256
    && digest(slides.map(s => 'Slide ' + s.order + '\n' + s.alt_text).join('\n\n') + '\n') === review.alt_text_sha256
    && digest(pack.caption + '\n') === review.caption_sha256
}

export function hasReviewedInstagramCopy(item: Row) {
  const ctx = item.rag_context
  const pack = ctx?.calendar_metadata?.instagram_carousel
  return item.platform === 'instagram' && item.content_format === 'carousel' && ctx?.channel === 'instagram'
    && Array.isArray(item.target_platforms) && item.target_platforms.length === 1 && item.target_platforms[0] === 'instagram'
    && ctx.source === 'social_content_calendar_authorization' && ctx.authorization_status === 'authorized'
    && ctx.external_execution_enabled === false && matchesReviewedInstagramContent(pack, new Date())
    && ctx.campaign_id === pack.binding.campaign_id && item.post_text === pack.caption && item.cta_text == null && item.cta_url == null
    && (item.hashtags == null || (Array.isArray(item.hashtags) && item.hashtags.length === 0))
    && Array.isArray(item.carousel_slides) && item.carousel_slides.length === 8
    && Array.isArray(item.carousel_slide_urls) && item.carousel_slide_urls.length === 8
    && pack.ordered_slides.every((s: Row, i: number) => s.alt_text === item.carousel_slides[i]?.alt_text
      && s.asset_sha256 === item.carousel_slides[i]?.asset_sha256 && s.claim === item.carousel_slides[i]?.headline
      && s.asset_url === item.carousel_slide_urls[i])
}
