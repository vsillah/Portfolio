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

import { publishToInstagram, type InstagramPublishPayload } from './instagram'
import { imageStore } from '../instagram-image-release.test-fixtures'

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

let imagePost: InstagramPublishPayload
function installImage() {
  const store = imageStore()
  Object.assign(store.item().rag_context.platform_submission_gate, {
    status: 'submitting', release_id: 'claim', claimed_at: store.item().updated_at, release_platforms: ['instagram'],
  })
  imagePost = {
    ...payload, contentId: store.item().id, releaseClaimId: 'claim', instagramAccountId: '789',
    imageAttempt: { claimed: structuredClone(store.item()), receipt: structuredClone(store.publish()) },
  }
  const update = vi.fn()
  store.controls.beforeWrite = (table, patch) => { if (table === 'social_content_publishes') update(patch) }
  mocks.from.mockImplementation(store.admin.from)
  mocks.fetch.mockResolvedValueOnce(Response.json({ id: '789', username: 'amadutown' }))
  return { update, store }
}
const payload = {
  contentId: 'content-1',
  postText: 'Post text',
  hashtags: ['AI'],
  imageUrl: 'https://cdn.example.com/image.png',
}
const account = {
  is_active: true,
  credentials: { access_token: 'test-token', ig_user_id: 'ig-1' },
  settings: { graph_api_version: 'v20.0' },
}
const graph = 'https://graph.facebook.com/v20.0'
const containerStatus = (status_code: string) => Response.json({ id: '123', status_code })
const publishCalls = () => mocks.fetch.mock.calls.filter(([url]) => url.endsWith('/media_publish'))

