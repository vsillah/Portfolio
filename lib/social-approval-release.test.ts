import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ work: vi.fn(), sync: vi.fn() }))
vi.mock('@/lib/agent-work-items', () => ({ createAgentWorkItem: mocks.work }))
vi.mock('@/lib/social-content-calendar-linkage', () => ({ syncCampaignCalendarForSocialContent: mocks.sync }))
import { REVIEW_REQUIRED } from './social-calendar-five-reviews'
import { approveSocialContentItem } from './social-content-approval'
import { releaseFixture, releaseStore } from './social-release-safety.test-fixtures'

beforeEach(() => vi.clearAllMocks())
// Exercise the real reverse calendar lookup, including drafts that predate
// their calendar link and carry no source marker in the queue.
function approvalStore(item: ReturnType<typeof releaseFixture>, linked = false) {
  const id = '4f774b53-f461-4af0-8805-7cf4869e6c28'
  const store = releaseStore({ ...item, id })
  store.tables.social_calendar_review_results = []
  const from = store.admin.from
  store.admin.from = table => table === 'social_content_calendar_items' ? {
    select: () => ({
      or: (filter: string) => {
        expect(filter.split(',')).toContain('social_content_id.in.(' + id + ')')
        return { data: linked ? [{
          id: 'cd600b74-a4df-44b7-8428-b4633ca5b881', social_content_id: id, channel: 'linkedin',
          campaign_id: null, authorization_status: 'authorized', due_status: 'planned',
        }] : [], error: null }
      },
    }),
  } : from(table)
  return store
}

const run = (store: ReturnType<typeof approvalStore>) => approveSocialContentItem({
  admin: store.admin as never, id: store.item().id, reviewedByUserId: 'admin',
})
describe('all-row copy approval release fence', () => {
  it.each(['submitting', 'uncertain', 'submitted'])('rejects non-calendar %s releases', async status => {
    const item = releaseFixture(); item.status = 'draft'; item.rag_context.platform_submission_gate.status = status
    const store = approvalStore(item)
    await expect(run(store)).rejects.toMatchObject({ status: 409 })
    expect(store.writes).toHaveLength(0); expect(mocks.work).not.toHaveBeenCalled()
  })
  it('does not reset a legacy in-flight child row without gate JSON', async () => {
    const item = releaseFixture(); item.status = 'draft'; delete item.rag_context.platform_submission_gate
    const store = approvalStore(item); store.publish().status = 'publishing'
    await expect(run(store)).rejects.toMatchObject({ status: 409 })
    expect(store.writes).toHaveLength(0); expect(store.publish().status).toBe('publishing')
  })
  it('requires five reviews for a standalone LinkedIn draft linked only by the calendar', async () => {
    const item = releaseFixture()
    item.status = 'draft'
    item.content_format = 'single_image'
    delete item.rag_context.platform_submission_gate
    const store = approvalStore(item, true)
    await expect(run(store)).rejects.toMatchObject({
      status: 409, payload: { code: 'CALENDAR_REVIEWS_REQUIRED', error: REVIEW_REQUIRED },
    })
    expect(store.writes).toHaveLength(0)
    expect(store.publish().status).toBe('pending')
    expect(mocks.work).not.toHaveBeenCalled()
    expect(mocks.sync).not.toHaveBeenCalled()
  })
  it('uses CAS for non-calendar drafts and preserves an existing child row on upsert', async () => {
    const item = releaseFixture(); item.status = 'draft'; delete item.rag_context.platform_submission_gate
    const store = approvalStore(item); store.publish().status = 'failed'
    await run(store)
    expect(store.item().status).toBe('approved')
    expect(store.publish().status).toBe('failed')
  })
  it('loses cleanly when release/edit changes the row before approval write', async () => {
    const item = releaseFixture(); item.status = 'draft'
    const store = approvalStore(item); store.controls.beforeWrite = () => { store.item().updated_at = 'newer' }
    await expect(run(store)).rejects.toMatchObject({ status: 409 })
    expect(store.writes).toHaveLength(0); expect(store.publish().status).toBe('pending')
  })
})
