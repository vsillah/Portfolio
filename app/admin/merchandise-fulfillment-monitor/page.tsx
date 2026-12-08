'use client'

import { useCallback, useEffect, useState } from 'react'
import { getCurrentSession } from '@/lib/auth'

type Row = { orderId: number; status: string; jobState: string; checkedAt: string | null; terminal: boolean;
  canRecordCarrierEvidence: boolean; elapsedHours: number;
  findings: Array<{ code: string; since: string; nextAction: string }> }

export default function MerchandiseFulfillmentMonitorPage() {
  const [rows, setRows] = useState<Row[]>([])
  const [message, setMessage] = useState('Loading fulfillment queue…')
  const [reference, setReference] = useState<Record<number, string>>({})
  const [attested, setAttested] = useState<Record<number, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [openCount, setOpenCount] = useState(0)
  const load = useCallback(async () => {
    const session = await getCurrentSession()
    if (!session?.access_token) { setMessage('Sign in as an admin to view the queue.'); return }
    const response = await fetch(`/api/admin/merchandise-fulfillment-monitor?page=${page}`, {
      headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store',
    })
    if (!response.ok) { setMessage('Fulfillment queue unavailable.'); return }
    const data = await response.json()
    setRows(data.rows ?? [])
    setHasMore(data.hasMore === true)
    setOpenCount(data.openCount ?? 0)
    setMessage(data.rows?.length ? '' : 'No fulfillment jobs to review.')
  }, [page])
  useEffect(() => { void load() }, [load])
  const record = async (orderId: number) => {
    setBusy(true)
    try {
      const session = await getCurrentSession()
      if (!session?.access_token) throw new Error('Sign in as an admin.')
      const response = await fetch('/api/admin/merchandise-fulfillment-monitor', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ orderId, evidenceReference: reference[orderId]?.trim(), attested: attested[orderId] === true }),
      })
      if (!response.ok) throw new Error('Carrier evidence was not recorded.')
      setMessage('Evidence recorded. Reconciliation will verify parity on its next authorized run.')
      await load()
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Evidence unavailable.') }
    finally { setBusy(false) }
  }
  return <main className="h-full w-full overflow-y-auto p-4 sm:p-8" data-testid="merchandise-fulfillment-queue">
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">Fulfillment monitor</h1>
          <p className="text-sm text-muted-foreground">Operator review only. Monitoring never changes an order or sends a customer message.</p></div>
        <button type="button" onClick={() => void load()} className="agent-ops-button-secondary">Refresh queue</button>
      </div>
      {message && <p role="status" className="rounded-lg border p-3 text-sm">{message}</p>}
      <div className="space-y-3">{rows.map((row) => <section key={row.orderId} className="min-w-0 rounded-xl border bg-card p-4" aria-label={`Order ${row.orderId} fulfillment`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><p className="text-xs text-muted-foreground">Order #{row.orderId} · {row.elapsedHours}h in current job state</p>
            <h2 className="text-lg font-semibold">{row.status}</h2></div>
          <span className="rounded-full border px-2 py-1 text-xs">{row.findings.length ? `${row.findings.length} blocker${row.findings.length === 1 ? '' : 's'}` : row.terminal ? 'Closed' : 'No blocker'}</span>
        </div>
        {row.findings.length ? <ul className="mt-3 space-y-2">{row.findings.map((finding) => <li key={finding.code} className="rounded-lg border p-3 text-sm">
          <p className="font-medium break-words">{finding.code.replaceAll('_', ' ')}</p>
          <p className="mt-1 text-muted-foreground">{finding.nextAction}</p>
          <p className="mt-1 text-xs text-muted-foreground">Open since {new Date(finding.since).toLocaleString()}</p>
        </li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No current blocker. {row.terminal ? 'Verified terminal closeout.' : 'Continue monitoring.'}</p>}
        {row.findings.some((finding) => finding.code === 'carrier_acceptance_unverified') && row.canRecordCarrierEvidence && <div className="mt-4 space-y-2 border-t pt-3">
          <label className="block text-sm">Independent carrier scan record reference
            <input className="mt-1 w-full rounded-lg border bg-background p-2" value={reference[row.orderId] ?? ''}
              onChange={(event) => setReference((value) => ({ ...value, [row.orderId]: event.target.value }))} /></label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={!!attested[row.orderId]}
            onChange={(event) => setAttested((value) => ({ ...value, [row.orderId]: event.target.checked }))} />
            <span>I independently verified a carrier acceptance scan for the current tracking number.</span></label>
          <button type="button" className="agent-ops-button-secondary disabled:opacity-50" disabled={busy || !attested[row.orderId] || (reference[row.orderId]?.trim().length ?? 0) < 8}
            onClick={() => void record(row.orderId)}>Record evidence</button>
        </div>}
        <p className="mt-3 text-xs text-muted-foreground">Job: {row.jobState} · Last checked: {row.checkedAt ? new Date(row.checkedAt).toLocaleString() : 'Never'}</p>
      </section>)}</div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>{openCount} orders with open findings · Page {page + 1}</span>
        <div className="flex gap-2">
          <button type="button" className="agent-ops-button-secondary disabled:opacity-50" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>Previous</button>
          <button type="button" className="agent-ops-button-secondary disabled:opacity-50" disabled={!hasMore} onClick={() => setPage((value) => value + 1)}>Next</button>
        </div>
      </div>
    </div>
  </main>
}
