'use client'

import Image from 'next/image'
import { projectInstagramCarouselPreflight } from '@/lib/instagram-carousel-preflight'
import { validateSocialContentFinalCopyQuality } from '@/lib/social-content-lifecycle'
import { socialContentReviewProjection } from '@/lib/social-content-review-projection'
import {
  INSTAGRAM_HANDOFF_READINESS_QA_ASSET,
  INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256,
  INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE,
  INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE_SHA256,
  INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SOURCE,
  INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SHA256,
  INSTAGRAM_HANDOFF_READINESS_QA_ROUTE,
} from '@/lib/instagram-handoff-readiness-fixture'

export const INSTAGRAM_HANDOFF_QA_CLAIM = 'An agent handoff should show what changed, who owns the next step, and which decision still needs approval.'
const CAPTURE_VERSION = 'synthetic-carousel-v1'
const PRIVACY_RECEIPT = 'synthetic-no-personal-data-v1'
const ROLLBACK = 'Discard this local fixture; no asset or queue row was changed.'
const ALT_TEXT = 'AmaduTown handoff receipt: a draft moves to review, a reviewer is named, a human decides, and publishing stays closed.'

export default function InstagramHandoffReadinessFixture() {
  const sourceCommit = process.env.NEXT_PUBLIC_QA_SOURCE_COMMIT || ''
  const review = socialContentReviewProjection('instagram')
  const copyQuality = validateSocialContentFinalCopyQuality({ post_text: INSTAGRAM_HANDOFF_QA_CLAIM })
  const preflight = projectInstagramCarouselPreflight({
    routes: [{ route: INSTAGRAM_HANDOFF_READINESS_QA_ROUTE, label: 'Synthetic handoff detail' }],
    bindings: [{
      route: INSTAGRAM_HANDOFF_READINESS_QA_ROUTE,
      public_claim: INSTAGRAM_HANDOFF_QA_CLAIM,
      source_commit: sourceCommit,
      privacy_fixture: 'synthetic',
      privacy_receipt: PRIVACY_RECEIPT,
      rights_status: 'cleared',
      capture_version: CAPTURE_VERSION,
      asset_sha256: INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256,
      editable_source: INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE,
      editable_source_sha256: INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE_SHA256,
      logo_source: INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SOURCE,
      logo_source_sha256: INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SHA256,
      instagram_format: 'portrait_4_5',
      alt_text: ALT_TEXT,
      rollback: ROLLBACK,
      expires_at: '2099-01-01T00:00:00.000Z',
      approved: true,
    }],
    postText: INSTAGRAM_HANDOFF_QA_CLAIM,
    sourceCommit,
    captureVersion: CAPTURE_VERSION,
    expectedAssetSha256: INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256,
    expectedEditableSource: INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE,
    expectedEditableSourceSha256: INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE_SHA256,
    expectedLogoSource: INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SOURCE,
    expectedLogoSha256: INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SHA256,
  })

  return <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-6">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-300">Local synthetic review · read only</p>
        <h1 className="text-2xl font-semibold sm:text-3xl">What the first agent handoff should prove</h1>
        <p className="max-w-3xl text-sm text-slate-300">This fixture uses fictional content and a locally authored slide. No account, customer, or production record is loaded.</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-label="Final copy review" className="rounded-xl border border-slate-700 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Final copy</h2>
            <span className="rounded-full border border-emerald-500/50 px-3 py-1 text-xs text-emerald-200">{copyQuality.status === 'passed' ? 'Copy quality passed' : 'Copy quality blocked'}</span>
          </div>
          <p className="mt-4 text-base leading-7">{INSTAGRAM_HANDOFF_QA_CLAIM}</p>
          <p className="mt-4 text-sm text-slate-300">{review.lengthGuidance}</p>
          <div role="region" aria-label={review.previewAriaLabel} data-media-canvas={review.previewCanvas} className="mt-5 rounded-xl border border-slate-600 bg-slate-800 p-4">
            <p className="text-sm font-semibold text-pink-200">{review.previewLabel}</p>
            <p className="mt-3 text-sm leading-6">{INSTAGRAM_HANDOFF_QA_CLAIM}</p>
            <Image className="mt-4 h-auto w-full max-w-sm rounded-lg" src={INSTAGRAM_HANDOFF_READINESS_QA_ASSET} alt={ALT_TEXT} width={1080} height={1350} unoptimized />
          </div>
        </section>

        <section aria-label="Instagram carousel preflight" className="rounded-xl border border-slate-700 bg-slate-900 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Carousel evidence</h2>
            <span className="rounded-full border border-amber-500/50 px-3 py-1 text-xs text-amber-200">{preflight.status === 'ready_for_review' ? 'Ready for review' : 'Blocked'}</span>
          </div>
          <p className="mt-2 text-sm text-slate-300">Every binding below is synthetic. A complete review receipt does not enable capture or upload.</p>
          <dl className="mt-5 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-3 text-xs sm:text-sm">
            <dt className="text-slate-400">Route</dt><dd className="break-all">{INSTAGRAM_HANDOFF_READINESS_QA_ROUTE}</dd>
            <dt className="text-slate-400">Public claim</dt><dd>{INSTAGRAM_HANDOFF_QA_CLAIM}</dd>
            <dt className="text-slate-400">Source commit</dt><dd className="break-all font-mono text-xs">{sourceCommit || 'Missing local build commit'}</dd>
            <dt className="text-slate-400">Privacy</dt><dd>synthetic · {PRIVACY_RECEIPT}</dd>
            <dt className="text-slate-400">Rights</dt><dd>cleared · locally authored fixture</dd>
            <dt className="text-slate-400">Capture version</dt><dd>{CAPTURE_VERSION}</dd>
            <dt className="text-slate-400">Asset hash</dt><dd className="break-all font-mono text-xs">{INSTAGRAM_HANDOFF_READINESS_QA_ASSET_SHA256}</dd>
            <dt className="text-slate-400">Editable source</dt><dd className="break-all">{INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE}</dd>
            <dt className="text-slate-400">Source hash</dt><dd className="break-all font-mono text-xs">{INSTAGRAM_HANDOFF_READINESS_QA_EDITABLE_SOURCE_SHA256}</dd>
            <dt className="text-slate-400">Logo source</dt><dd className="break-all">{INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SOURCE}</dd>
            <dt className="text-slate-400">Logo hash</dt><dd className="break-all font-mono text-xs">{INSTAGRAM_HANDOFF_READINESS_QA_LOGO_SHA256}</dd>
            <dt className="text-slate-400">Instagram format</dt><dd>portrait 4:5 · 1080 × 1350</dd>
            <dt className="text-slate-400">Alt text</dt><dd>{ALT_TEXT}</dd>
            <dt className="text-slate-400">Rollback</dt><dd>{ROLLBACK}</dd>
          </dl>
          {preflight.blockers.length > 0 && <p role="alert" className="mt-4 text-sm text-amber-200">{preflight.blockers.join(' ')}</p>}
          <div role="region" aria-label="Review-only actions" className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {['Save', 'Approve', 'Render', 'Capture carousel', 'Schedule', 'Publish'].map((action) => <button key={action} type="button" disabled className="min-h-11 rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-400 disabled:cursor-not-allowed">{action} locked</button>)}
          </div>
        </section>
      </div>
    </div>
  </main>
}
