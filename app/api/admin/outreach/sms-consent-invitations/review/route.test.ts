import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), review: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: (value: { error?: string }) => Boolean(value.error) }))
vi.mock('@/lib/sms-consent-real-contact-issuer', () => ({ reviewApprovedRealContactInvitation: mocks.review }))
import { POST } from './route'

const url = 'http://localhost/api/admin/outreach/sms-consent-invitations/review'
const request = (body: unknown) => new NextRequest(url, { method: 'POST', body: JSON.stringify(body) })
const approvalId = '11111111-1111-4111-8111-111111111111'

describe('admin invitation read-only review', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.stubEnv('SMS_CONSENT_REAL_ISSUER_ENABLED', 'true'); mocks.verifyAdmin.mockResolvedValue({ user: { id: '33333333-3333-4333-8333-333333333333' } }) })
  it('requires an admin and active issuer before looking up an approval', async () => {
    mocks.verifyAdmin.mockResolvedValueOnce({ error: 'Denied', status: 403 })
    expect((await POST(request({ approvalId }))).status).toBe(403)
    vi.stubEnv('SMS_CONSENT_REAL_ISSUER_ENABLED', '')
    expect((await POST(request({ approvalId }))).status).toBe(404)
    expect(mocks.review).not.toHaveBeenCalled()
  })
  it('accepts only the approval ID, never client recipient or message fields', async () => {
    expect((await POST(request({ approvalId, contactId: 1 }))).status).toBe(400)
    expect(mocks.review).not.toHaveBeenCalled()
  })
  it('binds the review to the current admin and prevents caching', async () => {
    mocks.review.mockResolvedValue({ ok: true, approvalId, sendEligible: false, providerCallsEnabled: false })
    const response = await POST(request({ approvalId }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(mocks.review).toHaveBeenCalledWith({ adminId: '33333333-3333-4333-8333-333333333333', approvalId })
  })
  it('redacts server errors', async () => {
    mocks.review.mockRejectedValue(new Error('private contact'))
    const response = await POST(request({ approvalId }))
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain('private contact')
  })
})
