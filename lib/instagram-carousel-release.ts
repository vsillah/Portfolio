import { isDeepStrictEqual } from 'node:util'
import { ACCELERATED_INSTAGRAM_ID, hasPriorInstagramAttempt } from './accelerated-instagram-calendar'
import { configuredAmaduTownAccount } from './accelerated-campaign-activation'
import { agentifiedCarouselCheck, pristineInstagramPublish, verifiedCarouselPackage } from './agentified-instagram-carousel'
import { matchingReceipts } from './instagram-carousel-preparation'
import { validatePractitionerContentQuality } from './social-practitioner-content'

type Row = Record<string, any>
type Admin = { from: (table: string) => any; rpc?: (...args: any[]) => any }

export function isStandardInstagramCarousel(item: Row, targets: string[]) {
  return item.id !== ACCELERATED_INSTAGRAM_ID && (item.rag_context?.calendar_metadata?.instagram_carousel != null
    || ((item.platform === 'instagram' || targets.includes('instagram'))
      && (item.content_format === 'carousel' || item.carousel_slide_urls?.length || item.carousel_slides?.length)))
}

// The immutable packet stays on the review version. The Decision Queue, the
// separate final approval and the dispatch claim each advance the queue row.
export async function verifyInstagramRelease(admin: Admin, item: Row, targets: string[], phase: 'approve' | 'release' | 'claimed') {
  const ctx = item.rag_context
  const pack = verifiedCarouselPackage(ctx?.calendar_metadata?.instagram_carousel)
  const packet = ctx?.mobile_decision_review
  const gate = ctx?.platform_submission_gate
  if (!pack || !packet || !gate || !isDeepStrictEqual(targets, ['instagram']) || item.status !== 'approved'
    || ctx.current_gate !== 'final_platform_submission_readiness' || ctx.latest_internal_decision !== 'approve'
    || ctx.latest_internal_decision_receipt_id !== gate.decision_receipt_id || !gate.decision_receipt_id
    || gate.submit_after_approval !== false || gate.prior_gate != null || !gate.approved_by || !gate.approved_at
    || gate.status !== (phase === 'claimed' ? 'submitting' : 'approved')
    || (phase !== 'claimed' && hasPriorInstagramAttempt(gate))
    || (phase === 'approve' ? gate.approved_version !== packet.content_updated_at || gate.approved_fingerprint != null
      : !isDeepStrictEqual(gate.platforms, ['instagram']) || Date.now() < Date.parse(pack.binding.scheduled_for))
    || validatePractitionerContentQuality(item as Parameters<typeof validatePractitionerContentQuality>[0]).status !== 'passed'
    || !await agentifiedCarouselCheck(admin, item, pack)) return null

  const [slots, receipts, decisions, publications, configs] = await Promise.all([
    admin.from('social_content_calendar_items').select('*').eq('social_content_id', item.id),
    admin.from('social_content_platform_submission_receipts').select('*').eq('social_content_id', item.id),
    admin.from('social_content_decision_receipts')
      .select('id,social_content_id,agent_run_id,agent_work_item_id,agent_approval_id,content_updated_at,current_gate,next_internal_gate,decision,receipt_bundle,decided_by_user_id')
      .eq('id', gate.decision_receipt_id),
    admin.from('social_content_publishes').select('*').eq('content_id', item.id),
    admin.from('social_content_config').select('*').eq('platform', 'instagram'),
  ])
  if ([slots, receipts, decisions, publications, configs].some(r => r.error || !Array.isArray(r.data))
    || slots.data.length !== 1 || decisions.data.length !== 1 || configs.data.length !== 1
    || !pristineInstagramPublish(publications.data, item.id)) return null
  const calendar = slots.data[0], decision = decisions.data[0], config = configs.data[0]
  const ready = calendar.metadata?.publish_preparation
  if (calendar.id !== ctx.calendar_item_id || calendar.campaign_id !== ctx.campaign_id
    || ready?.status !== 'ready' || ready.content_updated_at !== packet.content_updated_at
    || ready.social_content_id !== item.id || ready.scheduled_for !== calendar.scheduled_for
    || !ready.content_version || !ready.source_lineage || ready.source_lineage !== ready.evidence_version
    || !(Date.parse(ready.source_expires_at) > Math.max(Date.now(), Date.parse(calendar.scheduled_for)))
    || decision.social_content_id !== item.id || decision.content_updated_at !== packet.content_updated_at
    || decision.agent_run_id !== packet.run_id || decision.agent_approval_id !== packet.approval_id
    || decision.agent_work_item_id !== packet.work_item_id || decision.decision !== 'approve'
    || decision.current_gate !== packet.current_gate || decision.next_internal_gate !== packet.next_gate
    || (phase === 'approve' && decision.decided_by_user_id !== gate.approved_by)
    || !isDeepStrictEqual(decision.receipt_bundle, packet.receipts)
    || !matchingReceipts({ ...item, updated_at: packet.content_updated_at }, calendar, receipts.data, new Date())
    || !configuredAmaduTownAccount(config, 'instagram')) return null
  const ids = [config.credentials.ig_user_id, config.credentials.instagram_user_id, config.credentials.business_account_id].filter(Boolean)
  if (new Set(ids).size !== 1 || typeof ids[0] !== 'string' || !/^\d+$/.test(ids[0])) return null
  return { pack, accountId: ids[0] as string }
}
