import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { socialReleaseFingerprint } from '@/lib/social-release-evidence'
import type { SocialContentItem, SocialContentPublish } from '@/lib/social-content'
import { verifiedMetaDraftHandoff } from '@/lib/social-meta-draft-handoff'
import SocialContentDetailRoute from './page'

const route = vi.hoisted(() => ({ id: 'editorial-fixture', step: 'submit' }))
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: route.id }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams({ step: route.step }),
}))
vi.mock('@/components/ProtectedRoute', () => ({ default: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/admin/Breadcrumbs', () => ({ default: () => null }))
vi.mock('@/lib/auth', () => ({
  getCurrentSession: async () => ({ access_token: 'synthetic' }),
  refreshCurrentSession: async () => null,
}))

const created = '2026-12-15T10:00:00.000000+00:00'
const version = '2026-12-15T10:15:00.020455+00:00'
const handoff = '2026-12-15T10:15:01.132466+00:00'
const approved = '2026-12-15T10:20:00.001Z'

function editorial(platform: 'instagram' | 'facebook' = 'instagram', final = true) {
  const review = { status: 'approved', decided_by: 'owner', decided_at: created }
  const queue: SocialContentItem = {
    id: route.id, created_at: created, updated_at: version, status: 'approved', reviewed_by: 'owner',
    platform, target_platforms: [platform], content_format: 'single_image', post_text: 'A library opened on Saturday.',
    image_url: '/synthetic/library.jpg', video_url: null, scheduled_for: null, published_at: null, platform_post_id: null,
    rag_context: {
      source: 'one_time_editorial', source_packet_path: 'synthetic/editorial', platform,
      section_gate_reviews: { visual_assets: review, asset_packet: review, privacy: review },
    },
    hashtags: [], cta_text: null, cta_url: null, image_prompt: null, voiceover_text: null, voiceover_url: null,
    framework_visual_type: null, topic_extracted: null, hormozi_framework: null, meeting_record_id: null,
    admin_notes: null, video_generation_method: 'none', youtube_title: null, youtube_description: null,
  }
  // The route fingerprints the raw queue before its CAS. Detail-only joins
  // and the trigger's new timestamp must not invalidate a genuine approval.
  if (final) {
    queue.rag_context!.platform_submission_gate = {
      status: 'approved', approved_by: 'owner', approved_at: approved, approved_version: version,
      approved_fingerprint: socialReleaseFingerprint({ ...queue }), platforms: [platform],
      submit_after_approval: false, confirmed_platforms: {},
    }
    queue.updated_at = '2026-12-15T10:20:00.003366+00:00'
  }
  const publish: SocialContentPublish = {
    id: 'publish-1', content_id: queue.id, platform, status: 'pending', platform_post_id: null,
    platform_post_url: null, published_at: null, error_message: null, created_at: handoff, updated_at: handoff,
  }
  return { ...queue, publishes: [publish], release_retry: [], schedule_recovery: null, calendar_preparation: null,
    linkedin_failure_recovery: null, recorded_internal_decision_receipt: null, video_playback_url: null, video_media_blocker: null }
}

async function renderDetail(item: object, step = 'submit', configured = true) {
  route.step = step
  const configs = configured ? ['facebook', 'instagram'].map(platform => ({
    platform, is_active: true, settings: {}, credential_presence: {
      access_token: true, instagram_account: true, instagram_professional_account: true, instagram_meta_page_linked: true,
      instagram_app_review: true, facebook_page_access_token: true, facebook_page: true,
    },
  })) : []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') throw new Error('Unexpected write')
    return { ok: true, json: async () => String(input).endsWith('/config') ? { configs }
      : String(input) === `/api/admin/social-content/${route.id}` ? { item } : { items: [] } }
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<SocialContentDetailRoute />)
  await screen.findByLabelText('Social content approval process')
  return fetchMock
}

const step = (label: string) => screen.getByRole('button', { name: 'Approval step ' + label })
const stage = (label: string) => screen.getByText(label, { selector: 'span' }).parentElement!.parentElement!

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Meta single-image review', () => {
  it('shows the December 15 Instagram handoff and exact final gate as approved, still unscheduled', async () => {
    const fetchMock = await renderDetail(editorial())
    expect(step('4: Publish gate')).toHaveTextContent('Approved')
    expect(step('5: Submit')).toHaveTextContent('Approved')
    expect(step('6: Status')).toHaveTextContent('Ready, unscheduled')
    expect(stage('Platform draft handoff')).toHaveTextContent('complete')
    expect(stage('Automatic submission')).toHaveTextContent('available')
    expect(screen.queryByText(/Draft is not approved|Submit lifecycle mismatch/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Approve final gate|Approve & submit/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Submit to Instagram' }))
    expect(screen.getByRole('dialog', { name: 'Confirm public submission' })).toBeVisible()
    expect(fetchMock.mock.calls.every(([url, init]) => String(url).startsWith('/api/admin/social-content')
      && (!init?.method || init.method === 'GET'))).toBe(true)
  })

  it('reports the persisted handoff on the publishing step, without a LinkedIn recovery prompt', async () => {
    await renderDetail(editorial(), 'draft')
    const details = screen.getByLabelText('Current approval step details')
    expect(details).toHaveTextContent('Internal handoff recorded')
    expect(details).not.toHaveTextContent(/No platform draft handoff yet|Prepare the asset packet first/)
  })

  it('keeps a reviewed Facebook draft without copy approval, handoff or final decision pending', async () => {
    await renderDetail({ ...editorial('facebook', false), status: 'draft', reviewed_by: null, publishes: [] })
    expect(step('4: Publish gate')).toHaveTextContent('Pending')
    expect(step('5: Submit')).not.toHaveTextContent('Approved')
    expect(stage('Automatic submission')).toHaveTextContent('blocked')
    expect(screen.queryByRole('button', { name: /Approve & submit|Submit to Facebook/ })).toBeNull()
  })

  it('recognizes the Facebook row after copy approval without inferring the separate final gate', async () => {
    await renderDetail(editorial('facebook', false))
    expect(step('4: Publish gate')).toHaveTextContent('Approved')
    expect(step('5: Submit')).not.toHaveTextContent('Approved')
    expect(stage('Final submission gate')).toHaveTextContent('pending')
    expect(stage('Automatic submission')).toHaveTextContent('blocked')
    expect(screen.getByRole('button', { name: 'Approve & submit' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Submit to Facebook' })).toBeNull()
  })

  it('leaves the existing Facebook text-only submission path alone', async () => {
    await renderDetail({ ...editorial('facebook', false), content_format: 'text_only', image_url: null })
    expect(stage('Platform draft handoff')).toHaveTextContent('complete')
    expect(screen.getByRole('button', { name: 'Approve & submit' })).toBeEnabled()
  })

  it.each(['wrong channel', 'wrong content', 'duplicate', 'missing privacy', 'missing context', 'stale approval',
    'missing identity', 'attempt', 'cancelled', 'hold', 'multi-target', 'unverified partial', 'no row'])
  ('does not advertise or enable a first submission with %s', async issue => {
    const item = editorial(issue === 'duplicate' || issue === 'missing privacy' ? 'facebook' : 'instagram')
    const context = item.rag_context!
    const row = item.publishes[0]
    switch (issue) {
      case 'wrong channel': row.platform = 'facebook'; break
      case 'wrong content': row.content_id = 'other'; break
      case 'duplicate': item.publishes.push({ ...row, id: 'publish-2' }); break
      case 'missing privacy': delete (context.section_gate_reviews as Record<string, unknown>).privacy; break
      case 'missing context': delete context.source_packet_path; break
      case 'stale approval': item.post_text += ' Changed.'; break
      case 'missing identity': row.id = ''; break
      case 'attempt': row.updated_at = approved; break
      case 'cancelled': context.schedule_cancelled_at = created; break
      case 'hold': context.publish_gate = 'hold'; break
      case 'multi-target': item.target_platforms.push('facebook'); break
      case 'unverified partial': context.platform_submission_gate = { status: 'partially_submitted' }; break
      case 'no row': item.publishes = []; break
    }
    await renderDetail(item)
    expect(step('4: Publish gate')).not.toHaveTextContent('Approved')
    expect(step('5: Submit')).not.toHaveTextContent('Approved')
    expect(step('6: Status')).not.toHaveTextContent('Ready, unscheduled')
    for (const automatic of screen.getAllByText('Automatic submission', { selector: 'span' })) {
      expect(automatic.parentElement!.parentElement!).toHaveTextContent('blocked')
    }
    expect(screen.queryByRole('button', { name: /Submit to |Approve & submit|Approve final gate|Retry/ })).toBeNull()
  })

  it('keeps inactive configuration locked independently of valid handoff evidence', async () => {
    await renderDetail(editorial(), 'submit', false)
    expect(step('4: Publish gate')).toHaveTextContent('Approved')
    expect(stage('Automatic submission')).toHaveTextContent('blocked')
    expect(screen.queryByRole('button', { name: /Submit to Instagram/ })).toBeNull()
  })

  it('preserves the existing remaining-target decision for a confirmed partial release', async () => {
    const item = editorial('facebook', false)
    item.target_platforms.push('instagram')
    item.publishes.push({ ...item.publishes[0], id: 'first', platform: 'instagram', status: 'published', platform_post_id: 'confirmed' })
    item.rag_context!.platform_submission_gate = { status: 'partially_submitted', confirmed_platforms: { instagram: 'confirmed' } }
    await renderDetail(item)
    fireEvent.click(screen.getByRole('button', { name: 'Approve & submit' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText(/Facebook · Publishes publicly now/)).toBeVisible()
    expect(dialog.queryByText(/Instagram · Publishes publicly now/)).toBeNull()
  })
})

describe('persisted handoff identity and release history', () => {
  const verify = (item: SocialContentItem) => verifiedMetaDraftHandoff(item, route.id, item.target_platforms)

  it('requires a pending gate to match the destination when it names platforms', () => {
    const item = editorial('facebook', false)
    item.rag_context!.platform_submission_gate = { status: 'pending', platforms: ['instagram'] }
    expect(verify(item)).toBeNull()
    item.rag_context!.platform_submission_gate = { status: 'pending', platforms: ['facebook'] }
    expect(verify(item)).toEqual(item.publishes[0])
  })

  it('binds the raw queue fingerprint even with detail-only joins and server timestamp precision', () => {
    const item = editorial()
    Object.assign(item, { copy_revision: { release_locked: false }, meeting_record: null,
      social_video_production: {}, deterministic_visual_render: {}, calendar_preparation: null })
    expect(verify(item)).toEqual(item.publishes[0])
    expect(verifiedMetaDraftHandoff(editorial(), 'different-item', ['instagram'])).toBeNull()
    expect(verifiedMetaDraftHandoff(editorial(), route.id, ['facebook'])).toBeNull()
  })

  it.each([
    { status: 'failed' }, { status: 'skipped' }, { status: 'publishing' }, { status: 'scheduled' },
    { status: 'ambiguous' }, { status: 'uncertain' }, { status: 'published' }, { status: 'cancelled' },
    { error_message: 'previous failure' }, { platform_post_id: 'provider' }, { platform_post_url: '/post' },
    { published_at: approved }, { claimed_at: approved }, { updated_at: approved }, { created_at: undefined },
    { content_id: undefined }, { id: ' ' }, { error_message: undefined },
  ])('does not treat a missing or used publish record as pristine (%j)', change => {
    const item = editorial('facebook', false)
    Object.assign(item.publishes[0], change)
    expect(verify(item)).toBeNull()
  })

  it.each([
    { approved_version: null }, { approved_version: approved }, { approved_by: null },
    { approved_at: 'bad' }, { approved_fingerprint: 'f'.repeat(64) }, { approved_fingerprint: undefined },
    { platforms: ['facebook'] }, { platforms: ['instagram', 'instagram'] }, { platforms: undefined },
    { prior_gate: { status: 'uncertain' } }, { status: 'pending' }, { release_id: 'release' },
    { status: 'submitting' }, { status: 'blocked' }, { status: 'rejected' }, { claimed_at: created },
    { deterministic_failure: {} }, { confirmed_platforms: { facebook: 'old' } }, { reconciliation_required: true },
  ])('rejects stale, attempted or ambiguous gate evidence (%j)', change => {
    const item = editorial()
    Object.assign(item.rag_context!.platform_submission_gate as object, change)
    expect(verify(item)).toBeNull()
  })

  it.each([
    { status: 'draft' }, { status: 'scheduled' }, { scheduled_for: approved }, { status: 'rejected' },
    { updated_at: '' }, { reviewed_by: null }, { published_at: approved }, { image_url: null },
    { release_retry: ['facebook'] }, { schedule_recovery: {} }, { copy_revision: { release_locked: true } },
    { target_platforms: [] }, { target_platforms: ['facebook', 'facebook'] }, { content_format: 'carousel' },
  ])('leaves queue locks and incomplete records intact (%j)', change => {
    const item = editorial('facebook', false)
    Object.assign(item, change)
    expect(verify(item)).toBeNull()
  })

  it.each([
    { publish_gate: 'blocked' }, { publish_gate: 'draft_only' }, { publish_gate: 'review_only' },
    { latest_internal_decision: 'hold' }, { prior_gate: {} }, { schedule_recovery_resolution: {} },
    { publication_cancelled_at: approved }, { platform_submission_reconciliation: {} }, { channel: 'instagram' },
  ])('respects explicit holds, cancellations and earlier attempts (%j)', change => {
    const item = editorial('facebook', false)
    Object.assign(item.rag_context!, change)
    expect(verify(item)).toBeNull()
  })
})
