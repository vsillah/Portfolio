export const INSTAGRAM_HANDOFF_READINESS_QA_ID = 'instagram-handoff-readiness-qa'
export const INSTAGRAM_HANDOFF_READINESS_QA_ROUTE = `/admin/social-content/${INSTAGRAM_HANDOFF_READINESS_QA_ID}`
export const INSTAGRAM_HANDOFF_READINESS_QA_ASSET = '/review-assets/social-content/instagram-handoff-readiness/handoff-receipt.png'
export const INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256 = 'sha256:c40af8562bc11dff92517f051720de92bb434671f5b9e8a7d521dd3aaf90f351'
export const INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SOURCE = '/amadutown-logo-upscaled.png'
export const INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SHA256 = 'sha256:42ea112b3079301524e102696a6d7db0d8700323fe924b6725ad8badee32a165'

export function isInstagramHandoffReadinessFixture(id: string, environment = process.env.NODE_ENV): boolean {
  return environment !== 'production' && id === INSTAGRAM_HANDOFF_READINESS_QA_ID
}

export function isInstagramHandoffReadinessFixturePath(pathname: string | null, environment = process.env.NODE_ENV): boolean {
  return environment !== 'production' && pathname === INSTAGRAM_HANDOFF_READINESS_QA_ROUTE
}
