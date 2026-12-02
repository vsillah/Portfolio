import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SmsAuthorizationReviewPanel from './SmsAuthorizationReviewPanel'

const now = '2026-12-02T15:00:00.000Z'

describe('SMS authorization review projection', () => {
  it('provides a safe empty state with no live records or provider controls', () => {
    render(<SmsAuthorizationReviewPanel rows={[]} now={now} />)
    expect(screen.getByText('No recipient evidence connected')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'opt-in route' })).toHaveAttribute('href', '/sms-opt-in')
    expect(screen.getByRole('status')).toHaveTextContent('Final Human send gate closed')
    expect(screen.queryByRole('button', { name: /send|approve|provider/i })).not.toBeInTheDocument()
  })

  it('shows typed blockers and recovery without exposing phone data', () => {
    render(<SmsAuthorizationReviewPanel rows={[{ label: 'Review recipient A', input: {
      providerKey: 'telnyx_messaging', campaignType: '10dlc',
      recipientKey: 'synthetic-a', messageVersion: 'synthetic-v1', idempotencyKey: 'synthetic-request', duplicateRequest: false,
      optInState: 'suppressed', phoneControlVerified: false, consentProgramMatches: true, consentUseCaseMatches: true, consentExpiresAt: null, consentVerifiedAt: null,
      numberOwnershipCurrent: false, phoneOwnershipCheckedAt: null, suppressionClear: false, suppressionCheckedAt: null, campaignApproved: false, campaignStatusCurrent: false, campaignCheckedAt: null,
      senderApproved: false, messagingProfileApproved: false, optInFlowApproved: false, stopHelpReady: false,
      privacyTermsCurrent: true, humanApproval: null,
    } }] } now={now} synthetic />)
    const region = screen.getByRole('region', { name: 'SMS review for Review recipient A' })
    expect(region).toHaveTextContent('Not send eligible')
    expect(region).toHaveTextContent('Next safe action: Keep SMS closed')
    expect(region).toHaveTextContent('provider calls: off · send gate: closed')
    expect(region).toHaveTextContent('campaign unapproved')
    expect(region).toHaveTextContent('human approval missing or stale')
    expect(region).not.toHaveTextContent('+1')
    expect(screen.queryByRole('button', { name: /send|approve|provider/i })).not.toBeInTheDocument()
  })
})
