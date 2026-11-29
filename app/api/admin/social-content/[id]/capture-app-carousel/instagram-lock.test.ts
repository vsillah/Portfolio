import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), isAuthError: vi.fn(), from: vi.fn(), captureBroll: vi.fn(), renderCarousel: vi.fn(), storageFrom: vi.fn(), update: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: mocks.isAuthError }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from, storage: { from: mocks.storageFrom } } }))
vi.mock('@/lib/playtest-broll', () => ({ captureBroll: mocks.captureBroll }))
vi.mock('@/lib/carousel', () => ({ renderCarousel: mocks.renderCarousel }))

import { POST } from './route'

describe('Instagram screenshot capture lock', () => {
  it.each([
    ['primary Instagram', { platform: 'instagram', target_platforms: ['instagram'] }],
    ['secondary Instagram', { platform: 'linkedin', target_platforms: ['linkedin', 'instagram'] }],
  ])('rejects %s before capture, upload, render, or queue write', async (_, channel) => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'synthetic-admin' }, isAdmin: true })
    mocks.isAuthError.mockReturnValue(false)
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ single: async () => ({ data: { id: 'synthetic-item', ...channel }, error: null }) }) }), update: mocks.update })
    const response = await POST(new NextRequest('http://localhost/api/admin/social-content/synthetic-item/capture-app-carousel', { method: 'POST', body: JSON.stringify({ routes: [{ route: '/admin/social-content/synthetic-item', label: 'Synthetic review' }] }) }), { params: { id: 'synthetic-item' } })
    expect(response.status).toBe(409)
    expect(mocks.captureBroll).not.toHaveBeenCalled()
    expect(mocks.renderCarousel).not.toHaveBeenCalled()
    expect(mocks.storageFrom).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
