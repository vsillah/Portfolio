import type { SocialPlatform } from './social-content'

export function socialContentReviewProjection(platform: SocialPlatform) {
  if (platform === 'instagram') return {
    lengthGuidance: 'Instagram: review the caption and carousel together; keep the opening clear and the alt text specific.',
    previewLabel: 'Instagram Preview',
    previewAriaLabel: 'Instagram post preview',
    previewCanvas: 'instagram-post-preview',
  }
  if (platform === 'linkedin') return {
    lengthGuidance: 'LinkedIn optimal: 150-300 words',
    previewLabel: 'LinkedIn Preview',
    previewAriaLabel: 'LinkedIn post preview',
    previewCanvas: 'linkedin-post-preview',
  }
  return {
    lengthGuidance: 'Review the final copy against this channel’s format and source evidence.',
    previewLabel: `${platform.charAt(0).toUpperCase()}${platform.slice(1)} Preview`,
    previewAriaLabel: `${platform} post preview`,
    previewCanvas: `${platform}-post-preview`,
  }
}
