import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))

import { addressFingerprint, cartFingerprint, currentManualReceipt, verifyBoundReceipt } from './merchandise-qualification-receipts.server'

const address = { address1: '1 Fiction Way', city: 'Example', state_code: 'NY', zip: '00000', country_code: 'US' }
const cart = [{ itemType: 'product', productId: 7, variantId: 9, quantity: 1 }]

function db(receipt: Record<string, unknown> | null, revoked = false) {
  mocks.from.mockImplementation((table: string) => {
    const clauses: Record<string, unknown> = {}
    const current = () => table.endsWith('receipts') && receipt &&
      clauses.customer_id === receipt.customer_id && clauses.address_fingerprint === receipt.address_fingerprint &&
      clauses.cart_fingerprint === receipt.cart_fingerprint && Date.parse(String(receipt.expires_at)) > Date.parse(String(clauses.expires_at))
      ? [receipt] : []
    const query = {
      select: () => query,
      eq: (key: string, value: unknown) => { clauses[key] = value; return query },
      gt: (key: string, value: unknown) => { clauses[key] = value; return query },
      order: () => query,
      then: (resolve: (value: { data: Record<string, unknown>[]; error: null }) => unknown) =>
        resolve({ data: current(), error: null }),
      maybeSingle: async () => ({ data: table.endsWith('revocations')
        ? (revoked ? { receipt_id: clauses.receipt_id } : null)
        : receipt && clauses.id === receipt.id && clauses.customer_id === receipt.customer_id &&
          clauses.address_fingerprint === receipt.address_fingerprint && clauses.cart_fingerprint === receipt.cart_fingerprint &&
          Date.parse(String(receipt.expires_at)) > Date.parse(String(clauses.expires_at)) ? receipt : null, error: null }),
    }
    return query
  })
}

describe('manual merchandise qualification receipt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('MERCHANDISE_QUALIFICATION_HMAC_KEY', 'synthetic-local-only-key-longer-than-32-characters')
  })

  it('binds a normalized address and order-independent cart without exposing raw address', () => {
    const hash = addressFingerprint(address)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).toBe(addressFingerprint({ ...address, address1: ' 1  fiction way ' }))
    expect(hash).not.toContain('Fiction')
    expect(addressFingerprint({ ...address, zip: '00001' })).not.toBe(hash)
    expect(cartFingerprint(cart)).toBe(cartFingerprint([{ product_id: 7, product_variant_id: 9, quantity: 1 }]))
    expect(cartFingerprint([{ ...cart[0], quantity: 2 }])).not.toBe(cartFingerprint(cart))
    expect(cartFingerprint([{ ...cart[0], variantId: 10 }])).not.toBe(cartFingerprint(cart))
  })

  it('fails closed without a configured HMAC secret or with malformed cart', () => {
    vi.stubEnv('MERCHANDISE_QUALIFICATION_HMAC_KEY', '')
    expect(addressFingerprint(address)).toBeNull()
    expect(cartFingerprint(cart)).toBeNull()
    vi.stubEnv('MERCHANDISE_QUALIFICATION_HMAC_KEY', 'synthetic-local-only-key-longer-than-32-characters')
    expect(cartFingerprint([{ ...cart[0], variantId: 'wrong' }])).toBeNull()
  })

  it('accepts only a current, exact, unrevoked receipt', async () => {
    const receipt = { id: 'synthetic-receipt', customer_id: 'buyer-1',
      address_fingerprint: addressFingerprint(address), cart_fingerprint: cartFingerprint(cart),
      expires_at: new Date(Date.now() + 60000).toISOString() }
    db(receipt)
    expect(await currentManualReceipt('buyer-1', address, cart)).toBe(receipt.id)
    expect(await verifyBoundReceipt(receipt.id, 'buyer-1', address, cart)).toBe(true)
    expect(await verifyBoundReceipt(receipt.id, 'another-buyer', address, cart)).toBe(false)
    expect(await verifyBoundReceipt(receipt.id, 'buyer-1', { ...address, zip: '00001' }, cart)).toBe(false)
    expect(await verifyBoundReceipt(receipt.id, 'buyer-1', address, [{ ...cart[0], quantity: 2 }])).toBe(false)
    db(receipt, true)
    expect(await currentManualReceipt('buyer-1', address, cart)).toBeNull()
    expect(await verifyBoundReceipt(receipt.id, 'buyer-1', address, cart)).toBe(false)
    db({ ...receipt, expires_at: new Date(Date.now() - 60000).toISOString() })
    expect(await currentManualReceipt('buyer-1', address, cart)).toBeNull()
    expect(await verifyBoundReceipt(receipt.id, 'buyer-1', address, cart)).toBe(false)
  })

  it('uses an older current receipt when a newer matching receipt was revoked', async () => {
    const base = { customer_id: 'buyer-1', address_fingerprint: addressFingerprint(address),
      cart_fingerprint: cartFingerprint(cart), expires_at: new Date(Date.now() + 60000).toISOString() }
    const rows = [{ ...base, id: 'newer-revoked' }, { ...base, id: 'older-current' }]
    mocks.from.mockImplementation((table: string) => {
      const clauses: Record<string, unknown> = {}
      const q = {
        select: () => q,
        eq: (name: string, value: unknown) => { clauses[name] = value; return q },
        gt: () => q,
        order: () => q,
        then: (resolve: (value: { data: typeof rows; error: null }) => unknown) =>
          resolve({ data: table.endsWith('receipts') && clauses.customer_id === 'buyer-1' &&
            clauses.address_fingerprint === base.address_fingerprint &&
            clauses.cart_fingerprint === base.cart_fingerprint ? rows : [], error: null }),
        maybeSingle: async () => ({ data: table.endsWith('revocations') && clauses.receipt_id === 'newer-revoked'
          ? { receipt_id: 'newer-revoked' } : null, error: null }),
      }
      return q
    })
    expect(await currentManualReceipt('buyer-1', address, cart)).toBe('older-current')
    expect(await currentManualReceipt('buyer-2', address, cart)).toBeNull()
    expect(await currentManualReceipt('buyer-1', { ...address, zip: '00001' }, cart)).toBeNull()
    expect(await currentManualReceipt('buyer-1', address, [{ ...cart[0], quantity: 2 }])).toBeNull()
  })
})
