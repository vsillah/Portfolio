export const INSTAGRAM_HANDOFF_READINESS_QA_ID = 'instagram-handoff-readiness-qa'
export const INSTAGRAM_HANDOFF_READINESS_QA_ROUTE = `/admin/social-content/${INSTAGRAM_HANDOFF_READINESS_QA_ID}`
export const INSTAGRAM_HANDOFF_READINESS_QA_ASSET = '/review-assets/social-content/instagram-handoff-readiness/handoff-receipt.png'
export const INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256 = 'sha256:4f40047bc4d1ac22b1330215f17a788d1654a6b3dc6eba76fec2e56989af6158'
export const INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE = '/review-assets/social-content/instagram-handoff-readiness/handoff-receipt-source.svg'
export const INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE_SHA256 = 'sha256:ecbc396d9d47d1a2fcad9f929e30cd7086fdfdcbd5e422d8014163e0e8920839'
export const INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SOURCE = '/amadutown-logo-upscaled.png'
export const INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SHA256 = 'sha256:42ea112b3079301524e102696a6d7db0d8700323fe924b6725ad8badee32a165'

export function isInstagramHandoffReadinessFixture(id: string, environment = process.env.NODE_ENV): boolean {
  return environment !== 'production' && id === INSTAGRAM_HANDOFF_READINESS_QA_ID
}

export function isInstagramHandoffReadinessFixturePath(pathname: string | null, environment = process.env.NODE_ENV): boolean {
  return environment !== 'production' && pathname === INSTAGRAM_HANDOFF_READINESS_QA_ROUTE
}
