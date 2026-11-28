import { createHash } from 'node:crypto'

/** Review-only authority check. No repository, network, or provider dependency belongs here. */
export const PRACTITIONER_AUTHORITY_CHANNELS = ['youtube', 'youtube_shorts', 'x', 'instagram', 'facebook', 'linkedin'] as const
export type PractitionerAuthorityChannel = typeof PRACTITIONER_AUTHORITY_CHANNELS[number]
export type PractitionerAuthorityBlocker =
  | 'missing_packet_binding' | 'missing_source_authority' | 'missing_expiration'
  | 'expired_source' | 'failed_practitioner_quality' | 'channel_format_mismatch'
  | 'changed_evidence_version' | 'conflicting_receipt' | 'privacy_rights_failure'
  | 'external_action_enabled' | 'invalid_version_hash' | 'unchanged_evidence'

export type VersionedDigest = { version: string; sha256: string }
export type AuthorityBinding = {
  calendar_item_id: string
  social_content_id: string
  campaign_id: string
  channel: PractitionerAuthorityChannel
  format: string
  content: VersionedDigest
  evidence: VersionedDigest
  source: VersionedDigest
}
export type SourceAuthority = {
  kind: 'first_party_proof' | 'channel_research_packet'
  approval_id: string
  approval_status: 'approved' | 'pending' | 'rejected'
  channel: PractitionerAuthorityChannel
  format: string
  source: VersionedDigest
  provenance: string
  claim_boundary: string
  privacy_decision: 'cleared' | 'pending' | 'rejected'
  rights_decision: 'cleared' | 'pending' | 'rejected'
  expires_at: string
  rollback: string
}
export type PractitionerQualityReceipt = {
  receipt_id: string
  outcome: 'passed' | 'failed' | 'pending'
  binding: AuthorityBinding
  source_approval_id: string
}
export type CandidateAuthorityReceipt = {
  receipt_sha256: string
  status: 'review_only'
  score: 'Unscored'
  binding: AuthorityBinding
  packet_identity_sha256: string
  source_authority_sha256: string
  practitioner_quality_sha256: string
  source_approval_id: string
  practitioner_quality_receipt_id: string
  expires_at: string
}
export type AuthorityInput = {
  expected: AuthorityBinding
  current_evidence: VersionedDigest
  packet: { binding: AuthorityBinding; version: string; sha256: string } | null
  source_authority: SourceAuthority | null
  practitioner_quality: PractitionerQualityReceipt | null
  historical_receipts: readonly CandidateAuthorityReceipt[]
  previous_blocked_evidence?: VersionedDigest | null
  actions: Record<string, boolean | undefined>
  now: string
}
export type AuthorityResult = {
  status: 'blocked' | 'review_only'
  score: 'Unscored'
  blockers: PractitionerAuthorityBlocker[]
  should_recheck: boolean
  receipt: CandidateAuthorityReceipt | null
}

