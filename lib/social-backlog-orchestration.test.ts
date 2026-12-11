import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'crypto'
import { planSocialBacklog, type SocialBacklogInput, type SocialDiscoveryActivity } from './social-backlog-orchestration'

const NOW = '2026-12-10T12:00:00.000Z'
const activity = (overrides: Partial<SocialDiscoveryActivity> = {}): SocialDiscoveryActivity => ({
  source: 'codex_thread', source_id: 'codex:thread-1:commit:abcdef0123456789', thread_id: 'thread-1',
  commit_sha: 'abcdef0123456789', project: 'Portfolio', title: 'Add source review',
  observed_at: '2026-12-09T12:00:00.000Z', proof: [{ kind: 'commit', ref: 'abcdef0123456789' }],
  privacy: 'public_safe', privacy_approved_by: 'owner', claim_boundaries: ['Only the implementation is verified.'],
  topic_key: 'source-review', channel: 'linkedin', ...overrides,
})
const research = (key = 'source-review') => ({
  topic_key: key, source_url: 'https://example.org/research', title: 'Public research', attribution: 'Public author',
  observed_at: '2026-12-09T12:00:00.000Z', expires_at: '2026-12-15T12:00:00.000Z', capture_sha256: 'a'.repeat(64),
  comparisons: [
    { source_url: 'https://example.org/a', views: 300, baseline_views: 100, capture_sha256: 'b'.repeat(64) },
    { source_url: 'https://example.org/b', views: 120, baseline_views: 100, capture_sha256: 'c'.repeat(64) },
    { source_url: 'https://example.org/c', views: 90, baseline_views: 100, capture_sha256: 'd'.repeat(64) },
  ],
  outlier_method: 'Comparable public posts by audience and date', receipt_id: `research:${key}`,
})
const accomplishment = () => ({
  receipt_id: 'accomplishment:synthetic:one', repository_path: '/synthetic/project',
  merged_pr_url: 'https://github.com/example/project/pull/12', merge_commit_sha: 'e'.repeat(40),
  merged_at: '2026-12-09T12:00:00.000Z', artifact_ref: '/synthetic/project/walkthrough.mp4',
  artifact_sha256: 'f'.repeat(64), approved_by: 'owner', approved_at: NOW,
  public_safe: true as const, raw_content_included: false as const,
})
const accomplishmentActivity = (overrides: Partial<SocialDiscoveryActivity> = {}): SocialDiscoveryActivity => {
  const receipt = accomplishment()
  return activity({
    source: 'github_pr', source_id: 'github:example/project:pull/12', claim_type: 'first_party_accomplishment',
    proof: [{ kind: 'pull_request', ref: receipt.merged_pr_url }, { kind: 'commit', ref: receipt.merge_commit_sha }, { kind: 'video', ref: receipt.artifact_ref, sha256: receipt.artifact_sha256 }],
    accomplishment_receipt: receipt, ...overrides,
  })
}
const input = (overrides: Partial<SocialBacklogInput> = {}): SocialBacklogInput => ({
  now: NOW, activities: [activity()], research: [research()], existing_backlog: [], existing_calendar: [],
  existing_snapshot_at: NOW, claude_export_status: 'absent', ...overrides,
})

