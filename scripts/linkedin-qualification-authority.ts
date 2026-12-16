import { createPublicKey, verify } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { z } from 'zod'
import { digest, fingerprint, reviewTime, sha256, timestamp } from '../lib/social-calendar-five-reviews'
import { verifyReviewFiles } from '../lib/social-calendar-review-intake'
import { IMAGE_POLICY } from '../lib/social-calendar-preparation'
import { retainedImageHistory } from '../lib/linkedin-image-evidence'

const id = z.guid().lowercase()
const yes = z.literal(true)
export const authority = z.strictObject({
  database: z.strictObject({ host: z.hostname(), port: z.number().int().positive(), user: z.string().min(1), database: z.string().min(1) }),
  captain_key: z.string(), owner_key: z.string(), owner: id, account_id: z.string().regex(/^urn:li:person:[\w-]+$/),
  authority_version: z.string().min(1), policy_id: z.string().min(1), policy_version: z.string().min(1),
  valid_from: timestamp, expires_at: timestamp, retention_until: timestamp,
  observations_from: timestamp, evidence_expires_at: timestamp, original_export_sha256: digest,
})
const grant = z.strictObject({
  purpose: z.literal(IMAGE_POLICY), action: z.enum(['stage', 'register']), authority_sha256: digest,
  calendar_id: id, queue_id: id, topic_id: id, handoff_id: id, research_id: id, run_id: id, artifact_id: id, approval_id: id,
  issued_at: timestamp, expires_at: timestamp, research_sha256: digest, history_sha256: digest, replacement_sha256: digest.nullable(),
  date_transition_sha256: digest.nullable(),
  original_export_sha256: digest, proposal_sha256: digest, request_sha256: digest, pins_sha256: digest.nullable(),
  entity_mapping_verified: yes, export_schema_verified: yes, rights_cleared: yes, privacy_cleared: yes,
  portfolio_admin_retention_approved: yes, rollback_verified: yes, external_execution: z.literal(false),
})
// New copy requires a separate owner and Captain attestation. This is not
// one of the five saved-version reviews or the final analytics decision.
const replacement = z.strictObject({
  prior_sha256: digest, proposal_sha256: digest, approved_by: id, approved_at: timestamp,
  prior_calendar_version: timestamp, prior_queue_version: timestamp,
  proposal_calendar_version: timestamp, proposal_queue_version: timestamp,
  editorial_revision_sha256: digest, challenger_sha256: digest, packet_id: id,
  editorial_revision: z.literal('passed'), editorial_challenger: z.literal('passed'),
  approval_status: z.literal('approved'), external_execution: z.literal(false),
  practitioner_content_quality: z.record(z.string(), z.unknown()), experiment_tags: z.record(z.string(), z.unknown()),
})
const dateTransition = z.strictObject({
  calendar_id: id, queue_id: id, handoff_id: id, topic_id: id,
  proposal_sha256: digest, prior_sha256: digest, previous_scheduled_for: timestamp, saved_scheduled_for: timestamp,
  approved_by: id, approved_at: timestamp, authorization_sha256: digest,
  status: z.literal('approved_and_saved'), external_execution: z.literal(false),
})
const decision = z.strictObject({ grant_sha256: digest, plan_sha256: digest, decided_at: timestamp })
const request = z.strictObject({
  image_url: z.url(), image_sha256: digest, review_mp4_sha256: digest, alt_text: z.string().min(1), post_sha256: digest,
  source_commit: z.string().regex(/^[a-f0-9]{40}$/), source_pins_sha256: digest, rebind: z.boolean(),
  retire_reminders: z.boolean(), jit_refresh_packet_sha256: digest, jit_refreshed_at: timestamp, jit_refresh_expires_at: timestamp,
  jit_refresh_status: z.literal('passed_internal_review'),
  review_checks: z.strictObject({ privacy: z.literal('pass'), originality: z.literal('pass'),
    source: z.enum(['pass', 'pass_with_jit_refresh']) }),
})
export type Authority = z.infer<typeof authority>
export type Grant = z.infer<typeof grant>

function signed(key: string, value: unknown, signature: string) {
  const publicKey = createPublicKey(key)
  if (publicKey.asymmetricKeyType !== 'ed25519' || !verify(null, Buffer.from(fingerprint(value)), publicKey,
    Buffer.from(signature, 'base64'))) throw Error('Unverified signature')
  return publicKey.export({ type: 'spki', format: 'der' }).toString('hex')
}

