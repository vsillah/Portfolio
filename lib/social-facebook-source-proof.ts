import type { SupabaseClient } from '@supabase/supabase-js'
import { isDeepStrictEqual } from 'node:util'
import { verifyFacebookEvidence } from './social-facebook-evidence'
import { BRAIN_KIND, brainCitation, currentBrainReceipts, publicText } from './social-open-brain'

type Row = Record<string, any>
const record = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const value = (input: unknown) => typeof input === 'string' ? input.trim() : ''

export type FacebookSourceProofProjection =
  | { status: 'verified'; saved_version: string; source_label: string; source_summary: string; observed_at: string }
  | { status: 'pending' | 'blocked'; saved_version: string; next_action: string }

const recovery = 'Refresh the owner-approved Open Brain source and Facebook research evidence for this saved draft, then reopen its calendar review.'

export function isFacebookCalendarDraft(queue: Row) {
  const context = record(queue.rag_context)
  return queue.platform === 'facebook' && (
    context.source === 'social_content_calendar_authorization'
    || Object.hasOwn(context, 'facebook_evidence_seed_version')
    || Boolean(value(context.calendar_item_id))
    || Object.hasOwn(record(context.calendar_metadata), 'facebook_evidence')
  )
}

/** Read-only, fail-closed projection for the exact saved Facebook calendar draft. */
export async function projectFacebookSourceProof(
  admin: SupabaseClient,
  input: { queue: Row; ownerId: string; now: Date },
): Promise<FacebookSourceProofProjection> {
  const { queue, ownerId, now } = input
  const savedVersion = value(queue.updated_at)
  const blocked = (): FacebookSourceProofProjection => ({ status: 'blocked', saved_version: savedVersion, next_action: recovery })
  const context = record(queue.rag_context)
  if (!isFacebookCalendarDraft(queue) || !value(queue.id) || !value(ownerId)
    || !value(context.calendar_item_id) || !savedVersion) return blocked()

  try {
    const { data: calendar, error: calendarError } = await admin.from('social_content_calendar_items')
      .select('id, channel, authorization_status, due_status, scheduled_for, social_content_id, agent_work_item_id, updated_at, metadata')
      .eq('id', context.calendar_item_id).eq('social_content_id', queue.id).maybeSingle()
    if (calendarError || !calendar || calendar.id !== context.calendar_item_id
      || calendar.social_content_id !== queue.id || calendar.channel !== 'facebook') return blocked()
    const metadata = record(calendar.metadata)
    const binding = record(metadata.facebook_evidence)
    const queueMetadata = record(context.calendar_metadata)
    if (binding.owner_id !== ownerId || metadata.authorized_by !== ownerId
      || context.authorized_by !== ownerId
      || queueMetadata.open_brain_receipt_id !== metadata.open_brain_receipt_id
      || !isDeepStrictEqual(queueMetadata.facebook_evidence, metadata.facebook_evidence)) return blocked()
    if (calendar.authorization_status === 'pending') {
      return { status: 'pending', saved_version: savedVersion,
        next_action: 'Finish the existing owner authorization and source review before using this draft.' }
    }
    if (calendar.authorization_status !== 'authorized') return blocked()
    const handoff = record(metadata.platform_draft_handoff)
    if (!value(handoff.work_item_id)) return blocked()
    const { data: work, error: workError } = await admin.from('agent_work_items')
      .select('id, metadata').eq('id', handoff.work_item_id).maybeSingle()
    if (workError || !work || work.id !== handoff.work_item_id) return blocked()

    const receiptId = value(metadata.open_brain_receipt_id)
    const verifiedDigest = await verifyFacebookEvidence(admin, { calendar, queue, work, receiptId, now })
    if (!/^[a-f0-9]{64}$/.test(verifiedDigest) || metadata.facebook_evidence_digest !== verifiedDigest) return blocked()
    const source = (await currentBrainReceipts(admin, now)).find(row => row.receipt_id === receiptId)
    if (!source || source.source_kind !== BRAIN_KIND || source.approval_status !== 'approved'
      || source.approved_by !== ownerId || source.privacy_classification !== 'public_safe'
      || source.raw_content_included !== false) return blocked()
    const workCitations = record(work.metadata).source_receipts
    if (!Array.isArray(workCitations) || workCitations.length !== 1
      || !isDeepStrictEqual(workCitations[0], brainCitation(source))) return blocked()
    const label = publicText(160).safeParse(source.label)
    const summary = publicText(700).safeParse(source.approved_summary)
    if (!label.success || !summary.success) return blocked()
    return { status: 'verified', saved_version: savedVersion,
      source_label: label.data, source_summary: summary.data, observed_at: source.observed_at }
  } catch {
    return blocked()
  }
}
