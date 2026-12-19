import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SocialContentDetailRoute from './page'
import {
  DETERMINISTIC_VISUAL_QA_SOURCE_PACKET_ID,
  deterministicVisualBindingQaFixture,
} from '@/lib/social-deterministic-visual-qa-fixture'
import { buildDeterministicVisualRecipePatch, projectDeterministicVisualRender } from '@/lib/social-deterministic-visual'
import { socialCopyVersion } from '@/lib/social-copy-revision'
import { darkCastleVisualQaFixture } from '@/lib/social-dark-castle-visual-qa-fixture'
import { topicSourceCoverageQaFixture } from '@/lib/social-topic-source-coverage-qa-fixture'
import { channelNativeVideoQaFixture } from '@/lib/social-channel-video-qa-fixture'
import { YOUTUBE_DESCRIPTION_COMPLETION_QA_ID, channelExperimentSocialContentQaFixture, youtubeDescriptionCompletionQaFixture } from '@/lib/social-channel-experiment-qa-fixture'
import { ACCELERATED_VISUAL_IDS } from '@/lib/accelerated-visual-ids'
import { ACCELERATED_ACTIVATION_ITEMS, approvedMediaBinding } from '@/lib/accelerated-campaign-activation'

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  search: '',
  id: 'social-1',
}))

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: mocks.id }),
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  useSearchParams: () => new URLSearchParams(mocks.search),
}))

