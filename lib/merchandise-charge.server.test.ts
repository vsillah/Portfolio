import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: { from: mocks.from } }))
import { merchandiseCharge, merchandiseDiscount, moneyCents } from './merchandise-charge.server'

const lines = [{ productId: 7, variantId: 9, quantity: 2, price: 20 }]
const code = { id: 1, is_active: true, discount_type: 'percentage' as const, discount_value: 10,
  valid_from: null, valid_until: null, max_uses: 20, used_count: 1,
  applicable_user_ids: null, applicable_product_ids: [7] }
function discountDb(value: unknown = code, used: unknown = null) {
  mocks.from.mockImplementation((table: string) => {
    const result = table === 'discount_codes' ? value : used
    const q: Record<string, any> = { select: () => q, eq: () => q, single: async () => ({ data: result, error: null }),
      maybeSingle: async () => ({ data: result, error: null }) }
    return q
  })
}
describe('server merchandise charge', () => {
  beforeEach(() => { vi.clearAllMocks(); discountDb() })
  it('computes cents from catalog prices and a current discount', async () => {
    const result = await merchandiseDiscount({ code: 'save10' }, 'buyer-1', [7], true)
    expect(result.ok).toBe(true)
    const charge = merchandiseCharge(lines, 550, result.ok ? result.code : null)
    expect(charge).toEqual({ subtotalCents: 4000, discountCents: 400, taxCents: 0, shippingCents: 550, finalCents: 4150 })
    expect(merchandiseCharge(lines, 550, { ...code, discount_type: 'fixed', discount_value: 5 })).toMatchObject({ discountCents: 500, finalCents: 4050 })
  })
  it('rejects expired, unauthorized, exhausted, or reused discounts', async () => {
    for (const invalid of [
      { ...code, valid_until: new Date(Date.now() - 1000).toISOString() },
      { ...code, applicable_user_ids: ['other'] },
      { ...code, applicable_product_ids: [8] },
      { ...code, used_count: 20 },
    ]) {
      discountDb(invalid)
      expect((await merchandiseDiscount({ code: 'save10' }, 'buyer-1', [7], true)).ok).toBe(false)
    }
    discountDb(code, { id: 3 })
    expect((await merchandiseDiscount({ code: 'save10' }, 'buyer-1', [7], true)).ok).toBe(false)
  })
  it('rejects fractional cents, invalid quantities, and unsupported discounts', () => {
    expect(moneyCents(1.001)).toBeNull()
    expect(merchandiseCharge([{ ...lines[0], quantity: 0 }], 550, null)).toBeNull()
    expect(merchandiseCharge(lines, 550, { ...code, discount_type: 'percentage', discount_value: 200 })).toBeNull()
  })
})
