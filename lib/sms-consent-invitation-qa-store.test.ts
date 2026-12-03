import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { issueSyntheticInvitation, redeemSyntheticInvitation } from './sms-consent-invitation-qa-store'
import { SMS_OPT_IN_DISCLOSURE_VERSION } from './sms-opt-in-disclosure'

describe('local synthetic invitation redemption', () => {
  it('records pending evidence once without provider or send activity', async () => {
    const issued = await issueSyntheticInvitation(randomUUID())
    expect(issued.ok).toBe(true)
    if (!issued.ok) return
    const token = issued.oneTimeUrlFragment.split('=')[1]
    const input = { token, phone: '+1 202 555 0123', ownershipAttested: true,
      consentSelected: true, disclosureVersion: SMS_OPT_IN_DISCLOSURE_VERSION }
    expect(await redeemSyntheticInvitation(input)).toMatchObject({
      ok: true, state: 'pending_verification', providerCalls: 0, sends: 0,
    })
    expect(await redeemSyntheticInvitation(input)).toMatchObject({
      ok: false, state: 'blocked', reason: 'invalid_or_expired', providerCalls: 0, sends: 0,
    })
  })
})
