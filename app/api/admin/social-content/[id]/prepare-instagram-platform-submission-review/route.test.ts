import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), isAuthError: vi.fn(), rpc: vi.fn() }))
const calendarGuard = vi.hoisted(() => vi.fn(async (): Promise<Response | null> => null))
vi.mock('@/lib/social-calendar-review-gate', () => ({
  calendarReviewConflict: calendarGuard, calendarReviewBlocker: async () => null,
}))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: mocks.isAuthError }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { rpc: mocks.rpc } }))

import { POST } from './route'

const id = 'c12378f2-36de-4bf7-8c5d-0ce754e727eb'
const calendarItemId = 'd12378f2-36de-4bf7-8c5d-0ce754e727eb'
const campaignId = 'e12378f2-36de-4bf7-8c5d-0ce754e727eb'
const version = '2026-12-14T04:42:32.240931Z'
const sourceVersion = '2026-12-13T18:43:26.116986Z'
const kinds = ['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'] as const
const receipts = Object.fromEntries(kinds.map((kind, index) => [kind, {
  receipt_id: `instagram-receipt:${kind}:${index}`,
  status: 'approved', content_updated_at: version,
  evidence_ref: `artifacts/instagram/${kind}.json`, evidence_sha256: `${String(index + 1).repeat(64)}`,
  ...(kind === 'visual' ? { asset_count: 8, asset_sha256s: Array.from({ length: 8 }, (_, assetIndex) => `${String(assetIndex + 1).repeat(64)}`) } : {}),
}]))
const body = { expected_content_updated_at: version, source_content_updated_at: sourceVersion,
  calendar_item_id: calendarItemId, campaign_id: campaignId, receipts }
const request = (data: Record<string, unknown>) => new NextRequest(`http://localhost/api/admin/social-content/${id}/prepare-instagram-platform-submission-review`,
  { method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json' } })

describe('POST prepare-instagram-platform-submission-review', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: '33333333-3333-4333-8333-333333333333' }, isAdmin: true })
    mocks.isAuthError.mockReturnValue(false)
    mocks.rpc.mockResolvedValue({ data: { work_item_id: '44444444-4444-4444-8444-444444444444', external_execution: false }, error: null })
  })

  it('stops before the first RPC without verified calendar reviews', async () => {
    calendarGuard.mockResolvedValueOnce(new Response(null, { status: 409 }))
    const response = await POST(request(body), { params: { id } })
    expect(response.status).toBe(409)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('binds the exact Instagram identities and all six receipts to the protected RPC', async () => {
    const response = await POST(request(body), { params: { id } })
    expect(mocks.rpc).toHaveBeenCalledWith('prepare_instagram_platform_submission_review', {
      p_social_content_id: id, p_calendar_item_id: calendarItemId, p_campaign_id: campaignId,
      p_expected_content_updated_at: version, p_source_content_updated_at: sourceVersion,
      p_receipts: receipts, p_triggered_by_user_id: '33333333-3333-4333-8333-333333333333',
      p_idempotency_key: `instagram-platform-submission-review:${id}:${calendarItemId}:${campaignId}:${version}`,
    })
    expect(await response.json()).toMatchObject({ external_execution: false,
      canonical_href: `/admin/social-content/${id}?step=submit&review=mobile&proposal=44444444-4444-4444-8444-444444444444#social-platform-submission-gate` })
  })

  it('rejects incomplete evidence before any RPC call', async () => {
    const incomplete = { ...body, receipts: { ...receipts, challenger: undefined } }
    const response = await POST(request(incomplete), { params: { id } })
    expect(response.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('requires all eight visual asset hashes', async () => {
    const incompleteVisual = { ...body, receipts: { ...receipts, visual: { ...receipts.visual, asset_sha256s: [] } } }
    const response = await POST(request(incompleteVisual), { params: { id } })
    expect(response.status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('requires admin authorization', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Admin access required', status: 403 })
    mocks.isAuthError.mockReturnValue(true)
    const response = await POST(request(body), { params: { id } })
    expect(response.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('returns conflict for stale or mismatched evidence', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'Instagram review preparation is stale' } })
    const response = await POST(request(body), { params: { id } })
    expect(response.status).toBe(409)
  })
})
