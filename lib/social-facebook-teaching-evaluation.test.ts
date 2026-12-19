import { describe, expect, it } from 'vitest'
import { evaluateFacebookTeachingPreparation } from './social-facebook-teaching-evaluation'

const proof = {
  owner_id: 'synthetic-owner',
  receipt_id: `coverage:${'1'.repeat(32)}`,
  artifact_sha256: 'a'.repeat(64),
  source_id: 'synthetic-source',
  source_fingerprint: 'b'.repeat(64),
  product_identity: 'synthetic-product',
  topic_key: 'synthetic-topic',
  topic_version: 'synthetic-version',
  approved_summary: 'Synthetic approved teaching summary.',
  scope: 'portfolio-public-social/v1' as const,
  privacy_classification: 'public_safe' as const,
  raw_content_included: false as const,
  unique_source_record: true as const,
  approved_at: '2026-12-16T18:44:38.192Z',
  expires_at: '2026-12-23T15:45:13.378Z',
}

describe('Facebook teaching evaluation', () => {
  it('builds an Unscored bounded brief from authoritative proof without enabling a handoff', () => {
    const result = evaluateFacebookTeachingPreparation({
      now: '2026-12-17T15:00:00.000Z', requested_owner_id: proof.owner_id, proof,
      history: {
        history_checked: true, calendar_present: false, receipt_id: proof.receipt_id,
        topic_key: proof.topic_key, topic_version: proof.topic_version, duplicate_history: false,
      },
      authority: 'server_current_brain_receipt',
    })
    expect(result).toMatchObject({
      status: 'Unscored', authority_status: 'verified_current_brain_receipt',
      execution_enabled: false, approval_eligible: false, human_qa_eligible: false,
      production_handoff: false, review_handoff: false,
      brief: {
        source_receipt_id: proof.receipt_id,
        source_artifact_sha256: proof.artifact_sha256,
        product_identity: proof.product_identity,
        topic_key: proof.topic_key,
        topic_version: proof.topic_version,
      },
    })
    expect(result.blockers).toContain('This evaluation verifies no Facebook performance cohort. Measurement remains Unscored.')
    expect(result).not.toHaveProperty('performanceReceipt')
  })

  it('withholds authority and the brief on mismatched, expired, cancelled, or duplicate inputs', () => {
    const result = evaluateFacebookTeachingPreparation({
      now: '2026-12-24T15:00:00.000Z', requested_owner_id: 'other-owner',
      proof: { ...proof, expires_at: '2026-12-23T15:45:13.378Z' },
      history: {
        history_checked: true, calendar_present: true, receipt_id: `coverage:${'2'.repeat(32)}`,
        topic_key: 'other-topic', topic_version: 'other-version', duplicate_history: true,
        cancelled_at: '2026-12-17T15:00:00.000Z',
      },
      authority: 'server_current_brain_receipt',
    })
    expect(result.authority_status).toBe('unverified_offline_input')
    expect(result.brief).toBeNull()
    expect(result.blockers).toEqual(expect.arrayContaining([
      'Authenticated owner does not match the approved source owner.',
      'Proof approval or expiry is missing, future-dated, or expired.',
      'Read-only history binding does not match the approved receipt, topic, and version.',
      'Duplicate history is present; do not reuse this evaluation.',
      'A matching calendar or work record is cancelled or superseded.',
    ]))
  })

  it('stays blocked when calendar, queue, and work history could not be checked', () => {
    const result = evaluateFacebookTeachingPreparation({
      now: '2026-12-17T15:00:00.000Z', requested_owner_id: proof.owner_id, proof, history: null,
      authority: 'server_current_brain_receipt',
    })
    expect(result.authority_status).toBe('unverified_offline_input')
    expect(result.brief).toBeNull()
    expect(result.blockers).toContain('Calendar, queue, and work history was not checked; remain evaluation-only.')
  })

  it('marks caller-supplied offline JSON unverified and withholds the approved brief', () => {
    const result = evaluateFacebookTeachingPreparation({
      now: '2026-12-17T15:00:00.000Z', requested_owner_id: proof.owner_id, proof, history: {
        history_checked: true, calendar_present: false, receipt_id: proof.receipt_id,
        topic_key: proof.topic_key, topic_version: proof.topic_version,
      },
    })
    expect(result.authority_status).toBe('unverified_offline_input')
    expect(result.brief).toBeNull()
    expect(result.blockers).toContain('Caller-supplied proof is unverified simulation input; no approved source claim may be made.')
  })
})
