import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildApprovedSourceProjection } from '../lib/social-topic-source-receipts'
import type { SocialDiscoveryActivity } from '../lib/social-backlog-orchestration'
import { discoverApprovedRepositoryReceipts, discoverMarkedGitArtifacts, verifyApprovedFirstPartyAccomplishments } from './social-backlog-dry-run'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))
const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const commit = (root: string, message: string) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', message], { cwd: root })

describe('local Social Content discovery', () => {
  it('scans project metadata but admits only commits with explicit shareability and claim boundaries', () => {
    const root = mkdtempSync(join(tmpdir(), 'social-backlog-'))
    roots.push(root)
    git(root, 'init', '-q')
    git(root, 'remote', 'add', 'origin', 'https://github.com/example/project.git')
    writeFileSync(join(root, 'RELEASE.md'), '# Synthetic release\n')
    git(root, 'add', 'RELEASE.md')
    commit(root, 'docs: unmarked release')
    const unmarked = git(root, 'rev-parse', 'HEAD')
    writeFileSync(join(root, 'RELEASE.md'), '# Synthetic release v2\n')
    git(root, 'add', 'RELEASE.md')
    commit(root, 'docs: record release proof\n\nPublic-Safe: true\nClaim-Boundary: Repository file only.\nPublic-Safe-Artifact: RELEASE.md\nShareable-PR: https://github.com/example/project/pull/12')
    const marked = git(root, 'rev-parse', 'HEAD')
    git(root, 'update-ref', 'refs/remotes/origin/main', marked)
    const now = new Date(Date.now() + 1000).toISOString()
    const rows = discoverMarkedGitArtifacts([root, root], [{ id: 'thread-1', cwd: root, git_sha: marked }], now)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ source: 'git_commit', thread_id: 'thread-1', commit_sha: marked, privacy: 'public_safe', claim_boundaries: ['Repository file only.'] })
    expect(rows[0].proof).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'release', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) }), expect.objectContaining({ kind: 'pull_request', ref: 'https://github.com/example/project/pull/12' })]))
    expect(rows[0].source_id).not.toContain(unmarked)
  })

  it('uses only approved sanitized source projections with tracked file proof', () => {
    const root = mkdtempSync(join(tmpdir(), 'social-backlog-receipt-'))
    roots.push(root)
    git(root, 'init', '-q')
    writeFileSync(join(root, 'proof.md'), '# Synthetic proof\n')
    git(root, 'add', 'proof.md')
    const receipt = buildApprovedSourceProjection({
      sourceGroup: 'repository_documents', sourceKind: 'approved_repository_document', sourceId: 'synthetic:proof',
      lifecycleStage: 'insight', label: 'Synthetic', approvedSummary: 'A reviewed repository proof exists.',
      privacyClassification: 'public_safe', provenance: 'synthetic:proof.md', approvedAt: new Date().toISOString(),
      approvedBy: 'synthetic-reviewer', metadata: { repository_path: 'proof.md' },
    })
    expect(discoverApprovedRepositoryReceipts([receipt], root)).toEqual([expect.objectContaining({ source_id: receipt.receipt_id, privacy: 'public_safe', proof: [expect.objectContaining({ sha256: expect.stringMatching(/^[a-f0-9]{64}$/) })] })])
    expect(discoverApprovedRepositoryReceipts([{ ...receipt, privacy_classification: 'client_safe_summary' }], root)).toEqual([])
  })

  it('verifies an approved accomplishment against merged local history and exact artifact bytes', () => {
    const root = mkdtempSync(join(tmpdir(), 'social-accomplishment-'))
    roots.push(root)
    git(root, 'init', '-q')
    git(root, 'remote', 'add', 'origin', 'https://github.com/example/project.git')
    writeFileSync(join(root, 'proof.md'), '# Synthetic merged proof\n')
    git(root, 'add', 'proof.md')
    commit(root, 'feat: add synthetic proof')
    const sha = git(root, 'rev-parse', 'HEAD')
    git(root, 'update-ref', 'refs/remotes/origin/main', sha)
    const artifact = join(root, 'walkthrough.mp4')
    writeFileSync(artifact, 'synthetic media bytes')
    const digest = createHash('sha256').update('synthetic media bytes').digest('hex')
    const item: SocialDiscoveryActivity = {
      source: 'github_pr', source_id: 'github:example/project:pull/12', project: 'Synthetic', title: 'Synthetic accomplishment',
      observed_at: '2026-12-09T12:00:00Z', topic_key: 'synthetic-accomplishment', channel: 'linkedin',
      proof: [{ kind: 'pull_request', ref: 'https://github.com/example/project/pull/12' }, { kind: 'commit', ref: sha }, { kind: 'video', ref: artifact, sha256: digest }],
      privacy: 'public_safe', privacy_approved_by: 'owner', claim_boundaries: ['Synthetic proof only.'], claim_type: 'first_party_accomplishment',
      accomplishment_receipt: { receipt_id: 'synthetic:one', repository_path: root, merged_pr_url: 'https://github.com/example/project/pull/12', merge_commit_sha: sha, merged_at: '2026-12-09T12:00:00Z', artifact_ref: artifact, artifact_sha256: digest, approved_by: 'owner', approved_at: '2026-12-10T12:00:00Z', public_safe: true, raw_content_included: false },
    }
    expect(verifyApprovedFirstPartyAccomplishments([item])).toEqual([item])
    writeFileSync(artifact, 'drifted media bytes')
    expect(() => verifyApprovedFirstPartyAccomplishments([item])).toThrow('Accomplishment artifact digest drifted')
    writeFileSync(artifact, 'synthetic media bytes')
    writeFileSync(join(root, 'proof.md'), '# New unmerged proof\n')
    git(root, 'add', 'proof.md')
    commit(root, 'feat: stage unmerged proof')
    const unmerged = git(root, 'rev-parse', 'HEAD')
    const unmergedItem = { ...item, accomplishment_receipt: { ...item.accomplishment_receipt!, merge_commit_sha: unmerged } }
    expect(() => verifyApprovedFirstPartyAccomplishments([unmergedItem])).toThrow('Accomplishment commit is not on origin/main')
  })
})
