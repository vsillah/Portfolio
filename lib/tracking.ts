const APPROVED_TRACKING_HOSTS = [
  'ups.com',
  'usps.com',
  'fedex.com',
  'dhl.com',
  'ontrac.com',
  'lasership.com',
  'gls-group.com',
  'canadapost-postescanada.ca',
] as const

function isApprovedTrackingHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return APPROVED_TRACKING_HOSTS.some((approved) => host === approved || host.endsWith(`.${approved}`))
}

/**
 * Only expose HTTPS tracking links hosted by a known carrier.
 * Provider-supplied URLs are otherwise treated as untrusted display data.
 */
export function normalizeTrackingUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null

  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || !isApprovedTrackingHost(url.hostname)) return null
    return url.toString()
  } catch {
    return null
  }
}
