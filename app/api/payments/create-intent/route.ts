import { NextRequest, NextResponse } from 'next/server'
import { stripe } from '@/lib/stripe'
import { supabaseAdmin } from '@/lib/supabase'
import { verifyOrderCaller, canAccessOrder } from '@/lib/order-access'
import { formatAmountForStripe } from '@/lib/stripe'
import { fulfillmentReadiness } from '@/lib/printful-fulfillment'
import { qualifyMerchandiseAddress } from '@/lib/merchandise-address.server'
import { verifyBoundReceipt } from '@/lib/merchandise-qualification-receipts.server'
import { verifyBoundShippingQuote } from '@/lib/merchandise-shipping-quotes.server'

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
      .select('id, user_id, guest_email, status, final_amount, stripe_payment_intent_id, shipping_address, shipping_cost, shipping_quote_id, fulfillment_contract_version, qualification_receipt_id')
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
        .select('product_id, service_id, product_variant_id, quantity').eq('order_id', orderId)
      if (allItemsError || !allItems || order.shipping_cost == null || !(await verifyBoundShippingQuote(
        order.shipping_quote_id, order.user_id, order.shipping_address, allItems, Number(order.shipping_cost),
      ))) {
        return NextResponse.json({ error: 'Shipping quote has expired or changed. Start checkout again.', blocker: 'shipping_quote_invalid' }, { status: 409 })
      }
      const variantIds = merchandise.map((item: { product_variant_id: number }) => item.product_variant_id)
      const productIds = merchandise.map((item: { product_id: number }) => item.product_id)
      const [{ data: variants, error: variantError }, { data: products, error: productError }] = await Promise.all([
        supabaseAdmin.from('product_variants').select('id, product_id, is_available, printful_variant_id, printful_sync_variant_id').in('id', variantIds),
        supabaseAdmin.from('products').select('id, printful_product_id').in('id', productIds),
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
      if (existing.status !== 'canceled' && existing.client_secret) {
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
      amount: formatAmountForStripe(order.final_amount),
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
