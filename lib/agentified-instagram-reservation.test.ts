// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instagramCarouselReviews, matchesReviewedInstagramContent } from './agentified-instagram-review'
import { verifiedCarouselPackage, verifiedCarouselReservation } from './agentified-instagram-carousel'
import { authorizeCalendarDraftHandoff } from './social-content-calendar-handoff'
import { verifyInstagramRelease } from './instagram-carousel-release'

const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: db }))
vi.mock('@/lib/agent-work-items', () => ({ createAgentWorkItem: vi.fn() }))

const [original, renewal] = instagramCarouselReviews
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const now = new Date('2026-12-22T12:00:00Z')
const links = {
  campaign_id: randomUUID(), campaign_version: '2026-12-15T07:00:00.123456Z',
  source_packet_id: randomUUID(), source_version: '2026-12-15T07:00:01.123456Z',
  source_receipt_id: 'coverage:' + 'a'.repeat(32),
}
const trusted = { ...links, authorized_at: '2026-12-15T10:00:00Z' }

// The tests use generated content and a test-only review entry, never the protected media or copy.
const slides = Array.from({ length: 8 }, (_, i) => ({
  order: i + 1, claim: 'Synthetic claim ' + i, alt_text: 'Synthetic illustration ' + i,
  source_url: 'https://amadutown.com/agentified', source_sha256: hash('source'), asset_sha256: hash('asset-' + i),
}))
const caption = slides.map(s => s.claim).join('\n\n')
const sourceManifest = hash(JSON.stringify(slides.map(s => [s.order, s.asset_sha256, s.claim, s.source_sha256])))
const synthetic = {
  ...renewal,
  source_manifest_sha256: sourceManifest,
  source_order_sha256: hash(JSON.stringify(slides.map(s => [s.order, s.source_url, s.source_sha256]))),
  alt_text_sha256: hash(slides.map(s => 'Slide ' + s.order + '\n' + s.alt_text).join('\n\n') + '\n'),
  caption_sha256: hash(caption + '\n'),
  package_fingerprint: hash([renewal.source_commit, sourceManifest, hash(caption + '\n'), renewal.mp4_sha256, renewal.expires_at].join('|')),
}
const hold = {
  scope: 'internal_calendar_reservation', external_execution: false, authorized_at: trusted.authorized_at,
  visual_human_qa_approved_at: renewal.visual_human_qa_approved_at, ordered_slides: slides, caption,
  binding: {
    ...links, channel: 'instagram', destination: '@amadutown', product: 'agentified', title: renewal.title,
    reference: renewal.reference, source_commit: renewal.source_commit, manifest_sha256: renewal.manifest_sha256,
    source_manifest_sha256: sourceManifest, human_qa_sha256: renewal.human_qa_sha256,
    scheduled_for: renewal.scheduled_for, expires_at: renewal.expires_at, package_fingerprint: synthetic.package_fingerprint,
    asset_sha256s: slides.map(s => s.asset_sha256),
  },
}
const check = (value: unknown) => verifiedCarouselReservation(value, trusted, now)

it('preserves the original evidence and independently binds only the renewed interval and commit', () => {
  expect(original.version).toBe(1)
  expect(original.expires_at).toBe('2026-12-21T18:00:00-05:00')
  expect(original.package_fingerprint).toBe('b1f02196be64d5492bff5519c8af8196be6a68af23bdd3710ace330ce9eeecce')
  expect(renewal).toEqual({
    ...original, version: 2, scope: 'internal_calendar_reservation',
    visual_human_qa_approved_at: '2026-12-15T05:12:43.057Z',
    scheduled_for: '2026-12-28T12:00:00-05:00', expires_at: '2026-12-28T18:00:00-05:00',
    source_commit: 'fed965e6015e3f864f3a11dba72bf27b883492d3',
    mp4_sha256: '7b333712767f0aa22e3da091bbe4184420878ed81410f6df741963fce14b1b60',
    package_fingerprint: 'fce7e8bd5c0278854b9d13f95e0eb88165705d2e28a86808a638e604d44adaf6',
  })
  for (const entry of [original, renewal]) {
    expect(hash([entry.source_commit, entry.source_manifest_sha256, entry.caption_sha256, renewal.mp4_sha256, entry.expires_at].join('|')))
      .toBe(entry.package_fingerprint)
  }
  expect(check(hold)).toBeNull()
})

