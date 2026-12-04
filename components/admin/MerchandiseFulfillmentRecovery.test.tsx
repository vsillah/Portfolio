import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import colors from 'tailwindcss/colors'
import { MerchandiseFulfillmentRecovery } from './MerchandiseFulfillmentRecovery'

function contrast(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const channels = hex.match(/[a-f\d]{2}/gi)!.map((channel) => parseInt(channel, 16) / 255)
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
  }
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}

vi.mock('@/lib/auth', () => ({ getCurrentSession: vi.fn(() => { throw new Error('Synthetic review must not request a session') }) }))

describe('merchandise fulfillment recovery presentation', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/admin/content/merchandise?fulfillmentQa=synthetic')
    document.documentElement.classList.add('light')
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Synthetic review must not fetch') }))
  })

  afterEach(() => {
    document.documentElement.classList.remove('light')
    vi.unstubAllGlobals()
  })

  it('keeps headings, order labels, states, and disabled controls legible on the dark panel in light theme', async () => {
    render(<MerchandiseFulfillmentRecovery />)
    await waitFor(() => expect(screen.getByText('Order #101')).toBeInTheDocument())

    const panel = screen.getByRole('region', { name: 'Fulfillment recovery' })
    expect(panel).toHaveClass('bg-gray-900', 'text-slate-100')
    expect(screen.getByRole('heading', { name: 'Fulfillment recovery' })).toHaveClass('text-white')
    expect(screen.getByText('Order #101')).toHaveClass('text-white')
    expect(screen.getByText('failed')).toHaveClass('text-slate-100')
    expect(contrast(colors.slate[100], colors.gray[900])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colors.slate[100], colors.slate[700])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colors.slate[400], colors.gray[800])).toBeGreaterThanOrEqual(3)
    for (const retry of screen.getAllByRole('button', { name: 'Retry fulfillment' })) {
      expect(retry).toBeDisabled()
      expect(retry).toHaveClass('bg-slate-700', 'text-slate-100', 'border-slate-400')
      expect(retry).not.toHaveClass('opacity-50')
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('preserves wrapping and readable disabled reasons at 390×844', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 })
    render(<MerchandiseFulfillmentRecovery />)
    await waitFor(() => expect(screen.getByText('Order #105')).toBeInTheDocument())

    const panel = screen.getByRole('region', { name: 'Fulfillment recovery' })
    expect(panel).toHaveClass('min-w-0', 'p-4', 'sm:p-6')
    const retry = screen.getAllByRole('button', { name: 'Retry fulfillment' })[0]
    expect(retry).toHaveClass('w-full', 'sm:w-auto')
    expect(retry.parentElement).toHaveClass('flex-wrap')
    const reason = document.getElementById(retry.getAttribute('aria-describedby') || '')
    expect(reason).toHaveClass('min-w-0', 'break-words', 'text-gray-300')
    expect(retry).toBeDisabled()
    expect(fetch).not.toHaveBeenCalled()
  })
})
