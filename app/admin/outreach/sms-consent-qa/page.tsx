import { createHash } from 'node:crypto'
import { notFound } from 'next/navigation'
import SmsConsentOutreachReviewPanel from '@/components/admin/outreach/SmsConsentOutreachReviewPanel'
import SmsConsentInvitationQaControls from '@/components/admin/outreach/SmsConsentInvitationQaControls'
import { buildConsentOutreachCohort, type ConsentEvidenceProjection, type CurrentOutreachRecord } from '@/lib/sms-consent-outreach'
import { SMS_OPT_IN_DISCLOSURE_VERSION, SMS_OPT_IN_PROGRAM } from '@/lib/sms-opt-in-verification'

const manualSocialReviewCopy = `Hi Kyle, are you still exploring ways to improve security and functionality at Monomoy?

I appreciated how grounded our earlier conversation was in the operating problem. I recently came across a finance firm that cut audit cycle time by 50% and improved anomaly detection accuracy by 30% through AI.

Would a 10-minute comparison be useful this week?

If text is easier for future follow-ups, you can choose that here: [secure AmaduTown SMS opt-in link]. Totally optional.`

/** Synthetic, local-only visual fixture. No database or provider request. */
export default function SmsConsentQaPage() {
  if (process.env.NODE_ENV !== 'development') notFound()
  const now = '2026-12-03T12:00:00.000Z'
  const digest = createHash('sha256').update('synthetic original review copy').digest('hex')
  const base: CurrentOutreachRecord = {
    contactId: 1, contactName: 'Review recipient A', outreachStatus: 'not_contacted', qualificationStatus: 'qualified', isTestData: false,
    doNotContact: false, removed: false, identityConfirmed: true, duplicateIdentity: false, recordKind: 'outreach_queue',
    outreachQueueId: '11111111-1111-4111-8111-111111111111', queueStatus: 'approved', originalMessageDigest: digest,
    reviewedEmailChannel: true, manualSocialAuthority: false, rightsBasisDigest: digest, suppressionClear: true, suppressionCheckedAt: now,
  }
  const records: CurrentOutreachRecord[] = [
    base,
    { ...base, contactId: 2, contactName: 'Review recipient B', outreachQueueId: '22222222-2222-4222-8222-222222222222' },
    { ...base, contactId: 3, contactName: 'Review recipient C', outreachQueueId: '33333333-3333-4333-8333-333333333333' },
    { ...base, contactId: 4, contactName: 'Review recipient D', outreachQueueId: '44444444-4444-4444-8444-444444444444' },
    { ...base, contactId: 5, contactName: 'Review recipient E', outreachQueueId: '55555555-5555-4555-8555-555555555555' },
  ]
  const verified: ConsentEvidenceProjection = { contactId: 2, contactKeyMatches: true, state: 'verified_opt_in', verifiedAt: now, expiresAt: '2027-01-01T00:00:00.000Z', phoneControlVerified: true, numberOwnershipCurrent: true, disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION, program: SMS_OPT_IN_PROGRAM, suppressionClear: true, suppressionCheckedAt: now }
  const evidence = new Map<number, ConsentEvidenceProjection>([
    [2, verified], [3, { ...verified, contactId: 3, state: 'pending_evidence', phoneControlVerified: false }],
    [4, { ...verified, contactId: 4, state: 'revoked' }], [5, { ...verified, contactId: 5, state: 'suppressed', suppressionClear: false }],
  ])
  return <main className="min-h-screen bg-background p-3 text-foreground sm:p-8"><div className="mx-auto max-w-5xl">
    <section className="mb-4 rounded-xl border border-border bg-card p-4" aria-labelledby="manual-social-issuer-review">
      <div className="flex flex-wrap items-center gap-2"><h1 id="manual-social-issuer-review" className="text-lg font-semibold">Manual social invitation review</h1><span className="rounded-full border px-2 py-0.5 text-xs">Synthetic fixture</span></div>
      <p className="mt-2 text-sm text-muted-foreground">One canonical outreach record. Five historical variants remain superseded. Rollback owner: Vambah Sillah.</p>
      <details className="mt-3 rounded-lg border border-border p-3"><summary className="cursor-pointer text-sm font-medium">Review approved invitation wording</summary><p className="mt-3 whitespace-pre-wrap text-sm leading-6">{manualSocialReviewCopy}</p></details>
      <p className="mt-3 text-sm font-medium">Real-contact issuance requires a separate immutable Human approval, current suppression receipt, recipient binding, and exact message version.</p>
      <p className="mt-1 text-xs text-muted-foreground">SMS sending, social delivery, provider calls, scheduling, and notifications are closed.</p>
    </section>
    <SmsConsentInvitationQaControls /><div className="mt-4"><SmsConsentOutreachReviewPanel cohort={buildConsentOutreachCohort(records, evidence, now)} synthetic /></div>
  </div></main>
}
