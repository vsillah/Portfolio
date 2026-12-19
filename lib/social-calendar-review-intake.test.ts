// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { reviewedSnapshot, verifyReviewFiles } from './social-calendar-review-intake'
import { REVIEW_SEQUENCE, sha256, validateCalendarReviews } from './social-calendar-five-reviews'

const now = new Date('2026-08-01T13:00:00Z')
const queue = { id: randomUUID(), platform: 'linkedin', target_platforms: ['linkedin'], status: 'draft',
  content_format: 'single_image', post_text: 'Private synthetic fixture', image_url: 'https://example.test/media',
  updated_at: '2026-08-01T10:00:00.000321Z' }
const calendar = { id: randomUUID(), channel: 'linkedin', authorization_status: 'authorized', due_status: 'planned',
  scheduled_for: '2026-08-03T10:00:00Z', social_content_id: queue.id }
let root: string
const save = (path: string, value: unknown) => {
  const bytes = typeof value === 'string' ? value : JSON.stringify(value)
  writeFileSync(join(root, path), bytes)
  return sha256(bytes)
}

function prepare(options: { partial?: boolean; change?: Record<string, unknown>; extra?: Record<string, string>; omit?: string } = {}) {
  save('calendar.json', calendar)
  save('queue.json', queue)
  const hashes: Record<string, string> = {
    'review/caption.txt': save('review/caption.txt', queue.post_text),
    'review/alt.txt': save('review/alt.txt', 'Synthetic alt'),
    'review/image.png': save('review/image.png', 'synthetic image bytes'),
    'review/index.html': save('review/index.html', 'synthetic preview'),
    'review/walkthrough.mp4': save('review/walkthrough.mp4', '0000ftyp0000mdat0000moov'),
    'source/approved.json': save('source/approved.json', {}),
    'quality.json': save('quality.json', {}),
  }
  for (let i = 0; i < 10; i++) hashes['source/build-' + i] = save('source/build-' + i, String(i))
  const manifest_sha256 = save('manifest.json', {
    production: { receipt_id: 'coverage:' + '1'.repeat(32), seed_updated_at: queue.updated_at, seed_sha256: sha256('seed'),
      run_ids: REVIEW_SEQUENCE.map(() => randomUUID()), chain_sha256: sha256('chain') },
    snapshot_sha256: reviewedSnapshot(calendar, queue), source_commit: 'a'.repeat(40), verified_file_hashes: hashes,
    media: [{ path: 'review/image.png', url: queue.image_url, alt_path: 'review/alt.txt' }],
  })
  let prior_receipt: string | null = null
  const runs = REVIEW_SEQUENCE.map((agent_key, index) => {
    const path = 'result-' + index + '.json', role = 'Independent reviewer ' + index
    const files = { ...hashes }
    if (!index && options.partial) for (const key of Object.keys(files)) if (key.startsWith('source/build')) delete files[key]
    if (!index && options.omit) delete files[options.omit]
    const result_sha256 = save(path, {
      agent_key, role, manifest_sha256, verified_file_hashes: { ...files, ...options.extra }, prior_receipt,
      reviewed_at_utc: '2026-08-01T11:0' + index + ':00Z', verdict: 'PASS',
      reasons: ['Synthetic reason'], required_fixes: [], release_holds: ['No external action'],
      ...(index === 2 ? options.change : {}),
    })
    prior_receipt = result_sha256
    return { agent_key, role, path, run_id: randomUUID(), result_sha256 }
  })
  return { manifest_sha256, verified_file_hashes: hashes, runs }
}
beforeEach(() => {
  root = mkdtempSync(join(process.cwd(), '.review-fixture-'))
  mkdirSync(join(root, 'review'))
  mkdirSync(join(root, 'source'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('accepts additional independently verified supporting files only, without promoting a proposal', () => {
  const pins = prepare({ partial: true })
  const checked = verifyReviewFiles(root, pins, now, false)
  expect(checked).toMatchObject({ packet: null, summary: { count: 5, release_holds: 5, external_execution: false } })
  expect(() => verifyReviewFiles(root, pins, now, true)).toThrow()
  for (const omit of Object.keys(pins.verified_file_hashes).filter(path => path.startsWith('review/'))) {
    expect(() => verifyReviewFiles(root, prepare({ omit }), now, false)).toThrow()
  }
  for (const name of ['unknown', 'quality.json', 'review/alt.txt']) {
    expect(() => verifyReviewFiles(root, prepare({ extra: { [name]: sha256('other') } }), now, false)).toThrow()
  }
})
it.each([{ verdict: 'BLOCK' }, { verdict: 'REVISE' }, { prior_receipt: null }, { reasons: [] },
  { required_fixes: ['not finished'] }, { reviewed_at_utc: '2027-08-01T10:00:00Z' }])('rejects unsafe receipt %j', change => {
  expect(() => verifyReviewFiles(root, prepare({ change }), now, false)).toThrow()
})
it('rejects mismatched raw results, independent turn IDs, creative bytes, versions and manifest', () => {
  const pins = prepare()
  pins.runs[0].run_id = pins.runs[2].run_id
  expect(() => verifyReviewFiles(root, pins, now, false)).toThrow()
  for (const file of ['result-4.json', 'review/image.png', 'review/alt.txt', 'review/walkthrough.mp4', 'manifest.json', 'queue.json']) {
    const current = prepare()
    save(file, file === 'queue.json' ? { ...queue, updated_at: queue.updated_at.replace('321', '322') } : 'altered')
    expect(() => verifyReviewFiles(root, current, now, true)).toThrow()
  }
})
it('runs the protected CLI, redacts output and creates only a private validated packet for exact saved records', () => {
  const pins = prepare()
  save('pins.json', pins)
  const command = (mode: string, ...args: string[]) => execFileSync('node_modules/.bin/tsx',
    ['scripts/social-calendar-five-reviews.ts', mode, root, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, NODE_ENV: 'test' } })
  expect(JSON.parse(command('snapshot')).snapshot_sha256).toEqual(reviewedSnapshot(calendar, queue))
  const inputs = join(root, 'pins.json'), output = join(root, 'packet.json')
  expect(JSON.parse(command('proposal', inputs))).toMatchObject({ register_packet: false })
  const response = command('verify', inputs, output)
  expect(response).not.toContain(queue.post_text)
  expect(response).not.toContain(pins.runs[0].run_id)
  expect(statSync(output).mode & 0o777).toBe(0o600)
  const packet = JSON.parse(readFileSync(output, 'utf8'))
  expect(validateCalendarReviews(calendar, queue, packet, now)).toBeNull()
})

it('enforces owner-only, immutable, non-replayable intake and service-only reads in PostgreSQL', async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls; ' +
      'create table social_content_calendar_items(id uuid primary key); create table social_content_queue(id uuid primary key);')
    await db.query('insert into social_content_calendar_items values ($1)', [calendar.id])
    await db.query('insert into social_content_queue values ($1)', [queue.id])
    await db.exec(readFileSync('supabase/migrations/20261215190000_social_calendar_review_results.sql', 'utf8'))
    const { packet } = verifyReviewFiles(root, prepare(), now, true)
    const insert = 'insert into social_calendar_review_results (calendar_item_id,social_content_id,content_updated_at,position,version,binding,review) ' +
      "select ($1::jsonb#>>'{binding,calendar_item_id}')::uuid,($1::jsonb#>>'{binding,social_content_id}')::uuid," +
      "$1::jsonb#>>'{binding,content_updated_at}',ord,$1::jsonb->>'version',$1::jsonb->'binding',value " +
      "from jsonb_array_elements($1::jsonb->'reviews') with ordinality t(value,ord)"
    await db.query(insert, [JSON.stringify(packet)])
    const replay = structuredClone(packet!)
    replay.binding.content_updated_at = now.toISOString()
    await expect(db.query(insert, [JSON.stringify(replay)])).rejects.toThrow(/unique/)
    for (const row of replay.reviews) row.run_id = randomUUID()
    await expect(db.query(insert, [JSON.stringify(replay)])).rejects.toThrow(/unique/)
    for (const sql of ['delete from social_calendar_review_results', 'truncate social_calendar_review_results',
      'update social_calendar_review_results set position=1']) await expect(db.exec(sql)).rejects.toThrow(/immutable/)
    const read = 'select * from social_calendar_review_results'
    for (const role of ['anon', 'authenticated', 'service_role']) {
      await db.exec('set role ' + role)
      if (role === 'service_role') expect((await db.query(read)).rows).toHaveLength(5)
      else await expect(db.query(read)).rejects.toThrow(/permission denied/)
      await expect(db.query(insert, [JSON.stringify(packet)])).rejects.toThrow(/permission denied/)
      await db.exec('reset role')
    }
  } finally { await db.close() }
}, 15000)