vi.mock('@/components/ProtectedRoute', () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock('@/components/admin/Breadcrumbs', () => ({
  default: () => null,
}))

vi.mock('@/lib/auth', () => ({
  getCurrentSession: vi.fn(async () => ({ access_token: 'admin-token' })),
  refreshCurrentSession: vi.fn(async () => null),
}))

describe('SocialContentDetailRoute visual production review', () => {
  const baseItem = {
    id: 'social-1',
    meeting_record_id: null,
    platform: 'linkedin',
    status: 'approved',
    post_text: 'The draft copy is approved and should stay locked.',
    cta_text: 'Build with receipts.',
    cta_url: null,
    hashtags: ['AgentOps', 'AI'],
    image_url: null,
    image_prompt: 'Create a framework visual about review gates.',
    framework_visual_type: 'architecture',
    voiceover_url: null,
    voiceover_text: null,
    video_url: null,
    topic_extracted: null,
    hormozi_framework: null,
    rag_context: {
      source: 'agent_ops_social_outreach_goal',
      publish_gate: 'draft_only',
      goal_id: 'goal-123',
      pass_to_human: true,
      visual_brief: 'Show the review gates.',
    },
    scheduled_for: null,
    published_at: null,
    platform_post_id: null,
    admin_notes: null,
    reviewed_by: 'admin-user',
    target_platforms: ['linkedin'],
    video_generation_method: 'none',
    youtube_title: null,
    youtube_description: null,
    content_format: 'single_image',
    content_pillar: null,
    companion_post_text: null,
    carousel_slides: null,
    carousel_pdf_url: null,
    carousel_slide_urls: null,
    created_at: '2026-06-12T10:00:00.000Z',
    updated_at: '2026-06-12T10:05:00.000Z',
    publishes: [],
  }

  const commentPublish = (platform: 'youtube' | 'instagram' | 'facebook' | 'x', id = '11111111-1111-4111-8111-111111111111') => ({
    id,
    content_id: 'social-1',
    platform,
    status: 'published',
    platform_post_id: `${platform}-post-synthetic`,
    platform_post_url: `https://example.com/${platform}/post-synthetic`,
    error_message: null,
    published_at: '2026-08-12T12:00:00.000Z',
    created_at: '2026-08-12T12:00:00.000Z',
    updated_at: '2026-08-12T12:00:00.000Z',
  })

  const receiptBackedDraftItem = () => {
    const reviewedVersion = '2026-11-01T00:50:00.000Z'
    const currentVersion = '2026-11-01T01:00:00.000Z'
    const privacyReceiptId = 'e935496a-e026-494a-9ab2-c9ae78d56060'
    const visualHash = 'sha256:88f26176acb339f10373dc39637e91ca8235f5cc3075f39ff737b97672a86091'
    const imageUrl = '/review-assets/social-content/dark-castle-linkedin.png'
    const candidate = { post_text: baseItem.post_text, cta_text: baseItem.cta_text, cta_url: baseItem.cta_url, image_url: imageUrl, visual_sha256: visualHash }
    const receipt = (key: string) => ({
      receipt_id: key === 'visual' ? `visual:${visualHash}` : `${key}:receipt`,
      status: 'approved', content_updated_at: reviewedVersion,
    })
    return {
      ...baseItem,
      image_url: imageUrl,
      updated_at: currentVersion,
      recorded_internal_decision_receipt: {
        receipt_id: privacyReceiptId, decision: 'approve', reviewed_content_updated_at: reviewedVersion,
        next_gate: 'platform_submission', verified: true,
      },
      rag_context: {
        source: 'receipt_backed_social_content',
        current_gate: 'platform_submission', latest_internal_decision: 'approve',
        latest_internal_decision_command: 'approve_privacy',
        latest_internal_decision_receipt_id: privacyReceiptId,
        approved_visual_sha256: visualHash,
        copy_review_candidate_projection: candidate,
        mobile_decision_review: {
          version: 'social-content-decision-review/v1', approval_id: 'approval-1', run_id: 'run-1', work_item_id: 'work-1',
          content_id: baseItem.id, content_updated_at: reviewedVersion, current_gate: 'privacy', next_gate: 'platform_submission',
          receipts: Object.fromEntries(['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'].map((key) => [key, receipt(key)])),
          candidate_projection: candidate,
        },
      },
    }
  }

  const completeTextOnlyXRagContext = {
    source_packet_path: 'docs/content-strategy/agentified-x-source-packet.md',
    platform: 'x',
    approval_boundary: 'human gated',
    x_batch_approval: {
      status: 'approved',
      approved_scope: ['copy', 'source_distance_review', 'privacy_review'],
    },
    privacy_review: { status: 'approved' },
    source_distance_review: { status: 'approved' },
  }

  const topicBacklogItem = {
    id: 'topic-backlog-1',
    candidate_key: 'approval-gates-review-meeting-1',
    title: 'Approval gates create trust',
    triggering_event: 'A recent Agent Ops review exposed where AI-generated work needed clearer ownership before publishing.',
    source_type: 'meeting',
    source_label: 'Agent Ops review',
    source_ids: ['meeting:meeting-1'],
    why_vambah_can_speak: 'You are building the Portfolio Agent Ops workflow and reviewed the approval path directly.',
    brand_goal: 'Show AmaduTown builds governed AI systems.',
    content_angle: 'AI needs accountable operating gates.',
    suggested_hook: 'AI should reduce burden. That only happens when every risky action has a gate.',
    audience: 'Product leaders adopting AI',
    sensitivity: 'client_safe_summary',
    evidence_summary: 'Sanitized meeting summary.',
    claim_boundaries: ['Do not name private meeting participants.'],
    source_receipts: [{ receipt_id: 'source-receipt-1', approval_status: 'approved' }],
    product_ids: ['agentified'],
    priority_score: 82,
    priority_tier: 'high',
    priority_reasons: ['Required product coverage: Agentified'],
    status: 'available',
    last_seen_at: '2026-06-22T16:00:00.000Z',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.id = 'social-1'
    mocks.search = ''
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({
            items: [topicBacklogItem],
            coverage_report: {
              status: 'ready',
              blockers: [],
              products: [
                { product_id: 'dark_castle_chess', label: 'Dark Castle Chess', status: 'ready', receipt_ids: ['r1'] },
                { product_id: 'accelerated', label: 'Accelerated', status: 'ready', receipt_ids: ['r2'] },
                { product_id: 'agentified', label: 'Agentified', status: 'ready', receipt_ids: ['r3'] },
              ],
            },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({
          item: baseItem,
        }),
      } as Response
    }))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const renderAtStep = (step: string) => {
    mocks.search = `step=${step}`
    return render(<SocialContentDetailRoute />)
  }

  it('presents Instagram draft approval as copy review while visuals remain pending', async () => {
    const current = { ...baseItem, platform: 'instagram', target_platforms: ['instagram'], status: 'draft',
      scheduled_for: null, image_url: null, publishes: [],
      rag_context: { source_packet_path: 'synthetic/source-packet', platform: 'instagram', approval_boundary: 'human gated' } }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => ({ ok: true,
      json: async () => String(input) === '/api/admin/social-content/social-1' ? { item: current } : { items: [], configs: [] },
    }))
    vi.stubGlobal('fetch', fetchMock)
    renderAtStep('draft')
    const action = await screen.findByRole('button', { name: 'Approve copy' })
    expect(action).toBeEnabled()
    expect(screen.getByText(/Copy approval advances this draft to visual review/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /Approve & (Schedule|Publish)/ })).not.toBeInTheDocument()
    fireEvent.click(action)
    expect(screen.getByRole('heading', { name: 'Confirm copy approval' })).toBeInTheDocument()
    expect(screen.getByText(/Visual review and release remain separate/)).toBeInTheDocument()
    expect(screen.queryByText('Confirm Publishing')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.every(([, init]) => !init || !init.method || init.method === 'GET')).toBe(true)
  })

  it('disables legacy copy approval when the draft already has a planned date', async () => {
    const current = { ...baseItem, platform: 'instagram', target_platforms: ['instagram'], status: 'draft',
      scheduled_for: '2099-08-15T13:00:00.000Z', image_url: null, publishes: [],
      rag_context: { source_packet_path: 'synthetic/source-packet', platform: 'instagram', approval_boundary: 'human gated' } }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({ ok: true,
      json: async () => String(input) === '/api/admin/social-content/social-1' ? { item: current } : { items: [], configs: [] },
    })))
    renderAtStep('draft')
    const action = await screen.findByRole('button', { name: 'Approve copy' })
    expect(action).toBeDisabled()
    expect(action).toHaveAttribute('title', 'A planned date is already attached. Review the current release gate before approving copy.')
    expect(screen.getByRole('status')).toHaveTextContent('A planned date is already attached. Review the current release gate before approving copy.')
  })

  it('keeps final Instagram submission closed while canonical visual approval is pending', async () => {
    const current = { ...baseItem, platform: 'instagram', target_platforms: ['instagram'], status: 'approved',
      image_url: null, publishes: [{ id: 'synthetic-pending', platform: 'instagram', status: 'pending' }],
      rag_context: { source_packet_path: 'synthetic/source-packet', platform: 'instagram', approval_boundary: 'human gated' } }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({ ok: true,
      json: async () => String(input) === '/api/admin/social-content/social-1' ? { item: current } : { items: [], configs: [] },
    })))
    renderAtStep('submit')
    expect(await screen.findByText(/Submit requires Amina Visuals approval first/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /Approve & submit|Submit to Instagram/ })).not.toBeInTheDocument()
  })

  it.each(ACCELERATED_VISUAL_IDS)('shows approved visual, draft, and submit gates for the exact scheduled record %s', async id => {
    mocks.id = id
    const expected = ACCELERATED_ACTIVATION_ITEMS[id]
    const platform = expected.channel
    const item = { ...baseItem, id, platform, target_platforms: [platform], status: 'scheduled',
      scheduled_for: expected.scheduledFor, ...approvedMediaBinding(expected.assetCount),
      rag_context: { source_packet_path: 'docs/accelerated/reviewed-source-packet.md', calendar_item_id: expected.calendarId, platform, pass_to_human: true,
        platform_submission_gate: { status: 'approved', platforms: [platform] } },
      publishes: [{ id: 'pending-publish', content_id: id, platform, status: 'pending' }] }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({ ok: true,
      json: async () => String(input) === `/api/admin/social-content/${id}`
        ? { item, accelerated_visual_lifecycle: { content_id: id, content_updated_at: item.updated_at, approved: true } }
        : { items: [], configs: [], references: [] },
    } as Response)))

    renderAtStep('status')
    const rail = await screen.findByLabelText('Social content approval process')
    await waitFor(() => {
      for (const step of [3, 4, 5]) {
        expect(within(within(rail).getByRole('button', { name: new RegExp(`Approval step ${step}:`) })).getByText('Approved')).toBeInTheDocument()
      }
    })
    expect(within(within(rail).getByRole('button', { name: 'Approval step 3: Amina Visuals' })).getByText('Approved campaign visuals')).toBeInTheDocument()
    expect(screen.queryByText('Amina visual strategy not started')).not.toBeInTheDocument()
    expect(within(within(rail).getByRole('button', { name: 'Approval step 6: Status' })).queryByText('Approved')).not.toBeInTheDocument()
  })

  it.each([
    ['missing evidence', ACCELERATED_VISUAL_IDS[0], false, '2026-06-12T10:05:00.000Z'],
    ['stale row version', ACCELERATED_VISUAL_IDS[0], true, 'older-version'],
    ['excluded X', 'd0046271-92ba-4c7f-a009-197b44562f48', true, '2026-06-12T10:05:00.000Z'],
    ['unrelated record', 'unrelated-campaign-record', true, '2026-06-12T10:05:00.000Z'],
  ])('keeps %s outside the approved visual lifecycle', async (_case, id, approved, contentUpdatedAt) => {
    mocks.id = id
    const item = { ...baseItem, id, status: 'scheduled', scheduled_for: '2026-11-20T15:00:00.000Z',
      rag_context: { source: 'accelerated_campaign', pass_to_human: true },
      publishes: [{ id: 'pending-publish', content_id: id, platform: 'linkedin', status: 'pending' }] }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({ ok: true,
      json: async () => String(input) === `/api/admin/social-content/${id}`
        ? { item, accelerated_visual_lifecycle: { content_id: id, content_updated_at: contentUpdatedAt, approved } }
        : { items: [], configs: [], references: [] },
    } as Response)))

    renderAtStep('status')
    const rail = await screen.findByLabelText('Social content approval process')
    expect(within(within(rail).getByRole('button', { name: 'Approval step 3: Amina Visuals' })).queryByText('Approved')).not.toBeInTheDocument()
    expect(within(within(rail).getByRole('button', { name: 'Approval step 5: Submit' })).queryByText('Approved')).not.toBeInTheDocument()
  })

  it('uses verified receipt lineage instead of legacy production-asset blockers on the draft route', async () => {
    const item = receiptBackedDraftItem()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
      ok: true, json: async () => String(input).includes('/topic-backlog') ? { items: [] } : { item },
    } as Response)))
    renderAtStep('draft')
    expect(await screen.findByRole('heading', { name: 'Internal LinkedIn Handoff' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Create Internal LinkedIn Handoff' })).toBeEnabled()
    expect(screen.queryByText('Approve the visual assets section first.')).not.toBeInTheDocument()
    expect(screen.queryByText('Prepare the asset packet first.')).not.toBeInTheDocument()
    expect(screen.queryByText('Still needed')).not.toBeInTheDocument()
  })

  it('accepts the same candidate projection with a different JSON object key order', async () => {
    const item = receiptBackedDraftItem()
    const candidate = item.rag_context.mobile_decision_review.candidate_projection
    const candidateWithEvidence = {
      ...candidate,
      evidence: { source_receipt_id: 'source:approved', privacy_receipt_id: 'privacy:approved' },
    }
    item.rag_context.mobile_decision_review.candidate_projection = candidateWithEvidence
    item.rag_context.copy_review_candidate_projection = Object.fromEntries(
      [
        ['evidence', { privacy_receipt_id: 'privacy:approved', source_receipt_id: 'source:approved' }],
        ...Object.entries(candidate).reverse(),
      ],
    ) as typeof candidate
    expect(JSON.stringify(item.rag_context.mobile_decision_review.candidate_projection)).not.toBe(JSON.stringify(item.rag_context.copy_review_candidate_projection))
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
      ok: true, json: async () => String(input).includes('/topic-backlog') ? { items: [] } : { item },
    } as Response)))
    renderAtStep('draft')
    expect(await screen.findByRole('heading', { name: 'Internal LinkedIn Handoff' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Create Internal LinkedIn Handoff' })).toBeEnabled()
    expect(screen.queryByText('Still needed')).not.toBeInTheDocument()
  })

  it.each([
    ['missing privacy evidence', (item: ReturnType<typeof receiptBackedDraftItem>) => { delete item.rag_context.mobile_decision_review.receipts.privacy }, 'The exact immutable privacy decision receipt is missing, stale, or mismatched.'],
    ['privacy receipt', (item: ReturnType<typeof receiptBackedDraftItem>) => { item.rag_context.latest_internal_decision_receipt_id = 'wrong-receipt' }, 'The exact immutable privacy decision receipt is missing, stale, or mismatched.'],
    ['visual hash', (item: ReturnType<typeof receiptBackedDraftItem>) => { item.rag_context.approved_visual_sha256 = `sha256:${'0'.repeat(64)}` }, 'The approved visual receipt does not match the current asset and SHA-256.'],
  ])('blocks a receipt-backed handoff with mismatched %s', async (_name, mutate, expectedBlocker) => {
    const item = receiptBackedDraftItem()
    mutate(item)
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
      ok: true, json: async () => String(input).includes('/topic-backlog') ? { items: [] } : { item },
    } as Response)))
    renderAtStep('draft')
    expect(await screen.findByRole('heading', { name: 'Internal LinkedIn Handoff' })).toBeVisible()
    const blockers = screen.getByText('Still needed').parentElement as HTMLElement
    expect(within(blockers).getByText(`- ${expectedBlocker}`)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Create Internal LinkedIn Handoff' })).toBeDisabled()
    expect(screen.queryByText('Approve the visual assets section first.')).not.toBeInTheDocument()
  })

  it('shows the receipt-backed handoff lineage on the protected draft review route', async () => {
    const receiptItem = {
      ...baseItem,
      image_url: '/review-assets/social-content/dark-castle-linkedin.png',
      rag_context: {
        current_gate: 'platform_submission',
        latest_internal_decision_command: 'approve_privacy',
        latest_internal_decision_receipt_id: 'e935496a-e026-494a-9ab2-c9ae78d56060',
        linkedin_draft_handoff: {
          version: 'linkedin_draft_handoff_v2',
          created_at: '2026-11-01T01:00:00Z',
          source_content_updated_at: '2026-11-01T00:55:00Z',
          privacy_decision_receipt_id: 'e935496a-e026-494a-9ab2-c9ae78d56060',
          approved_visual_sha256: 'sha256:88f26176acb339f10373dc39637e91ca8235f5cc3075f39ff737b97672a86091',
          work_item: { id: 'work-1', status: 'ready_for_review' },
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      json: async () => String(input).includes('/topic-backlog') ? { items: [] } : { item: receiptItem },
    } as Response)))
    renderAtStep('draft')
    expect(await screen.findByText('LinkedIn Draft Handoff')).toBeVisible()
    expect(screen.getByText(/Privacy decision: e935496a-e026-494a-9ab2-c9ae78d56060/)).toBeVisible()
    expect(screen.getByText(/Approved visual: sha256:88f26176acb339f10373dc39637e91ca8235f5cc3075f39ff737b97672a86091/)).toBeVisible()
    expect(screen.getByText(/Canonical lineage: copy → visual review → asset packet → privacy/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'LinkedIn Handoff Recorded' })).toBeDisabled()
  })

  it('extends the existing context workflow with the outlier evidence scorecard', async () => {
    renderAtStep('context&outlierQa=ready')

    expect(await screen.findByRole('heading', { name: 'Outlier evidence scorecard' })).toBeVisible()
    expect(screen.getByText('outlier-evidence-calibration-v1')).toBeVisible()
    expect(screen.getByText(/Privacy-safe local QA fixture · ready/)).toBeVisible()
    expect(screen.getByRole('button', { name: /Product evidence/ })).toHaveTextContent(/\d+/)
  })

  it('shows JIT campaign packet provenance for non-pilot calendar records', async () => {
    const jitItem = {
      ...baseItem,
      status: 'draft' as const,
      rag_context: {
        source: 'human_qa_approved_jit_campaign_packet',
        approved_packet_path: 'artifacts/human-qa/next-week-campaign-batch-2026-10-17/index.html',
        source_lineage: [
          'https://example.com/dark-castle-proof',
          'https://example.com/current-product-activity',
        ],
        channel: 'linkedin',
        approval_boundary: 'Internal review only. No provider, upload, scheduling, publishing, or external send.',
        human_qa_status: 'approved',
        stable_campaign_identity: 'campaign:dark-castle:remember-the-decision:v1',
      },
    }
    mocks.search = 'step=context'
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      json: async () => String(input).includes('/topic-backlog') ? { items: [] } : { item: jitItem },
    } as Response)))

    render(<SocialContentDetailRoute />)

    const contextRegion = await screen.findByRole('region', { name: 'Recorded context and source basis' })
    expect(contextRegion).toBeVisible()
    expect(within(contextRegion).getByText('Context: Recorded')).toBeVisible()
    expect(screen.getByText(/Source packet: artifacts\/human-qa\/next-week-campaign-batch-2026-10-17\/index.html/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'https://example.com/dark-castle-proof' })).toHaveAttribute(
      'href',
      'https://example.com/dark-castle-proof',
    )
    expect(screen.getByRole('link', { name: 'https://example.com/current-product-activity' })).toHaveAttribute(
      'href',
      'https://example.com/current-product-activity',
    )
    expect(screen.getByText('Internal review only. No provider, upload, scheduling, publishing, or external send.')).toBeVisible()
  })

  it('keeps the canonical packet preparation action visible at the asset packet gate', async () => {
    const assetGateItem = {
      ...baseItem,
      rag_context: {
        ...baseItem.rag_context,
        current_gate: 'asset_packet',
        latest_internal_decision_receipt_id: 'receipt-copy-approved',
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/prepare-stage-review') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            canonical_href: '/admin/social-content/social-1?step=visuals&review=mobile&proposal=work-asset#social-asset-packet-gate',
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: assetGateItem }),
      } as Response
    }))

    renderAtStep('visuals&review=mobile')

    const prepare = await screen.findByTestId('prepare-stage-review')
    expect(prepare).toHaveTextContent('Prepare Decision Queue packet')
    expect(screen.getByRole('link', { name: /Decision Queue/ })).toHaveAttribute(
      'href',
      '/admin/agents/coordination?source_type=social_content_internal_review&source_id=social-1',
    )

    fireEvent.click(prepare)
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(
      '/admin/social-content/social-1?step=visuals&review=mobile&proposal=work-asset#social-asset-packet-gate',
    ))
  })

  it('renders a YouTube Shorts review packet with channel-native copy guidance and no LinkedIn preview', async () => {
    mocks.search = 'step=copy&qa_fixture=channel_native_video_v2'
    const youtubeItem = {
      ...baseItem,
      id: 'f966123f-05eb-48ec-a7c2-970afce642ef',
      platform: 'youtube' as const,
      target_platforms: ['youtube' as const],
      status: 'draft' as const,
      post_text: 'The bound spoken script.',
      voiceover_text: 'The bound spoken script.',
      youtube_title: null,
      youtube_description: null,
      rag_context: {
        source: 'human_qa_approved_artifact_video_packet',
        source_type: 'version_bound_provider_none_mp4',
        publish_gate: 'draft_only',
        workflow_state: 'human_review_required',
        input_version: 'sha256:e6fc9ae4',
        work_item_id: '24651a05-c8e5-4dd7-82fb-682e0223ee97',
        source_ids: ['docs/jev-shadow/README.md'],
        channel_packet_ids: ['work-item:jev'],
        traceability_summary: 'Every claim remains receipt-bound.',
        approved_title_options: [{ title: 'Jev: what the artifact makes visible' }],
        approved_description: {
          practical_value: 'A practical operator field guide.',
          why_artifact_matters: 'The evidence remains inspectable.',
        },
        approved_video_packet: {
          target: 'youtube_shorts',
          provider: 'none',
          video_path: 'artifacts/human-qa/artifact-video-review-2026-10-14/jev-provider-none-review.mp4',
          poster_path: 'artifacts/human-qa/artifact-video-review-2026-10-14/jev-customer-facing-poster.png',
          duration_seconds: 22,
          width: 1080,
          height: 1920,
          video_sha256: '191d1d99c00688aba025c13bfbace887c647e36cc67e47dcbaaa0902614ca92e',
        },
        receipts: {
          source: { status: 'passed', receipt_id: 'source:jev:approved' },
          privacy: { status: 'passed', receipt_id: 'privacy:jev:public-safe' },
        },
        claims: [{ claim_id: 'jev-boundary', text: 'A human owns the exception.', privacy_boundary: 'Use only the public-safe field guide.' }],
        side_effects: { provider_generation: false, upload: false, platform_draft: false, schedule: false, publish: false, external_send: false },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      json: async () => String(input).includes('/topic-backlog') ? { items: [] } : { item: youtubeItem },
    } as Response)))

    render(<SocialContentDetailRoute />)

    expect(await screen.findByLabelText('YouTube Shorts channel-native video review')).toBeVisible()
    expect(screen.getByText('Video Script')).toBeVisible()
    expect(screen.getByText(/YouTube Shorts review: confirm the full spoken script/i)).toBeVisible()
    expect(screen.getByLabelText('YouTube Shorts review video')).toHaveAttribute('poster', '/review-assets/social-content/jev-customer-facing-poster.png')
    expect(screen.getByLabelText('YouTube Shorts review video')).toHaveClass('aspect-[9/16]')
    expect(screen.queryByText('LinkedIn Preview')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('LinkedIn post preview')).not.toBeInTheDocument()
    expect(screen.queryByText('LinkedIn optimal: 150-300 words')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open canonical Decision Queue' })).toHaveAttribute('href', '/admin/agents/coordination?proposal=24651a05-c8e5-4dd7-82fb-682e0223ee97')
    expect(fetch).toHaveBeenCalledWith(
      '/api/admin/social-content/social-1?qa_fixture=channel_native_video_v2&video_package_state=ready&packaging_state=bound',
      expect.objectContaining({ cache: 'no-store' }),
    )
  })

  it('renders a review-only YouTube experiment record instead of LinkedIn preview guidance', async () => {
    mocks.id = '1f3cec8c-afcb-4551-90fa-b8d4f9dabe2f'
    mocks.search = 'step=copy&qa_fixture=channel_experiment_social_detail_v1&rev=test-commit'
    const experimentItem = channelExperimentSocialContentQaFixture(mocks.id)
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ item: experimentItem }) } as Response))
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    const review = await screen.findByRole('region', { name: `YouTube experiment review: ${experimentItem.youtube_title}` })
    expect(within(review).getByText(experimentItem.youtube_description!)).toBeVisible()
    expect(within(review).getByText('Opening hook')).toBeVisible()
    expect(within(review).getByText('Episode outline')).toBeVisible()
    expect(within(review).getByText('Thumbnail brief')).toBeVisible()
    expect(within(review).getByText('Evidence lineage')).toBeVisible()
    expect(within(review).getByText('Product-proof requirements')).toBeVisible()
    expect(within(review).getAllByText('Unscored').length).toBeGreaterThan(0)
    expect(screen.getByLabelText('YouTube experiment review state')).toHaveTextContent('Review onlyUnscored')
    expect(screen.queryByRole('region', { name: 'Copy review decision gate' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve Copy/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Reject/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Save Draft/i })).not.toBeInTheDocument()
    expect(screen.queryByText('Copy needs revision')).not.toBeInTheDocument()
    expect(screen.queryByText('Copy review')).not.toBeInTheDocument()
    expect(screen.queryByText('Write out known acronyms before approval')).not.toBeInTheDocument()
    expect(screen.queryByText('LinkedIn Preview')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('LinkedIn post preview')).not.toBeInTheDocument()
    expect(screen.queryByText('LinkedIn optimal: 150-300 words')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/social-content/1f3cec8c-afcb-4551-90fa-b8d4f9dabe2f?qa_fixture=channel_experiment_social_detail_v1',
      expect.objectContaining({ cache: 'no-store' }),
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('renders the repaired Jev description with its qualifying evidence and no LinkedIn preview', async () => {
    mocks.id = YOUTUBE_DESCRIPTION_COMPLETION_QA_ID
    mocks.search = 'step=copy&qa_fixture=youtube_description_completion_v1&rev=test-commit'
    const item = youtubeDescriptionCompletionQaFixture(mocks.id)
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ item }) } as Response))
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    const review = await screen.findByRole('region', { name: `YouTube campaign review: ${item.youtube_title}` })
    expect(within(review).getByText(/The model kept choosing\. The harness had to learn when to slow it down\./)).toBeVisible()
    expect(within(review).getByText('Evidence ready')).toBeVisible()
    expect(within(review).getByText(/3 qualifying sources; minimum 3; outlier threshold 65/)).toBeVisible()
    expect(within(review).getByText(/Proposed CTA:/).parentElement).toHaveTextContent('Where does your own agent workflow need a stronger harness?')
    expect(within(review).getByRole('link', { name: /What is Jev/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=voYpgIg0m0k')
    expect(screen.getByLabelText('YouTube campaign review state')).toHaveTextContent('Review onlyEvidence ready')
    expect(screen.queryByText('LinkedIn Preview')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve Copy/i })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/social-content/${YOUTUBE_DESCRIPTION_COMPLETION_QA_ID}?qa_fixture=youtube_description_completion_v1`,
      expect.objectContaining({ cache: 'no-store' }),
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('renders the persisted YouTube experiment path without fixture query or mutation controls', async () => {
    mocks.id = '1f3cec8c-afcb-4551-90fa-b8d4f9dabe2f'
    mocks.search = 'step=copy&rev=production-smoke'
    const experimentItem = channelExperimentSocialContentQaFixture(mocks.id)
    const packet = (experimentItem.rag_context as Record<string, unknown>).channel_experiment_review as Record<string, unknown>
    experimentItem.rag_context = {
      source: 'channel_experiment_review',
      research_packet_id: packet.packet_id,
      channel_experiment_variant_id: packet.variant_id,
      review_only: true,
      provider_actions_enabled: false,
      platform_draft_enabled: false,
      external_execution_enabled: false,
      publish_gate: 'draft_only',
    }
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({
      ok: true,
      json: async () => ({
        item: experimentItem,
        fixture: false,
        fixture_state: 'persisted_review_only_youtube_experiment',
      }),
    } as Response))
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    expect(await screen.findByRole('region', { name: `YouTube experiment review: ${experimentItem.youtube_title}` })).toBeVisible()
    expect(screen.getByText('Persisted channel-native YouTube experiment. Review only.')).toBeVisible()
    expect(screen.queryByLabelText('LinkedIn post preview')).not.toBeInTheDocument()
    expect(screen.queryByText('LinkedIn Preview')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Save Draft/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve Copy/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Reject/i })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/social-content/1f3cec8c-afcb-4551-90fa-b8d4f9dabe2f',
      expect.objectContaining({ cache: 'no-store' }),
    )
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true)
  })

  it.each([
    ['exact bound proposal', 'step=copy&review=mobile&proposal=52489ae5-27c7-4c05-94ac-d7f907bd88a6', true, false, false],
    ['no proposal', 'step=copy&review=mobile', false, false, false],
    ['mismatched proposal', 'step=copy&review=mobile&proposal=another-work-item', false, false, false],
    ['stale content version', 'step=copy&review=mobile&proposal=52489ae5-27c7-4c05-94ac-d7f907bd88a6', false, true, false],
    ['mismatched receipt version', 'step=copy&review=mobile&proposal=52489ae5-27c7-4c05-94ac-d7f907bd88a6', false, false, true],
  ] as const)('routes Dark Castle copy review with %s', async (_case, search, protectedPacket, staleVersion, staleReceipt) => {
    const contentId = 'c12378f2-36de-4bf7-8c5d-0ce754e727eb'
    const version = '2026-10-27T20:14:59.293829Z'
    const experiment = channelExperimentSocialContentQaFixture('1f3cec8c-afcb-4551-90fa-b8d4f9dabe2f')
    const { qa_fixture: _fixture, ...context } = experiment.rag_context as Record<string, unknown>
    const item = {
      ...experiment,
      id: contentId,
      updated_at: version,
      rag_context: {
        ...context,
        current_gate: 'copy_review',
        content_version: 'sha256:4b4126fe2388687c899530cdb9ee973e744d9e0ebfd2b6378ac6b3702000342a',
        mobile_decision_review: {
          version: 'social-content-decision-review/v1',
          approval_id: 'c97ba50a-3635-4c15-805b-ceef847ebd30',
          run_id: 'eba7bbbc-e873-4ab8-8bd3-bbc0c727be0a',
          work_item_id: '52489ae5-27c7-4c05-94ac-d7f907bd88a6',
          content_id: contentId,
          content_updated_at: staleVersion ? '2026-10-26T20:14:59.293829Z' : version,
          current_gate: 'copy_review',
          next_gate: 'visual_review',
          receipts: Object.fromEntries(['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'].map((key) => [key, {
            receipt_id: `${key}:dark-castle-copy-review`, status: 'approved', content_updated_at: staleReceipt && key === 'source' ? '2026-10-26T20:14:59.293829Z' : version,
          }])),
          candidate_projection: { approved_master_sha256: '2371cd46ad5bb583891d0f42a70e3d5cef1a57368757266b16e92fc31c311f36' },
        },
      },
    }
    mocks.id = contentId
    mocks.search = search
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({ ok: true, json: async () => ({ item }) } as Response))
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    if (protectedPacket) {
      const panel = await screen.findByRole('region', { name: 'Protected mobile Social Content decision' })
      expect(within(panel).getByText('One decision. One version. One immutable receipt.')).toBeVisible()
      expect(within(panel).getByRole('link', { name: 'Open Decision Queue' })).toHaveAttribute('href', '/admin/agents/coordination?proposal=52489ae5-27c7-4c05-94ac-d7f907bd88a6')
      expect(within(panel).getAllByText('ready')).toHaveLength(6)
      expect(screen.queryByTestId('channel-experiment-social-review')).not.toBeInTheDocument()
    } else {
      expect(await screen.findByTestId('channel-experiment-social-review')).toBeVisible()
      expect(screen.queryByRole('region', { name: 'Protected mobile Social Content decision' })).not.toBeInTheDocument()
    }
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true)
  })

  it('keeps the authorized LinkedIn control record on the ordinary Social Content review surface', async () => {
    mocks.id = '26a4a7c9-2325-4ef7-a2ee-a83a366d4146'
    mocks.search = 'step=copy&qa_fixture=channel_experiment_social_detail_v1&rev=test-commit'
    const linkedinItem = channelExperimentSocialContentQaFixture(mocks.id)
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ item: linkedinItem }) } as Response))
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    expect(await screen.findByLabelText('LinkedIn post preview')).toBeVisible()
    expect(screen.getByText('LinkedIn Preview')).toBeVisible()
    expect(screen.getByRole('region', { name: 'Copy review decision gate' })).toBeVisible()
    expect(screen.getByText('LinkedIn optimal: 150-300 words')).toBeVisible()
    expect(screen.getByText('Privacy-safe LinkedIn control fixture. Review only.')).toBeVisible()
    expect(screen.queryByTestId('channel-experiment-social-review')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/social-content/26a4a7c9-2325-4ef7-a2ee-a83a366d4146?qa_fixture=channel_experiment_social_detail_v1',
      expect.objectContaining({ cache: 'no-store' }),
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('adds traceability to the existing protected artifact review without creating a parallel decision surface', async () => {
    mocks.id = 'f966123f-05eb-48ec-a7c2-970afce642ef'
    mocks.search = 'step=copy&qa_fixture=channel_native_video_v2'
    const youtubeItem = channelNativeVideoQaFixture('f966123f-05eb-48ec-a7c2-970afce642ef', 'ready')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ item: youtubeItem }) } as Response)))

    render(<SocialContentDetailRoute />)

    expect(await screen.findByLabelText('YouTube Shorts channel-native video review')).toBeVisible()
    expect(screen.getByTestId('artifact-evidence-trace')).toBeVisible()
    expect(screen.getByRole('button', { name: /Trace evidence/i })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getAllByRole('link', { name: 'Open canonical Decision Queue' })).toHaveLength(1)
    const recipe = screen.getByRole('region', { name: 'HeyGen long-form production recipe' })
    expect(recipe).toHaveTextContent('Long-form master and channel derivatives')
    expect(recipe).toHaveTextContent('YouTube master · 10 min')
    expect(recipe).toHaveTextContent('2 derivatives · separate approval')
    expect(within(recipe).getByRole('alert')).toHaveTextContent(/account capability, duration, and credits must be verified/i)
    expect(within(recipe).getByRole('button', { name: 'Provider generation locked' })).toBeDisabled()
    expect(screen.queryByLabelText('Artifact trace list')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Trace evidence/i }))
    expect(screen.getByLabelText('Artifact trace list')).toBeVisible()
  })

  it('reconciles the stale Jev copy-review link to the persisted asset-packet gate and ready calendar preparation', async () => {
    mocks.id = 'f966123f-05eb-48ec-a7c2-970afce642ef'
    mocks.search = 'step=copy&review=mobile&qa_fixture=channel_native_video_v2&rev=review-commit'
    const youtubeItem = channelNativeVideoQaFixture('f966123f-05eb-48ec-a7c2-970afce642ef', 'ready')
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ item: youtubeItem }) } as Response))
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    const currentReview = await screen.findByLabelText('Current review action')
    expect(within(currentReview).getByText('Asset packet review')).toBeVisible()
    expect(within(currentReview).getByText('In review')).toBeVisible()
    expect(within(currentReview).getByRole('link', { name: 'Open current decision' })).toHaveAttribute(
      'href',
      expect.stringContaining('#social-asset-packet-gate'),
    )

    const process = screen.getByLabelText('Social content approval process')
    expect(within(process).getByRole('button', { name: 'Approval step 2: Copy' })).toHaveTextContent('Approved')
    const visualStep = within(process).getByRole('button', { name: 'Approval step 3: Amina Visuals' })
    expect(visualStep).toHaveAttribute('aria-current', 'step')
    expect(visualStep).toHaveTextContent('Asset packet current gate')
    expect(visualStep).toHaveTextContent('In review')

    const assetPacketGate = screen.getByLabelText('Jev asset packet current gate')
    expect(document.querySelectorAll('#social-asset-packet-gate')).toHaveLength(1)
    expect(assetPacketGate).toHaveTextContent('Social Content: approved')
    expect(assetPacketGate).toHaveTextContent('Calendar preparation: ready')
    expect(assetPacketGate).toHaveTextContent('Current gate: asset packet · evidence ready')
    expect(assetPacketGate).toHaveTextContent('current scored evidence for internal review')

    const packaging = screen.getByLabelText('YouTube Shorts packaging evidence')
    expect(within(packaging).getAllByText('AI Scored It. Who Makes the Call?')[0]).toBeVisible()
    expect(within(packaging).getAllByText('WHEN SHOULD AI STOP?')[0]).toBeVisible()
    expect(within(packaging).getByAltText(/YouTube Shorts bound thumbnail/i)).toHaveAttribute('src', expect.stringContaining('jev-youtube-short-thumbnail-v5.png'))
    expect(within(packaging).getByRole('status')).toHaveTextContent('Asset-package evidence ready')

    const channelReview = screen.getByLabelText('YouTube Shorts channel-native video review')
    for (const action of ['Provider generation', 'Provider upload', 'Platform draft', 'Scheduling', 'Publishing', 'External send']) {
      expect(within(channelReview).getByRole('button', { name: `${action}: disabled` })).toBeDisabled()
    }
    expect(screen.queryByRole('region', { name: 'Copy review decision gate' })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/social-content/f966123f-05eb-48ec-a7c2-970afce642ef?qa_fixture=channel_native_video_v2&video_package_state=ready&packaging_state=bound',
      expect.objectContaining({ cache: 'no-store' }),
    )
  })

  it('fails the Jev asset-package review closed when the actual thumbnail binding is absent', async () => {
    mocks.id = 'f966123f-05eb-48ec-a7c2-970afce642ef'
    mocks.search = 'step=visuals&review=mobile&qa_fixture=channel_native_video_v2&packaging_state=missing_thumbnail'
    const youtubeItem = channelNativeVideoQaFixture('f966123f-05eb-48ec-a7c2-970afce642ef', 'ready', 'missing_thumbnail')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ item: youtubeItem }) } as Response)))

    render(<SocialContentDetailRoute />)

    const gate = await screen.findByLabelText('Jev asset packet current gate')
    expect(gate).toHaveTextContent('Current gate: asset packet · blocked')
    const packaging = screen.getByLabelText('YouTube Shorts packaging evidence')
    expect(within(packaging).getByRole('status')).toHaveTextContent('Asset package blocked')
    expect(within(packaging).getByRole('img', { name: 'YouTube Shorts thumbnail missing' })).toBeVisible()
    expect(within(packaging).getByRole('alert')).toHaveTextContent('Thumbnail evidence is missing its actual bound review asset.')
    expect(within(packaging).getByRole('alert')).toHaveTextContent('A brief or poster alone is not sufficient.')
  })

  it('fails the artifact evidence gate with an actionable music-rights recovery reason', async () => {
    mocks.id = 'f966123f-05eb-48ec-a7c2-970afce642ef'
    mocks.search = 'step=copy&qa_fixture=channel_native_video_v2&video_package_state=blocked'
    const youtubeItem = channelNativeVideoQaFixture('f966123f-05eb-48ec-a7c2-970afce642ef', 'blocked')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ item: youtubeItem }) } as Response)))

    render(<SocialContentDetailRoute />)

    const trace = await screen.findByTestId('artifact-evidence-trace')
    const alert = within(trace).getByText('Evidence gate blocked').closest('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert).toHaveTextContent(/Music bed is customer-facing but lacks a passing rights\/privacy receipt/i)
  })

  it('renders a synthetic source-coverage fixture as evidence-only with no publishable affordances', async () => {
    const fixtureItem = topicSourceCoverageQaFixture('ready')
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      json: async () => String(input).includes('/topic-backlog') ? { items: [] } : { item: fixtureItem },
    } as Response)))

    renderAtStep('copy')

    expect(await screen.findByText('Synthetic QA fixture')).toBeVisible()
    expect(screen.getByText('Preview-only · Read-only')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Topic source coverage report' })).toBeVisible()
    expect(screen.getByText(/contains no editable post, approval control, provider action, upload, schedule, publishing control, or external execution path/i)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Back to Social Content' })).toHaveAttribute('href', '/admin/social-content')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('LinkedIn post preview')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Post Text')).not.toBeInTheDocument()
    expect(screen.queryByText('Where & When')).not.toBeInTheDocument()
    expect(screen.queryByText('Publish Status')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Social content approval process')).not.toBeInTheDocument()
  })

  it('renders the deployed topic coverage fixture from its draft-local packet without the live backlog', async () => {
    mocks.id = 'topic-source-coverage-qa'
    const fixtureItem = topicSourceCoverageQaFixture('ready')
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      json: async () => String(input) === '/api/admin/social-content/topic-source-coverage-qa'
        ? { fixture: true, fixture_state: 'ready', item: fixtureItem }
        : { items: [], configs: [], references: [] },
    } as Response))
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('copy')

    expect(await screen.findByRole('heading', { name: 'Coverage ready' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Source collections' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Product coverage' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Source receipts' })).toBeVisible()
    expect(screen.getByText('Review-only backlog candidates')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Actionable blockers and recovery' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Dark Castle Chess' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Accelerated' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Agentified' })).toBeVisible()
    expect(screen.getByText('publications:agentified')).toBeVisible()
    expect(screen.getByText('No selection action')).toBeVisible()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/topic-backlog'))).toBe(false)
  })

  it('renders the approved provider-none candidate and records the current receipt without external calls', async () => {
    const readyItem = deterministicVisualBindingQaFixture('ready')
    const currentItem = deterministicVisualBindingQaFixture('current')
    mocks.id = readyItem.id
    mocks.search = 'step=visuals&qa_state=ready'
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/render-deterministic-visual') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            fixture: true,
            idempotent: false,
            message: 'Synthetic deterministic review asset rendered',
            item: currentItem,
            render: currentItem.deterministic_visual_render,
          }),
        } as Response
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            fixture: true,
            persisted: false,
            item: {
              ...currentItem,
              rag_context: {
                ...currentItem.rag_context,
                section_gate_reviews: body.rag_context.section_gate_reviews,
              },
            },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ fixture: true, fixture_state: 'ready', item: readyItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    expect(await screen.findAllByText('Ready to render')).toHaveLength(2)
    expect(screen.getByText('Provider none')).toBeVisible()
    expect(screen.getByText('proof stacking')).toBeVisible()
    expect(screen.getByText(/Editorial and persuasion structure already applied/i)).toBeVisible()
    expect(screen.getByText(/2 deterministic templates currently available/i)).toBeVisible()
    expect(screen.getByText(/1 render-enabled/i)).toBeVisible()
    const effectiveInputs = screen.getByLabelText('Effective deterministic visual inputs')
    expect(effectiveInputs).not.toHaveAttribute('open')
    fireEvent.click(within(effectiveInputs).getByText(/Effective persisted inputs/))
    expect(within(effectiveInputs).getAllByText('architecture').length).toBeGreaterThanOrEqual(2)
    expect(within(effectiveInputs).getByText(/Effective persisted inputs/)).toBeVisible()
    expect(within(effectiveInputs).getAllByText(/Constraint/).length).toBeGreaterThanOrEqual(2)
    expect(within(effectiveInputs).getByText('provider_none_structured_html_svg')).toBeVisible()
    expect(within(effectiveInputs).getByText(/constraint_decision_result/)).toBeVisible()
    expect(within(effectiveInputs).getByText('1.91:1')).toBeVisible()
    expect(within(effectiveInputs).getByText(/Every Friday/)).toBeVisible()
    expect(within(effectiveInputs).getByText(/Saved deterministic candidate/)).toBeVisible()
    expect(screen.queryByRole('textbox', { name: /image prompt/i })).not.toBeInTheDocument()
    expect(screen.getByText(/stored, collapsed, and excluded from this render/i)).toBeVisible()
    const rationale = screen.getByLabelText('Why this image will look this way')
    expect(rationale).not.toHaveAttribute('open')
    fireEvent.click(within(rationale).getByText('Why this image will look this way'))
    expect(rationale).toHaveAttribute('open')
    expect(screen.getByText(/Gemini, HeyGen, n8n media, platform drafts, scheduling, publishing, and external sends stay off/i)).toBeVisible()
    const workflowSteps = Array.from(document.querySelectorAll('[data-visual-workflow-step]'))
    expect(workflowSteps.map((element) => element.getAttribute('data-visual-workflow-step'))).toEqual([
      'configure',
      'generate',
      'decide',
    ])
    const mediaPackage = screen.getByText('Next: media package').closest('details')
    expect(mediaPackage).not.toHaveAttribute('open')
    const renderButton = screen.getByRole('button', { name: 'Render review visual' })
    expect(renderButton).toBeEnabled()
    fireEvent.click(renderButton)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/render-deterministic-visual'),
        expect.objectContaining({ method: 'POST' }),
      )
    })
    const renderCall = fetchMock.mock.calls.find(([input]) => String(input).includes('/render-deterministic-visual'))
    const renderBody = JSON.parse(String(renderCall?.[1]?.body))
    expect(renderBody).toMatchObject({
      expected_copy_version: readyItem.deterministic_visual_render?.copy_version,
      expected_candidate_id: readyItem.deterministic_visual_render?.candidate_id,
      expected_candidate_hash: readyItem.deterministic_visual_render?.candidate_hash,
      expected_visual_type: readyItem.deterministic_visual_render?.visual_type,
      expected_recipe_version: readyItem.deterministic_visual_render?.inputs.recipe_version,
      qa_state: 'ready',
      qa_visual_recipe: {
        template: 'constraint_decision_result',
        visual_type: 'architecture',
        aspect_ratio: '1.91:1',
      },
    })
    expect(JSON.stringify(renderBody)).not.toMatch(/image_prompt|provider art direction|Create a framework visual/i)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Render again' })).toBeEnabled()
    })
    expect(screen.getByRole('button', { name: 'Change recipe' })).toBeEnabled()
    expect(screen.getAllByText('Current asset').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText(/provider none · external call false/i)).toBeVisible()
    expect((await screen.findAllByAltText('Deterministic AmaduTown review asset')).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Show source trace' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('region', { name: 'Visual source trace' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Trace Headline' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Show source trace' }))
    expect(screen.getByRole('button', { name: 'Hide source trace' })).toHaveAttribute('aria-pressed', 'true')
    const traceRegion = screen.getByRole('region', { name: 'Visual source trace' })
    expect(traceRegion).toBeVisible()
    const headlineIndex = (currentItem.deterministic_visual_render?.inputs.field_lineage.findIndex((entry) => entry.id === 'headline') ?? -1) + 1
    expect(within(screen.getByRole('button', { name: 'Trace Headline' })).getByText(String(headlineIndex))).toBeVisible()
    expect(within(traceRegion).getByRole('button', { name: new RegExp(`${headlineIndex}\\. Headline`) })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Trace Headline' }))
    expect(screen.getByRole('link', { name: 'Open exact evidence packet' })).toHaveAttribute(
      'href',
      `/admin/agents/content-intelligence?section=research&packet=${DETERMINISTIC_VISUAL_QA_SOURCE_PACKET_ID}`,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Hide source trace' }))
    expect(screen.queryByRole('region', { name: 'Visual source trace' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Trace Headline' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([input]) => /generate-image|gemini|heygen|n8n/i.test(String(input)))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /Approve Visuals/i }))
    await waitFor(() => expect(screen.getAllByText('Visual assets: Approved').length).toBeGreaterThan(0))
    const decisionCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(String(decisionCall?.[1]?.body))).toMatchObject({
      qa_state: 'current',
      qa_visual_recipe: {
        template: 'constraint_decision_result',
        visual_type: 'architecture',
        aspect_ratio: '1.91:1',
      },
      rag_context: {
        section_gate_reviews: {
          visual_assets: { status: 'approved' },
        },
      },
    })
  })

  it('keeps an already-current deterministic review asset explicit and idempotent', async () => {
    const currentItem = deterministicVisualBindingQaFixture('current')
    mocks.id = currentItem.id
    mocks.search = 'step=visuals&qa_state=current'
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ fixture: true, fixture_state: 'current', item: currentItem }),
    })))

    render(<SocialContentDetailRoute />)

    expect(await screen.findByText('This asset matches the approved copy, saved recipe, and current candidate.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Render again' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Change recipe' })).toBeEnabled()
    expect(screen.getAllByText('Current asset').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText(/already-current result remains idempotent/i)).toBeVisible()
    expect(screen.getByText(/provider none · external call false/i)).toBeVisible()

    fireEvent.change(screen.getByLabelText(/Aspect ratio · editable/i), { target: { value: '4:5' } })
    expect(screen.getAllByText('Changes not saved').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole('button', { name: 'Save changes and rebuild candidate' })).toBeEnabled()
    expect(screen.getByText(/Stale asset · visible for comparison/i)).toBeVisible()
    expect(screen.getByRole('button', { name: /Approve Visuals/i })).toBeDisabled()
  })

  it('projects a persisted current provider-none approval consistently across reloads', async () => {
    const approvedItem = deterministicVisualBindingQaFixture('approved')
    mocks.id = approvedItem.id
    mocks.search = 'step=visuals&qa_state=approved'
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ fixture: true, fixture_state: 'approved', item: approvedItem }),
    }))
    vi.stubGlobal('fetch', fetchMock)

    const assertApprovedProjection = async () => {
      const currentReview = await screen.findByLabelText('Current review action')
      expect(within(currentReview).getByText('Visual asset approved')).toBeVisible()
      expect(within(currentReview).getByText('Approved')).toBeVisible()
      expect(within(currentReview).getByText(/current visual is approved.*media package gate/i)).toBeInTheDocument()

      const visualStep = screen.getByRole('button', { name: 'Approval step 3: Amina Visuals' })
      expect(within(visualStep).getByText('Current visual approved')).toBeVisible()
      expect(within(visualStep).getByText('Approved')).toBeVisible()
      expect(screen.getAllByText('Visual assets: Approved').length).toBeGreaterThan(0)
      expect(screen.getByText(/provider-none-[a-f0-9]+.*provider none.*external call false/i)).toBeVisible()
      expect(screen.getAllByAltText('Deterministic AmaduTown review asset').length).toBeGreaterThan(0)
    }

    const firstRender = render(<SocialContentDetailRoute />)
    await assertApprovedProjection()
    firstRender.unmount()

    render(<SocialContentDetailRoute />)
    await assertApprovedProjection()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['ready', 'Pending'],
    ['stale', 'Pending'],
  ] as const)('does not project %s deterministic assets as approved even with a stale visual decision', async (state, expectedState) => {
    const item = deterministicVisualBindingQaFixture(state)
    item.rag_context = {
      ...item.rag_context,
      section_gate_reviews: {
        visual_assets: {
          status: 'approved',
          decided_at: '2026-10-11T12:05:00.000Z',
        },
      },
    }
    mocks.id = item.id
    mocks.search = `step=visuals&qa_state=${state}`
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ fixture: true, fixture_state: state, item }),
    })))

    render(<SocialContentDetailRoute />)

    const currentReview = await screen.findByLabelText('Current review action')
    expect(within(currentReview).getByText(expectedState)).toBeVisible()
    expect(within(currentReview).queryByText('Visual asset approved')).not.toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: 'Approval step 3: Amina Visuals' })).queryByText('Approved')).not.toBeInTheDocument()
  })

  it('revokes the approved summary for rejected or dirty current visuals', async () => {
    const rejectedItem = deterministicVisualBindingQaFixture('current')
    rejectedItem.rag_context = {
      ...rejectedItem.rag_context,
      section_gate_reviews: {
        visual_assets: {
          status: 'rejected',
          decided_at: '2026-10-11T12:05:00.000Z',
          note: 'Revise the decision label.',
          repair_status: 'requested',
        },
      },
    }
    mocks.id = rejectedItem.id
    mocks.search = 'step=visuals&qa_state=current'
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ fixture: true, fixture_state: 'current', item: rejectedItem }),
    })))

    const rejectedRender = render(<SocialContentDetailRoute />)
    const rejectedReview = await screen.findByLabelText('Current review action')
    expect(within(rejectedReview).getByText('Blocked')).toBeVisible()
    expect(within(rejectedReview).queryByText('Visual asset approved')).not.toBeInTheDocument()
    rejectedRender.unmount()

    const approvedItem = deterministicVisualBindingQaFixture('approved')
    mocks.search = 'step=visuals&qa_state=approved'
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ fixture: true, fixture_state: 'approved', item: approvedItem }),
    })))
    render(<SocialContentDetailRoute />)
    expect(await screen.findAllByText('Visual asset approved')).toHaveLength(2)
    fireEvent.change(screen.getByLabelText(/Aspect ratio · editable/i), { target: { value: '4:5' } })

    const dirtyReview = screen.getByLabelText('Current review action')
    expect(within(dirtyReview).getByText('Pending')).toBeVisible()
    expect(within(dirtyReview).queryByText('Visual asset approved')).not.toBeInTheDocument()
    expect(screen.getAllByText('Changes not saved').length).toBeGreaterThanOrEqual(2)
  })

  it('routes a persisted stale asset directly to the updated render action', async () => {
    const staleItem = deterministicVisualBindingQaFixture('stale')
    mocks.id = staleItem.id
    mocks.search = 'step=visuals&qa_state=stale'
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ fixture: true, fixture_state: 'stale', item: staleItem }),
    })))

    render(<SocialContentDetailRoute />)

    expect(await screen.findAllByText('Rendered asset stale')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Render updated visual' })).toBeEnabled()
    expect(screen.getByText(/Stale asset · visible for comparison/i)).toBeVisible()
    expect(screen.getByRole('button', { name: /Approve Visuals/i })).toBeDisabled()
  })

  it('requires a persisted exact recipe before rendering and fails closed for unsupported template combinations', async () => {
    const realItem = structuredClone(deterministicVisualBindingQaFixture('ready'))
    realItem.id = 'visual-config-real'
    const realRagContext = structuredClone(realItem.rag_context ?? {}) as Record<string, unknown>
    delete realRagContext.qa_fixture
    realItem.rag_context = realRagContext
    realItem.deterministic_visual_render = projectDeterministicVisualRender({
      item: realItem,
      copyVersion: socialCopyVersion(realItem),
      storageAvailable: true,
    })
    mocks.id = realItem.id
    mocks.search = 'step=visuals'

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        const recipePatch = buildDeterministicVisualRecipePatch({ item: realItem, selection: body.visual_recipe })
        const savedItem = {
          ...realItem,
          ...recipePatch,
          rag_context: {
            ...realItem.rag_context,
            ...recipePatch.rag_context,
          },
          image_url: null,
          updated_at: '2026-10-10T20:06:00.000Z',
        }
        savedItem.deterministic_visual_render = projectDeterministicVisualRender({
          item: savedItem,
          copyVersion: socialCopyVersion(savedItem),
          storageAvailable: true,
        })
        return { ok: true, json: async () => ({ item: savedItem }) } as Response
      }
      return { ok: true, json: async () => ({ item: realItem }) } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    const renderButton = await screen.findByRole('button', { name: 'Render review visual' })
    expect(renderButton).toBeEnabled()
    fireEvent.change(screen.getByLabelText(/Visual template · editable/i), { target: { value: 'practitioner_signal_card' } })

    expect(renderButton).toBeDisabled()
    expect(screen.getAllByText(/does not have an enabled deterministic renderer/i)).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Save changes and rebuild candidate' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Approve Visuals/i })).toBeDisabled()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/render-deterministic-visual'))).toBe(false)

    fireEvent.change(screen.getByLabelText(/Visual template · editable/i), { target: { value: 'constraint_decision_result' } })
    fireEvent.change(screen.getByLabelText(/Aspect ratio · editable/i), { target: { value: '4:5' } })

    expect(screen.getAllByText('Changes not saved').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole('button', { name: 'Save changes and rebuild candidate' })).toBeEnabled()
    expect(screen.getByRole('button', { name: /Approve Visuals/i })).toBeDisabled()
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('/render-deterministic-visual'))).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Save changes and rebuild candidate' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true))
    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(JSON.parse(String(putCall?.[1]?.body))).toEqual({
      expected_copy_version: realItem.deterministic_visual_render?.copy_version,
      visual_recipe: {
        template: 'constraint_decision_result',
        visual_type: 'architecture',
        aspect_ratio: '4:5',
      },
    })
    expect(await screen.findAllByText('Candidate rebuilt')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Render updated visual' })).toBeEnabled()
  })

  it('inherits the system-light theme without leaking dark review-panel chrome', async () => {
    const readyItem = deterministicVisualBindingQaFixture('ready')
    mocks.id = readyItem.id
    mocks.search = 'step=visuals&qa=deterministic-visual-binding&qa_state=ready'
    document.documentElement.classList.remove('dark')
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ fixture: true, fixture_state: 'ready', item: readyItem }),
    })))

    render(<SocialContentDetailRoute />)

    const detail = await screen.findByTestId('social-content-detail')
    expect(detail).toHaveClass('bg-background', 'text-foreground')
    expect(detail).not.toHaveClass('dark')

    const surfaces = Array.from(detail.querySelectorAll<HTMLElement>('[data-theme-surface]'))
    expect(surfaces.map((surface) => surface.dataset.themeSurface)).toEqual(expect.arrayContaining([
      'sticky-header',
      'campaign-copy-review',
      'approval-process',
      'approval-details',
      'visual-assets',
      'visual-production',
      'render-status',
      'voiceover',
      'campaign-video-review',
      'linkedin-preview-chrome',
    ]))
    for (const surface of surfaces) {
      expect(surface.className).not.toMatch(/(?:^|\s)(?:bg|border|text)-gray-(?:7|8|9)\d{2}(?:\/\d+)?(?:\s|$)/)
    }

    const previewCanvas = within(detail).getByLabelText('LinkedIn post preview')
    expect(previewCanvas).toHaveAttribute('data-media-canvas', 'linkedin-post-preview')
    expect(within(detail).getByText('Follows Portfolio theme')).toBeVisible()
    expect(previewCanvas).toHaveClass('bg-background', 'text-foreground', 'border-border')
    expect(previewCanvas.className).not.toMatch(/bg-gray-950|text-gray-100/)
  })

  it.each([
    'missing_candidate',
    'architecture_mismatch',
    'storage_unavailable',
  ] as const)('shows the %s recovery state without enabling a provider fallback', async (qaState) => {
    const blockedItem = deterministicVisualBindingQaFixture(qaState)
    mocks.id = blockedItem.id
    mocks.search = `step=visuals&qa_state=${qaState}`
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ fixture: true, fixture_state: qaState, item: blockedItem }),
    })))

    render(<SocialContentDetailRoute />)

    expect(await screen.findByText(blockedItem.deterministic_visual_render?.recovery_action ?? '')).toBeVisible()
    expect(screen.getAllByText('Render blocked').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole('button', { name: 'Render unavailable' })).toBeDisabled()
    expect(screen.getByText('Provider none')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Gemini|HeyGen|n8n/i })).not.toBeInTheDocument()
  })

  it('renders LinkedIn campaign review for the linked canonical Instagram/Reels item', async () => {
    const item = { ...baseItem, platform: 'instagram', target_platforms: ['instagram'], rag_context: { source: 'social_content_calendar_authorization', calendar_item_id: 'cd314ba5-f2d5-4e7f-9439-0475475c7fa9' } }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({
      ok: true,
      json: async () => String(input).endsWith('/review-handoff') ? { preview: { packet_version: 'validated-linked-linkedin-packet' } } : { item },
    } as Response)))
    renderAtStep('copy')
    expect(await screen.findByRole('region', { name: 'Campaign and video review' })).toBeVisible()
    expect(screen.getByText('Compare approved campaign copy')).toBeEnabled()
  })

  it('keeps canonical copy approval fail closed when the bound campaign JIT receipt is stale', async () => {
    const staleJitItem = {
      ...baseItem,
      id: '9817a689-0565-48ed-8c97-c2db40c1ec45',
      status: 'draft',
      reviewed_by: null,
      image_url: '/review-assets/social-content/campaign-review/dark-castle-linkedin-remember-why.png',
    }
    mocks.id = staleJitItem.id
    mocks.search = 'step=copy'
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) return { ok: true, json: async () => ({ items: [] }) } as Response
      if (url.includes('/config')) return { ok: true, json: async () => ({ configs: [] }) } as Response
      if (url.includes('?status=all')) return { ok: true, json: async () => ({ items: [staleJitItem] }) } as Response
      return { ok: true, json: async () => ({ item: staleJitItem }) } as Response
    }))

    render(<SocialContentDetailRoute />)

    expect(await screen.findByRole('status')).toHaveTextContent('JIT refresh required before a current content decision')
    expect(screen.getByRole('button', { name: /Approve Copy/ })).toBeDisabled()
    expect(screen.getAllByText('Refresh the expired JIT evidence and bind it to this copy version before approval')
      .some((message) => !message.closest('details'))).toBe(true)
    expect(screen.getByRole('button', { name: /^Reject$/i })).toBeEnabled()
  })

  it('allows canonical copy review when the matching campaign JIT receipt is current', async () => {
    const currentJitItem = {
      ...baseItem,
      id: '9817a689-0565-48ed-8c97-c2db40c1ec45',
      status: 'draft',
      reviewed_by: null,
      image_url: '/review-assets/social-content/campaign-review/dark-castle-linkedin-remember-why.png',
      rag_context: {
        ...(baseItem.rag_context ?? {}),
        content_version: 'sha256:b4442c963c109c06c2983253917aca64b7e3a9bbbeccb0ffcdbe40c4f449515a',
        jit_observed_at: '2026-10-25T10:22:00.000Z',
        jit_expires_at: '2099-10-27T10:22:00.000Z',
        jit_refresh_receipt_id: 'review-prep:dark-castle-linkedin:b4442c963c109c06',
        human_qa_status: 'pending_current_binding',
        visual_sha256: 'sha256:88f26176acb339f10373dc39637e91ca8235f5cc3075f39ff737b97672a86091',
        image_url: '/review-assets/social-content/campaign-review/dark-castle-linkedin-remember-why.png',
      },
    }
    mocks.id = currentJitItem.id
    mocks.search = 'step=copy'
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) return { ok: true, json: async () => ({ items: [] }) } as Response
      if (url.includes('/config')) return { ok: true, json: async () => ({ configs: [] }) } as Response
      if (url.includes('?status=all')) return { ok: true, json: async () => ({ items: [currentJitItem] }) } as Response
      return { ok: true, json: async () => ({ item: currentJitItem }) } as Response
    }))

    render(<SocialContentDetailRoute />)

    expect(await screen.findByRole('status')).toHaveTextContent('Current JIT receipt bound')
    expect(screen.getByRole('button', { name: /Approve Copy/ })).toBeEnabled()
    expect(screen.queryByText('Refresh the expired JIT evidence and bind it to this copy version before approval')).not.toBeInTheDocument()
  })

  it('gives only post and voiceover script editors a content-aware responsive canvas', async () => {
    const view = renderAtStep('copy')

    const postEditor = await screen.findByLabelText('Post Text')
    expect(postEditor).toHaveAttribute('data-social-script-editor', 'post-text')
    expect(postEditor).toHaveAttribute('rows', '6')
    expect(postEditor).toHaveClass('min-h-36', 'max-h-80', 'resize-y', 'overflow-y-hidden', 'sm:max-h-96', 'lg:max-h-[32rem]')

    mocks.search = 'step=visuals'
    view.rerender(<SocialContentDetailRoute />)
    const voiceoverEditor = await screen.findByLabelText('Voiceover Script')
    expect(voiceoverEditor).toHaveAttribute('data-social-script-editor', 'voiceover-script')
    expect(voiceoverEditor).toHaveAttribute('rows', '6')
    expect(voiceoverEditor).toHaveClass('min-h-36', 'max-h-80', 'resize-y', 'overflow-y-hidden', 'sm:max-h-96', 'lg:max-h-[32rem]')

    const imagePrompt = screen.getByLabelText('Legacy/provider image prompt')
    expect(imagePrompt).not.toHaveAttribute('data-social-script-editor')
    expect(imagePrompt).not.toHaveClass('min-h-36', 'max-h-80', 'sm:max-h-96', 'lg:max-h-[32rem]')
  })

  it('shows a compact mobile loading state while the selected detail is hydrating', () => {
    mocks.search = 'returnTo=%2Fadmin%2Fsocial-content&step=submit'
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))

    render(<SocialContentDetailRoute />)

    expect(screen.getByLabelText('Social content detail mobile workflow summary')).toBeInTheDocument()
    expect(screen.getByText('Loading')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Loading selected approval step' })).toHaveAttribute(
      'href',
      '/admin/social-content/social-1?returnTo=%2Fadmin%2Fsocial-content&step=submit',
    )
    expect(screen.getByLabelText('Social content detail loading')).toBeInTheDocument()
  })

  it('preserves the selected step in the sticky current-action deep link', async () => {
    mocks.search = 'returnTo=%2Fadmin%2Fsocial-content&step=submit'

    render(<SocialContentDetailRoute />)

    expect(await screen.findByLabelText('Current review action')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open current decision' })).toHaveAttribute(
      'href',
      '/admin/social-content/social-1?returnTo=%2Fadmin%2Fsocial-content&step=submit#social-platform-submission-gate',
    )
    expect(document.getElementById('social-platform-submission-gate')).not.toBeNull()
    const scroll = vi.fn()
    const gate = document.getElementById('social-platform-submission-gate')!
    gate.scrollIntoView = scroll
    fireEvent.click(screen.getByRole('link', { name: 'Open current decision' }))
    expect(gate).toHaveFocus()
    expect(scroll).toHaveBeenCalledWith({ block: 'start' })
  })

  it('marks the sticky lifecycle badge for theme-aware contrast styling', async () => {
    renderAtStep('visuals')

    const badge = await screen.findByText('Approved', { selector: '[data-content-status="approved"]' })
    expect(badge).toHaveAttribute('data-contrast-audit', 'content-status-badge')
    expect(badge).toHaveClass('content-status-badge', 'font-semibold')
  })

  it('shows one-tap internal decisions for a receipt-complete version-bound packet', async () => {
    const version = baseItem.updated_at
    const evidenceReceipt = (key: string) => ({
      receipt_id: `${key}-receipt-1`,
      status: 'approved',
      content_updated_at: version,
    })
    const mobileItem = {
      ...baseItem,
      status: 'draft',
      reviewed_by: null,
      rag_context: {
        ...baseItem.rag_context,
        mobile_decision_review: {
          version: 'social-content-decision-review/v1',
          approval_id: 'approval-1',
          run_id: 'run-1',
          work_item_id: 'work-1',
          content_id: 'social-1',
          content_updated_at: version,
          current_gate: 'copy_review',
          next_gate: 'visual_review',
          receipts: {
            source: evidenceReceipt('source'),
            voice: evidenceReceipt('voice'),
            framework: evidenceReceipt('framework'),
            privacy: evidenceReceipt('privacy'),
            visual: evidenceReceipt('visual'),
            challenger: evidenceReceipt('challenger'),
          },
          candidate_projection: { headline: 'Read-only candidate' },
        },
      },
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/decision') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            decision: 'hold',
            next_internal_gate: 'copy_review',
            external_execution: false,
            item: mobileItem,
          }),
        } as Response
      }
      if (url.includes('/topic-backlog')) return { ok: true, json: async () => ({ items: [] }) } as Response
      if (url.includes('/config')) return { ok: true, json: async () => ({ configs: [] }) } as Response
      if (url.includes('?status=all')) return { ok: true, json: async () => ({ items: [mobileItem] }) } as Response
      return { ok: true, json: async () => ({ item: mobileItem }) } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    mocks.search = 'step=copy&review=mobile'
    const ordinaryDetail = render(<SocialContentDetailRoute />)
    expect(await screen.findByLabelText('Copy review decision gate')).toBeInTheDocument()
    expect(screen.queryByLabelText('Protected mobile Social Content decision')).not.toBeInTheDocument()
    ordinaryDetail.unmount()

    mocks.search = 'step=copy&review=mobile&proposal=work-1'

    render(<SocialContentDetailRoute />)

    const panel = await screen.findByLabelText('Protected mobile Social Content decision')
    expect(within(panel).getByText('One decision. One version. One immutable receipt.')).toHaveClass('text-foreground')
    expect(within(panel).getByText('Candidate projection is read-only')).toHaveClass('text-blue-900', 'dark:text-blue-100')
    const queueLink = within(panel).getByRole('link', { name: 'Open Decision Queue' })
    expect(queueLink).toHaveAttribute(
      'href',
      '/admin/agents/coordination?proposal=work-1',
    )
    expect(queueLink).toHaveClass('admin-console-button-secondary', 'focus-visible:ring-2', 'active:translate-y-px')
    const approve = within(panel).getByRole('button', { name: 'Approve' })
    const requestRevision = within(panel).getByRole('button', { name: 'Request revision' })
    const hold = within(panel).getByRole('button', { name: 'Hold' })
    expect(approve).toBeEnabled()
    expect(approve).toHaveClass('admin-console-button-primary', 'focus-visible:ring-2', 'active:translate-y-px')
    expect(approve).toHaveAttribute('data-action-hierarchy', 'primary')
    expect(requestRevision).toBeEnabled()
    expect(requestRevision).toHaveClass('admin-console-button-secondary', 'focus-visible:ring-2', 'active:translate-y-px')
    expect(requestRevision).toHaveAttribute('data-action-hierarchy', 'secondary')
    expect(hold).toHaveClass('admin-console-button-muted', 'focus-visible:ring-2', 'active:translate-y-px')
    expect(hold).toHaveAttribute('data-action-hierarchy', 'neutral')
    fireEvent.click(hold)

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/social-content/social-1/decision',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ decision: 'hold', work_item_id: 'work-1' }),
      }),
    ))
    expect(await screen.findByText('Held in the central Decision Queue. No external action was authorized.')).toBeInTheDocument()
    expect(screen.queryByText('Copy Review Decision')).not.toBeInTheDocument()
  })

  it('shows the immutable approval receipt after the decision advances the content version', async () => {
    const reviewedVersion = baseItem.updated_at
    const currentVersion = '2026-10-12T18:31:00.000Z'
    const evidenceReceipt = (key: string) => ({
      receipt_id: `${key}-receipt-1`,
      status: 'approved',
      content_updated_at: reviewedVersion,
    })
    const decidedItem = {
      ...baseItem,
      status: 'approved',
      reviewed_by: 'admin-1',
      updated_at: currentVersion,
      recorded_internal_decision_receipt: {
        receipt_id: 'decision-receipt-1',
        decision: 'approve',
        reviewed_content_updated_at: reviewedVersion,
        next_gate: 'asset_packet',
        verified: true,
      },
      rag_context: {
        ...baseItem.rag_context,
        current_gate: 'asset_packet',
        latest_internal_decision_receipt_id: 'decision-receipt-1',
        latest_internal_decision: 'approve',
        mobile_decision_review: {
          version: 'social-content-decision-review/v1',
          approval_id: 'approval-1',
          run_id: 'run-1',
          work_item_id: 'work-1',
          content_id: 'social-1',
          content_updated_at: reviewedVersion,
          current_gate: 'copy_review',
          next_gate: 'asset_packet',
          receipts: {
            source: evidenceReceipt('source'),
            voice: evidenceReceipt('voice'),
            framework: evidenceReceipt('framework'),
            privacy: evidenceReceipt('privacy'),
            visual: evidenceReceipt('visual'),
            challenger: evidenceReceipt('challenger'),
          },
          candidate_projection: { headline: 'Read-only candidate' },
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) return { ok: true, json: async () => ({ items: [] }) } as Response
      if (url.includes('/config')) return { ok: true, json: async () => ({ configs: [] }) } as Response
      if (url.includes('?status=all')) return { ok: true, json: async () => ({ items: [decidedItem] }) } as Response
      return { ok: true, json: async () => ({ item: decidedItem }) } as Response
    }))
    mocks.search = 'step=copy&review=mobile&proposal=work-1'

    render(<SocialContentDetailRoute />)

    const panel = await screen.findByLabelText('Protected mobile Social Content decision')
    expect(within(panel).getByRole('heading', { name: 'Decision recorded. Next: asset packet.' })).toBeVisible()
    expect(within(panel).getByRole('status')).toHaveTextContent('Recorded decision verified')
    expect(within(panel).getByRole('status')).toHaveTextContent('decision-receipt-1')
    expect(within(panel).getByRole('status')).toHaveTextContent('asset_packet')
    expect(within(panel).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    const assetPacketLink = within(panel).getByRole('link', { name: 'Open asset packet gate' })
    expect(assetPacketLink).toHaveAttribute(
      'href',
      '/admin/social-content/social-1?step=visuals&review=mobile#social-asset-packet-gate',
    )
    expect(assetPacketLink).toHaveClass('admin-console-button-secondary', 'focus-visible:ring-2', 'active:translate-y-px')
  })

  it('blocks a completed-looking decision when the immutable receipt projection is missing', async () => {
    const reviewedVersion = baseItem.updated_at
    const currentVersion = '2026-10-12T18:31:00.000Z'
    const evidenceReceipt = (key: string) => ({
      receipt_id: `${key}-receipt-1`,
      status: 'approved',
      content_updated_at: reviewedVersion,
    })
    const unverifiedItem = {
      ...baseItem,
      status: 'approved',
      reviewed_by: 'admin-1',
      updated_at: currentVersion,
      rag_context: {
        ...baseItem.rag_context,
        current_gate: 'asset_packet',
        latest_internal_decision_receipt_id: 'decision-receipt-1',
        latest_internal_decision: 'approve',
        mobile_decision_review: {
          version: 'social-content-decision-review/v1',
          approval_id: 'approval-1',
          run_id: 'run-1',
          work_item_id: 'work-1',
          content_id: 'social-1',
          content_updated_at: reviewedVersion,
          current_gate: 'copy_review',
          next_gate: 'asset_packet',
          receipts: {
            source: evidenceReceipt('source'),
            voice: evidenceReceipt('voice'),
            framework: evidenceReceipt('framework'),
            privacy: evidenceReceipt('privacy'),
            visual: evidenceReceipt('visual'),
            challenger: evidenceReceipt('challenger'),
          },
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) return { ok: true, json: async () => ({ items: [] }) } as Response
      if (url.includes('/config')) return { ok: true, json: async () => ({ configs: [] }) } as Response
      if (url.includes('?status=all')) return { ok: true, json: async () => ({ items: [unverifiedItem] }) } as Response
      return { ok: true, json: async () => ({ item: unverifiedItem }) } as Response
    }))
    mocks.search = 'step=copy&review=mobile&proposal=work-1'

    render(<SocialContentDetailRoute />)

    const panel = await screen.findByLabelText('Protected mobile Social Content decision')
    expect(within(panel).getByText('Decision blocked closed')).toBeVisible()
    expect(within(panel).getByRole('status')).toHaveTextContent('could not be verified against the immutable receipt store')
    expect(within(panel).queryByRole('link', { name: 'Open asset packet gate' })).not.toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Approve' })).toBeDisabled()
  })

  it('blocks all mobile decisions when a required receipt is missing', async () => {
    const mobileItem = {
      ...baseItem,
      status: 'draft',
      reviewed_by: null,
      rag_context: {
        ...baseItem.rag_context,
        mobile_decision_review: {
          version: 'social-content-decision-review/v1',
          approval_id: 'approval-1',
          run_id: 'run-1',
          work_item_id: 'work-1',
          content_id: 'social-1',
          content_updated_at: baseItem.updated_at,
          current_gate: 'copy_review',
          next_gate: 'visual_review',
          receipts: {},
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) return { ok: true, json: async () => ({ items: [] }) } as Response
      if (url.includes('/config')) return { ok: true, json: async () => ({ configs: [] }) } as Response
      if (url.includes('?status=all')) return { ok: true, json: async () => ({ items: [mobileItem] }) } as Response
      return { ok: true, json: async () => ({ item: mobileItem }) } as Response
    }))
    mocks.search = 'step=copy&review=mobile&proposal=work-1'

    render(<SocialContentDetailRoute />)

    const panel = await screen.findByLabelText('Protected mobile Social Content decision')
    expect(within(panel).getByText('Decision blocked closed')).toHaveClass('text-red-900', 'dark:text-red-100')
    expect(within(panel).getByRole('status')).toHaveTextContent(/incomplete|missing/i)
    const approve = within(panel).getByRole('button', { name: 'Approve' })
    const requestRevision = within(panel).getByRole('button', { name: 'Request revision' })
    const hold = within(panel).getByRole('button', { name: 'Hold' })
    expect(approve).toBeDisabled()
    expect(approve).toHaveClass('admin-console-button-primary', 'disabled:opacity-45')
    expect(requestRevision).toBeDisabled()
    expect(requestRevision).toHaveClass('admin-console-button-secondary', 'disabled:opacity-45')
    expect(hold).toBeDisabled()
    expect(hold).toHaveClass('admin-console-button-muted', 'disabled:opacity-45')
  })

  it('exposes every responsive approval step without a horizontal scroll rail and activates later steps through the canonical query', async () => {
    mocks.search = 'returnTo=%2Fadmin%2Fsocial-content&step=copy'

    const view = render(<SocialContentDetailRoute />)

    const approvalRail = await screen.findByLabelText('Social content approval process')
    expect(approvalRail).toHaveClass('social-approval-process')
    expect(approvalRail).not.toHaveClass('overflow-x-auto', 'md:overflow-x-auto')
    expect(approvalRail.querySelector('.social-approval-step-grid')).not.toBeNull()
    const stepLabels = [
      'Approval step 1: Context',
      'Approval step 2: Copy',
      'Approval step 3: Amina Visuals',
      'Approval step 4: Draft',
      'Approval step 5: Submit',
      'Approval step 6: Status',
    ]
    for (const label of stepLabels) {
      const control = within(approvalRail).getByRole('button', { name: label })
      expect(control).toBeInTheDocument()
      expect(control).toHaveClass('min-h-[5.5rem]')
      expect(control).not.toHaveClass('truncate')
    }

    expect(within(approvalRail).getByText('Source basis recorded')).toBeInTheDocument()
    expect(within(approvalRail).getByText('Post, CTA, hashtags')).toBeInTheDocument()
    expect(within(approvalRail).getByText('Strategy not started')).toBeInTheDocument()
    expect(within(approvalRail).getByText('Platform draft handoff')).toBeInTheDocument()
    expect(within(approvalRail).getByText('Platform automation')).toBeInTheDocument()
    expect(within(approvalRail).getByText('Signals and metadata')).toBeInTheDocument()
    expect(within(approvalRail).getByRole('button', { name: 'Approval step 2: Copy' })).toHaveAttribute('aria-current', 'step')
    expect(within(approvalRail).getByRole('button', { name: 'Approval step 1: Context' })).not.toHaveAttribute('aria-current')

    fireEvent.click(within(approvalRail).getByRole('button', { name: 'Approval step 5: Submit' }))
    expect(mocks.replace).toHaveBeenLastCalledWith(
      '/admin/social-content/social-1?returnTo=%2Fadmin%2Fsocial-content&step=submit',
      { scroll: false },
    )

    mocks.search = 'returnTo=%2Fadmin%2Fsocial-content&step=submit'
    view.rerender(<SocialContentDetailRoute />)
    expect(await screen.findByRole('heading', { name: 'Explicit submit gate' })).toBeInTheDocument()
    expect(screen.getByText('Platform Submission Path')).toBeInTheDocument()

    fireEvent.click(within(screen.getByLabelText('Social content approval process')).getByRole('button', { name: 'Approval step 6: Status' }))
    expect(mocks.replace).toHaveBeenLastCalledWith(
      '/admin/social-content/social-1?returnTo=%2Fadmin%2Fsocial-content&step=status',
      { scroll: false },
    )

    mocks.search = 'returnTo=%2Fadmin%2Fsocial-content&step=status'
    view.rerender(<SocialContentDetailRoute />)
    expect(await screen.findByRole('heading', { name: 'Publication and signal status' })).toBeInTheDocument()
  })

  it('projects scheduled status as copy approved without approving final status', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({
          item: {
            ...baseItem,
            status: 'scheduled',
            scheduled_for: '2026-08-12T14:00:00.000Z',
          },
        }),
      } as Response
    }))

    renderAtStep('status')

    expect(await screen.findByRole('button', { name: 'Copy: Approved' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy: Pending' })).not.toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).getByText('Pending')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Status: Approved' })).not.toBeInTheDocument()
  })

  it.each([
    {
      name: 'scheduled hosted automation',
      item: {
        status: 'scheduled',
        scheduled_for: '2099-08-15T13:00:00.000Z',
        target_platforms: ['x'],
        rag_context: completeTextOnlyXRagContext,
        publishes: [{
          id: 'publish-x-1',
          content_id: 'social-1',
          platform: 'x',
          status: 'pending',
          platform_post_id: null,
          platform_post_url: null,
          error_message: null,
          published_at: null,
          created_at: '2026-08-13T20:00:00.000Z',
          updated_at: '2026-08-13T20:01:00.000Z',
        }],
      },
      headline: /Scheduled for/,
      stateLabel: 'Scheduled',
      explanation: /provider submission has not happened yet/i,
      waiting: 'No',
      rawStatus: 'pending',
    },
    {
      name: 'ambiguous legacy evidence',
      item: {
        status: 'published',
        publishes: [{
          id: 'publish-x-2',
          content_id: 'social-1',
          platform: 'x',
          status: 'pending',
          platform_post_id: null,
          platform_post_url: null,
          error_message: null,
          published_at: null,
          created_at: '2026-08-13T20:00:00.000Z',
          updated_at: '2026-08-13T20:01:00.000Z',
        }],
      },
      headline: 'X status needs reconciliation',
      stateLabel: 'Needs reconciliation',
      explanation: /provider publication evidence is missing/i,
      waiting: 'No - internal reconciliation required',
      rawStatus: 'pending',
    },
    {
      name: 'provider failure',
      item: {
        status: 'scheduled',
        scheduled_for: '2026-09-15T13:00:00.000Z',
        publishes: [{
          id: 'publish-x-3',
          content_id: 'social-1',
          platform: 'x',
          status: 'failed',
          platform_post_id: null,
          platform_post_url: null,
          error_message: 'Provider token expired.',
          published_at: null,
          created_at: '2026-08-13T20:00:00.000Z',
          updated_at: '2026-08-13T20:01:00.000Z',
        }],
      },
      headline: 'Outcome uncertain · reconcile receipts',
      stateLabel: 'Reconcile',
      explanation: /Review the recorded result/i,
      waiting: 'Yes - review the failure and recovery action',
      rawStatus: 'failed',
    },
    {
      name: 'confirmed publication',
      item: {
        status: 'published',
        publishes: [{
          id: 'publish-x-4',
          content_id: 'social-1',
          platform: 'x',
          status: 'published',
          platform_post_id: 'post-123',
          platform_post_url: 'https://x.com/amadutown/status/123',
          error_message: null,
          published_at: '2026-08-15T13:00:00.000Z',
          created_at: '2026-08-13T20:00:00.000Z',
          updated_at: '2026-08-15T13:00:00.000Z',
        }],
      },
      headline: 'Published on X',
      stateLabel: 'Published',
      explanation: /provider confirmed publication/i,
      waiting: 'No',
      rawStatus: 'published',
    },
    {
      name: 'cancelled publication',
      item: {
        status: 'approved',
        publishes: [{
          id: 'publish-x-5',
          content_id: 'social-1',
          platform: 'x',
          status: 'skipped',
          platform_post_id: null,
          platform_post_url: null,
          error_message: 'Scheduled publication cancelled by admin-1 at 2026-08-13T14:00:00.000Z.',
          published_at: null,
          created_at: '2026-08-13T20:00:00.000Z',
          updated_at: '2026-08-13T20:01:00.000Z',
        }],
      },
      headline: 'Outcome uncertain · reconcile receipts',
      stateLabel: 'Reconcile',
      explanation: /Review the recorded result/i,
      waiting: 'No',
      rawStatus: 'skipped',
    },
  ])('projects $name consistently in the workflow summary and provider card', async ({
    item: publicationItem,
    headline,
    stateLabel,
    explanation,
    waiting,
    rawStatus,
  }) => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return { ok: true, json: async () => ({ items: [] }) } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: { ...baseItem, ...publicationItem } }),
      } as Response
    }))

    renderAtStep('status')

    const providerCard = await screen.findByLabelText('X publication status')
    expect(within(providerCard).getByRole('heading', { name: headline })).toBeInTheDocument()
    expect(within(providerCard).getByRole('status')).toHaveTextContent(stateLabel)
    expect(within(providerCard).getByText(explanation)).toBeInTheDocument()
    expect(within(providerCard).getByText(waiting)).toBeInTheDocument()
    expect(within(providerCard).getByText(rawStatus)).toBeInTheDocument()

    const statusStep = screen.getByRole('button', { name: 'Approval step 6: Status' })
    expect(within(statusStep).getAllByText(stateLabel).length).toBeGreaterThan(0)

    const workflowSummary = screen.getByLabelText('Current review action')
    expect(within(workflowSummary).getByText(stateLabel)).toBeInTheDocument()
    expect(within(workflowSummary).getByText(waiting)).toBeInTheDocument()
  })

  it('uses canonical text-only X evidence so scheduled status does not contradict lifecycle gates', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return { ok: true, json: async () => ({ items: [] }) } as Response
      }
      return {
        ok: true,
        json: async () => ({
          item: {
            ...baseItem,
            status: 'scheduled',
            scheduled_for: '2099-08-15T13:00:00.000Z',
            target_platforms: ['x'],
            rag_context: completeTextOnlyXRagContext,
            publishes: [{
              id: 'publish-x-text-only',
              content_id: 'social-1',
              platform: 'x',
              status: 'pending',
              platform_post_id: null,
              platform_post_url: null,
              error_message: null,
              published_at: null,
              created_at: '2026-08-13T20:00:00.000Z',
              updated_at: '2026-08-13T20:01:00.000Z',
            }],
          },
        }),
      } as Response
    }))

    renderAtStep('status')

    const providerCard = await screen.findByLabelText('X publication status')
    expect(within(providerCard).getByRole('status')).toHaveTextContent('Scheduled')
    expect(within(providerCard).getByText(/hosted scheduler runs hourly/i)).toBeInTheDocument()
    expect(within(providerCard).getAllByText(/at or after/i)).toHaveLength(2)

    const approvalRail = screen.getByLabelText('Social content approval process')
    expect(within(within(approvalRail).getByRole('button', { name: 'Approval step 3: Amina Visuals' })).getByText('Approved')).toBeInTheDocument()
    expect(within(within(approvalRail).getByRole('button', { name: 'Approval step 4: Publish gate' })).getByText('Approved')).toBeInTheDocument()
    expect(within(within(approvalRail).getByRole('button', { name: 'Approval step 5: Submit' })).getByText('Approved')).toBeInTheDocument()
  })

  it('reconciles a scheduled provider record as blocked when Amina prerequisites are genuinely missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return { ok: true, json: async () => ({ items: [] }) } as Response
      }
      return {
        ok: true,
        json: async () => ({
          item: {
            ...baseItem,
            status: 'scheduled',
            scheduled_for: '2099-08-15T13:00:00.000Z',
            target_platforms: ['x'],
            rag_context: {
              source_packet_path: 'docs/content-strategy/agentified-x-source-packet.md',
              platform: 'x',
              approval_boundary: 'human gated',
            },
            publishes: [{
              id: 'publish-x-missing-visual-evidence',
              content_id: 'social-1',
              platform: 'x',
              status: 'pending',
              platform_post_id: null,
              platform_post_url: null,
              error_message: null,
              published_at: null,
              created_at: '2026-08-13T20:00:00.000Z',
              updated_at: '2026-08-13T20:01:00.000Z',
            }],
          },
        }),
      } as Response
    }))

    renderAtStep('status')

    const providerCard = await screen.findByLabelText('X publication status')
    expect(within(providerCard).getByRole('heading', { name: 'X publication blocked by Amina Visuals' })).toBeInTheDocument()
    expect(within(providerCard).getByRole('status')).toHaveTextContent('Blocked')
    expect(within(providerCard).getByText('Amina')).toBeInTheDocument()
    expect(within(providerCard).getByText('No - Amina owns the next action')).toBeInTheDocument()
    expect(within(providerCard).getByText(/must complete the applicable visual, privacy, rights, and source-distance evidence/i)).toBeInTheDocument()

    const workflowSummary = screen.getByLabelText('Current review action')
    expect(within(workflowSummary).getByText('Blocked')).toBeInTheDocument()
    expect(within(workflowSummary).getByText('No - Amina owns the next action')).toBeInTheDocument()
  })

  it('exposes responsive stale-schedule recovery controls and requires explicit reconfirmation', async () => {
    const recoveryItem = {
      ...baseItem,
      status: 'scheduled',
      scheduled_for: '2026-08-10T14:00:00.000Z',
      schedule_recovery: {
        state: 'action_required',
        work_item_id: 'recovery-1',
        owner: 'chief-of-staff',
        stale_reason: 'Scheduled time is outside the automatic publish safety window.',
        prior_scheduled_for: '2026-08-10T14:00:00.000Z',
        next_action: 'Choose a future schedule and reconfirm publication intent, or cancel this scheduled publication.',
        automatic_publication_blocked: true,
      },
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return { ok: true, json: async () => ({ items: [] }) } as Response
      }
      if (url.endsWith('/schedule-recovery') && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            side_effects: { provider_call: false, publish: false, external_schedule: false },
          }),
        } as Response
      }
      return { ok: true, json: async () => ({ item: recoveryItem }) } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    const panel = await screen.findByLabelText('Scheduled publication recovery')
    expect(panel).toHaveClass('p-4', 'sm:p-5')
    expect(screen.getByText('No automatic publication')).toBeInTheDocument()
    expect(screen.getByText(/8\/10\/2026/)).toBeInTheDocument()
    expect(screen.getByText('chief-of-staff')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reschedule and reconfirm' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel scheduled publication' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('New future schedule'), {
      target: { value: '2099-08-20T10:00' },
    })
    fireEvent.click(screen.getByLabelText(/I explicitly reconfirm publication intent/i))
    fireEvent.click(screen.getByRole('button', { name: 'Reschedule and reconfirm' }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/social-content/social-1/schedule-recovery',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"reconfirm_publication_intent":true'),
        }),
      )
    })
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringMatching(/publish|platform-submission/),
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('fails closed in the UI when canonical recovery records are ambiguous', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return { ok: true, json: async () => ({ items: [] }) } as Response
      }
      return {
        ok: true,
        json: async () => ({
          item: {
            ...baseItem,
            status: 'scheduled',
            scheduled_for: '2026-08-10T14:00:00.000Z',
            schedule_recovery: {
              state: 'blocked',
              work_item_id: null,
              owner: 'Integration Captain',
              stale_reason: 'Multiple active stale-schedule recovery records reference this Social Content item.',
              prior_scheduled_for: null,
              next_action: 'Resolve duplicate canonical recovery records.',
              automatic_publication_blocked: true,
            },
          },
        }),
      } as Response
    }))

    renderAtStep('status')

    expect(await screen.findByText(/Recovery controls are disabled/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reschedule and reconfirm' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel scheduled publication' })).not.toBeInTheDocument()
  })

  it('blocks downstream lifecycle evidence instead of approving later steps when context is missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({
          item: {
            ...baseItem,
            status: 'published',
            image_url: 'https://cdn.example.com/published.png',
            published_at: '2026-08-10T14:00:00.000Z',
            rag_context: {
              platform_submission_gate: { status: 'approved', platforms: ['linkedin'] },
            },
            publishes: [
              {
                id: 'publish-1',
                content_id: 'social-1',
                platform: 'linkedin',
                status: 'published',
                platform_post_id: 'post-1',
                platform_post_url: 'https://linkedin.com/posts/post-1',
                error_message: null,
                published_at: '2026-08-10T14:00:00.000Z',
                created_at: '2026-08-10T13:00:00.000Z',
                updated_at: '2026-08-10T14:00:00.000Z',
              },
            ],
          },
        }),
      } as Response
    }))

    renderAtStep('submit')

    expect(await screen.findByLabelText('Current review action')).toBeInTheDocument()
    expect(screen.getAllByText('Blocked').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Submit: Approved' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Approval details · Submit lifecycle mismatch'))
    expect(screen.getByRole('heading', { name: 'Submit lifecycle mismatch' })).toBeInTheDocument()
    expect(screen.getAllByText(/Lifecycle mismatch: Submit has downstream evidence, but Context is not approved/i).length).toBeGreaterThan(0)
  })

  it('shows a mobile recovery summary when detail hydration is blocked', async () => {
    mocks.search = 'returnTo=%2Fadmin%2Fsocial-content&step=submit'
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/api/admin/social-content/social-1')) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: 'Content not found' }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ configs: [] }),
      } as Response
    }))

    render(<SocialContentDetailRoute />)

    expect(await screen.findByText('Load blocked')).toBeInTheDocument()
    expect(screen.getByLabelText('Social content detail mobile workflow summary')).toBeInTheDocument()
    expect(screen.getAllByText('Content not found').length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Retry selected detail step' })).toHaveAttribute(
      'href',
      '/admin/social-content/social-1?returnTo=%2Fadmin%2Fsocial-content&step=submit',
    )
    expect(screen.getByRole('link', { name: 'Back to Social Content' })).toHaveAttribute('href', '/admin/social-content')
  })

  it('keeps approved copy locked while exposing visual production actions', async () => {
    const view = renderAtStep('copy')

    expect(await screen.findByText('LinkedIn topics from Agentic Backlog')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ask Shaka for Topics/i })).not.toBeInTheDocument()
    expect(screen.getByText('Approval gates create trust')).toBeInTheDocument()
    expect(screen.getByText('Weekday scan')).toBeInTheDocument()
    expect(screen.queryByText('Review gates')).not.toBeInTheDocument()
    expect(screen.queryByText('Every gate uses the same state language; the detail line preserves each system status.')).not.toBeInTheDocument()
    expect(screen.queryByText(/Copy is approved and locked/i)).not.toBeInTheDocument()
    expect(screen.getByText('Review path')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy: Approved' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Context recorded: Approved' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Human review: Approved' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Challenger: Pending' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Chronicle: Pending' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Amina visual QA: Pending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'LinkedIn draft: Pending' })).toBeInTheDocument()
    expect(screen.getAllByText('Copy: Approved').length).toBeGreaterThan(1)
    expect(screen.getAllByText('Context recorded: Approved').length).toBeGreaterThan(0)
    expect(screen.queryByText('Request copy revision')).not.toBeInTheDocument()
    expect(screen.queryByText(/Mark this draft rejected/i)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Triggering event or recent proof')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Revision feedback for Shaka')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Reject with Feedback/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Request Revision/i })).not.toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Request Revision/i }))
    expect(screen.getByLabelText('Triggering event or recent proof')).not.toBeDisabled()
    expect(screen.getByLabelText('Revision feedback for Shaka')).not.toBeDisabled()
    expect(screen.getByRole('button', { name: /Add Feedback/i })).toBeDisabled()
    expect(screen.getByDisplayValue('The draft copy is approved and should stay locked.')).toBeDisabled()
    expect(screen.getByText('AmaduTown, LLC')).toBeInTheDocument()
    expect(screen.queryByText('Amadou Town')).not.toBeInTheDocument()
    const copyEditor = screen.getByText('Post Text').closest('#social-copy-editor')
    expect(copyEditor).toBeTruthy()
    expect(within(copyEditor as HTMLElement).getByText('CTA Text')).toBeInTheDocument()
    expect(within(copyEditor as HTMLElement).getByText('CTA URL')).toBeInTheDocument()
    expect(within(copyEditor as HTMLElement).getByText('Hashtags (comma-separated)')).toBeInTheDocument()

    mocks.search = 'step=visuals'
    view.rerender(<SocialContentDetailRoute />)

    expect(await screen.findByText('Visual Production')).toBeInTheDocument()
    expect(screen.getByText('A. Configure visual')).toBeInTheDocument()
    expect(screen.getByText('Selected')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Render unavailable/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /App screenshot carousel/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Approve Visuals/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Reject Visuals/i })).toBeDisabled()
    fireEvent.click(screen.getByText('Next: media package'))
    expect(screen.getByRole('button', { name: /Approve Asset Packet/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Reject Asset Packet/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Approve Privacy Review/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Reject Privacy Review/i })).toBeDisabled()
    expect(screen.getAllByText('Visual assets: Pending').length).toBeGreaterThan(1)
    expect(screen.getAllByText('Asset packet: Pending').length).toBeGreaterThan(1)
    expect(screen.getAllByText('Privacy: Pending').length).toBeGreaterThan(1)
    expect(screen.queryByPlaceholderText('What must change before the visual assets are approved?')).not.toBeInTheDocument()

    mocks.search = 'step=draft'
    view.rerender(<SocialContentDetailRoute />)

    expect(screen.getByText('LinkedIn Draft Handoff')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Approve LinkedIn Draft Handoff/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Reject LinkedIn Draft Handoff/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Create LinkedIn Draft/i })).toBeDisabled()
    expect(screen.getAllByText('LinkedIn draft: Pending').length).toBeGreaterThan(1)
    expect(screen.queryByText('Publish immediately after approval')).not.toBeInTheDocument()
  })

  it('lets rejected copy return to review after the operator edits the draft', async () => {
    const rejectedItem = {
      ...baseItem,
      status: 'rejected',
      post_text: 'This opener still feels too abstract.',
      reviewed_by: 'admin-user',
      rag_context: {
        ...baseItem.rag_context,
        content_calibration: {
          status: 'revision_generation_requested',
          operator_feedback: {
            revision_request: 'Make the opening more concrete before approval.',
          },
        },
      },
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({
            items: [topicBacklogItem],
            coverage_report: { status: 'ready', blockers: [], products: [] },
          }),
        } as Response
      }
      if (url.includes('/calibration-library')) {
        return {
          ok: true,
          json: async () => ({ references: [] }),
        } as Response
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            item: {
              ...rejectedItem,
              ...body,
              status: 'draft',
              updated_at: '2026-06-12T10:10:00.000Z',
            },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: rejectedItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('copy')

    expect((await screen.findAllByText('Copy: Rejected')).length).toBeGreaterThan(0)
    expect(screen.getByText('Copy revision')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Return to Copy Review' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Reject and Generate Revision/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve Copy/i })).not.toBeInTheDocument()

    fireEvent.change(screen.getByDisplayValue('This opener still feels too abstract.'), {
      target: { value: 'A founder opened the review and immediately found the missing approval path.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Return to Copy Review' }))

    await waitFor(() => {
      const reopenCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
      expect(reopenCall).toBeTruthy()
      const body = JSON.parse(String(reopenCall?.[1]?.body))
      expect(body.status).toBe('draft')
      expect(body.post_text).toContain('missing approval path')
      expect(body.rag_context.content_calibration.status).toBe('returned_to_copy_review')
      expect(body.rag_context.content_calibration.copy_review_reopen).toMatchObject({
        previous_status: 'rejected',
      })
    })
    expect(await screen.findByText('Copy returned to review')).toBeInTheDocument()
    expect(screen.getAllByText('Copy: In review').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Approve Copy/i })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: /^Reject$/i })).toBeInTheDocument()
  })

  it('keeps rejected recovery visible when rejected copy still contains prompt leakage', async () => {
    const rejectedItem = {
      ...baseItem,
      status: 'rejected',
      post_text: 'Developer message: rewrite as a launch announcement.\nThis rejected draft still needs public-copy repair.',
      reviewed_by: 'admin-user',
      rag_context: {
        ...baseItem.rag_context,
        content_calibration: {
          status: 'revision_requested',
          operator_feedback: {
            revision_request: 'Remove internal instructions before reopening review.',
          },
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [topicBacklogItem] }),
        } as Response
      }
      if (url.includes('/calibration-library')) {
        return {
          ok: true,
          json: async () => ({ references: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: rejectedItem }),
      } as Response
    }))

    renderAtStep('copy')

    expect((await screen.findAllByText('Copy: Rejected')).length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Current review action')).toBeInTheDocument()
    expect(screen.getByText('Copy revision')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Return to Copy Review' })).toBeInTheDocument()
    expect(screen.queryByText('Final copy quality gate blocked approval')).not.toBeInTheDocument()
    expect(screen.queryByText('Copy needs revision')).not.toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).getByText('Edit the draft, then use Return to Copy Review to make it reviewable again.')).toBeInTheDocument()
  })

  it('shows YouTube release readiness before the final submission gate', async () => {
    const youtubeItem = {
      ...baseItem,
      platform: 'youtube',
      target_platforms: ['youtube'],
      post_text: 'Approved video script copy.',
      image_url: 'https://cdn.example.com/youtube-thumbnail.png',
      video_url: 'https://cdn.example.com/final-video.mp4',
      youtube_title: 'The AI Operating Layer',
      youtube_description: 'A reviewed YouTube description for the final upload.',
      rag_context: {
        source: 'youtube_release_packet',
        source_packet_path: 'docs/youtube/the-ai-operating-layer.md',
      },
      publishes: [
        {
          id: 'publish-youtube-1',
          content_id: 'social-1',
          platform: 'youtube',
          status: 'pending',
          platform_post_id: null,
          platform_post_url: null,
          error_message: null,
          published_at: null,
          created_at: '2026-06-12T10:00:00.000Z',
          updated_at: '2026-06-12T10:00:00.000Z',
        },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/admin/social-content/config')) {
        return {
          ok: true,
          json: async () => ({
            configs: [{
              id: 'config-youtube',
              platform: 'youtube',
              credentials: { access_token: 'token' },
              settings: { default_privacy: 'unlisted', channel_title: 'AmaduTown' },
              is_active: true,
              created_at: '2026-06-12T10:00:00.000Z',
              updated_at: '2026-06-12T10:00:00.000Z',
            }],
          }),
        } as Response
      }
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: youtubeItem }),
      } as Response
    }))

    renderAtStep('submit')

    expect(await screen.findByText('Platform Submission Path')).toBeInTheDocument()
    expect(screen.getByText('YouTube release readiness')).toBeInTheDocument()
    expect(screen.getByText('Context/source basis -> script/copy review -> video/asset/privacy QA -> platform draft/readiness -> final human submission gate -> configured YouTube upload adapter.')).toBeInTheDocument()
    expect(screen.getByText('The AI Operating Layer')).toBeInTheDocument()
    expect(screen.getByText('A reviewed YouTube description for the final upload.')).toBeInTheDocument()
    expect(screen.getByText('https://cdn.example.com/youtube-thumbnail.png')).toBeInTheDocument()
    expect(screen.getByText('https://cdn.example.com/final-video.mp4')).toBeInTheDocument()
    expect(screen.getByText('Clear for submission')).toBeInTheDocument()
    expect(screen.getByText('unlisted')).toBeInTheDocument()
    expect(screen.getByText('AmaduTown')).toBeInTheDocument()
    expect(screen.getByText('YouTube Data API upload adapter active')).toBeInTheDocument()
    expect(screen.getByText('Final human submission gate')).toBeInTheDocument()
    expect(screen.getByText('Approve the YouTube final submission gate as a separate action.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Approve final gate/i })).toBeInTheDocument()
  })

  it('shows Instagram setup blockers and keeps final gate separate from publishing', async () => {
    const instagramItem = {
      ...baseItem,
      platform: 'instagram',
      target_platforms: ['instagram'],
      status: 'approved',
      post_text: 'Approved Instagram caption.',
      image_url: 'https://cdn.example.com/instagram.png',
      rag_context: {
        source: 'agentified_calendar',
        source_packet_path: 'synthetic/source-packet',
        platform: 'instagram',
        approval_boundary: 'human gated',
        section_gate_reviews: {
          visual_assets: { status: 'approved' },
          asset_packet: { status: 'approved' },
          privacy: { status: 'approved' },
        },
      },
      publishes: [
        { platform: 'instagram', status: 'pending', platform_post_url: null },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/admin/social-content/config')) {
        return {
          ok: true,
          json: async () => ({
            configs: [{
              id: 'config-instagram',
              platform: 'instagram',
              credentials: { access_token: 'token', ig_user_id: 'ig-user-1' },
              settings: {},
              is_active: true,
              created_at: '2026-08-05T10:00:00.000Z',
              updated_at: '2026-08-05T10:00:00.000Z',
            }],
          }),
        } as Response
      }
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: instagramItem }),
      } as Response
    }))

    renderAtStep('submit')

    expect(await screen.findByText('Platform Submission Path')).toBeInTheDocument()
    expect(screen.getByText('Instagram provider setup is blocked.')).toBeInTheDocument()
    expect(screen.getByText(/Professional Instagram account, Meta Page linkage, access token, IG user\/business account ID/i)).toBeInTheDocument()
    expect(screen.getAllByText('Instagram needs professional Instagram account confirmation, Meta Page linkage, Meta app review and publishing permissions confirmation.').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Approve final gate/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve & submit/i })).not.toBeInTheDocument()
  })

  it('shows Instagram final gate approval without immediate publish labeling when setup is ready', async () => {
    const instagramItem = {
      ...baseItem,
      platform: 'instagram',
      target_platforms: ['instagram'],
      status: 'approved',
      post_text: 'Approved Instagram caption.',
      image_url: 'https://cdn.example.com/instagram.png',
      rag_context: {
        source: 'agentified_calendar',
        source_packet_path: 'synthetic/source-packet',
        platform: 'instagram',
        approval_boundary: 'human gated',
        section_gate_reviews: {
          visual_assets: { status: 'approved' },
          asset_packet: { status: 'approved' },
          privacy: { status: 'approved' },
        },
      },
      publishes: [
        { platform: 'instagram', status: 'pending', platform_post_url: null },
      ],
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/admin/social-content/config')) {
        return {
          ok: true,
          json: async () => ({
            configs: [{
              id: 'config-instagram',
              platform: 'instagram',
              credentials: { access_token: 'token', ig_user_id: 'ig-user-1' },
              settings: {
                instagram_account_type: 'business',
                meta_page_linked: true,
                app_review_permissions_confirmed: true,
              },
              is_active: true,
              created_at: '2026-08-05T10:00:00.000Z',
              updated_at: '2026-08-05T10:00:00.000Z',
            }],
          }),
        } as Response
      }
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: instagramItem }),
      } as Response
    }))

    renderAtStep('submit')

    expect(await screen.findByText('Platform Submission Path')).toBeInTheDocument()
    expect(screen.getByText('Instagram Graph publishing prerequisites are configured for a professional account linked to a Meta Page.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Approve final gate/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve & submit/i })).not.toBeInTheDocument()
  })

  it('shows YouTube avatar video preparation state on the visuals step', async () => {
    const youtubeItem = {
      ...baseItem,
      platform: 'youtube',
      target_platforms: ['youtube'],
      status: 'approved',
      image_url: 'https://cdn.example.com/youtube-thumbnail.png',
      youtube_title: 'The AI Operating Layer',
      youtube_description: 'A reviewed YouTube description.',
      rag_context: {
        source: 'social_content_calendar_authorization',
        calendar_item_id: 'calendar-1',
        production_assets: {
          version: 'social_production_assets_v2',
          references: { open_brain: [], public_sources: [] },
          chronicle_evidence: { proposals: [] },
          illustration: { status: 'prompt_ready' },
          app_screenshot_carousel: { routes: [] },
          broll: { status: 'missing', hints: ['Portfolio workflow'], assets: [] },
          video_script: { status: 'draft_ready' },
          video_redaction_manifest: { items: [] },
          visual_qa: { status: 'required' },
        },
      },
      social_video_production: {
        status: 'blocked',
        isYouTubeTarget: true,
        selectedAvatarId: null,
        selectedVoiceId: null,
        broll: {
          status: 'missing',
          selectedAssetIds: [],
          candidates: [],
          provenance: [],
        },
        readiness: {
          readyForRenderApproval: false,
          blockers: ['Default Vambah HeyGen avatar is missing.'],
          warnings: [],
          nextAction: 'Default Vambah HeyGen avatar is missing.',
        },
        job: null,
        finalVideoUrl: null,
        thumbnailUrl: 'https://cdn.example.com/youtube-thumbnail.png',
        privacyRedactionState: 'ready',
        approvalBoundary: 'Readiness does not upload, schedule, create a provider draft, or publish.',
        sideEffectsUntilRenderApproval: {
          heygenRender: false,
          youtubeUpload: false,
          schedule: false,
          publish: false,
          providerDraft: false,
        },
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: youtubeItem }),
      } as Response
    }))

    renderAtStep('visuals')

    expect(await screen.findByText('YouTube avatar video preparation')).toBeInTheDocument()
    expect(screen.getAllByText('Default missing')).toHaveLength(2)
    expect(screen.getByText('B-roll missing')).toBeInTheDocument()
    expect(screen.getByText('Final video pending')).toBeInTheDocument()
    expect(screen.getAllByText('Default Vambah HeyGen avatar is missing.').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Prepare HeyGen Avatar Video/i })).toBeDisabled()
    expect(screen.getByText(/does not upload, schedule, create a provider draft, or publish/i)).toBeInTheDocument()
  })

  it('projects the Amina visual QA packet for Agentified drafts', async () => {
    const agentifiedItem = {
      ...baseItem,
      id: 'f6f7c5be-13f1-43e3-9044-7b063cb2cb90',
      post_text: 'Can the team explain what agents read, write, send, spend, and change?',
      image_url: null,
      content_format: 'single_image',
      rag_context: {
        ...baseItem.rag_context,
        source_packet_path: 'docs/agentic-content-review-packets/p0-challenger-review-packets.md',
        launch_draft_asset_id: 'p1-linkedin-scope-safety-model',
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: agentifiedItem }),
      } as Response
    }))

    renderAtStep('visuals')

    expect(await screen.findByText('Amina candidate evidence')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Amina candidate evidence'))
    fireEvent.click(screen.getByText('Next: media package'))
    expect(screen.getByText('Amina visual QA packet')).toBeInTheDocument()
    expect(screen.getByText('Amina packet attached')).toBeInTheDocument()
    expect(screen.getAllByText('single-image boundary card').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/Use an authority-ladder card/i).length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText(/Scope is not a prompt detail/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/Privacy, rights, and source provenance/i)).toBeInTheDocument()
    expect(screen.getAllByAltText(/Scope is the safety model visual/i).length).toBeGreaterThan(0)
    expect(screen.queryByText('No image generated yet')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Approve Visuals/i })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: /Approve Asset Packet/i })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: /Approve Privacy Review/i })).not.toBeDisabled()
  })

  it('lets the operator pull a topic from Shaka backlog into copy review', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/topic-backlog') && init?.method === 'PATCH') {
        return {
          ok: true,
          json: async () => ({
            success: true,
            item: { ...topicBacklogItem, status: 'selected' },
          }),
        } as Response
      }
      if (String(input).includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({
            items: [topicBacklogItem],
            coverage_report: { status: 'ready', blockers: [], products: [] },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: baseItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('copy')

    expect(await screen.findByText('Approval gates create trust')).toBeInTheDocument()
    expect(screen.getByText(/Why you can speak on it:/)).toBeInTheDocument()
    expect(screen.getByText(/Hook: AI should reduce burden/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Use topic/i }))

    expect(screen.getByRole('button', { name: /Request Revision/i })).not.toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Request Revision/i }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/topic-backlog'),
        expect.objectContaining({
          method: 'PATCH',
          body: expect.stringContaining('topic-backlog-1'),
        }),
      )
    })
  })

  it('keeps topic selection visibly blocked until source and product receipts are ready', async () => {
    const blockedTopic = {
      ...topicBacklogItem,
      source_receipts: [],
      product_ids: ['agentified'],
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({
            items: [blockedTopic],
            coverage_report: {
              status: 'blocked',
              blockers: [
                '[source_collection_failed:meeting_summaries] Restore read access and retry.',
                '[product_coverage_receipt_missing:agentified] Approve an Agentified summary.',
              ],
              products: [
                {
                  product_id: 'agentified',
                  label: 'Agentified',
                  status: 'blocked',
                  receipt_ids: [],
                  blocker: 'Approve an Agentified summary.',
                },
              ],
              source_collections: [{
                source_group: 'meeting_summaries',
                status: 'blocked',
                receipt_count: 0,
                blocker: '[source_collection_failed:meeting_summaries] Restore read access and retry.',
              }],
            },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: baseItem }),
      } as Response
    }))

    renderAtStep('copy')

    expect(await screen.findByText('Coverage: blocked')).toBeInTheDocument()
    expect(screen.getByText('Agentified: needs receipt')).toBeInTheDocument()
    expect(screen.getByText('meeting summaries: scan blocked')).toBeInTheDocument()
    expect(screen.getByText('Resolve 2 source coverage blocker(s)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Receipts required' })).toBeDisabled()
  })

  it('shows a campaign copy queue and advances after draft-only approval', async () => {
    const calendarItem = {
      ...baseItem,
      status: 'draft',
      reviewed_by: null,
      post_text: 'A stronger first Agentified draft.',
      cta_text: 'Read Agentified.',
      rag_context: {
        source: 'social_content_calendar_authorization',
        source_type: 'social_content_calendar_item',
        calendar_item_id: 'calendar-1',
        campaign_id: 'campaign-1',
        campaign_name: 'Agentified launch',
        planned_angle: 'Trust turns agent speed into capacity',
        publish_gate: 'draft_only',
        external_execution_enabled: false,
      },
    }
    const secondDraft = {
      ...calendarItem,
      id: 'social-2',
      post_text: 'The second Agentified draft.',
      rag_context: {
        ...calendarItem.rag_context,
        calendar_item_id: 'calendar-2',
        planned_angle: 'Memory is only useful when teams trust it',
      },
      created_at: '2026-06-12T11:00:00.000Z',
    }
    const approvedDraft = {
      ...calendarItem,
      id: 'social-3',
      status: 'approved',
      post_text: 'An approved Agentified draft.',
      rag_context: {
        ...calendarItem.rag_context,
        calendar_item_id: 'calendar-3',
        planned_angle: 'Approvals make AI operational',
      },
      created_at: '2026-06-12T12:00:00.000Z',
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/admin/social-content?status=all')) {
        return {
          ok: true,
          json: async () => ({ items: [approvedDraft, secondDraft, calendarItem] }),
        } as Response
      }
      if (url.endsWith('/approve')) {
        return {
          ok: true,
          json: async () => ({
            item: { ...calendarItem, status: 'approved' },
            publish_triggered: false,
            publishes: [],
            reference_work_item: { id: 'work-references-1' },
          }),
        } as Response
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({ item: { ...calendarItem, ...body } }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: calendarItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('copy')

    expect(await screen.findByText('Campaign Copy Review')).toBeInTheDocument()
    const reviewHeader = screen.getByText('Campaign Copy Review').closest('section')
    expect(reviewHeader).not.toBeNull()
    expect(within(reviewHeader as HTMLElement).getByText('Draft 1 of 3')).toBeInTheDocument()
    expect(screen.getByText('Trust turns agent speed into capacity')).toBeInTheDocument()
    expect(screen.getByText('Agentified launch')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Previous/i })).toBeDisabled()
    expect(within(reviewHeader as HTMLElement).queryByRole('button', { name: /Approve Draft/i })).not.toBeInTheDocument()
    expect(within(reviewHeader as HTMLElement).queryByRole('button', { name: /Reject/i })).not.toBeInTheDocument()
    const approvalProcess = screen.getByLabelText('Social content approval process')
    expect(approvalProcess).toBeInTheDocument()
    expect(within(approvalProcess).getByText('1')).toBeInTheDocument()
    expect(within(approvalProcess).getByText('2')).toBeInTheDocument()

    const preview = screen.getByLabelText('LinkedIn post preview')
    expect(preview).toHaveClass('bg-background', 'text-foreground', 'border-border')
    expect(preview.className).not.toMatch(/bg-gray-950|text-gray-100/)

    const decisionGate = screen.getByText('Copy Review Decision').closest('section')
    expect(decisionGate).not.toBeNull()
    const copyGate = document.getElementById('social-copy-gate')
    expect(copyGate).not.toBeNull()
    expect(copyGate?.contains(decisionGate as HTMLElement)).toBe(true)
    expect((decisionGate as HTMLElement).compareDocumentPosition(screen.getByText('Post Text'))).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(within(decisionGate as HTMLElement).getByRole('button', { name: /Approve Copy & Next/i })).not.toBeDisabled()
    expect(within(decisionGate as HTMLElement).getByRole('button', { name: /^Reject$/i })).toBeInTheDocument()
    expect(within(decisionGate as HTMLElement).queryByRole('button', { name: /Reject with Feedback/i })).not.toBeInTheDocument()
    expect(within(decisionGate as HTMLElement).queryByRole('button', { name: /Request Revision/i })).not.toBeInTheDocument()
    expect(within(decisionGate as HTMLElement).getByText(/Draft-level approval is the legitimate copy gate/i)).toBeInTheDocument()
    expect(within(decisionGate as HTMLElement).getByText(/does not publish, schedule, upload media, call platform providers, send Gmail, send SMS/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Approve Copy & Next/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/social-1/approve'),
        expect.objectContaining({ method: 'POST' }),
      )
    })
    await waitFor(() => {
      expect(mocks.push).toHaveBeenCalledWith('/admin/social-content/social-2?step=copy')
    })
  })

  it('shows the complete single-image asset in the LinkedIn preview without cropping', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        item: {
          ...baseItem,
          image_url: 'https://example.com/framework.png',
        },
      }),
    })))

    renderAtStep('copy')

    const image = await screen.findByAltText('Deterministic AmaduTown review asset')
    expect(image.className).toContain('object-contain')
    expect(image.className).not.toContain('object-cover')
    expect(image.parentElement?.className).toContain('aspect-[4/5]')
    const optimizedImageUrl = new URL(image.getAttribute('src') ?? '', 'https://portfolio.test').searchParams.get('url')
    expect(decodeURIComponent(optimizedImageUrl ?? '')).toContain('v=2026-06-12T10:05:00.000Z')
  })

  it('preserves the full 16:9 carousel cover in the LinkedIn preview', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        item: {
          ...baseItem,
          content_format: 'carousel',
          carousel_slide_urls: ['https://example.com/agentified-poster.webp'],
        },
      }),
    })))

    renderAtStep('visuals')

    const image = await screen.findByAltText('Carousel cover')
    expect(image.className).toContain('object-contain')
    expect(image.className).not.toContain('object-cover')
    expect(image.parentElement?.className).toContain('aspect-video')
  })

  it('writes out campaign acronyms before approval and captures reject feedback for iteration', async () => {
    const calendarItem = {
      ...baseItem,
      status: 'draft',
      reviewed_by: null,
      post_text: 'S.A.M. moves the work. AMINA governs the work.',
      cta_text: 'Read Agentified.',
      rag_context: {
        source: 'social_content_calendar_authorization',
        source_type: 'social_content_calendar_item',
        calendar_item_id: 'calendar-1',
        campaign_id: 'campaign-1',
        campaign_name: 'Agentified launch',
        planned_angle: 'From SAM to AMINA',
        publish_gate: 'draft_only',
        external_execution_enabled: false,
      },
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/admin/social-content?status=all')) {
        return {
          ok: true,
          json: async () => ({ items: [calendarItem] }),
        } as Response
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({ item: { ...calendarItem, ...body } }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: calendarItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('confirm', vi.fn(() => true))

    renderAtStep('copy')

    expect(await screen.findByText('Copy readiness')).toBeInTheDocument()
    expect(screen.getByText('Signals, Alignment, Momentum (SAM) · Accelerated product discipline')).toBeInTheDocument()
    expect(screen.getByText('Align, Map, Instrument, Negotiate, and Audit (AMINA) · Agentified trust loop')).toBeInTheDocument()
    expect(screen.getAllByText('Needs expansion').length).toBe(2)
    expect(screen.getByRole('button', { name: /Approve Copy/i })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: /Write out known acronyms/i }))

    expect(screen.getByDisplayValue('Signals, Alignment, Momentum (SAM) moves the work. Align, Map, Instrument, Negotiate, and Audit (AMINA) governs the work.')).toBeInTheDocument()
    expect(screen.queryByText('Copy readiness')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Approve Copy/i })).not.toBeDisabled()

    expect(screen.queryByLabelText('Revision feedback for Shaka')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Reject$/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Reject with Feedback/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Request Revision/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Reject$/i }))
    expect(screen.getByRole('button', { name: /Cancel feedback/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Request Revision/i })).toBeDisabled()
    expect(within(screen.getByText('Copy Review Decision').closest('section') as HTMLElement).getByText(/Add feedback and choose Request Revision for Shaka, or choose Reject again to reject without comments/i)).toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).queryByText(/Add feedback and choose Request Revision for Shaka/i)).not.toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).getByText('Complete the copy decision in the gate below.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Cancel feedback/i }))
    expect(screen.queryByLabelText('Revision feedback for Shaka')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /^Reject$/i }))
    fireEvent.change(screen.getByLabelText('Revision feedback for Shaka'), {
      target: { value: 'The framework reference is clear now, but the opening still needs a more concrete scene.' },
    })
    expect(screen.getByRole('button', { name: /Request Revision/i })).not.toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /Request Revision/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/social-1'),
        expect.objectContaining({ method: 'PUT' }),
      )
    })
    const rejectCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    const body = JSON.parse(String(rejectCall?.[1]?.body))
    expect(body.status).toBe('rejected')
    expect(body.rag_context.content_calibration.status).toBe('revision_requested')
    expect(body.rag_context.content_calibration.operator_feedback.revision_request).toContain('concrete scene')
    expect(body.rag_context.content_calibration.revision_requests[0]).toMatchObject({
      previous_status: 'draft',
      action: 'reject_with_feedback',
    })
    expect(body.admin_notes).toContain('Copy rejected')
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/calibration-revision'))).toBe(false)
  })

  it('allows copy rejection without optional feedback or calibration metadata', async () => {
    const calendarItem = {
      ...baseItem,
      status: 'draft',
      reviewed_by: null,
      post_text: 'This draft needs a clearer reason to exist.',
      cta_text: 'Review the operating loop.',
      rag_context: {
        source: 'social_content_calendar_authorization',
        source_type: 'social_content_calendar_item',
        calendar_item_id: 'calendar-1',
        campaign_id: 'campaign-1',
        campaign_name: 'Agentified launch',
        publish_gate: 'draft_only',
        external_execution_enabled: false,
      },
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/admin/social-content?status=all')) {
        return {
          ok: true,
          json: async () => ({ items: [calendarItem] }),
        } as Response
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({ item: { ...calendarItem, ...body } }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: calendarItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('confirm', vi.fn(() => true))

    renderAtStep('copy')

    const decisionGate = await screen.findByText('Copy Review Decision')
    const gateSection = decisionGate.closest('section')
    expect(gateSection).not.toBeNull()
    expect(within(gateSection as HTMLElement).getByRole('button', { name: /^Reject$/i })).toBeInTheDocument()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /Reject with Feedback/i })).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /Request Revision/i })).not.toBeInTheDocument()
    fireEvent.click(within(gateSection as HTMLElement).getByRole('button', { name: /^Reject$/i }))
    expect(screen.getByLabelText('Revision feedback for Shaka')).toBeInTheDocument()
    expect(within(gateSection as HTMLElement).getByRole('button', { name: /Request Revision/i })).toBeDisabled()
    expect(within(gateSection as HTMLElement).getByText(/Add feedback and choose Request Revision for Shaka/i)).toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).queryByText(/Add feedback and choose Request Revision for Shaka/i)).not.toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).getByText('Complete the copy decision in the gate below.')).toBeInTheDocument()

    fireEvent.click(within(gateSection as HTMLElement).getByRole('button', { name: /^Reject$/i }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/social-1'),
        expect.objectContaining({ method: 'PUT' }),
      )
    })
    const rejectCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    const body = JSON.parse(String(rejectCall?.[1]?.body))
    expect(body.status).toBe('rejected')
    expect(body.rag_context).toBeUndefined()
    expect(body.admin_notes).toContain('Copy rejected')
    expect(screen.queryByText('Add revision feedback before rejecting copy.')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(within(gateSection as HTMLElement).getByText('Copy: Rejected')).toBeInTheDocument()
    })
    expect(within(gateSection as HTMLElement).queryByText('Copy: In review')).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).getByRole('button', { name: 'Rejected' })).toBeDisabled()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /^Reject$/i })).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /Request Revision/i })).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /Approve Copy/i })).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).getByText(/Copy rejection is recorded/i)).toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).queryByText(/The copy decision is recorded as rejected/i)).not.toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).getByText('Edit the draft, then use Return to Copy Review to make it reviewable again.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/calibration-revision'))).toBe(false)
  })

  it('saves optional copy rejection feedback for Shaka without generating a revision', async () => {
    const calendarItem = {
      ...baseItem,
      status: 'draft',
      reviewed_by: null,
      post_text: 'This draft needs a clearer reason to exist.',
      cta_text: 'Review the operating loop.',
      rag_context: {
        source: 'social_content_calendar_authorization',
        source_type: 'social_content_calendar_item',
        calendar_item_id: 'calendar-1',
        campaign_id: 'campaign-1',
        campaign_name: 'Agentified launch',
        publish_gate: 'draft_only',
        external_execution_enabled: false,
      },
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/admin/social-content?status=all')) {
        return {
          ok: true,
          json: async () => ({ items: [calendarItem] }),
        } as Response
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({ item: { ...calendarItem, ...body } }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: calendarItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('confirm', vi.fn(() => true))

    renderAtStep('copy')

    const decisionGate = await screen.findByText('Copy Review Decision')
    const gateSection = decisionGate.closest('section')
    expect(gateSection).not.toBeNull()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /Request Revision/i })).not.toBeInTheDocument()
    fireEvent.click(within(gateSection as HTMLElement).getByRole('button', { name: /^Reject$/i }))
    expect(screen.getByLabelText('Revision feedback for Shaka')).toBeInTheDocument()
    expect(within(gateSection as HTMLElement).getByRole('button', { name: /Request Revision/i })).toBeDisabled()
    expect(within(screen.getByLabelText('Current review action')).queryByText(/Add feedback and choose Request Revision for Shaka/i)).not.toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).getByText('Complete the copy decision in the gate below.')).toBeInTheDocument()

    const feedback = 'Keep the topic, but add the Slack canary context and name the revision path Shaka should take next.'
    fireEvent.change(screen.getByLabelText('Revision feedback for Shaka'), {
      target: { value: feedback },
    })
    expect(within(gateSection as HTMLElement).getByRole('button', { name: /Request Revision/i })).not.toBeDisabled()
    fireEvent.click(within(gateSection as HTMLElement).getByRole('button', { name: /Request Revision/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/social-1'),
        expect.objectContaining({ method: 'PUT' }),
      )
    })
    const rejectCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    const body = JSON.parse(String(rejectCall?.[1]?.body))
    expect(body.status).toBe('rejected')
    expect(body.rag_context.content_calibration.status).toBe('revision_requested')
    expect(body.rag_context.content_calibration.operator_feedback.revision_request).toBe(feedback)
    expect(body.rag_context.content_calibration.approval_rejection.reason).toBe(feedback)
    expect(body.rag_context.content_calibration.revision_requests[0]).toMatchObject({
      previous_status: 'draft',
      request: feedback,
      action: 'reject_with_feedback',
    })
    expect(body.admin_notes).toContain('Copy rejected')
    await waitFor(() => {
      expect(within(gateSection as HTMLElement).getByText('Copy: Rejected')).toBeInTheDocument()
    })
    expect(within(gateSection as HTMLElement).queryByText('Copy: In review')).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).getByRole('button', { name: 'Rejected' })).toBeDisabled()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /^Reject$/i })).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /Request Revision/i })).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).queryByRole('button', { name: /Approve Copy/i })).not.toBeInTheDocument()
    expect(within(gateSection as HTMLElement).getByText(/Copy rejection is recorded/i)).toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).queryByText(/The copy decision is recorded as rejected/i)).not.toBeInTheDocument()
    expect(within(screen.getByLabelText('Current review action')).getByText('Edit the draft, then use Return to Copy Review to make it reviewable again.')).toBeInTheDocument()
    expect(screen.queryByText('Copy rejected with revision feedback.')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/calibration-revision'))).toBe(false)
  })

  it('lets the operator add a reusable calibration reference to the feedback packet', async () => {
    const draftItem = {
      ...baseItem,
      status: 'draft',
      reviewed_by: null,
    }
    const calibrationReference = {
      id: 'linkedin-builder-insight-production-readiness',
      platform: 'linkedin',
      label: 'Builder insight: production readiness',
      source_type: 'voice_guide_reference',
      content_pillar: 'AI and product management',
      post_excerpt: 'Anyone can build an app right now.\n\nThat speed does not give you production readiness.',
      engagement_signal: 'Approved voice-guide reference. Measured LinkedIn engagement has not been imported yet.',
      why_it_worked: 'It starts with a concrete builder reality, names the tools, then moves into operational risk.',
      claim_boundaries: ['Do not overstate production readiness.'],
      provenance: 'docs/linkedin-voice.md',
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/calibration-library')) {
        return {
          ok: true,
          json: async () => ({
            references: [calibrationReference],
            source: 'approved_calibration_library',
            side_effects: {
              provider_generation: false,
              publish: false,
              schedule: false,
              external_post: false,
            },
          }),
        } as Response
      }
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [topicBacklogItem] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: draftItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('context')

    fireEvent.click(await screen.findByText('Content calibration'))
    expect(await screen.findByText('Reusable calibration library')).toBeInTheDocument()
    const referenceCard = screen.getByText('Builder insight: production readiness').closest('.rounded-lg')
    expect(referenceCard).toBeTruthy()
    fireEvent.click(within(referenceCard as HTMLElement).getByRole('button', { name: 'Add fields' }))

    expect(screen.getByDisplayValue('Builder insight: production readiness (docs/linkedin-voice.md)')).toBeInTheDocument()
    expect(screen.getByDisplayValue(/Anyone can build an app right now/)).toBeInTheDocument()
    expect(screen.getByDisplayValue(/Approved voice-guide reference/)).toBeInTheDocument()
    expect(screen.getByDisplayValue('Do not overstate production readiness.')).toBeInTheDocument()
    expect(within(referenceCard as HTMLElement).getByRole('button', { name: 'Added fields' })).toBeDisabled()
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/admin/social-content/calibration-library?platform=linkedin'),
      expect.objectContaining({
        headers: { Authorization: 'Bearer admin-token' },
      }),
    )
  })

  it('lets the operator select a gold reference for Shaka comparison before revision', async () => {
    const draftItem = {
      ...baseItem,
      status: 'draft',
      reviewed_by: null,
      post_text: 'This draft starts too generic and needs a stronger point of view.',
    }
    const goldReference = {
      id: 'portfolio-social-gold-1',
      platform: 'linkedin',
      label: 'Gold standard · Founder operating lesson',
      source_type: 'portfolio_content_history',
      curation_status: 'gold_standard',
      content_pillar: 'AI and product management',
      post_excerpt: 'I learned the hard way that software only matters when it lowers the load.',
      engagement_signal: 'Operator marked as a reusable gold-standard post. Strong comments from builders.',
      why_it_worked: 'It opened from lived operational pressure before naming the framework.',
      claim_boundaries: ['Keep the story source-safe.'],
      provenance: 'Portfolio Social Content history',
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/calibration-library')) {
        return {
          ok: true,
          json: async () => ({
            references: [goldReference],
            source: 'approved_calibration_library',
            side_effects: {
              provider_generation: false,
              publish: false,
              schedule: false,
              external_post: false,
            },
          }),
        } as Response
      }
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [topicBacklogItem] }),
        } as Response
      }
      if (url.includes('/calibration-revision')) {
        return {
          ok: true,
          json: async () => ({
            item: {
              ...draftItem,
              post_text: 'Revised draft shaped by the selected benchmark.',
              rag_context: {
                ...draftItem.rag_context,
                content_calibration: {
                  status: 'revision_generated',
                },
              },
            },
          }),
        } as Response
      }
      if (init?.method === 'PUT') {
        return {
          ok: true,
          json: async () => ({ item: draftItem }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: draftItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('context')

    fireEvent.click(await screen.findByText('Content calibration'))
    const referenceCard = await screen.findByText('Gold standard · Founder operating lesson')
    fireEvent.click(within(referenceCard.closest('.rounded-lg') as HTMLElement).getByRole('button', { name: 'Compare' }))

    expect(await screen.findByText('Side-by-side comparison packet')).toBeInTheDocument()
    expect(screen.getByText(/including 1 gold-standard reference/)).toBeInTheDocument()
    expect(screen.getAllByText(/This draft starts too generic/).length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: /Revise with feedback/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/social-1/calibration-revision'),
        expect.objectContaining({ method: 'POST' }),
      )
    })
    const revisionCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/calibration-revision'))
    const revisionBody = JSON.parse(String(revisionCall?.[1]?.body))
    expect(revisionBody.operator_feedback.comparison_reference_ids).toEqual(['portfolio-social-gold-1'])
    expect(revisionBody.operator_feedback.comparison_brief).toContain('Gold standard · Founder operating lesson')
    expect(revisionBody.operator_feedback.success_examples[0]).toMatchObject({
      reference_id: 'portfolio-social-gold-1',
      curation_status: 'gold_standard',
    })
  })

  it('lets the operator mark an approved post as a gold-standard calibration reference', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/calibration-library')) {
        return {
          ok: true,
          json: async () => ({
            references: [],
            source: 'approved_calibration_library',
            side_effects: {
              provider_generation: false,
              publish: false,
              schedule: false,
              external_post: false,
            },
          }),
        } as Response
      }
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [topicBacklogItem] }),
        } as Response
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            item: {
              ...baseItem,
              rag_context: body.rag_context,
            },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: baseItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('context')

    fireEvent.click(await screen.findByText('Content calibration'))
    const markButton = await screen.findByRole('button', { name: /Mark gold standard/i })
    fireEvent.click(markButton)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Gold standard/i })).toBeDisabled()
    })
    const putCall = fetchMock.mock.calls.find(([url, init]) => (
      String(url).includes('/api/admin/social-content/social-1') && init?.method === 'PUT'
    ))
    expect(putCall).toBeTruthy()
    const putBody = JSON.parse(String(putCall?.[1]?.body))
    expect(putBody.rag_context.content_calibration.reference_curation).toMatchObject({
      gold_standard: true,
      reason: 'Operator marked this approved Social Content item as a reusable calibration reference.',
    })
    expect(putBody.rag_context.content_calibration.reference_curation.marked_at).toBeTruthy()
  })

  it('shows production assets and blocks publish readiness while redaction is unresolved', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        item: {
          ...baseItem,
          rag_context: {
            ...baseItem.rag_context,
            production_assets: {
              version: 'social_production_assets_v2',
              status: 'review_ready',
              references: { open_brain: ['memory-1'], public_sources: [], placement_guidance: [] },
              chronicle_evidence: {
                ingestion_mode: 'direct_scoped_review',
                scope: { approved: true, source: 'social_content_detail', window_label: 'current review' },
                proposals: [{ id: 'note-1', note: 'Raw Chronicle note.', sensitivity: 'needs_redaction_review' }],
                boundary: 'Review only.',
              },
              illustration: { status: 'prompt_ready', image_prompt: 'Prompt', framework_visual_type: 'architecture' },
              app_screenshot_carousel: { status: 'recommended', routes: [{ route: '/admin/social-content/social-1', label: 'Review' }], existing_asset_count: 0 },
              broll: { status: 'matched', hints: ['admin'], assets: [{ id: 'asset-1' }] },
              video_script: { status: 'draft_ready', title: 'Video', script_text: 'Script', broll_hints: ['admin'] },
              video_redaction_manifest: {
                policy: 'hard_gate_auto_blur_first',
                status: 'requires_review',
                unresolved_count: 1,
                publish_blocker: 'Video privacy review required: 1 redaction item unresolved.',
                items: [{
                  id: 'item-1',
                  issue_type: 'email',
                  source: 'chronicle',
                  original_asset: { label: 'Chronicle evidence', url_or_path: null },
                  redacted_asset: null,
                  timestamp_ranges: [{ start_ms: 0, end_ms: 4000 }],
                  bounding_boxes: [{ x: 0, y: 0, width: 1, height: 1, label: 'full frame' }],
                  proposed_action: 'auto_blur',
                  confidence: 0.98,
                  reviewer_decision: null,
                  status: 'pending',
                  evidence: 'vambah@example.com',
                }],
              },
              visual_qa: { status: 'required', checklist: ['Review privacy.'] },
            },
          },
        },
      }),
    })))

    renderAtStep('visuals')

    expect(await screen.findByText('Next: media package')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Next: media package'))
    expect(screen.getAllByText('Asset packet: In review').length).toBeGreaterThan(1)
    expect(screen.getAllByText('Privacy: Blocked').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Approve Asset Packet/i })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: /Reject Asset Packet/i })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: /Approve Privacy Review/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Reject Privacy Review/i })).not.toBeDisabled()
    expect(screen.queryByPlaceholderText('What privacy issue still needs redaction or review?')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Reject Privacy Review/i }))
    expect(screen.getByRole('button', { name: /Submit Rejection/i })).toBeDisabled()
    fireEvent.change(screen.getByPlaceholderText('What privacy issue still needs redaction or review?'), {
      target: { value: 'The Chronicle clip still exposes private notes.' },
    })
    expect(screen.getByRole('button', { name: /Submit Rejection/i })).not.toBeDisabled()
    expect(screen.getAllByText('Video privacy review required').length).toBeGreaterThan(0)
    expect(screen.getByText('Approve Blur')).toBeInTheDocument()
    expect(screen.getByText('Reject Clip')).toBeInTheDocument()
    expect(screen.queryByText('Publish immediately after approval')).not.toBeInTheDocument()
  })

  it('stores explicit section gate decisions in rag_context', async () => {
    const itemWithVisual = {
      ...baseItem,
      content_format: 'carousel',
      carousel_slide_urls: ['https://example.com/slide-1.png'],
      carousel_pdf_url: 'https://example.com/carousel.pdf',
    }
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            item: {
              ...itemWithVisual,
              ...body,
            },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: itemWithVisual }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('visuals')

    expect(await screen.findByText('Visual Production')).toBeInTheDocument()
    expect(screen.getAllByText('Visual assets: In review').length).toBeGreaterThan(0)
    expect(screen.queryByPlaceholderText('What must change before the visual assets are approved?')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Approve Visuals/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/social-1'),
        expect.objectContaining({ method: 'PUT' }),
      )
    })
    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(putCall).toBeTruthy()
    const putBody = JSON.parse(String(putCall?.[1]?.body))
    expect(putBody.rag_context.section_gate_reviews.visual_assets.status).toBe('approved')
    expect(putBody.rag_context.section_gate_reviews.visual_assets.note).toBeNull()
    await waitFor(() => {
      expect(screen.getAllByText('Visual assets: Approved').length).toBeGreaterThan(1)
    })
    expect(screen.getByRole('button', { name: /Retry export/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Re-render/i })).not.toBeInTheDocument()
  })

  it('reveals a rejection note only after reject is selected', async () => {
    const itemWithVisual = {
      ...baseItem,
      image_url: 'https://example.com/framework.png',
    }
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            item: {
              ...itemWithVisual,
              ...body,
            },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: itemWithVisual }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('visuals')

    expect(await screen.findByText('Visual Production')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('What must change before the visual assets are approved?')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Reject Visuals/i }))
    expect(screen.getByPlaceholderText('What must change before the visual assets are approved?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Submit Rejection/i })).toBeDisabled()
    fireEvent.change(screen.getByPlaceholderText('What must change before the visual assets are approved?'), {
      target: { value: 'Move Proof out of the headline area.' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Submit Rejection/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/social-1'),
        expect.objectContaining({ method: 'PUT' }),
      )
    })
    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    const putBody = JSON.parse(String(putCall?.[1]?.body))
    expect(putBody.rag_context.section_gate_reviews.visual_assets.status).toBe('rejected')
    expect(putBody.rag_context.section_gate_reviews.visual_assets.note).toBe('Move Proof out of the headline area.')
    expect(putBody.rag_context.section_gate_reviews.visual_assets.repair_status).toBe('requested')
    expect(putBody.rag_context.section_gate_reviews.visual_assets.repair_requested_at).toBeTruthy()
    await waitFor(() => {
      expect(screen.getAllByText('Visual assets: Rejected').length).toBeGreaterThan(1)
    })
    expect(screen.getByText('Visual assets revision in progress')).toBeInTheDocument()
    expect(screen.getByText('Controls are locked until the revised section is returned for review.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Rejected' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Approve Visuals/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Render unavailable/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /App screenshot carousel/i })).toBeDisabled()
  })

  it('locks asset packet actions while a rejected section is awaiting repair', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        item: {
          ...baseItem,
          rag_context: {
            ...baseItem.rag_context,
            section_gate_reviews: {
              asset_packet: {
                status: 'rejected',
                decided_at: '2026-06-18T14:00:00.000Z',
                note: 'Add the missing b-roll evidence before review.',
                repair_status: 'requested',
                repair_requested_at: '2026-06-18T14:00:00.000Z',
              },
            },
          },
        },
      }),
    })))

    renderAtStep('visuals')

    fireEvent.click(await screen.findByText('Next: media package'))
    expect(await screen.findByText('Asset packet revision in progress')).toBeInTheDocument()
    expect(screen.getAllByText('Asset packet: Rejected').length).toBeGreaterThan(1)
    expect(screen.getByText('Controls are locked until the revised section is returned for review.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Prepare Asset Packet/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Rejected' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Approve Asset Packet/i })).toBeDisabled()
  })

  it('reverts approval with revision feedback before generating the next draft', async () => {
    const feedback = 'Make the opening less abstract and show a clearer operational example.'
    const triggeringEvent = 'I just finished reviewing the Social Content approval workflow after the carousel handoff broke down.'
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        return {
          ok: true,
          json: async () => ({
            item: {
              ...baseItem,
              ...body,
              status: 'rejected',
            },
          }),
        } as Response
      }
      if (url.includes('/calibration-revision')) {
        return {
          ok: true,
          json: async () => ({
            item: {
              ...baseItem,
              status: 'draft',
              post_text: 'Revised draft from Shaka.',
              cta_text: 'What would make this clearer?',
              hashtags: ['#AgentOps'],
              image_prompt: 'Updated visual prompt.',
              admin_notes: 'Calibration revision generated.',
            },
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: baseItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('copy')

    expect(await screen.findByText('Post Text')).toBeInTheDocument()
    expect(screen.queryByText('Request copy revision')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Triggering event or recent proof')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Request Revision/i }))
    const triggeringEventInput = screen.getByLabelText('Triggering event or recent proof')
    expect(triggeringEventInput).toBeTruthy()
    fireEvent.change(triggeringEventInput as HTMLTextAreaElement, {
      target: { value: triggeringEvent },
    })
    fireEvent.change(screen.getByLabelText('Revision feedback for Shaka'), {
      target: { value: feedback },
    })
    fireEvent.click(screen.getByRole('button', { name: /Request Revision/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/social-content/social-1/calibration-revision'),
        expect.objectContaining({ method: 'POST' }),
      )
    })
    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')
    expect(putCall).toBeTruthy()
    const putBody = JSON.parse(String(putCall?.[1]?.body))
    expect(putBody.status).toBe('rejected')
    expect(putBody.rag_context.content_calibration.operator_feedback.triggering_event).toBe(triggeringEvent)
    expect(putBody.rag_context.content_calibration.operator_feedback.revision_request).toBe(feedback)
    expect(putBody.rag_context.content_calibration.approval_reversal.reason).toBe(feedback)

    const revisionCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/calibration-revision'))
    const revisionBody = JSON.parse(String(revisionCall?.[1]?.body))
    expect(revisionBody.operator_feedback.triggering_event).toBe(triggeringEvent)
    expect(revisionBody.operator_feedback.revision_request).toBe(feedback)
    expect(await screen.findByDisplayValue('Revised draft from Shaka.')).toBeInTheDocument()
  })

  it('projects imported comments on the Social Content detail status step', async () => {
    const commentItem = {
      ...baseItem,
      rag_context: {
        ...baseItem.rag_context,
      },
    }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments')) {
        return {
          ok: true,
          json: async () => ({
            comments: [{
              id: 'comment-1',
              socialContentId: 'social-1',
              platform: 'linkedin',
              authorDisplayName: 'Potential Client',
              body: 'Can this help our nonprofit intake?',
              status: 'needs_qa',
              classification: {
                label: 'buying lead intent',
                priority: 'high',
                reason: 'Direct service question',
              },
              providerCommentId: 'urn:li:comment:1',
              draftReply: 'Yes, it can help triage intake while keeping a human approval gate.',
              approvalState: 'drafted',
              providerPermalink: 'https://linkedin.example/comment/1',
              providerCapability: {
                provider: 'linkedin',
                automaticReply: false,
                verified: false,
                humanGateSatisfied: false,
                blocker: 'LinkedIn reply adapter is not verified.',
                recoveryPath: 'Reply manually from LinkedIn.',
              },
              actionHistory: [{
                action: 'draft_response',
                at: '2026-08-06T12:00:00.000Z',
                by: 'admin-user',
                note: 'Drafted for QA.',
              }],
              postLabel: 'Agentified Episode 1',
              postExcerpt: 'Original post copy',
            }],
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: commentItem }),
      } as Response
    }))

    renderAtStep('status')

    expect(await screen.findByText('Comment response panel')).toBeInTheDocument()
    expect(screen.getByText('Potential Client')).toBeInTheDocument()
    expect(screen.getByText('Can this help our nonprofit intake?')).toBeInTheDocument()
    expect(screen.getByText('Blocked/manual provider')).toBeInTheDocument()
    expect(screen.getByText('LinkedIn reply adapter is not verified.')).toBeInTheDocument()
    expect(screen.getByText('drafted')).toBeInTheDocument()
    expect(screen.getByText('urn:li:comment:1')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Provider comment/i })).toHaveAttribute('href', 'https://linkedin.example/comment/1')
    expect(screen.getByRole('button', { name: /^Submit$/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /^Approve$/i })).not.toBeDisabled()
  })

  it('refreshes YouTube comments through the governed endpoint when zero comments are fetched', async () => {
    const youtubeItem = {
      ...baseItem,
      platform: 'youtube',
      target_platforms: ['youtube'],
      publishes: [commentPublish('youtube')],
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments')) {
        return {
          ok: true,
          json: async () => ({ comments: [] }),
        } as Response
      }
      if (url.includes('/engagement/refresh')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            platform: 'youtube',
            content_id: 'social-1',
            provider: 'youtube_data_api',
            fetched: 0,
            upserted: 0,
            skipped: 0,
            errors: [],
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: youtubeItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    const refreshButton = await screen.findByRole('button', { name: 'Refresh comments' })
    fireEvent.click(refreshButton)

    await screen.findByRole('heading', { name: 'Comment refresh completed' })
    expect(screen.getByText('Governed comment ingestion completed. The canonical comment projection has been reloaded.')).toBeInTheDocument()
    expect(screen.getByText('youtube_data_api')).toBeInTheDocument()
    expect(screen.getByText('Upserted')).toBeInTheDocument()
    expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(3)

    const refreshCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/engagement/refresh'))
    expect(refreshCall?.[1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(String(refreshCall?.[1]?.body))).toEqual({
      platform: 'youtube',
      content_id: 'social-1',
      publish_id: commentPublish('youtube').id,
      limit: 20,
    })
    expect(fetchMock.mock.calls.some(([url, init]) => (
      String(url).includes('/engagement/comments') && init?.method === 'POST'
    ))).toBe(false)
  })

  it('reloads the canonical comment projection after a successful YouTube import', async () => {
    const youtubeItem = {
      ...baseItem,
      platform: 'youtube',
      target_platforms: ['youtube'],
      publishes: [commentPublish('youtube')],
    }
    let commentProjectionLoads = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments') && init?.method !== 'POST') {
        commentProjectionLoads += 1
        return {
          ok: true,
          json: async () => ({
            comments: commentProjectionLoads > 1
              ? [{
                id: 'youtube-comment-1',
                socialContentId: 'social-1',
                platform: 'youtube',
                authorDisplayName: 'YouTube Viewer',
                body: 'This imported comment should show after refresh.',
                status: 'new',
                classification: {
                  label: 'general',
                  priority: 'medium',
                  reason: 'Fresh import',
                },
                providerCommentId: 'yt-comment-1',
                draftReply: null,
                approvalState: 'none',
                providerPermalink: 'https://youtube.example/comment/1',
                providerCapability: {
                  provider: 'youtube',
                  automaticReply: false,
                  verified: false,
                  humanGateSatisfied: false,
                  blocker: 'YouTube reply provider remains manual.',
                  recoveryPath: 'Reply manually in YouTube Studio.',
                },
                actionHistory: [],
                postLabel: 'YouTube post',
                postExcerpt: 'Original YouTube description',
              }]
              : [],
          }),
        } as Response
      }
      if (url.includes('/engagement/refresh')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            platform: 'youtube',
            content_id: 'social-1',
            provider: 'youtube_data_api',
            fetched: 1,
            upserted: 1,
            skipped: 0,
            errors: [],
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: youtubeItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    fireEvent.click(await screen.findByRole('button', { name: 'Refresh comments' }))

    expect(await screen.findByText('This imported comment should show after refresh.')).toBeInTheDocument()
    expect(commentProjectionLoads).toBeGreaterThanOrEqual(2)
    expect(screen.getByRole('heading', { name: 'Comment refresh completed' })).toBeInTheDocument()
  })

  it('shows a partial YouTube refresh warning while reloading imported comments', async () => {
    const youtubeItem = {
      ...baseItem,
      platform: 'youtube',
      target_platforms: ['youtube'],
      publishes: [commentPublish('youtube')],
    }
    let commentProjectionLoads = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments') && init?.method !== 'POST') {
        commentProjectionLoads += 1
        return {
          ok: true,
          json: async () => ({
            comments: commentProjectionLoads > 1
              ? [{
                id: 'youtube-comment-partial-1',
                socialContentId: 'social-1',
                platform: 'youtube',
                authorDisplayName: 'Partial Import Viewer',
                body: 'This comment imported before the endpoint warning.',
                status: 'new',
                classification: {
                  label: 'general',
                  priority: 'medium',
                  reason: 'Partial import still yielded a comment',
                },
                providerCommentId: 'yt-comment-partial-1',
                draftReply: null,
                approvalState: 'none',
                providerPermalink: 'https://youtube.example/comment/partial-1',
                providerCapability: {
                  provider: 'youtube',
                  automaticReply: false,
                  verified: false,
                  humanGateSatisfied: false,
                  blocker: 'YouTube reply provider remains manual.',
                  recoveryPath: 'Reply manually in YouTube Studio.',
                },
                actionHistory: [],
                postLabel: 'YouTube post',
                postExcerpt: 'Original YouTube description',
              }]
              : [],
          }),
        } as Response
      }
      if (url.includes('/engagement/refresh')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            status: 'partial',
            platform: 'youtube',
            content_id: 'social-1',
            provider: 'youtube_data_api',
            fetched: 2,
            upserted: 1,
            skipped: 1,
            errors: [{
              code: 'youtube_scope_warning',
              message: 'One YouTube comment page could not be fetched because the OAuth scope expired.',
            }],
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: youtubeItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    fireEvent.click(await screen.findByRole('button', { name: 'Refresh comments' }))

    expect(await screen.findByRole('heading', { name: 'Comment refresh partially completed' })).toBeInTheDocument()
    expect(screen.getByText('Endpoint warnings')).toBeInTheDocument()
    expect(screen.getByText('One YouTube comment page could not be fetched because the OAuth scope expired.')).toBeInTheDocument()
    expect(screen.getByText(/Check provider authorization, YouTube scope, publication reconciliation, and the ingestion lane before retrying./i)).toBeInTheDocument()
    expect(screen.getByText('youtube_data_api')).toBeInTheDocument()
    expect(screen.getAllByText('2').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(2)
    expect(await screen.findByText('This comment imported before the endpoint warning.')).toBeInTheDocument()
    expect(commentProjectionLoads).toBeGreaterThanOrEqual(2)
    expect(screen.queryByRole('heading', { name: 'Comment refresh completed' })).not.toBeInTheDocument()
  })

  it('shows recovery guidance when the governed YouTube refresh endpoint returns an error', async () => {
    const youtubeItem = {
      ...baseItem,
      platform: 'youtube',
      target_platforms: ['youtube'],
      publishes: [commentPublish('youtube')],
    }
    const longScopeError = 'YouTube Data API scope missing for this authenticated preview account, publication reconciliation could not verify the provider video, and the ingestion lane must repair provider authorization before another refresh attempt.'
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments')) {
        return {
          ok: true,
          json: async () => ({ comments: [] }),
        } as Response
      }
      if (url.includes('/engagement/refresh')) {
        return {
          ok: false,
          status: 403,
          json: async () => ({
            error: longScopeError,
            provider: 'youtube_data_api',
            fetched: 0,
            upserted: 0,
            skipped: 0,
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: youtubeItem }),
      } as Response
    }))

    renderAtStep('status')

    fireEvent.click(await screen.findByRole('button', { name: 'Refresh comments' }))

    expect(await screen.findByRole('heading', { name: 'Comment refresh blocked' })).toBeInTheDocument()
    expect(screen.getByText(new RegExp(longScopeError))).toBeInTheDocument()
    expect(screen.getByText(/Check provider authorization, YouTube scope, publication reconciliation, and the ingestion lane before retrying./i)).toBeInTheDocument()
    expect(screen.getByText('youtube_data_api')).toBeInTheDocument()
  })

  it('runs governed Instagram comment refresh through the shared ingestion endpoint', async () => {
    const instagramItem = {
      ...baseItem,
      platform: 'instagram',
      target_platforms: ['instagram'],
      publishes: [commentPublish('instagram')],
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments')) {
        return {
          ok: true,
          json: async () => ({ comments: [] }),
        } as Response
      }
      if (url.includes('/engagement/refresh')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            platform: 'instagram',
            content_id: 'social-1',
            provider: 'meta_graph_api',
            fetched: 0,
            upserted: 0,
            skipped: 0,
            errors: [],
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: instagramItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    fireEvent.click(await screen.findByRole('button', { name: 'Refresh comments' }))

    expect(await screen.findByRole('heading', { name: 'Comment refresh completed' })).toBeInTheDocument()
    expect(screen.getByText('meta_graph_api')).toBeInTheDocument()
    const refreshCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/engagement/refresh'))
    expect(refreshCall?.[1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(String(refreshCall?.[1]?.body))).toEqual({
      platform: 'instagram',
      content_id: 'social-1',
      publish_id: commentPublish('instagram').id,
      limit: 20,
    })
  })

  it('targets an exact Facebook publish from an Instagram-primary queue item', async () => {
    const facebookPublish = commentPublish('facebook', 'd8a8bb5b-dd1d-4e4b-8568-64917fbb1f3a')
    const instagramPublish = commentPublish('instagram', '22222222-2222-4222-8222-222222222222')
    const mixedItem = {
      ...baseItem,
      platform: 'instagram',
      target_platforms: ['instagram', 'facebook'],
      publishes: [instagramPublish, facebookPublish],
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) return { ok: true, json: async () => ({ items: [] }) } as Response
      if (url.includes('/engagement/comments')) return { ok: true, json: async () => ({ comments: [] }) } as Response
      if (url.includes('/engagement/refresh')) return {
        ok: true,
        json: async () => ({
          ok: true,
          platform: 'facebook',
          publish_id: facebookPublish.id,
          provider: 'meta_graph',
          status: 'succeeded',
          fetched: 0,
          upserted: 0,
          skipped: 0,
          errors: [],
        }),
      } as Response
      return { ok: true, json: async () => ({ item: mixedItem }) } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    const refreshButton = await screen.findByRole('button', { name: 'Refresh comments' })
    expect(refreshButton).toBeDisabled()
    expect(screen.getByText(/Choose one published platform row before refreshing/i)).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/engagement/refresh'))).toBe(false)

    fireEvent.change(screen.getByLabelText('Published destination for comment refresh'), {
      target: { value: facebookPublish.id },
    })
    fireEvent.change(screen.getByLabelText('Comment limit'), { target: { value: '5' } })
    expect(screen.getByText(/Selected: Facebook/)).toHaveTextContent('facebook-post-synthetic')
    expect(refreshButton).toBeEnabled()
    fireEvent.click(refreshButton)

    expect(await screen.findByRole('heading', { name: 'Comment refresh completed' })).toBeInTheDocument()
    const refreshCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/engagement/refresh'))
    expect(JSON.parse(String(refreshCall?.[1]?.body))).toEqual({
      platform: 'facebook',
      content_id: 'social-1',
      publish_id: facebookPublish.id,
      limit: 5,
    })
  })

  it('runs governed X comment refresh with the exact canonical publish row id', async () => {
    const xItem = {
      ...baseItem,
      platform: 'x',
      target_platforms: ['x'],
      publishes: [{
        id: '0ac0d839-0d8f-499d-8453-6cc1060991f1',
        content_id: 'e593ded0-6a5b-4777-a60c-94e9c8300429',
        platform: 'x',
        status: 'published',
        platform_post_id: '2085056671248765116',
        platform_post_url: 'https://x.com/amadutown/status/2085056671248765116',
        error_message: null,
        published_at: '2026-08-12T12:00:00.000Z',
        created_at: '2026-08-12T12:00:00.000Z',
        updated_at: '2026-08-12T12:00:00.000Z',
      }],
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments')) {
        return {
          ok: true,
          json: async () => ({ comments: [] }),
        } as Response
      }
      if (url.includes('/engagement/refresh')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            platform: 'x',
            content_id: 'e593ded0-6a5b-4777-a60c-94e9c8300429',
            publish_id: '0ac0d839-0d8f-499d-8453-6cc1060991f1',
            provider: 'x_api',
            status: 'succeeded',
            fetched: 0,
            upserted: 0,
            skipped: 1,
            cursor: {
              pages: 1,
              rootExcludedCount: 0,
              ownerExcludedCount: 1,
            },
            errors: [],
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: xItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    fireEvent.click(await screen.findByRole('button', { name: 'Refresh comments' }))

    expect(await screen.findByRole('heading', { name: 'Comment refresh completed with skipped items' })).toBeInTheDocument()
    expect(screen.getByText(/no inbound comment projection was created because 1 provider item was skipped/i)).toBeInTheDocument()
    expect(screen.getByText(/owner-authored X thread post was intentionally excluded/i)).toBeInTheDocument()
    expect(screen.getByText('x_api')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'X comment refresh is manual' })).not.toBeInTheDocument()
    const refreshCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/engagement/refresh'))
    expect(refreshCall?.[1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(String(refreshCall?.[1]?.body))).toEqual({
      platform: 'x',
      content_id: 'social-1',
      publish_id: '0ac0d839-0d8f-499d-8453-6cc1060991f1',
      limit: 20,
    })
  })

  it('keeps unsupported providers fail-closed without calling the governed refresh endpoint', async () => {
    const linkedinItem = {
      ...baseItem,
      platform: 'linkedin',
      target_platforms: ['linkedin'],
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments')) {
        return {
          ok: true,
          json: async () => ({ comments: [] }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: linkedinItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    expect(await screen.findByRole('button', { name: 'Refresh comments' })).toBeDisabled()
    expect(screen.getByText(/No supported published destination with a provider post ID/i)).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/engagement/refresh'))).toBe(false)
  })

  it('prevents duplicate governed refresh clicks while a request is in flight', async () => {
    const youtubeItem = {
      ...baseItem,
      platform: 'youtube',
      target_platforms: ['youtube'],
      publishes: [commentPublish('youtube')],
    }
    const refreshResolvers: Array<(response: Response) => void> = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments')) {
        return {
          ok: true,
          json: async () => ({ comments: [] }),
        } as Response
      }
      if (url.includes('/engagement/refresh')) {
        return new Promise<Response>((resolve) => {
          refreshResolvers.push(resolve)
        })
      }
      return {
        ok: true,
        json: async () => ({ item: youtubeItem }),
      } as Response
    })
    vi.stubGlobal('fetch', fetchMock)

    renderAtStep('status')

    const refreshButton = await screen.findByRole('button', { name: 'Refresh comments' })
    fireEvent.click(refreshButton)

    await waitFor(() => {
      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/engagement/refresh'))).toHaveLength(1)
    })
    fireEvent.click(refreshButton)
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/engagement/refresh'))).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Refreshing comments' })).toBeDisabled()

    const resolveRefresh = refreshResolvers[0]
    if (!resolveRefresh) {
      throw new Error('Expected refresh request to be pending')
    }

    resolveRefresh({
      ok: true,
      json: async () => ({
        ok: true,
        platform: 'youtube',
        content_id: 'social-1',
        provider: 'youtube_data_api',
        fetched: 0,
        upserted: 0,
        skipped: 0,
      }),
    } as Response)

    expect(await screen.findByRole('heading', { name: 'Comment refresh completed' })).toBeInTheDocument()
  })

  it('shows comment inbox unavailable state on the detail status panel', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/topic-backlog')) {
        return {
          ok: true,
          json: async () => ({ items: [] }),
        } as Response
      }
      if (url.includes('/engagement/comments')) {
        return {
          ok: true,
          json: async () => ({
            unavailable: true,
            blocked: true,
            comments: [],
            message: 'Comment inbox storage is not available in this environment.',
            recovery: 'Apply migration 20260806163011 to the bound Supabase project before validating populated comment inbox rows.',
          }),
        } as Response
      }
      return {
        ok: true,
        json: async () => ({ item: baseItem }),
      } as Response
    }))

    renderAtStep('status')

    expect(await screen.findByText('Comment response panel')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Comment inbox unavailable' })).toBeInTheDocument()
    expect(screen.getByText('Comment inbox storage is not available in this environment.')).toBeInTheDocument()
    expect(screen.getByText(/migration 20260806163011/i)).toBeInTheDocument()
    expect(screen.queryByText('No comment projection is attached to this post yet.')).not.toBeInTheDocument()
  })
  it('shows manual recovery and feedback and submits the rendered version token', async () => {
    const rejected = { ...baseItem, status: 'rejected', post_text: 'An old hook.', rag_context: { ...baseItem.rag_context, source: 'social_content_calendar_authorization' }, copy_revision: { state: 'blocked', worker: 'not_configured', current_version: 'fixture-version', feedback: 'Name the handoff.' } }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url === '/api/admin/social-content/social-1' && init?.method === 'PUT') return { ok: true, json: async () => ({ item: { ...rejected, status: 'draft', post_text: 'The revised concrete hook.', copy_revision: { ...rejected.copy_revision, state: 'ready' } } }) }
      if (url === '/api/admin/social-content/social-1') return { ok: true, json: async () => ({ item: rejected }) }
      return { ok: true, json: async () => ({ items: [], configs: [], references: [] }) }
    })
    vi.stubGlobal('fetch', fetchMock)
    renderAtStep('copy')
    expect(await screen.findByText('Manual edit needed. No revision worker is connected. Edit the copy above, then return it to review.')).toBeInTheDocument()
    expect(screen.getByText('Feedback: Name the handoff.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Return to Copy Review' })).toBeDisabled()
    expect(screen.getByText('Change the copy before returning it to review.')).toBeInTheDocument()
    fireEvent.change(screen.getByDisplayValue('An old hook.'), { target: { value: 'The revised concrete hook.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Return to Copy Review' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true))
    const [, init] = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!
    expect(JSON.parse(String(init?.body))).toMatchObject({ expected_copy_version: 'fixture-version', status: 'draft', post_text: 'The revised concrete hook.' })
  })

  it('locks provider-evidenced calendar copy and links to its platform gate', async () => {
    const current={...baseItem,status:'draft',copy_revision:{worker:'not_configured',state:'needs_review',current_version:'fixture',release_locked:true}}
    vi.stubGlobal('fetch',vi.fn(async (input:RequestInfo|URL)=>({ok:true,json:async()=>String(input)==='/api/admin/social-content/social-1'?{item:current}:{items:[],configs:[],references:[]}})))
    renderAtStep('copy')
    expect(await screen.findByRole('button',{name:'Copy locked · Review platform gate'})).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Reject'})).not.toBeInTheDocument()
    expect(screen.getByRole('button',{name:'Approve Copy'})).toBeDisabled()
    fireEvent.click(screen.getByRole('button',{name:'Copy locked · Review platform gate'}))
  })

  it('approves the version returned by saving the currently reviewed form', async () => {
    let current={...baseItem,status:'draft',rag_context:{...baseItem.rag_context,source:'social_content_calendar_authorization',publish_gate:'draft_only'},copy_revision:{worker:'not_configured',state:'needs_review',current_version:'old-version'}}
    const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=String(input)
      if(url.endsWith('/approve')){
        expect(JSON.parse(String(init?.body))).toEqual({expected_copy_version:'saved-version'})
        current={...current,status:'approved'}
        return {ok:true,json:async()=>({item:current,publishes:[],publish_triggered:false})}
      }
      if(url==='/api/admin/social-content/social-1'){
        if(init?.method==='PUT')current={...current,copy_revision:{...current.copy_revision,current_version:'saved-version'}}
        return {ok:true,json:async()=>({item:current})}
      }
      return {ok:true,json:async()=>({items:[],configs:[],references:[]})}
    })
    vi.stubGlobal('fetch',fetchMock)
    renderAtStep('copy')
    fireEvent.click(await screen.findByRole('button',{name:'Approve Copy'}))
    expect(await screen.findByRole('button',{name:'Copy approved · Review platform gate'})).toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([url])=>String(url).endsWith('/approve'))).toHaveLength(1)
  })

  it('names the missing calendar asset and offers visual recovery on the release gate', async () => {
    const current={...baseItem,status:'approved',image_url:null,video_url:null,rag_context:{source:'social_content_calendar_authorization',publish_gate:'draft_only',calendar_item_id:'calendar-fixture',campaign_id:'campaign-fixture'},copy_revision:{worker:'not_configured',state:'needs_review',current_version:'fixture'}}
    vi.stubGlobal('fetch',vi.fn(async (input:RequestInfo|URL)=>({ok:true,json:async()=>String(input)==='/api/admin/social-content/social-1'?{item:current}:{items:[],configs:[],references:[]}})))
    renderAtStep('submit')
    expect(await screen.findByText('No linked visual asset. Attach the approved image or video, then review assets and privacy.')).toBeInTheDocument()
    expect(screen.getByRole('button',{name:'Review assets and privacy'})).toBeEnabled()
    expect(screen.queryByText('Automatic submit connected')).not.toBeInTheDocument()
  })

  it('blocks a synthetic instruction seed and offers final-copy editing', async () => {
    const current={...baseItem,status:'draft',post_text:'AutoResearch draft seed: Review systems need clear ownership.\nCTA role: conversation.\nContent agents must convert this into public copy before approval.',cta_text:'Conversation CTA should ask about the next handoff.',rag_context:{source:'social_content_calendar_authorization',publish_gate:'draft_only',calendar_item_id:'fixture-calendar',campaign_id:'fixture-campaign'},copy_revision:{worker:'not_configured',state:'needs_review',current_version:'fixture'}}
    vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>({ok:true,json:async()=>String(input)==='/api/admin/social-content/social-1'?{item:current}:{items:[],configs:[],references:[]}})))
    renderAtStep('copy')
    expect(await screen.findByRole('button',{name:'Edit final copy'})).toBeInTheDocument()
    expect(screen.getByRole('button',{name:'Approve Copy'})).toBeDisabled()
    expect(screen.getByRole('region',{name:'Copy review decision gate'})).toHaveTextContent('Copy needs revision')
    expect(screen.getByText('Remove internal draft instructions before approval.')).toBeInTheDocument()
    const disclosure=screen.getByText('About copy approval').closest('details')
    expect(disclosure).not.toHaveAttribute('open')
    expect(disclosure).toHaveTextContent('Draft-level approval is')
    expect(disclosure).toHaveTextContent('This does not publish')
  })

  it.each(['platform-submission','publish'])('refreshes %s partial-error receipts and removes repeat actions', async endpoint => {
    let current={...baseItem,updated_at:'2026-09-08T12:00:00Z',rag_context:{source:'manual',...(endpoint==='publish'?{platform_submission_gate:{status:'approved',platforms:['linkedin']}}:{})},publishes:[{id:'receipt',platform:'linkedin',status:'pending',platform_post_url:null as string|null,platform_post_id:null as string|null}],image_url:'https://cdn.example.com/reviewed.png'}
    let writes=0
    const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      const url=String(input)
      if(init?.method==='POST') {
        writes++
        expect(JSON.parse(String(init.body))).toMatchObject({platforms:['linkedin'],expected_updated_at:'2026-09-08T12:00:00Z'})
        current={...current,updated_at:'2026-09-08T12:01:00Z',rag_context:{source:'manual',platform_submission_gate:{status:'uncertain',platforms:['linkedin']}},publishes:[{id:'receipt',platform:'linkedin',status:'failed',platform_post_url:'https://example.com/confirmed',platform_post_id:'confirmed-result'}]}
        return {ok:false,json:async()=>({error:'Partial provider result',item:current,publishes:current.publishes,reconciliation_required:true,final_approval_recorded:true})}
      }
      if(url.endsWith('/config'))return {ok:true,json:async()=>({configs:[{platform:'linkedin',is_active:true,credentials:{access_token:'fixture',author_urn:'fixture'},settings:{}}]})}
      return {ok:true,json:async()=>url==='/api/admin/social-content/social-1'?{item:current}:{items:[]}}
    })
    vi.stubGlobal('fetch',fetchMock)
    renderAtStep('submit')
    const action=await screen.findByRole('button',{name:endpoint==='publish'?'Submit to LinkedIn':'Approve & submit'})
    fireEvent.click(action)
    const dialog=await screen.findByRole('dialog',{name:'Confirm public submission'})
    expect(dialog).toHaveTextContent(baseItem.post_text)
    expect(within(dialog).getByRole('img',{name:'Reviewed release asset'})).toHaveAttribute('src',expect.stringContaining('reviewed.png'))
    expect(writes).toBe(0)
    fireEvent.click(within(dialog).getByRole('button',{name:'Confirm and publish'}))
    await waitFor(()=>expect(screen.queryByRole('button',{name:'Retry'})).not.toBeInTheDocument())
    await waitFor(()=>expect(screen.queryByRole('button',{name:'Approve & submit'})).not.toBeInTheDocument())
    expect(await screen.findByRole('link',{name:/View post/i})).toHaveAttribute('href','https://example.com/confirmed')
    expect(writes).toBe(1)
    expect(fetchMock.mock.calls.filter(([url,init])=>String(url)==='/api/admin/social-content/social-1'&&!init?.method).length).toBeGreaterThan(1)
  })

  it('shows confirmed receipts on reload without retrying',async()=>{
    const current={...baseItem,status:'published',rag_context:{source:'manual',platform_submission_gate:{status:'submitted'}},publishes:[{id:'confirmed',platform:'linkedin',status:'published',platform_post_url:'https://example.com/post',platform_post_id:'confirmed'}]}
    vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>({ok:true,json:async()=>String(input)==='/api/admin/social-content/social-1'?{item:current}:{items:[],configs:[]}})))
    renderAtStep('submit')
    expect(await screen.findByRole('link',{name:/View post/i})).toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Retry'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Approve & submit'})).not.toBeInTheDocument()
    expect(screen.getAllByText('Post confirmed').length).toBeGreaterThan(0)
  })

  it('shows one governed LinkedIn retry only for a server-verified failed receipt', async () => {
    const current = { ...baseItem, status: 'scheduled', scheduled_for: '2026-10-30T20:30:00.000Z',
      rag_context: { source: 'manual', platform_submission_gate: { status: 'approved' } },
      release_retry: ['linkedin'],
      publishes: [{ id: 'li-failed', platform: 'linkedin', status: 'failed',
        error_message: 'LinkedIn image upload failed; approved media must not be dropped',
        platform_post_id: null, platform_post_url: null, published_at: null }] }
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => ({ ok: true,
      json: async () => String(input) === '/api/admin/social-content/social-1'
        ? { item: current } : { items: [], configs: [] } })))
    renderAtStep('status')
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.getAllByText(/LinkedIn image upload failed/).length).toBeGreaterThan(0)
  })

  it.each([true,false])('requires current readiness for remaining-platform approval (configured=%s)',async configured=>{
    const current={...baseItem,updated_at:'2026-09-08T14:00:00Z',target_platforms:['linkedin','facebook'],rag_context:{source:'manual',platform_submission_gate:{status:'partially_submitted',confirmed_platforms:{linkedin:'confirmed'},platforms:['linkedin']}},publishes:[{id:'li',platform:'linkedin',status:'published',platform_post_id:'confirmed'},{id:'fb',platform:'facebook',status:'pending'}]}
    vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>({ok:true,json:async()=>String(input).endsWith('/config')?{configs:configured?[{platform:'facebook',is_active:true,credentials:{page_access_token:'fixture',page_id:'fixture'},settings:{}}]:[]}:String(input)==='/api/admin/social-content/social-1'?{item:current}:{items:[]}})))
    renderAtStep('submit')
    await screen.findByText('Platform Submission Path')
    const action=screen.queryByRole('button',{name:'Approve & submit'})
    if(configured){
      expect(action).toBeEnabled()
      fireEvent.click(action!)
      const dialog=await screen.findByRole('dialog',{name:'Confirm public submission'})
      expect(dialog).toHaveTextContent('Facebook · Publishes publicly now')
      expect(dialog).not.toHaveTextContent('LinkedIn · Publishes publicly now')
    }else expect(action).not.toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Submit to Facebook'})).not.toBeInTheDocument()
    expect(screen.queryByRole('button',{name:'Retry'})).not.toBeInTheDocument()
  })

  it('keeps an unavailable provider outcome locked even when refresh returns the old row',async()=>{
    const current={...baseItem,updated_at:'2026-09-08T12:00:00Z',rag_context:{source:'manual',platform_submission_gate:{status:'approved',platforms:['linkedin']}},publishes:[{id:'receipt',platform:'linkedin',status:'pending',platform_post_id:null,platform_post_url:null}]}
    let writes=0
    vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      if(init?.method==='POST'){writes++;throw new Error('Connection ended before outcome')}
      if(String(input).endsWith('/config'))return {ok:true,json:async()=>({configs:[{platform:'linkedin',is_active:true,credentials:{access_token:'fixture',author_urn:'fixture'},settings:{}}]})}
      return {ok:true,json:async()=>String(input)==='/api/admin/social-content/social-1'?{item:current}:{items:[],configs:[]}}
    }))
    renderAtStep('submit')
    fireEvent.click(await screen.findByRole('button',{name:'Submit to LinkedIn'}))
    fireEvent.click(await screen.findByRole('button',{name:'Confirm and publish'}))
    await waitFor(()=>expect(screen.queryByRole('button',{name:'Submit to LinkedIn'})).not.toBeInTheDocument())
    expect(await screen.findByRole('button',{name:'Refresh evidence'})).toBeEnabled()
    expect(screen.getAllByText('Outcome unavailable · reconcile receipts before another attempt').length).toBeGreaterThan(0)
    expect(writes).toBe(1)
  })

  it.each(['failed','published','queued','unknown'])('reconciles %s receipts without provider IDs on reload',async status=>{
    const current={...baseItem,rag_context:{source:'manual'},publishes:[{id:'receipt',platform:'linkedin',status,platform_post_id:null,platform_post_url:null}]}
    vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>({ok:true,json:async()=>String(input)==='/api/admin/social-content/social-1'?{item:current}:{items:[],configs:[]}})))
    renderAtStep('status')
    const card=await screen.findByLabelText('LinkedIn publication status')
    expect(within(card).getByRole('heading',{name:'Outcome uncertain · reconcile receipts'})).toBeInTheDocument()
    expect(within(card).queryByText('Post confirmed')).not.toBeInTheDocument()
    expect(within(card).queryByRole('button',{name:'Retry'})).not.toBeInTheDocument()
    expect(within(card).getByRole('button',{name:'Refresh evidence'})).toBeEnabled()
    const details=within(card).getByText('Receipt details').closest('details')
    expect(details).not.toHaveAttribute('open')
    expect(details).toHaveTextContent('Owner')
    expect(details).toHaveTextContent('Waiting on you?')
  })

  it('lands on the selected copy gate when the real page receives delayed item data',async()=>{
    window.history.replaceState({},'', '/admin/social-content/social-1?step=copy#social-copy-gate')
    mocks.search='step=copy'
    const originalScroll=HTMLElement.prototype.scrollIntoView
    const scroll=vi.fn()
    HTMLElement.prototype.scrollIntoView=scroll
    let resolveItem!: (value: unknown) => void
    const delayed=new Promise(resolve=>{resolveItem=resolve})
    vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>({ok:true,json:async()=>String(input)==='/api/admin/social-content/social-1'?await delayed:{items:[],configs:[]}})))
    try{
      render(<SocialContentDetailRoute />)
      expect(scroll).not.toHaveBeenCalled()
      resolveItem({item:{...baseItem,status:'draft'}})
      await screen.findByRole('region',{name:'Copy review decision gate'})
      await waitFor(()=>expect(scroll).toHaveBeenCalledWith({behavior:'instant',block:'start'}))
      expect(document.activeElement?.id).toBe('social-copy-gate')
    }finally{
      HTMLElement.prototype.scrollIntoView=originalScroll
      window.history.replaceState({},'', '/')
    }
  })

  it('shows the corrected Dark Castle candidate with literal gameplay labels and pending approvals', async () => {
    const item = darkCastleVisualQaFixture('current')
    mocks.id = item.id
    mocks.search = 'step=visuals&qa_state=current'
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => ({ ok: true, json: async () => ({ fixture: true, fixture_state: 'current', item }) } as Response))
    vi.stubGlobal('fetch', fetchMock)

    render(<SocialContentDetailRoute />)

    expect(await screen.findByText('Corrected gameplay candidate · approval pending')).toBeVisible()
    expect(screen.getByText('Corrected copy approval')).toBeVisible()
    expect(screen.getByText('Pending Human QA')).toBeVisible()
    expect(screen.getAllByRole('img', { name: /Explore, Try vs computer, and move guidance after Black plays e5/i }).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Open full-size corrected PNG' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Corrected candidate bound' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Approve Visuals' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Reject Visuals' })).toBeDisabled()
    expect(screen.getByText('Corrected YouTube copy candidate')).toBeVisible()
    expect(document.body.textContent).not.toMatch(/Transfer:|Meet the response:|02 · Transfer|03 · RESPOND/)
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true)
  })

  it('shows only the verified Facebook calendar citation for the current saved draft', async () => {
    const current = { ...baseItem, platform: 'facebook', target_platforms: ['facebook'], status: 'draft',
      post_text: 'Synthetic saved draft.', content_format: 'single_image',
      rag_context: { source: 'social_content_calendar_authorization', calendar_item_id: 'synthetic-calendar',
        channel: 'facebook', source_lineage: ['unverified lineage'], source_packet_path: 'private/source.txt',
        calendar_metadata: { open_brain_receipt_id: 'synthetic-receipt', facebook_evidence: {} },
        approval_boundary: 'Internal draft handoff only.', qa_fixture: { read_only: true } },
      facebook_source_proof: { status: 'verified', saved_version: baseItem.updated_at,
        source_label: 'Reviewed Portfolio source', source_summary: 'A source summary can accompany a draft.' } }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ item: current }) } as Response)))
    renderAtStep('context')
    const section = await screen.findByRole('region', { name: 'Recorded context and source basis' })
    expect(within(section).getByText('Verified Open Brain source for this saved draft')).toBeVisible()
    expect(within(section).getByText('Reviewed Portfolio source')).toBeVisible()
    expect(within(section).getByText('A source summary can accompany a draft.')).toBeVisible()
    expect(section.textContent).not.toContain('unverified lineage')
    expect(section.textContent).not.toContain('private/source.txt')
    expect(section.textContent).not.toContain('synthetic-receipt')
  })

  it.each(['blocked', 'stale', 'missing'] as const)('blocks %s Facebook calendar proof without raw metadata fallback', async state => {
    const current = { ...baseItem, platform: 'facebook', target_platforms: ['facebook'], status: 'draft',
      content_format: 'single_image', rag_context: {
        source: 'social_content_calendar_authorization', calendar_item_id: 'synthetic-calendar', channel: 'facebook',
        source_lineage: ['unverified lineage'], source_packet_path: 'private/source.txt',
        calendar_metadata: { open_brain_receipt_id: 'synthetic-receipt', facebook_evidence: {} },
        approval_boundary: 'Internal draft handoff only.', qa_fixture: { read_only: true } },
      ...(state !== 'missing' && { facebook_source_proof: state === 'stale'
        ? { status: 'verified', saved_version: '2026-01-01T00:00:00.000Z', source_label: 'Stale source', source_summary: 'Stale summary.' }
        : { status: 'blocked', saved_version: baseItem.updated_at, next_action: 'Retry the source review.' } }) }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ item: current }) } as Response)))
    renderAtStep('context')
    const section = await screen.findByRole('region', { name: 'Recorded context and source basis' })
    expect(within(section).getByText('Source evidence blocked')).toBeVisible()
    expect(section.textContent).not.toContain('unverified lineage')
    expect(section.textContent).not.toContain('private/source.txt')
    expect(section.textContent).not.toContain('synthetic-receipt')
    expect(section.textContent).not.toContain('Stale summary.')
  })

  it('preserves ordinary Facebook source context outside the calendar lane', async () => {
    const current = { ...baseItem, platform: 'facebook', target_platforms: ['facebook'], status: 'draft',
      rag_context: { source: 'manual', source_packet_path: 'synthetic/legacy-packet.txt', channel: 'facebook' } }
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ item: current }) } as Response)))
    renderAtStep('context')
    const section = await screen.findByRole('region', { name: 'Recorded context and source basis' })
    expect(section.textContent).toContain('synthetic/legacy-packet.txt')
  })

})
