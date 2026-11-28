import { describe, expect, it } from 'vitest'
import {
  AUTHORITY_ACTION_KEYS, PRACTITIONER_AUTHORITY_CHANNELS,
  evaluatePractitionerAuthority, type AuthorityInput, type PractitionerAuthorityChannel,
} from './cross-channel-practitioner-authority'

const sha = (digit: string) => digit.repeat(64)
function fixture(channel: PractitionerAuthorityChannel): AuthorityInput {
  const expected = {
    calendar_item_id: 'calendar-1', social_content_id: 'social-1', campaign_id: 'campaign-1',
    channel, format: channel === 'youtube_shorts' ? 'short_video' : 'standard_post',
    content: { version: 'content-v1', sha256: sha('a') },
    evidence: { version: 'evidence-v1', sha256: sha('b') },
    source: { version: 'source-v1', sha256: sha('c') },
  }
  return {
    expected, current_evidence: { ...expected.evidence },
    packet: { binding: structuredClone(expected), version: 'packet-v1', sha256: sha('d') },
    source_authority: {
      kind: 'channel_research_packet', approval_id: 'approved-source-1', approval_status: 'approved',
      channel, format: expected.format, source: { ...expected.source }, provenance: 'Approved public source fixture',
      claim_boundary: 'Only the observed operational sequence; no outcome denominator',
      privacy_decision: 'cleared', rights_decision: 'cleared', expires_at: '2026-12-01T00:00:00.000Z',
      rollback: 'Withdraw this review candidate and return to source review',
    },
    practitioner_quality: { receipt_id: 'quality-1', outcome: 'passed', binding: structuredClone(expected), source_approval_id: 'approved-source-1' },
    historical_receipts: [], actions: Object.fromEntries(AUTHORITY_ACTION_KEYS.map(key => [key, false])),
    now: '2026-11-28T00:00:00.000Z',
  }
}

