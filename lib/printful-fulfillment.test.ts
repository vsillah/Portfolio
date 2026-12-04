import { describe, expect, it } from 'vitest'
import { buildPrintfulSubmissionItems, shouldSkipPrintfulSubmission, fulfillmentReadiness } from './printful-fulfillment'

describe('shouldSkipPrintfulSubmission', () => {
  it('skips submission when APP_ENV is non-production, even for live Stripe events', () => {
    expect(shouldSkipPrintfulSubmission('staging', true)).toBe(true)
    expect(shouldSkipPrintfulSubmission('development', true)).toBe(true)
  })

  it('does not skip submission in production even when Stripe event is not livemode', () => {
    expect(shouldSkipPrintfulSubmission('production', false)).toBe(false)
  })

  it('falls back to Stripe livemode when APP_ENV is unset', () => {
    expect(shouldSkipPrintfulSubmission(undefined, true)).toBe(false)
    expect(shouldSkipPrintfulSubmission(undefined, false)).toBe(true)
  })
})

describe('fulfillmentReadiness', () => {
  const ready = {
    shippingAddress: { address1: 'Example St', city: 'Example', state_code: 'NY', zip: '10001', country_code: 'US' },
    storeId: '12345',
    items: [{ product_id: 7, product_variant_id: 9, printful_variant_id: '100', quantity: 1 }],
    variants: [{ id: 9, product_id: 7, is_available: true, printful_variant_id: 100, printful_sync_variant_id: 200 }],
    products: [{ id: 7, printful_product_id: 300 }],
  }
  it('accepts a complete matching mapping', () => expect(fulfillmentReadiness(ready)).toBeNull())
  it.each([
    ['sync-only', { printful_sync_variant_id: 200, printful_variant_id: null }],
    ['variant-only', { printful_sync_variant_id: null, printful_variant_id: 100 }],
  ])('accepts a %s Printful mapping', (_label, mapping) => {
    expect(fulfillmentReadiness({
      ...ready,
      variants: [{ ...ready.variants[0], ...mapping }],
    })).toBeNull()
  })
  it.each([
    ['both absent', { printful_sync_variant_id: null, printful_variant_id: null }],
    ['both invalid', { printful_sync_variant_id: 0, printful_variant_id: -1 }],
  ])('rejects a mapping with %s', (_label, mapping) => {
    expect(fulfillmentReadiness({
      ...ready,
      variants: [{ ...ready.variants[0], ...mapping }],
    })).toBe('variant_unmapped')
  })
  it('blocks missing shipping and store configuration', () => {
    expect(fulfillmentReadiness({ ...ready, shippingAddress: { ...ready.shippingAddress, zip: '' } })).toBe('shipping_incomplete')
    expect(fulfillmentReadiness({ ...ready, storeId: '' })).toBe('store_unconfigured')
  })
  it('blocks missing product and variant bindings', () => {
    expect(fulfillmentReadiness({ ...ready, products: [{ id: 7, printful_product_id: null }] })).toBe('product_unlinked')
    expect(fulfillmentReadiness({ ...ready, variants: [{ ...ready.variants[0], printful_sync_variant_id: null, printful_variant_id: null }] })).toBe('variant_unmapped')
    expect(fulfillmentReadiness({ ...ready, variants: [{ ...ready.variants[0], product_id: 8 }] })).toBe('variant_invalid')
    expect(fulfillmentReadiness({ ...ready, variants: [{ ...ready.variants[0], is_available: false }] })).toBe('variant_invalid')
  })
})

describe('buildPrintfulSubmissionItems', () => {
  it('prefers sync_variant_id when product variant has printful_sync_variant_id', () => {
    const result = buildPrintfulSubmissionItems(
      [
        { product_variant_id: 10, printful_variant_id: '1001', quantity: 2 },
      ],
      [
        { id: 10, printful_sync_variant_id: 9001 },
      ]
    )

    expect(result).toEqual([{ sync_variant_id: 9001, quantity: 2 }])
  })

  it('falls back to printful variant_id when sync variant is missing', () => {
    const result = buildPrintfulSubmissionItems(
      [
        { product_variant_id: 10, printful_variant_id: '1001', quantity: 1 },
      ],
      [
        { id: 10, printful_sync_variant_id: null },
      ]
    )

    expect(result).toEqual([{ variant_id: 1001, quantity: 1 }])
  })

  it('omits rows without printful_variant_id and keeps eligible rows', () => {
    const result = buildPrintfulSubmissionItems(
      [
        { product_variant_id: 1, printful_variant_id: null, quantity: 1 },
        { product_variant_id: 2, printful_variant_id: '2002', quantity: 3 },
      ],
      [
        { id: 2, printful_sync_variant_id: null },
      ]
    )

    expect(result).toEqual([{ variant_id: 2002, quantity: 3 }])
  })

  it('uses variant_id fallback when product variant row is not found', () => {
    const result = buildPrintfulSubmissionItems(
      [
        { product_variant_id: 999, printful_variant_id: '3456', quantity: 4 },
      ],
      []
    )

    expect(result).toEqual([{ variant_id: 3456, quantity: 4 }])
  })
})
