import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { verifyAndParseWarmSmsTelnyxEvent, verifyTrustedPhoneControlProof } from './warm-sms-telnyx-inbound'

const assignedProfileId = '11111111-1111-4111-8111-111111111111'
const rejectedDuplicateProfileId = '22222222-2222-4222-8222-222222222222'
const eventId = '33333333-3333-4333-8333-333333333333'
const messageId = '44444444-4444-4444-8444-444444444444'
const nowMs = Date.parse('2026-12-02T12:00:00.000Z')
const timestamp = String(nowMs / 1000)
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const publicKeyBase64 = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64')
const config = { assignedProfileId, rejectedDuplicateProfileId, publicKeyBase64, phoneHmacKey: 'synthetic-phone-key-that-is-long-enough' }

function body(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ data: {
    id: eventId, event_type: 'message.received', occurred_at: '2026-12-02T12:00:00.000Z',
    payload: {
      id: messageId, messaging_profile_id: assignedProfileId, direction: 'inbound', type: 'SMS',
      text: 'STOP', from: { phone_number: '+15550123456' }, ...overrides,
    },
  } })
}
function parse(rawBody: string, overrides: Record<string, unknown> = {}) {
  const signature = sign(null, Buffer.from(`${timestamp}|${rawBody}`), privateKey).toString('base64')
  return verifyAndParseWarmSmsTelnyxEvent({ rawBody, signature, timestamp, nowMs, config, ...overrides })
}

describe('Telnyx inbound contract', () => {
  it('verifies exact raw bytes and classifies STOP without returning phone or body', () => {
    const rawBody = body()
    const result = parse(rawBody)
    expect(result).toMatchObject({ kind: 'stop', profileId: assignedProfileId, eventId, messageId, deliveryStatus: null })
    expect(result.payloadDigest).toBe(createHash('sha256').update(rawBody).digest('hex'))
    expect(JSON.stringify(result)).not.toContain('+15550123456')
    expect(JSON.stringify(result)).not.toContain('STOP')
  })
  it.each(['STOPALL', 'Unsubscribe', 'cancel', 'END', 'quit'])('classifies %s as suppression', (text) => {
    expect(parse(body({ text })).kind).toBe('stop')
  })
  it('classifies HELP without automatic reply or consent', () => {
    expect(parse(body({ text: 'HELP' })).kind).toBe('help')
    expect(parse(body({ text: 'START' })).kind).toBe('review_required')
  })
  it('normalizes a delivery status only from the assigned outbound profile', () => {
    const rawBody = JSON.stringify({ data: { id: eventId, event_type: 'message.finalized', occurred_at: '2026-12-02T12:00:00Z', payload: {
      id: messageId, messaging_profile_id: assignedProfileId, direction: 'outbound', type: 'SMS', to: [{ status: 'delivered' }],
    } } })
    expect(parse(rawBody)).toMatchObject({ kind: 'delivery', deliveryStatus: 'delivered', phoneFingerprint: null })
  })
  it('rejects tampering, stale/future replay, missing signatures and malformed events', () => {
    const rawBody = body()
    const signature = sign(null, Buffer.from(`${timestamp}|${rawBody}`), privateKey).toString('base64')
    expect(() => verifyAndParseWarmSmsTelnyxEvent({ rawBody: `${rawBody} `, signature, timestamp, nowMs, config })).toThrow('webhook_signature_invalid')
    expect(() => parse(rawBody, { nowMs: nowMs + 301000 })).toThrow('webhook_timestamp_invalid')
    expect(() => parse(rawBody, { nowMs: nowMs - 301000 })).toThrow('webhook_timestamp_invalid')
    expect(() => parse(rawBody, { signature: null })).toThrow('webhook_signature_unverifiable')
    expect(() => parse(body({ from: {} }))).toThrow('webhook_phone_binding_unavailable')
  })
  it('accepts only a source-bound trusted phone-control proof with exact echoed identity', async () => {
    const binding = { challengeId: eventId, assignedProfileId, phoneFingerprint: 'a'.repeat(64), proofDigest: 'b'.repeat(64) }
    const valid = { ...binding, verified: true, sourceReceiptId: messageId, verifiedAt: '2026-12-02T12:00:00Z' }
    expect(await verifyTrustedPhoneControlProof({ verify: async () => valid }, binding)).toMatchObject({ verified: true })
    expect(await verifyTrustedPhoneControlProof({ verify: async () => ({ ...valid, assignedProfileId: rejectedDuplicateProfileId }) }, binding)).toEqual({ verified: false })
    expect(await verifyTrustedPhoneControlProof({ verify: async () => { throw new Error('synthetic failure') } }, binding)).toEqual({ verified: false })
  })
  it('rejects the unused same-name profile and missing immutable profile binding', () => {
    expect(() => parse(body({ messaging_profile_id: rejectedDuplicateProfileId }))).toThrow('webhook_profile_unassigned')
    expect(() => parse(body(), { config: { ...config, assignedProfileId: undefined } })).toThrow('webhook_profile_binding_unavailable')
  })
})
