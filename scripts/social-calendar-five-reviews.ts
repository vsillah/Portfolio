import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REVIEW_SEQUENCE } from '../lib/social-calendar-five-reviews'
import { reviewedSnapshot, verifyReviewFiles } from '../lib/social-calendar-review-intake'

try {
  const [mode, dir, pins, output, ...extra] = process.argv.slice(2)
  const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
  if (mode === 'snapshot' && dir && !pins) {
    console.log(JSON.stringify({ snapshot_sha256: reviewedSnapshot(json(join(dir, 'calendar.json')), json(join(dir, 'queue.json'))),
      review_sequence: REVIEW_SEQUENCE, external_execution: false }))
  } else {
    if (!dir || !pins || extra.length || !(mode === 'proposal' && !output || mode === 'verify' && output)) throw Error()
    const { summary, packet } = verifyReviewFiles(dir, json(pins), new Date(), mode === 'verify')
    if (packet) writeFileSync(output, JSON.stringify(packet), { flag: 'wx', mode: 0o600 })
    console.log(JSON.stringify({ mode, ...summary, register_packet: Boolean(packet) }))
  }
} catch {
  console.error('Verification blocked. Check protected paths, independent pins, file hashes, verdicts, order, timestamps and exact saved version.')
  process.exitCode = 1
}
