import { createHash, createPublicKey, verify } from 'node:crypto'
import { z } from 'zod'
import { instagramCaption, instagramDestination, isolatedImage, missingMediaError, numericId, sameEvidence } from './instagram-image-release'
import { socialReleaseFingerprint } from './social-release-evidence'

type Row = Record<string, any>
type Admin = { from: (table: string) => any; storage?: any }
const bucket = 'instagram-reconciliation-private'
const sha = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const stamp = z.iso.datetime({ offset: true })
const zero = z.literal(0)
const count = z.number().int().nonnegative()
const envelope = z.strictObject({ body: z.string(), signature: z.base64() })
const packet = z.strictObject({ trace: envelope, audit: envelope })

// A trace verifier independent of the operator authenticates and archives the
// provider case. The audit signer must independently enumerate all surfaces.
// These are Portfolio evidence contracts, not assumed Graph response formats.
const traceSchema = z.strictObject({
  kind: z.literal('instagram.provider-trace.v1'), attempt: digest, case_sha256: digest,
  provider_record_sha256: digest, source: z.literal('authenticated_meta_support_case'),
  outcome: z.literal('terminal_non_delivery'), delayed_delivery_possible: z.literal(false),
  pending: z.literal(false), scheduled: z.literal(false), post_id: z.null(),
  terminal_at: stamp, verified_at: stamp,
})
const page = z.strictObject({
  cursor: digest.nullable(), next: digest.nullable(), source_sha256: digest,
  records: count, captions_checked: count, image_items: count, images_checked: count,
  caption_matches: zero, similar_captions: zero, image_matches: zero, similar_images: zero, unresolved: zero,
})
const inventory = z.strictObject({ total: count, pages: z.array(page).min(1).max(1000) })
const auditSchema = z.strictObject({
  kind: z.literal('instagram.delivery-inventory.v1'), attempt: digest, trace_sha256: digest,
  from: stamp, through: stamp, verified_at: stamp, expires_at: stamp,
  published: inventory, pending: inventory, scheduled: inventory, archived: inventory, deleted: inventory,
})

function signedBody(record: z.infer<typeof envelope>, pin: string) {
  const der = Buffer.from(pin, 'base64')
  const key = createPublicKey({ key: der, type: 'spki', format: 'der' })
  if (key.asymmetricKeyType !== 'ed25519' || key.export({ type: 'spki', format: 'der' }).toString('base64') !== pin
    || !verify(null, Buffer.from(record.body), key, Buffer.from(record.signature, 'base64'))) return null
  const parsed = JSON.parse(record.body)
  // Require compact JSON with no duplicate keys or ambiguous encodings.
  return JSON.stringify(parsed) === record.body ? parsed : null
}

function completeAudit(audit: z.infer<typeof auditSchema>) {
  const seen = new Set<string>()
  for (const { pages, total } of [audit.published, audit.pending, audit.scheduled, audit.archived, audit.deleted]) {
    let cursor: string | null = null
    let checked = 0
    for (const [index, p] of pages.entries()) {
      // Exactly one root and one terminal page per inventory. A carousel
      // has one caption but may contribute several visual comparisons.
      if ((index > 0 && cursor === null) || cursor !== p.cursor || seen.has(p.source_sha256) || (p.next && seen.has(p.next))
        || p.records !== p.captions_checked || p.image_items < p.records || p.image_items !== p.images_checked
        || (!p.records && (p.image_items !== 0 || pages.length !== 1))) return false
      seen.add(p.source_sha256)
      if (p.next) seen.add(p.next)
      checked += p.records
      cursor = p.next
    }
    if (cursor !== null || total !== checked) return false
  }
  return true
}

async function imageDigest(url: string) {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash
    || parsed.href !== url || !/\.(png|jpe?g)$/i.test(parsed.pathname)
    || !(parsed.origin === 'https://amadutown.com' || parsed.origin === 'https://www.amadutown.com'
      || (parsed.origin === process.env.NEXT_PUBLIC_SUPABASE_URL && parsed.pathname.startsWith('/storage/v1/object/public/social-content/')))) return null
  const response = await fetch(url, { method: 'GET', cache: 'no-store', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10000) })
  if (response.status !== 200 || response.redirected || !response.body
    || !/^image\/(png|jpeg)(;|$)/i.test(response.headers.get('content-type') ?? '')) return null
  const hash = createHash('sha256')
  const reader = response.body.getReader()
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 16 * 1024 * 1024) { await reader.cancel(); return null }
    hash.update(value)
  }
  return size ? hash.digest('hex') : null
}

