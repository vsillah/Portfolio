// @vitest-environment node
import { strict as assert } from 'node:assert'
import { expect, it, vi } from 'vitest'
import { brainProjection, SOCIAL_SCOPE } from '../../lib/social-open-brain'
import { evaluateFacebookTeachingPreparation } from '../../lib/social-facebook-teaching-evaluation'
import { MEDIA_PAUSE, STAGES, stageOutput } from '../../lib/social-calendar-production'
import { facebookMediaBinding, savedDraftPin } from '../../lib/social-calendar-production-media'
import {
  buildCalendarCreativeBinding, fingerprint, object, REVIEW_REQUIRED, REVIEW_SEQUENCE, sha256, validateCalendarReviews,
} from '../../lib/social-calendar-five-reviews'
import { prepareManualCopyUpdate, prepareSocialImageAttachment, socialCopyVersion } from '../../lib/social-copy-revision'
import { assertCalendarBudget, CalendarSpendBlocked } from '../social-calendar-budget'

vi.mock('../../lib/llm-dispatch', () => { throw Error('No dispatcher in rehearsal') })
vi.mock('../../lib/supabase', () => { throw Error('No database in rehearsal') })

const now = new Date('2026-12-17T15:00:00.000Z')
const owner = '00000000-0000-4000-8000-000000000001'
const approval = {
  product: 'practice_notebook', scope: SOCIAL_SCOPE, label: 'Practice notebook',
  summary: 'The notebook lists the sources for a draft. The owner chooses whether to publish it.',
  source_sha256: sha256('practice source'), artifact_sha256: sha256('practice artifact'),
  decision_sha256: sha256('practice decision'), approver: owner,
  observed: '2026-12-16T11:00:00.000Z', approved: '2026-12-16T12:00:00.000Z',
} as const
const calendar = {
  id: '00000000-0000-4000-8000-000000000002', social_content_id: '00000000-0000-4000-8000-000000000003',
  channel: 'facebook', authorization_status: 'authorized', due_status: 'planned', scheduled_for: '2026-12-24T15:00:00Z',
}
const source = brainProjection(approval, now)

// Only the synthetic projection above plays the server side of this pure evaluator.
function evaluate(duplicate = false, at = now) {
  const { receipt_id, source_id, approved_by, approved_at, approved_summary, summary_sha256, product_identity } = source
  const topic = { receipt_id, topic_key: source_id, topic_version: summary_sha256 }
  return evaluateFacebookTeachingPreparation({
    now: at.toISOString(), requested_owner_id: owner, authority: 'server_current_brain_receipt',
    proof: { ...topic, source_id, approved_summary, product_identity, approved_at, owner_id: approved_by,
      source_fingerprint: summary_sha256, artifact_sha256: String(source.metadata.artifact_sha256),
      scope: String(source.metadata.scope), privacy_classification: 'public_safe', raw_content_included: source.raw_content_included,
      unique_source_record: true, expires_at: new Date(Date.parse(source.observed_at) + 7 * 86400000).toISOString() },
    history: { ...topic, history_checked: true, calendar_present: false, duplicate_history: duplicate },
  })
}

function media() {
  return {
    image: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    alt: 'A single black square.', rightsCleared: true, privacyCleared: true, version: '2026-12-17T15:02:00.000001Z',
    // Digest input only. This sentinel cannot serve as a playable walkthrough.
    mp4: Buffer.from('rehearsal-only walkthrough bytes'),
  }
}

