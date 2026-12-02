import type { WarmOutreachShortlistLead } from './warm-outreach-shortlist'
import { buildWarmAcaReview } from './warm-outreach-aca-review'

export const WARM_ACA_QA_FIXTURE = 'synthetic-100-candidates' as const

export function warmAcaQaFixtureEnabled(): boolean {
  return process.env.VERCEL_ENV === 'preview'
}

/** In-memory review data only. No contact identity, database row, or provider is involved. */
export function buildWarmAcaQaFixture() {
  const leads: WarmOutreachShortlistLead[] = Array.from({ length: 100 }, (_, index) => ({
    id: -(index + 1),
    name: `Synthetic candidate ${String(index + 1).padStart(3, '0')}`,
    email: null,
    company: null,
    lead_source: 'warm_referral',
    lead_score: index + 1,
    outreach_status: 'not_contacted',
    created_at: '2026-12-01T00:00:00.000Z',
    linkedin_url: null,
    phone_number: null,
    messages_count: 0,
    messages_sent: 0,
    has_reply: false,
    has_sales_conversation: false,
    evidence_count: 0,
    has_extractable_text: true,
    message: 'Synthetic prior relationship for review layout only.',
    do_not_contact: false,
    removed_at: null,
    recent_email_drafts: [],
  }))
  return buildWarmAcaReview({ leads, now: '2026-12-02T12:00:00.000Z' })
}
