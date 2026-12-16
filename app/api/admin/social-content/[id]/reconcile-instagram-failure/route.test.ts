import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { imageStore } from '@/lib/instagram-image-release.test-fixtures'
import { publishSocialContentItem } from '@/lib/social-content-publisher'
import { isSocialReleaseLocked } from '@/lib/social-release-safety'
import { hasSocialCopyReleaseEvidence } from '@/lib/social-copy-revision'
import { POST as approve } from '../platform-submission/route'
import { POST as reconcile } from './route'

const mocks = vi.hoisted(() => ({ from: vi.fn(), auth: vi.fn(), fetch: vi.fn(), sync: vi.fn() }))
// Isolate this unit from the independent calendar register lookup.
vi.mock('@/lib/social-calendar-review-gate', () => ({ calendarReviewConflict: async () => null }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.auth, isAuthError: (result: any) => !!result.error }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
vi.mock('@/lib/social-content-calendar-linkage', () => ({ syncCampaignCalendarForSocialContent: mocks.sync }))

let store: ReturnType<typeof imageStore>
const gate = () => store.item().rag_context.platform_submission_gate
const context = { params: { id: 'social-1' } }
const request = (body: object) => new NextRequest('http://localhost/api/admin/social-content/social-1', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})
const dispatch = (override = {}) => publishSocialContentItem({
  admin: store.admin, id: store.item().id, targetPlatforms: ['instagram'], expectedUpdatedAt: store.item().updated_at, ...override,
})
const binding = () => ({
  expected_updated_at: store.item().updated_at, release_id: gate().release_id,
  publish_row_id: store.publish().id, expected_publish_updated_at: store.publish().updated_at,
})
const resolve = (override = {}) => reconcile(request({ ...binding(), ...override }), context)
const reapprove = (override = {}) => approve(request({
  expected_updated_at: store.item().updated_at, platforms: ['instagram'], submit_after_approval: false,
  instagram_failure_release_id: gate()?.instagram_failures?.at(-1)?.image.release_id, ...override,
}), context)
const identity = () => Response.json({ id: '789', username: 'amadutown' })
const container = (status_code: string, id = '123') => Response.json({ id, status_code })
const publishCalls = () => mocks.fetch.mock.calls.filter(([url]) => url.endsWith('/media_publish'))
const create = () => mocks.fetch.mockResolvedValueOnce(identity()).mockResolvedValueOnce(Response.json({ id: '123' }))
async function failed(status = 'ERROR') {
  create().mockResolvedValueOnce(container(status))
  const result = await dispatch()
  expect(result.status).toBe(409)
  expect(gate().status).toBe('uncertain')
  expect(store.publish().status).toBe('failed')
  mocks.fetch.mockClear()
  store.writes.length = 0
}

