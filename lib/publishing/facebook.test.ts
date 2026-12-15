import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  fetch: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({
  supabaseAdmin: {
    from: mocks.from,
  },
}))

import { publishToFacebook } from './facebook'

function installSupabase(configData: Record<string, unknown>) {
  const single = vi.fn().mockResolvedValue({ data: configData, error: null })
  const selectEq = vi.fn(() => ({ single }))
  const select = vi.fn(() => ({ eq: selectEq }))
  const secondEq = vi.fn().mockResolvedValue({ data: null, error: null })
  const firstEq = vi.fn(() => ({ eq: secondEq }))
  const update = vi.fn(() => ({ eq: firstEq }))

  mocks.from.mockImplementation((table: string) => (
    table === 'social_content_config'
      ? { select }
      : { update }
  ))

  return { update }
}

const account = {
  is_active: true,
  credentials: { page_access_token: 'mock-page-token', page_id: '111' },
  settings: { graph_api_version: 'v23.0' },
}
const payload = { contentId: 'content-1', postText: 'Sample post' }
const photo = { ...payload, imageUrl: 'https://example.com/photo.jpg' }
const receipt = { id: '333', post_id: '111_222' }
const post = {
  id: receipt.post_id,
  from: { id: account.credentials.page_id },
  is_published: true,
  permalink_url: 'https://www.facebook.com/444/posts/222',
}

