import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  syntheticOnlyRequest: vi.fn(), issueSyntheticInvitation: vi.fn(), redeemSyntheticInvitation: vi.fn(), revokeSyntheticInvitation: vi.fn(),
}))
vi.mock('@/lib/sms-consent-invitation-qa-store', () => mocks)
import { POST } from './route'

const request = (body: unknown, url = 'http://localhost:3000/api/sms-consent-qa') =>
  new NextRequest(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

describe('synthetic SMS invitation API boundary', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.syntheticOnlyRequest.mockReturnValue(true) })

  it('rejects production and non-local requests before any invitation operation', async () => {
    mocks.syntheticOnlyRequest.mockReturnValue(false)
    const response = await POST(request({ action: 'issue', approved: true, contactId: 1, channel: 'reviewed_email', idempotencyKey: crypto.randomUUID() }, 'https://example.com/api/sms-consent-qa'))
    expect(response.status).toBe(404)
    expect(mocks.issueSyntheticInvitation).not.toHaveBeenCalled()
  })

  it('requires exact one-recipient approval and rejects identity injection', async () => {
    for (const body of [
      { action: 'issue', approved: false, contactId: 1, channel: 'reviewed_email', idempotencyKey: crypto.randomUUID() },
      { action: 'issue', approved: true, contactId: 2, channel: 'reviewed_email', idempotencyKey: crypto.randomUUID() },
      { action: 'issue', approved: true, contactId: 1, channel: 'reviewed_email', idempotencyKey: crypto.randomUUID(), contactKey: crypto.randomUUID() },
      { action: 'redeem', token: 'x'.repeat(43), phone: '+12025550123', ownershipAttested: true, consentSelected: true, disclosureVersion: 'v1', contactId: 2 },
    ]) expect((await POST(request(body))).status).toBe(400)
    expect(mocks.issueSyntheticInvitation).not.toHaveBeenCalled()
    expect(mocks.redeemSyntheticInvitation).not.toHaveBeenCalled()
  })

  it('passes one-time URL only in an uncached synthetic response', async () => {
    mocks.issueSyntheticInvitation.mockResolvedValue({ ok: true, invitationId: 'test', oneTimeUrlFragment: '/sms-opt-in#invite=opaque', expiresAt: '2026-12-10T00:00:00Z', providerCalls: 0, sends: 0 })
    const response = await POST(request({ action: 'issue', approved: true, contactId: 1, channel: 'reviewed_email', idempotencyKey: crypto.randomUUID() }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(await response.json()).toMatchObject({ providerCalls: 0, sends: 0 })
  })
})
