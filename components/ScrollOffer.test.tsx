import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ScrollOffer from './ScrollOffer'

const controls = vi.hoisted(() => ({
  onScroll: null as null | ((percentage: number) => void),
  push: vi.fn(),
}))

vi.mock('@/lib/exitIntent', () => ({
  detectScrollPercentage: (callback: (percentage: number) => void) => {
    controls.onScroll = callback
    return () => { controls.onScroll = null }
  },
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: controls.push }) }))

vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  motion: {
    div: ({ initial, animate, exit, ...props }: { initial?: unknown; animate?: unknown; exit?: unknown; children?: ReactNode; className?: string }) => <div {...props} />,
  },
}))

beforeEach(() => {
  sessionStorage.clear()
  controls.onScroll = null
  controls.push.mockClear()
})

describe('checkout scroll offer layout', () => {
  it('flows after checkout content on narrow screens and keeps its desktop fixed placement', () => {
    render(<ScrollOffer />)
    act(() => controls.onScroll?.(60))

    const panel = screen.getByText('Special Offer: 15% Off!').closest('div.relative.z-40')
    expect(panel).toHaveClass('relative', 'sm:fixed', 'sm:bottom-0', 'sm:left-0', 'sm:right-0')
    expect(panel).not.toHaveClass('fixed', 'bottom-0')
    expect(screen.getByRole('button', { name: 'Close special offer' })).toBeVisible()
  })

  it('preserves the existing claim and dismissal behavior', () => {
    const onApplyDiscount = vi.fn()
    render(<ScrollOffer onApplyDiscount={onApplyDiscount} />)
    act(() => controls.onScroll?.(60))

    fireEvent.click(screen.getByRole('button', { name: 'Claim Discount' }))
    expect(onApplyDiscount).toHaveBeenCalledOnce()
    expect(controls.push).toHaveBeenCalledWith('/checkout')
    expect(screen.queryByText('Special Offer: 15% Off!')).not.toBeInTheDocument()
  })
})
