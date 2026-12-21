'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { getCurrentSession } from '@/lib/auth'

type Result = { id: number; disposition: 'needs_review' | 'linked' | 'created'; review_reason: string | null; contact_id: number | null; replayed: boolean }
type Row = { id: number; platform: string; profile_url: string | null; interaction_url: string | null; contact_name: string | null; rationale: string; disposition: string; review_reason: string | null; contact_submission_id: number | null; created_at: string }

export default function SocialLeadHandoffContent({ preview = false }: { preview?: boolean }) {
  const [profileUrl, setProfileUrl] = useState('')
  const [interactionUrl, setInteractionUrl] = useState('')
  const [contactName, setContactName] = useState('')
  const [rationale, setRationale] = useState('')
  const [identityVerified, setIdentityVerified] = useState(false)
  const [followUpIntent, setFollowUpIntent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[]>([])

  async function loadRows() {
    const session = await getCurrentSession()
    if (!session) return
    const response = await fetch('/api/admin/outreach/manual-social-lead-handoffs', { headers: { Authorization: `Bearer ${session.access_token}` } })
    if (response.ok) setRows((await response.json()).handoffs ?? [])
  }

  useEffect(() => {
    const url = new URL(window.location.href)
    setInteractionUrl(url.searchParams.get('interactionUrl') ?? '')
    if (!preview) loadRows().catch(() => {})
  }, [preview])

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(null); setResult(null)
    try {
      const session = await getCurrentSession()
      if (!session) throw new Error('Sign in again, then retry.')
      const response = await fetch('/api/admin/outreach/manual-social-lead-handoffs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ profileUrl, interactionUrl, contactName, rationale, identityVerified, followUpIntent }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Handoff failed.')
      setResult(data)
      await loadRows()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Handoff failed.') }
    finally { setBusy(false) }
  }

  return <main className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8">
    <div><Link href="/admin/outreach?tab=leads" className="text-sm text-primary underline">← Outreach</Link>
      <h1 className="mt-3 text-2xl font-semibold">Social lead handoff</h1>
      <p className="mt-1 text-sm text-muted-foreground">Record a deliberate follow-up. A comment alone stays in review. No message or sequence starts here.</p>
      {preview && <p className="mt-2 text-xs font-semibold text-amber-500">Synthetic layout preview · submission disabled</p>}
    </div>
    <form onSubmit={submit} className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:p-6">
      <label className="grid gap-1 text-sm font-medium">Person profile URL <span className="text-xs font-normal text-muted-foreground">LinkedIn or Facebook</span>
        <input className="rounded-lg border border-border bg-background p-2" type="url" value={profileUrl} onChange={event => setProfileUrl(event.target.value)} placeholder="https://www.linkedin.com/in/person" /></label>
      <label className="grid gap-1 text-sm font-medium">Interaction permalink <span className="text-xs font-normal text-muted-foreground">Optional; this link alone cannot identify a lead</span>
        <input className="rounded-lg border border-border bg-background p-2" type="url" value={interactionUrl} onChange={event => setInteractionUrl(event.target.value)} /></label>
      <label className="grid gap-1 text-sm font-medium">Verified name
        <input className="rounded-lg border border-border bg-background p-2" value={contactName} onChange={event => setContactName(event.target.value)} maxLength={160} /></label>
      <label className="grid gap-1 text-sm font-medium">Why follow up?
        <textarea className="min-h-20 rounded-lg border border-border bg-background p-2" value={rationale} onChange={event => setRationale(event.target.value)} minLength={8} maxLength={500} required /></label>
      <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={identityVerified} onChange={event => setIdentityVerified(event.target.checked)} />I verified that this direct profile belongs to the named person.</label>
      <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={followUpIntent} onChange={event => setFollowUpIntent(event.target.checked)} />I have a specific follow-up reason beyond general engagement.</label>
      <button className="admin-console-button-primary w-fit" type="submit" disabled={busy || preview}>{preview ? 'Preview only' : busy ? 'Recording…' : 'Record handoff'}</button>
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      {result && <div role="status" className="rounded-lg border border-border bg-background p-3 text-sm">
        <strong>{result.disposition === 'created' ? 'Lead created · Not contacted' : result.disposition === 'linked' ? 'Linked to existing lead' : 'Needs review'}</strong>
        {result.replayed && <span> · Already recorded</span>}
        {result.review_reason && <p className="mt-1">{result.review_reason}</p>}
        {result.contact_id && <Link className="mt-2 block text-primary underline" href={`/admin/outreach?tab=leads&visibility=all&id=${result.contact_id}`}>Open lead</Link>}
      </div>}
    </form>
    {!preview && <section className="space-y-3"><h2 className="text-lg font-semibold">Recent handoffs</h2>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">No recorded handoffs in this environment.</p>}
      {rows.map(row => <article key={row.id} className="rounded-lg border border-border bg-card p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><strong>{row.contact_name || 'Identity unverified'}</strong><span className="rounded border border-border px-2 py-0.5 text-xs">{row.disposition.replace('_', ' ')}</span><span className="text-xs text-muted-foreground">{row.platform}</span></div>
        <p className="mt-1">{row.rationale}</p>{row.review_reason && <p className="mt-1 text-amber-500">{row.review_reason}</p>}
        <div className="mt-2 flex flex-wrap gap-3 text-xs">{row.profile_url && <a href={row.profile_url} target="_blank" rel="noreferrer" className="text-primary underline">Profile</a>}{row.interaction_url && <a href={row.interaction_url} target="_blank" rel="noreferrer" className="text-primary underline">Interaction</a>}{row.contact_submission_id && <Link href={`/admin/outreach?tab=leads&visibility=all&id=${row.contact_submission_id}`} className="text-primary underline">Lead</Link>}</div>
      </article>)}
    </section>}
  </main>
}
