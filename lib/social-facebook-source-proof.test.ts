import { describe, expect, it, vi } from 'vitest'
import { makeSyntheticFacebookEvidence } from './__fixtures__/facebook-evidence'

const pin = vi.hoisted(() => ({ current: vi.fn() }))
vi.mock('./social-open-brain', async importOriginal => ({
  ...(await importOriginal<typeof import('./social-open-brain')>()),
  currentBrainReceipts: pin.current,
}))

import { brainCitation, BRAIN_KIND } from './social-open-brain'
import { verifyFacebookEvidence } from './social-facebook-evidence'
import { isFacebookCalendarDraft, projectFacebookSourceProof } from './social-facebook-source-proof'

const now = new Date('2026-12-17T15:00:00.000Z')

async function fixture() {
  const f = makeSyntheticFacebookEvidence()
  const source = {
    receipt_id: f.receiptId, source_id: 'open-brain:synthetic-only', source_kind: BRAIN_KIND,
    source_group: 'codex_insights', approval_status: 'approved', approved_at: f.version,
    approved_by: 'owner-1', observed_at: f.version, privacy_classification: 'public_safe',
    provenance: 'synthetic approval trace', summary_sha256: 'b'.repeat(64), raw_content_included: false,
    product_identity: 'portfolio', label: 'Portfolio source review',
    approved_summary: 'A draft can carry a reviewed source summary.',
    metadata: { artifact_sha256: 'a'.repeat(64) },
  }
  f.work.metadata.source_receipts = [brainCitation(source as never)]
  pin.current.mockResolvedValue([source])
  f.queue.rag_context = {
    ...f.queue.rag_context, source: 'social_content_calendar_authorization',
    source_type: 'social_content_calendar_item', channel: 'facebook',
    publish_gate: 'platform_review_gated', external_execution_enabled: false,
    calendar_metadata: {
      open_brain_receipt_id: f.receiptId,
      facebook_evidence: structuredClone(f.calendar.metadata.facebook_evidence),
    },
  }
  const from = vi.fn((table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: table === 'social_content_calendar_items' ? f.calendar
        : table === 'agent_work_items' ? f.work : null, error: null }),
      single: async () => ({ data: table === 'social_content_research_packets' ? f.packet : null, error: null }),
    }
    return query
  })
  const admin = { from } as never
  const expected = await verifyFacebookEvidence(admin, { ...f, receiptId: f.receiptId, now })
  from.mockClear()
  f.calendar.authorization_status = 'authorized'
  f.calendar.metadata.facebook_evidence_digest = expected
  return { ...f, admin, from, source }
}

describe('read-only Facebook source proof', () => {
  it('projects a safe source summary from the genuine calendar handoff shape', async () => {
    const f = await fixture()
    expect(isFacebookCalendarDraft(f.queue)).toBe(true)
    const result = await projectFacebookSourceProof(f.admin, { queue: f.queue, ownerId: 'owner-1', now })
    expect(result).toEqual({ status: 'verified', saved_version: f.version,
      source_label: 'Portfolio source review', source_summary: 'A draft can carry a reviewed source summary.', observed_at: f.version })
    expect(JSON.stringify(result)).not.toContain(f.receiptId)
    expect(f.from.mock.calls.map(call => call[0])).toEqual([
      'social_content_calendar_items', 'agent_work_items', 'social_content_research_packets',
    ])
  })

  it('accepts equivalent JSONB bindings after key order changes', async () => {
    const f = await fixture()
    const reorder = (input: any): any => Array.isArray(input) ? input.map(reorder)
      : input && typeof input === 'object'
        ? Object.fromEntries(Object.entries(input).reverse().map(([key, row]) => [key, reorder(row)]))
        : input
    f.queue.rag_context.calendar_metadata.facebook_evidence = reorder(f.calendar.metadata.facebook_evidence)
    expect((await projectFacebookSourceProof(f.admin, { queue: f.queue, ownerId: 'owner-1', now })).status).toBe('verified')
  })

  it('blocks a source projection that changes after the verified handoff read', async () => {
    const f = await fixture()
    pin.current.mockReset()
    pin.current.mockResolvedValueOnce([f.source]).mockResolvedValueOnce([f.source])
      .mockResolvedValueOnce([{ ...f.source, approved_summary: 'Changed synthetic summary.', summary_sha256: 'c'.repeat(64) }])
    expect((await projectFacebookSourceProof(f.admin, { queue: f.queue, ownerId: 'owner-1', now })).status).toBe('blocked')
  })

  it.each([
    ['swapped queue receipt', f => { f.queue.rag_context.calendar_metadata.open_brain_receipt_id = 'coverage:' + '8'.repeat(32) }],
    ['swapped queue evidence', f => { f.queue.rag_context.calendar_metadata.facebook_evidence.packet_id = 'other' }],
    ['wrong viewer', f => { f.ownerId = 'other-owner' }],
    ['stale packet', f => { f.packet.retrieved_at = '2026-12-01T00:00:00.000Z' }],
    ['revoked digest', f => { f.calendar.metadata.facebook_evidence_digest = '0'.repeat(64) }],
    ['missing source', f => { pin.current.mockResolvedValue([]) }],
    ['private source', f => { f.source.privacy_classification = 'private' }],
    ['unsafe summary', f => { f.source.approved_summary = 'Secret: token=private' }],
    ['missing calendar', f => { f.calendar.id = 'other-calendar' }],
  ] as Array<[string, (f: any) => void]>)('blocks %s without leaking source fields', async (_, mutate) => {
    const f = await fixture()
    const input = { ...f, ownerId: 'owner-1' }
    mutate(input)
    const result = await projectFacebookSourceProof(f.admin, { queue: f.queue, ownerId: input.ownerId, now })
    expect(result).toMatchObject({ status: 'blocked', saved_version: f.version })
    expect(JSON.stringify(result)).not.toContain(f.receiptId)
    expect(JSON.stringify(result)).not.toContain(f.source.approved_summary)
  })

  it('shows pending authorization without a verified citation', async () => {
    const f = await fixture()
    f.calendar.authorization_status = 'pending'
    const result = await projectFacebookSourceProof(f.admin, { queue: f.queue, ownerId: 'owner-1', now })
    expect(result.status).toBe('pending')
    expect(JSON.stringify(result)).not.toContain(f.source.approved_summary)
  })

  it('keeps unrelated Facebook content outside this projection', async () => {
    expect(isFacebookCalendarDraft({ platform: 'facebook', rag_context: { source: 'manual' } })).toBe(false)
    expect(isFacebookCalendarDraft({ platform: 'facebook', rag_context: { calendar_item_id: 'calendar-1' } })).toBe(true)
  })
})
