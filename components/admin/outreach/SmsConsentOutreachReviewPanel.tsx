'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { ConsentReviewState, buildConsentOutreachCohort } from '@/lib/sms-consent-outreach'
import { SMS_OPT_IN_DISCLOSURE_VERSION } from '@/lib/sms-opt-in-disclosure'

type Cohort = ReturnType<typeof buildConsentOutreachCohort>
const states: ConsentReviewState[] = ['verified_current', 'pending_verification', 'not_invited', 'expired', 'revoked', 'suppressed', 'identity_phone_unresolved', 'ineligible']
const labels: Record<ConsentReviewState, string> = {
  verified_current: 'Verified and current', pending_verification: 'Pending verification', not_invited: 'Not invited',
  expired: 'Expired', revoked: 'Revoked', suppressed: 'Suppressed', identity_phone_unresolved: 'Identity or phone unresolved', ineligible: 'Ineligible',
}

export default function SmsConsentOutreachReviewPanel({ cohort, synthetic = false }: { cohort: Cohort; synthetic?: boolean }) {
  const [filter, setFilter] = useState<ConsentReviewState | 'all'>('all')
  const [selected, setSelected] = useState<string | null>(null)
  const rows = cohort.rows.filter(row => filter === 'all' || row.state === filter)
  const keyFor = (row: Cohort['rows'][number]) => `${row.contactId}:${row.recordKind}:${row.outreachQueueId ?? 'plan'}`

  return <section aria-label="SMS permission review" className="rounded-lg border border-silicon-slate/70 bg-background p-3 text-foreground sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-wide text-radiant-gold">Lead Pipeline · Warm Outreach</p><h1 className="mt-1 text-xl font-semibold">SMS permission review</h1><p className="mt-1 text-sm text-muted-foreground">{synthetic ? 'Local invitation exercise above. These records show consent states; phone verification and sending remain closed.' : 'Optional invitation preparation. Existing outreach copy stays unchanged. No invitation, verification challenge, provider call, or send is available.'}</p></div>
      <div className="rounded border border-silicon-slate/70 px-3 py-2 text-sm" aria-label="Current outreach count">{cohort.total} current review records</div>
    </div>
    {synthetic && <p className="mt-2 text-xs text-amber-900 dark:text-amber-100">Synthetic local QA · no real contacts</p>}
    <div className="mt-4 flex flex-wrap gap-2" aria-label="SMS consent status filters">
      <button type="button" onClick={() => setFilter('all')} aria-pressed={filter === 'all'} className="rounded border border-silicon-slate/70 px-2 py-1 text-xs focus-visible:ring-2 focus-visible:ring-radiant-gold">All {cohort.total}</button>
      {states.map(state => <button key={state} type="button" onClick={() => setFilter(state)} aria-pressed={filter === state} className="rounded border border-silicon-slate/70 px-2 py-1 text-xs focus-visible:ring-2 focus-visible:ring-radiant-gold">{labels[state]} {cohort.counts[state]}</button>)}
    </div>
    <div className="mt-4 grid gap-2" aria-label="Current outreach SMS consent records">
      {rows.map(row => {
        const key = keyFor(row)
        const open = selected === key
        return <article key={key} className="min-w-0 rounded-lg border border-silicon-slate/70 bg-background/50 p-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2"><h2 className="min-w-0 text-sm font-semibold">{row.contactName}</h2><span className="rounded-full border border-silicon-slate/70 px-2 py-0.5 text-xs">{labels[row.state]}</span><span className="text-xs text-muted-foreground">{row.recordKind === 'outreach_queue' ? 'Existing outreach review' : 'Lead planning'}</span></div>
          <p className="mt-2 text-xs text-muted-foreground">{row.blocker}</p>
          <button type="button" aria-expanded={open} aria-controls={`sms-permission-detail-${key.replaceAll(':', '-')}`} onClick={() => setSelected(open ? null : key)} className="mt-2 rounded border border-radiant-gold/50 px-3 py-1.5 text-xs font-medium text-radiant-gold focus-visible:ring-2 focus-visible:ring-radiant-gold">{open ? 'Hide permission review' : 'Review optional SMS permission'}</button>
          {open && <div id={`sms-permission-detail-${key.replaceAll(':', '-')}`} className="mt-3 min-w-0 rounded border border-silicon-slate/70 p-3 text-xs">
            <p><span className="font-semibold">Next safe action:</span> {row.nextAction}</p>
            <p className="mt-2">Request SMS permission · separate optional component · review only</p>
            <p className="mt-1 text-muted-foreground">Disclosure: {SMS_OPT_IN_DISCLOSURE_VERSION}. A future invitation must bind this recipient, exact outreach record, approved channel, immutable message version, rights basis, suppression clearance, expiration, and revocation receipt.</p>
            <p className="mt-2 rounded border border-amber-500/30 bg-amber-500/5 p-2 text-amber-900 dark:text-amber-100">Secure recipient link unavailable. Keep the original outreach message unchanged; do not send an invitation from this preview. Final SMS send gate closed.</p>
            <Link href="/sms-opt-in" className="mt-2 inline-block underline underline-offset-4">View AmaduTown SMS disclosure</Link>
          </div>}
        </article>
      })}
      {rows.length === 0 && <p className="rounded border border-silicon-slate/70 p-3 text-sm text-muted-foreground">No current review records match this state. Select All to return to the cohort.</p>}
    </div>
    <p className="mt-4 text-xs text-muted-foreground">Rollback: discard this local review projection. Provider calls: 0 · sends: 0 · production writes: 0.</p>
  </section>
}