function pause() {
  const evaluation = evaluate()
  assert(evaluation.brief && evaluation.status === 'Unscored' && !evaluation.execution_enabled)
  const brief = evaluation.brief
  const briefHash = fingerprint(brief)
  const traces: Array<{ id: string, role: string, version: string, brief: string, predecessor: string,
    creative: string | null, observation: unknown }> = []
  function record(step: string, role: string, observation: unknown, creative: string | null = null) {
    traces.push({ id: 'rehearsal/' + step + '/' + role, role, version: brief.topic_version, brief: briefHash,
      predecessor: fingerprint(traces.at(-1) ?? brief), creative, observation })
  }
  const scope = stageOutput(0, { objective: brief.research_questions[0], audience: 'Notebook owners',
    limits: brief.evidence_limit }, source)
  record(STAGES[0], REVIEW_SEQUENCE[0], scope)
  const research = stageOutput(1, { receipt_id: brief.source_receipt_id, evidence: brief.approved_summary,
    finding: 'The owner controls publication.', claim_boundary: brief.evidence_limit }, source)
  record(STAGES[1], REVIEW_SEQUENCE[1], research)
  assert('evidence' in research)
  const generation = stageOutput(2, { post_text: 'Who decides when a draft goes out? ' + research.evidence,
    rationale: 'Demonstrate the boundary between drafting and publishing.' }, source)
  assert('post_text' in generation)
  record(STAGES[2], REVIEW_SEQUENCE[2], generation)
  const seed = { id: calendar.social_content_id, post_text: 'Practice seed', platform: 'facebook', target_platforms: ['facebook'],
    status: 'draft', content_format: 'single_image', updated_at: now.toISOString(),
    rag_context: { source: 'social_content_calendar_authorization', calendar_item_id: calendar.id, authorized_by: owner } }
  const save = vi.fn(() => ({ ...seed, ...prepareManualCopyUpdate({ current: seed, expectedVersion: socialCopyVersion(seed),
    patch: { post_text: generation.post_text }, actor: REVIEW_SEQUENCE[2], now: '2026-12-17T15:01:00.000Z' }) }))
  const saved = save()
  const copyPin = savedDraftPin(calendar, saved)
  const paused = fingerprint([brief, traces])
  const expectedMedia = fingerprint(media())
  let consumed = false

  function resume(asset: ReturnType<typeof media> | null, challenge = 'accept', at = new Date('2026-12-17T15:03:00Z')) {
    assert(!consumed && traces.length === 3, 'Replayed resume')
    assert.equal(fingerprint([brief, traces]), paused, 'Handoff changed')
    assert.equal(fingerprint(evaluate(false, at).brief), briefHash, 'Stale brief')
    assert.equal(savedDraftPin(calendar, saved), copyPin, 'Copy changed')
    assert(asset?.rightsCleared && asset.privacyCleared && asset.alt.trim() && fingerprint(asset) === expectedMedia, MEDIA_PAUSE)
    consumed = true
    const attachment = prepareSocialImageAttachment({ current: saved, expectedVersion: socialCopyVersion(saved), actor: owner,
      now: asset.version, sourceNote: 'Offline square', storageOrigin: 'https://rehearsal.invalid',
      url: 'https://rehearsal.invalid/storage/v1/object/public/social-content/square.png' })
    const queue = { ...saved, ...attachment, rag_context: { ...attachment.rag_context, alt_text: asset.alt } }
    const manifest = facebookMediaBinding(calendar, queue, saved, 'rehearsal/work', traces[2].id,
      brief.source_receipt_id, fingerprint(traces[1]))
    const currentBinding = () => buildCalendarCreativeBinding(calendar, queue, {
      source_commit: sha256('practice revision').slice(0, 40), source_manifest_sha256: fingerprint([briefHash, manifest, expectedMedia]),
      media_sha256s: [sha256(asset.image)], alt_texts: [asset.alt], review_mp4_sha256: sha256(asset.mp4),
    })
    const binding = Object.freeze(currentBinding())
    const frozen = binding.creative_sha256
    record(STAGES[3], REVIEW_SEQUENCE[3], stageOutput(3, { narrative_direction: 'Lead with the owner decision.',
      decision: 'accept' }, source), frozen)
    record(STAGES[4], REVIEW_SEQUENCE[4], stageOutput(4, { challenge: 'Does drafting imply publication?',
      resolution: 'The copy reserves publication for the owner.', decision: challenge }, source), frozen)

    // Each observation inspects the frozen package. No signatures, run IDs or review verdicts.
    assert.equal(object(scope).limits, brief.evidence_limit)
    assert.equal(brief.decision, 'bounded_teaching_preparation_only')
    assert.match(queue.post_text, /owner chooses whether to publish/)
    record('review', REVIEW_SEQUENCE[0], 'The publication decision stays with the owner.', frozen)

    assert.equal(brief.source_artifact_sha256, source.metadata.artifact_sha256)
    assert('evidence' in research && research.receipt_id === source.receipt_id)
    assert.equal(research.evidence, source.approved_summary)
    assert(queue.post_text.endsWith(research.evidence))
    assert.doesNotMatch(JSON.stringify(research), /[%0-9]+ (views|likes|shares)|metrics|outlier_score/i)
    record('review', REVIEW_SEQUENCE[1], 'The quoted passage gives no performance measurement.', frozen)

    assert('post_text' in generation && queue.post_text === generation.post_text)
    assert.equal(socialCopyVersion(queue), socialCopyVersion(saved))
    assert.equal(binding.content_updated_at, asset.version)
    record('review', REVIEW_SEQUENCE[2], 'The saved words survive attachment unchanged.', frozen)

    assert.deepEqual(binding.media_sha256s, [sha256(media().image)])
    assert.deepEqual(binding.alt_texts, [media().alt])
    assert(asset.rightsCleared && asset.privacyCleared && queue.rag_context.alt_text === asset.alt)
    record('review', REVIEW_SEQUENCE[3], 'The square matches the description and cleared fixture bytes.', frozen)

    const objection = object(traces[4].observation)
    assert.equal(objection.challenge, 'Does drafting imply publication?')
    assert.equal(objection.decision, 'accept')
    assert.equal(objection.resolution, 'The copy reserves publication for the owner.')
    assert.equal(queue.post_text, 'Who decides when a draft goes out? ' + source.approved_summary)
    assert.equal(binding.review_mp4_sha256, sha256(asset.mp4))
    record('review', REVIEW_SEQUENCE[4], 'No claim beyond the source accompanies the owner decision.', frozen)
    const terminal = fingerprint(traces.at(-1))
    return { binding, queue, verify: () => {
      assert.equal(fingerprint(asset), expectedMedia)
      assert.deepEqual(currentBinding(), binding)
      checkTrace({ traces, brief }, frozen)
      assert.equal(fingerprint(traces.at(-1)), terminal)
    } }
  }
  return { evaluation, brief, traces, saved, save, resume }
}