beforeEach(() => {
  vi.resetAllMocks()
  store = imageStore()
  mocks.auth.mockResolvedValue({ user: { id: 'admin' } })
  mocks.from.mockImplementation(store.admin.from)
  mocks.fetch.mockRejectedValue(new Error('unexpected network'))
  vi.stubGlobal('fetch', mocks.fetch)
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Instagram image receipt readback', () => {
  const second = '2031-03-01T07:08:09'
  afterEach(() => { vi.useRealTimers() })

  function publishWithReadback(milliseconds: string, returned: Record<string, unknown>) {
    vi.useFakeTimers({ now: new Date(`${second}.${milliseconds}Z`) })
    // Model database serialization without mutating the adapter's original patch.
    mocks.from.mockImplementation((table: string) => {
      const query = store.admin.from(table)
      if (table === 'social_content_publishes') {
        const update = query.update
        query.update = (patch: Record<string, unknown>) => update(patch.status === 'published' ? { ...patch, ...returned } : patch)
      }
      return query
    })
    create().mockResolvedValueOnce(container('FINISHED')).mockResolvedValueOnce(Response.json({ id: '999' }))
    return dispatch()
  }

  it.each([
    ['457', '.457+00:00'], ['120', '.12+00:00'], ['100', '.1Z'], ['000', '+00:00'],
    ['000', 'Z'], ['005', '.005000+00:00'], ['457', '.457000Z'],
  ])('confirms .%sZ returned as %s exactly once', async (milliseconds, suffix) => {
    const published_at = second + suffix
    const result = await publishWithReadback(milliseconds, { published_at })
    expect(result.status).toBe(200)
    expect(result.body).toMatchObject({ published: true, reconciliation_required: false })
    expect(store.publish()).toMatchObject({ published_at, status: 'published', platform_post_id: '999' })
    expect(gate()).toMatchObject({ status: 'submitted', confirmed_platforms: { instagram: '999' } })
    expect((await dispatch()).status).not.toBe(200)
    expect(publishCalls()).toHaveLength(1)
    expect(mocks.sync).toHaveBeenCalledTimes(1)
  })

  it.each([
    { published_at: second + '.457001+00:00' },
    { published_at: second + '.4571Z' },
    { published_at: second + '.458Z' },
    { published_at: second + '.457' },
    { published_at: second + '.457+00' },
    { published_at: '2031-03-01T08:08:09.457+01:00' },
    { published_at: '2031-02-29T07:08:09.457Z' },
    { published_at: null },
    { published_at: second + '.457+00:00', platform_post_id: '998' },
    { published_at: second + '.457+00:00', id: 'other-receipt' },
    { published_at: second + '.457+00:00', error_message: 'conflicting evidence' },
    { published_at: second + '.457+00:00', created_at: '2026-09-08T00:00:00+00:00' },
  ])('locks a conflicting receipt %j without resubmission', async returned => {
    const result = await publishWithReadback('457', returned)
    expect(result.status).toBe(409)
    expect(gate()).toMatchObject({ status: 'uncertain', reconciliation_required: true, instagram_image_post_id: '999' })
    expect((await dispatch()).status).toBe(409)
    expect(publishCalls()).toHaveLength(1)
    expect(mocks.sync).not.toHaveBeenCalled()
  })
})

