import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SmsInvitationRedemptionQa from './SmsInvitationRedemptionQa'

afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); })

describe('synthetic recipient redemption', () => {
  it('keeps the one-time form and captured token through Strict Mode effect replay', async () => {
    const token = 's'.repeat(43)
    window.history.replaceState(null, '', `/sms-opt-in?qa=1#invite=${token}`)
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ state: 'pending_verification' }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<StrictMode><SmsInvitationRedemptionQa /></StrictMode>)
    expect(window.location.hash).toBe('')
    const submit = screen.getByRole('button', { name: 'Record my choice' })
    expect(submit).toBeDisabled()
    expect(screen.queryByText('No active invitation is available. Request a new link from the sender.')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Synthetic mobile number'), { target: { value: '+12025550123' } })
    fireEvent.click(screen.getByLabelText('I control this mobile number.'))
    fireEvent.click(screen.getByLabelText('I agree to the SMS disclosure above.'))
    await act(async () => { fireEvent.click(submit) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).token).toBe(token)
    expect(screen.queryByText(token)).not.toBeInTheDocument()
  })

  it('strips the one-time token from history and keeps the action blocked until both choices are made', async () => {
    const token = 'a'.repeat(43)
    window.history.replaceState(null, '', `/sms-opt-in?qa=1#invite=${token}`)
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ state: 'pending_verification' }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<SmsInvitationRedemptionQa />)
    expect(window.location.hash).toBe('')
    const submit = screen.getByRole('button', { name: 'Record my choice' })
    expect(submit).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Synthetic mobile number'), { target: { value: '+12025550123' } })
    fireEvent.click(screen.getByLabelText('I control this mobile number.'))
    fireEvent.click(screen.getByLabelText('I agree to the SMS disclosure above.'))
    expect(submit).toBeEnabled()
    await act(async () => { fireEvent.click(submit) })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body).toMatchObject({ token, phone: '+12025550123', ownershipAttested: true, consentSelected: true })
    expect(body).not.toHaveProperty('contactId')
    expect(screen.getByRole('status').textContent).toMatch(/Phone control is still unverified/)
    expect(screen.queryByText(token)).not.toBeInTheDocument()
  })

  it('shows recovery for a missing invitation', () => {
    window.history.replaceState(null, '', '/sms-opt-in?qa=1')
    render(<SmsInvitationRedemptionQa />)
    expect(screen.getByRole('status').textContent).toMatch(/Request a new link/)
    expect(screen.queryByRole('button', { name: 'Record my choice' })).not.toBeInTheDocument()
  })
})
