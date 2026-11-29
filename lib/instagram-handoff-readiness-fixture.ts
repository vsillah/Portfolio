export const INSTAGRAM_HANDOFF_READINESS_QA_ID = 'instagram-handoff-readiness-qa'
export const INSTAGRAM_HANDOFF_READINESS_QA_ROUTE = `/admin/social-content/${INSTAGRAM_HANDOFF_READINESS_QA_ID}`
export const INSTAGRAM_HANDOFF_READINESS_QA_ASSET = '/review-assets/social-content/instagram-handoff-readiness/synthetic-handoff-slide.svg'
export const INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256 = 'sha256:e09082e0bb1a78a95e41c1b2e315df59ffa4f7b8349f215fdc76ef4e277af4b3'

export function isInstagramHandoffReadinessFixture(id: string, environment = process.env.NODE_ENV): boolean {
  return environment !== 'production' && id === INSTAGRAM_HANDOFF_READINESS_QA_ID
}

export function isInstagramHandoffReadinessFixturePath(pathname: string | null, environment = process.env.NODE_ENV): boolean {
  return environment !== 'production' && pathname === INSTAGRAM_HANDOFF_READINESS_QA_ROUTE
}