describe('Instagram release ownership and durability', () => {
  it('binds and reads back the exact container before polling and preserves it through concurrent completion', async () => {
    const before = store.item().updated_at
    let captured
    create().mockImplementationOnce(() => {
      captured = structuredClone(gate().instagram_image)
      return container('FINISHED')
    }).mockResolvedValueOnce(Response.json({ id: '999' }))
    const results = await Promise.all([dispatch(), dispatch()])
    expect(results.map(r => r.status).sort()).toEqual([200, 409])
    expect(captured).toMatchObject({
      creation_id: '123', account_id: '789', destination: 'amadutown', content_id: 'social-1',
      release_id: gate().release_id, approved_fingerprint: gate().approved_fingerprint,
      publish_row_id: 'publish-1', publishing_version: expect.any(String), claim_version: expect.not.stringMatching(before),
    })
    expect(gate().instagram_image).toEqual(captured)
    expect(store.publish()).toMatchObject({ status: 'published', platform_post_id: '999' })
    expect((await dispatch()).status).not.toBe(200)
    expect(publishCalls()).toHaveLength(1)
    expect(mocks.fetch).toHaveBeenCalledTimes(4)
  })

  it.each(['claim', 'checkpoint', 'final', 'receipt'])('fails closed on a failed %s write', async stage => {
    store.controls.fail = (table, patch) => {
      const g = patch.rag_context?.platform_submission_gate
      if (stage === 'claim') return table === 'social_content_publishes' && patch.status === 'publishing'
      if (stage === 'checkpoint') return g?.status === 'submitting' && !!g.instagram_image
      if (stage === 'final') return g?.status === 'submitted'
      return table === 'social_content_publishes' && patch.status === 'published'
    }
    create().mockResolvedValueOnce(container('FINISHED')).mockResolvedValueOnce(Response.json({ id: '999' }))
    expect((await dispatch()).status).toBe(409)
    expect((await dispatch()).status).toBe(409)
    expect(isSocialReleaseLocked(store.item().rag_context)).toBe(true)
    if (stage === 'claim' || stage === 'checkpoint') {
      expect(mocks.fetch).toHaveBeenCalledTimes(stage === 'claim' ? 0 : 2)
      if (stage === 'checkpoint') {
        expect(gate().instagram_image.creation_id).toBe('123')
        expect(gate().instagram_image_failure).toBeUndefined()
      }
    } else {
      expect(gate().instagram_image.creation_id).toBe('123')
      if (stage === 'receipt') expect(gate().instagram_image_post_id).toBe('999')
      expect(publishCalls()).toHaveLength(1)
      expect((await resolve()).status).toBe(409)
    }
  })

  it('does not poll when independent readback disagrees with the checkpoint write', async () => {
    mocks.from.mockImplementation((table: string) => {
      const query = store.admin.from(table)
      if (table === 'social_content_queue' && gate().instagram_image) {
        query.single = async () => ({ data: null, error: { message: 'unconfirmed readback' } })
      }
      return query
    })
    create()
    expect((await dispatch()).status).toBe(409)
    expect(mocks.fetch).toHaveBeenCalledTimes(2)
    expect(gate().instagram_image.creation_id).toBe('123')
    expect(isSocialReleaseLocked(store.item().rag_context)).toBe(true)
  })

  it('checks the destination at approval, dispatch and authenticated account lookup', async () => {
    delete store.item().rag_context.platform_submission_gate
    expect((await reapprove()).status).toBe(200)
    expect(gate()).toMatchObject({ instagram_destination: 'amadutown', instagram_account_id: '789' })
    store.tables.social_content_config[0].credentials.ig_user_id = '790'
    expect((await dispatch()).status).toBe(409)
    expect(mocks.fetch).not.toHaveBeenCalled()
    store.tables.social_content_config[0].credentials.ig_user_id = '789'
    mocks.fetch.mockResolvedValueOnce(Response.json({ id: '789', username: 'other' }))
    expect((await dispatch()).status).toBe(409)
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
    expect(mocks.fetch.mock.calls[0][1].method).toBe('GET')
  })

  it.each(['queue', 'container', 'receipt', 'account', 'approval'])('stops on changed %s before media_publish', async mode => {
    create().mockImplementationOnce(() => {
      if (mode === 'queue') store.item().updated_at = 'later'
      if (mode === 'container') gate().instagram_image.creation_id = '777'
      if (mode === 'receipt') store.publish().platform_post_id = 'late-post'
      if (mode === 'account') store.tables.social_content_config[0].credentials.ig_user_id = '1234'
      if (mode === 'approval') gate().approved_fingerprint = 'changed'
      return container('FINISHED')
    })
    expect((await dispatch()).status).toBe(409)
    expect(publishCalls()).toHaveLength(0)
    if (mode === 'receipt') expect(store.publish().platform_post_id).toBe('late-post')
    if (mode === 'container') expect(gate().instagram_image.creation_id).toBe('777')
    if (mode === 'approval') expect(gate().approved_fingerprint).toBe('changed')
  })

  it('keeps a rejected media_publish uncertain and never exposes the provider response', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    create().mockResolvedValueOnce(container('FINISHED')).mockResolvedValueOnce(Response.json({
      error: { message: 'test-token private details' },
    }, { status: 400 }))
    const result = await dispatch()
    expect(result.status).toBe(409)
    expect(gate().instagram_image.creation_id).toBe('123')
    expect((await resolve()).status).toBe(409)
    expect(publishCalls()).toHaveLength(1)
    expect(mocks.fetch).toHaveBeenCalledTimes(4)
    expect(JSON.stringify([result, log.mock.calls, store.writes])).not.toMatch(/test-token|private details/)
  })
})

