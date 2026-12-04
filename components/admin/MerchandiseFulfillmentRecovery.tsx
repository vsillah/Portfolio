'use client'

import { useEffect, useState } from 'react'
import { getCurrentSession } from '@/lib/auth'

type Job = {
  order_id: number; state: string; attempt_count: number; provider_order_id: number | null
  provider_status: string | null; failure_code: string | null; retry_eligible: boolean
  updated_at: string; stale: boolean; retry_blocker: string
}

const syntheticJobs: Job[] = [
  { order_id: 101, state: 'failed', attempt_count: 0, provider_order_id: null, provider_status: null,
    failure_code: 'shipping_incomplete', retry_eligible: false, updated_at: '2026-12-03T12:00:00Z', stale: false,
    retry_blocker: 'provider_reconciliation_required' },
  { order_id: 102, state: 'reconciliation_required', attempt_count: 1, provider_order_id: null, provider_status: null,
    failure_code: 'provider_result_unknown', retry_eligible: false, updated_at: '2026-12-03T12:00:00Z', stale: false,
    retry_blocker: 'provider_reconciliation_required' },
  { order_id: 103, state: 'processing', attempt_count: 1, provider_order_id: 9001, provider_status: 'pending',
    failure_code: null, retry_eligible: false, updated_at: '2026-11-01T12:00:00Z', stale: true,
    retry_blocker: 'already_submitted' },
  { order_id: 104, state: 'shipped', attempt_count: 1, provider_order_id: 9002, provider_status: 'shipped',
    failure_code: null, retry_eligible: false, updated_at: '2026-12-03T12:00:00Z', stale: false,
    retry_blocker: 'already_submitted' },
  { order_id: 105, state: 'awaiting_confirmation', attempt_count: 1, provider_order_id: 9003, provider_status: 'draft',
    failure_code: null, retry_eligible: false, updated_at: '2026-12-03T12:00:00Z', stale: false,
    retry_blocker: 'already_submitted' },
]

const blockerText: Record<string, string> = {
  shipping_incomplete: 'Shipping address incomplete', store_unconfigured: 'Store configuration missing',
  product_unlinked: 'Product not linked', variant_unmapped: 'Variant not mapped',
  variant_invalid: 'Variant invalid or unavailable', provider_result_unknown: 'Provider result needs reconciliation',
  provider_result_persistence_failed: 'Provider result could not be saved',
}

export function MerchandiseFulfillmentRecovery() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [synthetic, setSynthetic] = useState(false)

  useEffect(() => {
    let active = true
    if (new URLSearchParams(window.location.search).get('fulfillmentQa') === 'synthetic') {
      setSynthetic(true); setJobs(syntheticJobs); setLoading(false)
      return () => { active = false }
    }
    ;(async () => {
      try {
        const session = await getCurrentSession()
        if (!session) throw new Error('Sign in to review fulfillment')
        const response = await fetch('/api/admin/merchandise/fulfillment', {
          headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store',
        })
        if (!response.ok) throw new Error('Fulfillment receipts unavailable')
        const data = await response.json()
        if (active) setJobs(data.jobs || [])
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load fulfillment')
      } finally { if (active) setLoading(false) }
    })()
    return () => { active = false }
  }, [])

  return <section className="bg-gray-900 text-slate-100 border border-gray-800 rounded-xl p-4 sm:p-6 mb-8 min-w-0" aria-labelledby="fulfillment-heading">
    <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div>
        <h2 id="fulfillment-heading" className="text-xl sm:text-2xl font-bold text-white">Fulfillment recovery</h2>
        <p className="text-sm text-gray-400">Review payment to shipment status and blockers.</p>
      </div>
      {synthetic && <span className="text-xs rounded-full bg-blue-900/50 text-blue-200 px-3 py-1">Synthetic review</span>}
    </div>
    {loading ? <p role="status">Loading fulfillment receipts…</p> : error ?
      <p role="alert" className="text-amber-200">{error}</p> : jobs.length === 0 ?
      <p className="text-sm text-gray-400">No fulfillment receipts yet. New paid merchandise orders appear here after submission starts.</p> :
      <div className="space-y-3">
        {jobs.map((job) => <div key={job.order_id} className="min-w-0 rounded-lg border border-gray-700 bg-gray-800/50 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <strong className="text-white">Order #{job.order_id}</strong>
              <span className="rounded-full bg-gray-700 px-2 py-0.5 text-xs capitalize text-slate-100">{job.state.replaceAll('_', ' ')}</span>
              {job.stale && <span className="rounded-full bg-amber-900/60 text-amber-100 px-2 py-0.5 text-xs">Stale processing</span>}
            </div>
            <span className="text-xs text-gray-400">{job.attempt_count} attempt{job.attempt_count === 1 ? '' : 's'}</span>
          </div>
          <p className="text-sm text-gray-300 mt-2">{job.failure_code ? blockerText[job.failure_code] || 'Needs operator review' :
            job.stale ? 'Tracking has not advanced. Check the provider order before any action.' :
            job.state === 'awaiting_confirmation' ? 'Provider draft created. Confirmation requires a separate approval.' :
            job.state === 'shipped' ? 'Shipment recorded.' : 'Awaiting the next provider update.'}</p>
          <div className="flex flex-wrap items-center gap-3 mt-3">
            <button type="button" disabled aria-describedby={`retry-reason-${job.order_id}`}
              className="w-full sm:w-auto rounded-lg border border-slate-400 bg-slate-700 px-3 py-1.5 text-sm font-medium text-slate-100 cursor-not-allowed">
              Retry fulfillment
            </button>
            <span id={`retry-reason-${job.order_id}`} className="min-w-0 break-words text-xs text-gray-300">
              {job.provider_order_id ? 'Already submitted; reconcile tracking with Printful.' :
                'Provider reconciliation and separate activation required.'}
            </span>
          </div>
        </div>)}
      </div>}
  </section>
}