describe('internal reservation only', () => {
  const registry = instagramCarouselReviews as unknown as Array<typeof synthetic>
  beforeEach(() => { registry.push(synthetic) })
  afterEach(() => { registry.pop(); vi.clearAllMocks() })

  it('accepts the exact future slot after v1 expired, with independently verified links', () => {
    expect(check(hold)).toEqual(hold)
    expect(verifiedCarouselReservation(hold, trusted, new Date(Date.parse(renewal.scheduled_for) - 1))).toEqual(hold)
    for (const time of [renewal.scheduled_for, renewal.expires_at, 'invalid']) {
      expect(verifiedCarouselReservation(hold, trusted, new Date(time))).toBeNull()
    }
  })

  it.each([
    { asset_url: null }, { asset_url: 'https://amadutown.com/review-assets/example.png' },
    { source_url: 'https://amadutown.com/agentified/other' }, { source_sha256: hash('other') },
    { asset_sha256: hash('other') }, { alt_text: 'changed' }, { claim: 'changed' }, { order: 2 },
    { external_execution: false }, { upload_enabled: true },
  ])('rejects added or changed slide fields %j', patch => {
    expect(check({ ...hold, ordered_slides: [{ ...slides[0], ...patch }, ...slides.slice(1)] })).toBeNull()
  })

  it.each([
    { scheduled_for: '2026-12-28T12:00:01-05:00' }, { expires_at: '2026-12-28T18:00:01-05:00' },
    { package_fingerprint: original.package_fingerprint }, { source_commit: original.source_commit },
    { manifest_sha256: hash('other') }, { source_manifest_sha256: hash('other') }, { human_qa_sha256: hash('other') },
    { campaign_id: randomUUID() }, { source_packet_id: randomUUID() }, { source_receipt_id: 'coverage:' + 'b'.repeat(32) },
    { campaign_version: links.campaign_version.replace('456', '457') }, { source_version: links.source_version.replace('456', '457') },
    { asset_sha256s: [...hold.binding.asset_sha256s].reverse() }, { publish_enabled: false },
    { destination: '@other' }, { reference: 'AW-IG-CAR-02' }, { channel: 'instagram_reels' },
  ])('rejects forged or stale bindings %j', patch => {
    expect(check({ ...hold, binding: { ...hold.binding, ...patch } })).toBeNull()
  })

  it('rejects ambiguous authorities, changed QA, new switches, links, malformed or reordered evidence', () => {
    for (const patch of [
      { authorized_at: '2026-12-15T10:00:01Z' }, { visual_human_qa_approved_at: trusted.authorized_at },
      { external_execution: true }, { external_execution: undefined }, { schedule_enabled: false },
      { asset_url: slides[0].source_url }, { carousel_slide_urls: [] }, { video_url: 'file:///preview.mp4' },
      { ordered_slides: [...slides].reverse() }, { ordered_slides: slides.slice(0, 7) }, { caption: caption + '!' },
    ]) expect(check({ ...hold, ...patch })).toBeNull()
    const future = { source_version: '2026-12-22T12:00:00.000001Z' }
    expect(verifiedCarouselReservation({ ...hold, binding: { ...hold.binding, ...future } }, { ...trusted, ...future }, now)).toBeNull()
    expect(verifiedCarouselReservation(hold, undefined as never, now)).toBeNull()
    registry.push(synthetic)
    try { expect(check(hold)).toBeNull() } finally { registry.pop() }
  })

  it('blocks intake even with added URLs, and blocks handoff and release before writes or external calls', async () => {
    const promoted = { ...hold, scope: 'internal_calendar_intake',
      ordered_slides: slides.map(s => ({ ...s, asset_url: 'https://amadutown.com/review-assets/test/' + s.order + '.png' })) }
    for (const pack of [hold, promoted]) {
      expect(verifiedCarouselPackage(pack, now)).toBeNull()
      expect(matchesReviewedInstagramContent(pack, now)).toBe(false)
    }
    const metadata = { instagram_carousel: hold }
    const row = { id: randomUUID(), metadata, channel: 'instagram', authorization_status: 'pending', due_status: 'planned' }
    const single = vi.fn().mockResolvedValue({ data: row })
    db.from.mockReturnValue({ select: () => ({ eq: () => ({ single }) }) })
    await expect(authorizeCalendarDraftHandoff(row.id, { user: { id: randomUUID() } })).rejects.toThrow('Verify the pending Instagram intake')
    const item = { status: 'approved', rag_context: { calendar_metadata: metadata } }
    for (const phase of ['approve', 'release', 'claimed'] as const) {
      expect(await verifyInstagramRelease(db, item, ['instagram'], phase)).toBeNull()
    }
    expect(db.from).toHaveBeenCalledTimes(1)
    expect(db.rpc).not.toHaveBeenCalled()
  })
})
