import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import OrderSummary from './OrderSummary'

const merchandise = {
  cartItems: [{ itemType: 'product' as const, productId: 1, variantId: 46, quantity: 1 }],
  products: { 1: { id: 1, title: 'Premium hoodie', price: 48, image_url: null, is_print_on_demand: true } },
  variants: { 1: [{ id: 46, product_id: 1, printful_variant_id: 24275, size: '2XL', color: 'Black', color_code: '#000000', price: 48, is_available: true, mockup_urls: [] }] },
  subtotal: 48,
  discountAmount: 0,
  activeCampaign: null,
}

describe('merchandise order summary', () => {
  it.each([[1440, 900], [390, 844]])('shows the exact shipping and final amount at %i×%i', (width, height) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
    render(<OrderSummary {...merchandise} shippingCost={8.79} finalTotal={56.79} />)

    expect(screen.getByText('Shipping').parentElement).toHaveTextContent('Shipping$8.79')
    expect(screen.getByText('Total').parentElement).toHaveTextContent('Total$56.79')
    expect(screen.queryByText('$57')).not.toBeInTheDocument()
  })

  it('preserves existing whole-dollar formatting when no merchandise shipping is supplied', () => {
    render(<OrderSummary {...merchandise} finalTotal={48} />)

    expect(screen.queryByText('Shipping')).not.toBeInTheDocument()
    expect(screen.getByText('Total').parentElement).toHaveTextContent('Total$48')
  })
})