function checkTrace({ traces, brief }: Pick<ReturnType<typeof pause>, 'traces' | 'brief'>, frozen: string) {
  assert.equal(traces.length, 10)
  for (const [i, row] of traces.entries()) {
    const role = REVIEW_SEQUENCE[i % REVIEW_SEQUENCE.length]
    assert.equal(row.role, role)
    assert.equal(row.id, 'rehearsal/' + (STAGES[i] ?? 'review') + '/' + role)
    assert.equal(row.version, brief.topic_version)
    assert.equal(row.brief, fingerprint(brief))
    assert.equal(row.predecessor, fingerprint(traces[i - 1] ?? brief))
    assert.equal(row.creative, i < 3 ? null : frozen)
  }
}

it('rehearses the exact Unscored brief through the media pause and five separate observations with zero operational credit', () => {
  const run = pause()
  expect(run.evaluation).toMatchObject({ status: 'Unscored', evaluation_only: true, execution_enabled: false,
    approval_eligible: false, human_qa_eligible: false, production_handoff: false, review_handoff: false })
  expect(run.traces.map(t => t.role)).toEqual(REVIEW_SEQUENCE.slice(0, 3))
  expect(run.traces[1].observation).toEqual({ receipt_id: source.receipt_id, evidence: source.approved_summary,
    finding: 'The owner controls publication.', claim_boundary: run.brief.evidence_limit })
  expect(run.traces[2].observation).toMatchObject({ post_text: run.saved.post_text })
  expect(() => run.resume(null)).toThrow(MEDIA_PAUSE)
  expect(run.traces).toHaveLength(3)
  const asset = media()
  const { binding, queue, verify } = run.resume(asset)
  expect(binding).toMatchObject({ content_updated_at: asset.version, media_sha256s: [sha256(asset.image)],
    alt_texts: [asset.alt], review_mp4_sha256: sha256(asset.mp4) })
  expect(queue.post_text).toBe(run.saved.post_text)
  verify()
  expect(new Set(run.traces.map(t => t.id)).size).toBe(10)
  expect(() => run.resume(asset)).toThrow('Replayed')
  expect(run.save).toHaveBeenCalledOnce()
  expect(validateCalendarReviews(calendar, queue, { binding, reviews: run.traces.slice(5) }, new Date('2026-12-17T15:04:00Z'))).toBe(REVIEW_REQUIRED)
  expect(() => assertCalendarBudget()).toThrow(CalendarSpendBlocked)
})