async function clearQueue(admin: Admin, item: Row) {
  if (!/^[a-zA-Z0-9-]+$/.test(item.id) || item.rag_context.calendar_item_id || item.rag_context.scheduled_for) return false
  const calendar = await admin.from('social_content_calendar_items').select('id').or([
    `social_content_id.eq.${item.id}`, `metadata->>social_content_id.eq.${item.id}`,
    `metadata->platform_draft_handoff->>social_content_id.eq.${item.id}`,
  ].join(',')).limit(1)
  if (calendar.error || calendar.data?.length !== 0) return false
  for (const field of ['image_url', 'post_text']) {
    const { data, error, count } = await admin.from('social_content_queue')
      .select('id,platform,target_platforms', { count: 'exact' }).eq(field, item[field]).limit(100)
    if (error || !Array.isArray(data) || count !== data.length || !data.some(r => r.id === item.id)
      || data.some(r => r.id !== item.id && (r.platform === 'instagram' || r.target_platforms?.includes('instagram')))) return false
  }
  return true
}

function legacyAttempt(item: Row, rows: Row[]) {
  const g = item.rag_context.platform_submission_gate
  const receipt = rows[0]
  if (!isolatedImage(item, rows) || item.status !== 'approved' || item.scheduled_for != null
    || item.content_format !== 'single_image' || !item.post_text?.trim() || !item.image_url
    || receipt.error_message !== missingMediaError || g.status !== 'uncertain'
    || g.reconciliation_required !== true || !g.release_id || !g.approved_by
    || !sameEvidence(g.platforms, ['instagram']) || !sameEvidence(g.release_platforms, ['instagram'])
    || g.approved_fingerprint !== socialReleaseFingerprint(item)
    || Object.keys(g).some(k => k.startsWith('instagram_'))
    || g.attempted_at || g.publication_cancelled_at || g.schedule_cancelled_at || g.scheduled_for
    || item.rag_context.schedule_recovery || item.rag_context.schedule_recovery_resolution
    || !(Date.parse(g.approved_version) < Date.parse(g.approved_at)
      && Date.parse(g.approved_at) <= Date.parse(g.claimed_at)
      && Date.parse(g.claimed_at) <= Date.parse(receipt.updated_at)
      && Date.parse(receipt.updated_at) <= Date.parse(item.updated_at))) return false
  return true
}

// Both independent signatures cover this digest. Nest the originals so their
// timestamps and entire approval gate participate in the canonical hash.
export function historicalAttemptDigest(item: Row, row: Row, accountId: string, imageSha256: string) {
  const gate = item.rag_context.platform_submission_gate
  const caption = instagramCaption({ postText: item.post_text, hashtags: item.hashtags, ctaText: item.cta_text, ctaUrl: item.cta_url })
  return socialReleaseFingerprint({
    kind: 'instagram.historical-attempt.v1', account_id: accountId, destination: instagramDestination,
    content_id: item.id, queue_version: item.updated_at, release_id: gate.release_id, claimed_at: gate.claimed_at,
    approval: gate, receipt: row, image_url_sha256: sha(item.image_url), image_sha256: imageSha256, caption_sha256: sha(caption),
  })
}

// A newer inventory cannot silently extend a previously issued approval.
export function historicalApproval(evidence: Row, version: string, at: string, actor: string) {
  return {
    expires_at: evidence.expires_at,
    digest: socialReleaseFingerprint({ proof: evidence.proof, audit: evidence.audit_sha256, version, at, actor }),
  }
}

