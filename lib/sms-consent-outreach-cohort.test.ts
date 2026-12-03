import { describe, expect, it, vi } from 'vitest'
import { readCompleteOutreachCohort } from './sms-consent-outreach-cohort'

describe('read-only complete outreach cohort', () => {
  it('reads beyond the first 50 and returns exactly the counted rows', async () => {
    const source = Array.from({ length: 120 }, (_, index) => ({ id: index + 1 }))
    const readPage = vi.fn(async (offset: number, limit: number) => ({ rows: source.slice(offset, offset + limit), total: source.length }))
    const rows = await readCompleteOutreachCohort(readPage, { pageSize: 50 })
    expect(rows).toHaveLength(120)
    expect(readPage).toHaveBeenCalledTimes(3)
    expect(readPage).toHaveBeenNthCalledWith(3, 100, 50)
  })

  it('fails closed on missing counts, changing totals, duplicate IDs, and partial reads', async () => {
    await expect(readCompleteOutreachCohort(async () => ({ rows: [{ id: 1 }], total: null }))).rejects.toThrow('count')
    await expect(readCompleteOutreachCohort(async offset => ({ rows: [{ id: offset ? 2 : 1 }], total: offset ? 3 : 2 }), { pageSize: 1 })).rejects.toThrow('changed')
    await expect(readCompleteOutreachCohort(async () => ({ rows: [{ id: 1 }], total: 2 }), { pageSize: 1, maxRows: 2 })).rejects.toThrow('identity')
    await expect(readCompleteOutreachCohort(async () => ({ rows: [{ id: 1 }], total: 2 }), { pageSize: 2 })).rejects.toThrow('Incomplete')
  })

  it('does not request rows beyond the bounded cohort', async () => {
    const readPage = vi.fn(async () => ({ rows: [], total: 11 }))
    await expect(readCompleteOutreachCohort(readPage, { pageSize: 5, maxRows: 10 })).rejects.toThrow('count')
    expect(readPage).toHaveBeenCalledTimes(1)
  })
})
