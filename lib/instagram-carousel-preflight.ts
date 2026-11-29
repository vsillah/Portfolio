type Route = { route: string; label: string }

type Binding = {
  route?: unknown
  public_claim?: unknown
  source_commit?: unknown
  privacy_receipt?: unknown
  privacy_fixture?: unknown
  rights_status?: unknown
  capture_version?: unknown
  asset_sha256?: unknown
  editable_source?: unknown
  editable_source_sha256?: unknown
  logo_source?: unknown
  logo_source_sha256?: unknown
  instagram_format?: unknown
  alt_text?: unknown
  rollback?: unknown
  expires_at?: unknown
  approved?: unknown
}

export type InstagramCarouselPreflight = {
  status: 'ready_for_review' | 'blocked'
  captureEnabled: false
  blockers: string[]
  routes: Array<{ route: string; label: string; claim: string; blockers: string[] }>
}

const value = (input: unknown) => typeof input === 'string' ? input.trim() : ''
const sha256 = (input: string) => /^sha256:[a-f0-9]{64}$/i.test(input)
const commit = (input: string) => /^[a-f0-9]{40}$/i.test(input)
const safeRoute = (input: string) => /^\/(?:admin\/social-content|admin\/agents)(?:\/|$)/.test(input)
  && !input.startsWith('//') && !/[\\#?]/.test(input)

export function isInstagramCarouselCaptureLocked(item: { platform?: unknown; target_platforms?: unknown }): boolean {
  return item.platform === 'instagram'
    || (Array.isArray(item.target_platforms) && item.target_platforms.includes('instagram'))
}

/** Read-only evidence projection. No return value grants capture or upload authority. */
export function projectInstagramCarouselPreflight(input: {
  routes: Route[]
  bindings: unknown
  postText: string
  sourceCommit: string
  captureVersion: string
  expectedAssetSha256?: string
  expectedEditableSource?: string
  expectedEditableSourceSha256?: string
  expectedLogoSource?: string
  expectedLogoSha256?: string
  now?: string
}): InstagramCarouselPreflight {
  const bindingList: Binding[] = Array.isArray(input.bindings) ? input.bindings : []
  const now = Date.parse(input.now || new Date().toISOString())
  const seen = new Set<string>()
  const routes = input.routes.map(({ route, label }) => {
    const matched = bindingList.filter((binding) => binding && typeof binding === 'object' && value(binding.route) === route)
    const binding = matched[0] || {}
    const claim = value(binding.public_claim)
    const blockers: string[] = []
    if (!safeRoute(route) || seen.has(route)) blockers.push('Route is unsafe or repeated.')
    seen.add(route)
    if (matched.length !== 1) blockers.push('Exactly one evidence binding is required for this route.')
    if (!claim || !input.postText.includes(claim)) blockers.push('Public claim is missing or differs from the approved copy.')
    if (!commit(input.sourceCommit) || value(binding.source_commit) !== input.sourceCommit) blockers.push('Source commit is missing or mismatched.')
    if (value(binding.privacy_fixture) !== 'synthetic' && value(binding.privacy_fixture) !== 'redacted') blockers.push('Synthetic fixture or redaction status is required.')
    if (!value(binding.privacy_receipt)) blockers.push('Privacy receipt is missing.')
    if (value(binding.rights_status) !== 'cleared') blockers.push('Rights clearance is missing.')
    if (!input.captureVersion || value(binding.capture_version) !== input.captureVersion) blockers.push('Capture version is missing or stale.')
    if (!sha256(value(binding.asset_sha256))) blockers.push('Immutable asset hash is missing or invalid.')
    if (input.expectedAssetSha256 && value(binding.asset_sha256) !== input.expectedAssetSha256) blockers.push('Asset hash differs from the approved review asset.')
    if (input.expectedEditableSource && value(binding.editable_source) !== input.expectedEditableSource) blockers.push('Editable source differs from the approved source.')
    if (input.expectedEditableSourceSha256 && (!sha256(value(binding.editable_source_sha256)) || value(binding.editable_source_sha256) !== input.expectedEditableSourceSha256)) blockers.push('Editable source hash is missing or mismatched.')
    if (input.expectedLogoSource && value(binding.logo_source) !== input.expectedLogoSource) blockers.push('Logo source differs from the approved source.')
    if (input.expectedLogoSha256 && (!sha256(value(binding.logo_source_sha256)) || value(binding.logo_source_sha256) !== input.expectedLogoSha256)) blockers.push('Logo source hash is missing or mismatched.')
    if (!['square', 'portrait_4_5'].includes(value(binding.instagram_format))) blockers.push('Instagram format is missing or unsupported.')
    if (!value(binding.alt_text)) blockers.push('Alt text is missing.')
    if (!value(binding.rollback)) blockers.push('Rollback information is missing.')
    const expiry = Date.parse(value(binding.expires_at))
    if (!Number.isFinite(expiry) || !Number.isFinite(now) || expiry <= now) blockers.push('Binding is stale or has no valid expiry.')
    if (binding.approved !== true) blockers.push('Evidence binding is not approved.')
    return { route, label, claim, blockers }
  })
  const blockers = routes.flatMap(({ route, blockers: issues }) => issues.map((issue) => `${route}: ${issue}`))
  if (!routes.length) blockers.push('No screenshot routes are proposed.')
  if (bindingList.length !== routes.length) blockers.push('Binding count does not match proposed route count.')
  return { status: blockers.length ? 'blocked' : 'ready_for_review', captureEnabled: false, blockers, routes }
}
