import Link from 'next/link'
import { reviewSmsRecipientAuthorization, type SmsRecipientGateInput } from '@/lib/sms-recipient-authorization'

export type SmsAuthorizationReviewRow = { label: string; input: SmsRecipientGateInput }

export default function SmsAuthorizationReviewPanel({ rows, now, synthetic = false }: { rows: SmsAuthorizationReviewRow[]; now: string; synthetic?: boolean }) {
  const reviews = rows.map(row => ({ label: row.label, result: reviewSmsRecipientAuthorization(row.input, now) }))
  return <main className="min-h-screen bg-background px-3 py-8 text-foreground sm:px-6">
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-radiant-gold">Warm outreach · SMS authorization</p>
        <h1 className="mt-1 text-2xl font-semibold">Recipient review gate</h1>
        <p className="mt-2 text-sm text-muted-foreground">Review only. Provider execution and every SMS send are disabled.</p>
        {synthetic && <p className="mt-1 text-xs text-muted-foreground">Synthetic local QA records · no phone or provider data</p>}
      </div>
      <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-amber-900 dark:text-amber-100" role="status">
        Final Human send gate closed for every recipient. No bulk approval, provider request, message creation, or send is available.
      </div>
      {reviews.length === 0 ? <section className="rounded-lg border border-silicon-slate/60 p-4">
        <h2 className="font-semibold">No recipient evidence connected</h2>
        <p className="mt-2 text-sm text-muted-foreground">The verification and campaign contracts are prepared, but this view has no live contact or provider data. Review the <Link href="/sms-opt-in" className="underline underline-offset-4">opt-in route</Link> and connect approved evidence only in a later authorized phase.</p>
      </section> : <div className="grid gap-3 md:grid-cols-2">
        {reviews.map(({ label, result }) => <section key={result.recipientKey} aria-label={`SMS review for ${label}`} className="min-w-0 rounded-lg border border-silicon-slate/60 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="min-w-0 font-semibold">{label}</h2>
            <span className="rounded border border-amber-500/40 px-2 py-1 text-xs text-amber-900 dark:text-amber-100">{result.reviewEligible ? 'Review qualified · send closed' : 'Not send eligible'}</span>
          </div>
          <p className="mt-2 text-sm">Next safe action: {result.nextSafeAction}</p>
          <p className="mt-1 text-xs text-muted-foreground">{result.blockers.length} blockers · provider calls: off · send gate: closed</p>
          <details className="mt-3 text-sm"><summary className="cursor-pointer font-medium">Blockers and recovery</summary>
            <ul className="mt-2 space-y-2">
              {result.blockerActions.map(action => <li key={action.blocker} className="break-words rounded border border-silicon-slate/40 p-2">
                <strong>{action.blocker.replaceAll('_', ' ')}</strong><span className="block text-muted-foreground">{action.nextSafeAction}</span>
              </li>)}
            </ul>
          </details>
        </section>)}
      </div>}
    </div>
  </main>
}
