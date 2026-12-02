import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), isAuthError: vi.fn(), from: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: mocks.isAuthError }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { GET } from './route'

const request = (query = '') => new NextRequest(`http://localhost/api/admin/outreach/warm-aca-cohort${query}`)
const contact = (id: number, change: Record<string, unknown> = {}) => ({
  id, name: `Contact ${id}`, email: `private${id}@example.com`, phone_number: '+15555550123',
  lead_source: 'warm_referral', lead_score: id, outreach_status: 'not_contacted',
  created_at: '2026-11-01T00:00:00Z', message: 'Prior referral.', do_not_contact: false,
  is_test_data: false, ...change,
})

function mockRead(contacts: Record<string, unknown>[], reportedCount = contacts.length) {
  const range = vi.fn(async (start: number, end: number) => ({ data: contacts.slice(start, end + 1), error: null, count: reportedCount }))
  const query: Record<string, unknown> = { range }
  query.like = vi.fn(() => query)
  query.order = vi.fn(() => query)
  mocks.from.mockImplementation((table: string) => {
    if (table === 'contact_submissions') return { select: vi.fn(() => query) }
    if (['pain_point_evidence', 'diagnostic_audits', 'sales_sessions', 'outreach_queue'].includes(table)) {
      return { select: vi.fn(() => ({ in: vi.fn(async () => ({ data: [], error: null, count: 0 })) })) }
    }
    throw new Error(`Unexpected table: ${table}`)
  })
  return range
}

describe('read-only ACA cohort route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({})
    mocks.isAuthError.mockReturnValue(false)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('requires admin authorization before serving a Preview fixture', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    mocks.isAuthError.mockReturnValue(true)
    mocks.verifyAdmin.mockResolvedValue({ error: 'Unauthorized', status: 401 })
    const response = await GET(request('?qa_fixture=synthetic-100-candidates'))
    expect(response.status).toBe(401)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it.each([0, 3, 99])('withholds %i eligible rows with only a typed aggregate blocker', async (count) => {
    mockRead(Array.from({ length: count }, (_, index) => contact(index + 1)))
    const response = await GET(request())
    const body = await response.json()
    expect(response.status).toBe(409)
    expect(body).toEqual({ complete: false, blocker: { code: 'cohort_under_100', targetCount: 100, eligibleCount: count } })
    expect(JSON.stringify(body)).not.toMatch(/private|phone_number|Contact|\+1555|review|rows/)
  })

  it('withholds a 100-row read when suppression and test filtering leave only 98 eligible', async () => {
    mockRead(Array.from({ length: 100 }, (_, index) => contact(index + 1, index === 0 ? { do_not_contact: true } : index === 1 ? { is_test_data: true } : {})))
    const response = await GET(request())
    expect(response.status).toBe(409)
    expect((await response.json()).blocker.eligibleCount).toBe(98)
  })

  it.each([100, 120])('returns exactly 100 ranked review candidates from %i eligible rows without writes or external requests', async (count) => {
    const range = mockRead(Array.from({ length: count }, (_, index) => contact(index + 1)))
    const external = vi.spyOn(globalThis, 'fetch')
    const response = await GET(request())
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.complete).toBe(true)
    expect(body.review.rows).toHaveLength(100)
    expect(body.review.rows[0].contactId).toBe(count)
    expect(body.review.rows[99].contactId).toBe(count - 99)
    expect(body.review.eligibleCohortCount).toBe(count)
    expect(body.review.executionBoundary).toEqual({ providerCalls: 0, providerMessages: 0, sends: 0, externalActionsEnabled: false })
    expect(range).toHaveBeenCalledWith(0, 499)
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual(['contact_submissions', 'pain_point_evidence', 'diagnostic_audits', 'sales_sessions', 'outreach_queue'])
    expect(external).not.toHaveBeenCalled()
    external.mockRestore()
  })

  it('withholds misleading completion metadata and all contact fields', async () => {
    mockRead([contact(1), contact(2), contact(3)], 100)
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'Complete warm cohort unavailable; review ranking withheld.' })
  })

  it('withholds partial ranking when a metadata query fails', async () => {
    mockRead([contact(1)])
    const baseFrom = mocks.from.getMockImplementation()!
    mocks.from.mockImplementation((table: string) => table === 'outreach_queue'
      ? { select: vi.fn(() => ({ in: vi.fn(async () => ({ data: [], error: { message: 'failed' } })) })) }
      : baseFrom(table))
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).not.toHaveProperty('review')
  })

  it('serves only the exact protected Preview fixture without a database or external request', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    const external = vi.spyOn(globalThis, 'fetch')
    const response = await GET(request('?qa_fixture=synthetic-100-candidates'))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.qa_fixture).toEqual({ id: 'synthetic-100-candidates', synthetic: true, preview_only: true, read_only: true, external_execution_enabled: false })
    expect(body.review.rows).toHaveLength(100)
    expect(body.review.rows[0].contactId).toBe(-100)
    expect(body.review.rows.every((row: { preparation: { firstAsk: string; factualCompliment: string; secondAsk: string; smsFinalSendGate: { open: boolean } } }) =>
      typeof row.preparation.firstAsk === 'string' && typeof row.preparation.factualCompliment === 'string' && typeof row.preparation.secondAsk === 'string' && row.preparation.smsFinalSendGate.open === false)).toBe(true)
    expect(JSON.stringify(body)).not.toMatch(/private\d+@example|\+1555/)
    expect(mocks.from).not.toHaveBeenCalled()
    expect(external).not.toHaveBeenCalled()
    external.mockRestore()
  })

  it.each(['production', 'development', 'test', ''])('rejects the fixture outside exact Preview qualification (%s)', async (environment) => {
    vi.stubEnv('VERCEL_ENV', environment)
    const response = await GET(request('?qa_fixture=synthetic-100-candidates'))
    expect(response.status).toBe(404)
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('rejects unknown fixture IDs even in Preview', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    const response = await GET(request('?qa_fixture=other'))
    expect(response.status).toBe(404)
    expect(mocks.from).not.toHaveBeenCalled()
  })
})
