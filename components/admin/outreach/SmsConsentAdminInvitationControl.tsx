'use client'

import { useRef, useState } from 'react'
import { getCurrentSession } from '@/lib/auth'

export type Review = {
  ok: true; approvalId: string; contactId: number; contactName: string; outreachQueueId: string
  channel: string; approvedAt: string; expiresAt: string; suppressionCheckedAt: string; invitationMessage: string
  messageVersionDigest: string; originalMessageDigest: string; recipientIdentityDigest: string
  rightsBasisDigest: string; suppressionReceiptDigest: string
  sendEligible: false; providerCallsEnabled: false
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const endpoint = '/api/admin/outreach/sms-consent-invitations'

export default function SmsConsentAdminInvitationControl({ qaFixture }: { qaFixture?: Review }) {
  const [approvalId, setApprovalId] = useState('')
  const [review, setReview] = useState<Review | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [oneTimeUrl, setOneTimeUrl] = useState<string | null>(null)
  const idempotencyKey = useRef<string | null>(null)

  function reset() {
    setReview(null); setAccepted(false); setOneTimeUrl(null); setMessage(''); idempotencyKey.current = null
  }

  async function request(path: string, body: object) {
    const session = await getCurrentSession()
    if (!session?.access_token) throw new Error('session_unavailable')
    return fetch(path, { method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify(body) })
  }

  async function inspect() {
    reset()
    if (!uuid.test(approvalId)) { setMessage('Enter the exact approval ID from the immutable review receipt.'); return }
    setBusy(true)
    try {
      if (process.env.NODE_ENV === 'development' && qaFixture) {
        if (approvalId === qaFixture.approvalId) { setReview(qaFixture); setMessage('Server review passed. Confirm the exact recipient and record before preparing one link.') }
        else setMessage('Approval unavailable or a binding changed. Review the immutable receipt.')
        return
      }
      const response = await request(`${endpoint}/review`, { approvalId })
      const result: unknown = await response.json()
      if (!response.ok || !result || typeof result !== 'object' || (result as { ok?: boolean }).ok !== true) {
        setMessage(response.status === 404 ? 'Invitation review is inactive. Ask the integration captain to verify the database and activation gates.' :
          'Approval is unavailable or a binding changed. Review the immutable approval, canonical record, suppression, identity, message, channel, and expiration receipts.')
        return
      }
      const candidate = result as Review
      if (candidate.approvalId !== approvalId || candidate.sendEligible !== false || candidate.providerCallsEnabled !== false || candidate.channel !== 'manual_social') {
        setMessage('Approval response did not match the closed-channel contract. Stop and review the issuer.'); return
      }
      setReview(candidate)
      setMessage('Server review passed. Confirm the exact recipient and record before preparing one link.')
    } catch { setMessage('Review unavailable. Check your admin session and retry the read-only review.') }
    finally { setBusy(false) }
  }

  async function issue() {
    if (!review || !accepted || busy || oneTimeUrl || review.approvalId !== approvalId) return
    setBusy(true); setMessage('')
    idempotencyKey.current ??= crypto.randomUUID()
    try {
      if (process.env.NODE_ENV === 'development' && qaFixture) {
        setOneTimeUrl('/sms-opt-in#invite=synthetic-local-review')
        setMessage('One link was prepared. No message was sent. This link disappears when you clear it or leave this page.')
        return
      }
      const response = await request(endpoint, { approvalId: review.approvalId, idempotencyKey: idempotencyKey.current })
      const result: unknown = await response.json()
      if (!response.ok || !result || typeof result !== 'object' || (result as { ok?: boolean }).ok !== true) {
        setAccepted(false); setReview(null)
        setMessage('Issuance was blocked or its result is uncertain. Recheck the approval and receipt before any new attempt.')
        return
      }
      const value = result as { oneTimeUrlFragment?: unknown; providerCalls?: unknown; sends?: unknown }
      if (typeof value.oneTimeUrlFragment !== 'string' || !value.oneTimeUrlFragment.startsWith('/sms-opt-in#') ||
          value.providerCalls !== 0 || value.sends !== 0) {
        setAccepted(false); setReview(null)
        setMessage('Issuer response violated the closed execution contract. Stop and contact the integration captain.')
        return
      }
      setOneTimeUrl(value.oneTimeUrlFragment)
      setMessage('One link was prepared. No message was sent. This link disappears when you clear it or leave this page.')
    } catch {
      setAccepted(false); setReview(null)
      setMessage('Issuance result is uncertain. Check the server receipt before any new attempt; a replay cannot reveal the link.')
    } finally { setBusy(false) }
  }

  return <section aria-label="SMS consent invitation control" className="rounded-xl border border-border bg-card p-4 text-sm sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><h2 className="font-semibold">SMS permission invitation</h2><p className="mt-1 text-xs text-muted-foreground">One approved manual social record · link preparation only</p></div>
      <span className="rounded border border-amber-500/40 px-2 py-1 text-xs text-amber-900 dark:text-amber-100">SMS send and providers closed</span>
    </div>
    <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
      <label className="min-w-0 flex-1 text-xs font-medium">Immutable approval ID
        <input type="text" value={approvalId} onChange={event => { setApprovalId(event.target.value.trim()); reset() }}
          autoComplete="off" spellCheck={false} placeholder="Approval UUID" aria-describedby="sms-invitation-help"
          className="mt-1 w-full rounded border border-border bg-background px-3 py-2 font-mono text-xs focus-visible:outline-2 focus-visible:outline-radiant-gold" />
      </label>
      <button type="button" onClick={inspect} disabled={busy || Boolean(oneTimeUrl)} className="rounded border border-radiant-gold/60 px-3 py-2 font-medium text-radiant-gold disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-radiant-gold">Review approval</button>
    </div>
    <p id="sms-invitation-help" className="mt-2 text-xs text-muted-foreground">Read-only review checks the current approval, unique canonical outreach record, recipient identity, suppression, message version, rights basis, channel, expiry, and revocation.</p>
    {review && <div className="mt-4 rounded-lg border border-border p-3">
      <p className="font-semibold">{review.contactName} · contact {review.contactId}</p>
      <p className="mt-1 break-all text-xs">Canonical outreach record: {review.outreachQueueId}</p>
      <p className="mt-1 text-xs">Channel: manual social · approved {review.approvedAt} · expires {review.expiresAt}</p>
      <p className="mt-1 text-xs">Suppression rechecked: {review.suppressionCheckedAt} · no send authority</p>
      <details className="mt-3 rounded border border-border p-2 text-xs"><summary className="cursor-pointer font-medium">Exact immutable receipt bindings</summary>
        <p className="mt-2 font-semibold">Approved invitation wording</p><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{review.invitationMessage}</p>
        <dl className="mt-2 grid gap-2 break-all font-mono">
          {([['Approval', review.approvalId], ['Recipient identity', review.recipientIdentityDigest], ['Approved invitation message', review.messageVersionDigest], ['Original outreach message', review.originalMessageDigest], ['Rights basis', review.rightsBasisDigest], ['Suppression receipt', review.suppressionReceiptDigest]] as const).map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </details>
      <label className="mt-3 flex items-start gap-2 text-xs"><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} className="mt-0.5" /><span>I confirm this exact recipient, approval, record, and manual social invitation. Preparing a link does not deliver it.</span></label>
      <button type="button" onClick={issue} disabled={!accepted || busy || Boolean(oneTimeUrl)} className="mt-3 rounded bg-radiant-gold px-3 py-2 font-semibold text-black disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-radiant-gold">{busy ? 'Checking…' : 'Prepare one invitation link'}</button>
    </div>}
    {oneTimeUrl && <div className="mt-4 rounded border border-amber-500/40 p-3"><p className="font-semibold">One-time link · shown once</p><output className="mt-2 block break-all font-mono text-xs">{oneTimeUrl}</output><button type="button" onClick={() => { setOneTimeUrl(null); setReview(null); setAccepted(false); idempotencyKey.current = null; setMessage('Link cleared. A replay cannot reveal it again.') }} className="mt-3 rounded border border-border px-3 py-2 text-xs font-medium">Clear link</button></div>}
    {message && <p role="status" className="mt-3 text-xs">{message}</p>}
    <p className="mt-3 text-xs text-muted-foreground">No delivery, SMS challenge, scheduling, notification, provider call, or send is available here.</p>
  </section>
}
