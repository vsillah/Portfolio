import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ verifyAdmin: vi.fn(), isAuthError: vi.fn(), from: vi.fn() }))
vi.mock('@/lib/auth-server', () => ({ verifyAdmin: mocks.verifyAdmin, isAuthError: mocks.isAuthError }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { GET } from './route'

const request = () => new NextRequest('http://localhost/api/admin/outreach/warm-aca-cohort')

describe('read-only ACA cohort route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifyAdmin.mockResolvedValue({})
    mocks.isAuthError.mockReturnValue(false)
  })

  it('ranks beyond the ordinary 50-lead page and makes zero provider or write calls', async () => {
    const contacts = Array.from({ length: 120 }, (_, index) => ({
      id: index + 1, name: `Contact ${index + 1}`, email: `person${index + 1}@example.com`,
      lead_source: 'warm_referral', lead_score: index + 1, outreach_status: 'not_contacted',
      created_at: '2026-11-01T00:00:00Z', message: 'Prior referral.', do_not_contact: false, is_test_data: false,
    }))
    const range = vi.fn(async (start: number, end: number) => ({ data: contacts.slice(start, end + 1), error: null }))
    const contactQuery: Record<string, unknown> = { range }
    contactQuery.like = vi.fn(() => contactQuery)
    contactQuery.eq = vi.fn(() => contactQuery)
    contactQuery.order = vi.fn(() => contactQuery)
    mocks.from.mockImplementation((table: string) => {
      if (table === 'contact_submissions') return { select: vi.fn(() => contactQuery) }
      if (['pain_point_evidence', 'diagnostic_audits', 'sales_sessions', 'outreach_queue'].includes(table)) {
        return { select: vi.fn(() => ({ in: vi.fn(async () => ({ data: [], error: null })) })) }
      }
      throw new Error(`Unexpected provider or table: ${table}`)
    })
    const response = await GET(request())
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.review.rows).toHaveLength(100)
    expect(body.review.rows[0].contactId).toBe(120)
    expect(body.review.rows[99].contactId).toBe(21)
    expect(body.review.executionBoundary).toEqual({ providerCalls: 0, providerMessages: 0, sends: 0, externalActionsEnabled: false })
    expect(range).toHaveBeenCalledWith(0, 499)
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual(['contact_submissions', 'pain_point_evidence', 'diagnostic_audits', 'sales_sessions', 'outreach_queue'])
  })

  it('withholds partial ranking when a metadata query fails', async () => {
    const contactQuery: Record<string, unknown> = { range: vi.fn(async () => ({ data: [{ id: 1, name: 'Contact', lead_source: 'warm_referral' }], error: null })) }
    contactQuery.like = vi.fn(() => contactQuery)
    contactQuery.eq = vi.fn(() => contactQuery)
    contactQuery.order = vi.fn(() => contactQuery)
    mocks.from.mockImplementation((table: string) => table === 'contact_submissions'
      ? { select: vi.fn(() => contactQuery) }
      : { select: vi.fn(() => ({ in: vi.fn(async () => ({ data: [], error: table === 'outreach_queue' ? { message: 'failed' } : null })) })) })
    const response = await GET(request())
    expect(response.status).toBe(503)
    expect(await response.json()).not.toHaveProperty('review')
  })
})
