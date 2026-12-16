import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  verifyAdmin: vi.fn(),
  isAuthError: vi.fn(),
  syncCampaignCalendarForSocialContent: vi.fn(),
  from: vi.fn(),
}))

// Isolate this unit from the independent calendar register lookup.
vi.mock('@/lib/social-calendar-review-gate', () => ({ calendarReviewConflict: async () => null }))
vi.mock('@/lib/auth-server', () => ({
  verifyAdmin: mocks.verifyAdmin,
  isAuthError: mocks.isAuthError,
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: {
    from: mocks.from,
  },
}))

vi.mock('@/lib/social-content-calendar-linkage', () => ({
  syncCampaignCalendarForSocialContent: mocks.syncCampaignCalendarForSocialContent,
}))

import { POST } from './route'
import { releaseStore, releaseVersion, releaseFixture } from '@/lib/social-release-safety.test-fixtures'

function request(body?: unknown) {
  return new NextRequest('http://localhost/api/admin/social-content/social-1/platform-submission', {
    method: 'POST',
    headers: {
      authorization: 'Bearer admin-token',
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify({ expected_updated_at: releaseVersion, ...(body as object) }),
  })
}

function installSupabase({
  item,
  publishes,
  configs,
  fetchError = null,
}: {
  item: Record<string, unknown> | null
  publishes: Array<Record<string, unknown>>
  configs: Array<Record<string, unknown>>
  fetchError?: { code: string; message: string } | null
}) {
  const store = releaseStore({ updated_at: releaseVersion, ...item })
  if (!item) store.tables.social_content_queue = []
  store.tables.social_content_publishes = structuredClone(publishes).map(row => ({ content_id: item?.id, ...row }))
  store.tables.social_content_config = structuredClone(configs)
  const queueUpdate = vi.fn()
  const queueUpdateSingle = vi.fn()
  const publishUpsert = vi.fn()
  mocks.from.mockImplementation((table: string) => {
    const query = store.admin.from(table)
    const update = query.update, upsert = query.upsert, single = query.single
    let updating = false
    query.update = (patch: Record<string, unknown>) => { updating = true; queueUpdate(patch); return update(patch) }
    query.upsert = (...args: any[]) => { publishUpsert(...args); return upsert(...args) }
    query.single = () => { if (updating) queueUpdateSingle(); return fetchError ? Promise.resolve({ data: null, error: fetchError }) : single() }
    return query
  })
  return { publishUpsert, queueUpdate, queueUpdateSingle, store }

}

const lifecycleReadyRagContext = {
  source_packet_path: 'docs/social-content/source-packet.md',
  approval_boundary: 'human gated',
  section_gate_reviews: {
    visual_assets: { status: 'approved' },
    asset_packet: { status: 'approved' },
    privacy: { status: 'approved' },
  },
}

describe('POST /api/admin/social-content/[id]/platform-submission', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin-1' }, isAdmin: true })
    mocks.isAuthError.mockReturnValue(false)
    mocks.syncCampaignCalendarForSocialContent.mockResolvedValue({
      matched: 0,
      updated: 0,
      skipped: false,
      error: null,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each([
    { label: 'unauthenticated requests', authResult: { error: 'Authentication required', status: 401 } },
    { label: 'authenticated non-admin requests', authResult: { error: 'Admin access required', status: 403 } },
  ])('fails closed for $label before database access', async ({ authResult }) => {
    mocks.verifyAdmin.mockResolvedValueOnce(authResult)
    mocks.isAuthError.mockReturnValueOnce(true)
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )
    const adminRequest = request({ platforms: ['linkedin'] })

    const response = await POST(adminRequest, { params: { id: 'social-1' } })

    expect(response.status).toBe(authResult.status)
    await expect(response.json()).resolves.toEqual({ error: authResult.error })
    expect(mocks.verifyAdmin).toHaveBeenCalledWith(adminRequest)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('returns not found without preparing or publishing rows when content is missing', async () => {
    const { publishUpsert, queueUpdate } = installSupabase({
      item: null,
      publishes: [],
      configs: [],
      fetchError: { code: 'PGRST116', message: 'The result contains 0 rows' },
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['linkedin'] }), { params: { id: 'missing-content' } })

    expect(response.status).toBe(404)
    await expect(response.json()).resolves.toEqual({ error: 'Content not found' })
    expect(publishUpsert).not.toHaveBeenCalled()
    expect(queueUpdate).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects draft content before recording or triggering platform submission', async () => {
    const { publishUpsert, queueUpdate } = installSupabase({
      item: {
        id: 'social-1',
        status: 'draft',
        platform: 'linkedin',
        target_platforms: ['linkedin'],
        rag_context: null,
      },
      publishes: [],
      configs: [],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['linkedin'] }), { params: { id: 'social-1' } })

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({
      error: 'Content must be approved before platform submission.',
    })
    expect(publishUpsert).not.toHaveBeenCalled()
    expect(queueUpdate).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects final submission before lifecycle prerequisites and publish-row preparation', async () => {
    const { publishUpsert, queueUpdate } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'linkedin',
        target_platforms: ['linkedin'],
        post_text: 'Post text',
        image_url: 'https://cdn.example.com/image.png',
        video_url: null,
        carousel_slide_urls: null,
        rag_context: null,
      },
      publishes: [
        { platform: 'linkedin', status: 'pending', platform_post_url: null },
      ],
      configs: [],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['linkedin'] }), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body).toEqual(expect.objectContaining({
      error: 'Social Content lifecycle prerequisite blocked.',
      lifecycle_step: 'submit',
      missing_prerequisite: 'context',
    }))
    expect(publishUpsert).not.toHaveBeenCalled()
    expect(queueUpdate).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('rejects a direct Instagram final-gate request while visual review is pending', async () => {
    const { publishUpsert, queueUpdate } = installSupabase({
      item: {
        id: 'social-1', status: 'approved', platform: 'instagram', target_platforms: ['instagram'],
        post_text: 'A synthetic caption.', image_url: null,
        rag_context: { source_packet_path: 'synthetic/source-packet', platform: 'instagram', approval_boundary: 'human gated' },
      },
      publishes: [{ platform: 'instagram', status: 'pending', platform_post_url: null }],
      configs: [],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }))
    const response = await POST(request({ platforms: ['instagram'], submit_after_approval: true }), { params: { id: 'social-1' } })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ missing_prerequisite: 'visuals', lifecycle_step: 'submit' })
    expect(queueUpdate).not.toHaveBeenCalled()
    expect(publishUpsert).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('records final approval and triggers automatic submission for the selected TikTok target', async () => {
    const { publishUpsert, queueUpdate } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'linkedin',
        target_platforms: ['linkedin', 'tiktok'],
        post_text: 'Post text',
        image_url: 'https://cdn.example.com/image.png',
        video_url: 'https://cdn.example.com/video.mp4',
        carousel_slide_urls: null,
        rag_context: lifecycleReadyRagContext,
      },
      publishes: [
        { platform: 'linkedin', status: 'pending', platform_post_url: null },
        { platform: 'tiktok', status: 'pending', platform_post_url: null },
      ],
      configs: [
        {
          platform: 'linkedin',
          is_active: true,
          credentials: { access_token: 'token', author_urn: 'urn:li:person:123' },
          settings: {},
        },
        {
          platform: 'tiktok',
          is_active: true,
          credentials: { access_token: 'token' },
          settings: { creator_info_confirmed: true, source_url_approved: true },
        },
      ],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['tiktok'] }), { params: { id: 'social-1' } })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.submit_triggered).toBe(true)
    expect(publishUpsert).toHaveBeenCalledWith([
      { content_id: 'social-1', platform: 'tiktok', status: 'pending' },
    ], { onConflict: 'content_id,platform', ignoreDuplicates: true })
    expect(queueUpdate).toHaveBeenCalledWith({
      updated_at: expect.any(String),
      rag_context: expect.objectContaining({
        platform_submission_gate: expect.objectContaining({
          status: 'approved',
          approved_by: 'admin-1',
          platforms: ['tiktok'],
        }),
      }),
    })
    expect(mocks.syncCampaignCalendarForSocialContent).toHaveBeenCalledWith({
      admin: { from: mocks.from },
      socialContentId: 'social-1',
      event: expect.objectContaining({
        type: 'platform_submission_approved',
        userId: 'admin-1',
        platforms: ['tiktok'],
        submitAfterApproval: true,
      }),
    })
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost/api/admin/social-content/social-1/publish',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ platforms: ['tiktok'], expected_updated_at: '2026-09-08T00:00:10.001Z' }),
      }),
    )
  })

  it('records Instagram final approval without auto-triggering publish from the readiness gate', async () => {
    const { publishUpsert, queueUpdate } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'instagram',
        target_platforms: ['instagram'],
        post_text: 'Post text',
        image_url: 'https://cdn.example.com/image.png',
        video_url: null,
        carousel_slide_urls: null,
        rag_context: lifecycleReadyRagContext,
      },
      publishes: [
        { platform: 'instagram', status: 'pending', platform_post_url: null },
      ],
      configs: [
        {
          platform: 'instagram',
          is_active: true,
          credentials: { access_token: 'token', ig_user_id: '12345', scope: 'instagram_content_publish' },
          settings: {
            instagram_account_type: 'business', instagram_username: 'amadutown', instagram_content_publish_permission: true,
            meta_page_linked: true,
            app_review_permissions_confirmed: true,
          },
        },
      ],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(
      request({ platforms: ['instagram'], submit_after_approval: true }),
      { params: { id: 'social-1' } },
    )

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.submit_triggered).toBe(false)
    expect(body.auto_submit_blocked_platforms).toEqual(['instagram'])
    expect(body.publish_response).toBeNull()
    expect(publishUpsert).toHaveBeenCalledWith([
      { content_id: 'social-1', platform: 'instagram', status: 'pending' },
    ], { onConflict: 'content_id,platform', ignoreDuplicates: true })
    expect(queueUpdate).toHaveBeenCalledWith(expect.objectContaining({
      rag_context: expect.objectContaining({
        platform_submission_gate: expect.objectContaining({
          status: 'approved',
          platforms: ['instagram'],
          submit_after_approval: false,
          auto_submit_blocked_platforms: ['instagram'],
        }),
      }),
    }))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('records YouTube final approval without auto-triggering upload from the readiness gate', async () => {
    const { publishUpsert, queueUpdate } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'youtube',
        target_platforms: ['youtube'],
        post_text: 'Post text',
        image_url: 'https://cdn.example.com/youtube-thumbnail.png',
        video_url: 'https://cdn.example.com/video.mp4',
        youtube_title: 'YouTube title',
        youtube_description: 'YouTube description',
        carousel_slide_urls: null,
        rag_context: lifecycleReadyRagContext,
      },
      publishes: [
        { platform: 'youtube', status: 'pending', platform_post_url: null },
      ],
      configs: [
        {
          platform: 'youtube',
          is_active: true,
          credentials: { access_token: 'token' },
          settings: { default_privacy: 'unlisted', channel_title: 'AmaduTown' },
        },
      ],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['youtube'], submit_after_approval: true }), { params: { id: 'social-1' } })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.submit_triggered).toBe(false)
    expect(body.auto_submit_blocked_platforms).toEqual(['youtube'])
    expect(publishUpsert).toHaveBeenCalledWith([
      { content_id: 'social-1', platform: 'youtube', status: 'pending' },
    ], { onConflict: 'content_id,platform', ignoreDuplicates: true })
    expect(queueUpdate).toHaveBeenCalledWith(expect.objectContaining({
      rag_context: expect.objectContaining({
        platform_submission_gate: expect.objectContaining({
          status: 'approved',
          platforms: ['youtube'],
          submit_after_approval: false,
          auto_submit_blocked_platforms: ['youtube'],
        }),
      }),
    }))
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('records X final approval and auto-triggers publish when the provider is configured', async () => {
    const { publishUpsert, queueUpdate } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'x',
        target_platforms: ['x'],
        post_text: 'A reviewed X post.',
        image_url: null,
        video_url: null,
        carousel_slide_urls: null,
        rag_context: { ...lifecycleReadyRagContext, x_batch_approval: { status: 'approved', approved_scope: ['copy', 'source_distance_review', 'privacy_review'] }, privacy_review: { status: 'approved' }, source_distance_review: { status: 'approved' } },
      },
      publishes: [
        { platform: 'x', status: 'pending', platform_post_url: null },
      ],
      configs: [
        {
          platform: 'x',
          is_active: true,
          credentials: { access_token: 'token' },
          settings: { profile_handle: 'amadutown', thread_reply_enabled: true },
        },
      ],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['x'], submit_after_approval: true }), { params: { id: 'social-1' } })
    expect(await response.clone().json()).not.toHaveProperty('error')

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.submit_triggered).toBe(true)
    expect(body.auto_submit_blocked_platforms).toEqual([])
    expect(publishUpsert).toHaveBeenCalledWith([
      { content_id: 'social-1', platform: 'x', status: 'pending' },
    ], { onConflict: 'content_id,platform', ignoreDuplicates: true })
    expect(queueUpdate).toHaveBeenCalledWith(expect.objectContaining({
      rag_context: expect.objectContaining({
        platform_submission_gate: expect.objectContaining({
          status: 'approved',
          platforms: ['x'],
          submit_after_approval: true,
          auto_submit_blocked_platforms: [],
        }),
      }),
    }))
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost/api/admin/social-content/social-1/publish',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ platforms: ['x'], expected_updated_at: '2026-09-08T00:00:10.001Z' }),
      }),
    )
  })

  it('does not approve final submission while video redaction items are unresolved', async () => {
    const { publishUpsert, queueUpdateSingle } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'linkedin',
        target_platforms: ['linkedin'],
        post_text: 'Post text',
        image_url: null,
        video_url: 'https://cdn.example.com/video.mp4',
        carousel_slide_urls: null,
        rag_context: {
          production_assets: {
            version: 'social_production_assets_v2',
            video_redaction_manifest: {
              items: [{
                id: 'item-1',
                status: 'pending',
                reviewer_decision: null,
                issue_type: 'email',
                source: 'chronicle',
                original_asset: { label: 'Chronicle', url_or_path: null },
                redacted_asset: null,
                timestamp_ranges: [],
                bounding_boxes: [],
                proposed_action: 'auto_blur',
                confidence: 0.98,
                evidence: 'email@example.com',
              }],
            },
          },
        },
      },
      publishes: [
        { platform: 'linkedin', status: 'pending', platform_post_url: null },
      ],
      configs: [
        {
          platform: 'linkedin',
          is_active: true,
          credentials: { access_token: 'token', author_urn: 'urn:li:person:123' },
          settings: {},
        },
      ],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['linkedin'] }), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    await expect(response.json()).resolves.toEqual({
      error: 'Video privacy review required: 1 redaction item unresolved.',
      unresolved_redaction_items: 1,
    })
    expect(publishUpsert).not.toHaveBeenCalled()
    expect(queueUpdateSingle).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('does not approve final submission when platform configuration is blocked', async () => {
    const { queueUpdateSingle } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'tiktok',
        target_platforms: ['tiktok'],
        post_text: 'Post text',
        image_url: null,
        video_url: 'https://cdn.example.com/video.mp4',
        carousel_slide_urls: null,
        rag_context: lifecycleReadyRagContext,
      },
      publishes: [
        { platform: 'tiktok', status: 'pending', platform_post_url: null },
      ],
      configs: [],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['tiktok'] }), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body.error).toBe('Platform submission is blocked.')
    expect(body.blockers).toEqual(['TikTok: Connect and activate TikTok in Social Content settings.'])
    expect(queueUpdateSingle).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('does not approve final submission when required platform media is missing', async () => {
    const { queueUpdateSingle } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'youtube',
        target_platforms: ['youtube', 'tiktok'],
        post_text: 'Post text',
        image_url: 'https://cdn.example.com/youtube-thumbnail.png',
        video_url: null,
        youtube_title: 'YouTube title',
        youtube_description: 'YouTube description',
        carousel_slide_urls: null,
        rag_context: lifecycleReadyRagContext,
      },
      publishes: [
        { platform: 'youtube', status: 'pending', platform_post_url: null },
        { platform: 'tiktok', status: 'pending', platform_post_url: null },
      ],
      configs: [
        {
          platform: 'youtube',
          is_active: true,
          credentials: { access_token: 'token' },
          settings: { default_privacy: 'private', channel_title: 'AmaduTown' },
        },
        {
          platform: 'tiktok',
          is_active: true,
          credentials: { access_token: 'token' },
          settings: { creator_info_confirmed: true, source_url_approved: true },
        },
      ],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['youtube', 'tiktok'] }), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body.error).toBe('Platform submission is blocked.')
    expect(body.blockers).toEqual([
      'YouTube: YouTube needs a final video URL before submission.',
      'TikTok: TikTok needs a final video URL before Direct Post submission.',
    ])
    expect(queueUpdateSingle).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('does not approve YouTube final submission when release metadata and thumbnail readiness are missing', async () => {
    const { queueUpdateSingle } = installSupabase({
      item: {
        id: 'social-1',
        status: 'approved',
        platform: 'youtube',
        target_platforms: ['youtube'],
        post_text: 'Post text',
        image_url: null,
        video_url: 'https://cdn.example.com/video.mp4',
        youtube_title: null,
        youtube_description: null,
        carousel_slide_urls: null,
        rag_context: lifecycleReadyRagContext,
      },
      publishes: [
        { platform: 'youtube', status: 'pending', platform_post_url: null },
      ],
      configs: [
        {
          platform: 'youtube',
          is_active: true,
          credentials: { access_token: 'token' },
          settings: { default_privacy: 'unlisted', channel_title: 'AmaduTown' },
        },
      ],
    })
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ published: true }), { status: 200 }),
    )

    const response = await POST(request({ platforms: ['youtube'] }), { params: { id: 'social-1' } })

    expect(response.status).toBe(409)
    const body = await response.json()
    expect(body.error).toBe('Platform submission is blocked.')
    expect(body.blockers).toEqual([
      'YouTube: Add the final YouTube title and description before submission. YouTube title is required. YouTube description is required. Reviewed thumbnail or thumbnail readiness is required.',
    ])
    expect(body.platform_submission_orchestration.platforms[0].youtubeReadiness.reviewValues).toMatchObject({
      title: null,
      description: null,
      thumbnail: null,
      finalVideoUrl: 'https://cdn.example.com/video.mp4',
      visibility: 'unlisted',
      targetChannel: 'AmaduTown',
    })
    expect(queueUpdateSingle).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})


