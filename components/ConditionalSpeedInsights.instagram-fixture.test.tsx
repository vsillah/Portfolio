import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ConditionalSpeedInsights from './ConditionalSpeedInsights'
import { INSTAGRAM_HANDOFF_READINESS_QA_ROUTE } from '@/lib/instagram-handoff-readiness-fixture'

const mocks = vi.hoisted(() => ({ pathname: '/admin/social-content/instagram-handoff-readiness-qa', speedInsights: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname }))
vi.mock('@vercel/speed-insights/next', () => ({ SpeedInsights: () => { mocks.speedInsights(); return <div data-testid="speed-insights" /> } }))

describe('local fixture telemetry boundary', () => {
  it('does not mount Speed Insights on the synthetic review route', () => {
    mocks.pathname = INSTAGRAM_HANDOFF_READINESS_QA_ROUTE
    mocks.speedInsights.mockClear()
    render(<ConditionalSpeedInsights />)
    expect(screen.queryByTestId('speed-insights')).not.toBeInTheDocument()
    expect(mocks.speedInsights).not.toHaveBeenCalled()
  })

  it('preserves Speed Insights on other routes', () => {
    mocks.pathname = '/admin/social-content/another-id'
    mocks.speedInsights.mockClear()
    render(<ConditionalSpeedInsights />)
    expect(screen.getByTestId('speed-insights')).toBeVisible()
    expect(mocks.speedInsights).toHaveBeenCalled()
  })
})
