import { NextRequest, NextResponse } from 'next/server'
import { printful } from '@/lib/printful'
import { supabase, supabaseAdmin } from '@/lib/supabase'
import type { CartItem } from '@/lib/cart'
import { addressFingerprint, cartFingerprint } from '@/lib/merchandise-qualification-receipts.server'
import { completeShipping, positiveId } from '@/lib/printful-fulfillment'

export const dynamic = 'force-dynamic'

const FREE_SHIPPING_THRESHOLD_CENTS = 7500
const FLAT_SHIPPING_CENTS = 799

/** A server-priced quote is required in addition to address qualification. */
export async function POST(request: NextRequest) {
  try {
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '')
    const { data: { user }, error: authError } = token
      ? await supabase.auth.getUser(token)
      : { data: { user: null }, error: null }
    if (authError || !user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })

    const { items, recipient } = await request.json() as { items: CartItem[]; recipient: unknown }
    if (!Array.isArray(items) || !items.length || !cartFingerprint(items))
      return NextResponse.json({ error: 'Valid cart items are required' }, { status: 400 })
    if (!completeShipping(recipient) || !addressFingerprint(recipient))
      return NextResponse.json({ error: 'Complete recipient address is required' }, { status: 400 })

    let merchandiseSubtotalCents = 0
    const printfulItems: Array<{ variant_id: number; quantity: number }> = []
    for (const item of items) {
      if (item.itemType !== 'product' || item.variantId == null) continue
      const { data: variant, error: variantError } = await supabaseAdmin.from('product_variants')
        .select('id, product_id, price, is_available, printful_variant_id, printful_sync_variant_id')
        .eq('id', item.variantId).single()
      const { data: product, error: productError } = await supabaseAdmin.from('products')
        .select('id, is_print_on_demand, printful_product_id').eq('id', item.productId).single()
      if (variantError || productError || !variant || !product || variant.product_id !== item.productId ||
          !variant.is_available || !product.is_print_on_demand || !positiveId(product.printful_product_id) ||
          (!positiveId(variant.printful_sync_variant_id) && !positiveId(variant.printful_variant_id)) ||
          !Number.isFinite(Number(variant.price)) || Number(variant.price) < 0 || !positiveId(item.quantity)) {
        return NextResponse.json({ error: 'Merchandise variant is unavailable for shipping' }, { status: 409 })
      }
      merchandiseSubtotalCents += Math.round(Number(variant.price) * 100) * item.quantity
      if (positiveId(variant.printful_variant_id)) printfulItems.push({
        variant_id: Number(variant.printful_variant_id), quantity: item.quantity,
      })
    }
    if (!printfulItems.length && !items.some((item) => item.itemType === 'product' && item.variantId != null))
      return NextResponse.json({ error: 'Merchandise items are required' }, { status: 400 })

    let amountCents = FLAT_SHIPPING_CENTS
    let source: 'printful' | 'free_threshold' | 'flat_rate_fallback' = 'flat_rate_fallback'
    if (merchandiseSubtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS) {
      amountCents = 0
      source = 'free_threshold'
    } else if (printfulItems.length) {
      try {
        const address = recipient as { address1: string; city: string; state_code: string; country_code: string; zip: string }
        const rates = await printful.calculateShipping({
          address1: address.address1, city: address.city, state_code: address.state_code,
          country_code: address.country_code, zip: address.zip,
        }, printfulItems)
        const rate = Number(rates?.[0]?.rate)
        if (Number.isFinite(rate) && rate >= 0 && rate <= 1000) {
          amountCents = Math.round(rate * 100)
          source = 'printful'
        }
      } catch {
        // Existing flat-rate policy is explicit and is recorded in the quote source.
      }
    }

    const { data: quote, error: quoteError } = await supabaseAdmin.from('merchandise_shipping_quotes')
      .insert({
        customer_id: user.id,
        address_fingerprint: addressFingerprint(recipient),
        cart_fingerprint: cartFingerprint(items),
        amount_cents: amountCents,
        source,
        expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      }).select('id, expires_at').single()
    if (quoteError || !quote) return NextResponse.json({ error: 'Unable to save shipping quote' }, { status: 503 })
    return NextResponse.json({
      quote_id: quote.id,
      expires_at: quote.expires_at,
      shipping_cost: amountCents / 100,
      free_shipping: amountCents === 0,
      free_shipping_threshold: FREE_SHIPPING_THRESHOLD_CENTS / 100,
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return NextResponse.json({ error: 'Unable to calculate shipping' }, { status: 503 })
  }
}
