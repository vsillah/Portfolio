import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import {
  buildCalendarCreativeBinding, calendarCreative, digest, fingerprint, object, orderedMedia,
  productionReference, REVIEW_SEQUENCE, REVIEW_VERSION, reviewTime, sha256, timestamp, validateCalendarReviews,
  type CalendarReviewPacket, type ReviewRow,
} from './social-calendar-five-reviews'

const required = z.string().trim().min(1)
const files = z.record(required, digest)
const trust = z.strictObject({
  manifest_sha256: digest,
  verified_file_hashes: files,
  runs: z.array(z.strictObject({
    agent_key: z.enum(REVIEW_SEQUENCE), role: required, run_id: z.uuid(), path: required, result_sha256: digest,
  })).length(REVIEW_SEQUENCE.length),
})
const result = z.object({
  agent_key: z.enum(REVIEW_SEQUENCE), role: required, manifest_sha256: digest, verified_file_hashes: files,
  reviewed_at_utc: timestamp, prior_receipt: digest.nullable(), verdict: z.literal('PASS'),
  reasons: z.array(required).min(1), required_fixes: z.array(z.never()).length(0), release_holds: z.array(required),
})

function read(root: string, path: string) {
  const location = join(root, path)
  if (!path || resolve(root, path) !== location || !location.startsWith(root + sep)
    || realpathSync(location) !== location || !lstatSync(location).isFile()) throw Error('Unsafe evidence path')
  return readFileSync(location)
}
function parse(bytes: Buffer) { return JSON.parse(bytes.toString('utf8')) as unknown }

export function reviewedSnapshot(calendar: ReviewRow, queue: ReviewRow) {
  return fingerprint({ creative: calendarCreative(calendar, queue), social_content_id: queue.id, content_updated_at: queue.updated_at })
}

// Offline-only. The input pins must come independently from the Captain's
// authenticated turn registry, never from a submitted queue or review file.
export function verifyReviewFiles(directory: string, independentPins: unknown, now: Date, persisted: boolean) {
  const root = realpathSync(directory)
  const pins = trust.parse(independentPins)
  const manifest = read(root, 'manifest.json')
  const hashes = pins.verified_file_hashes
  if (sha256(manifest) !== pins.manifest_sha256) throw Error('Manifest mismatch')
  for (const [path, hash] of Object.entries(hashes)) {
    if (sha256(read(root, path)) !== hash) throw Error('File mismatch')
  }
  const video = read(root, 'review/walkthrough.mp4')
  if (!hashes['review/caption.txt'] || !hashes['review/walkthrough.mp4']
    || video.subarray(4, 8).toString() !== 'ftyp' || !video.includes('mdat') || !video.includes('moov')
    || !read(root, 'review/caption.txt').toString().trim()) throw Error('Missing review creative')
  if (!persisted && (!hashes['review/alt.txt'] || !read(root, 'review/alt.txt').toString().trim()
    || !Object.keys(hashes).some(path => /^review\/.*\.(png|jpg|jpeg|webp)$/i.test(path)))) throw Error('Missing proposal media')
  const creativePaths = Object.keys(hashes).filter(path => path.startsWith('review/'))
  const seen = new Set<string>()
  let previous: string | null = null, last = 0, holdCount = 0
  const reviews = pins.runs.map((run, i) => {
    const bytes = read(root, run.path)
    const review = result.parse(parse(bytes))
    const time = reviewTime(review.reviewed_at_utc)
    if (run.agent_key !== REVIEW_SEQUENCE[i] || run.agent_key !== review.agent_key || review.role !== run.role
      || seen.has(run.run_id.toLowerCase()) || seen.has(run.result_sha256)
      || sha256(bytes) !== run.result_sha256 || review.prior_receipt !== previous
      || !(time > last && time <= now.getTime() * 1000)
      || review.manifest_sha256 !== pins.manifest_sha256 || creativePaths.some(path => review.verified_file_hashes[path] !== hashes[path])
      || Object.entries(review.verified_file_hashes).some(([path, hash]) => hashes[path] !== hash)
      || (persisted && !isDeepStrictEqual(review.verified_file_hashes, hashes)))
      throw Error('Unverified review sequence')
    seen.add(run.run_id.toLowerCase())
    seen.add(run.result_sha256)
    previous = run.result_sha256
    last = time
    holdCount += review.release_holds.length
    return { agent_key: run.agent_key, run_id: run.run_id, decision: 'passed' as const,
      completed_at: review.reviewed_at_utc, predecessor_sha256: review.prior_receipt, result_sha256: run.result_sha256 }
  })
  const summary = { verified: true, external_execution: false, count: reviews.length, release_holds: holdCount,
    manifest_sha256: pins.manifest_sha256, last_result_sha256: previous }
  if (!persisted) return { summary, packet: null }

  const calendar = object(parse(read(root, 'calendar.json'))), queue = object(parse(read(root, 'queue.json')))
  const source = z.object({
    production: productionReference, source_commit: z.string(), snapshot_sha256: digest, verified_file_hashes: files,
    media: z.array(z.strictObject({ path: required, url: required, alt_path: required })),
  }).parse(parse(manifest))
  if (!isDeepStrictEqual(hashes, source.verified_file_hashes) || source.snapshot_sha256 !== reviewedSnapshot(calendar, queue)
    || !isDeepStrictEqual(orderedMedia(queue), source.media.map(entry => entry.url))
    || read(root, 'review/caption.txt').toString() !== queue.post_text) throw Error('Saved creative mismatch')
  const binding = buildCalendarCreativeBinding(calendar, queue, {
    production: source.production,
    media_sha256s: source.media.map(entry => hashes[entry.path]),
    alt_texts: source.media.map(entry => {
      if (!hashes[entry.alt_path]) throw Error('Missing alt evidence')
      return read(root, entry.alt_path).toString()
    }),
    source_commit: source.source_commit, source_manifest_sha256: pins.manifest_sha256,
    review_mp4_sha256: hashes['review/walkthrough.mp4'],
  })
  const productionIds = new Set(source.production.run_ids.map(id => id.toLowerCase()))
  if (productionIds.size !== REVIEW_SEQUENCE.length || reviews.some(r => productionIds.has(r.run_id.toLowerCase()))) {
    throw Error('Generation and review turns must be independent')
  }
  const packet: CalendarReviewPacket = { binding, version: REVIEW_VERSION,
    reviews: reviews.map(review => ({ ...review, creative_sha256: binding.creative_sha256 })) }
  if (validateCalendarReviews(calendar, queue, packet, now)) throw Error('Invalid review binding')
  return { summary, packet }
}
