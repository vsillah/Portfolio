import { createHmac } from 'node:crypto'

type Address = { address1?: string; address2?: string; city?: string; state_code?: string; zip?: string; country_code?: string }
type Item = { productId?: number | null; product_id?: number | null; serviceId?: string | null; service_id?: string | null; variantId?: number | null; product_variant_id?: number | null; quantity?: number }

export function qualificationDigest(value: unknown): string | null {
  const key = process.env.MERCHANDISE_QUALIFICATION_HMAC_KEY
  if (!key || key.length < 32) return null
  return createHmac('sha256', key).update(JSON.stringify(value)).digest('hex')
}

const clean = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase()

export function addressFingerprint(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null
  const a = input as Address
  const fields = [a.address1, a.address2, a.city, a.state_code, a.zip, a.country_code].map(clean)
  if (!fields[0] || !fields[2] || !fields[3] || !fields[4] || !fields[5]) return null
  return qualificationDigest(fields)
}

// Matches the existing Printful submission policy: a resolved name is required,
// while email may be empty. Both values remain bound when present.
export const MERCHANDISE_RECIPIENT_EMAIL_REQUIRED = false
export function recipientFingerprint(address: unknown, identity: { name?: string | null; email?: string | null }): string | null {
  if (!address || typeof address !== 'object') return null
  const a = address as Address
  const fields = [a.address1, a.address2, a.city, a.state_code, a.zip, a.country_code].map(clean)
  const name = clean(identity.name)
  const email = clean(identity.email)
  if (!name || !fields[0] || !fields[2] || !fields[3] || !fields[4] || !fields[5] ||
    (MERCHANDISE_RECIPIENT_EMAIL_REQUIRED && !email)) return null
  return qualificationDigest(['recipient-v1', MERCHANDISE_RECIPIENT_EMAIL_REQUIRED, name, email, ...fields])
}

export function resolvedMerchandiseRecipient(order: { guest_name?: string | null; guest_email?: string | null },
  profile?: { full_name?: string | null; email?: string | null } | null) {
  return { name: profile?.full_name || order.guest_name || 'Customer', email: profile?.email || order.guest_email || '' }
}

export function cartFingerprint(input: unknown): string | null {
  if (!Array.isArray(input) || input.length === 0) return null
  const rows = (input as Item[]).map((item) => {
    const productId = item.productId ?? item.product_id
    const serviceId = item.serviceId ?? item.service_id
    const variantId = item.variantId ?? item.product_variant_id
    const quantity = item.quantity
    if (!Number.isSafeInteger(quantity) || !quantity || quantity <= 0) return null
    if (productId != null && Number.isSafeInteger(productId) && productId > 0 && serviceId == null &&
      (variantId == null || (Number.isSafeInteger(variantId) && variantId > 0))) return `p:${productId}:${variantId ?? ''}:${quantity}`
    if (serviceId && typeof serviceId === 'string' && productId == null && variantId == null) return `s:${serviceId}:${quantity}`
    return null
  })
  if (rows.some((row) => row === null)) return null
  return qualificationDigest(rows.sort())
}
