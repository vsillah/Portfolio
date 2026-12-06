import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MerchandiseHistoricalRecovery } from './MerchandiseHistoricalRecovery'

vi.mock('@/lib/auth', () => ({ getCurrentSession: vi.fn(() => { throw new Error('Synthetic review cannot request a session') }) }))

describe('historical merchandise recovery synthetic review', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/admin/content/merchandise?historicalQa=synthetic')
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Synthetic review cannot make requests') }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows the three bounded cases and prepares only local review states', async () => {
    render(<MerchandiseHistoricalRecovery />)
    await waitFor(() => expect(screen.getByText('Order #201')).toBeInTheDocument())
    expect(screen.getByText('Order #202')).toBeInTheDocument()
    expect(screen.getByText('Order #203')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Create or confirm provider order' })).toHaveLength(3)
    for (const action of screen.getAllByRole('button', { name: 'Create or confirm provider order' })) expect(action).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Prepare draft adoption' }))
    expect(screen.getByText('draft adoption prepared')).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps the mobile review cards wrapping and provider evidence masked', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    render(<MerchandiseHistoricalRecovery />)
    await waitFor(() => expect(screen.getByText('Order #202')).toBeInTheDocument())
    expect(screen.getByRole('region', { name: 'Historical merchandise recovery' })).toHaveClass('p-4', 'sm:p-6')
    fireEvent.click(screen.getAllByText('Audit details')[1])
    expect(screen.getByText(/a41f0c2e…/)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('b'.repeat(64))
    expect(fetch).not.toHaveBeenCalled()
  })
})
