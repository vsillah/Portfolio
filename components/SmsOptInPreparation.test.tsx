import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SMS_OPT_IN_DISCLOSURE_VERSION } from '@/lib/sms-opt-in-verification'
import SmsOptInPreparation from './SmsOptInPreparation'

describe('dedicated SMS opt-in route presentation', () => {
  it('shows a complete current disclosure and a closed, accessible verification path', () => {
    render(<SmsOptInPreparation />)
    expect(screen.getByRole('heading', { name: 'SMS opt-in' })).toBeInTheDocument()
    expect(screen.getByText(/Message frequency varies/)).toHaveTextContent(/Message and data rates may apply/)
    expect(screen.getByText(/Message frequency varies/)).toHaveTextContent(/Consent is not required to purchase/)
    expect(screen.getByText(/Message frequency varies/)).toHaveTextContent(/STOP to opt out or HELP for help/)
    expect(screen.getByText(/Message frequency varies/)).toHaveTextContent(/not sold or shared for third-party promotional purposes/)
    expect(screen.getByText(`Disclosure version: ${SMS_OPT_IN_DISCLOSURE_VERSION}`)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/legal/privacy')
    expect(screen.getByRole('link', { name: 'SMS Terms' })).toHaveAttribute('href', '/legal/terms#sms')
    expect(screen.getByLabelText('Mobile number')).toBeDisabled()
    const checkboxes = screen.getAllByRole('checkbox')
    expect(checkboxes).toHaveLength(2)
    for (const checkbox of checkboxes) {
      expect(checkbox).not.toBeChecked()
      expect(checkbox).toBeDisabled()
    }
    expect(screen.getByRole('button', { name: 'Verification unavailable' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /send|confirm|submit/i })).not.toBeInTheDocument()
    expect(screen.getByText(/records interest for review only/)).toBeInTheDocument()
  })
})