describe('social backlog dry-run orchestration', () => {
  it('requires first-party proof and Codex task attribution', () => {
    expect(planSocialBacklog(input({ activities: [activity({ proof: [] })] })).candidates).toHaveLength(0)
    expect(planSocialBacklog(input({ activities: [activity({ thread_id: undefined })] })).blockers).toEqual(expect.arrayContaining([expect.objectContaining({ reason: 'Codex task metadata lacks a thread id.' })]))
  })

  it('keeps Claude absent without inference and accepts only an explicitly approved structured source', () => {
    const absent = planSocialBacklog(input())
    expect(absent.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ source_id: 'claude' })]))
    const claude = activity({ source: 'claude_structured_export', source_id: 'claude:one', topic_key: 'claude-work', claude_export_approved: false })
    expect(planSocialBacklog(input({ activities: [claude], research: [research('claude-work')], claude_export_status: 'approved_structured' })).candidates).toHaveLength(0)
  })

  it('deduplicates by topic and the existing backlog candidate key', () => {
    const first = planSocialBacklog(input()).candidates[0]
    expect(planSocialBacklog(input({ existing_backlog: [{ candidate_key: first.candidate_key }] })).candidates).toHaveLength(0)
    const fingerprint = createHash('sha256').update('add-source-review').digest('hex')
    expect(planSocialBacklog(input({ existing_backlog: [{ title_fingerprint: fingerprint }] })).candidates).toHaveLength(0)
    expect(planSocialBacklog(input({ activities: [activity(), activity({ source_id: 'git:two' })] })).candidates).toHaveLength(1)
  })

  it('blocks stale and weak public research', () => {
    const stale = { ...research(), expires_at: NOW }
    expect(planSocialBacklog(input({ research: [stale] })).blockers).toEqual(expect.arrayContaining([expect.objectContaining({ reason: 'Public research receipt is stale or has an invalid expiry.' })]))
    expect(planSocialBacklog(input({ research: [{ ...research(), comparisons: [] }] })).candidates).toHaveLength(0)
    expect(planSocialBacklog(input({ research: [{ ...research(), capture_sha256: '' }] })).candidates).toHaveLength(0)
  })

  it('qualifies an approved first-party accomplishment without an outlier cohort', () => {
    const result = planSocialBacklog(input({ activities: [accomplishmentActivity()], research: [] }))
    expect(result.candidates).toHaveLength(1)
    expect(result.candidates[0]).toMatchObject({ claim_type: 'first_party_accomplishment', accomplishment_receipt_id: 'accomplishment:synthetic:one' })
    expect(result.candidates[0].research).toBeUndefined()
    expect(result.proposed_backlog_rows[0].metadata).toMatchObject({ source_policy: 'approved_first_party_accomplishment' })
    expect(result.proposed_calendar_rows[0].metadata).toMatchObject({ accomplishment_receipt_id: 'accomplishment:synthetic:one' })
  })

  it('keeps accomplishment proof, approval, privacy, and duplicates fail-closed', () => {
    const item = accomplishmentActivity()
    expect(planSocialBacklog(input({ activities: [accomplishmentActivity({ accomplishment_receipt: undefined })], research: [] })).candidates).toHaveLength(0)
    expect(planSocialBacklog(input({ activities: [accomplishmentActivity({ accomplishment_receipt: { ...accomplishment(), artifact_sha256: 'a'.repeat(64) } })], research: [] })).candidates).toHaveLength(0)
    expect(planSocialBacklog(input({ activities: [accomplishmentActivity({ privacy_approved_by: '' })], research: [] })).candidates).toHaveLength(0)
    expect(planSocialBacklog(input({ activities: [accomplishmentActivity({ privacy: 'private' })], research: [] })).candidates).toHaveLength(0)
    const candidate = planSocialBacklog(input({ activities: [item], research: [] })).candidates[0]
    expect(planSocialBacklog(input({ activities: [item], research: [], existing_backlog: [{ candidate_key: candidate.candidate_key }] })).candidates).toHaveLength(0)
  })

  it('still requires public outlier research for comparative claims', () => {
    const comparative = accomplishmentActivity({ claim_type: 'comparative' })
    const result = planSocialBacklog(input({ activities: [comparative], research: [] }))
    expect(result.candidates).toHaveLength(0)
    expect(result.blockers).toEqual(expect.arrayContaining([expect.objectContaining({ source_id: comparative.source_id, reason: 'Public research receipt is missing.' })]))
  })

  it('filters private and unapproved summaries and contact details', () => {
    expect(planSocialBacklog(input({ activities: [activity({ privacy: 'private' })] })).candidates).toHaveLength(0)
    expect(planSocialBacklog(input({ activities: [activity({ privacy_approved_by: '' })] })).candidates).toHaveLength(0)
    expect(planSocialBacklog(input({ activities: [activity({ title: 'Email jane@example.org' })] })).candidates).toHaveLength(0)
  })

  it('fills at most six review slots, three per week, one per channel per day, with six days lead', () => {
    const activities = Array.from({ length: 12 }, (_, index) => activity({ source_id: `git:${index}`, source: 'git_commit', topic_key: `topic-${index}`, title: `Topic ${index}` }))
    const result = planSocialBacklog(input({ activities, research: activities.map((item) => research(item.topic_key)) }))
    expect(result.candidates).toHaveLength(6)
    expect(result.candidates.every((item) => Date.parse(item.suggested_for) >= Date.parse(NOW) + 6 * 86_400_000)).toBe(true)
    expect(new Set(result.candidates.map((item) => `${item.channel}:${item.suggested_for.slice(0, 10)}`)).size).toBe(6)
    const weeks = result.candidates.reduce<Record<string, number>>((counts, item) => {
      const date = new Date(item.suggested_for)
      date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
      const key = date.toISOString().slice(0, 10)
      counts[key] = (counts[key] || 0) + 1
      return counts
    }, {})
    expect(Object.values(weeks).every((count) => count <= 3)).toBe(true)
  })

  it('is idempotent and requires a fresh snapshot', () => {
    expect(planSocialBacklog(input())).toEqual(planSocialBacklog(input()))
    const accomplishmentInput = input({ activities: [accomplishmentActivity()], research: [] })
    expect(planSocialBacklog(accomplishmentInput)).toEqual(planSocialBacklog(accomplishmentInput))
    expect(() => planSocialBacklog(input({ existing_snapshot_at: '2026-12-08T00:00:00.000Z' }))).toThrow('Current existing backlog and calendar snapshot required')
  })

  it('makes zero provider, publication, notification or database calls', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    try {
      const result = planSocialBacklog(input())
      expect(fetchSpy).not.toHaveBeenCalled()
      expect(result.side_effects_performed).toEqual([])
      expect(Object.values(result.policy.side_effects).every((value) => value === false)).toBe(true)
      expect(result.proposed_backlog_rows[0]).toMatchObject({ status: 'available', metadata: { review_required: true } })
      expect(result.proposed_calendar_rows[0]).toMatchObject({ authorization_status: 'pending', autonomy_eligible: false })
      const accomplishmentResult = planSocialBacklog(input({ activities: [accomplishmentActivity()], research: [] }))
      expect(accomplishmentResult.candidates).toHaveLength(1)
      expect(accomplishmentResult.proposed_calendar_rows[0]).toMatchObject({ authorization_status: 'pending', autonomy_eligible: false })
      expect(accomplishmentResult.side_effects_performed).toEqual([])
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally { fetchSpy.mockRestore() }
  })
})
