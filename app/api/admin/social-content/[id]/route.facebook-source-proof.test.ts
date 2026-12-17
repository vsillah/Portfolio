import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { facebookCommentRefreshQaFixture } from '@/lib/social-comment-refresh-qa-fixture'

const mocks = vi.hoisted(() => ({
  from: vi.fn(), project: vi.fn(), defaults: vi.fn(), config: vi.fn(),
}))
vi.mock('@/lib/auth-server', () => ({
  verifyAdmin: async () => ({ user: { id: 'owner-1' }, isAdmin: true }),
  isAuthError: (result: unknown) => Boolean(result && typeof result === 'object' && 'error' in result),
}))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/social-facebook-source-proof', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/social-facebook-source-proof')>()),
  projectFacebookSourceProof: mocks.project,
}))
vi.mock('@/lib/social-content-recorded-decision', () => ({ readVerifiedSocialContentDecisionReceipt: async () => null }))
vi.mock('@/lib/social-calendar-preparation', () => ({ projectSocialCalendarPreparation: () => null }))
vi.mock('@/lib/social-schedule-recovery', () => ({
  createSupabaseSocialScheduleRecoveryRepository: () => ({ readRecoveryItems: async () => [] }),
  buildScheduleRecoveryProjection: () => null,
}))
vi.mock('@/lib/heygen-config', () => ({
  getHeyGenDefaults: mocks.defaults, getHeyGenConfigByType: mocks.config,
}))
vi.mock('@/lib/social-video-production', () => ({
  getSocialVideoProductionState: () => null,
  buildSocialVideoProductionProjection: () => null,
}))

import { GET } from './route'

function setup(source: string) {
  const item = { ...facebookCommentRefreshQaFixture(), status: 'draft', published_at: null,
    platform_post_id: null, platform: 'facebook', target_platforms: ['facebook'], publishes: [],
    rag_context: { source, calendar_item_id: 'synthetic-calendar', channel: 'facebook',
      calendar_metadata: { open_brain_receipt_id: 'synthetic-source', facebook_evidence: {} } } }
  mocks.from.mockImplementation((table: string) => {
    const query = {
      select: () => query, eq: () => query, order: () => query, limit: () => query,
      single: async () => ({ data: table === 'social_content_queue' ? item : null, error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
    }
    return query
  })
  mocks.defaults.mockResolvedValue({})
  mocks.config.mockResolvedValue([])
  mocks.project.mockResolvedValue({ status: 'blocked', saved_version: item.updated_at,
    next_action: 'Refresh the owner-approved source.' })
  return item
}

describe('Social Content GET Facebook source projection', () => {
  it('attaches the read-only server projection to a scoped draft without writes', async () => {
    vi.clearAllMocks()
    const item = setup('social_content_calendar_authorization')
    const response = await GET(new NextRequest(`http://localhost/api/admin/social-content/${item.id}`), { params: { id: item.id } })
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(mocks.project).toHaveBeenCalledWith(expect.anything(), {
      queue: item, ownerId: 'owner-1', now: expect.any(Date),
    })
    expect(body.item.facebook_source_proof).toEqual({ status: 'blocked', saved_version: item.updated_at,
      next_action: 'Refresh the owner-approved source.' })
    expect(mocks.from.mock.calls.map(call => call[0])).toEqual(expect.arrayContaining([
      'social_content_queue', 'social_content_publishes', 'social_content_calendar_items',
    ]))
    expect(mocks.from.mock.calls.every(call => !['social_content_config', 'provider_credentials'].includes(call[0]))).toBe(true)
  })

  it('leaves a manual Facebook draft outside the protected source projection', async () => {
    vi.clearAllMocks()
    const item = setup('manual')
    delete (item.rag_context as Record<string, unknown>).calendar_item_id
    delete (item.rag_context as Record<string, unknown>).calendar_metadata
    const response = await GET(new NextRequest(`http://localhost/api/admin/social-content/${item.id}`), { params: { id: item.id } })
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(mocks.project).not.toHaveBeenCalled()
    expect(body.item.facebook_source_proof).toBeUndefined()
  })
})
