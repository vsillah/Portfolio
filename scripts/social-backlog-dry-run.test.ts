import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { discoverApprovedProjectCommits } from './social-backlog-dry-run'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))
const git = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()

describe('local Social Content discovery', () => {
  it('reads only approved public-origin commits and links task metadata without treating it as authorship', () => {
    const root = mkdtempSync(join(tmpdir(), 'social-backlog-'))
    roots.push(root)
    git(root, 'init', '-q')
    git(root, 'remote', 'add', 'origin', 'https://github.com/example/public-project.git')
    writeFileSync(join(root, 'RELEASE.md'), '# Synthetic release\n')
    git(root, 'add', 'RELEASE.md')
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', 'docs: record release proof'], { cwd: root })
    const sha = git(root, 'rev-parse', 'HEAD')
    git(root, 'update-ref', 'refs/remotes/origin/main', sha)
    const policy = { path: root, public_commit_titles_approved: true, public_repo_url: 'https://github.com/example/public-project', privacy_approved_by: 'owner', claim_boundaries: ['Release file only.'], channel: 'linkedin' as const }
    const now = new Date(Date.now() + 1000).toISOString()
    const rows = discoverApprovedProjectCommits([policy], [{ id: 'thread-1', cwd: root, git_sha: sha }], now)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ source: 'git_commit', thread_id: 'thread-1', commit_sha: sha, privacy: 'public_safe' })
    expect(rows[0].proof).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'release', sha256: expect.stringMatching(/^[a-f0-9]{64}$/) })]))
    expect(discoverApprovedProjectCommits([{ ...policy, public_commit_titles_approved: false }], [], now)).toEqual([])
    expect(discoverApprovedProjectCommits([{ ...policy, public_repo_url: 'https://github.com/other/repo' }], [], now)).toEqual([])
  })
})
