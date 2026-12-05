import { NextRequest, NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { supabaseAdmin } from '@/lib/supabase'
import { verifyOrderCaller, canAccessOrder } from '@/lib/order-access'
import { formatAmountForStripe } from '@/lib/stripe'
import { fulfillmentReadiness } from '@/lib/printful-fulfillment'
import { qualifyMerchandiseAddress } from '@/lib/merchandise-address.server'
import { verifyBoundReceipt } from '@/lib/merchandise-qualification-receipts.server'
import { currentBoundShippingQuote } from '@/lib/merchandise-shipping-quotes.server'
import { merchandiseCharge, merchandiseDiscount, moneyCents, type PricedLine } from '@/lib/merchandise-charge.server'

if (!stripe) {
  console.warn('Stripe is not configured. Set STRIPE_SECRET_KEY environment variable.')
}

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  let orderId: number | undefined
  try {
    const body = await request.json()
    orderId = body?.orderId

    if (!orderId) {
      return NextResponse.json(
        { error: 'Order ID is required' },
        { status: 400 }
      )
    }

    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      return NextResponse.json({ error: 'Invalid order ID' }, { status: 400 })
    }

    const caller = await verifyOrderCaller(request)
    if ('error' in caller) {
      return NextResponse.json({ error: caller.error }, { status: caller.status })
    }
    const { user } = caller

    // Fetch order
    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .select('id, user_id, guest_email, status, total_amount, discount_amount, discount_code_id, final_amount, tax, stripe_payment_intent_id, shipping_address, shipping_cost, shipping_quote_id, fulfillment_contract_version, qualification_receipt_id')
      .eq('id', orderId)
      .single()

    if (orderError || !order) {
      return NextResponse.json(
        { error: 'Order not found' },
        { status: 404 }
      )
    }

    // Verify order belongs to user
    if (!canAccessOrder(caller, order)) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      )
    }

    if (order.status !== 'pending') {
      return NextResponse.json(
        { error: 'Order is not pending payment' },
        { status: 400 }
      )
    }

    if (order.final_amount <= 0) {
      return NextResponse.json(
        { error: 'Order total must be greater than zero' },
        { status: 400 }
      )
    }

    // A PaymentIntent is chargeable. Re-check current store and variant mappings
    // here because an order may have been created before a mapping changed.
    const { data: merchandise, error: itemError } = await supabaseAdmin
      .from('order_items')
      .select('product_id, product_variant_id, printful_variant_id, quantity')
      .eq('order_id', orderId)
      .not('product_variant_id', 'is', null)
    if (itemError) return NextResponse.json({ error: 'Unable to verify merchandise readiness' }, { status: 503 })
    if (order.fulfillment_contract_version === 1 && !merchandise?.length) {
      return NextResponse.json({ error: 'Merchandise is not ready for payment', blocker: 'order_items_missing' }, { status: 409 })
    }
    let merchandiseAmountCents: number | null = null
    if (merchandise?.length) {
      if (order.qualification_receipt_id) {
        const { data: allItems, error: allItemsError } = await supabaseAdmin.from('order_items')
          .select('product_id, service_id, product_variant_id, quantity').eq('order_id', orderId)
        if (allItemsError || !allItems || !(await verifyBoundReceipt(order.qualification_receipt_id, order.user_id, order.shipping_address, allItems))) {
          return NextResponse.json({ error: 'Shipping address qualification has expired or changed. Start checkout again.', blocker: 'address_receipt_invalid' }, { status: 409 })
        }
      } else {
        const qualification = await qualifyMerchandiseAddress(order.shipping_address)
        if (!qualification.qualified) return NextResponse.json({
          error: 'Shipping address needs verification before payment. Request manual verification and start checkout again.',
          blocker: qualification.blocker,
        }, { status: qualification.blocker === 'address_validation_unavailable' ? 503 : 409 })
      }
      const { data: allItems, error: allItemsError } = await supabaseAdmin.from('order_items')
        .select('product_id, service_id, product_variant_id, quantity, price_at_purchase').eq('order_id', orderId)
      const quote = allItemsError || !allItems ? null : await currentBoundShippingQuote(
        order.shipping_quote_id, order.user_id, order.shipping_address, allItems,
      )
      if (!quote || moneyCents(order.shipping_cost) !== quote.amountCents) {
        return NextResponse.json({ error: 'Shipping quote has expired or changed. Start checkout again.', blocker: 'shipping_quote_invalid' }, { status: 409 })
      }
      const variantIds = merchandise.map((item: { product_variant_id: number }) => item.product_variant_id)
      const productIds = allItems.map((item: { product_id: number | null }) => item.product_id)
        .filter((id: number | null): id is number => id != null)
      const [{ data: variants, error: variantError }, { data: products, error: productError }] = await Promise.all([
        supabaseAdmin.from('product_variants').select('id, product_id, price, is_available, printful_variant_id, printful_sync_variant_id').in('id', variantIds),
        supabaseAdmin.from('products').select('id, price, printful_product_id').in('id', productIds),
      ])
      if (variantError || productError) return NextResponse.json({ error: 'Unable to verify merchandise readiness' }, { status: 503 })
      const blocker = fulfillmentReadiness({
        shippingAddress: order.shipping_address,
        storeId: process.env.PRINTFUL_STORE_ID,
        items: merchandise,
        variants: variants || [],
        products: products || [],
      })
      if (blocker) return NextResponse.json({ error: 'Merchandise is not ready for payment', blocker }, { status: 409 })
      if (!process.env.PRINTFUL_API_KEY?.trim()) return NextResponse.json({ error: 'Merchandise is not ready for payment', blocker: 'store_unconfigured' }, { status: 409 })

      const serviceIds = allItems.filter((item: { service_id: string | null }) => item.service_id != null)
        .map((item: { service_id: string }) => item.service_id)
      const { data: services, error: serviceError } = serviceIds.length
        ? await supabaseAdmin.from('services').select('id, price, is_quote_based').in('id', serviceIds)
        : { data: [], error: null }
      if (serviceError) return NextResponse.json({ error: 'Unable to verify order price' }, { status: 503 })
      const variantsById = new Map<number, { id: number; price: number; product_id: number }>((variants ?? []).map((row: { id: number; price: number; product_id: number }) => [row.id, row]))
      const productsById = new Map<number, { id: number; price: number | null }>((products ?? []).map((row: { id: number; price: number | null }) => [row.id, row]))
      const servicesById = new Map<string, { id: string; price: number | null; is_quote_based: boolean }>((services ?? []).map((row: { id: string; price: number | null; is_quote_based: boolean }) => [row.id, row]))
      const lines: PricedLine[] = []
      for (const item of allItems as Array<{ product_id: number | null; service_id: string | null; product_variant_id: number | null; quantity: number; price_at_purchase: number }>) {
        let price: number | null | undefined
        if (item.product_id != null && item.service_id == null) {
          const variant = item.product_variant_id != null ? variantsById.get(item.product_variant_id) : null
          price = item.product_variant_id != null ? (variant?.product_id === item.product_id ? variant?.price : null) : productsById.get(item.product_id)?.price
        } else if (item.service_id != null && item.product_id == null && item.product_variant_id == null) {
          const service = servicesById.get(item.service_id)
          price = service?.is_quote_based ? null : service?.price
        }
        if (price == null || moneyCents(price) !== moneyCents(item.price_at_purchase))
          return NextResponse.json({ error: 'Order price has changed. Start checkout again.', blocker: 'charge_amount_changed' }, { status: 409 })
        lines.push({ productId: item.product_id, serviceId: item.service_id, variantId: item.product_variant_id,
          quantity: item.quantity, price })
      }
      const discount = await merchandiseDiscount({ id: order.discount_code_id ?? undefined }, order.user_id,
        allItems.map((item: { product_id: number | null }) => item.product_id).filter((id: number | null): id is number => id != null), false)
      if (!discount.ok) return NextResponse.json({ error: 'Order discount has changed. Start checkout again.', blocker: 'charge_amount_changed' }, { status: 409 })
      const charge = merchandiseCharge(lines, quote.amountCents, discount.code)
      const merchandiseSubtotalCents = lines.filter((line) => line.variantId != null)
        .reduce((sum, line) => sum + (moneyCents(line.price) ?? 0) * line.quantity, 0)
      if (!charge || merchandiseSubtotalCents !== quote.merchandiseSubtotalCents ||
          moneyCents(order.total_amount) !== charge.subtotalCents ||
          moneyCents(order.discount_amount) !== charge.discountCents || moneyCents(order.tax) !== charge.taxCents ||
          moneyCents(order.final_amount) !== charge.finalCents) {
        return NextResponse.json({ error: 'Order amount has changed. Start checkout again.', blocker: 'charge_amount_changed' }, { status: 409 })
      }
      merchandiseAmountCents = charge.finalCents
    }

    if (!stripe) {
      return NextResponse.json(
        { error: 'Payment processing not available' },
        { status: 503 }
      )
    }

    // An order keeps one PaymentIntent. A browser retry receives the same
    // client secret, and concurrent retries use Stripe's order-bound key.
    if (order.stripe_payment_intent_id) {
      const existing = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id)
      if (existing.status !== 'canceled' && existing.client_secret &&
          (merchandiseAmountCents == null || (existing.amount === merchandiseAmountCents && existing.currency === 'usd'))) {
        const secretKeyPrefix = process.env.STRIPE_SECRET_KEY?.slice(0, 7) || ''
        const keyMode = secretKeyPrefix === 'sk_live' ? 'live' : secretKeyPrefix === 'sk_test' ? 'test' : 'unknown'
        return NextResponse.json({ clientSecret: existing.client_secret, paymentIntentId: existing.id, keyMode })
      }
      return NextResponse.json({ error: 'This payment attempt needs review before retrying.' }, { status: 409 })
    }

    // Get customer email for receipt
    let receiptEmail = order.guest_email
    if (!receiptEmail && user) {
      // Fetch email from user profile
      const { data: profile } = await supabaseAdmin
        .from('user_profiles')
        .select('email')
        .eq('id', user.id)
        .single()
      receiptEmail = profile?.email
    }

    // Create Stripe Payment Intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: merchandiseAmountCents ?? formatAmountForStripe(order.final_amount),
      currency: 'usd',
      receipt_email: receiptEmail || undefined,
      metadata: {
        orderId: order.id.toString(),
        userId: user?.id || 'guest',
        guestEmail: order.guest_email || '',
      },
      automatic_payment_methods: {
        enabled: true,
      },
    }, { idempotencyKey: `portfolio-order-${order.id}` })

    // Update order with payment intent ID
    await supabaseAdmin
      .from('orders')
      .update({ stripe_payment_intent_id: paymentIntent.id })
      .eq('id', orderId)

    const secretKeyPrefix = process.env.STRIPE_SECRET_KEY?.slice(0, 7) || ''
    const keyMode = secretKeyPrefix === 'sk_live' ? 'live' : secretKeyPrefix === 'sk_test' ? 'test' : 'unknown'
    return NextResponse.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      keyMode,
    })
  } catch (error: unknown) {
    console.error('Error creating payment intent:', error)
    return NextResponse.json(
      { error: 'Failed to create payment intent' },
      { status: 500 }
    )
  }
}