export function validTime(policy: Authority, g: Grant, now: Date) {
  const start = reviewTime(g.issued_at), end = reviewTime(g.expires_at)
  const expiry = reviewTime(policy.evidence_expires_at)
  if (g.original_export_sha256 !== policy.original_export_sha256
    || !(reviewTime(policy.observations_from) < start && end <= expiry
    && expiry <= Math.min(reviewTime(policy.expires_at), reviewTime(policy.retention_until))
    && reviewTime(policy.valid_from) <= start && start <= +now * 1000 && +now * 1000 < end
    && end <= reviewTime(policy.expires_at) && end - start <= 86_400_000_000 && end <= reviewTime(policy.retention_until)))
    throw Error('Expired authorization')
}

function privatePath(path: string, directory: boolean) {
  const stat = lstatSync(path)
  if (stat.uid !== process.getuid!() || realpathSync(path) !== path
    || !(directory ? stat.isDirectory() && (stat.mode & 0o777) === 0o700
      : stat.isFile() && stat.nlink === 1 && (stat.mode & 0o777) === 0o600)) throw Error('Unsafe path')
}

export function loadAuthority() {
  const root = process.platform === 'darwin' ? '/private/etc' : '/etc'
  const path = join(root, 'portfolio/linkedin-qualification.json')
  for (const entry of [root, dirname(path), path]) {
    const stat = lstatSync(entry)
    if (!(entry === path ? stat.isFile() && stat.nlink === 1 : stat.isDirectory())
      || stat.uid !== 0 || (stat.mode & 0o022) || realpathSync(entry) !== entry) throw Error('Untrusted authority')
  }
  return authority.parse(JSON.parse(readFileSync(path, 'utf8')))
}

