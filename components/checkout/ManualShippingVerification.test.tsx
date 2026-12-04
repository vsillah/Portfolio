import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import ManualShippingVerification from './ManualShippingVerification'

describe('manual shipping verification recovery', () => {
  it('offers a direct support destination without address data in the link', () => {
    render(<ManualShippingVerification />)

    const link = screen.getByRole('link', { name: 'email support to arrange manual verification' })
    expect(link).toHaveAttribute(
      'href',
      'mailto:vambah@amadutown.com?subject=Shipping%20address%20verification',
    )
    expect(link.getAttribute('href')).not.toMatch(/street|city|zip|recipient|body=/i)
    expect(screen.getByRole('status')).toHaveTextContent('Payment remains paused until verification is complete.')
  })

  it('keeps the recovery link reachable by keyboard', async () => {
    const user = userEvent.setup()
    render(<ManualShippingVerification />)

    await user.tab()
    expect(screen.getByRole('link', { name: 'email support to arrange manual verification' })).toHaveFocus()
  })
})
