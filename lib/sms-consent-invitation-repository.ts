import 'server-only'
import { supabaseAdmin } from './supabase'
import type { InvitationRepository, InvitationRow, PendingEvidence } from './sms-consent-invitation-activation'

function db() {
  if (!supabaseAdmin) throw new Error('Private invitation database unavailable')
  return supabaseAdmin
}

/** Private service-role adapter. No route currently permits real-contact use. */
export const smsConsentInvitationRepository: InvitationRepository = {
  async findByIdempotency(key) {
    const { data, error } = await db().from('sms_consent_invitation_receipts').select('*').eq('idempotency_key', key).maybeSingle()
    if (error) throw new Error('Invitation lookup unavailable')
    return data as InvitationRow | null
  },
  async insertInvitation(row) {
    const { error } = await db().from('sms_consent_invitation_receipts').insert(row)
    return !error
  },
  async findByDigest(digest) {
    const { data, error } = await db().from('sms_consent_invitation_receipts').select('*').eq('token_digest', digest).maybeSingle()
    if (error) throw new Error('Invitation lookup unavailable')
    return data as InvitationRow | null
  },
  async revoke(id, now) {
    const { data, error } = await db().from('sms_consent_invitation_receipts')
      .update({ revoked_at: now }).eq('invitation_id', id)
      .is('redeemed_at', null).is('revoked_at', null).lte('created_at', now)
      .select('invitation_id')
    return !error && data?.length === 1
  },
  async redeemWithPendingEvidence(id, tokenDigest, now, evidence: PendingEvidence, binding) {
    const { data, error } = await db().rpc('sms_redeem_invitation_with_pending_evidence', {
      p_invitation_id: id, p_token_digest: tokenDigest, p_now: now,
      p_evidence: evidence, p_binding: binding,
    })
    return !error && data === true
  },
}