export function readIntake(policy: Authority, directory: string, commit: boolean, now: Date) {
  const root = resolve(directory)
  privatePath(root, true)
  for (let dir = root; dir !== dirname(dir); dir = dirname(dir)) {
    if (existsSync(join(dir, '.git')) || dir === process.cwd()) throw Error('Evidence belongs outside source control')
  }
  const bytes = (name: string, hash?: string) => {
    const path = join(root, name)
    privatePath(path, false)
    const file = readFileSync(path)
    if (hash && sha256(file) !== hash) throw Error('Evidence digest mismatch')
    return file
  }
  const json = (name: string, hash?: string) => JSON.parse(bytes(name, hash).toString('utf8'))
  const envelope = json('grant.json')
  const g = grant.parse(envelope.grant)
  if (g.authority_sha256 !== fingerprint(policy)
    || signed(policy.owner_key, g, envelope.owner) === signed(policy.captain_key, g, envelope.captain)
    || (g.action === 'register') !== !!g.pins_sha256) throw Error('Independent authority required')
  validTime(policy, g, now)
  const permit = commit ? json('decision.json') : null
  const approval = commit ? decision.parse(permit.decision) : null
  if (approval) {
    signed(policy.owner_key, approval, permit.signature)
    if (approval.grant_sha256 !== fingerprint(g) || reviewTime(approval.decided_at) < reviewTime(g.issued_at)
      || reviewTime(approval.decided_at) > +now * 1000) throw Error('Invalid owner decision')
  }

  // The signed grant is verified before opening any private evidence.
  const spec = request.parse(json('request.json', g.request_sha256))
  const analytics = retainedImageHistory.parse(json('measurements.json', g.history_sha256))
  if ([analytics.candidate, ...analytics.comparables, ...analytics.baseline_sources].some(row =>
    row.account_id !== policy.account_id || reviewTime(row.observed_at) < reviewTime(policy.observations_from)
    || row.policy.expires_at !== policy.evidence_expires_at || reviewTime(row.policy.issued_at) < reviewTime(policy.valid_from)
    || reviewTime(row.policy.issued_at) > reviewTime(g.issued_at))) throw Error('Unapproved evidence scope')
  let transition: z.infer<typeof dateTransition> | undefined
  let versions: { calendar: string; queue: string; scheduled_for: string } | undefined
  let edit: { evidence: z.infer<typeof replacement>; caption: string } | undefined
  if (g.action === 'stage') {
    const proposal = json('proposal.json', g.proposal_sha256)
    versions = { calendar: timestamp.parse(proposal.calendar_version), queue: timestamp.parse(proposal.queue_version),
      scheduled_for: timestamp.parse(proposal.calendar_review_at) }
    const hashes = z.record(z.string(), digest).parse(proposal.sha256)
    const images = Object.keys(hashes).filter(name => /^review\/.*\.(png|jpe?g|webp|gif)$/i.test(name))
    const matches = (key: string, value: string) => [proposal[key], proposal[key + '_id']].filter(v => v !== undefined).length === 1
      && (proposal[key] ?? proposal[key + '_id']) === value
    if (proposal.project !== 'Portfolio' || proposal.channel !== 'linkedin' || !matches('queue', g.queue_id)
      || !matches('calendar', g.calendar_id) || !matches('work_item', g.topic_id) || proposal.external_execution !== false
      || [proposal.commit, proposal.source_commit].filter(v => v !== undefined).length !== 1
      || (proposal.commit ?? proposal.source_commit) !== spec.source_commit || hashes['review/caption.txt'] !== spec.post_sha256
      || hashes['review/alt.txt'] !== sha256(spec.alt_text) || hashes['review/walkthrough.mp4'] !== spec.review_mp4_sha256
      || images.length !== 1 || !/^review\/[a-zA-Z0-9_-]+\.(png|jpe?g|webp)$/i.test(images[0])
      || hashes[images[0]] !== spec.image_sha256) throw Error('Wrong approved proposal')
    for (const path of [images[0], 'review/caption.txt', 'review/alt.txt', 'review/walkthrough.mp4']) bytes(path, hashes[path])
    if (g.date_transition_sha256) {
      const receipt = json('date-transition.json', g.date_transition_sha256)
      transition = dateTransition.parse(receipt.evidence)
      signed(policy.owner_key, transition, receipt.owner)
      signed(policy.captain_key, transition, receipt.captain)
      if (transition.calendar_id !== g.calendar_id || transition.queue_id !== g.queue_id || transition.handoff_id !== g.handoff_id
        || transition.topic_id !== g.topic_id || transition.proposal_sha256 !== g.proposal_sha256 || transition.approved_by !== policy.owner
        || transition.previous_scheduled_for !== versions.scheduled_for || reviewTime(transition.approved_at) <= reviewTime(versions.calendar)
        || reviewTime(transition.approved_at) < reviewTime(policy.valid_from) || reviewTime(transition.approved_at) > reviewTime(g.issued_at))
        throw Error('Invalid date transition')
    }
    if (g.replacement_sha256) {
      const signedEdit = json('replacement.json', g.replacement_sha256)
      const evidence = replacement.parse(signedEdit.evidence)
      signed(policy.owner_key, evidence, signedEdit.owner)
      signed(policy.captain_key, evidence, signedEdit.captain)
      if (evidence.approved_by !== policy.owner || evidence.proposal_sha256 !== g.proposal_sha256
        || evidence.proposal_calendar_version !== versions.calendar || evidence.proposal_queue_version !== versions.queue
        || reviewTime(evidence.approved_at) > reviewTime(g.issued_at) || reviewTime(evidence.approved_at) < reviewTime(policy.valid_from)
        || evidence.editorial_revision_sha256 === evidence.challenger_sha256) throw Error('Unapproved replacement')
      edit = { evidence, caption: bytes('review/caption.txt', spec.post_sha256).toString('utf8') }
    }
  }
  const pins = g.pins_sha256 ? json('pins.json', g.pins_sha256) : null
  if (pins) {
    for (const name of ['calendar.json', 'queue.json', 'manifest.json', ...Object.keys(pins.verified_file_hashes),
      ...pins.runs.map((run: { path: string }) => run.path)]) {
      if (!/^[\w./-]+$/.test(name) || name.startsWith('/') || name.split('/').includes('..')) throw Error('Unsafe reviewer path')
      privatePath(join(root, name), false)
    }
  }
  const verified = pins ? verifyReviewFiles(root, pins, now, true) : null
  if (verified?.summary.release_holds) throw Error('Unresolved review holds')
  const packet = verified?.packet ?? null
  if (packet && (reviewTime(packet.reviews[4].completed_at) >= reviewTime(g.issued_at)
    || packet.binding.source_commit !== spec.source_commit
    || packet.binding.review_mp4_sha256 !== spec.review_mp4_sha256 || packet.binding.media_sha256s[0] !== spec.image_sha256
    || packet.binding.alt_texts[0] !== spec.alt_text || packet.binding.source_manifest_sha256 === g.proposal_sha256
    || (approval && reviewTime(approval.decided_at) <= reviewTime(packet.reviews[4].completed_at)))) throw Error('Review mismatch')
  return { policy, g, spec, analytics, packet, approval, edit, versions, transition }
}
export type Intake = ReturnType<typeof readIntake>
