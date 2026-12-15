/**
 * Run from Portfolio with the directory containing both protected QA snapshots:
 * node_modules/.bin/tsx scripts/agentified-instagram-readiness.ts <qa-artifacts>
 * Exit 0 means a blocked plan was verified. Exit 1 means the proof failed.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { assessInstagramReservation, blockedReadiness, snapshotDigests, workshopProof } from '../lib/agentified-instagram-readiness'
import { instagramCarouselReviews } from '../lib/agentified-instagram-review'

const [original, renewal] = instagramCarouselReviews
const inventoryDigest = 'bffa31cde330d4cdf74375fa49e454d942d611060db1118dea1ee81bbd9a2d16'
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const root = realpathSync(resolve(__dirname, '..'))
function requireProof(valid: boolean) {
  if (!valid) throw new Error('Evidence mismatch')
}
function read(rootPath: string, name: string, expected: string) {
  const path = resolve(rootPath, name)
  requireProof(path.startsWith(rootPath + sep) && realpathSync(path) === path && statSync(path).isFile())
  const bytes = readFileSync(path)
  requireProof(digest(bytes) === expected)
  return bytes.toString('utf8')
}
function localGit(...args: string[]) {
  return execFileSync('git', ['--no-replace-objects', '--no-optional-locks', ...args], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000,
    env: { PATH: process.env.PATH, NODE_ENV: 'production', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0' },
  })
}

function verifyImplementation(pins: Record<string, string>) {
  const { merge_commit_sha: merge, merged_at, artifact_ref: file, artifact_sha256: expected } = workshopProof
  localGit('merge-base', '--is-ancestor', merge, renewal.source_commit)
  localGit('merge-base', '--is-ancestor', renewal.source_commit, 'HEAD')
  const commit = localGit('show', '-s', '--format=%ct %s', merge).toString().trim()
  requireProof(commit.startsWith(String(Date.parse(merged_at) / 1000) + ' ') && commit.endsWith('(#1240)'))
  requireProof(digest(localGit('show', merge + ':' + file)) === expected && pins[file] === expected)
  for (const [name, hash] of Object.entries(pins)) {
    requireProof(digest(localGit('show', renewal.source_commit + ':' + name)) === hash)
    read(root, name, hash)
  }
}

function verifyReviewFiles(dir: string, evidence: Record<string, any>) {
  const inventory = read(dir, 'SHA256SUMS', inventoryDigest).trimEnd().split('\n')
  requireProof(inventory.length === 52)
  for (const line of inventory) read(dir, line.slice(66), line.slice(0, 64))
  const manifest = JSON.parse(read(dir, 'manifest.json', original.manifest_sha256))
  const qa = JSON.parse(read(dir, 'human-qa-receipt.json', original.human_qa_sha256))
  requireProof(qa.decision === 'human_qa_approved' && qa.scope === 'local_review_only'
    && qa.recorded_at === renewal.visual_human_qa_approved_at && qa.expires_at === original.expires_at
    && qa.calendar_slot_authorized === false && Object.values(qa.permissions).every(flag => flag === false)
    && qa.package_fingerprint === original.package_fingerprint && qa.manifest_sha256 === original.manifest_sha256
    && qa.source_manifest_sha256 === renewal.source_manifest_sha256 && qa.reviewed.slides.length === 8)
  const proof = evidence.renewal
  requireProof(proof.caption_sha256 === original.caption_sha256 && proof.alt_text_sha256 === original.alt_text_sha256
    && proof.mp4_sha256 === renewal.mp4_sha256 && proof.mp4_role === 'review_only'
    && proof.source_manifest_sha256 === original.source_manifest_sha256)
  for (const [i, slide] of qa.reviewed.slides.entries()) {
    requireProof(slide.order === i + 1 && slide.sha256 === proof.asset_sha256s[i]
      && manifest.ordered_slides[i].image.sha256 === slide.sha256)
  }
  const assessments = JSON.parse(read(dir, manifest.assessments.file, proof.assessment_file_sha256))
  const kinds = ['source', 'voice', 'framework', 'privacy', 'visual', 'challenger']
  requireProof(assessments.length === kinds.length)
  for (const [i, kind] of kinds.entries()) {
    const local = assessments[i], ref = evidence.assessmentRefs[i]
    requireProof(local.kind === kind && ref.kind === kind && local.evidence.sha256 === ref.evidence_sha256
      && local.assessment === 'pass_for_local_editorial_review' && local.live_receipt === false && local.human_approval === false)
    read(dir, local.evidence.file, ref.evidence_sha256)
  }
  const sources = JSON.parse(read(dir, manifest.source_check.file, proof.source_check_sha256))
  requireProof(isDeepStrictEqual(sources.source_files_sha256, evidence.original_pins))
  read(dir, manifest.owner_scope.file, proof.source_scope_sha256)
}

export function readInstagramReadiness(directory: string) {
  try {
    const parent = realpathSync(directory)
    const snapshot = resolve(parent, 'agentified-instagram-fed965e6')
    const trusted = {
      evidence: read(snapshot, 'evidence.json', snapshotDigests.evidence),
      verification: read(snapshot, 'verification.json', snapshotDigests.verification),
    }
    const evidence = JSON.parse(trusted.evidence)
    const internal = read(snapshot, 'internal.json', evidence.internal_packet_sha256)
    verifyImplementation(evidence.renewed_pins)
    verifyReviewFiles(resolve(parent, 'agentified-instagram-4552fb97'), evidence)
    return assessInstagramReservation(internal, trusted, new Date())
  } catch {
    // Errors can contain protected paths, receipt text and Git output.
    return blockedReadiness('snapshot')
  }
}

if (process.argv[1]?.endsWith('agentified-instagram-readiness.ts')) {
  const result = process.argv.length === 3 ? readInstagramReadiness(process.argv[2]) : blockedReadiness('snapshot')
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  if (!result.proposal) process.exitCode = 1
}
