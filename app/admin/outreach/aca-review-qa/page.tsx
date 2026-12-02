import { notFound } from 'next/navigation'
import WarmAcaReviewPanel from '@/components/admin/outreach/WarmAcaReviewPanel'
import { buildWarmAcaReview } from '@/lib/warm-outreach-aca-review'
import type { WarmOutreachShortlistLead } from '@/lib/warm-outreach-shortlist'

/** Synthetic local visual fixture. Never resolves in a production build. */
export default function WarmAcaReviewQaPage() {
  if (process.env.NODE_ENV !== 'development') notFound()
  const now = '2026-12-02T15:00:00.000Z'
  const leads: WarmOutreachShortlistLead[] = Array.from({ length: 120 }, (_, index) => ({
    id: index + 1, name: `Review contact ${String(index + 1).padStart(3, '0')}`,
    email: `review${index + 1}@example.invalid`, company: 'Sample organization',
    lead_source: 'warm_referral', lead_score: 120 - index, outreach_status: 'not_contacted',
    created_at: now, linkedin_url: null, phone_number: index % 3 === 0 ? '+15555550100' : null,
    messages_count: 0, messages_sent: 0, has_reply: false, has_sales_conversation: true,
    evidence_count: 1, has_extractable_text: true, message: 'Synthetic prior referral for layout review.',
    do_not_contact: false, removed_at: null, is_test_data: false, recent_email_drafts: [],
  }))
  const review = buildWarmAcaReview({ leads, now })
  return <main className="min-h-screen bg-background p-3 text-foreground sm:p-8">
    <div className="mx-auto max-w-6xl">
      <p className="mb-2 text-xs text-muted-foreground">Synthetic local QA fixture · no contact or provider data</p>
      <WarmAcaReviewPanel review={review} loading={false} error={null} />
    </div>
  </main>
}
