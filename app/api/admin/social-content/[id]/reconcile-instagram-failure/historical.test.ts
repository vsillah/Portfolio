// @vitest-environment node
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmedImageFailure } from '@/lib/instagram-image-release'
import { publishToInstagram } from '@/lib/publishing/instagram'
import { imageStore } from '@/lib/instagram-image-release.test-fixtures'
import { historicalAttemptDigest } from '@/lib/instagram-historical-recovery'
import { socialReleaseFingerprint } from '@/lib/social-release-evidence'
import { publishSocialContentItem } from '@/lib/social-content-publisher'
import { isSocialReleaseLocked } from '@/lib/social-release-safety'
import { POST as approve } from '../platform-submission/route'
import { POST as reconcile } from './route'

const mocks = vi.hoisted(() => ({
  from: vi.fn(), getBucket: vi.fn(), download: vi.fn(), auth: vi.fn(), fetch: vi.fn(), sync: vi.fn(),
}))
// Isolate this unit from the independent calendar register lookup.
vi.mock('@/lib/social-calendar-review-gate', () => ({ calendarReviewConflict: async () => null }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.auth, isAuthError: (result: any) => !!result.error }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: {
  from: mocks.from, storage: { getBucket: mocks.getBucket, from: () => ({ download: mocks.download }) },
} }))
vi.mock('@/lib/social-content-calendar-linkage', () => ({ syncCampaignCalendarForSocialContent: mocks.sync }))
import { supabaseAdmin } from '@/lib/supabase'

