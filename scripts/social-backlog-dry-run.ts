/** Read-only metadata and explicitly shareable first-party artifact discovery. */
import { execFileSync } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'fs'
import { resolve } from 'path'
import { approvedRepositoryEvidenceProjections } from '../lib/social-repository-evidence'
import { planSocialBacklog, type SocialBacklogInput, type SocialDiscoveryActivity } from '../lib/social-backlog-orchestration'
import type { SocialTopicSourceProjection } from '../lib/social-topic-source-receipts'

type Config = Omit<SocialBacklogInput, 'activities' | 'now' | 'claude_export_status'> & {
  snapshot_source: 'supabase_read_only' | 'verified_export'
  claude_export?: { approved_by: string; activities: SocialDiscoveryActivity[] }
  approved_first_party_accomplishments?: SocialDiscoveryActivity[]
}
type ThreadMetadata = { id: string; cwd: string; git_sha: string | null }
type GitScanCounts = { metadata_only_roots: number; repositories_without_origin_main: number; repositories_scanned: number }
const DAY = 86_400_000

function command(file: string, args: string[], cwd?: string) {
  return execFileSync(file, args, { cwd, encoding: 'utf8', timeout: 20_000, maxBuffer: 20_000_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

export function readCodexTaskMetadata(dbPath: string): ThreadMetadata[] {
  try {
    const rows = command('sqlite3', ['-json', dbPath, 'SELECT id,cwd,git_sha FROM threads ORDER BY id'])
    return rows ? JSON.parse(rows) as ThreadMetadata[] : []
  } catch { return [] }
}

export function readCodexProjectRoots(dbPath: string): string[] {
  try {
    const rows = command('sqlite3', ['-json', dbPath, 'SELECT DISTINCT path FROM project_roots ORDER BY path'])
    return rows ? (JSON.parse(rows) as Array<{ path: string }>).map((row) => resolve(row.path)) : []
  } catch { return [] }
}

function linkedTask(threads: ThreadMetadata[], root: string, sha: string) {
  return threads.find((thread) => {
    if (thread.git_sha !== sha) return false
    try {
      const cwd = realpathSync(thread.cwd)
      return cwd === root || cwd.startsWith(`${root}/`)
    } catch { return false }
  })
}

export function discoverMarkedGitArtifacts(projectRoots: string[], threads: ThreadMetadata[], now: string, counts?: GitScanCounts): SocialDiscoveryActivity[] {
  const discovered: SocialDiscoveryActivity[] = []
  const seenRoots = new Set<string>()
  const cutoff = new Date(Date.parse(now) - 45 * DAY).toISOString()
  for (const projectPath of projectRoots) {
    let root = ''
    try { root = realpathSync(command('git', ['rev-parse', '--show-toplevel'], projectPath)) } catch { if (counts) counts.metadata_only_roots++; continue }
    if (seenRoots.has(root)) continue
    seenRoots.add(root)
    let log = ''
    try { command('git', ['rev-parse', '--verify', 'origin/main'], root) } catch { if (counts) counts.repositories_without_origin_main++; continue }
    try {
      if (counts) counts.repositories_scanned++
      log = command('git', [
        'log', 'origin/main', '--since', cutoff, '--max-count=100', '--regexp-ignore-case',
        '--grep=^Public-Safe: true$', '--grep=^Shareable: true$',
        '--format=%H%x1f%cI%x1f%s%x1f%B%x1e',
      ], root)
    } catch { continue }
    for (const record of log.split('\x1e').filter(Boolean)) {
      const [sha, observedAt, subject, body] = record.trim().split('\x1f')
      if (!/^[a-f0-9]{40}$/.test(sha || '') || !Number.isFinite(Date.parse(observedAt || '')) || !subject?.trim()) continue
      const marker = body?.match(/^(Public-Safe|Shareable):\s*true\s*$/im)?.[1]
      if (!marker) continue
      const boundaries = [...body.matchAll(/^Claim-Boundary:\s*(.+)$/gim)].map((match) => match[1].trim()).filter(Boolean)
      const topic = body.match(/^Social-Topic:\s*(.+)$/im)?.[1]?.trim() || subject
      const task = linkedTask(threads, root, sha)
      const project = root.split('/').at(-1) || root
      const proof: SocialDiscoveryActivity['proof'] = [{ kind: 'commit', ref: sha }]
      const markedPaths = [...body.matchAll(/^(?:Public-Safe-Artifact|Shareable-Artifact):\s*(.+)$/gim)].map((match) => match[1].trim())
      let changedPaths: string[] = []
      try { changedPaths = command('git', ['show', '--pretty=', '--name-only', sha], root).split('\n') } catch { /* commit proof remains */ }
      for (const path of markedPaths) {
        if (!changedPaths.includes(path) || path.includes('..') || path.startsWith('/')) continue
        const kind = /\.(png|jpe?g|webp)$/i.test(path) ? 'screenshot'
          : /(^|\/)(release|changelog)/i.test(path) ? 'release'
          : /\.(md|mdx|pdf)$/i.test(path) ? 'document' : null
        if (!kind) continue
        try {
          const bytes = execFileSync('git', ['show', `${sha}:${path}`], { cwd: root, timeout: 20_000, maxBuffer: 5_000_000, stdio: ['ignore', 'pipe', 'pipe'] })
          proof.push({ kind, ref: `${sha}:${path}`, sha256: createHash('sha256').update(bytes).digest('hex') })
        } catch { /* unavailable artifact stays out */ }
      }
      let origin = ''
      try { origin = command('git', ['remote', 'get-url', 'origin'], root).replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '').replace(/\/$/, '') } catch { /* PR proof is omitted */ }
      for (const match of body.matchAll(/^Shareable-PR:\s*(https:\/\/github\.com\/[^\s]+\/pull\/\d+)\s*$/gim)) {
        if (origin && match[1].startsWith(`${origin}/pull/`)) proof.push({ kind: 'pull_request', ref: match[1] })
      }
      discovered.push({
        source: 'git_commit', source_id: `git:${project}:${sha}`, project, title: subject.trim(),
        observed_at: observedAt, thread_id: task?.id, commit_sha: sha,
        proof, privacy: 'public_safe',
        privacy_approved_by: `git-trailer:${marker}:${sha}`, claim_boundaries: boundaries,
        topic_key: topic, channel: 'linkedin',
      })
    }
  }
  return discovered
}

/** Existing approved Portfolio source projections contain sanitized summaries and explicit privacy receipts. */
export function discoverApprovedRepositoryReceipts(projections: SocialTopicSourceProjection[], portfolioRoot: string): SocialDiscoveryActivity[] {
  const discovered: SocialDiscoveryActivity[] = []
  for (const item of projections) {
    if (item.approval_status !== 'approved' || item.privacy_classification !== 'public_safe' || item.raw_content_included !== false || !item.approved_by || !item.approved_summary) continue
    const paths = [item.metadata.repository_path, ...(Array.isArray(item.metadata.repository_paths) ? item.metadata.repository_paths : [])]
      .filter((path): path is string => typeof path === 'string' && Boolean(path.trim()))
    const proof: SocialDiscoveryActivity['proof'] = []
    for (const path of paths) {
      const full = resolve(portfolioRoot, path)
      if (!full.startsWith(`${resolve(portfolioRoot)}/`) || !existsSync(full)) continue
      try {
        command('git', ['ls-files', '--error-unmatch', '--', path], portfolioRoot)
        proof.push({ kind: 'document', ref: path, sha256: createHash('sha256').update(readFileSync(full)).digest('hex') })
      } catch { /* missing or untracked proof is omitted */ }
    }
    if (!proof.length) continue
    discovered.push({
      source: 'approved_repository_projection', source_id: item.receipt_id, project: 'Portfolio',
      title: item.approved_summary, observed_at: item.observed_at, proof,
      privacy: 'public_safe', privacy_approved_by: item.approved_by,
      claim_boundaries: ['Repository artifact only; no customer outcome, live provider, or current deployment claim.'],
      topic_key: item.source_id, channel: 'linkedin',
    })
  }
  return discovered
}

/** An approved accomplishment must still bind a local merged commit and the exact artifact bytes. */
export function verifyApprovedFirstPartyAccomplishments(activities: SocialDiscoveryActivity[]): SocialDiscoveryActivity[] {
  return activities.map((activity) => {
    const receipt = activity.accomplishment_receipt
    if (activity.claim_type !== 'first_party_accomplishment' || !receipt || activity.source !== 'github_pr') throw new Error('Approved accomplishment source or receipt is incomplete')
    const root = realpathSync(receipt.repository_path)
    if (realpathSync(command('git', ['rev-parse', '--show-toplevel'], root)) !== root) throw new Error('Accomplishment repository root does not match')
    const origin = command('git', ['remote', 'get-url', 'origin'], root).replace(/^git@github\.com:/, 'https://github.com/').replace(/\.git$/, '').replace(/\/$/, '')
    if (!receipt.merged_pr_url.startsWith(`${origin}/pull/`)) throw new Error('Accomplishment PR does not match repository origin')
    try { command('git', ['merge-base', '--is-ancestor', receipt.merge_commit_sha, 'origin/main'], root) }
    catch { throw new Error('Accomplishment commit is not on origin/main') }
    const artifact = realpathSync(resolve(root, receipt.artifact_ref))
    if (!artifact.startsWith(`${root}/`)) throw new Error('Accomplishment artifact is outside repository worktree')
    if (createHash('sha256').update(readFileSync(artifact)).digest('hex') !== receipt.artifact_sha256) throw new Error('Accomplishment artifact digest drifted')
    return activity
  })
}

export function runLocalDryRun(config: Config, now: string, threads: ThreadMetadata[], codexRoots: string[], portfolioRoot: string, projections: SocialTopicSourceProjection[]) {
  if (!['supabase_read_only', 'verified_export'].includes(config.snapshot_source)) throw new Error('Verified read-only backlog and calendar snapshot required')
  const gitScan: GitScanCounts = { metadata_only_roots: 0, repositories_without_origin_main: 0, repositories_scanned: 0 }
  const markedCommits = discoverMarkedGitArtifacts(codexRoots, threads, now, gitScan)
  const approvedReceipts = discoverApprovedRepositoryReceipts(projections, portfolioRoot)
  const approvedAccomplishments = verifyApprovedFirstPartyAccomplishments(config.approved_first_party_accomplishments || [])
  const claude = config.claude_export?.approved_by?.trim()
    ? config.claude_export.activities.filter((item) => item.source === 'claude_structured_export' && item.claude_export_approved)
    : []
  const receipt = planSocialBacklog({
    ...config, now, activities: [...markedCommits, ...approvedReceipts, ...approvedAccomplishments, ...claude],
    claude_export_status: claude.length ? 'approved_structured' : 'absent',
  })
  if (!markedCommits.length) receipt.blockers.push({ source_id: 'marked_git_artifacts', reason: 'No recent first-party Git commit carries an explicit public-safe or shareable marker.', owner_action: 'Use artifact-level safe/shareable receipts on future eligible work; do not infer eligibility from project or task presence.' })
  if (gitScan.repositories_without_origin_main) receipt.blockers.push({ source_id: 'git_source_availability', reason: `${gitScan.repositories_without_origin_main} registered Git repositories have no local origin/main tracking ref.`, owner_action: 'Provide an explicit approved source receipt for those projects or make their default-branch artifact history available to the local scan.' })
  return {
    ...receipt, local_project_roots_seen: codexRoots.length, codex_tasks_seen: threads.length,
    existing_snapshot_receipt: { source: config.snapshot_source, snapshot_at: config.existing_snapshot_at, backlog_rows: config.existing_backlog.length, calendar_rows: config.existing_calendar.length },
    git_scan: gitScan,
    marked_git_artifacts_seen: markedCommits.length,
    approved_repository_receipts_seen: approvedReceipts.length,
    approved_first_party_accomplishments_seen: approvedAccomplishments.length,
    claude_structured_exports_seen: claude.length,
  }
}

if (process.argv[1]?.endsWith('social-backlog-dry-run.ts')) {
  const configPath = process.argv[2]
  const outputPath = process.argv[3]
  if (!configPath || !outputPath) throw new Error('Usage: tsx scripts/social-backlog-dry-run.ts <read-only-snapshot-and-research.json> <receipt.json>')
  const configBytes = readFileSync(resolve(configPath))
  const config = JSON.parse(configBytes.toString('utf8')) as Config
  const now = new Date().toISOString()
  const dbPath = resolve(process.env.CODEX_THREAD_METADATA_DB || `${process.env.HOME}/.codex/state_5.sqlite`)
  const receipt = runLocalDryRun(config, now, readCodexTaskMetadata(dbPath), readCodexProjectRoots(dbPath), process.cwd(), approvedRepositoryEvidenceProjections(now))
  writeFileSync(resolve(outputPath), `${JSON.stringify({ ...receipt, input_sha256: createHash('sha256').update(configBytes).digest('hex') }, null, 2)}\n`, { flag: 'w', mode: 0o600 })
  process.stdout.write(`Dry-run receipt: ${resolve(outputPath)}; ${receipt.candidates.length} review-ready; ${receipt.blockers.length} blockers.\n`)
}
