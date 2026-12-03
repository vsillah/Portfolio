import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ redeem: vi.fn() }))
vi.mock('@/lib/sms-consent-real-contact-redemption', () => ({ redeemApprovedRealContactInvitation: mocks.redeem }))
import { POST } from './route'

const token = 'A'.repeat(43)
const valid = { token, phone: '+1 202 555 0123', ownershipAttested: true, consentSelected: true,
  disclosureVersion: 'amadutown-sms-opt-in-2026-12-02-v1' }
const request = (body: unknown) => new NextRequest('https://example.test/api/sms-opt-in/redeem', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

describe('public redemption boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('SMS_CONSENT_REAL_ISSUER_ENABLED', 'true')
    vi.stubEnv('SMS_CONSENT_REAL_REDEMPTION_ENABLED', 'true')
  })

  it('keeps issuer and redemption activation independent and off by default', async () => {
    vi.stubEnv('SMS_CONSENT_REAL_ISSUER_ENABLED', '')
    expect((await POST(request(valid))).status).toBe(409)
    vi.stubEnv('SMS_CONSENT_REAL_ISSUER_ENABLED', 'true')
    vi.stubEnv('SMS_CONSENT_REAL_REDEMPTION_ENABLED', '')
    expect((await POST(request(valid))).status).toBe(409)
    expect(mocks.redeem).not.toHaveBeenCalled()
  })

  it('rejects extra identity fields and malformed payloads before storage access', async () => {
    for (const body of [{ ...valid, contactId: 1 }, { ...valid, token: 42 },
      { ...valid, phone: '1'.repeat(41) }, { ...valid, consentSelected: 'true' }, null]) {
      const response = await POST(request(body))
      expect(response.status).toBe(409)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(response.headers.get('referrer-policy')).toBe('no-referrer')
      expect(JSON.stringify(await response.json())).not.toContain(token)
    }
    expect(mocks.redeem).not.toHaveBeenCalled()
  })

  it('passes only one token to the trusted adapter and redacts all responses', async () => {
    mocks.redeem.mockResolvedValueOnce({ ok: true, state: 'pending_verification', providerCalls: 0, sends: 0 })
    const success = await POST(request(valid))
    expect(success.status).toBe(200)
    expect(mocks.redeem).toHaveBeenCalledWith(valid)
    expect(JSON.stringify(await success.json())).not.toContain(token)
    mocks.redeem.mockResolvedValueOnce({ ok: false, state: 'blocked', reason: 'invitation_unavailable', providerCalls: 0, sends: 0 })
    const blocked = await POST(request(valid))
    expect(blocked.status).toBe(409)
    expect(JSON.stringify(await blocked.json())).not.toContain(token)
  })
})
