import { NextRequest, NextResponse } from 'next/server'
import { redeemApprovedRealContactInvitation } from '@/lib/sms-consent-real-contact-redemption'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }
const unavailable = () => NextResponse.json({ ok: false, state: 'blocked', reason: 'invitation_unavailable', providerCalls: 0, sends: 0 }, { status: 409, headers })

export async function POST(request: NextRequest) {
  if (process.env.SMS_CONSENT_REAL_ISSUER_ENABLED !== 'true' ||
      process.env.SMS_CONSENT_REAL_REDEMPTION_ENABLED !== 'true') return unavailable()
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return unavailable()
  let body: unknown
  try { body = await request.json() } catch { return unavailable() }
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).sort().join(',') !== 'consentSelected,disclosureVersion,ownershipAttested,phone,token') return unavailable()
  const input = body as Record<string, unknown>
  if (typeof input.token !== 'string' || typeof input.phone !== 'string' ||
      typeof input.ownershipAttested !== 'boolean' || typeof input.consentSelected !== 'boolean' ||
      typeof input.disclosureVersion !== 'string' || input.phone.length > 40 || input.token.length > 256) return unavailable()
  const result = await redeemApprovedRealContactInvitation({
    token: input.token, phone: input.phone, ownershipAttested: input.ownershipAttested,
    consentSelected: input.consentSelected, disclosureVersion: input.disclosureVersion,
  })
  return NextResponse.json(result, { status: result.ok ? 200 : 409, headers })
}
