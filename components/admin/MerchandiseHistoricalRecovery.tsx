'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { getCurrentSession } from '@/lib/auth'

type Classification = 'paid_missing_fulfillment_order' | 'existing_unconfirmed_provider_draft' | 'payment_incomplete_no_provider_order'
type RecoveryCase = {
  id: string; order_id: number; classification: Classification; state: string
  payment_intent_masked: string | null; provider_fingerprint_masked: string | null
  reviewer_id: string; rollback_owner_id: string; created_at: string
}

const syntheticCases: RecoveryCase[] = [
  { id: 'synthetic-1', order_id: 201, classification: 'paid_missing_fulfillment_order',
    state: 'review_open', payment_intent_masked: '••••1234', provider_fingerprint_masked: null,
    reviewer_id: 'Reviewer', rollback_owner_id: 'Operations', created_at: '2026-12-06T12:00:00Z' },
  { id: 'synthetic-2', order_id: 202, classification: 'existing_unconfirmed_provider_draft',
    state: 'review_open', payment_intent_masked: '••••5678', provider_fingerprint_masked: 'a41f0c2e…',
    reviewer_id: 'Reviewer', rollback_owner_id: 'Operations', created_at: '2026-12-06T12:00:00Z' },
  { id: 'synthetic-3', order_id: 203, classification: 'payment_incomplete_no_provider_order',
    state: 'review_open', payment_intent_masked: null, provider_fingerprint_masked: null,
    reviewer_id: 'Reviewer', rollback_owner_id: 'Operations', created_at: '2026-12-06T12:00:00Z' },
]
const nextStep: Record<Classification, { state: string; label: string; help: string }> = {
  paid_missing_fulfillment_order: {
    state: 'address_recovery_planned', label: 'Plan address recovery',
    help: 'Requires current no-match evidence. Address collection, qualification, and shipping quote remain separate gates.',
  },
  existing_unconfirmed_provider_draft: {
    state: 'draft_adoption_prepared', label: 'Prepare draft adoption',
    help: 'Binds the one reconciled draft fingerprint. Confirmation requires separate authorization.',
  },
  payment_incomplete_no_provider_order: {
    state: 'stale_checkout_cleanup_recommended', label: 'Recommend checkout cleanup',
    help: 'No payment captured. Fulfillment is prohibited; cleanup requires separate authorization.',
  },
}
const label: Record<Classification, string> = {
  paid_missing_fulfillment_order: 'Paid · address recovery',
  existing_unconfirmed_provider_draft: 'Paid · existing draft',
  payment_incomplete_no_provider_order: 'Payment incomplete',
}

