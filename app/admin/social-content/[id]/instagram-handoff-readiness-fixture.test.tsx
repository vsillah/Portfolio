import { fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'fs'
import { createHash } from 'crypto'
import path from 'path'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SocialContentDetailRoute from './page'
import {
  INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256,
  INSTAGRAM_HANDOFF_READINESS_QA_ID,
  isInstagramHandoffReadinessFixture,
} from '@/lib/instagram-handoff-readiness-fixture'

const mocks = vi.hoisted(() => ({ id: 'instagram-handoff-readiness-qa', protectedRoute: vi.fn() }))
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: mocks.id }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams('rev=synthetic'),
}))
vi.mock('@/components/ProtectedRoute', () => ({
  default: ({ children }: { children: ReactNode }) => { mocks.protectedRoute(children); return <div>Auth gate</div> },
}))
vi.mock('@/lib/auth', () => ({
  getCurrentSession: vi.fn(),
  refreshCurrentSession: vi.fn(),
}))

describe('local Instagram handoff detail fixture', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.id = INSTAGRAM_HANDOFF_READINESS_QA_ID
    vi.stubEnv('NEXT_PUBLIC_QA_SOURCE_COMMIT', 'a'.repeat(40))
    vi.stubGlobal('fetch', vi.fn())
  })
  afterEach(() => vi.unstubAllEnvs())

  it('renders exact synthetic review state without auth, database, or provider reads', () => {
    render(<SocialContentDetailRoute />)
    expect(screen.getByRole('heading', { name: 'What the first agent handoff should prove' })).toBeVisible()
    expect(screen.getByText('Copy quality passed')).toBeVisible()
    expect(screen.getByText('Instagram Preview')).toBeVisible()
    expect(screen.getByText(/Instagram: review the caption and carousel together/)).toBeVisible()
    expect(screen.getByRole('region', { name: 'Instagram post preview' })).toBeVisible()
    const preflight = screen.getByRole('region', { name: 'Instagram carousel preflight' })
    expect(preflight).toHaveTextContent('Ready for review')
    for (const binding of ['Source commit', 'Privacy', 'Rights', 'Capture version', 'Asset hash', 'Instagram format', 'Alt text', 'Rollback']) {
      expect(preflight).toHaveTextContent(binding)
    }
    expect(preflight).toHaveTextContent('a'.repeat(40))
    expect(preflight).toHaveTextContent(INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256)
    expect(mocks.protectedRoute).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps every mutation control disabled and makes no request when clicked', () => {
    render(<SocialContentDetailRoute />)
    const controls = screen.getByRole('region', { name: 'Review-only actions' })
    const buttons = Array.from(controls.querySelectorAll('button'))
    expect(buttons).toHaveLength(6)
    for (const button of buttons) {
      expect(button).toBeDisabled()
      fireEvent.click(button)
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('uses the exact hash of the committed synthetic slide', () => {
    const asset = readFileSync(path.join(process.cwd(), 'public/review-assets/social-content/instagram-handoff-readiness/synthetic-handoff-slide.svg'))
    expect(`sha256:${createHash('sha256').update(asset).digest('hex')}`).toBe(INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256)
  })

  it('excludes the fixture from production and unrelated record IDs', () => {
    expect(isInstagramHandoffReadinessFixture(INSTAGRAM_HANDOFF_READINESS_QA_ID, 'production')).toBe(false)
    expect(isInstagramHandoffReadinessFixture('a-real-record-id', 'test')).toBe(false)
    vi.stubEnv('NODE_ENV', 'production')
    render(<SocialContentDetailRoute />)
    expect(screen.getByText('Auth gate')).toBeVisible()
    expect(screen.queryByText('Instagram Preview')).not.toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })
})
