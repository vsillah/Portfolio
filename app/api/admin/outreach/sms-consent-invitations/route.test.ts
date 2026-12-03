import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  verifyAdmin: vi.fn(), issue: vi.fn(),
}))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: (v: { error?: string }) => Boolean(v.error) }))
vi.mock('@/lib/sms-consent-real-contact-issuer', () => ({ issueApprovedRealContactInvitation: mocks.issue }))
import { POST } from './route'

const url = 'http://localhost/api/admin/outreach/sms-consent-invitations'
const body = { approvalId: '11111111-1111-4111-8111-111111111111', idempotencyKey: '22222222-2222-4222-8222-222222222222' }
const request = (value: unknown) => new NextRequest(url, { method: 'POST', body: JSON.stringify(value), headers: { 'content-type': 'application/json' } })

describe('real-contact issuer route', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubEnv('SMS_CONSENT_REAL_ISSUER_ENABLED', 'true'); mocks.verifyAdmin.mockResolvedValue({ user: { id: '33333333-3333-4333-8333-333333333333' }, isAdmin: true }) })
  it('remains inactive without an explicit later activation', async () => {
    vi.stubEnv('SMS_CONSENT_REAL_ISSUER_ENABLED', '')
    const response = await POST(request(body))
    expect(response.status).toBe(404)
    expect(mocks.issue).not.toHaveBeenCalled()
  })
  it('blocks unauthenticated and non-admin callers before issuer access', async () => {
    for (const status of [401, 403]) {
      mocks.verifyAdmin.mockResolvedValueOnce({ error: 'Denied', status })
      expect((await POST(request(body))).status).toBe(status)
    }
    expect(mocks.issue).not.toHaveBeenCalled()
  })
  it('rejects client-supplied message, contact, or channel values', async () => {
    const response = await POST(request({ ...body, contactId: 1, invitationMessage: 'Forged' }))
    expect(response.status).toBe(400)
    expect(mocks.issue).not.toHaveBeenCalled()
  })
  it('passes only exact IDs and returns one result with no-store headers', async () => {
    mocks.issue.mockResolvedValueOnce({ ok: true, oneTimeUrlFragment: '/sms-opt-in#invite=synthetic', invitationId: 'id', expiresAt: 'tomorrow', providerCalls: 0, sends: 0 })
    const response = await POST(request(body))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(mocks.issue).toHaveBeenCalledWith({ adminId: '33333333-3333-4333-8333-333333333333', ...body })
    expect(await response.json()).toMatchObject({ providerCalls: 0, sends: 0 })
  })
  it('does not expose thrown errors or retry IDs', async () => {
    mocks.issue.mockRejectedValueOnce(new Error('private recipient and token'))
    const response = await POST(request(body))
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain('private recipient')
  })
})
