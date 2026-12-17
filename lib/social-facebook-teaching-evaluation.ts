type Row = Record<string, unknown>

export type FacebookTeachingProof = {
  owner_id: string
  receipt_id: string
  artifact_sha256: string
  source_id: string
  source_fingerprint: string
  product_identity: string
  topic_key: string
  topic_version: string
  approved_summary: string
  scope: string
  privacy_classification: 'public_safe'
  raw_content_included: false
  unique_source_record: boolean
  approved_at: string
  expires_at: string
}

export type FacebookTeachingHistory = {
  history_checked: boolean
  calendar_present: boolean
  receipt_id: string
  topic_key: string
  topic_version: string
  duplicate_history?: boolean
  cancelled_at?: string | null
  superseded_at?: string | null
}

export type FacebookTeachingEvaluationInput = {
  now: string
  requested_owner_id: string
  proof: Partial<FacebookTeachingProof> | null
  history: Partial<FacebookTeachingHistory> | null
  authority?: 'server_current_brain_receipt' | 'unverified_offline_input'
}

export type FacebookTeachingEvaluation = {
  status: 'Unscored'
  evaluation_only: true
  execution_enabled: false
  approval_eligible: false
  human_qa_eligible: false
  production_handoff: false
  review_handoff: false
  authority_status: 'verified_current_brain_receipt' | 'unverified_offline_input'
  blockers: string[]
  required_follow_up: string
  brief: {
    source_receipt_id: string
    source_artifact_sha256: string
    product_identity: string
    topic_key: string
    topic_version: string
    approved_summary: string
    decision: 'bounded_teaching_preparation_only'
    research_questions: string[]
    evidence_limit: 'No Facebook performance cohort is present; no measured outcome claim is permitted.'
  } | null
}

const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const instant = (value: unknown) => {
  if (!text(value)) return NaN
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : NaN
}
const sha256 = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)

function proofBlockers(proof: Partial<FacebookTeachingProof> | null, requestedOwnerId: string, now: number) {
  const blockers: string[] = []
  if (!proof) return ['Current approved public-safe Open Brain proof is unavailable.']
  if (!text(requestedOwnerId) || proof.owner_id !== requestedOwnerId) blockers.push('Authenticated owner does not match the approved source owner.')
  if (!text(proof.receipt_id) || !/^coverage:[a-f0-9]{32}$/.test(proof.receipt_id)) blockers.push('Coverage receipt binding is missing or malformed.')
  if (!sha256(proof.artifact_sha256) || !sha256(proof.source_fingerprint)) blockers.push('Source artifact and fingerprint hashes are missing or malformed.')
  if (!text(proof.source_id) || !text(proof.product_identity) || !text(proof.topic_key) || !text(proof.topic_version) || !text(proof.approved_summary)) blockers.push('Source, product, subject, topic, version, or approved summary binding is missing.')
  if (!text(proof.scope) || proof.privacy_classification !== 'public_safe' || proof.raw_content_included !== false) blockers.push('Proof is outside the public-safe first-party teaching boundary.')
  if (proof.unique_source_record !== true) blockers.push('Source uniqueness is not established by the authoritative receipt set.')
  const approved = instant(proof.approved_at)
  const expires = instant(proof.expires_at)
  if (!Number.isFinite(approved) || !Number.isFinite(expires) || approved > now || expires <= now) blockers.push('Proof approval or expiry is missing, future-dated, or expired.')
  return blockers
}

function historyBlockers(history: Partial<FacebookTeachingHistory> | null, proof: Partial<FacebookTeachingProof> | null) {
  if (!history) return ['Calendar, queue, and work history was not checked; remain evaluation-only.']
  const blockers: string[] = []
  if (history.history_checked !== true) blockers.push('Calendar, queue, and work history check did not complete.')
  if (history.receipt_id !== proof?.receipt_id || history.topic_key !== proof?.topic_key || history.topic_version !== proof?.topic_version) blockers.push('Read-only history binding does not match the approved receipt, topic, and version.')
  if (history.duplicate_history === true) blockers.push('Duplicate history is present; do not reuse this evaluation.')
  if (history.cancelled_at || history.superseded_at) blockers.push('A matching calendar or work record is cancelled or superseded.')
  return blockers
}

/** Builds a bounded research brief from server-authoritative proof only. */
export function evaluateFacebookTeachingPreparation(input: FacebookTeachingEvaluationInput): FacebookTeachingEvaluation {
  const now = instant(input.now)
  const proofIssues = Number.isFinite(now) ? proofBlockers(input.proof, input.requested_owner_id, now) : ['Evaluation time is missing or malformed.']
  const historyIssues = historyBlockers(input.history, input.proof)
  const authority = input.authority ?? 'unverified_offline_input'
  const blockers = [...proofIssues, ...historyIssues]
  if (authority !== 'server_current_brain_receipt') blockers.push('Caller-supplied proof is unverified simulation input; no approved source claim may be made.')
  blockers.push('No qualifying Facebook performance cohort is present; measurement remains Unscored.')
  const verified = authority === 'server_current_brain_receipt' && proofIssues.length === 0 && historyIssues.length === 0
  const proof = input.proof
  const brief = verified && proof && text(proof.receipt_id) && text(proof.artifact_sha256) && text(proof.product_identity)
    && text(proof.topic_key) && text(proof.topic_version) && text(proof.approved_summary)
    ? {
      source_receipt_id: proof.receipt_id, source_artifact_sha256: proof.artifact_sha256,
      product_identity: proof.product_identity, topic_key: proof.topic_key,
      topic_version: proof.topic_version, approved_summary: proof.approved_summary,
      decision: 'bounded_teaching_preparation_only' as const,
      research_questions: [
        'Which exact first-party source and owner decision boundary should the future Facebook fixture demonstrate?',
        'What evidence remains missing before a scored Facebook cohort can be considered?',
      ],
      evidence_limit: 'No Facebook performance cohort is present; no measured outcome claim is permitted.' as const,
    } : null
  return {
    status: 'Unscored', evaluation_only: true, execution_enabled: false,
    approval_eligible: false, human_qa_eligible: false, production_handoff: false, review_handoff: false,
    authority_status: verified ? 'verified_current_brain_receipt' : 'unverified_offline_input',
    blockers: [...new Set(blockers)],
    required_follow_up: 'Obtain a current owner-authorized Facebook Page evidence cohort and separately authorized visual fixture before any scored or review path is considered.',
    brief,
  }
}

export function isRecord(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
