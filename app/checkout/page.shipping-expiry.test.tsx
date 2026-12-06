import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CheckoutPage from './page'

vi.mock('next/navigation', () => {
  const router = { push: vi.fn(), refresh: vi.fn() }
  return { useRouter: () => router }
})
vi.mock('framer-motion', () => ({ motion: { div: 'div' } }))
vi.mock('@/lib/auth', () => ({ getCurrentSession: vi.fn() }))
vi.mock('@/components/AuthProvider', () => ({ useAuth: () => ({
  user: { id: 'synthetic-customer', email: 'synthetic@invalid.example' },
  session: { access_token: 'synthetic-token' },
  loading: false,
}) }))
vi.mock('@/hooks/useCampaignEligibility', () => ({ useCampaignEligibility: () => ({ campaigns: [], loaded: true }) }))
vi.mock('@/lib/cart', () => ({
  getCart: () => [{ itemType: 'product', productId: 7, variantId: 9, quantity: 1 }],
  isServiceItem: () => false,
  saveCart: vi.fn(), clearCart: vi.fn(), updateCartItemQuantity: vi.fn(),
  updateServiceQuantity: vi.fn(), removeFromCart: vi.fn(), removeServiceFromCart: vi.fn(),
}))
vi.mock('@/components/checkout/AddressAutocomplete', () => ({ default: ({ value, onChange, placeholder }: {
  value: string; onChange: (value: string) => void; placeholder: string
}) => <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} /> }))
vi.mock('@/components/checkout/DiscountCodeForm', () => ({ default: () => null }))
vi.mock('@/components/checkout/CampaignEnrollmentBanner', () => ({ default: () => null }))
vi.mock('@/components/checkout/InstallmentOption', () => ({ default: () => null }))
vi.mock('@/components/checkout/OrderSummary', () => ({ default: () => null }))
vi.mock('@/components/ExitIntentPopup', () => ({ default: () => null }))
vi.mock('@/components/ScrollOffer', () => ({ default: () => null }))
vi.mock('@/components/TimeBasedPopup', () => ({ default: () => null }))
vi.mock('@/components/ThemeToggle', () => ({ default: () => null }))

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('checkout shipping quote expiry', () => {
  it('disables payment and reveals retry when a quote expires while checkout is idle', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      calls.push(input)
      if (input.startsWith('/api/products?')) return { ok: true, json: async () => [{
        id: 7, title: 'Synthetic shirt', type: 'physical', price: 25, is_print_on_demand: true,
      }] }
      if (input === '/api/products/7') return { ok: true, json: async () => ({ variants: [{ id: 9, price: 25, name: 'Standard' }] }) }
      if (input === '/api/user/profile') return { ok: true, json: async () => ({ profile: {} }) }
      if (input === '/api/address/manual-review/status') return { ok: true, json: async () => ({ approved: true }) }
      if (input === '/api/checkout/shipping') return { ok: true, json: async () => ({
        shipping_cost: 5, quote_id: 'synthetic-quote', expires_at: new Date(Date.now() + 2000).toISOString(),
      }) }
      throw new Error(`Unexpected request: ${input}`)
    }))

    render(<CheckoutPage />)
    await screen.findByRole('button', { name: 'Check approval' })
    vi.useFakeTimers({ now: new Date('2026-12-05T12:00:00Z') })
    fireEvent.change(screen.getByPlaceholderText('Start typing your address…'), { target: { value: '1 Fiction Way' } })
    fireEvent.change(screen.getByPlaceholderText('City'), { target: { value: 'Example' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. CA'), { target: { value: 'NY' } })
    fireEvent.change(screen.getByPlaceholderText('ZIP code'), { target: { value: '00000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check approval' }))
    await act(async () => { await Promise.resolve() })
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })

    const payment = screen.getByRole('button', { name: 'Proceed to Payment' })
    expect(payment).toBeEnabled()
    expect(payment).toHaveClass('agent-ops-button-primary')
    expect(screen.queryByRole('button', { name: 'Retry shipping quote' })).not.toBeInTheDocument()

    await act(async () => { await vi.advanceTimersByTimeAsync(2001) })
    expect(payment).toBeDisabled()
    expect(payment).toHaveClass('agent-ops-button-muted')
    expect(payment).toHaveStyle({ backgroundColor: '#334155', color: '#f8fafc', opacity: '1' })
    expect(payment.closest('.agent-ops-command-card')).toHaveStyle({ background: '#121e31' })
    const blocker = screen.getByText(/current shipping quote is unavailable or expired/i)
    expect(blocker).toBeVisible()
    expect(blocker).toHaveClass('text-amber-200')
    expect(payment).toHaveAttribute('aria-describedby', blocker.id)
    expect(screen.getByRole('button', { name: 'Retry shipping quote' })).toBeVisible()
    expect(calls.filter((path) => path === '/api/checkout/shipping')).toHaveLength(1)
    expect(calls.some((path) => path === '/api/checkout' || path.startsWith('/api/payments'))).toBe(false)
  })
})
