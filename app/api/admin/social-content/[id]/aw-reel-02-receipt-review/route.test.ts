import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { awReel02ApprovedPacketIds, AW_REEL_02_ID } from '@/lib/aw-reel-02-receipt-review'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), isAuthError: vi.fn(), rpc: vi.fn() }))
const calendarGuard = vi.hoisted(() => vi.fn(async (): Promise<Response | null> => null))
vi.mock('@/lib/social-calendar-review-gate', () => ({
  calendarReviewConflict: calendarGuard, calendarReviewBlocker: async () => null,
}))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: mocks.isAuthError }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { rpc: mocks.rpc } }))

import { POST } from './route'

const reviewer = '33333333-3333-4333-8333-333333333333'
const version = '2026-12-12T20:00:00.000Z'
const request = (body: Record<string, unknown>) => new NextRequest(
  `http://localhost/api/admin/social-content/${AW_REEL_02_ID}/aw-reel-02-receipt-review`,
  { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } },
)

describe('AW-REEL-02 receipt-review route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: reviewer }, isAdmin: true })
    mocks.isAuthError.mockReturnValue(false)
    mocks.rpc
      .mockResolvedValueOnce({ data: {
        recorded: true,
        privacy_decision_receipt_id: '865a4d78-90ba-420d-84ed-526c70dd720f',
        content_updated_at: version,
        external_execution: false,
      }, error: null })
      .mockResolvedValueOnce({ data: {
        work_item_id: '44444444-4444-4444-8444-444444444444',
        approval_id: '55555555-5555-4555-8555-555555555555',
        run_id: '66666666-6666-4666-8666-666666666666',
        external_execution: false,
      }, error: null })
  })

  it('stops before the first RPC without verified calendar reviews', async () => {
    calendarGuard.mockResolvedValueOnce(new Response(null, { status: 409 }))
    const response = await POST(request({ expected_content_updated_at: version, approved_packet_ids: awReel02ApprovedPacketIds() }), { params: { id: AW_REEL_02_ID } })
    expect(response.status).toBe(409)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('records the exact six packets and prepares only the internal platform gate', async () => {
    const response = await POST(request({ expected_content_updated_at: version, approved_packet_ids: awReel02ApprovedPacketIds() }), { params: { id: AW_REEL_02_ID } })
    expect(response.status).toBe(200)
    expect(mocks.rpc).toHaveBeenNthCalledWith(1, 'record_aw_reel_02_receipt_review', {
      p_social_content_id: AW_REEL_02_ID,
      p_source_content_updated_at: version,
      p_reviewer_id: reviewer,
      p_approved_packet_ids: awReel02ApprovedPacketIds(),
    })
    expect(mocks.rpc).toHaveBeenNthCalledWith(2, 'prepare_aw_reel_02_youtube_platform_submission_review', {
      p_social_content_id: AW_REEL_02_ID,
      p_expected_content_updated_at: version,
      p_privacy_decision_receipt_id: '865a4d78-90ba-420d-84ed-526c70dd720f',
      p_triggered_by_user_id: reviewer,
      p_idempotency_key: 'aw-reel-02:02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34:platform-submission',
    })
    expect(await response.json()).toMatchObject({ external_execution: false, platform_submission_gate: { external_execution: false } })
  })

  it('rejects a partial or substituted packet set before any RPC call', async () => {
    const response = await POST(request({ expected_content_updated_at: version, approved_packet_ids: ['wrong'] }), { params: { id: AW_REEL_02_ID } })
    expect(response.status).toBe(409)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('requires admin authorization before any receipt or platform action', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Admin access required', status: 403 })
    mocks.isAuthError.mockReturnValue(true)
    const response = await POST(request({ expected_content_updated_at: version, approved_packet_ids: awReel02ApprovedPacketIds() }), { params: { id: AW_REEL_02_ID } })
    expect(response.status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('returns a conflict on immutable evidence drift and does not continue to the platform gate', async () => {
    mocks.rpc.mockReset()
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'AW-REEL-02 evidence, claim, asset, lock, or publication state mismatched' } })
    const response = await POST(request({ expected_content_updated_at: version, approved_packet_ids: awReel02ApprovedPacketIds() }), { params: { id: AW_REEL_02_ID } })
    expect(response.status).toBe(409)
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
})
