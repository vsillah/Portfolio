import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { digest, fingerprint, reviewTime, timestamp } from './social-calendar-five-reviews'
import {
  buildApprovedSourceProjection, sanitizeApprovedSourceSummary, stableProductIdentity,
  type SocialTopicSourceProjection,
} from './social-topic-source-receipts'

export const BRAIN_REQUIRED = 'Approve a public social summary and its exact artifact in local Open Brain, then refresh the protected projection.'
export const BRAIN_KIND = 'open_brain_approved_projection'
export const SOCIAL_SCOPE = 'portfolio-public-social/v1'
const DAY = 86_400_000

export function publicText(max: number) {
  return z.string().min(1).max(max).refine(value => value === sanitizeApprovedSourceSummary(value)
    && !/(?:@|:\/\/|www\.|[\\/](?:Users|home|private|tmp)\/|\[.*redacted.*\]|\b(?:token|secret|key|password|bearer|api[_-]?key)\b\s*[:= ]|[\x00-\x1f])/i.test(value))
}

export const socialSummary = z.strictObject({
  scope: z.literal(SOCIAL_SCOPE), product: z.string().regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/).max(80)
    .refine(s => s !== 'unassigned_product' && s === stableProductIdentity(s)),
  summary: publicText(700), source_sha256: digest, artifact_sha256: digest,
})
const authority = socialSummary.extend({
  label: publicText(160), decision_sha256: digest, approver: z.uuid(), approved: timestamp, observed: timestamp,
}).strict()
export type BrainApproval = z.infer<typeof authority>

export function brainProjection(proof: BrainApproval, now: Date) {
  const p = authority.parse(proof)
  const observed = reviewTime(p.observed)
  if (!(observed <= reviewTime(p.approved) && reviewTime(p.approved) <= now.getTime() * 1000
    && observed > (now.getTime() - 7 * DAY) * 1000)) throw Error(BRAIN_REQUIRED)
  const id = fingerprint(p)
  return buildApprovedSourceProjection({
    sourceGroup: 'codex_insights', sourceKind: BRAIN_KIND, sourceId: 'open-brain:' + id,
    productIdentity: p.product, lifecycleStage: 'insight', label: p.label, approvedSummary: p.summary,
    privacyClassification: 'public_safe', provenance: 'open-brain:decision:' + p.decision_sha256,
    approvedBy: p.approver, approvedAt: p.approved, observedAt: p.observed,
    metadata: { scope: p.scope, artifact_sha256: p.artifact_sha256, source_sha256: p.source_sha256,
      decision_sha256: p.decision_sha256 },
  })
}

export function brainCitation(row: SocialTopicSourceProjection) {
  const { receipt_id, source_id, approval_status, approved_at, approved_by, privacy_classification,
    provenance, summary_sha256, raw_content_included } = row
  return { receipt_id, source_id, source_kind: BRAIN_KIND as typeof BRAIN_KIND, approval_status,
    approved_at, approved_by, privacy_classification, provenance, summary_sha256, raw_content_included,
    product_ids: [row.product_identity] }
}

export function brainLike(row: SocialTopicSourceProjection) {
  return row.source_group === 'codex_insights' || /^open[_-]brain/i.test(row.source_kind)
    || /^open[_-]brain/i.test(row.source_id)
}

// Match the complete canonical row against an owner-only current pin. Service
// writes to the general receipts table cannot issue or restore an approval.
const pins = z.record(z.string().regex(/^coverage:[a-f0-9]{32}$/), digest)
export async function currentBrainReceipts(admin: SupabaseClient, now: Date) {
  const head = await admin.from('social_open_brain_projection').select('pins,checked_at').eq('scope', SOCIAL_SCOPE).single()
  if (head.error || !head.data) throw Error(BRAIN_REQUIRED)
  const checked = reviewTime(timestamp.parse(head.data.checked_at))
  if (!(checked <= now.getTime() * 1000 && checked > (now.getTime() - 36 * 3600_000) * 1000)) throw Error(BRAIN_REQUIRED)
  const expected = pins.parse(head.data.pins)
  const ids = Object.keys(expected)
  if (!ids.length) return []
  if (ids.length > 60) throw Error(BRAIN_REQUIRED)
  const { data, error } = await admin.from('social_topic_source_receipts').select('*').in('receipt_id', ids)
  if (error || !Array.isArray(data) || data.length !== ids.length || new Set(data.map(r => r.receipt_id)).size !== ids.length)
    throw Error(BRAIN_REQUIRED)
  return data.map(({ created_at: _created, updated_at: _updated, ...row }) => {
    const canonical = { ...row, approved_at: new Date(row.approved_at).toISOString(), observed_at: new Date(row.observed_at).toISOString() }
    const proof = brainProjection({
      ...row.metadata, product: row.product_identity, summary: row.approved_summary, label: row.label,
      approver: row.approved_by, approved: canonical.approved_at, observed: canonical.observed_at,
    }, now)
    if (reviewTime(row.approved_at) > checked || reviewTime(row.approved_at) !== reviewTime(canonical.approved_at)
      || reviewTime(row.observed_at) !== reviewTime(canonical.observed_at)
      || fingerprint(canonical) !== expected[proof.receipt_id] || fingerprint(proof) !== fingerprint(canonical)) throw Error(BRAIN_REQUIRED)
    return proof
  }).sort((a, b) => a.receipt_id.localeCompare(b.receipt_id))
}
