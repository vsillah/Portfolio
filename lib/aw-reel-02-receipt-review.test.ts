import { describe, expect, it } from 'vitest'
import {
  AW_REEL_02_CLAIM,
  AW_REEL_02_CLAIM_BOUNDARIES,
  AW_REEL_02_ID,
  AW_REEL_02_MP4_SHA256,
  AW_REEL_02_PACKAGE_RECEIPT_SHA256,
  AW_REEL_02_SOURCE_COMMIT,
  AW_REEL_02_THUMBNAIL_SHA256,
  awReel02ApprovedPacketIds,
  buildAwReel02ReceiptPackets,
  validateAwReel02Record,
  type AwReel02Record,
} from './aw-reel-02-receipt-review'

const videoUrl = 'https://byoriebhtbysanjhimlu.supabase.co/storage/v1/object/public/social-content/aw-reel-02/f58a9fd41745c83681acb60fe74caa2eed66cba5/aw-reel-02-final-9353315a.mp4'
const thumbnailUrl = 'https://byoriebhtbysanjhimlu.supabase.co/storage/v1/object/public/social-content/aw-reel-02/f58a9fd41745c83681acb60fe74caa2eed66cba5/thumbnail-6d8fe4fa.webp'

function fixture(overrides: Partial<AwReel02Record> = {}): AwReel02Record {
  return {
    id: AW_REEL_02_ID,
    status: 'draft',
    platform: 'youtube',
    updated_at: '2026-12-12T20:00:00.000Z',
    post_text: 'Missing evidence should be visible before a workflow moves forward.',
    cta_text: 'Explore the workshop',
    cta_url: 'https://amadutown.com/agentified',
    youtube_title: 'Agentified L16: Make Missing Evidence Visible',
    youtube_description: 'Approved description',
    video_url: videoUrl,
    image_url: thumbnailUrl,
    scheduled_for: null,
    published_at: null,
    platform_post_id: null,
    rag_context: {
      candidate_id: 'AW-REEL-02',
      source_commit: AW_REEL_02_SOURCE_COMMIT,
      package_receipt_sha256: AW_REEL_02_PACKAGE_RECEIPT_SHA256,
      claim: AW_REEL_02_CLAIM,
      claim_boundaries: [...AW_REEL_02_CLAIM_BOUNDARIES],
      external_execution_enabled: false,
      side_effects: { notify: false, upload: false, publish: false, schedule: false, cross_post: false, provider_calls: false },
      asset_hosting: {
        source_commit: AW_REEL_02_SOURCE_COMMIT,
        video_sha256: AW_REEL_02_MP4_SHA256,
        thumbnail_sha256: AW_REEL_02_THUMBNAIL_SHA256,
        video_url: videoUrl,
        thumbnail_url: thumbnailUrl,
      },
    },
    ...overrides,
  }
}

describe('AW-REEL-02 receipt review packet', () => {
  it('builds exactly six attributable, review-only packets with the approved boundaries', () => {
    const packets = buildAwReel02ReceiptPackets(fixture())
    expect(packets).toHaveLength(6)
    expect(packets.map((packet) => packet.kind)).toEqual(['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'])
    expect(packets.every((packet) => packet.external_execution === false)).toBe(true)
    expect(packets.every((packet) => packet.claim === AW_REEL_02_CLAIM)).toBe(true)
    expect(packets.every((packet) => packet.claim_boundaries === AW_REEL_02_CLAIM_BOUNDARIES)).toBe(true)
    expect(packets.map((packet) => packet.packet_id)).toEqual(awReel02ApprovedPacketIds())
  })

  it('fails closed when source, media, or external-execution bindings drift', () => {
    expect(validateAwReel02Record(fixture({ rag_context: { ...fixture().rag_context as Record<string, unknown>, source_commit: 'wrong' } }))).toContain('The source commit differs from the approved commit.')
    expect(validateAwReel02Record(fixture({ rag_context: { ...fixture().rag_context as Record<string, unknown>, external_execution_enabled: true } }))).toContain('External execution is not explicitly disabled.')
    expect(validateAwReel02Record(fixture({ image_url: 'https://example.invalid/wrong.webp' }))).toContain('Queue media URLs are not bound to the verified hosted assets.')
  })
})
