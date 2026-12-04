export type PrintfulOrderItemRow = {
  product_variant_id: number | null
  printful_variant_id: string | null
  quantity: number
}

export type ProductVariantPrintfulRow = {
  id: number
  printful_sync_variant_id: number | null
  printful_variant_id?: number | string | null
  product_id?: number
  is_available?: boolean
}

export type PrintfulSubmissionItem =
  | { sync_variant_id: number; quantity: number }
  | { variant_id: number; quantity: number }

/**
 * Printful submission should be controlled by deployment tier first.
 * When NEXT_PUBLIC_APP_ENV is not set, fall back to Stripe livemode.
 */
export function shouldSkipPrintfulSubmission(
  appEnv: string | undefined,
  livemode: boolean
): boolean {
  return appEnv ? appEnv !== 'production' : !livemode
}

/**
 * Build Printful line items, preferring sync_variant_id when available.
 */
export function buildPrintfulSubmissionItems(
  orderItems: PrintfulOrderItemRow[],
  productVariantRows: ProductVariantPrintfulRow[]
): PrintfulSubmissionItem[] {
  const productVariantById = new Map<number, ProductVariantPrintfulRow>()
  for (const row of productVariantRows) {
    productVariantById.set(row.id, row)
  }

  return orderItems
    .filter((item) => item.printful_variant_id != null)
    .map((item) => {
      const variant = item.product_variant_id != null ? productVariantById.get(item.product_variant_id) : undefined
      if (variant?.printful_sync_variant_id) {
        return { sync_variant_id: Number(variant.printful_sync_variant_id), quantity: item.quantity }
      }
      return { variant_id: Number(item.printful_variant_id), quantity: item.quantity }
    })
}

export type FulfillmentBlocker =
  | 'shipping_incomplete'
  | 'store_unconfigured'
  | 'product_unlinked'
  | 'variant_unmapped'
  | 'variant_invalid'
  | 'order_items_missing'
  | 'already_submitted'
  | 'provider_reconciliation_required'

export function completeShipping(address: unknown): boolean {
  if (!address || typeof address !== 'object') return false
  const value = address as Record<string, unknown>
  return ['address1', 'city', 'state_code', 'zip', 'country_code'].every(
    (key) => typeof value[key] === 'string' && (value[key] as string).trim().length > 0
  )
}

export function positiveId(value: unknown): boolean {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0
}

export function fulfillmentReadiness(input: {
  shippingAddress: unknown
  storeId: unknown
  items: Array<{ product_id?: number | null; product_variant_id: number | null; printful_variant_id: string | number | null; quantity: number }>
  variants: ProductVariantPrintfulRow[]
  products: Array<{ id: number; printful_product_id: number | null }>
}): FulfillmentBlocker | null {
  if (!completeShipping(input.shippingAddress)) return 'shipping_incomplete'
  if (!positiveId(input.storeId)) return 'store_unconfigured'
  if (!input.items.length) return 'order_items_missing'
  const variants = new Map(input.variants.map((row) => [row.id, row]))
  const products = new Map(input.products.map((row) => [row.id, row]))
  for (const item of input.items) {
    if (!positiveId(item.product_variant_id) || !positiveId(item.quantity)) return 'variant_invalid'
    const variant = variants.get(Number(item.product_variant_id))
    if (!variant || variant.is_available === false ||
        (variant.product_id != null && variant.product_id !== item.product_id)) return 'variant_invalid'
    const product = products.get(Number(item.product_id))
    if (!product || !positiveId(product.printful_product_id)) return 'product_unlinked'
    if (!positiveId(variant.printful_sync_variant_id) || !positiveId(variant.printful_variant_id)) return 'variant_unmapped'
  }
  return null
}