describe('publishToFacebook', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', mocks.fetch)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reads the exact photo post once and keeps the returned public Page segment', async () => {
    const { update } = installSupabase(account)
    mocks.fetch.mockResolvedValueOnce(Response.json(receipt)).mockResolvedValueOnce(Response.json(post))

    const result = await publishToFacebook(photo)

    expect(mocks.fetch).toHaveBeenCalledTimes(2)
    const [publish, read] = mocks.fetch.mock.calls
    expect(publish[0]).toBe('https://graph.facebook.com/v23.0/111/photos')
    expect(publish[1].method).toBe('POST')
    expect(publish[1].body.get('caption')).toBe(photo.postText)
    expect(publish[1].body.get('url')).toBe(photo.imageUrl)
    const url = new URL(read[0])
    expect(url.href.split('?')[0]).toBe('https://graph.facebook.com/v23.0/111_222')
    expect([...url.searchParams]).toEqual([['fields', 'id,from{id},is_published,permalink_url']])
    expect(read[1]).toMatchObject({
      method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit',
      headers: { Authorization: 'Bearer mock-page-token' }, signal: expect.any(AbortSignal),
    })
    expect(read[1].body).toBeUndefined()
    expect(result).toEqual({
      success: true, status: 'published', platformPostId: receipt.post_id, platformPostUrl: post.permalink_url,
    })
    expect(update).toHaveBeenNthCalledWith(1, expect.objectContaining({
      status: 'publishing',
      error_message: null,
    }))
    expect(update).toHaveBeenNthCalledWith(2, expect.objectContaining({
      status: 'published',
      error_message: null,
      platform_post_id: receipt.post_id,
      platform_post_url: post.permalink_url,
      published_at: expect.any(String),
    }))
  })

  it('publishes approved companion copy on the feed and reads the returned id', async () => {
    installSupabase(account)
    const permalink = 'https://facebook.com/Example.Page/posts/222/'
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: post.id }))
      .mockResolvedValueOnce(Response.json({ ...post, permalink_url: permalink }))

    const result = await publishToFacebook({
      ...payload,
      companionPostText: 'Sample companion copy',
      ctaUrl: 'https://example.com',
      hashtags: ['Example'],
    })

    expect(result.platformPostUrl).toBe(permalink)
    const [publish, read] = mocks.fetch.mock.calls
    expect(publish[0]).toBe('https://graph.facebook.com/v23.0/111/feed')
    expect(publish[1].body.get('message')).toBe('Sample companion copy\n\nhttps://example.com\n\n#Example')
    expect(new URL(read[0]).pathname).toBe('/v23.0/111_222')
  })

  it('keeps the video upload and reads a standalone numeric provider id without adding a Page prefix', async () => {
    installSupabase({ ...account, credentials: { page_id: '111', access_token: 'mock-fallback' }, settings: {} })
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: '222' }))
      .mockResolvedValueOnce(Response.json({ ...post, id: '222' }))

    const videoUrl = 'https://example.com/video.mp4'
    const result = await publishToFacebook({ ...payload, videoUrl })

    expect(result).toMatchObject({ success: true, platformPostId: '222', platformPostUrl: post.permalink_url })
    const [publish, read] = mocks.fetch.mock.calls
    expect(publish[0]).toBe('https://graph.facebook.com/v20.0/111/videos')
    expect(publish[1].body.get('file_url')).toBe(videoUrl)
    expect(publish[1].body.get('description')).toBe(payload.postText)
    expect(new URL(read[0]).pathname).toBe('/v20.0/222')
    expect(read[1].headers.Authorization).toBe('Bearer mock-fallback')
  })

  async function expectPublishedWithoutLink(postId = receipt.post_id, expectRead = true) {
    const { update } = installSupabase(account)
    const result = await publishToFacebook(photo)

    expect(result).toMatchObject({ success: true, status: 'published', platformPostId: postId })
    expect(result.platformPostUrl).toBeUndefined()
    expect(mocks.fetch.mock.calls.map(([, init]) => init.method)).toEqual(expectRead ? ['POST', 'GET'] : ['POST'])
    expect(update).toHaveBeenCalledTimes(2)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({
      status: 'published', platform_post_id: postId, platform_post_url: null, error_message: null,
    }))
    expect(console.error).not.toHaveBeenCalled()
  }

  it.each([
    ['Graph error', { error: { message: 'Read denied' } }],
    ['wrong post', { id: '111_333' }],
    ['missing post id', { id: undefined }],
    ['wrong author', { from: { id: '444' } }],
    ['missing author', { from: undefined }],
    ['unpublished', { is_published: false }],
    ['missing published flag', { is_published: undefined }],
    ['non-boolean published flag', { is_published: 'true' }],
    ['missing link', { permalink_url: undefined }],
    ['photo id as post suffix', { permalink_url: 'https://www.facebook.com/444/posts/333' }],
    ['composite suffix', { permalink_url: 'https://www.facebook.com/444/posts/111_222' }],
    ['wrong path', { permalink_url: 'https://www.facebook.com/444/photos/222' }],
    ['insecure scheme', { permalink_url: 'http://www.facebook.com/444/posts/222' }],
    ['spoof host', { permalink_url: 'https://www.facebook.com.example.com/444/posts/222' }],
    ['userinfo', { permalink_url: 'https://example.com@facebook.com/444/posts/222' }],
    ['query string', { permalink_url: 'https://www.facebook.com/444/posts/222?comment_id=555' }],
    ['fragment', { permalink_url: 'https://www.facebook.com/444/posts/222#other' }],
  ] as const)('keeps the photo post confirmed without a link on %s', async (_, change) => {
    mocks.fetch.mockResolvedValueOnce(Response.json(receipt))
      .mockResolvedValueOnce(Response.json({ ...post, ...change }))
    await expectPublishedWithoutLink()
  })

  it.each(['111_222?fields=other', '111_222/likes', '555_222', '111_222_333'])(
    'does not read an unsafe or mismatched post ID %s or fall back to the photo id', async postId => {
      mocks.fetch.mockResolvedValueOnce(Response.json({ ...receipt, post_id: postId }))
      await expectPublishedWithoutLink(postId, false)
    },
  )

  it.each([
    ['unavailable', Response.json(post, { status: 503 })],
    ['redirect', new Response(null, { status: 302 })],
    ['invalid JSON', new Response('invalid')],
  ] as const)('does not resubmit or demote on %s readback', async (_, response) => {
    mocks.fetch.mockResolvedValueOnce(Response.json(receipt)).mockResolvedValueOnce(response)
    await expectPublishedWithoutLink()
  })

  it('ignores a link in the POST response if the read fails', async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ ...receipt, permalink_url: post.permalink_url }))
      .mockRejectedValueOnce(new Error('Network unavailable'))
    await expectPublishedWithoutLink()
  })

  it('bounds the read and preserves the receipt when the request times out', async () => {
    const expired = AbortSignal.abort(new DOMException('Read timed out', 'TimeoutError'))
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(expired)
    mocks.fetch.mockResolvedValueOnce(Response.json(receipt))
      .mockImplementationOnce(async (_, init) => init.signal.throwIfAborted())

    await expectPublishedWithoutLink()
    expect(timeout).toHaveBeenCalledWith(5000)
    expect(mocks.fetch.mock.calls[1][1].signal).toBe(expired)
  })

  it.each([
    ['Sample rejection', Response.json({ error: { message: 'Sample rejection' } }, { status: 400 })],
    ['Facebook publish response missing post ID', Response.json({})],
  ] as const)('keeps the failure gate for an unconfirmed POST (%s)', async (error, response) => {
    const { update } = installSupabase(account)
    mocks.fetch.mockResolvedValueOnce(response)

    expect(await publishToFacebook(payload)).toEqual({ success: false, error })
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed', error_message: error }))
  })

  it('fails closed when Page credentials are missing', async () => {
    const { update } = installSupabase({
      is_active: true,
      credentials: {
        page_access_token: 'page-token',
      },
      settings: {},
    })

    const result = await publishToFacebook({
      contentId: 'content-1',
      postText: 'Post text',
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('Page access token or Page ID')
    expect(mocks.fetch).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed',
      error_message: expect.stringContaining('Page access token or Page ID'),
    }))
  })
})
