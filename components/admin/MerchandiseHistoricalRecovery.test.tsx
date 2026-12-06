import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { MerchandiseHistoricalRecovery } from './MerchandiseHistoricalRecovery'

const mocks = vi.hoisted(() => ({ getCurrentSession: vi.fn() }))
vi.mock('@/lib/auth', () => ({ getCurrentSession: mocks.getCurrentSession }))

describe('historical merchandise recovery synthetic review', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/admin/content/merchandise?historicalQa=synthetic')
    mocks.getCurrentSession.mockReset().mockImplementation(() => { throw new Error('Synthetic review cannot request a session') })
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Synthetic review cannot make requests') }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('shows the three bounded cases and prepares only local review states', async () => {
    render(<MerchandiseHistoricalRecovery synthetic />)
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
    render(<MerchandiseHistoricalRecovery synthetic />)
    await waitFor(() => expect(screen.getByText('Order #202')).toBeInTheDocument())
    expect(screen.getByRole('region', { name: 'Historical merchandise recovery' })).toHaveClass('p-4', 'sm:p-6')
    fireEvent.click(screen.getAllByText('Audit details')[1])
    expect(screen.getByText(/a41f0c2e…/)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('b'.repeat(64))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('ignores a synthetic query on the real admin mount and loads authenticated persisted cases', async () => {
    mocks.getCurrentSession.mockResolvedValue({ access_token: 'fixture-admin-token' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ cases: [] }) }))
    render(<MerchandiseHistoricalRecovery />)
    await waitFor(() => expect(screen.getByText(/No recovery cases/)).toBeInTheDocument())
    expect(screen.queryByText('Synthetic review')).not.toBeInTheDocument()
    expect(screen.queryByText('Order #201')).not.toBeInTheDocument()
    expect(mocks.getCurrentSession).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledWith('/api/admin/merchandise/historical-recovery', {
      headers: { Authorization: 'Bearer fixture-admin-token' }, cache: 'no-store',
    })
  })

  it('binds the synthetic prop only on the development fixture page', () => {
    const adminPage = readFileSync('app/admin/content/merchandise/page.tsx', 'utf8')
    const fixturePage = readFileSync('app/admin/content/merchandise/historical-review/page.tsx', 'utf8')
    expect(adminPage).toContain('<MerchandiseHistoricalRecovery />')
    expect(adminPage).not.toContain('<MerchandiseHistoricalRecovery synthetic')
    expect(fixturePage).toContain('<MerchandiseHistoricalRecovery synthetic />')
    expect(fixturePage).toContain("process.env.NODE_ENV !== 'development'")
  })
})
