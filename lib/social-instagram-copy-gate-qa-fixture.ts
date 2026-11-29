import { SOCIAL_CAMPAIGN_REVIEW_IDS, socialCampaignReviewQaFixture } from './social-campaign-review-assets'
import { INSTAGRAM_HANDOFF_READINESS_QA_ASSET } from './instagram-handoff-readiness-fixture'

export const INSTAGRAM_COPY_GATE_QA_ID = 'instagram-copy-gate-qa'
export const INSTAGRAM_COPY_GATE_QA_FIXTURE = 'instagram_copy_gate_v1'
export type InstagramCopyGateQaState = 'copy_ready' | 'date_blocked' | 'visual_pending' | 'eligible'

export function instagramCopyGateQaFixture(state: InstagramCopyGateQaState) {
  const base = socialCampaignReviewQaFixture(SOCIAL_CAMPAIGN_REVIEW_IDS.darkCastleLinkedIn)
  const approved = state === 'visual_pending' || state === 'eligible'
  return {
    ...base,
    id: INSTAGRAM_COPY_GATE_QA_ID,
    platform: 'instagram' as const,
    target_platforms: ['instagram' as const],
    status: approved ? 'approved' as const : 'draft' as const,
    post_text: 'An agent handoff should show what changed, who owns the next step, and which decision still needs approval.',
    cta_text: 'What would you need to see before approving the next step?',
    image_url: state === 'eligible' ? INSTAGRAM_HANDOFF_READINESS_QA_ASSET : null,
    image_prompt: null,
    scheduled_for: state === 'date_blocked' ? '2099-08-15T13:00:00.000Z' : null,
    publishes: approved ? [{ id: 'synthetic-instagram-publish', content_id: INSTAGRAM_COPY_GATE_QA_ID,
      platform: 'instagram' as const, status: 'pending' as const, platform_post_id: null, platform_post_url: null,
      error_message: null, published_at: null, created_at: base.created_at, updated_at: base.updated_at }] : [],
    rag_context: {
      source_packet_path: 'synthetic/instagram-copy-gate-source',
      platform: 'instagram',
      approval_boundary: 'Human review; external execution disabled in this fixture.',
      external_execution_enabled: false,
      ...(state === 'eligible' ? { section_gate_reviews: {
        visual_assets: { status: 'approved' }, asset_packet: { status: 'approved' }, privacy: { status: 'approved' },
      } } : {}),
      qa_fixture: { kind: INSTAGRAM_COPY_GATE_QA_FIXTURE, read_only: true,
        reason: 'Synthetic Instagram gate review. No production record or provider is connected.',
        next_action: 'Inspect the copy decision and final submission blocker, then return to the draft PR.' },
    },
  }
}
