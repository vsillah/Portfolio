/** Local, read-only discovery. No transcript, screen-history, provider, or database access. */
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { readFileSync, realpathSync, writeFileSync } from 'fs'
import { resolve } from 'path'
import { planSocialBacklog, type SocialBacklogInput, type SocialDiscoveryActivity } from '../lib/social-backlog-orchestration'

type ProjectPolicy = {
  path: string
  public_commit_titles_approved: boolean
  privacy_approved_by: string
  claim_boundaries: string[]
  channel: SocialDiscoveryActivity['channel']
  public_repo_url?: string
}
type Config = Omit<SocialBacklogInput, 'activities' | 'now' | 'claude_export_status'> & {
  projects: ProjectPolicy[]
  claude_export?: { approved_by: string; activities: SocialDiscoveryActivity[] }
}
type ThreadMetadata = { id: string; cwd: string; git_sha: string | null }

function command(file: string, args: string[], cwd?: string) {
  return execFileSync(file, args, { cwd, encoding: 'utf8', timeout: 15_000, maxBuffer: 2_000_000 }).trim()
}

export function readCodexTaskMetadata(dbPath: string): ThreadMetadata[] {
  try {
    const rows = command('sqlite3', ['-json', dbPath, 'SELECT id,cwd,git_sha FROM threads WHERE git_sha IS NOT NULL AND archived = 0 ORDER BY updated_at DESC LIMIT 1000'])
    return rows ? JSON.parse(rows) as ThreadMetadata[] : []
  } catch { return [] }
}

export function readCodexProjectRoots(dbPath: string): string[] {
  try {
    const rows = command('sqlite3', ['-json', dbPath, 'SELECT DISTINCT path FROM project_roots ORDER BY path'])
    return rows ? (JSON.parse(rows) as Array<{ path: string }>).map((row) => resolve(row.path)) : []
  } catch { return [] }
}

