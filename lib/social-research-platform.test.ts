import { describe, expect, it } from 'vitest'
import {
  normalizeResearchPlatform,
  researchPacketDraftFromRecordedEvidence,
  validateSocialResearchSource,
} from './social-content-intelligence'

describe('Facebook research intake', () => {
  it('preserves Facebook as a research platform', () => {
    expect(normalizeResearchPlatform('facebook')).toBe('facebook')
    expect(validateSocialResearchSource({
      url: 'https://www.facebook.com/amadutown/posts/123',
      platform: 'facebook',
    })).toMatchObject({ valid: true, platform: 'facebook', actor_key: null })
    expect(validateSocialResearchSource({
      url: 'https://www.facebook.com/amadutown/posts/123',
    })).toMatchObject({ valid: true, platform: 'facebook' })
  })

  it.each([
    'http://www.facebook.com/amadutown/posts/123',
    'https://example.com/amadutown/posts/123',
    'https://localhost/amadutown/posts/123',
    'https://www.facebook.com/amadutown/posts/123?utm_source=tracking',
    'https://www.facebook.com/groups/123/posts/456',
  ])('rejects a misleading or non-public Facebook URL: %s', (url) => {
    expect(validateSocialResearchSource({ url, platform: 'facebook' }).valid).toBe(false)
  })

  it('rejects an actor on the manual-only Facebook path', () => {
    const result = validateSocialResearchSource({
      url: 'https://www.facebook.com/amadutown/posts/123',
      platform: 'facebook',
      actor_key: 'youtube_video',
    })
    expect(result).toMatchObject({ valid: false, platform: 'facebook' })
  })

  it('rejects both directions of explicit platform mismatch', () => {
    expect(validateSocialResearchSource({
      url: 'https://www.facebook.com/amadutown/posts/123',
      platform: 'linkedin',
    }).valid).toBe(false)
    expect(validateSocialResearchSource({
      url: 'https://www.linkedin.com/posts/example_123',
      platform: 'facebook',
    }).valid).toBe(false)
  })

  it('keeps recorded Facebook conversion bound to the literal platform', () => {
    expect(researchPacketDraftFromRecordedEvidence({
      evidence: {
        source_url: 'https://www.facebook.com/amadutown/posts/pfbid123',
        platform: 'facebook',
        pattern_packet: { hook_structure: 'A bounded public example.' },
      },
      retrievedAt: '2026-12-17T15:00:00.000Z',
    })).toMatchObject({ source_url: 'https://www.facebook.com/amadutown/posts/pfbid123', platform: 'facebook' })
  })
})
