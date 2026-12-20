import { createHash } from 'node:crypto'

export type ManualSocialHandoffInput = {
  platform: 'linkedin' | 'facebook'
  profileUrl: string | null
  interactionUrl: string | null
  contactName: string | null
  rationale: string
  identityVerified: boolean
  followUpIntent: boolean
  fingerprint: string
  handoffKey: string
}

function parseSocialUrl(value: unknown): { platform: ManualSocialHandoffInput['platform']; url: URL } | null {
  if (typeof value !== 'string' || !value.trim()) return null
  let url: URL
  try { url = new URL(value.trim()) } catch { throw new Error('Enter a complete HTTPS social URL.') }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('Use a public HTTPS social URL.')
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '')
  const platform = host === 'linkedin.com' ? 'linkedin' : host === 'facebook.com' ? 'facebook' : null
  if (!platform) throw new Error('Use a LinkedIn or Facebook URL for this handoff.')
  url.hostname = host
  url.hash = ''
  return { platform, url }
}

export function parseManualSocialHandoff(body: unknown): ManualSocialHandoffInput {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Enter handoff details.')
  const input = body as Record<string, unknown>
  const profile = parseSocialUrl(input.profileUrl)
  const interaction = parseSocialUrl(input.interactionUrl)
  if (!profile && !interaction) throw new Error('Add a profile URL or interaction permalink.')
  if (profile && interaction && profile.platform !== interaction.platform) throw new Error('The profile and interaction must be on the same platform.')
  const platform = (profile ?? interaction)!.platform
  let profileUrl: string | null = null
  if (profile) {
    const path = profile.url.pathname.replace(/\/+$/, '')
    const valid = platform === 'linkedin'
      ? /^\/in\/[a-z0-9_%.-]+$/i.test(path)
      : /^\/[a-z0-9.]+$/i.test(path) && !/^(posts|groups|events|reel|watch|profile\.php|people|pages)$/i.test(path.slice(1))
    if (!valid) throw new Error('Use a direct person profile URL; an interaction or page URL cannot identify a person.')
    profile.url.search = ''
    profile.url.pathname = path
    profileUrl = profile.url.toString().replace(/\/$/, '')
  }
  let interactionUrl: string | null = null
  if (interaction) {
    const path = interaction.url.pathname.replace(/\/+$/, '')
    const allowedPath = platform === 'linkedin'
      ? /^\/(posts\/[^/]+|feed\/update\/[^/]+)$/i.test(path)
      : /^\/(permalink[.]php|story[.]php|[^/]+\/(posts|videos)\/[^/]+|reel\/[^/]+)$/i.test(path)
    const commentKey = platform === 'linkedin' ? 'commentUrn' : 'comment_id'
    const commentId = interaction.url.searchParams.get(commentKey)?.trim()
    if (!allowedPath || !commentId || commentId.length > 200) throw new Error('Use a direct comment permalink with a comment ID.')
    if (platform === 'facebook' && /\/(permalink|story)[.]php$/i.test(path)
      && (!interaction.url.searchParams.get('story_fbid') || !interaction.url.searchParams.get('id'))) {
      throw new Error('The Facebook permalink needs its post and author IDs.')
    }
    const kept = platform === 'linkedin'
      ? ['commentUrn'] : ['comment_id', 'reply_comment_id', 'story_fbid', 'id']
    const entries = kept.flatMap(key => {
      const value = interaction.url.searchParams.get(key)?.trim()
      return value ? [[key, value] as const] : []
    })
    interaction.url.search = ''
    for (const [key, value] of entries) interaction.url.searchParams.set(key, value)
    interaction.url.pathname = path
    if (interaction.url.toString().length > 1000) throw new Error('Use a shorter direct comment permalink.')
    interactionUrl = interaction.url.toString()
  }
  const contactName = typeof input.contactName === 'string' ? input.contactName.trim().replace(/\s+/g, ' ') : ''
  const rationale = typeof input.rationale === 'string' ? input.rationale.trim() : ''
  if (contactName.length > 160) throw new Error('Keep the contact name under 160 characters.')
  if (rationale.length < 8 || rationale.length > 500) throw new Error('Give a concise follow-up reason (8–500 characters).')
  if (typeof input.identityVerified !== 'boolean' || typeof input.followUpIntent !== 'boolean') throw new Error('Confirm identity and follow-up intent explicitly.')
  const normalized = {
    platform, profileUrl, interactionUrl, contactName: contactName || null, rationale,
    identityVerified: input.identityVerified, followUpIntent: input.followUpIntent,
  }
  const hash = (value: string) => createHash('sha256').update(value).digest('hex')
  return {
    ...normalized,
    fingerprint: hash(JSON.stringify(normalized)),
    handoffKey: hash(JSON.stringify([platform, interactionUrl ?? profileUrl])),
  }
}
