import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { reviewApprovedRealContactInvitation } from '@/lib/sms-consent-real-contact-issuer'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status, headers })
  if (process.env.SMS_CONSENT_REAL_ISSUER_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Invitation review inactive' }, { status: 404, headers })
  }
  let body: unknown
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers }) }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).join(',') !== 'approvalId' ||
      typeof (body as Record<string, unknown>).approvalId !== 'string') {
    return NextResponse.json({ error: 'Exact approval ID required' }, { status: 400, headers })
  }
  try {
    const result = await reviewApprovedRealContactInvitation({ adminId: auth.user.id,
      approvalId: (body as { approvalId: string }).approvalId })
    return NextResponse.json(result, { status: result.ok ? 200 : 409, headers })
  } catch {
    return NextResponse.json({ error: 'Invitation review unavailable' }, { status: 503, headers })
  }
}