export function discoverApprovedProjectCommits(projects: ProjectPolicy[], threads: ThreadMetadata[], now: string): SocialDiscoveryActivity[] {
  const discovered: SocialDiscoveryActivity[] = []
  const cutoff = new Date(Date.parse(now) - 45 * 86_400_000).toISOString()
  for (const policy of projects) {
    if (policy.public_commit_titles_approved !== true || !policy.privacy_approved_by?.trim() || !policy.claim_boundaries?.length || !/^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/.test(policy.public_repo_url || '')) continue
    let path = ''
    try { path = realpathSync(resolve(policy.path)) } catch { continue }
    let root = ''
    let log = ''
    try {
      root = realpathSync(command('git', ['rev-parse', '--show-toplevel'], path))
      if (root !== path) continue
      const remote = command('git', ['remote', 'get-url', 'origin'], path)
      const normalizedRemote = remote.replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '').replace(/\/$/, '')
      if (normalizedRemote !== policy.public_repo_url!.replace(/\/$/, '')) continue
      log = command('git', ['log', 'origin/main', '--since', cutoff, '--max-count=30', '--format=%H%x09%cI%x09%s'], path)
    } catch { continue }
    const project = root.split('/').at(-1) || root
    for (const line of log.split('\n').filter(Boolean)) {
      const [sha, observedAt, ...subjectParts] = line.split('\t')
      const title = subjectParts.join('\t').trim()
      if (!/^[a-f0-9]{40}$/.test(sha || '') || !title || !Number.isFinite(Date.parse(observedAt || ''))) continue
      const linkedThread = threads.find((thread) => {
        if (thread.git_sha !== sha) return false
        try {
          const threadRoot = realpathSync(thread.cwd)
          return threadRoot === root || threadRoot.startsWith(`${root}/`)
        } catch { return false }
      })
      const key = title.replace(/^(feat|fix|docs|chore|refactor|test|ci)(\([^)]*\))?:\s*/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      const proof: SocialDiscoveryActivity['proof'] = [{ kind: 'commit', ref: sha }]
      let changedPaths = ''
      try { changedPaths = command('git', ['show', '--pretty=', '--name-only', sha], root) } catch { /* commit still proves its own existence */ }
      for (const artifactPath of changedPaths.split('\n').filter(Boolean).slice(0, 30)) {
        const kind = /\.(png|jpe?g|webp)$/i.test(artifactPath) ? 'screenshot'
          : /(^|\/)(release|changelog)/i.test(artifactPath) ? 'release'
          : /\.(md|mdx|pdf)$/i.test(artifactPath) ? 'document' : null
        if (!kind) continue
        try {
          const bytes = execFileSync('git', ['show', `${sha}:${artifactPath}`], { cwd: root, timeout: 15_000, maxBuffer: 2_000_000 })
          proof.push({ kind, ref: `${sha}:${artifactPath}`, sha256: createHash('sha256').update(bytes).digest('hex') })
        } catch { /* oversized or unavailable artifact is omitted */ }
      }
      const prNumber = title.match(/\(#(\d+)\)$/)?.[1]
      if (prNumber && /^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/.test(policy.public_repo_url || '')) {
        proof.push({ kind: 'pull_request', ref: `${policy.public_repo_url!.replace(/\/$/, '')}/pull/${prNumber}` })
      }
      discovered.push({
        source: 'git_commit',
        source_id: linkedThread ? `codex:${linkedThread.id}:commit:${sha}` : `git:${project}:${sha}`,
        project,
        title,
        observed_at: observedAt,
        thread_id: linkedThread?.id,
        commit_sha: sha,
        proof,
        privacy: 'public_safe',
        privacy_approved_by: policy.privacy_approved_by,
        claim_boundaries: policy.claim_boundaries,
        topic_key: key,
        channel: policy.channel,
      })
    }
  }
  return discovered
}

export function runLocalDryRun(config: Config, now: string, threads: ThreadMetadata[], codexRoots: string[] = []) {
  const local = discoverApprovedProjectCommits(config.projects, threads, now)
  const claude = config.claude_export?.approved_by?.trim()
    ? config.claude_export.activities.filter((item) => item.source === 'claude_structured_export' && item.claude_export_approved)
    : []
  const receipt = planSocialBacklog({
    ...config,
    now,
    activities: [...local, ...claude],
    claude_export_status: claude.length ? 'approved_structured' : 'absent',
  })
  const approvedRoots = new Set(config.projects.filter((item) => item.public_commit_titles_approved && item.privacy_approved_by?.trim() && item.public_repo_url).map((item) => resolve(item.path)))
  if (!approvedRoots.size) receipt.blockers.push({ source_id: 'local_projects', reason: 'No local Codex project has an approved public-safe commit-title policy.', owner_action: 'Approve project roots and public-safe title handling in the local config before running discovery.' })
  return { ...receipt, local_project_roots_seen: codexRoots.length, local_project_roots_approved: codexRoots.filter((root) => approvedRoots.has(root)).length }
}

if (process.argv[1]?.endsWith('social-backlog-dry-run.ts')) {
  const configPath = process.argv[2]
  const outputPath = process.argv[3]
  if (!configPath || !outputPath) throw new Error('Usage: tsx scripts/social-backlog-dry-run.ts <approved-config.json> <receipt.json>')
  const config = JSON.parse(readFileSync(resolve(configPath), 'utf8')) as Config
  const now = new Date().toISOString()
  const dbPath = resolve(process.env.CODEX_THREAD_METADATA_DB || `${process.env.HOME}/.codex/state_5.sqlite`)
  const receipt = runLocalDryRun(config, now, readCodexTaskMetadata(dbPath), readCodexProjectRoots(dbPath))
  writeFileSync(resolve(outputPath), `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'w', mode: 0o600 })
  process.stdout.write(`Dry-run receipt: ${resolve(outputPath)}; ${receipt.candidates.length} review-ready; ${receipt.blockers.length} blockers.\n`)
}
