import { describe, expect, it } from 'vitest'
import {
  ACCELERATED_ACTIVATION_ITEMS, ACCELERATED_ACTIVATION_SCOPE, ACCELERATED_CAMPAIGN_ID,
  ACCELERATED_EXCLUDED_X_ID, approvedMediaBinding, approvedRasterHashes, approvedRasterUrls,
  CURRENT_AMINA_CONTENT_ID, CURRENT_AMINA_CONTENT_UPDATED_AT, CURRENT_AMINA_NEXT_GATE,
  CURRENT_AMINA_SOURCE_PACKET_ID, CURRENT_AMINA_VISUAL_PACKET_ID,
  hasApprovedAcceleratedVisualLifecycleEvidence, hasCurrentAminaVisualReviewProjection,
} from './accelerated-campaign-activation'
import { hasSocialContentVisualPrerequisites, deriveSocialContentLifecycleProjection } from './social-content-lifecycle'
import { hasCurrentSocialReleaseApproval, socialReleaseFingerprint } from './social-release-evidence'
import { ACCELERATED_VISUAL_IDS } from './accelerated-visual-ids'

const manifest = '6cc68cc04befaeee4e946db98c3610d3152e5cec56dc63fa6f1b00047ba34297'
const jit = '039488c2ef7fa22f6872617f70060893c49d03ee0936170379a44a2e1f9a18b8'
const account = (channel: 'linkedin' | 'instagram'): Record<string, any> => channel === 'linkedin'
  ? { platform: 'linkedin', is_active: true, settings: { author_urn: 'urn:li:person:IXpDF_c4-m', campaign_zero_fee_verified: true, campaign_zero_fee_cap_usd: 0 }, credentials: { access_token: 'synthetic-token', person_urn: 'urn:li:person:IXpDF_c4-m' } }
  : { platform: 'instagram', is_active: true, settings: { instagram_username: 'amadutown', instagram_content_publish_permission: true, campaign_zero_fee_verified: true, campaign_zero_fee_cap_usd: 0 }, credentials: { access_token: 'synthetic-token', ig_user_id: 'synthetic-account', scope: 'instagram_content_publish' } }

function fixture(id: keyof typeof ACCELERATED_ACTIVATION_ITEMS) {
  const expected = ACCELERATED_ACTIVATION_ITEMS[id]
  const item: Record<string, any> = {
    id, status: 'scheduled', platform: expected.channel, target_platforms: [expected.channel],
    scheduled_for: expected.scheduledFor, updated_at: '2026-11-17T13:00:00Z',
    post_text: 'Synthetic reviewed copy', cta_url: 'https://amadutown.com/accelerated',
    ...approvedMediaBinding(expected.assetCount),
    rag_context: {
      campaign_id: ACCELERATED_CAMPAIGN_ID, calendar_item_id: expected.calendarId,
      accelerated_campaign_activation: {
        scope: ACCELERATED_ACTIVATION_SCOPE, campaign_id: ACCELERATED_CAMPAIGN_ID,
        calendar_item_id: expected.calendarId, channel: expected.channel, scheduled_for: expected.scheduledFor,
        copy_sha256: expected.copyHash, asset_urls: approvedRasterUrls(expected.assetCount),
        asset_sha256: approvedRasterHashes(expected.assetCount), source_manifest_sha256: manifest,
        jit_packet_sha256: jit, fee_usd: 0, no_spend: true,
        activated_by: 'synthetic-admin', activated_at: '2026-11-17T12:00:00Z',
      },
      platform_submission_gate: { status: 'approved', platforms: [expected.channel], submit_after_approval: false },
    },
  }
  item.rag_context.platform_submission_gate.approved_fingerprint = socialReleaseFingerprint(item)
  return item
}

const ids = Object.keys(ACCELERATED_ACTIVATION_ITEMS) as Array<keyof typeof ACCELERATED_ACTIVATION_ITEMS>

