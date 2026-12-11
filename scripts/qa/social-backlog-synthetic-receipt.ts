import { mkdirSync, writeFileSync } from 'fs'
import { dirname, resolve } from 'path'
import { planSocialBacklog } from '../../lib/social-backlog-orchestration'

const output = resolve(process.argv[2] || 'docs/social-content/qa/backlog-orchestration/synthetic-receipt.json')
const now = '2026-12-10T12:00:00.000Z'
const receipt = planSocialBacklog({
  now,
  existing_snapshot_at: now,
  existing_backlog: [],
  existing_calendar: [],
  claude_export_status: 'absent',
  activities: [{
    source: 'git_commit', source_id: 'synthetic:git:abcdef0123456789', commit_sha: 'abcdef0123456789',
    project: 'Synthetic Portfolio', title: 'Document a source review workflow',
    observed_at: '2026-12-09T12:00:00.000Z', topic_key: 'source-review-workflow', channel: 'linkedin',
    proof: [{ kind: 'commit', ref: 'abcdef0123456789' }],
    privacy: 'public_safe', privacy_approved_by: 'synthetic-reviewer',
    claim_boundaries: ['A synthetic implementation example; no live customer or outcome claim.'],
  }],
  research: [{
    topic_key: 'source-review-workflow', receipt_id: 'synthetic:public-research:1',
    source_url: 'https://example.org/research', title: 'Synthetic comparison', attribution: 'Synthetic author',
    observed_at: '2026-12-09T12:00:00.000Z', expires_at: '2026-12-15T12:00:00.000Z',
    capture_sha256: 'a'.repeat(64),
    outlier_method: 'Synthetic same-topic, same-audience views over baseline',
    comparisons: [
      { source_url: 'https://example.org/a', views: 250, baseline_views: 100, capture_sha256: 'b'.repeat(64) },
      { source_url: 'https://example.org/b', views: 110, baseline_views: 100, capture_sha256: 'c'.repeat(64) },
      { source_url: 'https://example.org/c', views: 95, baseline_views: 100, capture_sha256: 'd'.repeat(64) },
    ],
  }],
})
mkdirSync(dirname(output), { recursive: true })
writeFileSync(output, `${JSON.stringify({ fixture: 'synthetic_only', ...receipt }, null, 2)}\n`)
process.stdout.write(`${output}\n`)
