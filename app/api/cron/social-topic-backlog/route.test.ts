import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  inspectSocialTopicCoverage: vi.fn(),
  runSocialTopicBacklogDiscovery: vi.fn(),
}))

vi.mock('@/lib/social-topic-backlog', () => ({
  inspectSocialTopicCoverage: mocks.inspectSocialTopicCoverage,
  runSocialTopicBacklogDiscovery: mocks.runSocialTopicBacklogDiscovery,
}))

import { GET, POST } from './route'

describe('/api/cron/social-topic-backlog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.CRON_SECRET = 'cron-secret'
    process.env.N8N_INGEST_SECRET = 'n8n-secret'
    mocks.runSocialTopicBacklogDiscovery.mockResolvedValue({
      backlogItems: [{ id: 'topic-1' }],
      sourceCounts: { meeting: 1 },
      packet: { candidates: [{ id: 'topic-1' }] },
    })
    mocks.inspectSocialTopicCoverage.mockResolvedValue({
      sourceCounts: { meeting: 1 },
      coverageReport: {
        version: 'social_topic_source_coverage_v1',
        status: 'blocked',
        generated_at: '2026-12-12T12:00:00.000Z',
        source_receipt_count: 1,
        source_kind_counts: { meeting_summary: 1 },
        source_collections: [],
        products: [],
        blockers: ['approved source receipt missing'],
      },
    })
  })

  it('rejects unauthenticated cron refreshes', async () => {
    const response = await GET(new NextRequest('http://localhost/api/cron/social-topic-backlog'))

    expect(response.status).toBe(401)
    expect(mocks.runSocialTopicBacklogDiscovery).not.toHaveBeenCalled()
  })

  it('runs the scheduled Shaka backlog refresh', async () => {
    const response = await GET(new NextRequest('http://localhost/api/cron/social-topic-backlog', {
      headers: { authorization: 'Bearer cron-secret' },
    }))

    expect(response.status).toBe(200)
    expect(mocks.runSocialTopicBacklogDiscovery).toHaveBeenCalledWith({
      actorId: null,
      triggerSource: 'vercel_cron_social_topic_backlog',
    })
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      candidate_count: 1,
      backlog_item_count: 1,
      side_effects: {
        provider_generation: false,
        publish: false,
        schedule: false,
        external_post: false,
      },
    })
  })

  it('allows n8n/manual cron triggering with the ingest secret', async () => {
    const response = await POST(new NextRequest('http://localhost/api/cron/social-topic-backlog', {
      method: 'POST',
      headers: { authorization: 'Bearer n8n-secret' },
    }))

    expect(response.status).toBe(200)
    expect(mocks.runSocialTopicBacklogDiscovery).toHaveBeenCalledWith({
      actorId: null,
      triggerSource: 'manual_cron_social_topic_backlog',
    })
  })

  it('runs a read-only source-coverage dry run without generating or mutating backlog state', async () => {
    const response = await GET(new NextRequest('http://localhost/api/cron/social-topic-backlog?dry_run=1', {
      headers: { authorization: 'Bearer cron-secret' },
    }))

    expect(response.status).toBe(200)
    expect(mocks.inspectSocialTopicCoverage).toHaveBeenCalledTimes(1)
    expect(mocks.runSocialTopicBacklogDiscovery).not.toHaveBeenCalled()
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      dry_run: true,
      readiness: 'blocked',
      queue_counts: {
        source_receipt_count: 1,
        candidate_count: 0,
        backlog_item_count: 0,
        campaign_candidate_count: 0,
      },
      blockers: ['approved source receipt missing'],
      side_effects: {
        llm_generation: false,
        work_item_creation: false,
        backlog_upsert: false,
        campaign_reconciliation: false,
        provider_generation: false,
        publish: false,
        schedule: false,
        external_post: false,
      },
    })
  })
})
