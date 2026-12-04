import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { issueApprovedRealContactInvitation } from '@/lib/sms-consent-real-contact-issuer'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) return NextResponse.json({ error: auth.error }, { status: auth.status, headers })
  // Redemption has its own gate. Real-contact issuance still requires this
  // separately reviewed activation and the immutable server-side approval.
  if (process.env.SMS_CONSENT_REAL_ISSUER_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Issuer inactive' }, { status: 404, headers })
  }
  let body: unknown
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400, headers }) }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).sort().join(',') !== 'approvalId,idempotencyKey' ||
      typeof (body as Record<string, unknown>).approvalId !== 'string' ||
      typeof (body as Record<string, unknown>).idempotencyKey !== 'string') {
    return NextResponse.json({ error: 'Exact approval and request IDs required' }, { status: 400, headers })
  }
  try {
    const result = await issueApprovedRealContactInvitation({ adminId: auth.user.id,
      approvalId: (body as { approvalId: string }).approvalId,
      idempotencyKey: (body as { idempotencyKey: string }).idempotencyKey })
    return NextResponse.json(result, { status: result.ok ? 200 : 409, headers })
  } catch {
    // No request body, recipient data, or fragment enters server logs.
    return NextResponse.json({ error: 'Invitation unavailable' }, { status: 503, headers })
  }
}
