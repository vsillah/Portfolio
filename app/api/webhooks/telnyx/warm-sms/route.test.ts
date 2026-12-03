import { generateKeyPairSync, sign } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { rpc: mocks.rpc } }))
import { POST } from './route'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const assigned = '11111111-1111-4111-8111-111111111111'
const duplicate = '22222222-2222-4222-8222-222222222222'
function request(profile = assigned, text = 'STOP') {
  const rawBody = JSON.stringify({ data: {
    id: '33333333-3333-4333-8333-333333333333', event_type: 'message.received', occurred_at: new Date().toISOString(),
    payload: { id: '44444444-4444-4444-8444-444444444444', messaging_profile_id: profile,
      direction: 'inbound', type: 'SMS', text, from: { phone_number: '+15550123456' } },
  } })
  const timestamp = String(Math.floor(Date.now() / 1000))
  return new NextRequest('http://localhost/api/webhooks/telnyx/warm-sms', { method: 'POST', body: rawBody,
    headers: { 'telnyx-timestamp': timestamp,
      'telnyx-signature-ed25519': sign(null, Buffer.from(`${timestamp}|${rawBody}`), privateKey).toString('base64') } })
}
beforeEach(() => {
  vi.stubEnv('WARM_SMS_TELNYX_ASSIGNED_PROFILE_ID', assigned)
  vi.stubEnv('WARM_SMS_TELNYX_UNUSED_DUPLICATE_PROFILE_ID', duplicate)
  vi.stubEnv('WARM_SMS_TELNYX_WEBHOOK_PUBLIC_KEY', publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64'))
  vi.stubEnv('WARM_SMS_PHONE_HMAC_KEY', 'synthetic-phone-key-that-is-long-enough')
  mocks.rpc.mockReset().mockResolvedValue({ data: 'recorded', error: null })
})
describe('Telnyx webhook route', () => {
  it('commits STOP through one atomic RPC and returns no private content', async () => {
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(mocks.rpc).toHaveBeenCalledWith('warm_sms_ingest_telnyx_event', expect.objectContaining({ p_event_kind: 'stop', p_profile_id: assigned }))
    expect(await response.text()).not.toMatch(/15550123456|STOP|44444444/)
  })
  it('acknowledges duplicate receipts without a second provider operation', async () => {
    mocks.rpc.mockResolvedValue({ data: 'duplicate', error: null })
    expect(await (await POST(request())).json()).toEqual({ status: 'duplicate' })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })
  it('rejects duplicate unused profile before persistence', async () => {
    expect((await POST(request(duplicate))).status).toBe(403)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('does not echo malformed private webhook content', async () => {
    const response = await POST(new NextRequest('http://localhost/api/webhooks/telnyx/warm-sms', {
      method: 'POST', body: '{\"private\":\"+15550123456\",',
      headers: { 'telnyx-timestamp': String(Math.floor(Date.now() / 1000)), 'telnyx-signature-ed25519': 'bad' },
    }))
    expect(response.status).toBe(401)
    expect(await response.text()).not.toContain('+15550123456')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
  it('fails closed when atomic persistence is unavailable', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'synthetic failure' } })
    expect((await POST(request())).status).toBe(503)
  })
})
