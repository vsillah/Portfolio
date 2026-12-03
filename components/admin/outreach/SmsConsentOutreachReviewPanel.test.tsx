import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SmsConsentOutreachReviewPanel from './SmsConsentOutreachReviewPanel'
import { buildConsentOutreachCohort, type CurrentOutreachRecord } from '@/lib/sms-consent-outreach'
import { SMS_OPT_IN_DISCLOSURE_VERSION } from '@/lib/sms-opt-in-disclosure'

const now = '2026-12-03T12:00:00.000Z'
const row: CurrentOutreachRecord = {
  contactId: 1, contactName: 'Synthetic recipient', outreachStatus: 'not_contacted', qualificationStatus: 'qualified', isTestData: false,
  doNotContact: false, removed: false, identityConfirmed: true, duplicateIdentity: false, recordKind: 'contact_plan',
  outreachQueueId: null, queueStatus: null, originalMessageDigest: null, reviewedEmailChannel: false, manualSocialAuthority: false,
  rightsBasisDigest: null, suppressionClear: true, suppressionCheckedAt: now,
}

describe('SMS consent review presentation', () => {
  it('shows counts, filter recovery, and an accessible optional detail without send controls', () => {
    render(<SmsConsentOutreachReviewPanel cohort={buildConsentOutreachCohort([row], new Map(), now)} synthetic />)
    expect(screen.getByText('1 current review records')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Review optional SMS permission' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    expect(screen.getByRole('button', { name: 'Hide permission review' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/Secure recipient link unavailable/)).toBeInTheDocument()
    expect(screen.getByText(new RegExp(`Disclosure: ${SMS_OPT_IN_DISCLOSURE_VERSION}`))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View AmaduTown SMS disclosure' })).toHaveAttribute('href', '/sms-opt-in')
    expect(screen.queryByRole('button', { name: /send|issue|approve/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Verified and current 0' }))
    expect(screen.getByText(/No current review records match this state/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'All 1' }))
    expect(screen.getByText('Synthetic recipient')).toBeInTheDocument()
  })
})