it('withholds stale and previously used briefs and rejects substituted research and a rejected challenge', () => {
  const stale = new Date('2026-12-24T15:00:00Z')
  expect(() => brainProjection(approval, stale)).toThrow()
  expect(evaluate(true).brief).toBeNull()
  const run = pause()
  expect(() => run.resume(media(), 'accept', stale)).toThrow('Stale brief')
  expect(() => stageOutput(1, { ...object(run.traces[1].observation), receipt_id: 'other' }, source)).toThrow(/Askia/)
  expect(() => run.resume(media(), 'reject')).toThrow()
  expect(run.traces).toHaveLength(4)
  expect(() => run.resume(media())).toThrow('Replayed')
})

it('rejects a changed predecessor at the pause before any direction or review', () => {
  const run = pause()
  run.traces[1].observation = { finding: 'Doubled engagement.' }
  expect(() => run.resume(media())).toThrow('Handoff changed')
  expect(run.traces).toHaveLength(3)
})

it.each(['image', 'alt', 'rights', 'privacy', 'version', 'mp4', 'copy'])('blocks %s substitution before Amina', field => {
  const run = pause()
  const asset = media()
  switch (field) {
    case 'image': asset.image[0] ^= 1; break
    case 'alt': asset.alt = 'Another square.'; break
    case 'rights': asset.rightsCleared = false; break
    case 'privacy': asset.privacyCleared = false; break
    case 'version': asset.version = '2026-12-17T15:02:00.000002Z'; break
    case 'mp4': asset.mp4[0] ^= 1; break
    case 'copy': run.saved.post_text = 'Changed'; break
  }
  expect(() => run.resume(asset)).toThrow(field === 'copy' ? 'Copy changed' : MEDIA_PAUSE)
  expect(run.traces).toHaveLength(3)
  expect(run.save).toHaveBeenCalledOnce()
})

it.each(['order', 'duplicate', 'missing', 'predecessor', 'version', 'creative', 'last note', 'saved copy', 'walkthrough'])('detects %s drift in review observations', field => {
  const run = pause()
  const asset = media()
  const { verify, queue } = run.resume(asset)
  verify()
  const t = run.traces
  switch (field) {
    case 'order': [t[5], t[6]] = [t[6], t[5]]; break
    case 'duplicate': t[9] = t[8]; break
    case 'missing': t.pop(); break
    case 'predecessor': t[8].predecessor = t[1].predecessor; break
    case 'version': t[7].version = sha256('stale'); break
    case 'creative': t[9].creative = sha256('other'); break
    case 'last note': t[9].observation = 'Changed after the challenge'; break
    case 'saved copy': queue.post_text += ' Doubled engagement.'; break
    case 'walkthrough': asset.mp4[0] ^= 1; break
  }
  expect(verify).toThrow()
})
