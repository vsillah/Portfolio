import { describe, expect, it } from 'vitest'
import { socialContentReviewProjection } from './social-content-review-projection'

describe('Social Content channel review projection', () => {
  it('uses Instagram labels and caption guidance for Instagram', () => {
    const projection = socialContentReviewProjection('instagram')
    expect(projection.previewLabel).toBe('Instagram Preview')
    expect(projection.previewAriaLabel).toBe('Instagram post preview')
    expect(projection.previewCanvas).toBe('instagram-post-preview')
    expect(projection.lengthGuidance).not.toMatch(/LinkedIn|150-300/)
  })

  it('preserves existing LinkedIn labels and length guidance', () => {
    expect(socialContentReviewProjection('linkedin')).toMatchObject({
      previewLabel: 'LinkedIn Preview',
      previewAriaLabel: 'LinkedIn post preview',
      previewCanvas: 'linkedin-post-preview',
      lengthGuidance: 'LinkedIn optimal: 150-300 words',
    })
  })
})