function canonical(value: unknown): string {
  if (value === undefined) return 'null'
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.entries(value)
    .filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`
  return JSON.stringify(value)
}
const digest = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex')
export const AUTHORITY_ACTION_KEYS = [
  'production_write', 'provider_access', 'media_generation', 'upload', 'scheduling',
  'publishing', 'posting', 'outreach', 'notification', 'receipt_activation',
  'evidence_linkage', 'external_execution',
] as const
const validSha256 = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
const validDigest = (value: VersionedDigest | undefined) => !!value?.version?.trim() && validSha256(value.sha256)
const validText = (value: string | undefined) => !!value?.trim()
const exact = (a: unknown, b: unknown) => canonical(a) === canonical(b)
const validDate = (value: string | undefined) => {
  if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return false
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed)) return false
  const normalized = `${value.slice(0, 19)}.${(value.match(/\.(\d{1,3})Z$/)?.[1] ?? '').padEnd(3, '0')}Z`
  return new Date(parsed).toISOString() === normalized
}

export function evaluatePractitionerAuthority(input: AuthorityInput): AuthorityResult {
  const blockers: PractitionerAuthorityBlocker[] = []
  const add = (code: PractitionerAuthorityBlocker) => { if (!blockers.includes(code)) blockers.push(code) }
  const { expected, packet, source_authority: source, practitioner_quality: quality } = input
  const channelSupported = PRACTITIONER_AUTHORITY_CHANNELS.includes(expected.channel)
  if (!channelSupported || !validText(expected.format)) add('channel_format_mismatch')
  if (![expected.content, expected.evidence, expected.source].every(validDigest)) add('invalid_version_hash')
  if (!validDigest(input.current_evidence)) add('invalid_version_hash')
  else if (!exact(input.current_evidence, expected.evidence)) add('changed_evidence_version')
  if (!packet || !validDigest(packet) || !exact(packet.binding, expected)
    || !validText(expected.calendar_item_id) || !validText(expected.social_content_id) || !validText(expected.campaign_id)) add('missing_packet_binding')
  if (!source || !['first_party_proof', 'channel_research_packet'].includes(source.kind)
    || source.approval_status !== 'approved' || !validText(source.approval_id)
    || !validText(source.provenance) || !validText(source.claim_boundary) || !validText(source.rollback)
    || !validDigest(source.source) || !exact(source.source, expected.source)) add('missing_source_authority')
  if (source && (source.channel !== expected.channel || source.format !== expected.format)) add('channel_format_mismatch')
  if (source && (source.privacy_decision !== 'cleared' || source.rights_decision !== 'cleared')) add('privacy_rights_failure')
  if (!validDate(source?.expires_at) || !validDate(input.now)) add('missing_expiration')
  else if (Date.parse(source!.expires_at) <= Date.parse(input.now)) add('expired_source')
  if (!quality || quality.outcome !== 'passed' || !validText(quality.receipt_id)
    || !exact(quality.binding, expected) || quality.source_approval_id !== source?.approval_id) add('failed_practitioner_quality')
  if (AUTHORITY_ACTION_KEYS.some(key => input.actions[key] !== false)
    || Object.values(input.actions).some(value => value !== false)) add('external_action_enabled')

  const priorForBinding = input.historical_receipts.filter(receipt =>
    receipt.binding.calendar_item_id === expected.calendar_item_id
    && receipt.binding.social_content_id === expected.social_content_id)
  if (priorForBinding.some(previous => {
    const { receipt_sha256, ...payload } = previous
    return !validSha256(previous.packet_identity_sha256)
      || !validSha256(previous.source_authority_sha256)
      || !validSha256(previous.practitioner_quality_sha256)
      || receipt_sha256 !== digest(payload)
      || previous.status !== 'review_only' || previous.score !== 'Unscored'
  })) add('conflicting_receipt')
  const sameVersion = priorForBinding.filter(receipt => receipt.binding.evidence.version === expected.evidence.version)
  if (sameVersion.some(receipt => !exact(receipt.binding.evidence, expected.evidence))) add('changed_evidence_version')
  if (input.previous_blocked_evidence &&
    (input.previous_blocked_evidence.version === expected.evidence.version
      || input.previous_blocked_evidence.sha256 === expected.evidence.sha256)) add('unchanged_evidence')
  if (sameVersion.length) add('unchanged_evidence')

  const candidate = packet && source && quality ? {
    status: 'review_only' as const,
    score: 'Unscored' as const,
    binding: structuredClone(expected),
    packet_identity_sha256: digest(packet),
    source_authority_sha256: digest(source),
    practitioner_quality_sha256: digest(quality),
    source_approval_id: source.approval_id,
    practitioner_quality_receipt_id: quality.receipt_id,
    expires_at: source.expires_at,
  } : null
  const receipt = candidate ? { ...candidate, receipt_sha256: digest(candidate) } : null
  if (sameVersion.some(previous => previous.receipt_sha256 !== receipt?.receipt_sha256 || !exact(previous, receipt))) add('conflicting_receipt')
  if (priorForBinding.some(previous => previous.binding.evidence.version !== expected.evidence.version
    && previous.binding.evidence.sha256 === expected.evidence.sha256)) add('unchanged_evidence')

  return {
    status: blockers.length ? 'blocked' : 'review_only',
    score: 'Unscored',
    blockers,
    should_recheck: blockers.length === 0 && (priorForBinding.length > 0 || !!input.previous_blocked_evidence),
    receipt: blockers.length ? null : receipt,
  }
}
