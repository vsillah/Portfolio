import { NextRequest, NextResponse } from 'next/server'
import { printful } from '@/lib/printful'
import { supabase, supabaseAdmin } from '@/lib/supabase'
import type { CartItem } from '@/lib/cart'
import { addressFingerprint, cartFingerprint } from '@/lib/merchandise-qualification-receipts.server'
import { completeShipping, positiveId } from '@/lib/printful-fulfillment'

export const dynamic = 'force-dynamic'

const FREE_SHIPPING_THRESHOLD_CENTS = 7500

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
      if (!positiveId(variant.printful_variant_id)) {
        return NextResponse.json({ error: 'Shipping rate unavailable for this variant' }, { status: 409 })
      }
      printfulItems.push({
        variant_id: Number(variant.printful_variant_id), quantity: item.quantity,
      })
    }
    if (!printfulItems.length)
      return NextResponse.json({ error: 'Merchandise items are required' }, { status: 400 })

    let providerRateCents: number
    try {
      const address = recipient as { address1: string; city: string; state_code: string; country_code: string; zip: string }
      const rates = await printful.calculateShipping({
        address1: address.address1, city: address.city, state_code: address.state_code,
        country_code: address.country_code, zip: address.zip,
      }, printfulItems)
      const rate = rates?.[0]?.rate
      const value = typeof rate === 'string' || typeof rate === 'number' ? Number(rate) : NaN
      if (!Number.isFinite(value) || value < 0 || value > 1000) throw new Error('No usable provider rate')
      providerRateCents = Math.round(value * 100)
    } catch {
      return NextResponse.json({ error: 'Shipping rate is temporarily unavailable' }, { status: 503 })
    }
    const freeShipping = merchandiseSubtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
    const amountCents = freeShipping ? 0 : providerRateCents
    const source = freeShipping ? 'free_threshold' : 'printful'

    const { data: quote, error: quoteError } = await supabaseAdmin.from('merchandise_shipping_quotes')
      .insert({
        customer_id: user.id,
        address_fingerprint: addressFingerprint(recipient),
        cart_fingerprint: cartFingerprint(items),
        amount_cents: amountCents,
        merchandise_subtotal_cents: merchandiseSubtotalCents,
        provider_rate_cents: providerRateCents,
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
