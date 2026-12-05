import { NextRequest, NextResponse } from 'next/server'
import { supabase, supabaseAdmin } from '@/lib/supabase'
import { checkoutAcceleratedMemberCart } from '@/lib/accelerated-member-checkout'
import type { CartItem } from '@/lib/cart'
import { completeShipping, positiveId } from '@/lib/printful-fulfillment'
import { qualifyMerchandiseAddress } from '@/lib/merchandise-address.server'
import { currentManualReceipt } from '@/lib/merchandise-qualification-receipts.server'
import { currentBoundShippingQuote } from '@/lib/merchandise-shipping-quotes.server'
import { merchandiseCharge, merchandiseDiscount, moneyCents, type PricedLine } from '@/lib/merchandise-charge.server'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization')
    const token = authHeader?.replace('Bearer ', '')
    const { data: { user }, error: authError } = token
      ? await supabase.auth.getUser(token)
      : { data: { user: null }, error: null }

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Please sign in to complete your purchase. We use your account to deliver your order and to follow up with you.' },
        { status: 401 }
      )
    }

    const body = await request.json()
    const {
      cartItems,
      contactInfo,
      discountCode,
      subtotal,
      discountAmount,
      finalTotal,
      shippingAddress,
      shippingCost,
      shippingQuoteId,
      tax,
      hasQuoteBasedItems,
    } = body

    if (!cartItems || !Array.isArray(cartItems) || cartItems.length === 0) {
      return NextResponse.json(
        { error: 'Cart is empty' },
        { status: 400 }
      )
    }

    const merchandiseCart = cartItems.some((item: CartItem) => item.itemType === 'product' && item.variantId != null)
    let qualificationReceiptId: string | null = null
    let shippingQuoteCents: number | null = null
    let quotedMerchandiseSubtotalCents: number | null = null
    if (merchandiseCart) {
      const qualification = await qualifyMerchandiseAddress(shippingAddress)
      if (!qualification.qualified) {
        qualificationReceiptId = await currentManualReceipt(user.id, shippingAddress, cartItems)
        if (!qualificationReceiptId) return NextResponse.json({
          error: 'Shipping address needs verification before payment. Check the address or request manual verification.',
          blocker: qualification.blocker,
        }, { status: qualification.blocker === 'address_validation_unavailable' ? 503 : 409 })
      }
      const quote = await currentBoundShippingQuote(shippingQuoteId, user.id, shippingAddress, cartItems)
      if (!quote) {
        return NextResponse.json({ error: 'Shipping quote has expired or changed. Recalculate shipping before payment.', blocker: 'shipping_quote_invalid' }, { status: 409 })
      }
      shippingQuoteCents = quote.amountCents
      quotedMerchandiseSubtotalCents = quote.merchandiseSubtotalCents
    }

    // The reviewed path is transactional and prices every item on the server.
    // Existing store and proposal checkouts retain their current route behavior.
    if (cartItems.some((item: CartItem) => item?.recommendationId)) {
      const result = await checkoutAcceleratedMemberCart({
        userId: user.id,
        cartItems,
        checkoutKey: body.checkoutKey,
        discountCode,
        shippingAddress,
      })
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
      return NextResponse.json({ success: true, order: result.order, hasQuoteBasedItems: false, replay: result.replay },
        { headers: { 'Cache-Control': 'private, no-store' } })
    }

    // Get discount code ID if provided
    let discountCodeId = null
    if (discountCode && !merchandiseCart) {
      const { data: codeData } = await supabaseAdmin
        .from('discount_codes')
        .select('id')
        .eq('code', discountCode.toUpperCase())
        .single()

      if (codeData) {
        discountCodeId = codeData.id

        // Record discount code usage
        if (user) {
          await supabaseAdmin
            .from('user_discount_codes')
            .insert({
              user_id: user.id,
              discount_code_id: codeData.id,
            })
        }
      }
    }

    // Separate product and service items
    const productItems = cartItems.filter((item: any) => item.itemType === 'product')
    const serviceItems = cartItems.filter((item: any) => item.itemType === 'service')

    // Merchandise (physical products) require a shipping address
    const hasMerchandise = productItems.some((item: any) => item.variantId != null)
    if (hasMerchandise && !completeShipping(shippingAddress)) {
      return NextResponse.json(
        { error: 'Shipping address is required for physical products. Please enter your delivery address.' },
        { status: 400 }
      )
    }

    // Fetch products and variants to get prices
    const productIds = productItems.map((item: any) => item.productId)
    const productMap = new Map<number, { price: number | null; isPrintOnDemand: boolean; printfulProductId: number | null }>()
    
    if (productIds.length > 0) {
      const { data: products, error: productsError } = await supabaseAdmin
        .from('products')
        .select('id, price, is_print_on_demand, printful_product_id')
        .in('id', productIds)

      if (productsError) throw productsError

      products.forEach((p: { id: number; price: number | null; is_print_on_demand: boolean; printful_product_id: number | null }) => {
        productMap.set(p.id, { price: p.price, isPrintOnDemand: p.is_print_on_demand, printfulProductId: p.printful_product_id })
      })
    }

    // Fetch services to get prices
    const serviceIds = serviceItems.map((item: any) => item.serviceId)
    const serviceMap = new Map<string, { price: number | null; isQuoteBased: boolean }>()

    if (serviceIds.length > 0) {
      const { data: services, error: servicesError } = await supabaseAdmin
        .from('services')
        .select('id, price, is_quote_based')
        .in('id', serviceIds)

      if (servicesError) throw servicesError

      services.forEach((s: { id: string; price: number | null; is_quote_based: boolean }) => {
        serviceMap.set(s.id, { price: s.price, isQuoteBased: s.is_quote_based })
      })
    }

    // Fetch variants for merchandise items
    const variantIds = productItems
      .filter((item: any) => item.variantId)
      .map((item: any) => item.variantId)
    const variantMap = new Map<number, { price: number; productId: number; isAvailable: boolean; printfulVariantId: string | null; syncVariantId: number | null }>()

    if (variantIds.length > 0) {
      const { data: variants, error: variantError } = await supabaseAdmin
        .from('product_variants')
        .select('id, product_id, price, is_available, printful_variant_id, printful_sync_variant_id')
        .in('id', variantIds)

      if (variantError) throw variantError

      if (variants) {
        variants.forEach((v: any) => {
          variantMap.set(v.id, { price: v.price, productId: v.product_id, isAvailable: v.is_available, printfulVariantId: v.printful_variant_id, syncVariantId: v.printful_sync_variant_id })
        })
      }
    }

    if (productItems.some((item: any) => item.variantId != null && !productMap.get(item.productId)?.isPrintOnDemand)) {
      return NextResponse.json({ error: 'Merchandise product is unavailable' }, { status: 409 })
    }

    if (productItems.some((item: any) => productMap.get(item.productId)?.isPrintOnDemand)) {
      if (!completeShipping(shippingAddress)) return NextResponse.json({ error: 'Complete shipping address required for merchandise' }, { status: 400 })
      if (!positiveId(process.env.PRINTFUL_STORE_ID) || !process.env.PRINTFUL_API_KEY?.trim()) return NextResponse.json({ error: 'Merchandise checkout is temporarily unavailable: store configuration is incomplete' }, { status: 503 })
      for (const item of productItems.filter((row: any) => productMap.get(row.productId)?.isPrintOnDemand)) {
        const product = productMap.get(item.productId)
        const variant = variantMap.get(item.variantId)
        if (!positiveId(product?.printfulProductId) || !variant || variant.productId !== item.productId ||
            !variant.isAvailable || !positiveId(item.quantity) ||
            (!positiveId(variant.syncVariantId) && !positiveId(variant.printfulVariantId))) {
          return NextResponse.json({ error: 'Merchandise variant is unavailable for fulfillment' }, { status: 409 })
        }
      }
    }

    let serverCharge: ReturnType<typeof merchandiseCharge> = null
    if (merchandiseCart) {
      if (typeof discountCode !== 'string' && discountCode != null) return NextResponse.json({ error: 'Invalid discount code' }, { status: 400 })
      if (serviceItems.some((item: CartItem) => serviceMap.get(item.serviceId!)?.isQuoteBased))
        return NextResponse.json({ error: 'Quote-based services require a separate checkout' }, { status: 409 })
      const lines: PricedLine[] = []
      for (const item of cartItems as CartItem[]) {
        if (!positiveId(item.quantity)) return NextResponse.json({ error: 'Invalid cart item' }, { status: 400 })
        if (item.itemType === 'product') {
          const product = productMap.get(item.productId!)
          const variant = item.variantId != null ? variantMap.get(item.variantId) : null
          const price = variant ? variant.price : product?.price
          if (!product || (item.variantId != null && (!variant || variant.productId !== item.productId)) || price == null)
            return NextResponse.json({ error: 'Cart price unavailable' }, { status: 409 })
          lines.push({ productId: item.productId, variantId: item.variantId, quantity: item.quantity, price })
        } else if (item.itemType === 'service') {
          const service = serviceMap.get(item.serviceId!)
          if (!service || service.price == null) return NextResponse.json({ error: 'Cart price unavailable' }, { status: 409 })
          lines.push({ serviceId: item.serviceId, quantity: item.quantity, price: service.price })
        } else return NextResponse.json({ error: 'Invalid cart item' }, { status: 400 })
      }
      const discount = await merchandiseDiscount({ code: discountCode || undefined }, user.id, productIds, true)
      if (!discount.ok) return NextResponse.json({ error: 'Discount code is unavailable' }, { status: 409 })
      serverCharge = merchandiseCharge(lines, shippingQuoteCents!, discount.code)
      if (!serverCharge) return NextResponse.json({ error: 'Cart total is unavailable' }, { status: 409 })
      const merchandiseSubtotalCents = lines.filter((line) => line.variantId != null)
        .reduce((sum, line) => sum + moneyCents(line.price)! * line.quantity, 0)
      if (merchandiseSubtotalCents !== quotedMerchandiseSubtotalCents)
        return NextResponse.json({ error: 'Merchandise price changed after shipping was quoted. Recalculate shipping.', blocker: 'shipping_quote_invalid' }, { status: 409 })
      discountCodeId = discount.code?.id ?? null
    }

    // Create order (user is required above)
    const orderData: any = {
      user_id: user.id,
      guest_email: null,
      guest_name: null,
      total_amount: serverCharge ? serverCharge.subtotalCents / 100 : subtotal,
      discount_amount: serverCharge ? serverCharge.discountCents / 100 : discountAmount,
      final_amount: serverCharge ? serverCharge.finalCents / 100 : finalTotal,
      status: merchandiseCart ? (serverCharge!.finalCents > 0 ? 'pending' : 'completed') :
        (hasQuoteBasedItems ? 'quote_pending' : (finalTotal > 0 ? 'pending' : 'completed')),
      discount_code_id: discountCodeId,
      fulfillment_contract_version: productItems.some((item: any) => productMap.get(item.productId)?.isPrintOnDemand) ? 1 : 0,
      ...(qualificationReceiptId ? { qualification_receipt_id: qualificationReceiptId } : {}),
      ...(hasMerchandise ? { shipping_quote_id: shippingQuoteId } : {}),
    }

    // Add shipping info if provided (for merchandise)
    if (shippingAddress) {
      orderData.shipping_address = shippingAddress
      orderData.shipping_cost = serverCharge ? serverCharge.shippingCents / 100 : (shippingCost || 0)
      orderData.tax = serverCharge ? serverCharge.taxCents / 100 : (tax || 0)
      orderData.fulfillment_status = 'pending'
    }

    const { data: order, error: orderError } = await supabaseAdmin
      .from('orders')
      .insert(orderData)
      .select()
      .single()

    if (orderError) throw orderError

    if (merchandiseCart && discountCodeId) {
      const { error: usageError } = await supabaseAdmin.from('user_discount_codes').insert({
        user_id: user.id, discount_code_id: discountCodeId,
      })
      if (usageError) return NextResponse.json({ error: 'Discount use could not be recorded; payment remains paused' }, { status: 503 })
    }

    // Create order items for products
    const productOrderItems = productItems.map((item: any) => {
      let price = 0
      let productVariantId = null
      let printfulVariantId = null

      if (item.variantId && variantMap.has(item.variantId)) {
        // Merchandise with variant
        const variant = variantMap.get(item.variantId)!
        price = variant.price
        productVariantId = item.variantId
        printfulVariantId = variant.printfulVariantId
      } else {
        // Regular product
        const product = productMap.get(item.productId)
        price = product?.price || 0
      }

      return {
        order_id: order.id,
        product_id: item.productId,
        service_id: null,
        product_variant_id: productVariantId,
        printful_variant_id: printfulVariantId,
        quantity: item.quantity,
        price_at_purchase: price,
      }
    })

    // Create order items for services
    const serviceOrderItems = serviceItems.map((item: any) => {
      const service = serviceMap.get(item.serviceId)
      const price = service?.isQuoteBased ? 0 : (service?.price || 0)

      return {
        order_id: order.id,
        product_id: null,
        service_id: item.serviceId,
        product_variant_id: null,
        printful_variant_id: null,
        quantity: item.quantity,
        price_at_purchase: price,
      }
    })

    // Insert all order items
    const allOrderItems = [...productOrderItems, ...serviceOrderItems]
    
    if (allOrderItems.length > 0) {
      const { error: itemsError } = await supabaseAdmin
        .from('order_items')
        .insert(allOrderItems)

      if (itemsError) throw itemsError
    }

    // Save shipping address to user profile for future orders (prefill at checkout)
    if (shippingAddress && user?.id) {
      await supabaseAdmin
        .from('user_profiles')
        .update({
          shipping_address: shippingAddress,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id)
    }

    return NextResponse.json({
      success: true,
      order: { id: order.id, status: order.status },
      hasQuoteBasedItems,
    })
  } catch {
    console.error('Error processing checkout')
    return NextResponse.json(
      { error: 'Failed to process checkout' },
      { status: 500 }
    )
  }
}
