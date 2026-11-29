import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import FixtureAwareAuthProvider from './FixtureAwareAuthProvider'
import { INSTAGRAM_HANDOFF_READINESS_QA_ROUTE } from '@/lib/instagram-handoff-readiness-fixture'

const mocks = vi.hoisted(() => ({ pathname: '/admin/social-content/instagram-handoff-readiness-qa', authProvider: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname }))
vi.mock('@/components/AuthProvider', () => ({ AuthProvider: ({ children }: { children: ReactNode }) => { mocks.authProvider(); return <div data-testid="auth-provider">{children}</div> } }))

describe('local fixture auth boundary', () => {
  it('bypasses auth initialization only at the exact local fixture path', () => {
    mocks.pathname = INSTAGRAM_HANDOFF_READINESS_QA_ROUTE
    mocks.authProvider.mockClear()
    render(<FixtureAwareAuthProvider><p>Fixture content</p></FixtureAwareAuthProvider>)
    expect(screen.getByText('Fixture content')).toBeVisible()
    expect(mocks.authProvider).not.toHaveBeenCalled()
  })

  it('preserves auth for other routes', () => {
    mocks.pathname = '/admin/social-content/another-id'
    mocks.authProvider.mockClear()
    render(<FixtureAwareAuthProvider><p>Real route</p></FixtureAwareAuthProvider>)
    expect(screen.getByTestId('auth-provider')).toBeVisible()
    expect(mocks.authProvider).toHaveBeenCalled()
  })

  it('preserves auth in production even on the fixture path', () => {
    mocks.pathname = INSTAGRAM_HANDOFF_READINESS_QA_ROUTE
    mocks.authProvider.mockClear()
    vi.stubEnv('NODE_ENV', 'production')
    try {
      render(<FixtureAwareAuthProvider><p>Production route</p></FixtureAwareAuthProvider>)
      expect(screen.getByTestId('auth-provider')).toBeVisible()
      expect(mocks.authProvider).toHaveBeenCalled()
    } finally { vi.unstubAllEnvs() }
  })
})