describe('Accelerated raster lifecycle recognition', () => {
  it('keeps the client-safe lifecycle ID set aligned with the activation allowlist', () => {
    expect([...ACCELERATED_VISUAL_IDS].sort()).toEqual([...ids].sort())
  })

  it('rejects legacy Instagram activation without live calendar evidence', () => {
    const id = '34471e82-2cb4-4e06-b3ec-d48f9739bb0f'
    const item = fixture(id)
    item.scheduled_for = item.rag_context.accelerated_campaign_activation.scheduled_for = '2026-11-20T23:00:00.000Z'
    item.rag_context.platform_submission_gate.approved_fingerprint = socialReleaseFingerprint(item)
    expect(hasApprovedAcceleratedVisualLifecycleEvidence(item, account('instagram'), ACCELERATED_ACTIVATION_ITEMS[id].copyHash)).toBe(false)
  })

  it.each(ids.filter(id => ACCELERATED_ACTIVATION_ITEMS[id].channel === 'linkedin'))('recognizes only exact activation evidence for %s', id => {
    const item = fixture(id), config = account(ACCELERATED_ACTIVATION_ITEMS[id].channel)
    const hash = ACCELERATED_ACTIVATION_ITEMS[id].copyHash
    expect(hasApprovedAcceleratedVisualLifecycleEvidence(item, config, hash)).toBe(true)
    expect(hasSocialContentVisualPrerequisites({ ...item, publishes: [{ status: 'pending' }] }, true)).toBe(true)
    expect(deriveSocialContentLifecycleProjection({ item: { ...item, publishes: [{ status: 'pending' }] }, acceleratedVisualEvidenceApproved: true }).steps.visuals.state).toBe('approved')
    expect(hasApprovedAcceleratedVisualLifecycleEvidence({ ...item, updated_at: 'trigger-owned-new-version', publishes: [{ status: 'pending' }] }, config, hash)).toBe(true)
    expect(hasApprovedAcceleratedVisualLifecycleEvidence({ ...item, scheduled_for: expectedIso(id) }, config, hash)).toBe(true)
    const storedOffset: Record<string, any> = { ...item, scheduled_for: expectedIso(id) }
    storedOffset.rag_context = { ...item.rag_context, platform_submission_gate: {
      ...item.rag_context.platform_submission_gate,
      approved_fingerprint: socialReleaseFingerprint(storedOffset),
    } }
    expect(hasCurrentSocialReleaseApproval(storedOffset)).toBe(true)
    expect(hasApprovedAcceleratedVisualLifecycleEvidence(storedOffset, config, hash)).toBe(true)
    expect(hasApprovedAcceleratedVisualLifecycleEvidence({ ...storedOffset, scheduled_for: ACCELERATED_ACTIVATION_ITEMS[id].scheduledFor }, config, hash)).toBe(true)
  })

  it.each(ids)('fails closed on URL, hash, account, fee, and fingerprint drift for %s', id => {
    const item = fixture(id), config = account(ACCELERATED_ACTIVATION_ITEMS[id].channel), hash = ACCELERATED_ACTIVATION_ITEMS[id].copyHash
    const check = (changed: Record<string, any>, cfg: Record<string, any> | null = config, copyHash: string = hash) => hasApprovedAcceleratedVisualLifecycleEvidence(changed, cfg, copyHash)
    expect(check(item, config, 'wrong-copy-hash')).toBe(false)
    expect(check({ ...item, image_url: 'https://example.com/changed.png' })).toBe(false)
    expect(check({ ...item, carousel_slide_urls: ['https://example.com/changed.png'] })).toBe(false)
    expect(check({ ...item, rag_context: { ...item.rag_context, accelerated_campaign_activation: { ...item.rag_context.accelerated_campaign_activation, asset_sha256: ['wrong'] } } })).toBe(false)
    expect(check({ ...item, post_text: 'Changed after approval' })).toBe(false)
    expect(check({ ...item, rag_context: { ...item.rag_context, accelerated_campaign_activation: null } })).toBe(false)
    expect(check({ ...item, rag_context: { ...item.rag_context, platform_submission_gate: null } })).toBe(false)
    expect(check(item, null)).toBe(false)
    const legacyFlags = { ...item, rag_context: { ...item.rag_context, section_gate_reviews: {
      visual_assets: { status: 'approved' }, asset_packet: { status: 'approved' }, privacy: { status: 'approved' },
    }, accelerated_campaign_activation: { ...item.rag_context.accelerated_campaign_activation, asset_sha256: ['wrong'] } } }
    expect(hasSocialContentVisualPrerequisites(legacyFlags, check(legacyFlags))).toBe(false)
    expect(check(item, { ...config, is_active: false })).toBe(false)
    expect(check(item, { ...config, settings: { ...config.settings, campaign_zero_fee_verified: false } })).toBe(false)
    expect(check({ ...item, scheduled_for: '2026-11-20T15:00:01+00:00' })).toBe(false)
  })

  it('leaves X and unrelated records on their existing lifecycle path', () => {
    const item = fixture(ids[0])
    expect(hasApprovedAcceleratedVisualLifecycleEvidence({ ...item, id: ACCELERATED_EXCLUDED_X_ID }, account('linkedin'), ACCELERATED_ACTIVATION_ITEMS[ids[0]].copyHash)).toBe(false)
    expect(hasSocialContentVisualPrerequisites({ ...item, id: ACCELERATED_EXCLUDED_X_ID }, true)).toBe(false)
    expect(hasApprovedAcceleratedVisualLifecycleEvidence({ ...item, id: 'unrelated' }, account('linkedin'), ACCELERATED_ACTIVATION_ITEMS[ids[0]].copyHash)).toBe(false)
    expect(hasSocialContentVisualPrerequisites({ ...item, id: 'unrelated' }, true)).toBe(false)
    const unrelated = { id: 'unrelated', status: 'scheduled' as const, platform: 'linkedin' as const,
      target_platforms: ['linkedin' as const], image_url: 'https://example.com/visual.png',
      rag_context: { section_gate_reviews: { visual_assets: { status: 'approved' }, asset_packet: { status: 'approved' }, privacy: { status: 'approved' } } } }
    expect(hasSocialContentVisualPrerequisites(unrelated)).toBe(true)
    expect(hasSocialContentVisualPrerequisites({ ...unrelated, rag_context: {} })).toBe(false)
    expect(hasSocialContentVisualPrerequisites({ id: ACCELERATED_EXCLUDED_X_ID, status: 'draft', platform: 'x', target_platforms: ['x'], rag_context: {
      x_batch_approval: { status: 'approved', approved_scope: ['copy', 'source_distance_review', 'privacy_review'] },
      privacy_review: { status: 'approved' }, source_distance_review: { status: 'approved' },
    } })).toBe(true)
  })
})

