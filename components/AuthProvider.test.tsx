import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from './AuthProvider'
import ProtectedRoute from './ProtectedRoute'

const authMocks = vi.hoisted(() => ({
  getCurrentSession: vi.fn(),
  getCurrentUser: vi.fn(),
  onAuthStateChange: vi.fn(),
  unsubscribe: vi.fn(),
  push: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: authMocks.push }),
}))

vi.mock('@/lib/auth', () => ({
  getCurrentSession: authMocks.getCurrentSession,
  getCurrentUser: authMocks.getCurrentUser,
  onAuthStateChange: authMocks.onAuthStateChange,
}))

function AuthProbe() {
  const { loading, user, session, profile, authError } = useAuth()

  return (
    <div>
      <div data-testid="status">{loading ? 'loading' : 'ready'}</div>
      <div data-testid="user">{user ? 'user' : 'no-user'}</div>
      <div data-testid="session">{session ? 'session' : 'no-session'}</div>
      <div data-testid="profile">{profile ? 'profile' : 'no-profile'}</div>
      <div data-testid="auth-error">{authError ? 'error' : 'clear'}</div>
    </div>
  )
}

describe('AuthProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    authMocks.getCurrentSession.mockReset()
    authMocks.getCurrentUser.mockReset()
    authMocks.onAuthStateChange.mockReset()
    authMocks.unsubscribe.mockReset()
    authMocks.push.mockReset()
    authMocks.onAuthStateChange.mockReturnValue({
      data: {
        subscription: {
          unsubscribe: authMocks.unsubscribe,
        },
      },
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('fails closed when initial session restore stalls', async () => {
    authMocks.getCurrentSession.mockReturnValue(new Promise(() => {}))
    authMocks.getCurrentUser.mockResolvedValue(null)

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    )

    expect(screen.getByTestId('status')).toHaveTextContent('loading')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000)
      await Promise.resolve()
    })

    expect(screen.getByTestId('status')).toHaveTextContent('ready')
    expect(screen.getByTestId('user')).toHaveTextContent('no-user')
    expect(screen.getByTestId('session')).toHaveTextContent('no-session')
    expect(screen.getByTestId('profile')).toHaveTextContent('no-profile')
    expect(screen.getByTestId('auth-error')).toHaveTextContent('error')
  })

  it('persists the replacement session received from an auth state change', async () => {
    let authStateCallback: ((event: string, session: unknown) => Promise<void>) | undefined
    authMocks.getCurrentSession.mockResolvedValue(null)
    authMocks.getCurrentUser.mockResolvedValue(null)
    authMocks.onAuthStateChange.mockImplementation((callback) => {
      authStateCallback = callback
      return {
        data: {
          subscription: {
            unsubscribe: authMocks.unsubscribe,
          },
        },
      }
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ profile: null }),
    }))

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    )

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(authStateCallback).toBeTypeOf('function')

    await act(async () => {
      await authStateCallback?.('TOKEN_REFRESHED', {
        access_token: 'replacement-token',
        user: { id: 'user-1' },
      })
      await vi.advanceTimersByTimeAsync(100)
    })

    expect(screen.getByTestId('user')).toHaveTextContent('user')
    expect(screen.getByTestId('session')).toHaveTextContent('session')
  })

  it.each([
    ['500', { ok: false, status: 500 }],
    ['timeout', null],
  ])('shows the protected retry state when profile verification hits %s', async (_case, result) => {
    const user = { id: 'qa-admin' }
    const session = { access_token: 'qa-token', user }
    authMocks.getCurrentSession.mockResolvedValue(session)
    authMocks.getCurrentUser.mockResolvedValue(user)
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => result
      ? Promise.resolve(result) : new Promise(() => {})))

    render(<AuthProvider><ProtectedRoute requireAdmin><p>Admin content</p></ProtectedRoute></AuthProvider>)

    await act(async () => {
      if (!result) await vi.advanceTimersByTimeAsync(10_000)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(screen.getByRole('alert')).toHaveTextContent('Session verification failed')
    expect(screen.getByRole('button', { name: 'Retry session verification' })).toBeInTheDocument()
    expect(screen.queryByText('Admin content')).not.toBeInTheDocument()
    expect(authMocks.push).not.toHaveBeenCalled()
  })

  it('still renders admin content after a successful persisted profile restore', async () => {
    const user = { id: 'qa-admin' }
    authMocks.getCurrentSession.mockResolvedValue({ access_token: 'qa-token', user })
    authMocks.getCurrentUser.mockResolvedValue(user)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ profile: { id: 'qa-admin', role: 'admin' } }),
    }))

    render(<AuthProvider><ProtectedRoute requireAdmin><p>Admin content</p></ProtectedRoute></AuthProvider>)
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })

    expect(screen.getByText('Admin content')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(authMocks.push).not.toHaveBeenCalled()
  })

  it('keeps an intentional null profile separate from a failed profile request', async () => {
    const user = { id: 'qa-user' }
    authMocks.getCurrentSession.mockResolvedValue({ access_token: 'qa-token', user })
    authMocks.getCurrentUser.mockResolvedValue(user)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ profile: null }),
    }))

    render(<AuthProvider><ProtectedRoute requireAdmin><p>Admin content</p></ProtectedRoute></AuthProvider>)
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })

    expect(screen.getByText('Loading profile...')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Admin content')).not.toBeInTheDocument()
    expect(authMocks.push).not.toHaveBeenCalled()
  })
})
