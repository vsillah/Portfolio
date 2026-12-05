'use client'

import { useCallback, useEffect, useState } from 'react'
import { getCurrentSession } from '@/lib/auth'

type Review = {
  id: string
  customer_id: string
  address: { address1: string; address2?: string; city: string; state_code: string; zip: string; country_code: string }
  cart: Array<{ productId?: number; variantId?: number; quantity: number }>
  created_at: string
  expires_at: string
  receipt: { id: string; expires_at: string; evidence_reference: string } | null
  revoked: boolean
}

export default function MerchandiseAddressReviewPage() {
  const [rows, setRows] = useState<Review[]>([])
  const [message, setMessage] = useState('Loading review requests…')
  const [evidence, setEvidence] = useState<Record<string, string>>({})
  const [attested, setAttested] = useState<Record<string, boolean>>({})
  const [reason, setReason] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const session = await getCurrentSession()
    if (!session?.access_token) { setMessage('Sign in as an admin to review requests.'); return }
    const response = await fetch('/api/admin/merchandise-address-review', {
      headers: { Authorization: `Bearer ${session.access_token}` }, cache: 'no-store',
    })
    if (!response.ok) { setMessage('Review queue unavailable.'); return }
    const data = await response.json()
    setRows(data.requests ?? [])
    setMessage(data.requests?.length ? '' : 'No current review requests.')
  }, [])

  useEffect(() => { void load() }, [load])

  const act = async (row: Review, kind: 'approve' | 'revoke') => {
    setBusy(row.id)
    setMessage('')
    try {
      const session = await getCurrentSession()
      if (!session?.access_token) throw new Error('Sign in as an admin.')
      const response = await fetch(`/api/admin/merchandise-address-review${kind === 'revoke' ? '/revoke' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(kind === 'approve' ? {
          requestId: row.id, evidenceReference: evidence[row.id]?.trim(), attested: attested[row.id] === true,
          idempotencyKey: crypto.randomUUID(),
        } : { receiptId: row.receipt?.id, reason: reason[row.id]?.trim() }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Review action failed')
      await load()
      setMessage(kind === 'approve' ? 'Qualification issued for this address and cart.' : 'Qualification revoked. Payment will be blocked.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Review action failed')
    } finally { setBusy(null) }
  }

  return <main className="h-full w-full overflow-y-auto p-4 sm:p-8" data-testid="merchandise-address-review">
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold">Merchandise address review</h1>
          <p className="text-sm text-muted-foreground">Verify the delivery address before issuing a 24-hour qualification.</p></div>
        <button type="button" onClick={() => void load()} className="agent-ops-button-secondary">Refresh</button>
      </div>
      {message && <p role="status" className="rounded-lg border p-3 text-sm">{message}</p>}
      <div className="space-y-3">{rows.map((row) => {
        const expired = Date.parse(row.expires_at) <= Date.now()
        const status = row.revoked ? 'Revoked' : row.receipt ? (Date.parse(row.receipt.expires_at) <= Date.now() ? 'Expired' : 'Approved') : expired ? 'Expired' : 'Pending'
        return <section key={row.id} className="rounded-xl border bg-card p-4" aria-label={`Address review ${row.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Delivery review</h2><span className="rounded-full border px-2 py-1 text-xs">{status}</span>
          </div>
          <p className="mt-2 break-words text-sm">{row.address.address1}{row.address.address2 ? `, ${row.address.address2}` : ''}, {row.address.city}, {row.address.state_code} {row.address.zip}, {row.address.country_code}</p>
          <p className="mt-1 text-xs text-muted-foreground">{row.cart.length} cart line{row.cart.length === 1 ? '' : 's'} · Request expires {new Date(row.expires_at).toLocaleString()}</p>
          <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">Binding details</summary>
            <p className="mt-2 break-all">Customer: {row.customer_id}</p>
            <p className="break-all">Request: {row.id}</p>
            <ul>{row.cart.map((item, index) => <li key={index}>Product {item.productId ?? 'service'} · variant {item.variantId ?? 'none'} · quantity {item.quantity}</li>)}</ul>
            {row.receipt && <p className="break-all">Receipt: {row.receipt.id} · Evidence: {row.receipt.evidence_reference}</p>}
          </details>
          {status === 'Pending' && <div className="mt-4 space-y-3">
            <label className="block text-sm">Verification record reference
              <input value={evidence[row.id] ?? ''} onChange={(event) => setEvidence((value) => ({ ...value, [row.id]: event.target.value }))}
                placeholder="Case or evidence record ID" className="mt-1 w-full rounded-lg border bg-background p-2" /></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={!!attested[row.id]}
              onChange={(event) => setAttested((value) => ({ ...value, [row.id]: event.target.checked }))} />
              <span>I independently verified this exact address and cart using the referenced evidence.</span></label>
            <button type="button" onClick={() => void act(row, 'approve')}
              disabled={busy !== null || !attested[row.id] || !evidence[row.id]?.trim()}
              className="agent-ops-button-primary disabled:opacity-50">Issue qualification</button>
          </div>}
          {status === 'Approved' && <div className="mt-4 flex flex-wrap items-end gap-2">
            <label className="min-w-60 flex-1 text-sm">Revocation reason
              <input value={reason[row.id] ?? ''} onChange={(event) => setReason((value) => ({ ...value, [row.id]: event.target.value }))}
                className="mt-1 w-full rounded-lg border bg-background p-2" /></label>
            <button type="button" onClick={() => void act(row, 'revoke')}
              disabled={busy !== null || (reason[row.id]?.trim().length ?? 0) < 8}
              className="rounded-lg border border-red-500 px-3 py-2 text-sm text-red-500 disabled:opacity-50">Revoke</button>
          </div>}
        </section>
      })}</div>
    </div>
  </main>
}