describe('cross-channel practitioner authority', () => {
  it.each(PRACTITIONER_AUTHORITY_CHANNELS)('accepts exact approved %s review evidence without side effects', channel => {
    const input = fixture(channel)
    const before = structuredClone(input)
    const result = evaluatePractitionerAuthority(input)
    expect(result).toMatchObject({ status: 'review_only', score: 'Unscored', blockers: [], should_recheck: false })
    expect(result.receipt?.binding).toEqual(input.expected)
    expect(result.receipt?.receipt_sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(input).toEqual(before)
    expect(evaluatePractitionerAuthority(input)).toEqual(result)
  })

  it.each(PRACTITIONER_AUTHORITY_CHANNELS)('rejects %s packet and source gaps', channel => {
    const input = fixture(channel)
    input.packet = null
    input.source_authority = null
    expect(evaluatePractitionerAuthority(input)).toMatchObject({ status: 'blocked', receipt: null })
    expect(evaluatePractitionerAuthority(input).blockers).toEqual(expect.arrayContaining(['missing_packet_binding', 'missing_source_authority', 'missing_expiration']))
  })

  it('rejects changed evidence versions, same-version hash drift, and exact-version replay', () => {
    const input = fixture('youtube')
    input.current_evidence = { version: 'evidence-v2', sha256: sha('e') }
    expect(evaluatePractitionerAuthority(input).blockers).toContain('changed_evidence_version')
    input.current_evidence = { ...input.expected.evidence }
    const previous = evaluatePractitionerAuthority(input).receipt!
    input.historical_receipts = [previous]
    expect(evaluatePractitionerAuthority(input).blockers).toContain('unchanged_evidence')
    input.expected.evidence.sha256 = sha('e')
    input.current_evidence = { ...input.expected.evidence }
    input.packet!.binding.evidence.sha256 = sha('e')
    input.practitioner_quality!.binding.evidence.sha256 = sha('e')
    expect(evaluatePractitionerAuthority(input).blockers).toContain('changed_evidence_version')
  })

  it('allows one review-only recheck after material evidence change and preserves old receipts', () => {
    const input = fixture('linkedin')
    const old = evaluatePractitionerAuthority(input).receipt!
    input.historical_receipts = [old]
    input.previous_blocked_evidence = { ...input.expected.evidence }
    expect(evaluatePractitionerAuthority(input).blockers).toContain('unchanged_evidence')
    input.expected.evidence = { version: 'evidence-v2', sha256: sha('e') }
    input.current_evidence = { ...input.expected.evidence }
    input.packet!.binding.evidence = { ...input.expected.evidence }
    input.practitioner_quality!.binding.evidence = { ...input.expected.evidence }
    const next = evaluatePractitionerAuthority(input)
    expect(next).toMatchObject({ status: 'review_only', should_recheck: true, blockers: [] })
    expect(input.historical_receipts).toEqual([old])
    input.historical_receipts = [old, next.receipt!]
    expect(evaluatePractitionerAuthority(input).blockers).toContain('unchanged_evidence')
  })

  it('suppresses a blocked retry until both evidence version and digest change', () => {
    const input = fixture('youtube_shorts')
    input.previous_blocked_evidence = { ...input.expected.evidence }
    expect(evaluatePractitionerAuthority(input)).toMatchObject({ status: 'blocked', should_recheck: false, receipt: null })
    input.expected.evidence.version = 'evidence-v2'
    input.current_evidence.version = 'evidence-v2'
    input.packet!.binding.evidence.version = 'evidence-v2'
    input.practitioner_quality!.binding.evidence.version = 'evidence-v2'
    expect(evaluatePractitionerAuthority(input).blockers).toContain('unchanged_evidence')
    for (const evidence of [input.expected.evidence, input.current_evidence, input.packet!.binding.evidence, input.practitioner_quality!.binding.evidence]) evidence.sha256 = sha('e')
    expect(evaluatePractitionerAuthority(input)).toMatchObject({ status: 'review_only', should_recheck: true, blockers: [] })
  })

  it('blocks unknown or expired source windows, privacy and rights ambiguity, and failed quality', () => {
    const input = fixture('instagram')
    input.source_authority!.expires_at = ''
    input.source_authority!.privacy_decision = 'pending'
    input.source_authority!.rights_decision = 'rejected'
    input.practitioner_quality!.outcome = 'failed'
    expect(evaluatePractitionerAuthority(input).blockers).toEqual(expect.arrayContaining(['missing_expiration', 'privacy_rights_failure', 'failed_practitioner_quality']))
    input.source_authority!.expires_at = input.now
    expect(evaluatePractitionerAuthority(input).blockers).toContain('expired_source')
  })

  it('rejects cross-channel and cross-format packet, source, and quality bindings', () => {
    const input = fixture('x')
    input.packet!.binding.channel = 'facebook'
    input.source_authority!.format = 'short_video'
    input.practitioner_quality!.binding.format = 'short_video'
    expect(evaluatePractitionerAuthority(input).blockers).toEqual(expect.arrayContaining(['missing_packet_binding', 'channel_format_mismatch', 'failed_practitioner_quality']))
  })

  it('rejects conflicting historical receipts and all enabled or omitted action controls', () => {
    const input = fixture('facebook')
    const old = evaluatePractitionerAuthority(input).receipt!
    input.historical_receipts = [{ ...old, receipt_sha256: sha('f') }]
    expect(evaluatePractitionerAuthority(input).blockers).toContain('conflicting_receipt')
    input.historical_receipts = []
    for (const key of AUTHORITY_ACTION_KEYS) {
      const changed = fixture('facebook')
      changed.actions[key] = true
      expect(evaluatePractitionerAuthority(changed).blockers).toContain('external_action_enabled')
      delete changed.actions[key]
      expect(evaluatePractitionerAuthority(changed).blockers).toContain('external_action_enabled')
    }
  })
})
