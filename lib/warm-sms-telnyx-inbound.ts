import { createHash, createHmac, createPublicKey, verify } from 'node:crypto'

// Telnyx signs `${timestamp}|${raw JSON}` with Ed25519. Never parse or reserialize before verification.
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const MAX_SKEW_SECONDS = 300
const E164 = /^\+[1-9][0-9]{7,14}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

type JsonRecord = Record<string, unknown>
export type WarmSmsInboundEvent = {
  eventId: string
  profileId: string
  messageId: string
  occurredAt: string
  kind: 'stop' | 'help' | 'review_required' | 'delivery'
  deliveryStatus: 'sent' | 'delivered' | 'sending_failed' | 'delivery_failed' | 'delivery_unconfirmed' | null
  phoneFingerprint: string | null
  payloadDigest: string
}
export type WarmSmsInboundConfig = {
  assignedProfileId: string | undefined
  rejectedDuplicateProfileId: string | undefined
  publicKeyBase64: string | undefined
  phoneHmacKey: string | undefined
}

function record(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null
}
function string(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}
function phone(value: unknown): string | null {
  const candidate = string(record(value)?.phone_number)
  return candidate && E164.test(candidate) ? candidate : null
}
function strictBase64(value: string | undefined, bytes: number): Buffer | null {
  if (!value || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null
  const decoded = Buffer.from(value, 'base64')
  return decoded.length === bytes && decoded.toString('base64') === value ? decoded : null
}

export function verifyAndParseWarmSmsTelnyxEvent(input: {
  rawBody: string
  signature: string | null
  timestamp: string | null
  nowMs: number
  config: WarmSmsInboundConfig
}): WarmSmsInboundEvent {
  const { rawBody, signature, timestamp, nowMs, config } = input
  if (!Number.isFinite(nowMs) || rawBody.length === 0 || Buffer.byteLength(rawBody) > 65536) {
    throw new Error('webhook_payload_invalid')
  }
  if (!timestamp || !/^\d{10}$/.test(timestamp) ||
      Math.abs(nowMs / 1000 - Number(timestamp)) > MAX_SKEW_SECONDS) {
    throw new Error('webhook_timestamp_invalid')
  }
  const publicKeyBytes = strictBase64(config.publicKeyBase64, 32)
  const signatureBytes = strictBase64(signature ?? undefined, 64)
  if (!publicKeyBytes || !signatureBytes) throw new Error('webhook_signature_unverifiable')
  const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, publicKeyBytes]), format: 'der', type: 'spki' })
  if (!verify(null, Buffer.from(`${timestamp}|${rawBody}`), key, signatureBytes)) {
    throw new Error('webhook_signature_invalid')
  }
  const assigned = config.assignedProfileId
  const rejected = config.rejectedDuplicateProfileId
  if (!assigned || !UUID.test(assigned) || !rejected || !UUID.test(rejected) || assigned === rejected) {
    throw new Error('webhook_profile_binding_unavailable')
  }
  const envelope = record(JSON.parse(rawBody))
  const data = record(envelope?.data)
  const payload = record(data?.payload)
  const profileId = string(payload?.messaging_profile_id)
  if (!profileId || profileId === rejected || profileId !== assigned) {
    throw new Error('webhook_profile_unassigned')
  }
  const eventId = string(data?.id)
  const messageId = string(payload?.id)
  const occurredAt = string(data?.occurred_at)
  const eventType = string(data?.event_type)
  if (!eventId || !UUID.test(eventId) || !messageId || !UUID.test(messageId) ||
      !occurredAt || !Number.isFinite(Date.parse(occurredAt))) {
    throw new Error('webhook_event_malformed')
  }
  let kind: WarmSmsInboundEvent['kind']
  let deliveryStatus: WarmSmsInboundEvent['deliveryStatus'] = null
  let phoneFingerprint: string | null = null
  if (eventType === 'message.received') {
    if (payload?.direction !== 'inbound' || payload?.type !== 'SMS') throw new Error('webhook_event_malformed')
    const fromPhone = phone(payload?.from)
    if (!fromPhone || !config.phoneHmacKey || config.phoneHmacKey.length < 32) {
      throw new Error('webhook_phone_binding_unavailable')
    }
    phoneFingerprint = createHmac('sha256', config.phoneHmacKey).update(fromPhone).digest('hex')
    const keyword = string(payload?.text)?.toUpperCase().replace(/\s+/g, ' ') ?? ''
    kind = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'].includes(keyword)
      ? 'stop' : keyword === 'HELP' ? 'help' : 'review_required'
  } else if (eventType === 'message.sent' || eventType === 'message.finalized') {
    if (payload?.direction !== 'outbound' || payload?.type !== 'SMS') throw new Error('webhook_event_malformed')
    const statuses = Array.isArray(payload?.to) ? payload.to.map((item) => string(record(item)?.status)) : []
    if (statuses.length !== 1 || !statuses[0] || !['sent', 'delivered', 'sending_failed', 'delivery_failed', 'delivery_unconfirmed'].includes(statuses[0])) {
      throw new Error('webhook_delivery_status_unknown')
    }
    kind = 'delivery'
    deliveryStatus = statuses[0] as WarmSmsInboundEvent['deliveryStatus']
  } else {
    throw new Error('webhook_event_unsupported')
  }
  return {
    eventId, profileId, messageId, occurredAt, kind, deliveryStatus, phoneFingerprint,
    payloadDigest: createHash('sha256').update(rawBody).digest('hex'),
  }
}

// A future trusted verifier must return the same challenge, profile, phone and proof binding.
// This contract does not dispatch a challenge, confer send authority, or call Telnyx itself.
export type PhoneControlProofBinding = {
  challengeId: string
  assignedProfileId: string
  phoneFingerprint: string
  proofDigest: string
}
export type TrustedPhoneControlVerificationAdapter = {
  verify(input: PhoneControlProofBinding): Promise<PhoneControlProofBinding & {
    verified: boolean
    sourceReceiptId: string | null
    verifiedAt: string | null
  }>
}
export async function verifyTrustedPhoneControlProof(
  adapter: TrustedPhoneControlVerificationAdapter,
  binding: PhoneControlProofBinding,
): Promise<{ verified: true; sourceReceiptId: string; verifiedAt: string } | { verified: false }> {
  if (!UUID.test(binding.challengeId) || !UUID.test(binding.assignedProfileId) ||
    !/^[a-f0-9]{64}$/.test(binding.phoneFingerprint) || !/^[a-f0-9]{64}$/.test(binding.proofDigest)) {
    return { verified: false }
  }
  try {
    const result = await adapter.verify(binding)
    if (!result.verified || result.challengeId !== binding.challengeId ||
      result.assignedProfileId !== binding.assignedProfileId ||
      result.phoneFingerprint !== binding.phoneFingerprint ||
      result.proofDigest !== binding.proofDigest ||
      !result.sourceReceiptId || !UUID.test(result.sourceReceiptId) ||
      !result.verifiedAt || !Number.isFinite(Date.parse(result.verifiedAt))) {
      return { verified: false }
    }
    return { verified: true, sourceReceiptId: result.sourceReceiptId, verifiedAt: result.verifiedAt }
  } catch {
    return { verified: false }
  }
}
