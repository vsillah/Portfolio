import { describe, expect, it, vi } from 'vitest'
import { makeSyntheticFacebookEvidence } from './__fixtures__/facebook-evidence'

const pin = vi.hoisted(() => ({ current: vi.fn() }))
vi.mock('./social-open-brain', () => ({
  currentBrainReceipts: pin.current,
  brainCitation: (row: { receipt_id: string }) => ({ receipt_id: row.receipt_id, source_kind: 'open_brain_approved_projection' }),
}))
import { verifyFacebookEvidence } from './social-facebook-evidence'

const now = new Date('2026-12-17T15:00:00.000Z')
function fixture() {
  const f = makeSyntheticFacebookEvidence()
  const admin = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ single: async () => ({ data: f.packet, error: null }) }) }) }) }) }
  pin.current.mockResolvedValue([{ receipt_id: f.receiptId, approved_by: 'owner-1',
    privacy_classification: 'public_safe', metadata: { artifact_sha256: 'a'.repeat(64) } }])
  return { ...f, admin }
}

describe('Facebook evidence binding', () => {
  it('accepts measured, attributable evidence and keeps its digest across copy-version changes', async () => {
    const f = fixture()
    const first = await verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })
    f.calendar.authorization_status = 'authorized'
    f.calendar.metadata.facebook_evidence_digest = first
    f.queue.updated_at = '2026-12-17T15:00:00.000Z'
    expect(await verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })).toBe(first)
    expect(first).toMatch(/^[a-f0-9]{64}$/)
  })
  it('survives JSONB key order and rejects an authorized row without the exact saved digest', async () => {
    const f = fixture()
    const expected = await verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })
    f.calendar.authorization_status = 'authorized'
    await expect(verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })).rejects.toThrow()
    f.calendar.metadata.facebook_evidence_digest = expected
    const reorder = (value: any): any => Array.isArray(value) ? value.map(reorder)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reorder(item)])) : value
    f.packet = reorder(f.packet)
    expect(await verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })).toBe(expected)
  })
  it('derives a missing seed from the locked pending calendar version', async () => {
    const f = fixture()
    delete f.calendar.metadata.facebook_evidence.queue_seed_version
    const prior = structuredClone(f.calendar.metadata)
    const value = await verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })
    expect(value).toMatch(/^[a-f0-9]{64}$/)
    expect(f.calendar.metadata).toEqual(prior)
  })
  it('accepts an exact nested freshness receipt and binds an expiry change to the digest', async () => {
    const f = fixture()
    f.packet.actor_metadata.source_freshness_receipt = {
      status: 'passed', evidence_version: f.version, expires_at: '2026-12-20T15:45:13.378Z',
    }
    delete f.calendar.metadata.facebook_evidence.source_freshness_receipt
    const nested = await verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })
    f.packet.actor_metadata.source_freshness_receipt.expires_at = '2026-12-19T15:45:13.378Z'
    const changed = await verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })
    expect(changed).not.toBe(nested)
  })
  it.each([
    ['missing receipt', f => { f.work.metadata.source_receipts = [] }],
    ['wrong channel', f => { f.packet.platform = 'instagram' }],
    ['unscored', f => { f.packet.outlier_score = null }],
    ['stale', f => { f.packet.retrieved_at = '2026-12-01T00:00:00.000Z' }],
    ['duplicate comparison', f => { f.packet.actor_metadata.facebook_performance_input.observations[1].object_url =
      f.packet.actor_metadata.facebook_performance_input.observations[0].object_url }],
    ['forged metric', f => { f.packet.actor_metadata.facebook_performance_input.observations[0].metric.value = 900 }],
    ['weak momentum', f => { f.packet.pattern_packet.facebook_evidence.public_signal_measurement_receipt.public_attention_score = 0.2 }],
    ['wrong owner', f => { f.calendar.metadata.facebook_evidence.owner_id = 'other' }],
    ['wrong first-party hash', f => { f.packet.pattern_packet.facebook_evidence.first_party_proof_sha256 = 'b'.repeat(64) }],
    ['unbound seed', f => { f.calendar.metadata.facebook_evidence.queue_seed_version = '2026-12-15T15:00:00.000Z' }],
    ['changed queue binding', f => { f.queue.rag_context.calendar_item_id = 'other' }],
    ['rights absent', f => { f.packet.pattern_packet.facebook_evidence.rights_status = 'pending' }],
    ['operator review missing', f => { delete f.packet.actor_metadata.operator_review }],
    ['operator review stale', f => { f.packet.actor_metadata.operator_review.reviewed_at = '2026-12-01T00:00:00.000Z' }],
    ['practitioner receipt missing', f => { delete f.packet.actor_metadata.practitioner_evidence }],
    ['source freshness stale', f => { f.calendar.metadata.facebook_evidence.source_freshness_receipt.expires_at = '2026-12-16T00:00:00.000Z' }],
    ['freshness version drift', f => { f.calendar.metadata.facebook_evidence.source_freshness_receipt.evidence_version = '2026-12-15T00:00:00.000Z' }],
    ['extra bound payload', f => { f.calendar.metadata.facebook_evidence.source_freshness_receipt.raw_export = 'private' }],
    ['empty bound receipt', f => { f.calendar.metadata.facebook_evidence.source_freshness_receipt = {} }],
    ['empty nested receipt', f => { f.packet.actor_metadata.source_freshness_receipt = {} }],
    ['conflicting nested freshness', f => { f.packet.actor_metadata.source_freshness_receipt = {
      status: 'passed', evidence_version: f.version, expires_at: '2026-12-19T00:00:00.000Z' } }],
    ['historical hold', f => { f.calendar.metadata.cancelled_at = f.version }],
    ['nonstandard port', f => { f.packet.source_url = 'https://www.facebook.com:8080/portfolio/posts/1000' }],
    ['video research for a still image', f => { f.packet.source_url = 'https://www.facebook.com/reel/1000' }],
    ['noncanonical Facebook URL', f => { f.packet.source_url = 'https://www.facebook.com/share/p/1000' }],
  ] as Array<[string, (value: ReturnType<typeof fixture>) => void]>)('rejects %s', async (_, mutate) => {
    const f = fixture()
    mutate(f)
    await expect(verifyFacebookEvidence(f.admin as never, { ...f, receiptId: f.receiptId, now })).rejects.toThrow()
  })
})
