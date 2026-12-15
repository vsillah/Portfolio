import { releaseFixture, releaseStore } from './social-release-safety.test-fixtures'
import { socialReleaseFingerprint } from './social-release-evidence'

export function imageStore() {
  const item = releaseFixture()
  Object.assign(item, {
    platform: 'instagram', target_platforms: ['instagram'], content_format: 'single_image',
    post_text: 'Post text', hashtags: ['AI'], image_url: 'https://cdn.example.com/image.png',
    platform_post_id: null, published_at: null, scheduled_for: null,
  })
  item.rag_context.platform_submission_gate = {
    status: 'approved', platforms: ['instagram'], submit_after_approval: false, confirmed_platforms: {},
    instagram_account_id: '789', instagram_destination: 'amadutown',
    approved_version: '2026-09-07T23:59:59Z', approved_by: 'reviewer', approved_at: item.updated_at,
    approved_fingerprint: socialReleaseFingerprint(item),
  }
  const store = releaseStore(item)
  Object.assign(store.publish(), {
    platform: 'instagram', error_message: null, platform_post_id: null, platform_post_url: null,
    published_at: null, created_at: item.updated_at,
  })
  store.tables.social_content_config = [{
    platform: 'instagram', is_active: true,
    credentials: { access_token: 'test-token', ig_user_id: '789', scope: 'instagram_content_publish' },
    settings: { graph_api_version: 'v20.0', instagram_username: 'amadutown', instagram_content_publish_permission: true,
      professional_account_confirmed: true, meta_page_linked: true },
  }]
  return store
}
