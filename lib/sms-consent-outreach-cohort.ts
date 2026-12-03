/** Full-cohort read contract. The production adapter is disabled until the
 * private contact binding and suppression evidence are staged and approved. */
export type CohortPage<T> = { rows: T[]; total: number | null }

export async function readCompleteOutreachCohort<T extends { id: number }>(
  readPage: (offset: number, limit: number) => Promise<CohortPage<T>>,
  options: { pageSize?: number; maxRows?: number } = {},
): Promise<T[]> {
  const pageSize = options.pageSize ?? 500
  const maxRows = options.maxRows ?? 10_000
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 500 || !Number.isSafeInteger(maxRows) || maxRows < pageSize) throw new Error('Invalid cohort bounds')
  const rows: T[] = []
  const seen = new Set<number>()
  let expectedTotal: number | null = null
  for (let offset = 0; offset <= maxRows; offset += pageSize) {
    const page = await readPage(offset, pageSize)
    if (!Number.isSafeInteger(page.total) || page.total! < 0 || page.total! > maxRows) throw new Error('Complete cohort count unavailable')
    if (expectedTotal !== null && expectedTotal !== page.total) throw new Error('Cohort changed during read')
    expectedTotal = page.total
    if (page.rows.length > pageSize) throw new Error('Cohort page exceeded limit')
    for (const row of page.rows) {
      if (!Number.isSafeInteger(row.id) || row.id <= 0 || seen.has(row.id)) throw new Error('Cohort identity changed during read')
      seen.add(row.id)
      rows.push(row)
    }
    if (rows.length > maxRows) throw new Error('Cohort exceeds review limit')
    if (rows.length === expectedTotal) return rows
    if (page.rows.length < pageSize) throw new Error('Incomplete cohort page')
  }
  throw new Error('Complete cohort unavailable')
}
