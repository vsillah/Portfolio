import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), from: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: (value: object) => 'error' in value }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from, rpc: mocks.rpc } }))
import { GET, POST } from './route'

const path = 'http://localhost/api/admin/merchandise/historical-recovery'
const uuid = '11111111-1111-4111-8111-111111111111'
const post = (body: object) => new NextRequest(path, { method: 'POST', body: JSON.stringify(body) })

describe('historical merchandise recovery admin boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({ user: { id: uuid } })
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Provider calls are forbidden') }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('denies unauthenticated and non-admin access before database reads or writes', async () => {
    mocks.verifyAdmin.mockResolvedValue({ error: 'Admin access required', status: 403 })
    expect((await GET(new NextRequest(path))).status).toBe(403)
    expect((await POST(post({ action: 'prepare', caseId: uuid, state: 'draft_adoption_prepared' }))).status).toBe(403)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('redacts provider fingerprint and exposes only masked payment evidence', async () => {
    const limit = vi.fn().mockResolvedValue({ data: [{ id: uuid, order_id: 202,
      classification: 'existing_unconfirmed_provider_draft', payment_intent_masked: '••••5678',
      provider_fingerprint: 'b'.repeat(64), reviewer_id: uuid, rollback_owner_id: uuid,
      created_at: '2026-12-06T12:00:00Z' }], error: null })
    const eventOrder = vi.fn().mockResolvedValue({ data: [{ case_id: uuid, state: 'draft_adoption_prepared' }], error: null })
    mocks.from.mockImplementation((table: string) => table === 'merchandise_recovery_cases'
      ? { select: () => ({ order: () => ({ limit }) }) }
      : { select: () => ({ in: () => ({ order: eventOrder }) }) })
    const response = await GET(new NextRequest(path))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.cases[0]).toMatchObject({ state: 'draft_adoption_prepared', provider_fingerprint_masked: 'bbbbbbbb…' })
    expect(JSON.stringify(body)).not.toContain('b'.repeat(64))
    expect(JSON.stringify(body)).not.toMatch(/shipping_address|guest_email|stripe_payment_intent_id/i)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
  })

  it('rejects unsupported external actions and forwards only allowlisted preparation', async () => {
    expect((await POST(post({ action: 'confirm_provider_order' }))).status).toBe(400)
    expect((await POST(post({ action: 'prepare', caseId: uuid, state: 'fulfill' }))).status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.rpc.mockResolvedValue({ data: true, error: null })
    const response = await POST(post({ action: 'prepare', caseId: uuid, state: 'draft_adoption_prepared' }))
    expect(response.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('prepare_merchandise_recovery_step', {
      p_case_id: uuid, p_state: 'draft_adoption_prepared', p_reviewer_id: uuid,
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not expose database details when current evidence or order state rejects opening', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'private provider detail' } })
    const response = await POST(post({ action: 'open', orderId: 1,
      classification: 'paid_missing_fulfillment_order', evidenceId: uuid,
      rollbackOwnerId: uuid, idempotencyKey: uuid }))
    expect(response.status).toBe(409)
    expect(JSON.stringify(await response.json())).not.toContain('private provider detail')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('routes an incomplete-payment evidence receipt only through the guarded case function', async () => {
    mocks.rpc.mockResolvedValue({ data: uuid, error: null })
    const response = await POST(post({ action: 'open', orderId: 27,
      classification: 'payment_incomplete_no_provider_order', evidenceId: uuid,
      rollbackOwnerId: uuid, idempotencyKey: uuid }))
    expect(response.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith('open_merchandise_recovery_case', {
      p_order_id: 27, p_classification: 'payment_incomplete_no_provider_order',
      p_evidence_id: uuid, p_reviewer_id: uuid, p_rollback_owner_id: uuid,
      p_idempotency_key: uuid,
    })
    expect(mocks.from).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
  })
})
