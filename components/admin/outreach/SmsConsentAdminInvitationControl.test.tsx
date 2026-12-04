import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SmsConsentAdminInvitationControl from './SmsConsentAdminInvitationControl'

const mocks = vi.hoisted(() => ({ session: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getCurrentSession: mocks.session }))
const approvalId = '11111111-1111-4111-8111-111111111111'
const digest = 'a'.repeat(64)
const review = { ok: true, approvalId, contactId: 1, contactName: 'Synthetic recipient',
  outreachQueueId: '22222222-2222-4222-8222-222222222222', channel: 'manual_social',
  approvedAt: '2026-12-03T12:00:00Z', expiresAt: '2026-12-04T12:00:00Z', suppressionCheckedAt: '2026-12-03T12:00:00Z',
  invitationMessage: 'Synthetic approved wording',
  messageVersionDigest: digest, originalMessageDigest: digest, recipientIdentityDigest: digest,
  rightsBasisDigest: digest, suppressionReceiptDigest: digest, sendEligible: false, providerCallsEnabled: false }

describe('admin SMS consent invitation control', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.session.mockResolvedValue({ access_token: 'synthetic-session' }); vi.stubGlobal('fetch', vi.fn()) })
  it('does not prefetch or issue on mount and keeps the issuer blocked until exact review and confirmation', async () => {
    render(<SmsConsentAdminInvitationControl />)
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: 'Prepare one invitation link' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: /Immutable approval ID/ }), { target: { value: approvalId } })
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => review } as Response)
    fireEvent.click(screen.getByRole('button', { name: 'Review approval' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Prepare one invitation link' })).toBeDisabled())
    expect(screen.getByText('Synthetic approved wording')).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledWith('/api/admin/outreach/sms-consent-invitations/review', expect.objectContaining({
      method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: expect.objectContaining({ Authorization: 'Bearer synthetic-session' }), body: JSON.stringify({ approvalId }) }))
    fireEvent.click(screen.getByRole('checkbox'))
    vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, oneTimeUrlFragment: '/sms-opt-in#invite=synthetic-token', providerCalls: 0, sends: 0 }) } as Response)
    fireEvent.click(screen.getByRole('button', { name: 'Prepare one invitation link' }))
    await waitFor(() => expect(screen.getByText('/sms-opt-in#invite=synthetic-token')).toBeInTheDocument())
    expect(screen.getAllByText('/sms-opt-in#invite=synthetic-token')).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(2)
    const call = vi.mocked(fetch).mock.calls[1]
    expect(call[0]).toBe('/api/admin/outreach/sms-consent-invitations')
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ approvalId, idempotencyKey: expect.any(String) })
    expect(screen.queryByRole('button', { name: /send|deliver|schedule/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Clear link' }))
    expect(screen.queryByText('/sms-opt-in#invite=synthetic-token')).not.toBeInTheDocument()
  })
  it('fails closed when the session or issuer is unavailable', async () => {
    mocks.session.mockResolvedValueOnce(null)
    render(<SmsConsentAdminInvitationControl />)
    fireEvent.change(screen.getByRole('textbox', { name: /Immutable approval ID/ }), { target: { value: approvalId } })
    fireEvent.click(screen.getByRole('button', { name: 'Review approval' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Check your admin session'))
    expect(fetch).not.toHaveBeenCalled()
  })
})
