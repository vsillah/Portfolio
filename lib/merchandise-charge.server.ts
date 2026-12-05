import { supabaseAdmin } from '@/lib/supabase'

type DiscountCode = {
  id: number
  is_active: boolean
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  valid_from: string | null
  valid_until: string | null
  max_uses: number | null
  used_count: number | null
  applicable_user_ids: string[] | null
  applicable_product_ids: number[] | null
}

export type PricedLine = { productId?: number | null; serviceId?: string | null; variantId?: number | null; quantity: number; price: number | string }

export function moneyCents(value: unknown): number | null {
  const number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000) return null
  const cents = Math.round(number * 100)
  return Math.abs(number * 100 - cents) < 0.00001 ? cents : null
}

export function merchandiseCharge(lines: PricedLine[], shippingCents: number, code: DiscountCode | null) {
  if (!Array.isArray(lines) || !lines.length || !Number.isSafeInteger(shippingCents) || shippingCents < 0) return null
  let subtotalCents = 0
  for (const line of lines) {
    const price = moneyCents(line.price)
    if (price == null || !Number.isSafeInteger(line.quantity) || line.quantity <= 0) return null
    subtotalCents += price * line.quantity
    if (!Number.isSafeInteger(subtotalCents)) return null
  }
  let discountCents = 0
  if (code) {
    const value = Number(code.discount_value)
    if (code.discount_type === 'percentage' && Number.isFinite(value) && value >= 0 && value <= 100) {
      discountCents = Math.round(subtotalCents * value / 100)
    } else if (code.discount_type === 'fixed') {
      const fixed = moneyCents(value)
      if (fixed == null) return null
      discountCents = Math.min(fixed, subtotalCents)
    } else return null
  }
  // Merchandise checkout has no tax calculation or approved tax provider.
  const taxCents = 0
  const finalCents = subtotalCents - discountCents + shippingCents + taxCents
  return Number.isSafeInteger(finalCents) ? { subtotalCents, discountCents, taxCents, shippingCents, finalCents } : null
}

export async function merchandiseDiscount(
  lookup: { code?: string; id?: number }, customerId: string, productIds: number[], checkUsage: boolean,
): Promise<{ ok: true; code: DiscountCode | null } | { ok: false }> {
  if (!lookup.code && !lookup.id) return { ok: true, code: null }
  const field = lookup.code ? 'code' : 'id'
  const value = lookup.code ? lookup.code.trim().toUpperCase() : lookup.id
  if (!value) return { ok: false }
  const { data, error } = await supabaseAdmin.from('discount_codes').select(
    'id, is_active, discount_type, discount_value, valid_from, valid_until, max_uses, used_count, applicable_user_ids, applicable_product_ids',
  ).eq(field, value).single()
  if (error || !data) return { ok: false }
  const code = data as DiscountCode
  const now = Date.now()
  if (!code.is_active || (code.valid_from && Date.parse(code.valid_from) > now) ||
      (code.valid_until && Date.parse(code.valid_until) <= now) ||
      (code.applicable_user_ids?.length && !code.applicable_user_ids.includes(customerId)) ||
      (code.applicable_product_ids?.length && !productIds.some((id) => code.applicable_product_ids!.includes(id)))) return { ok: false }
  if (checkUsage) {
    if (code.max_uses != null && Number(code.used_count) >= Number(code.max_uses)) return { ok: false }
    const { data: used, error: usageError } = await supabaseAdmin.from('user_discount_codes')
      .select('id').eq('user_id', customerId).eq('discount_code_id', code.id).maybeSingle()
    if (usageError || used) return { ok: false }
  }
  return { ok: true, code }
}
