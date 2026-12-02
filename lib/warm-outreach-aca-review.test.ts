import { describe, expect, it } from 'vitest'
import { buildWarmAcaReview, prepareWarmAca, type WarmAcaSocialEvidence } from './warm-outreach-aca-review'
import type { WarmOutreachShortlistLead } from './warm-outreach-shortlist'

const now = '2026-12-02T15:00:00.000Z'
const evidence: WarmAcaSocialEvidence = {
  contactId: 1,
  canonicalUrl: 'https://www.linkedin.com/posts/example/decision-123',
  retrievedAt: '2026-12-01T15:00:00.000Z',
  expiresAt: '2026-12-09T15:00:00.000Z',
  sourceFingerprint: 'a'.repeat(64),
  identity: 'confirmed', privacyDecision: 'approved', permittedUse: 'manual_social_review',
  factualObservation: 'Your post describes the specific decision to fund a neighborhood training pilot.',
  accomplishmentVerified: true,
}
function lead(id: number, overrides: Partial<WarmOutreachShortlistLead> = {}): WarmOutreachShortlistLead {
  return {
    id, name: `Contact ${id}`, email: `contact${id}@example.com`, company: null,
    lead_source: 'warm_referral', lead_score: 50, outreach_status: 'not_contacted',
    created_at: '2026-11-01T12:00:00.000Z', linkedin_url: null, phone_number: null,
    messages_count: 0, messages_sent: 0, has_reply: false, has_sales_conversation: true,
    evidence_count: 1, has_extractable_text: true, message: 'Met through a referral.',
    do_not_contact: false, removed_at: null, recent_email_drafts: [], ...overrides,
  }
}

describe('Warm ACA review', () => {
  it('ranks the full cohort before selecting exactly 100 and pages into same-day blocks', () => {
    const leads = Array.from({ length: 130 }, (_, index) => lead(index + 1, { lead_score: index + 1 }))
    const review = buildWarmAcaReview({ leads: [...leads].reverse(), now, reviewBlockSize: 25 })
    expect(review.rows).toHaveLength(100)
    expect(review.eligibleCohortCount).toBe(130)
    expect(review.complete).toBe(true)
    expect(review.rows[0].contactId).toBe(130)
    expect(review.rows[99].contactId).toBe(31)
    expect(review.reviewBlocks.map((block) => block.contactIds.length)).toEqual([25, 25, 25, 25])
    expect(review.rows.map((row) => row.contactId)).toEqual(buildWarmAcaReview({ leads, now }).rows.map((row) => row.contactId))
  })

  it('keeps fewer than 100 incomplete and excludes suppressed and test contacts', () => {
    const review = buildWarmAcaReview({ leads: [lead(1), lead(2, { do_not_contact: true }), lead(3, { is_test_data: true }), lead(4, { lead_source: 'cold_apollo' })], now })
    expect(review.rows.map((row) => row.contactId)).toEqual([1])
    expect(review.complete).toBe(false)
    expect(review.executionBoundary).toEqual({ providerCalls: 0, providerMessages: 0, sends: 0, externalActionsEnabled: false })
  })

  it('keeps ACA fields separate and binds a factual compliment to exact current source', () => {
    const prepared = prepareWarmAca({ lead: lead(1), evidence, now })
    expect(prepared.firstAsk).toContain('short conversation')
    expect(prepared.factualCompliment).toBe(evidence.factualObservation)
    expect(prepared.secondAsk).toContain('Accelerated Workshop: One Decision to Momentum')
    expect(prepared.socialReference).toEqual(evidence)
    expect(prepared.channelEligibility.manualSocialReview).toBe(true)
    expect(JSON.stringify(prepared.payloadPreview)).not.toContain('contact1@example.com')
  })

  it.each([
    [{ identity: 'ambiguous' }, 'ambiguous_identity'],
    [{ expiresAt: '2026-12-01T00:00:00.000Z' }, 'stale_source'],
    [{ privacyDecision: 'blocked' }, 'source_use_unapproved'],
    [{ accomplishmentVerified: false }, 'inferred_accomplishment'],
    [{ factualObservation: 'Great work on your inspiring career.' }, 'generic_compliment'],
    [{ contactId: 999 }, 'missing_source'],
    [{ canonicalUrl: 'https://user:secret@www.linkedin.com/posts/example' }, 'missing_source'],
  ] as const)('rejects invalid social evidence %j', (change, blocker) => {
    const prepared = prepareWarmAca({ lead: lead(1), evidence: { ...evidence, ...change }, now })
    expect(prepared.blockers).toContain(blocker)
    expect(prepared.factualCompliment).toBe('')
    expect(prepared.channelEligibility.manualSocialReview).toBe(false)
  })

  it('requires recorded phone ownership, relationship, suppression clearance and messaging authority, and never opens send', () => {
    const phoneLead = lead(1, { phone_number: '+15555550100' })
    const missing = prepareWarmAca({ lead: phoneLead, evidence, now })
    expect(missing.channelEligibility.sms).toBe('not_send_eligible')
    expect(missing.blockers).toEqual(expect.arrayContaining(['missing_phone_ownership', 'missing_sms_authority']))
    const configured = prepareWarmAca({ lead: phoneLead, evidence, now, authority: { phoneOwnership: 'confirmed', relationshipBasisRecorded: true, suppressionCleared: true, consentOrMessagingAuthority: 'recorded' } })
    expect(configured.channelEligibility.sms).toBe('preconfigured_review_only')
    expect(configured.smsFinalSendGate.open).toBe(false)
    expect(configured.smsFinalSendGate.requires).toEqual(['exact_recipient_human_approval', 'current_provider_readiness', 'message_version_binding', 'idempotency_key'])
    expect(JSON.stringify(configured.payloadPreview)).not.toContain('+15555550100')
  })
})
