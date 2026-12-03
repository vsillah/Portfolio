'use client'

import { useState } from 'react'

type Issued = { invitationId: string; oneTimeUrlFragment: string; expiresAt: string }

/** Local fixture controls. Real recipient issuance remains unavailable. */
export default function SmsConsentInvitationQaControls() {
  const [prepared, setPrepared] = useState(false)
  const [approved, setApproved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [issued, setIssued] = useState<Issued | null>(null)
  const [status, setStatus] = useState('')

  async function issue() {
    setBusy(true); setStatus('')
    try {
      const response = await fetch('/api/sms-consent-qa', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'issue', contactId: 1, channel: 'reviewed_email', approved, idempotencyKey: crypto.randomUUID() }) })
      const result = await response.json()
      if (!response.ok || !result.ok) { setStatus('Invitation could not be issued. Review the recipient and suppression state.'); return }
      setIssued({ invitationId: result.invitationId, oneTimeUrlFragment: result.oneTimeUrlFragment, expiresAt: result.expiresAt })
      setStatus('One synthetic invitation is ready. No message was sent.')
    } catch { setStatus('Invitation service unavailable. Retry this local review.') }
    finally { setBusy(false) }
  }

  async function revoke() {
    if (!issued) return
    setBusy(true)
    try {
      const response = await fetch('/api/sms-consent-qa', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke', contactId: 1, invitationId: issued.invitationId }) })
      if (!response.ok) { setStatus('Revocation could not be confirmed. Keep this invitation closed and review the receipt.'); return }
      setIssued(null); setApproved(false); setPrepared(false); setStatus('Synthetic invitation revoked. The link cannot be redeemed.')
    } catch { setStatus('Revocation service unavailable. Keep the link closed.') }
    finally { setBusy(false) }
  }

  return <section aria-label="Synthetic invitation review" className="mt-4 rounded-lg border border-silicon-slate/70 p-3 text-sm sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Recipient A · invitation</h2><span className="rounded-full border border-amber-500/40 px-2 py-1 text-xs">Local synthetic review</span></div>
    <p className="mt-1 text-xs text-muted-foreground">Reviewed email · exact outreach record · current disclosure · no provider call</p>
    {!prepared ? <button type="button" onClick={() => setPrepared(true)} className="mt-3 rounded border border-radiant-gold/60 px-3 py-2 font-medium focus-visible:ring-2 focus-visible:ring-radiant-gold">Prepare one invitation</button> : <div className="mt-3 rounded border border-silicon-slate/70 p-3">
      <p className="font-medium">Review before approval</p>
      <ul className="mt-2 list-inside list-disc text-xs text-muted-foreground"><li>Recipient: Review recipient A</li><li>Delivery: reviewed email only</li><li>Expires seven days after issuance</li><li>Original outreach copy remains unchanged</li></ul>
      {!issued && <><label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} className="mt-1" /><span>I approve this exact synthetic recipient and invitation.</span></label>
        <button type="button" disabled={!approved || busy} onClick={issue} className="mt-3 rounded bg-radiant-gold px-3 py-2 font-semibold text-black disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-radiant-gold">{busy ? 'Preparing…' : 'Approve one invitation'}</button>
        {!approved && <p className="mt-1 text-xs text-muted-foreground">Select the exact-recipient approval to continue.</p>}</>}
      {issued && <div className="mt-3 flex flex-wrap items-center gap-3"><a href={issued.oneTimeUrlFragment.replace('/sms-opt-in#', '/sms-opt-in?qa=1#')} rel="noreferrer" className="rounded border border-radiant-gold/60 px-3 py-2 font-medium underline focus-visible:ring-2 focus-visible:ring-radiant-gold">Open one-time recipient link</a><button type="button" onClick={revoke} disabled={busy} className="rounded border border-red-500/60 px-3 py-2 text-red-700 disabled:opacity-50 dark:text-red-300">Revoke invitation</button></div>}
    </div>}
    {status && <p role="status" className="mt-3 text-xs">{status}</p>}
    <p className="mt-3 text-xs text-muted-foreground">SMS remains pending verification. Provider calls: 0 · sends: 0 · real contacts: 0.</p>
  </section>
}
