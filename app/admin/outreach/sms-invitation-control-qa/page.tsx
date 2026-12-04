import { notFound } from 'next/navigation'
import SmsConsentAdminInvitationControl, { type Review } from '@/components/admin/outreach/SmsConsentAdminInvitationControl'

const digest = 'a'.repeat(64)
const fixture: Review = {
  ok: true, approvalId: '11111111-1111-4111-8111-111111111111', contactId: 1,
  contactName: 'Review recipient A', outreachQueueId: '22222222-2222-4222-8222-222222222222',
  channel: 'manual_social', approvedAt: '2026-12-03T12:00:00Z', expiresAt: '2026-12-04T12:00:00Z',
  invitationMessage: 'If text is easier for future follow-ups, you can choose SMS permission through a secure AmaduTown link. Totally optional.',
  suppressionCheckedAt: '2026-12-03T12:00:00Z', messageVersionDigest: digest,
  originalMessageDigest: digest, recipientIdentityDigest: digest, rightsBasisDigest: digest,
  suppressionReceiptDigest: digest, sendEligible: false, providerCallsEnabled: false,
}

export default function SmsInvitationControlQaPage() {
  if (process.env.NODE_ENV !== 'development') notFound()
  return <main className="admin-console-page min-h-screen px-4 py-6 text-foreground sm:px-6 lg:px-8"><div className="mx-auto max-w-5xl space-y-4">
    <div><p className="admin-console-eyebrow">Lead Pipeline · Warm Outreach</p><h1 className="text-3xl font-bold">Invitation control review</h1><p className="mt-1 text-sm text-muted-foreground">Synthetic local review. No database or provider request.</p></div>
    <SmsConsentAdminInvitationControl qaFixture={fixture} />
  </div></main>
}