describe('publishToInstagram', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', mocks.fetch)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('publishes an image post through the configured Instagram Graph account', async () => {
    const { update } = installImage()

    mocks.fetch
      .mockResolvedValueOnce(Response.json({ id: '123' }))
      .mockResolvedValueOnce(containerStatus('FINISHED'))
      .mockResolvedValueOnce(Response.json({ id: '991' }))

    const result = await publishToInstagram(imagePost)

    expect(result).toMatchObject({
      success: true,
      status: 'published',
      platformPostId: '991',
    })
    expect(mocks.fetch).toHaveBeenCalledTimes(4)
    const [identity, create, read, publish] = mocks.fetch.mock.calls
    expect(identity[0]).toBe(`${graph}/789?fields=id,username`)
    expect(create[0]).toBe(`${graph}/789/media`)
    expect(create[1].body.get('image_url')).toBe(imagePost.imageUrl)
    expect(create[1].body.get('caption')).toBe('Post text\n\n#AI')
    expect(read[0]).toBe(`${graph}/123?fields=id,status_code`)
    expect(read[1]).toMatchObject({
      method: 'GET', cache: 'no-store', redirect: 'error',
      headers: { Authorization: 'Bearer test-token' }, signal: expect.any(AbortSignal),
    })
    expect(publish[0]).toBe(`${graph}/789/media_publish`)
    expect(publish[1].body.get('creation_id')).toBe('123')
    expect(update).toHaveBeenNthCalledWith(1, expect.objectContaining({
      status: 'publishing',
      error_message: null,
    }))
    expect(update).toHaveBeenNthCalledWith(2, expect.objectContaining({
      status: 'published',
      error_message: null,
      platform_post_id: '991',
    }))
  })

  it('polls just the same image until finished and publishes once, even on the last check', async () => {
    vi.useFakeTimers()
    installImage()
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: '123' }))
    for (let i = 0; i < 4; i++) mocks.fetch.mockResolvedValueOnce(containerStatus('IN_PROGRESS'))
    mocks.fetch.mockResolvedValueOnce(containerStatus('FINISHED')).mockResolvedValueOnce(Response.json({ id: '991' }))

    const pending = publishToInstagram(imagePost)
    await vi.advanceTimersByTimeAsync(7999)
    expect(publishCalls()).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(await pending).toMatchObject({ success: true, platformPostId: '991' })
    expect(mocks.fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      [`${graph}/789?fields=id,username`, 'GET'],
      [`${graph}/789/media`, 'POST'],
      ...Array(5).fill([`${graph}/123?fields=id,status_code`, 'GET']),
      [`${graph}/789/media_publish`, 'POST'],
    ])
  })

  it('stops after five in-progress reads without recreating or publishing the image', async () => {
    vi.useFakeTimers()
    const { update } = installImage()
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: '123' }))
      .mockImplementation(() => Promise.resolve(containerStatus('IN_PROGRESS')))
    const pending = publishToInstagram(imagePost)
    await vi.advanceTimersByTimeAsync(8000)
    expect(await pending).toMatchObject({ success: false, error: expect.stringContaining('not ready') })
    expect(mocks.fetch).toHaveBeenCalledTimes(7)
    expect(publishCalls()).toHaveLength(0)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed' }))
    expect(vi.getTimerCount()).toBe(0)
  })

  it('aborts a stalled status response body and never publishes after the timeout', async () => {
    vi.useFakeTimers()
    const { update } = installImage()
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: '123' }))
      .mockImplementationOnce(async (_, { signal }: RequestInit) => ({
        status: 200,
        text: () => new Promise((_, reject) => {
          signal!.addEventListener('abort', () => reject(new Error('private details')), { once: true })
        }),
      }))
    const pending = publishToInstagram(imagePost)
    await vi.advanceTimersByTimeAsync(3000)
    expect(await pending).toEqual({ success: false, error: 'Instagram image readiness could not be verified' })
    expect(mocks.fetch).toHaveBeenCalledTimes(3)
    expect(publishCalls()).toHaveLength(0)
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed' }))
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([null, '', '../media_publish', '123?other'])('rejects an invalid creation ID %j before polling', async id => {
    installImage()
    mocks.fetch.mockResolvedValueOnce(Response.json({ id }))
    expect((await publishToInstagram(imagePost)).success).toBe(false)
    expect(mocks.fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['already published', () => containerStatus('PUBLISHED')],
    ['expired', () => containerStatus('EXPIRED')],
    ['failed', () => containerStatus('ERROR')],
    ['unknown', () => containerStatus('WAITING')],
    ['missing status', () => Response.json({ id: '123' })],
    ['malformed', () => new Response('invalid JSON')],
    ['missing identity', () => Response.json({ status_code: 'FINISHED' })],
    ['different identity', () => Response.json({ id: '456', status_code: 'FINISHED' })],
    ['conflicting error', () => Response.json({ id: '123', status_code: 'FINISHED', error: 'private details' })],
    ['rate limited', () => Response.json({ error: { message: 'private details' } }, { status: 429 })],
    ['network failure', () => { throw new Error('private details') }],
  ] as const)('blocks a %s readiness result without leaking provider data', async (_, response) => {
    const { update } = installImage()
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: '123' })).mockImplementationOnce(response)
    const result = await publishToInstagram(imagePost)
    expect(result.success).toBe(false)
    expect(mocks.fetch).toHaveBeenCalledTimes(3)
    expect(publishCalls()).toHaveLength(0)
    expect(update).toHaveBeenLastCalledWith({ status: 'failed', error_message: result.error })
    expect(JSON.stringify([result, update.mock.calls, vi.mocked(console.error).mock.calls]))
      .not.toMatch(/private details|test-token/)
  })

  it('never retries a failed publication after readiness was confirmed', async () => {
    const { update } = installImage()
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: '123' }))
      .mockResolvedValueOnce(containerStatus('FINISHED'))
      .mockResolvedValueOnce(Response.json({ error: { message: 'Media ID is not available' } }, { status: 400 }))
    const result = await publishToInstagram(imagePost)
    expect(result).toEqual({ success: false, error: 'Instagram image submission unconfirmed. Reconcile the release.' })
    expect(publishCalls()).toHaveLength(1)
    expect(mocks.fetch).toHaveBeenCalledTimes(4)
    expect(update).toHaveBeenLastCalledWith({ status: 'failed', error_message: result.error })
  })

  it('refuses direct submission without an owned claim or with a different payload', async () => {
    const { store } = installImage()
    for (const change of [{ releaseClaimId: undefined }, { imageAttempt: undefined }, { imageUrl: 'other' },
      { postText: 'unapproved' }, { hashtags: ['other'] }, { instagramAccountId: '456' }]) {
      expect((await publishToInstagram({ ...imagePost, ...change })).success).toBe(false)
    }
    expect(store.writes).toHaveLength(0)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('allows only one adapter to claim the exact pending receipt', async () => {
    installImage()
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: '123' }))
      .mockResolvedValueOnce(containerStatus('FINISHED')).mockResolvedValueOnce(Response.json({ id: '991' }))
    const results = await Promise.all([publishToInstagram(imagePost), publishToInstagram(structuredClone(imagePost))])
    expect(results.filter(result => result.success)).toHaveLength(1)
    expect(publishCalls()).toHaveLength(1)
    expect(mocks.fetch).toHaveBeenCalledTimes(4)
  })

  it('leaves the Reel flow on its existing readiness path', async () => {
    installSupabase(account)
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: 'reel-1' }))
      .mockResolvedValueOnce(Response.json({ status_code: 'FINISHED' }))
      .mockResolvedValueOnce(Response.json({ id: 'post' }))
    const result = await publishToInstagram({
      contentId: 'content-2', postText: 'Reel', videoUrl: 'https://cdn.example.com/reel.mp4',
    })
    expect(result.success).toBe(true)
    expect(mocks.fetch.mock.calls[0][1].body.get('media_type')).toBe('REELS')
    expect(mocks.fetch).toHaveBeenCalledTimes(3)
    expect(publishCalls()).toHaveLength(1)
  })

  it('fails closed when no media is ready for Instagram', async () => {
    const { update } = installSupabase({
      is_active: true,
      credentials: {
        access_token: 'token',
        ig_user_id: 'ig-1',
      },
      settings: {},
    })

    const result = await publishToInstagram({
      contentId: 'content-1',
      postText: 'Text-only post',
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('requires an image')
    expect(mocks.fetch).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      status: 'failed',
      error_message: expect.stringContaining('requires an image'),
    }))
  })
})
