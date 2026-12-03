import { NextRequest, NextResponse } from 'next/server'
import { issueSyntheticInvitation, redeemSyntheticInvitation, revokeSyntheticInvitation, syntheticOnlyRequest } from '@/lib/sms-consent-invitation-qa-store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Local synthetic exercise only. No production database, provider or contact access. */
export async function POST(request: NextRequest) {
  if (!syntheticOnlyRequest(request)) return NextResponse.json({ error: 'Unavailable' }, { status: 404 })
  let body: Record<string, unknown>
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  if (body.action === 'issue') {
    if (body.contactId !== 1 || body.channel !== 'reviewed_email' || body.approved !== true ||
        typeof body.idempotencyKey !== 'string' || Object.keys(body).some(k => !['action','contactId','channel','approved','idempotencyKey'].includes(k))) {
      return NextResponse.json({ error: 'Exact synthetic recipient approval required' }, { status: 400 })
    }
    const result = await issueSyntheticInvitation(body.idempotencyKey)
    return NextResponse.json(result, { status: result.ok ? 200 : 409, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
  }
  if (body.action === 'revoke') {
    if (typeof body.invitationId !== 'string' || body.contactId !== 1) return NextResponse.json({ error: 'Exact synthetic invitation required' }, { status: 400 })
    const revoked = await revokeSyntheticInvitation(body.invitationId)
    return NextResponse.json({ revoked, providerCalls: 0, sends: 0 }, { status: revoked ? 200 : 409 })
  }
  if (body.action === 'redeem') {
    if (typeof body.token !== 'string' || typeof body.phone !== 'string' ||
        typeof body.disclosureVersion !== 'string' || typeof body.ownershipAttested !== 'boolean' ||
        typeof body.consentSelected !== 'boolean' || Object.keys(body).some(k => !['action','token','phone','disclosureVersion','ownershipAttested','consentSelected'].includes(k))) {
      return NextResponse.json({ error: 'Invalid redemption request' }, { status: 400 })
    }
    const result = await redeemSyntheticInvitation({ token: body.token, phone: body.phone,
      disclosureVersion: body.disclosureVersion, ownershipAttested: body.ownershipAttested,
      consentSelected: body.consentSelected })
    return NextResponse.json(result, { status: result.ok ? 200 : 409, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
  }
  return NextResponse.json({ error: 'Unsupported action' }, { status: 400 })
}