const traceKeys = generateKeyPairSync('ed25519')
const auditKeys = generateKeyPairSync('ed25519')
const pin = (key: KeyObject) => key.export({ type: 'spki', format: 'der' }).toString('base64')
const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const at = (ms: number) => new Date(Date.now() + ms).toISOString()
const bytes = 'synthetic image'
const imageUrl = 'https://amadutown.com/synthetic/approved.jpg'
const context = { params: { id: 'social-1' } }
const receiptId = '4a886f78-279d-4bcc-af92-b3c24cd327f7'
const bucket = 'instagram-reconciliation-private'
let store: ReturnType<typeof imageStore>
let trace: Record<string, any>, audit: Record<string, any>
const gate = () => store.item().rag_context.platform_submission_gate
const request = (body: object) => new NextRequest('http://localhost/api/admin/social-content/social-1', {
  method: 'POST', body: JSON.stringify(body),
})
const resolve = (extra = {}) => reconcile(request({
  release_id: 'original', publish_row_id: receiptId, expected_updated_at: store.item().updated_at,
  expected_publish_updated_at: store.publish().updated_at, ...extra,
}), context)
const reapprove = (extra = {}) => approve(request({
  expected_updated_at: store.item().updated_at, platforms: ['instagram'], submit_after_approval: false,
  instagram_failure_release_id: 'original', ...extra,
}), context)
const dispatch = (extra = {}) => publishSocialContentItem({
  admin: supabaseAdmin, id: store.item().id, targetPlatforms: ['instagram'], expectedUpdatedAt: store.item().updated_at, ...extra,
})
const posts = () => mocks.fetch.mock.calls.filter(([, init]) => init.method === 'POST')
function signed(value: object, key: KeyObject) {
  const body = JSON.stringify(value)
  return { body, signature: sign(null, Buffer.from(body), key).toString('base64') }
}
function bundle() {
  const t = signed(trace, traceKeys.privateKey)
  const a = signed({ trace_sha256: sha(t.body), ...audit }, auditKeys.privateKey)
  return { trace: t, audit: a }
}
function inventory(name: string, total = 0) {
  return { total, pages: [{
    cursor: null, next: null, source_sha256: sha(name), records: total, captions_checked: total, image_items: total, images_checked: total,
    caption_matches: 0, similar_captions: 0, image_matches: 0, similar_images: 0, unresolved: 0,
  }] }
}
function file(source = bundle()) {
  return { data: new Blob([JSON.stringify(source)]), error: null }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-09-08T01:00:00.000Z'))
  vi.stubEnv('INSTAGRAM_RECOVERY_TRACE_PUBLIC_KEY', pin(traceKeys.publicKey))
  vi.stubEnv('INSTAGRAM_RECOVERY_AUDIT_PUBLIC_KEY', pin(auditKeys.publicKey))
  vi.stubGlobal('fetch', mocks.fetch)
  store = imageStore()
  store.tables.social_content_calendar_items = []
  Object.assign(store.item(), { image_url: imageUrl, updated_at: '2026-09-08T00:00:03.000Z' })
  delete gate().instagram_account_id
  delete gate().instagram_destination
  Object.assign(gate(), {
    release_id: 'original', status: 'uncertain', deterministic_failure: null, release_platforms: ['instagram'], reconciliation_required: true,
    claimed_at: '2026-09-08T00:00:01.000Z', approved_fingerprint: socialReleaseFingerprint(store.item()),
  })
  Object.assign(store.publish(), {
    id: receiptId, status: 'failed', error_message: 'Media ID is not available', updated_at: '2026-09-08T00:00:02.000Z',
  })
  const attempt = historicalAttemptDigest(store.item(), store.publish(), '789', sha(bytes))
  trace = {
    kind: 'instagram.provider-trace.v1', attempt, case_sha256: sha('case'), source: 'authenticated_meta_support_case',
    provider_record_sha256: sha('provider trace'), outcome: 'terminal_non_delivery', delayed_delivery_possible: false,
    scheduled: false, pending: false, post_id: null, terminal_at: at(-3000000), verified_at: at(-30000),
  }
  audit = {
    kind: 'instagram.delivery-inventory.v1', attempt, from: at(-3600000), through: at(-12000), verified_at: at(-5000),
    expires_at: at(180000), published: inventory('published', 3), scheduled: inventory('scheduled'), pending: inventory('pending'),
    archived: inventory('archived'), deleted: inventory('deleted'),
  }
  mocks.auth.mockResolvedValue({ user: { id: 'synthetic-admin' } })
  mocks.getBucket.mockResolvedValue({ data: { id: bucket, public: false } })
  mocks.download.mockImplementation(async () => file())
  mocks.fetch.mockImplementation(async (url: string) => {
    if (url === imageUrl) return new Response(bytes, { headers: { 'content-type': 'image/jpeg' } })
    throw new Error('No external requests allowed')
  })
  mocks.from.mockImplementation((table: string) => {
    const query = store.admin.from(table)
    if (table === 'social_content_calendar_items') query.or = () => query
    if (table === 'social_content_queue') {
      const select = query.select
      query.select = (fields: string, options?: { count?: string }) => {
        if (options?.count === 'exact') {
          const then = query.then
          query.then = (done: any, rejected: any) => then((result: any) => done({ ...result, count: result.data.length }), rejected)
        }
        return select(fields)
      }
    }
    return query
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('missing-container Instagram recovery', () => {
  it('preserves the original gate and receipt without manufacturing a container or submitting', async () => {
    const approval = structuredClone(gate()), receipt = structuredClone(store.publish())
    const result = await resolve()
    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({ fresh_approval_required: true, submit_triggered: false })
    expect(mocks.download).toHaveBeenCalledWith(`v1/${sha(JSON.stringify(['social-1', 'original', receiptId]))}.json`)
    expect(store.writes.map(w => w.table)).toEqual(['social_content_queue'])
    expect(store.publish()).toEqual(receipt)
    expect(gate().instagram_failures[0]).toMatchObject({
      original_gate: approval, receipt, status: 'TERMINAL_NON_DELIVERY', image: { account_id: '789', release_id: 'original' },
    })
    expect(gate().instagram_failures[0].image).not.toHaveProperty('creation_id')
    expect(gate().approved_by).toBeUndefined()
    expect(gate().approved_fingerprint).toBeUndefined()
    expect(isSocialReleaseLocked(store.item().rag_context)).toBe(true)
    expect((await dispatch()).status).toBe(409)
    expect((await reapprove({ submit_after_approval: true })).status).toBe(409)
    expect((await reapprove({ instagram_failure_release_id: 'wrong' })).status).toBe(409)
    expect(mocks.sync).not.toHaveBeenCalled()
    expect((await reapprove()).status).toBe(200)
    expect(store.publish()).toEqual(receipt)
    expect((await dispatch({ expectedUpdatedAt: undefined })).status).toBe(409)
    expect((await dispatch({ targetPlatforms: undefined })).status).toBe(409)
    expect(posts()).toHaveLength(0)
    expect(JSON.stringify(store.writes)).not.toMatch(/test-token|provider_record_sha256|signature|case_sha256/)
  })

  it.each(['auth', 'stale', 'rowVersion', 'caller', 'missing', 'public', 'sameKey', 'forged', 'signature', 'wrongRole'])(
    'rejects %s before media access', async mode => {
      const source = bundle()
      if (mode === 'auth') mocks.auth.mockResolvedValueOnce({ error: 'Forbidden', status: 403 })
      if (mode === 'public') mocks.getBucket.mockResolvedValueOnce({ data: { id: bucket, public: true } })
      if (mode === 'sameKey') vi.stubEnv('INSTAGRAM_RECOVERY_AUDIT_PUBLIC_KEY', pin(traceKeys.publicKey))
      if (mode === 'forged') source.trace.body = source.trace.body.replace('terminal_non_delivery', 'delivered')
      if (mode === 'signature') source.audit.signature = source.trace.signature
      if (mode === 'wrongRole') source.trace = signed(trace, auditKeys.privateKey)
      mocks.download.mockResolvedValueOnce(mode === 'missing' ? { error: { message: 'private' } } : file(source))
      const result = await resolve(mode === 'caller' ? source : mode === 'stale' ? { expected_updated_at: 'stale' }
        : mode === 'rowVersion' ? { expected_publish_updated_at: 'stale' } : {})
      expect(result.status).toBe(mode === 'auth' ? 403 : mode === 'caller' ? 400 : 409)
      expect(JSON.stringify(await result.json())).not.toMatch(/private|signature/)
      expect(store.writes).toHaveLength(0)
      expect(mocks.fetch).not.toHaveBeenCalled()
    })

  it.each([
    ['pending', () => { trace.pending = true }],
    ['scheduled', () => { trace.scheduled = true }],
    ['post', () => { trace.post_id = 'post' }],
    ['delayed', () => { trace.delayed_delivery_possible = true }],
    ['operator', () => { trace.source = 'operator' }],
    ['nonterminal', () => { trace.outcome = 'unknown' }],
    ['pre-claim', () => { trace.terminal_at = at(-3800000) }],
    ['other attempt', () => { trace.attempt = sha('another') }],
    ['stale', () => { audit.through = at(-400000) }],
    ['future', () => { audit.verified_at = at(1000) }],
    ['expired', () => { audit.expires_at = at(-1000) }],
    ['coverage gap', () => { audit.from = at(-10000) }],
    ['wrong trace', () => { audit.trace_sha256 = sha('other') }],
    ['wrong audit', () => { audit.attempt = sha('other') }],
    ['missing surface', () => { delete audit.archived }],
    ['a second root after a terminal page', () => {
      audit.published.pages.push(inventory('other', 2).pages[0]); audit.published.total += 2
    }],
    ['page after a terminal cursor', () => {
      audit.published.pages[0].next = sha('second')
      audit.published.pages.push({ ...inventory('second page', 2).pages[0], cursor: sha('second') }, inventory('last', 1).pages[0])
      audit.published.total += 3
    }],
    ['wrong cursor', () => {
      audit.published.pages[0].next = sha('second')
      audit.published.pages.push({ ...inventory('second page', 2).pages[0], cursor: sha('wrong') })
      audit.published.total += 2
    }],
    ['unchecked carousel items', () => { audit.published.pages[0].image_items = 5 }],
    ['truncated', () => { audit.published.pages[0].next = sha('next') }],
    ['missing checks', () => { audit.published.pages[0].images_checked = 2 }],
    ['bad count', () => { audit.published.total = 7 }],
    ['duplicate page', () => { audit.deleted = audit.pending }],
    ['unresolved', () => { audit.pending.pages[0].unresolved = 1 }],
    ['visual duplicate', () => { audit.scheduled.pages[0].image_matches = 1 }],
    ['near duplicate', () => { audit.published.pages[0].similar_captions = 1 }],
    ['account', () => { store.tables.social_content_config[0].credentials.ig_user_id = '790' }],
    ['image bytes', () => { mocks.fetch.mockResolvedValue(new Response('changed', { headers: { 'content-type': 'image/jpeg' } })) }],
    ['caption', () => { store.item().hashtags = ['changed']; gate().approved_fingerprint = socialReleaseFingerprint(store.item()) }],
    ['claim', () => { gate().claimed_at = '2026-09-08T00:00:01.500Z' }],
    ['release', () => { gate().release_id = 'other' }],
    ['approval', () => { gate().approved_by = 'other' }],
    ['receipt', () => { store.publish().created_at = at(-5000000) }],
    ['contrary', () => { store.publish().platform_post_id = 'existing' }],
    ['legacy mismatch', () => { gate().instagram_image_failure = 'unverified' }],
    ['scheduled queue', () => { store.item().status = 'scheduled'; gate().approved_fingerprint = socialReleaseFingerprint(store.item()) }],
    ['linked schedule', () => { store.tables.social_content_calendar_items.push({ id: 'linked' }) }],
    ['secondary target', () => {
      store.tables.social_content_queue.push({ ...store.item(), platform: 'facebook', target_platforms: ['facebook', 'instagram'], id: 'extra' })
    }],
    ['scheduled target', () => {
      store.tables.social_content_queue.push({ ...store.item(), platform: 'linkedin', target_platforms: ['instagram'], status: 'scheduled',
        scheduled_for: at(300000), post_text: 'changed', id: 'scheduled' })
    }],
    ['scheduled timestamp', () => { store.item().scheduled_for = at(60000); gate().approved_fingerprint = socialReleaseFingerprint(store.item()) }],
    ['queue duplicate', () => { store.tables.social_content_queue.push({ ...store.item(), id: 'other' }) }],
  ] as const)('rejects %s even with authentic signatures', async (_, alter) => {
    alter()
    expect((await resolve()).status).toBe(409)
    expect(store.writes).toHaveLength(0)
    expect(posts()).toHaveLength(0)
    expect(gate().status).toBe('uncertain')
  })

  it('accepts a contiguous inventory with more checked images than posts', async () => {
    Object.assign(audit.published.pages[0], { next: sha('second'), image_items: 9, images_checked: 9 })
    audit.published.pages.push({ ...inventory('second page', 2).pages[0], cursor: sha('second') })
    audit.published.total += 2
    expect((await resolve()).status).toBe(200)
  })

  it('ignores keys and packets in mutable metadata and never accepts caller-supplied trust', async () => {
    store.item().rag_context.recovery = { traceKey: pin(traceKeys.publicKey), auditKey: pin(auditKeys.publicKey), ...bundle() }
    gate().approved_fingerprint = socialReleaseFingerprint(store.item())
    audit.attempt = trace.attempt = historicalAttemptDigest(store.item(), store.publish(), '789', sha(bytes))
    vi.stubEnv('INSTAGRAM_RECOVERY_TRACE_PUBLIC_KEY', undefined)
    expect((await resolve({ traceKey: pin(traceKeys.publicKey) })).status).toBe(400)
    expect((await resolve()).status).toBe(409)
    expect(mocks.download).not.toHaveBeenCalled()
    expect(store.writes).toHaveLength(0)
  })

  it.each(['ERROR', 'EXPIRED'])('cannot relabel missing-ID evidence as %s with a recomputed checksum', async status => {
    expect((await resolve()).status).toBe(200)
    const history = gate().instagram_failures
    const original = structuredClone(history[0])
    history[0] = { ...original, status, readiness: status, image: { ...original.image, creation_id: '321' } }
    gate().instagram_history_digest = socialReleaseFingerprint({ history })
    expect(confirmedImageFailure(store.item(), [store.publish()])).toBeNull()
    expect((await reapprove()).status).toBe(409)

    history[0] = original
    gate().instagram_history_digest = socialReleaseFingerprint({ history })
    expect((await reapprove()).status).toBe(200)
    const forged = gate().instagram_failures
    forged[0] = { ...original, status, readiness: status, image: { ...original.image, creation_id: '321' } }
    gate().instagram_history_digest = socialReleaseFingerprint({ history: forged })
    store.writes.length = 0
    expect((await dispatch()).status).toBe(409)
    Object.assign(gate(), { status: 'submitting', release_id: 'claim', claimed_at: at(0), release_platforms: ['instagram'] })
    const result = await publishToInstagram({
      contentId: store.item().id, imageUrl, postText: store.item().post_text, hashtags: store.item().hashtags,
      instagramAccountId: '789', releaseClaimId: 'claim',
      imageAttempt: { claimed: structuredClone(store.item()), receipt: structuredClone(store.publish()) },
    })
    expect(result.success).toBe(false)
    expect(store.writes).toHaveLength(0)
    expect(posts()).toHaveLength(0)
  })

  it('permits one concurrent resolution and rejects replay', async () => {
    const results = await Promise.all([resolve(), resolve()])
    expect(results.map(r => r.status).sort()).toEqual([200, 409])
    expect((await resolve()).status).toBe(409)
    expect(store.writes).toHaveLength(1)
  })

  it('rejects a late receipt change without overwriting it', async () => {
    mocks.download.mockImplementationOnce(async () => {
      store.publish().platform_post_url = 'https://example.test/posted'
      return file()
    })
    expect((await resolve()).status).toBe(409)
    expect(store.writes).toHaveLength(0)
  })

  it.each(['tamper', 'stale', 'revoked', 'replaced', 'duplicate'])('rechecks %s proof before reapproval', async mode => {
    expect((await resolve()).status).toBe(200)
    if (mode === 'tamper') gate().instagram_failures[0].original_gate.approved_by = 'changed'
    if (mode === 'stale') vi.advanceTimersByTime(180001)
    if (mode === 'revoked') mocks.download.mockResolvedValueOnce({ error: {} })
    if (mode === 'replaced') trace.provider_record_sha256 = sha('different')
    if (mode === 'duplicate') audit.published.pages[0].caption_matches = 1
    expect((await reapprove()).status).toBe(409)
    expect(posts()).toHaveLength(0)
  })

  it.each(['case', 'image', 'account', 'new audit', 'old approval'])('rejects changed %s at manual dispatch', async mode => {
    expect((await resolve()).status).toBe(200)
    expect((await reapprove()).status).toBe(200)
    if (mode === 'case') trace.case_sha256 = sha('new case')
    if (mode === 'image') mocks.fetch.mockResolvedValue(new Response('new bytes', { headers: { 'content-type': 'image/jpeg' } }))
    if (mode === 'account') store.tables.social_content_config[0].credentials.ig_user_id = '777'
    if (mode === 'new audit') audit.verified_at = at(-1000)
    if (mode === 'old approval') gate().approved_version = gate().instagram_failures[0].original_gate.approved_version
    store.writes.length = 0
    expect((await dispatch()).status).toBe(409)
    expect(store.writes).toHaveLength(0)
    expect(posts()).toHaveLength(0)
  })

  it('requires another versioned explicit approval after the authorized inventory expires', async () => {
    expect((await resolve()).status).toBe(200)
    expect((await reapprove()).status).toBe(200)
    const stale = store.item().updated_at
    vi.advanceTimersByTime(180001)
    audit.through = at(-20000); audit.verified_at = at(-10000); audit.expires_at = at(120000)
    expect((await dispatch()).status).toBe(409)
    expect((await reapprove()).status).toBe(200)
    expect((await dispatch({ expectedUpdatedAt: stale })).status).toBe(409)
    expect(posts()).toHaveLength(0)
  })

  it('checks expiry again at adapter entry before touching the failed receipt', async () => {
    expect((await resolve()).status).toBe(200)
    expect((await reapprove()).status).toBe(200)
    const original = structuredClone(store.publish())
    store.controls.beforeWrite = (_, patch) => {
      if (patch.rag_context?.platform_submission_gate.status === 'submitting') vi.advanceTimersByTime(180001)
    }
    store.writes.length = 0
    expect((await dispatch()).status).toBe(409)
    expect(store.publish()).toEqual(original)
    expect(store.writes.some(w => w.table === 'social_content_publishes')).toBe(false)
    expect(posts()).toHaveLength(0)
  })

  it.each(['unchanged', 'case', 'image', 'account', 'expired'])('checks %s proof before the final mocked publish', async mode => {
    const original = structuredClone(store.publish())
    expect((await resolve()).status).toBe(200)
    expect((await reapprove()).status).toBe(200)
    let changed = false
    mocks.fetch.mockImplementation(async (url: string) => {
      if (url === imageUrl) return new Response(changed && mode === 'image' ? 'new' : bytes, { headers: { 'content-type': 'image/jpeg' } })
      if (url.endsWith('/789?fields=id,username')) return Response.json({ id: '789', username: 'amadutown' })
      if (url.endsWith('/789/media')) return Response.json({ id: '321' })
      if (url.endsWith('/321?fields=id,status_code')) {
        changed = true
        if (mode === 'case') trace.case_sha256 = sha('changed')
        if (mode === 'account') store.tables.social_content_config[0].credentials.ig_user_id = '777'
        if (mode === 'expired') vi.advanceTimersByTime(180001)
        return Response.json({ id: '321', status_code: 'FINISHED' })
      }
      if (url.endsWith('/789/media_publish')) return Response.json({ id: '999' })
      throw new Error('unexpected synthetic URL')
    })
    expect((await dispatch()).status).toBe(mode === 'unchanged' ? 200 : 409)
    expect(changed).toBe(true)
    expect(posts().filter(([url]) => url.endsWith('/media_publish'))).toHaveLength(mode === 'unchanged' ? 1 : 0)
    expect(gate().instagram_failures[0].receipt).toEqual(original)
  })

  it('rechecks the inventory before manual dispatch and keeps the failed receipt on conflict', async () => {
    expect((await resolve()).status).toBe(200)
    expect((await reapprove()).status).toBe(200)
    audit.pending.pages[0].similar_images = 1
    expect((await dispatch()).status).toBe(409)
    expect(store.publish().status).toBe('failed')
    expect(posts()).toHaveLength(0)
  })
})