// Re-open the same protected source for each later gate. Only the duplicate
// inventory and verification times may be refreshed against the same case.
export async function historicalResolution(admin: Admin, current: Row, rows: Row[], accountId: string, prior?: Row, phase: 'review' | 'dispatch' = 'review') {
  try {
    const item = prior ? { ...current, updated_at: prior.queue_version,
      rag_context: { ...current.rag_context, platform_submission_gate: prior.original_gate } } : current
    const gate = item.rag_context.platform_submission_gate
    const row = rows[0]
    if (!numericId(accountId) || !legacyAttempt(item, rows)) return null
    const traceKey = process.env.INSTAGRAM_RECOVERY_TRACE_PUBLIC_KEY
    const auditKey = process.env.INSTAGRAM_RECOVERY_AUDIT_PUBLIC_KEY
    if (!traceKey || !auditKey || traceKey === auditKey) return null
    const metadata = await admin.storage.getBucket(bucket)
    if (metadata.error || metadata.data?.id !== bucket || metadata.data.public !== false) return null
    const path = `v1/${sha(JSON.stringify([item.id, gate.release_id, row.id]))}.json`
    const file = await admin.storage.from(bucket).download(path)
    if (file.error || !file.data || file.data.size > 512 * 1024) return null
    const source = packet.parse(JSON.parse(await file.data.text()))
    const trace = traceSchema.parse(signedBody(source.trace, traceKey))
    const audit = auditSchema.parse(signedBody(source.audit, auditKey))
    if (audit.trace_sha256 !== sha(source.trace.body) || !completeAudit(audit)) return null
    const imageHash = await imageDigest(item.image_url)
    if (!imageHash || (item.rag_context.approved_visual_sha256 && item.rag_context.approved_visual_sha256 !== 'sha256:' + imageHash)
      || !await clearQueue(admin, item)) return null
    const attempt = historicalAttemptDigest(item, row, accountId, imageHash)
    const now = Date.now()
    const expires = Math.min(Date.parse(trace.verified_at) + 86400000, Date.parse(audit.expires_at))
    if (trace.attempt !== attempt || audit.attempt !== attempt
      || !(Date.parse(audit.from) <= Date.parse(gate.claimed_at)
        && Date.parse(gate.claimed_at) <= Date.parse(trace.terminal_at)
        && Math.max(Date.parse(item.updated_at), Date.parse(trace.terminal_at)) <= Date.parse(trace.verified_at)
        && Date.parse(trace.verified_at) <= Date.parse(audit.through)
        && Date.parse(audit.through) >= now - 300000
        && Date.parse(audit.through) <= Date.parse(audit.verified_at) && Date.parse(audit.verified_at) <= now
        && now < expires && Date.parse(audit.expires_at) <= Date.parse(audit.through) + 300000)) return null
    const { verified_at: _verified, ...statement } = trace
    const image = {
      content_id: item.id, release_id: gate.release_id, claimed_at: gate.claimed_at,
      approved_fingerprint: gate.approved_fingerprint, approved_version: gate.approved_version, approved_at: gate.approved_at,
      publish_row_id: row.id, account_id: accountId, destination: instagramDestination,
    }
    const proof = socialReleaseFingerprint({ statement, trace_key: sha(traceKey), audit_key: sha(auditKey) })
    if (prior && (prior.proof !== proof || !sameEvidence(prior.image, image) || !sameEvidence(prior.receipt, row)
      || Date.parse(audit.through) < Date.parse(prior.checked_through))) return null
    const evidence = { status: 'TERMINAL_NON_DELIVERY', image, original_gate: gate, queue_version: item.updated_at,
      receipt: row, proof, audit_sha256: sha(source.audit.body), checked_through: audit.through, expires_at: new Date(expires).toISOString() }
    if (phase === 'dispatch') {
      const active = current.rag_context.platform_submission_gate
      if (!prior || active.instagram_failure_release_id !== gate.release_id || active.approved_version === gate.approved_version
        || active.approved_at === gate.approved_at || !sameEvidence(active.instagram_recovery_approval,
          historicalApproval(evidence, active.approved_version, active.approved_at, active.approved_by))) return null
    }
    return evidence
  } catch {
    // Missing configuration, invalid signatures, or unavailable evidence keep the lock.
    return null
  }
}
