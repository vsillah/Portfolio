import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { allowsSyntheticQaRoute, isAllowedSyntheticPhone, issueConsentInvitation, redeemConsentInvitation, type InvitationRepository, type InvitationRow, type PendingEvidence } from './sms-consent-invitation-activation'
import type { CurrentOutreachRecord } from './sms-consent-outreach'

const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const original = 'Synthetic reviewed outreach message'
const fixture: CurrentOutreachRecord = {
  contactId: 1, contactName: 'Review recipient A', outreachStatus: 'not_contacted', qualificationStatus: 'qualified',
  isTestData: false, doNotContact: false, removed: false, identityConfirmed: true, duplicateIdentity: false,
  recordKind: 'outreach_queue', outreachQueueId: '11111111-1111-4111-8111-111111111111', queueStatus: 'approved',
  originalMessageDigest: hash(original), reviewedEmailChannel: true, manualSocialAuthority: false,
  rightsBasisDigest: hash('synthetic rights receipt'), suppressionClear: true, suppressionCheckedAt: new Date().toISOString(),
}

const rows = new Map<string, InvitationRow>()
const evidence = new Map<string, PendingEvidence>()
const bindings = new Map<string, { invitation_id: string; contact_key: string; contact_submission_id: number; outreach_queue_id: string | null }>()
const repo: InvitationRepository = {
  async findByIdempotency(key) { return [...rows.values()].find(r => r.idempotency_key === key) ?? null },
  async insertInvitation(row) {
    if ([...rows.values()].some(existing => existing.idempotency_key === row.idempotency_key)) return false
    rows.set(row.invitation_id, row); return true
  },
  async findByDigest(digest) { return [...rows.values()].find(r => r.token_digest === digest) ?? null },
  async revoke(id, now) {
    const row = rows.get(id)
    if (!row || row.revoked_at || row.redeemed_at) return false
    rows.set(id, { ...row, revoked_at: now }); return true
  },
  async redeemWithPendingEvidence(id, tokenDigest, now, e, binding) {
    const row = rows.get(id)
    if (!row || row.token_digest !== tokenDigest || !row.issued_at || row.issued_at > now ||
        row.expires_at <= now || row.revoked_at || row.redeemed_at ||
        binding.invitation_id !== id || binding.evidence_id !== e.evidence_id ||
        bindings.has(id) || e.contact_key !== row.contact_key ||
        e.contact_key !== binding.contact_key || binding.contact_submission_id !== fixture.contactId ||
        binding.outreach_queue_id !== fixture.outreachQueueId) return false
    rows.set(id, { ...row, redeemed_at: now })
    evidence.set(e.evidence_id, e); bindings.set(id, binding); return true
  },
}

export const syntheticInvitationFixture = { contactId: fixture.contactId, contactName: fixture.contactName, channel: 'reviewed_email' as const }
export async function issueSyntheticInvitation(idempotencyKey: string) {
  const now = new Date().toISOString()
  return issueConsentInvitation(repo, { record: { ...fixture, suppressionCheckedAt: now }, evidence: null,
    originalMessage: original, channel: 'reviewed_email', approvedBy: randomUUID(), idempotencyKey,
    invitationMessage: 'Optional SMS permission invitation for Review recipient A', now })
}
export async function redeemSyntheticInvitation(input: { token: string; phone: string; ownershipAttested: boolean; consentSelected: boolean; disclosureVersion: string }) {
  if (!isAllowedSyntheticPhone(input.phone)) {
    return { ok: false as const, state: 'blocked' as const, reason: 'synthetic_phone_required', providerCalls: 0 as const, sends: 0 as const }
  }
  const now = new Date().toISOString()
  return redeemConsentInvitation(repo, { ...input, now, fingerprintKey: new Uint8Array(32).fill(7) }, {
    currentRecord: async row => ({ record: { ...fixture, suppressionCheckedAt: row.suppression_checked_at }, originalMessage: original }),
    suppressionClear: async () => true, // Only the reserved synthetic number passes the guard above.
  })
}
export async function revokeSyntheticInvitation(id: string) { return repo.revoke(id, new Date().toISOString()) }

export function syntheticOnlyRequest(request: Request): boolean {
  return allowsSyntheticQaRoute(request.url, process.env.NODE_ENV)
}
