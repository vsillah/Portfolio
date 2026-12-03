import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SmsConsentInvitationQaControls from './SmsConsentInvitationQaControls'

afterEach(() => vi.unstubAllGlobals())

describe('one-recipient invitation review', () => {
  it('requires preparation and exact approval before issuing a synthetic link', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: true, invitationId: 'synthetic-id', oneTimeUrlFragment: '/sms-opt-in#invite=opaque', expiresAt: '2026-12-10T00:00:00Z' }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<SmsConsentInvitationQaControls />)
    expect(screen.queryByRole('button', { name: 'Approve one invitation' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Prepare one invitation' }))
    const approve = screen.getByRole('button', { name: 'Approve one invitation' })
    expect(approve).toBeDisabled()
    fireEvent.click(screen.getByLabelText('I approve this exact synthetic recipient and invitation.'))
    await act(async () => { fireEvent.click(approve) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ action: 'issue', contactId: 1, channel: 'reviewed_email', approved: true })
    expect(screen.getByRole('link', { name: 'Open one-time recipient link' })).toHaveAttribute('href', '/sms-opt-in?qa=1#invite=opaque')
    expect(screen.getByRole('status').textContent).toMatch(/No message was sent/)
  })
})