function expectedIso(id: keyof typeof ACCELERATED_ACTIVATION_ITEMS) {
  return ACCELERATED_ACTIVATION_ITEMS[id].scheduledFor!.replace('.000Z', '+00:00')
}

function currentAminaFixture() {
  const assets = approvedRasterHashes(8)
  const receipt = (key: string, payload: Record<string, unknown> = {}) => ({
    receipt_id: `instagram:${CURRENT_AMINA_CONTENT_ID}:${key}:${CURRENT_AMINA_VISUAL_PACKET_ID}`,
    status: 'approved',
    content_updated_at: CURRENT_AMINA_CONTENT_UPDATED_AT,
    receipt_payload: {
      packet_id: CURRENT_AMINA_SOURCE_PACKET_ID,
      readiness_packet_id: CURRENT_AMINA_VISUAL_PACKET_ID,
      content_updated_at: CURRENT_AMINA_CONTENT_UPDATED_AT,
      external_execution: false,
      source_manifest_sha256: manifest,
      ...payload,
    },
  })
  return {
    id: CURRENT_AMINA_CONTENT_ID,
    status: 'approved',
    platform: 'instagram',
    target_platforms: ['instagram'],
    scheduled_for: null,
    updated_at: CURRENT_AMINA_CONTENT_UPDATED_AT,
    rag_context: {
      external_execution_enabled: false,
      mobile_decision_review: {
        packet_id: CURRENT_AMINA_VISUAL_PACKET_ID,
        source_packet_id: CURRENT_AMINA_SOURCE_PACKET_ID,
        content_id: CURRENT_AMINA_CONTENT_ID,
        content_updated_at: CURRENT_AMINA_CONTENT_UPDATED_AT,
        current_gate: 'platform_submission',
        next_gate: CURRENT_AMINA_NEXT_GATE,
        external_execution: false,
        source_manifest_sha256: manifest,
        asset_sha256s: assets,
        receipts: {
          source: receipt('source'),
          voice: receipt('voice'),
          framework: receipt('framework'),
          privacy: receipt('privacy'),
          visual: receipt('visual', { asset_count: 8, carousel_asset_count: 8, asset_sha256s: assets }),
          challenger: receipt('challenger'),
        },
      },
    },
  } as Record<string, any>
}

describe('Current Amina visual projection recognition', () => {
  it('recognizes the current replacement packet without requiring execution configuration', () => {
    expect(hasCurrentAminaVisualReviewProjection(currentAminaFixture())).toBe(true)
  })

  it.each([
    ['stale content version', (item: Record<string, any>) => { item.updated_at = '2026-12-14T12:59:00Z' }],
    ['wrong packet', (item: Record<string, any>) => { item.rag_context.mobile_decision_review.packet_id = 'old-packet' }],
    ['wrong manifest', (item: Record<string, any>) => { item.rag_context.mobile_decision_review.source_manifest_sha256 = 'wrong' }],
    ['changed asset hash', (item: Record<string, any>) => { item.rag_context.mobile_decision_review.receipts.visual.receipt_payload.asset_sha256s[0] = 'wrong' }],
    ['execution enabled', (item: Record<string, any>) => { item.rag_context.external_execution_enabled = true }],
    ['scheduled item', (item: Record<string, any>) => { item.scheduled_for = '2026-12-15T15:00:00Z' }],
  ])('fails closed on %s', (_label, mutate) => {
    const item = currentAminaFixture()
    mutate(item)
    expect(hasCurrentAminaVisualReviewProjection(item)).toBe(false)
  })
})
