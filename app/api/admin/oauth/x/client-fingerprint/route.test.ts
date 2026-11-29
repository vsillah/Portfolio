import { createHash } from 'crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), isAuthError: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({
  verifyAdmin: mocks.verifyAdmin,
  isAuthError: mocks.isAuthError,
}))

import { GET } from './route'

const originalPrimary = process.env.X_CLIENT_ID
const originalAlias = process.env.TWITTER_CLIENT_ID
const request = () => new NextRequest('http://localhost/api/admin/oauth/x/client-fingerprint')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

describe('GET /api/admin/oauth/x/client-fingerprint', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.X_CLIENT_ID
    delete process.env.TWITTER_CLIENT_ID
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin' }, isAdmin: true })
    mocks.isAuthError.mockImplementation((value) => 'error' in value)
  })

  afterEach(() => {
    if (originalPrimary === undefined) delete process.env.X_CLIENT_ID
    else process.env.X_CLIENT_ID = originalPrimary
    if (originalAlias === undefined) delete process.env.TWITTER_CLIENT_ID
    else process.env.TWITTER_CLIENT_ID = originalAlias
    vi.restoreAllMocks()
  })

  it.each([
    [401, 'Authentication required'],
    [403, 'Admin access required'],
  ])('rejects a %i caller before reading credentials', async (status, error) => {
    process.env.X_CLIENT_ID = 'private-client-id'
    mocks.verifyAdmin.mockResolvedValue({ error: 'private-client-id', status })
    const response = await GET(request())
    expect(response.status).toBe(status)
    expect(await response.json()).toEqual({ error })
    expect(response.headers.get('Cache-Control')).toContain('no-store')
  })

  it('hashes the primary value exactly and prefers it when the alias agrees', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw new Error('unexpected provider call') })
    process.env.X_CLIENT_ID = 'x-client-id'
    process.env.TWITTER_CLIENT_ID = 'x-client-id'
    const response = await GET(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ sha256: digest('x-client-id'), envVar: 'X_CLIENT_ID' })
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(log).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('selects the alias only when the primary is absent', async () => {
    process.env.TWITTER_CLIENT_ID = 'alias-client-id'
    const response = await GET(request())
    expect(await response.json()).toEqual({ sha256: digest('alias-client-id'), envVar: 'TWITTER_CLIENT_ID' })
  })

  it('fails closed on conflicting values without returning either value', async () => {
    process.env.X_CLIENT_ID = 'primary-private'
    process.env.TWITTER_CLIENT_ID = 'alias-private'
    const response = await GET(request())
    expect(response.status).toBe(409)
    const body = JSON.stringify(await response.json())
    expect(body).toBe('{"error":"X OAuth client configuration is ambiguous"}')
    expect(body).not.toContain('primary-private')
    expect(body).not.toContain('alias-private')
  })

  it.each([' ', ' value ', '\n'])('rejects malformed primary configuration', async (value) => {
    process.env.X_CLIENT_ID = value
    process.env.TWITTER_CLIENT_ID = 'alias-private'
    const response = await GET(request())
    expect(response.status).toBe(409)
    expect(JSON.stringify(await response.json())).not.toContain('alias-private')
  })

  it('fails closed when neither value exists', async () => {
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'X OAuth client configuration is unavailable' })
  })

  it('returns a fixed, unlogged error and makes no provider or write call', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw new Error('unexpected provider call') })
    mocks.verifyAdmin.mockRejectedValue(new Error('private-client-id'))
    const response = await GET(request())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'X OAuth client diagnostic unavailable' })
    expect(log).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
