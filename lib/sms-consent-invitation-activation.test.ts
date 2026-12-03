import { createHash, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { allowsSyntheticQaRoute, disabledPhoneControlAdapter, isAllowedSyntheticPhone, issueConsentInvitation, redeemConsentInvitation, type InvitationRepository, type InvitationRow, type PendingEvidence } from './sms-consent-invitation-activation'
import type { CurrentOutreachRecord } from './sms-consent-outreach'
import { SMS_OPT_IN_DISCLOSURE_VERSION } from './sms-opt-in-disclosure'

const now = '2026-12-03T16:00:00.000Z'
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const originalMessage = 'Synthetic reviewed message'
const record: CurrentOutreachRecord = {
  contactId: 42, contactName: 'Synthetic recipient', outreachStatus: 'not_contacted', qualificationStatus: 'qualified',
  isTestData: false, doNotContact: false, removed: false, identityConfirmed: true, duplicateIdentity: false,
  recordKind: 'outreach_queue', outreachQueueId: '11111111-1111-4111-8111-111111111111', queueStatus: 'approved',
  originalMessageDigest: hash(originalMessage), reviewedEmailChannel: true, manualSocialAuthority: false,
  rightsBasisDigest: hash('synthetic reviewed rights'), suppressionClear: true, suppressionCheckedAt: now,
}

function store() {
  const rows = new Map<string, InvitationRow>()
  const evidence: PendingEvidence[] = []
  const bindings: Array<{ contact_key: string; contact_submission_id: number; outreach_queue_id: string | null }> = []
  const control = { failBinding: false }
  const repo: InvitationRepository = {
    async findByIdempotency(key) { return [...rows.values()].find(r => r.idempotency_key === key) ?? null },
    async insertInvitation(row) { rows.set(row.invitation_id, row); return true },
    async findByDigest(digest) { return [...rows.values()].find(r => r.token_digest === digest) ?? null },
    async redeemWithPendingEvidence(id, tokenDigest, at, e, b) {
      const r = rows.get(id)
      if (!r || r.token_digest !== tokenDigest || r.redeemed_at || r.revoked_at || r.expires_at <= at ||
          b.invitation_id !== id || b.contact_key !== r.contact_key || control.failBinding) return false
      rows.set(id, { ...r, redeemed_at: at }); evidence.push(e); bindings.push(b); return true
    },
    async revoke(id, at) {
      const r = rows.get(id)
      if (!r || r.redeemed_at || r.revoked_at) return false
      rows.set(id, { ...r, revoked_at: at }); return true
    },
  }
  return { repo, rows, evidence, bindings, control }
}

const context = () => ({ record, evidence: null, originalMessage, channel: 'reviewed_email' as const,
  approvedBy: randomUUID(), idempotencyKey: randomUUID(), invitationMessage: 'Synthetic optional invitation', now })

describe('server-held SMS consent invitation', () => {
  it('issues only a one-time URL and binds the exact server-held identity', async () => {
    const s = store()
    const result = await issueConsentInvitation(s.repo, context())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const row = [...s.rows.values()][0]
    expect(row).toMatchObject({ contact_submission_id: 42, outreach_queue_id: record.outreachQueueId,
      disclosure_version: SMS_OPT_IN_DISCLOSURE_VERSION, send_eligible: false, provider_calls_enabled: false })
    expect(row.contact_key).toMatch(/^[0-9a-f-]{36}$/)
    expect(row.token_digest).toMatch(/^[a-f0-9]{64}$/)
    expect(row.message_version_digest).toBe(hash('Synthetic optional invitation'))
    expect(result.oneTimeUrlFragment).toMatch(/^\/sms-opt-in#invite=/)
    expect(JSON.stringify(row)).not.toContain(result.oneTimeUrlFragment.split('=')[1])
    expect(result).toMatchObject({ providerCalls: 0, sends: 0 })
  })

  it('redeems once into pending evidence with exact binding and no send authority', async () => {
    const s = store()
    const issued = await issueConsentInvitation(s.repo, context())
    if (!issued.ok) throw new Error('fixture issue failed')
    const token = issued.oneTimeUrlFragment.split('=')[1]
    const input = { token, phone: '+12025550123', ownershipAttested: true, consentSelected: true,
      disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION, now, fingerprintKey: new Uint8Array(32).fill(7) }
    const checks = { currentRecord: async () => ({ record, originalMessage }), suppressionClear: async () => true }
    expect(await redeemConsentInvitation(s.repo, input, checks)).toMatchObject({ ok: true, state: 'pending_verification', providerCalls: 0, sends: 0 })
    expect(s.evidence[0]).toMatchObject({ contact_key: [...s.rows.values()][0].contact_key, capture_state: 'pending_evidence', send_eligible: false })
    expect(s.bindings[0]).toMatchObject({ contact_submission_id: 42, outreach_queue_id: record.outreachQueueId, contact_key: s.evidence[0].contact_key })
    expect(await redeemConsentInvitation(s.repo, input, checks)).toMatchObject({ ok: false, reason: 'invalid_or_expired' })
  })

  it('leaves the invitation unredeemed when evidence or binding insertion fails, then allows one safe retry', async () => {
    const s = store()
    const issued = await issueConsentInvitation(s.repo, context())
    if (!issued.ok) throw new Error('fixture issue failed')
    const input = { token: issued.oneTimeUrlFragment.split('=')[1], phone: '+12025550123',
      ownershipAttested: true, consentSelected: true, disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION,
      now, fingerprintKey: new Uint8Array(32).fill(7) }
    const checks = { currentRecord: async () => ({ record, originalMessage }), suppressionClear: async () => true }
    s.control.failBinding = true
    expect(await redeemConsentInvitation(s.repo, input, checks)).toMatchObject({ ok: false, reason: 'evidence_storage_failed' })
    expect(s.rows.get(issued.invitationId)?.redeemed_at).toBeNull()
    expect(s.evidence).toHaveLength(0)
    expect(s.bindings).toHaveLength(0)
    s.control.failBinding = false
    expect(await redeemConsentInvitation(s.repo, input, checks)).toMatchObject({ ok: true, state: 'pending_verification' })
    expect(s.rows.get(issued.invitationId)?.redeemed_at).toBe(now)
    expect(s.evidence).toHaveLength(1)
    expect(s.bindings).toHaveLength(1)
    expect(await redeemConsentInvitation(s.repo, input, checks)).toMatchObject({ ok: false, reason: 'invalid_or_expired' })
  })

  it('rejects identity, consent, suppression, expiry, revocation and idempotency failures', async () => {
    const s = store()
    const c = context()
    const issued = await issueConsentInvitation(s.repo, c)
    if (!issued.ok) throw new Error('fixture issue failed')
    expect(await issueConsentInvitation(s.repo, c)).toMatchObject({ ok: false, reason: 'duplicate_request' })
    const token = issued.oneTimeUrlFragment.split('=')[1]
    const base = { token, phone: '+12025550123', ownershipAttested: true, consentSelected: true,
      disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION, now, fingerprintKey: new Uint8Array(32).fill(7) }
    const checks = { currentRecord: async () => ({ record, originalMessage }), suppressionClear: async () => true }
    expect(await redeemConsentInvitation(s.repo, { ...base, consentSelected: false }, checks)).toMatchObject({ ok: false, reason: 'consent_required' })
    expect(await redeemConsentInvitation(s.repo, { ...base, ownershipAttested: false }, checks)).toMatchObject({ ok: false, reason: 'consent_required' })
    expect(await redeemConsentInvitation(s.repo, { ...base, disclosureVersion: 'outdated' }, checks)).toMatchObject({ ok: false, reason: 'consent_required' })
    expect(await redeemConsentInvitation(s.repo, { ...base, token: 'malformed!' }, checks)).toMatchObject({ ok: false, reason: 'invalid_or_expired' })
    expect(await redeemConsentInvitation(s.repo, { ...base, token: 'Z'.repeat(43) }, checks)).toMatchObject({ ok: false, reason: 'invalid_or_expired' })
    expect(await redeemConsentInvitation(s.repo, base, { ...checks, suppressionClear: async () => false })).toMatchObject({ ok: false, reason: 'suppressed_or_authority_changed' })
    expect(await redeemConsentInvitation(s.repo, base, { ...checks, currentRecord: async () => ({ record: { ...record, contactId: 43 }, originalMessage }) })).toMatchObject({ ok: false, reason: 'recipient_or_record_changed' })
    expect(await redeemConsentInvitation(s.repo, base, { ...checks, currentRecord: async () => ({ record, originalMessage: 'changed copy' }) })).toMatchObject({ ok: false, reason: 'suppressed_or_authority_changed' })
    expect(await redeemConsentInvitation(s.repo, { ...base, now: '2026-12-11T16:00:00.000Z' }, checks)).toMatchObject({ ok: false, reason: 'invalid_or_expired' })
    expect(await s.repo.revoke(issued.invitationId, now)).toBe(true)
    expect(await redeemConsentInvitation(s.repo, base, checks)).toMatchObject({ ok: false, reason: 'invalid_or_expired' })
    expect(s.evidence).toHaveLength(0)
  })

  it('rejects unapproved channel, stale suppression and test-flagged records', async () => {
    const s = store()
    expect(await issueConsentInvitation(s.repo, { ...context(), channel: 'manual_social' })).toMatchObject({ ok: false, reason: 'manual_social_unapproved' })
    expect(await issueConsentInvitation(s.repo, { ...context(), record: { ...record, suppressionCheckedAt: '2026-12-01T12:00:00.000Z' } })).toMatchObject({ ok: false })
    expect(await issueConsentInvitation(s.repo, { ...context(), record: { ...record, isTestData: true } })).toMatchObject({ ok: false })
  })

  it('keeps challenge delivery disabled for every provider', async () => {
    await expect(disabledPhoneControlAdapter.deliver()).rejects.toThrow('disabled')
  })

  it('rejects production, remote and malformed synthetic QA origins', () => {
    expect(allowsSyntheticQaRoute('http://localhost:3019/api/sms-consent-qa', 'development')).toBe(true)
    expect(allowsSyntheticQaRoute('http://127.0.0.1:3019/api/sms-consent-qa', 'development')).toBe(true)
    expect(allowsSyntheticQaRoute('http://localhost:3019/api/sms-consent-qa', 'production')).toBe(false)
    expect(allowsSyntheticQaRoute('https://portfolio.example/api/sms-consent-qa', 'development')).toBe(false)
    expect(allowsSyntheticQaRoute('bad-url', 'development')).toBe(false)
  })

  it('accepts only the reserved synthetic phone in local QA', () => {
    expect(isAllowedSyntheticPhone('+1 202 555 0123')).toBe(true)
    expect(isAllowedSyntheticPhone('+12025550124')).toBe(false)
    expect(isAllowedSyntheticPhone('+14155550123')).toBe(false)
  })
})