describe('current-version final approval CAS', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: 'admin-1' } })
    mocks.isAuthError.mockReturnValue(false)
    mocks.syncCampaignCalendarForSocialContent.mockResolvedValue({})
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}')))
  })
  afterEach(() => vi.unstubAllGlobals())
  function ready() {
    const fixture = releaseStore()
    return installSupabase({ item: releaseFixture(), publishes: fixture.tables.social_content_publishes, configs: fixture.tables.social_content_config })
  }
  it.each(['stale', null])('rejects %s displayed version without writes or dispatch', async version => {
    const { store } = ready()
    const result = await POST(request({ expected_updated_at: version }), { params: { id: 'social-1' } })
    expect(result.status).toBe(409); expect(store.writes).toHaveLength(0); expect(fetch).not.toHaveBeenCalled()
  })
  it.each(['submitting', 'uncertain', 'submitted'])('does not overwrite a %s release', async status => {
    const { store } = ready(); store.item().rag_context.platform_submission_gate.status = status
    expect((await POST(request({}), { params: { id: 'social-1' } })).status).toBe(409)
    expect(store.writes).toHaveLength(0); expect(fetch).not.toHaveBeenCalled()
  })
  it('reports downstream uncertainty instead of claiming successful submission', async () => {
    const { store } = ready()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Reconcile release', reconciliation_required: true }), { status: 409 }))
    const result = await POST(request({}), { params: { id: 'social-1' } })
    expect(result.status).toBe(409)
    expect(await result.json()).toMatchObject({ success: false, final_approval_recorded: true, submit_triggered: false, reconciliation_required: true })
    expect(store.item().rag_context.platform_submission_gate.approved_fingerprint).toEqual(expect.any(String))
  })
  it('a concurrent edit invalidates the approval CAS before publish-row writes', async () => {
    const { store, publishUpsert } = ready()
    store.controls.beforeWrite = () => { store.item().updated_at = 'concurrent edit' }
    expect((await POST(request({}), { params: { id: 'social-1' } })).status).toBe(409)
    expect(store.writes).toHaveLength(0); expect(publishUpsert).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
  })
})
