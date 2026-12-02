import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { buildWarmAcaReview } from '@/lib/warm-outreach-aca-review'
import type { WarmOutreachShortlistLead } from '@/lib/warm-outreach-shortlist'
import WarmAcaReviewPanel from './WarmAcaReviewPanel'

const leads: WarmOutreachShortlistLead[] = Array.from({ length: 21 }, (_, index) => ({
  id: index + 1, name: `Review contact ${String(index + 1).padStart(3, '0')}`,
  email: `review${index + 1}@example.invalid`, company: null,
  lead_source: 'warm_referral', lead_score: 100 - index, outreach_status: 'not_contacted',
  created_at: '2026-12-01T00:00:00Z', linkedin_url: null, phone_number: null,
  messages_count: 0, messages_sent: 0, has_reply: false, has_sales_conversation: true,
  evidence_count: 1, has_extractable_text: true, message: 'Prior relationship.',
  do_not_contact: false, removed_at: null, recent_email_drafts: [],
}))
const review = buildWarmAcaReview({ leads, now: '2026-12-02T15:00:00Z' })

describe('WarmAcaReviewPanel mobile expansion', () => {
  it('labels the synthetic Preview review visibly without opening an action gate', () => {
    render(<WarmAcaReviewPanel review={review} loading={false} error={null} syntheticFixture />)
    expect(screen.getByText('Synthetic Preview QA · read only · no real contacts')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /send/i })).not.toBeInTheDocument()
  })

  it('puts the selected ACA detail immediately after its row with a closed send gate', async () => {
    const user = userEvent.setup()
    render(<WarmAcaReviewPanel review={review} loading={false} error={null} />)
    const button = screen.getByRole('button', { name: /Review ACA preparation for Review contact 002/ })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    await user.click(button)
    const detail = document.getElementById('warm-aca-mobile-detail-2')!
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(button).toHaveAttribute('aria-controls', detail.id)
    expect(button.nextElementSibling).toBe(detail)
    expect(detail).toHaveClass('lg:hidden')
    expect(within(detail).getByText('No verified observation')).toBeInTheDocument()
    expect(within(detail).getByText(/Final SMS send gate closed/)).toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: /send/i })).not.toBeInTheDocument()
  })

  it('keeps the closed gate readable in light mode and long keys wrappable on mobile', async () => {
    const user = userEvent.setup()
    render(<WarmAcaReviewPanel review={review} loading={false} error={null} />)
    await user.click(screen.getByRole('button', { name: /Review ACA preparation for Review contact 002/ }))
    const detail = document.getElementById('warm-aca-mobile-detail-2')!
    expect(within(detail).getByText(/Final SMS send gate closed/)).toHaveClass('text-amber-900', 'dark:text-amber-100')
    expect(within(detail).getByText(/^Message version:/)).toHaveClass('break-all')
    const reviewKey = within(detail).getByText(/^Review key:/)
    expect(reviewKey).toHaveClass('break-all')
    expect(reviewKey.textContent).toContain(review.rows[1].idempotencyKey)
  })

  it('supports Enter to open and Space to close without moving keyboard focus', async () => {
    const user = userEvent.setup()
    render(<WarmAcaReviewPanel review={review} loading={false} error={null} />)
    const button = screen.getByRole('button', { name: /Review ACA preparation for Review contact 003/ })
    button.focus()
    await user.keyboard('{Enter}')
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('warm-aca-mobile-detail-3')).toBeInTheDocument()
    await user.keyboard(' ')
    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(document.getElementById('warm-aca-mobile-detail-3')).toBeNull()
  })

  it('keeps pagination and ranking while expanding a row on the second page', async () => {
    const user = userEvent.setup()
    render(<WarmAcaReviewPanel review={review} loading={false} error={null} />)
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument()
    const button = screen.getByRole('button', { name: /Review ACA preparation for Review contact 021/ })
    await user.click(button)
    expect(button.nextElementSibling).toBe(document.getElementById('warm-aca-mobile-detail-21'))
    expect(within(button).getByText('21')).toBeInTheDocument()
  })
})
