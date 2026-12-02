'use client'

import { Fragment, useState } from 'react'
import type { WarmAcaReview, WarmAcaReviewRow } from '@/lib/warm-outreach-aca-review'

function CandidateDetails({ row, blockSize, id, className }: { row: WarmAcaReviewRow; blockSize: number; id?: string; className?: string }) {
  return <div id={id} className={`min-w-0 rounded-md border border-silicon-slate/70 bg-background/40 p-3 text-xs ${className ?? ''}`} aria-label={`ACA preparation for ${row.contactName}`}>
    <p className="font-semibold text-foreground">#{row.rank} {row.contactName} · block {Math.floor((row.rank - 1) / blockSize) + 1}</p>
    <p className="mt-1 text-muted-foreground">Email review: {row.preparation.channelEligibility.emailReview ? 'eligible' : 'blocked'} · Manual social: {row.preparation.channelEligibility.manualSocialReview ? 'eligible' : 'blocked'} · SMS: {row.preparation.channelEligibility.sms}</p>
    <dl className="mt-3 space-y-2 text-foreground">
      <div><dt className="font-semibold">First ask</dt><dd>{row.preparation.firstAsk || 'Awaiting source-qualified preparation'}</dd></div>
      <div><dt className="font-semibold">Factual compliment</dt><dd>{row.preparation.factualCompliment || 'No verified observation'}</dd></div>
      <div><dt className="font-semibold">Second ask</dt><dd>{row.preparation.secondAsk || 'Awaiting source-qualified preparation'}</dd></div>
    </dl>
    <details className="mt-3 text-muted-foreground"><summary className="cursor-pointer">Source and gates</summary>
      {row.preparation.socialReference ? <div className="mt-2 break-all"><a href={row.preparation.socialReference.canonicalUrl} target="_blank" rel="noopener noreferrer" className="underline">Canonical source</a><p>Retrieved {row.preparation.socialReference.retrievedAt}</p><p>Expires {row.preparation.socialReference.expiresAt}</p><p>Fingerprint {row.preparation.socialReference.sourceFingerprint}</p><p>Privacy {row.preparation.socialReference.privacyDecision} · use {row.preparation.socialReference.permittedUse}</p></div> : <p className="mt-2">No attributable social source is attached.</p>}
      <p className="mt-2">Blockers: {row.preparation.blockers.join(', ') || 'none'}</p>
      <p className="mt-2 break-all">Message version: {row.messageVersionKey}</p><p className="break-all">Review key: {row.idempotencyKey}</p>
    </details>
    <p className="mt-3 rounded border border-amber-500/30 bg-amber-500/5 p-2 text-amber-900 dark:text-amber-100">Final SMS send gate closed. Exact recipient approval, current provider readiness, this message version, and idempotency are required before any future send.</p>
  </div>
}

export default function WarmAcaReviewPanel({ review, loading, error, syntheticFixture = false }: { review: WarmAcaReview | null; loading: boolean; error: string | null; syntheticFixture?: boolean }) {
  const [blockSize, setBlockSize] = useState(20)
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const rows = review?.rows ?? []
  const pageCount = Math.max(1, Math.ceil(rows.length / 20))
  const currentPage = Math.min(page, pageCount)
  const visible = rows.slice((currentPage - 1) * 20, currentPage * 20)
  const selected = rows.find((row) => row.contactId === selectedId) ?? visible[0]

  return <section id="warm-aca-review" aria-label="Warm outreach 100 ACA review" className="mb-4 rounded-lg border border-radiant-gold/35 bg-radiant-gold/5 p-3 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-radiant-gold">Warm outreach · ACA review</p>
        {syntheticFixture && <p className="mt-1 text-xs font-semibold text-amber-900 dark:text-amber-100">Synthetic Preview QA · read only · no real contacts</p>}
        <h2 className="mt-1 text-base font-semibold text-foreground">{review?.objective ?? 'Accelerated Workshop: One Decision to Momentum'}</h2>
        <p className="mt-1 text-xs text-muted-foreground">Complete warm cohort ranked by the existing priority score. Review only; no provider requests or sends.</p>
      </div>
      <div className="rounded-md border border-silicon-slate/70 bg-background/40 px-3 py-2 text-xs text-foreground" aria-label="ACA review count">
        {loading ? 'Loading cohort…' : `${rows.length} of 100 candidates · ${review?.eligibleCohortCount ?? 0} eligible`}
      </div>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-amber-100">{error}</p>}
    {!loading && !error && review && !review.complete && <p role="status" className="mt-3 text-sm text-amber-100">Fewer than 100 eligible contacts are available. This review stays incomplete; no candidates are added to fill the gap.</p>}
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
      <label htmlFor="warm-aca-block-size">Same-day review block</label>
      <select id="warm-aca-block-size" value={blockSize} onChange={(event) => { setBlockSize(Number(event.target.value)); setPage(1); setSelectedId(null) }} className="rounded border border-silicon-slate/70 bg-background px-2 py-1 text-foreground">
        {[10, 20, 25, 50].map((size) => <option key={size} value={size}>{size} candidates</option>)}
      </select>
      <span className="text-muted-foreground">{review?.reviewDate ?? 'Today'} · {Math.ceil(rows.length / blockSize)} local blocks · rollback: discard the plan</span>
    </div>
    {!loading && !error && rows.length > 0 && <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.8fr)]">
      <div className="min-w-0">
        <div className="space-y-1" aria-label="Ranked ACA candidates">
          {visible.map((row) => <Fragment key={row.contactId}>
            <button type="button" onClick={() => setSelectedId(selectedId === row.contactId ? null : row.contactId)} aria-label={`Review ACA preparation for ${row.contactName}, rank ${row.rank}, score ${row.score}, ${row.preparation.blockers.length} gates`} aria-expanded={selectedId === row.contactId} aria-controls={`warm-aca-mobile-detail-${row.contactId}`} className={`flex w-full min-w-0 items-center gap-2 rounded-md border bg-background/30 px-2 py-2 text-left text-xs text-foreground hover:border-radiant-gold/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-radiant-gold ${selected?.contactId === row.contactId ? 'border-radiant-gold' : 'border-silicon-slate/60'}`}>
              <span className="w-7 shrink-0 tabular-nums">{row.rank}</span><span className="min-w-0 flex-1 truncate">{row.contactName}</span><span className="shrink-0 text-muted-foreground">score {row.score}</span><span className="shrink-0 text-amber-100">{row.preparation.blockers.length} gates</span>
            </button>
            {selectedId === row.contactId && <CandidateDetails row={row} blockSize={blockSize} id={`warm-aca-mobile-detail-${row.contactId}`} className="mt-1 lg:hidden" />}
          </Fragment>)}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <button type="button" disabled={currentPage <= 1} onClick={() => { setPage(currentPage - 1); setSelectedId(null) }} className="rounded border px-2 py-1 disabled:opacity-40">Previous</button>
          <span>Page {currentPage} of {pageCount}</span>
          <button type="button" disabled={currentPage >= pageCount} onClick={() => { setPage(currentPage + 1); setSelectedId(null) }} className="rounded border px-2 py-1 disabled:opacity-40">Next</button>
        </div>
      </div>
      {selected && <CandidateDetails row={selected} blockSize={blockSize} className="hidden lg:block" />}
    </div>}
  </section>
}