describe('admin-only Instagram failure reconciliation', () => {
  it('keeps historical missing-ID failures locked even after a gate-only reset', async () => {
    Object.assign(gate(), { status: 'uncertain', release_id: 'historical', reconciliation_required: true })
    Object.assign(store.publish(), { status: 'failed', error_message: 'Media ID is not available' })
    const response = await resolve()
    expect(response.status).toBe(409)
    expect((await response.json()).error).toContain('No retained')
    for (const status of ['uncertain', 'pending', 'approved']) {
      gate().status = status
      expect((await dispatch()).status).toBe(409)
      expect((await reapprove()).status).toBe(409)
    }
    expect(store.writes).toHaveLength(0)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('checks admin and exact identity/version inputs before any provider access', async () => {
    await failed()
    mocks.from.mockClear()
    mocks.auth.mockResolvedValueOnce({ error: 'Forbidden', status: 403 })
    expect((await resolve()).status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
    for (const field of Object.keys(binding())) {
      expect((await resolve({ [field]: 'stale' })).status).toBe(409)
      expect((await resolve({ [field]: undefined })).status).toBe(400)
    }
    expect((await resolve({ status: 'ERROR', creation_id: '123' })).status).toBe(400)
    expect(mocks.fetch).not.toHaveBeenCalled()
    expect(store.writes).toHaveLength(0)
  })

  it.each(['fingerprint', 'receipt', 'post', 'permalink', 'extra', 'account', 'destination', 'id', 'prior', 'approval', 'content'])(
    'rejects contrary or changed %s evidence', async mode => {
      await failed()
      if (mode === 'fingerprint') gate().approved_fingerprint = 'changed'
      if (mode === 'receipt') store.publish().updated_at = '2026-12-01T00:00:00Z'
      if (mode === 'post') store.item().platform_post_id = 'existing'
      if (mode === 'permalink') store.publish().platform_post_url = 'https://example.test/posted'
      if (mode === 'extra') store.tables.social_content_publishes.push({ ...store.publish(), platform: 'linkedin' })
      if (mode === 'account') store.tables.social_content_config[0].credentials.instagram_user_id = '999'
      if (mode === 'destination') gate().instagram_destination = 'other'
      if (mode === 'id') gate().instagram_image.creation_id = '888'
      if (mode === 'prior') gate().confirmed_platforms = { instagram: 'existing' }
      if (mode === 'approval') gate().approved_version = '2026-12-01T00:00:00Z'
      if (mode === 'content') store.item().post_text = 'edited'
      expect((await resolve()).status).toBe(409)
      expect(mocks.fetch).not.toHaveBeenCalled()
      expect(store.writes).toHaveLength(0)
    },
  )

  it.each(['PUBLISHED', 'FINISHED', 'IN_PROGRESS', 'UNKNOWN', 'EXPIRED', 'missing', 'mismatch', 'error', 'extra'])(
    'retains the lock on a %s read, including on replay', async mode => {
      await failed()
      const reply = mode === 'missing' ? Response.json({ id: '123' })
        : mode === 'mismatch' ? container('ERROR', '124')
        : mode === 'error' ? Response.json({ error: 'private response' }, { status: 400 })
        : mode === 'extra' ? Response.json({ status_code: 'ERROR', id: '123', media_id: '999' }) : container(mode)
      mocks.fetch.mockResolvedValueOnce(identity()).mockResolvedValueOnce(reply)
      const result = await resolve()
      expect(result.status).toBe(409)
      expect((await resolve()).status).toBe(409)
      expect((await dispatch()).status).toBe(409)
      expect(gate().status).toBe('uncertain')
      expect(mocks.fetch).toHaveBeenCalledTimes(2)
      expect(JSON.stringify([await result.json(), store.writes])).not.toContain('private response')
    },
  )

  it.each(['PUBLISHED', 'UNKNOWN'])('never overrides earlier %s provider evidence', async status => {
    await failed(status)
    expect((await resolve()).status).toBe(409)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it.each(['receipt', 'version', 'identity'])('does not close after a late %s change', async mode => {
    await failed()
    mocks.fetch.mockResolvedValueOnce(identity()).mockImplementationOnce(() => {
      if (mode === 'receipt') store.publish().published_at = '2026-12-01T00:00:00Z'
      if (mode === 'version') store.item().updated_at = 'later'
      if (mode === 'identity') store.tables.social_content_config[0].credentials.ig_user_id = '888'
      return container('ERROR')
    })
    expect((await resolve()).status).toBe(409)
    expect(gate().status).toBe('uncertain')
    expect((await reapprove()).status).toBe(409)
  })

  it('allows only a new versioned admin status check while the same container is still processing', async () => {
    vi.useFakeTimers()
    try {
      create()
      for (let i = 0; i < 5; i++) mocks.fetch.mockResolvedValueOnce(container('IN_PROGRESS'))
      const result = dispatch()
      await vi.advanceTimersByTimeAsync(8000)
      expect((await result).status).toBe(409)
      const before = binding()
      mocks.fetch.mockResolvedValueOnce(identity()).mockResolvedValueOnce(container('IN_PROGRESS'))
      expect((await resolve()).status).toBe(409)
      expect((await resolve(before)).status).toBe(409)
      expect((await dispatch()).status).toBe(409)
      mocks.fetch.mockResolvedValueOnce(identity()).mockResolvedValueOnce(container('EXPIRED'))
      expect((await resolve()).status).toBe(200)
      expect(publishCalls()).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('serializes simultaneous recovery requests and only allows one container observation', async () => {
    await failed()
    mocks.fetch.mockImplementation(async url => url.includes('username') ? identity() : container('ERROR'))
    const results = await Promise.all([resolve(), resolve()])
    expect(results.map(result => result.status).sort()).toEqual([200, 409])
    expect(mocks.fetch.mock.calls.filter(([url]) => url.includes('status_code'))).toHaveLength(1)
    expect(gate().instagram_failures).toHaveLength(1)
  })

  it('locks a changed receipt even when it races the last reconciliation write', async () => {
    await failed()
    mocks.fetch.mockResolvedValueOnce(identity()).mockResolvedValueOnce(container('ERROR'))
    store.controls.beforeWrite = (_, patch) => {
      if (patch.rag_context?.platform_submission_gate.status === 'confirmed_failure') store.publish().platform_post_id = 'late'
    }
    expect((await resolve()).status).toBe(409)
    expect((await reapprove()).status).toBe(409)
    expect((await dispatch()).status).toBe(409)
    expect(store.publish().platform_post_id).toBe('late')
  })

  it.each(['history', 'version', 'post', 'account'])('refuses fresh approval with changed %s', async mode => {
    await failed()
    mocks.fetch.mockResolvedValueOnce(identity()).mockResolvedValueOnce(container('ERROR'))
    expect((await resolve()).status).toBe(200)
    if (mode === 'history') gate().instagram_failures[0].image.creation_id = '456'
    if (mode === 'version') store.publish().updated_at = '2026-12-01T00:00:00Z'
    if (mode === 'post') store.publish().platform_post_id = 'posted'
    if (mode === 'account') store.tables.social_content_config[0].credentials.ig_user_id = '1234'
    expect((await reapprove()).status).toBe(409)
    expect((await dispatch()).status).toBe(409)
    expect(mocks.fetch).toHaveBeenCalledTimes(2)
  })

  it.each(['ERROR', 'EXPIRED'])('closes only verified %s, preserves the receipt and requires fresh approval plus explicit dispatch', async status => {
    await failed(status)
    const before = binding()
    const original = structuredClone(store.publish())
    const image = structuredClone(gate().instagram_image)
    mocks.fetch.mockResolvedValueOnce(identity()).mockResolvedValueOnce(container(status))
    const result = await resolve()
    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({ fresh_approval_required: true, submit_triggered: false })
    expect(gate().status).toBe('confirmed_failure')
    expect(gate().approved_fingerprint).toBeUndefined()
    expect(gate().approved_by).toBeUndefined()
    expect(gate().instagram_failures[0]).toMatchObject({ status, receipt: original, image })
    expect(store.publish()).toEqual(original)
    expect(isSocialReleaseLocked(store.item().rag_context)).toBe(true)
    expect(hasSocialCopyReleaseEvidence(store.item())).toBe(true)
    expect(mocks.sync).not.toHaveBeenCalled()
    expect((await resolve(before)).status).toBe(409)
    expect((await dispatch()).status).toBe(409)
    expect((await reapprove({ instagram_failure_release_id: 'other' })).status).toBe(409)
    expect((await reapprove({ expected_updated_at: before.expected_updated_at })).status).toBe(409)
    expect((await reapprove({ submit_after_approval: true })).status).toBe(409)
    expect((await reapprove()).status).toBe(200)
    expect(store.publish()).toEqual(original)
    expect(gate().approved_by).toBe('admin')
    expect((await dispatch({ expectedUpdatedAt: undefined })).status).toBe(409)
    expect((await dispatch({ targetPlatforms: undefined })).status).toBe(409)
    expect(mocks.fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ['https://graph.facebook.com/v20.0/789?fields=id,username', 'GET'],
      ['https://graph.facebook.com/v20.0/123?fields=id,status_code', 'GET'],
    ])
    mocks.fetch.mockResolvedValueOnce(identity()).mockResolvedValueOnce(Response.json({ id: '456' }))
      .mockResolvedValueOnce(container('FINISHED', '456')).mockResolvedValueOnce(Response.json({ id: '991' }))
    expect((await dispatch()).status).toBe(200)
    expect(gate().instagram_failures[0]).toMatchObject({ status, receipt: original, image })
    expect(gate().release_id).not.toBe(image.release_id)
    expect(gate().instagram_image.creation_id).toBe('456')
    expect(publishCalls()).toHaveLength(1)
  })
})
