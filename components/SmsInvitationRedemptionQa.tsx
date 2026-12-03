'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { SMS_OPT_IN_DISCLOSURE, SMS_OPT_IN_DISCLOSURE_VERSION, SMS_OPT_IN_PRIVACY_PATH, SMS_OPT_IN_TERMS_PATH } from '@/lib/sms-opt-in-disclosure'

/** Token lives only in a ref for the single POST; it is removed from browser history. */
export default function SmsInvitationRedemptionQa({ synthetic = false }: { synthetic?: boolean }) {
  const token = useRef<string | null>(null)
  const fragmentCaptured = useRef(false)
  const [hasToken, setHasToken] = useState(false)
  const [phone, setPhone] = useState('')
  const [ownership, setOwnership] = useState(false)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (fragmentCaptured.current) return
    fragmentCaptured.current = true
    const fragment = window.location.hash
    const raw = fragment.startsWith('#invite=') ? fragment.slice(8) : null
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
    token.current = raw && /^[A-Za-z0-9_-]{32,256}$/.test(raw) ? raw : null
    setHasToken(Boolean(token.current))
  }, [])

  async function redeem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token.current) { setStatus('This invitation is unavailable. Request a new link from the sender.'); return }
    const oneTimeToken = token.current
    token.current = null; setHasToken(false); setBusy(true); setStatus('')
    try {
      const response = await fetch(synthetic ? '/api/sms-consent-qa' : '/api/sms-opt-in/redeem', {
        method: 'POST', cache: 'no-store', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(synthetic ? { action: 'redeem' } : {}), token: oneTimeToken, phone,
          ownershipAttested: ownership, consentSelected: consent, disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION }) })
      const result = await response.json()
      setStatus(response.ok && result.state === 'pending_verification'
        ? 'Your choice was recorded for review. Phone control is still unverified. No text messages will start.'
        : 'This invitation could not be used. Check the number and choices, or request a new link.')
    } catch { setStatus('Verification is unavailable. Request a new link before trying again.') }
    finally { setBusy(false); setPhone('') }
  }

  return <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:px-6"><div className="mx-auto max-w-2xl space-y-5">
    <header><p className="text-xs font-semibold uppercase tracking-wide text-radiant-gold">AmaduTown Advisory Solutions, LLC</p><h1 className="mt-2 text-2xl font-semibold sm:text-3xl">SMS permission</h1><p className="mt-2 text-sm text-muted-foreground">Review this optional choice before entering a number.</p></header>
    <section className="rounded-lg border border-silicon-slate/70 p-4"><h2 className="font-semibold">What you are agreeing to</h2><p className="mt-2 text-sm leading-6">{SMS_OPT_IN_DISCLOSURE}</p><div className="mt-3 flex flex-wrap gap-3 text-sm"><Link href={SMS_OPT_IN_PRIVACY_PATH} referrerPolicy="no-referrer" className="underline">Privacy policy</Link><Link href={SMS_OPT_IN_TERMS_PATH} referrerPolicy="no-referrer" className="underline">SMS terms</Link></div></section>
    {!hasToken && !status && <p role="status" className="rounded border border-amber-500/40 p-3 text-sm">No active invitation is available. Request a new link from the sender.</p>}
    {hasToken && <form onSubmit={redeem} className="rounded-lg border border-silicon-slate/70 p-4"><label htmlFor="invitation-phone" className="block text-sm font-medium">Mobile number</label>{synthetic && <p className="mt-1 text-xs text-muted-foreground">Use +1 202 555 0123 for this local exercise. Other numbers are rejected.</p>}<input id="invitation-phone" type="tel" autoComplete="off" required value={phone} onChange={e => setPhone(e.target.value)} className="mt-1 w-full rounded border border-silicon-slate/70 bg-background px-3 py-2" /><label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={ownership} onChange={e => setOwnership(e.target.checked)} className="mt-1" />I control this mobile number.</label><label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1" />I agree to the SMS disclosure above.</label><button type="submit" disabled={!ownership || !consent || busy} className="mt-4 rounded bg-radiant-gold px-4 py-2 font-semibold text-black disabled:opacity-50">{busy ? 'Recording…' : 'Record my choice'}</button><p className="mt-2 text-xs text-muted-foreground">Phone control remains unverified. No SMS challenge or message is sent.</p></form>}
    {status && <p role="status" className="rounded border border-silicon-slate/70 p-3 text-sm">{status}</p>}
    <p className="text-xs text-muted-foreground">No provider delivery or SMS send.</p>
  </div></main>
}