export function MerchandiseHistoricalRecovery() {
  const [cases, setCases] = useState<RecoveryCase[]>([])
  const [synthetic, setSynthetic] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [orderId, setOrderId] = useState('')
  const [classification, setClassification] = useState<Classification>('paid_missing_fulfillment_order')
  const [evidenceId, setEvidenceId] = useState('')
  const [rollbackOwnerId, setRollbackOwnerId] = useState('')
  const pendingOpen = useRef<{ binding: string; key: string } | null>(null)

  useEffect(() => {
    let active = true
    if (new URLSearchParams(window.location.search).get('historicalQa') === 'synthetic') {
      setSynthetic(true); setCases(syntheticCases); setLoading(false)
      return () => { active = false }
    }
    ;(async () => {
      try {
        const session = await getCurrentSession()
        if (!session) throw new Error('Sign in as an admin to review historical cases')
        const response = await fetch('/api/admin/merchandise/historical-recovery', {
          headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store',
        })
        if (!response.ok) throw new Error('Historical cases unavailable')
        const body = await response.json()
        if (active) setCases(body.cases || [])
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : 'Recovery unavailable') }
      finally { if (active) setLoading(false) }
    })()
    return () => { active = false }
  }, [])

  async function post(body: object) {
    const session = await getCurrentSession()
    if (!session) throw new Error('Admin session required')
    const response = await fetch('/api/admin/merchandise/historical-recovery', {
      method: 'POST', headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), cache: 'no-store',
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Recovery state changed')
    return result
  }

  async function prepare(item: RecoveryCase) {
    const step = nextStep[item.classification]
    setBusy(item.id); setError('')
    try {
      if (!synthetic) await post({ action: 'prepare', caseId: item.id, state: step.state })
      setCases((current) => current.map((candidate) => candidate.id === item.id ? { ...candidate, state: step.state } : candidate))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Recovery state changed') }
    finally { setBusy(null) }
  }

  async function openCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy('open'); setError('')
    try {
      const binding = JSON.stringify([orderId, classification, evidenceId, rollbackOwnerId])
      if (pendingOpen.current?.binding !== binding) pendingOpen.current = { binding, key: crypto.randomUUID() }
      const result = await post({ action: 'open', orderId: Number(orderId), classification,
        evidenceId: classification === 'payment_incomplete_no_provider_order' ? null : evidenceId,
        rollbackOwnerId, idempotencyKey: pendingOpen.current.key })
      if (!result.caseId) throw new Error('Recovery case unavailable')
      const session = await getCurrentSession()
      if (!session) throw new Error('Admin session required')
      const response = await fetch('/api/admin/merchandise/historical-recovery', {
        headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store',
      })
      if (!response.ok) throw new Error('Case opened; refresh to load its current state')
      setCases((await response.json()).cases || [])
      pendingOpen.current = null
      setOrderId(''); setEvidenceId('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Recovery case could not be opened') }
    finally { setBusy(null) }
  }

  return <section className="mb-8 rounded-xl border border-gray-800 bg-gray-900 p-4 text-slate-100 sm:p-6" aria-labelledby="historical-recovery-heading">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="historical-recovery-heading" className="text-xl font-bold text-white sm:text-2xl">Historical merchandise recovery</h2>
        <p className="text-sm text-gray-300">Review legacy orders against current payment and external reconciliation evidence.</p></div>
      {synthetic && <span className="rounded-full bg-blue-900/60 px-3 py-1 text-xs text-blue-100">Synthetic review</span>}
    </div>
    {error && <p role="alert" className="mt-3 rounded border border-amber-700 bg-amber-950/60 p-2 text-sm text-amber-100">{error}</p>}
    {loading ? <p role="status" className="mt-4">Loading recovery cases…</p> : <>
      <div className="mt-4 space-y-3">
        {cases.length === 0 && <p className="text-sm text-gray-300">No recovery cases. Open one after the separate reconciliation receipt is available.</p>}
        {cases.map((item) => {
          const step = nextStep[item.classification]
          return <article key={item.id} className="rounded-lg border border-gray-700 bg-gray-800/60 p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-2"><strong className="text-white">Order #{item.order_id}</strong>
              <span className="rounded-full bg-slate-700 px-2 py-1 text-xs text-slate-100">{label[item.classification]}</span>
              <span className="rounded-full border border-gray-500 px-2 py-1 text-xs text-gray-200">{item.state.replaceAll('_', ' ')}</span></div>
            <p className="mt-2 text-sm text-gray-300">{step.help}</p>
            <details className="mt-2 text-xs text-gray-300"><summary className="cursor-pointer">Audit details</summary>
              <dl className="mt-2 grid gap-1 break-all"><div>Payment: {item.payment_intent_masked || 'Incomplete'}</div>
                <div>Provider fingerprint: {item.provider_fingerprint_masked || 'None'}</div>
                <div>Reviewer: {item.reviewer_id}</div><div>Rollback owner: {item.rollback_owner_id}</div>
                <div>Opened: {new Date(item.created_at).toLocaleString()}</div></dl></details>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => prepare(item)} disabled={busy !== null || item.state !== 'review_open'}
                className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:bg-slate-600">
                {step.label}</button>
              <button type="button" disabled title="Separate authorization and provider reconciliation required"
                className="rounded-lg border border-gray-500 px-3 py-2 text-sm text-gray-200 disabled:cursor-not-allowed">Create or confirm provider order</button>
            </div>
          </article>
        })}
      </div>
      {!synthetic && <details className="mt-5 rounded-lg border border-gray-700 p-3"><summary className="cursor-pointer text-sm font-medium">Open reviewed case</summary>
        <form onSubmit={openCase} className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <label>Order ID<input required type="number" min="1" value={orderId} onChange={(event) => setOrderId(event.target.value)} className="mt-1 w-full rounded bg-gray-800 p-2" /></label>
          <label>Classification<select value={classification} onChange={(event) => setClassification(event.target.value as Classification)} className="mt-1 w-full rounded bg-gray-800 p-2">
            {Object.entries(label).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
          {classification !== 'payment_incomplete_no_provider_order' && <label>External evidence receipt ID<input required value={evidenceId} onChange={(event) => setEvidenceId(event.target.value)} className="mt-1 w-full rounded bg-gray-800 p-2" /></label>}
          <label>Rollback owner ID<input required value={rollbackOwnerId} onChange={(event) => setRollbackOwnerId(event.target.value)} className="mt-1 w-full rounded bg-gray-800 p-2" /></label>
          <button type="submit" disabled={busy !== null} className="rounded-lg bg-blue-700 px-3 py-2 text-white disabled:bg-slate-600">Open case after state recheck</button>
        </form></details>}
    </>}
  </section>
}
