import { createHash } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { isAuthError, verifyAdmin } from '@/lib/auth-server'
import { getXOAuthClientId } from '@/lib/x-oauth'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const responseOptions = { headers: { 'Cache-Control': 'private, no-store, max-age=0' } }

/** Temporary, read-only binding diagnostic. Remove after recording the binding receipt. */
export async function GET(request: NextRequest) {
  try {
    const auth = await verifyAdmin(request)
    if (isAuthError(auth)) {
      const status = auth.status === 403 ? 403 : 401
      return NextResponse.json(
        { error: status === 403 ? 'Admin access required' : 'Authentication required' },
        { ...responseOptions, status }
      )
    }

    const primary = process.env.X_CLIENT_ID
    const alias = process.env.TWITTER_CLIENT_ID
    const valid = (value: string | undefined): value is string =>
      Boolean(value && value === value.trim())

    // The runtime prefers X_CLIENT_ID. Conflicting or malformed aliases make
    // a binding receipt unreliable, so the diagnostic fails closed.
    if ((primary && !valid(primary)) || (alias && !valid(alias)) ||
        (primary && alias && primary !== alias)) {
      return NextResponse.json({ error: 'X OAuth client configuration is ambiguous' },
        { ...responseOptions, status: 409 })
    }

    const clientId = getXOAuthClientId()
    if (!valid(clientId)) {
      return NextResponse.json({ error: 'X OAuth client configuration is unavailable' },
        { ...responseOptions, status: 503 })
    }

    return NextResponse.json({
      sha256: createHash('sha256').update(clientId).digest('hex'),
      envVar: primary ? 'X_CLIENT_ID' : 'TWITTER_CLIENT_ID',
    }, responseOptions)
  } catch {
    // Never log an exception here: credential-bearing runtime errors must stay private.
    return NextResponse.json({ error: 'X OAuth client diagnostic unavailable' },
      { ...responseOptions, status: 500 })
  }
}
