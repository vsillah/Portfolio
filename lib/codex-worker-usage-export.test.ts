import { execFileSync } from 'node:child_process'
import { describe, expect, it, vi } from 'vitest'
import { buildModelUsageImportPacketFromRequest } from './model-usage-source-readers'
import { buildModelUsageImportPlan, importModelUsagePacket } from './model-usage'

vi.mock('@/lib/supabase', () => {
  throw new Error('Dry run must not load the database client')
})

describe('Codex worker usage export', () => {
  it('uses final cumulative counts, deduplicates repeated sessions and flags missing cost', async () => {
    const sol = 'docs/model-usage-import-fixtures/codex-worker-sol-low.jsonl'
    const astra = 'docs/model-usage-import-fixtures/codex-worker-astra-high.jsonl'
    const output = execFileSync('python3', ['scripts/export-codex-usage.py', sol, astra, sol], { encoding: 'utf8' })
    const packet = buildModelUsageImportPacketFromRequest(JSON.parse(output))
    const plan = buildModelUsageImportPlan(packet)
    expect(plan.dryRun).toBe(true)
    expect(plan.eventRows).toHaveLength(2)
    expect(plan.eventRows[0]).toMatchObject({
      source_id: '00000000-0000-4000-8000-000000000001', model: 'gpt-6.2-sol',
      raw_metadata: { reasoning_effort: 'low' },
      input_tokens: 83531, cached_tokens: 53990, output_tokens: 221, reasoning_tokens: 0, total_tokens: 83752,
    })
    expect(plan.eventRows[1]).toMatchObject({
      source_id: '00000000-0000-4000-8000-000000000002', model: 'gpt-6.3-astra',
      raw_metadata: { reasoning_effort: 'high' },
      input_tokens: 39647, cached_tokens: 10624, output_tokens: 96, reasoning_tokens: 19, total_tokens: 39743,
    })
    for (const row of plan.eventRows) {
      expect(row).toMatchObject({ cost_basis: 'inferred', cost_usd: 0, pricing_snapshot: { costMissing: true } })
    }
    await expect(importModelUsagePacket(packet)).resolves.toMatchObject({
      dryRun: true, insertedEvents: 0, insertedSubscriptionAllocations: 0,
    })
  })
})
