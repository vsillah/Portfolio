'use client'

import { useState, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { ArrowLeft, CheckCircle2, HelpCircle, LogIn, Lock, PackageCheck, ShieldCheck } from 'lucide-react'
import Link from 'next/link'
import { useAuth } from '@/components/AuthProvider'
import { getCart, clearCart, saveCart, updateCartItemQuantity, updateServiceQuantity, removeFromCart, removeServiceFromCart, isServiceItem, type CartItem } from '@/lib/cart'
import DiscountCodeForm from '@/components/checkout/DiscountCodeForm'
import ManualShippingVerification from '@/components/checkout/ManualShippingVerification'
import AddressAutocomplete from '@/components/checkout/AddressAutocomplete'
import CampaignEnrollmentBanner from '@/components/checkout/CampaignEnrollmentBanner'
import InstallmentOption from '@/components/checkout/InstallmentOption'
import OrderSummary, { type ProductVariant } from '@/components/checkout/OrderSummary'
import { useCampaignEligibility } from '@/hooks/useCampaignEligibility'
import ExitIntentPopup from '@/components/ExitIntentPopup'
import ScrollOffer from '@/components/ScrollOffer'
import TimeBasedPopup from '@/components/TimeBasedPopup'
import { getCurrentSession } from '@/lib/auth'
import ThemeToggle from '@/components/ThemeToggle'

interface Product {
  id: number
  title: string
  description: string | null
  type: string
  price: number | null
  image_url: string | null
  is_print_on_demand?: boolean
}

interface Service {
  id: string
  title: string
  description: string | null
  service_type: string
  delivery_method: string
  duration_description: string | null
  price: number | null
  is_quote_based: boolean
  image_url: string | null
}

interface DiscountCode {
  id: number
  code: string
  discount_type: 'percentage' | 'fixed'
  discount_value: number
  applicable_product_ids: number[] | null
}

/** Shipping address for merchandise (physical) orders */
interface ShippingAddressForm {
  address1: string
  address2: string
  city: string
  state_code: string
  zip: string
  country_code: string
  phone?: string
}

const emptyShipping: ShippingAddressForm = {
  address1: '',
  address2: '',
  city: '',
  state_code: '',
  zip: '',
  country_code: 'US',
}

export default function CheckoutPage() {
  const { user, session: authSession, loading: authLoading } = useAuth()
  const router = useRouter()
  const { campaigns, loaded: campaignsLoaded } = useCampaignEligibility()
  const firstCampaign = campaignsLoaded && campaigns.length > 0 ? campaigns[0] : null
  const [step, setStep] = useState<'contact' | 'review' | 'payment' | 'complete'>('contact')
  const [cartItems, setCartItems] = useState<CartItem[]>([])
  const [products, setProducts] = useState<Record<number, Product>>({})
  const [services, setServices] = useState<Record<string, Service>>({})
  const [variants, setVariants] = useState<Record<number, ProductVariant[]>>({})
  const [loading, setLoading] = useState(true)
  const [appliedDiscountCode, setAppliedDiscountCode] = useState<string | null>(null)
  const [discountAmount, setDiscountAmount] = useState(0)
  const [discountCodeData, setDiscountCodeData] = useState<DiscountCode | null>(null)
  const [shippingAddress, setShippingAddress] = useState<ShippingAddressForm>(emptyShipping)
  const [shippingCost, setShippingCost] = useState(0)
  const [shippingQuote, setShippingQuote] = useState<{ id: string; expiresAt: string; key: string } | null>(null)
  const [shippingLoading, setShippingLoading] = useState(false)
  const [shippingRetry, setShippingRetry] = useState(0)
  const [addressSuggestLoading, setAddressSuggestLoading] = useState(false)
  const [addressValidateLoading, setAddressValidateLoading] = useState(false)
  const [addressValidateResult, setAddressValidateResult] = useState<{
    valid: true
    standardized: ShippingAddressForm
  } | { valid: false; message: string } | null>(null)
  const [acceptedAddress, setAcceptedAddress] = useState<string | null>(null)
  const [manualReviewBusy, setManualReviewBusy] = useState(false)
  const [manualReviewMessage, setManualReviewMessage] = useState<string | null>(null)
  const [storePaymentMode, setStorePaymentMode] = useState<'full' | 'installments'>('full')
  const [storeNumInstallments, setStoreNumInstallments] = useState(3)

  const loadCart = useCallback(async () => {
    const cart = getCart()
    
    if (cart.length === 0) {
      router.push('/store')
      return
    }

    setCartItems(cart)

    // Fetch product details
    try {
      const response = await fetch('/api/products?active=true')
      if (response.ok) {
        const allProducts: Product[] = await response.json()
        
        const productMap: Record<number, Product> = {}
        const merchandiseProductIds: number[] = []
        const orphanedItems: CartItem[] = []
        
        cart.forEach(item => {
          if (item.itemType === 'product' && item.productId) {
            const product = allProducts.find(p => p.id === item.productId)
            if (product) {
              productMap[product.id] = product
              // Track merchandise products that need variant fetching
              if (product.is_print_on_demand) {
                merchandiseProductIds.push(product.id)
              }
            } else {
              orphanedItems.push(item)
            }
          }
        })
        
        // Clean orphaned items from cart
        if (orphanedItems.length > 0) {
          const cleanedCart = cart.filter(item => 
            item.itemType === 'service' || 
            (item.itemType === 'product' && item.productId && productMap[item.productId])
          )
          saveCart(cleanedCart)
          setCartItems(cleanedCart)
          
          // Redirect if cart is now empty
          if (cleanedCart.length === 0) {
            router.push('/store')
            return
          }
        }
        
        setProducts(productMap)

        // Fetch variants for merchandise products
        if (merchandiseProductIds.length > 0) {
          const variantMap: Record<number, ProductVariant[]> = {}
          await Promise.all(
            merchandiseProductIds.map(async (productId) => {
              try {
                const variantResponse = await fetch(`/api/products/${productId}`)
                if (variantResponse.ok) {
                  const data = await variantResponse.json()
                  if (data.variants && data.variants.length > 0) {
                    variantMap[productId] = data.variants
                  }
                }
              } catch (error) {
                console.error(`Failed to fetch variants for product ${productId}:`, error)
              }
            })
          )
          setVariants(variantMap)
        }
      }

      // Fetch services when cart has service items
      const serviceIds = cart.filter(isServiceItem).map(item => item.serviceId)
      if (serviceIds.length > 0) {
        const servicesResponse = await fetch('/api/services?active=true')
        if (servicesResponse.ok) {
          const allServices: Service[] = await servicesResponse.json()
          const serviceMap: Record<string, Service> = {}
          allServices.forEach(service => {
            if (serviceIds.includes(service.id)) {
              serviceMap[service.id] = service
            }
          })
          setServices(serviceMap)
        }
      }
    } catch (error) {
      console.error('Failed to fetch cart items:', error)
    } finally {
      setLoading(false)
    }
  }, [router])

  useEffect(() => {
    loadCart()
  }, [loadCart])

  // Logged-in users start at review step
  useEffect(() => {
    if (user && step === 'contact') {
      setStep('review')
    }
  }, [user, step])

  const getItemPrice = (item: CartItem): number | null => {
    if (item.recommendationId && Number.isFinite(item.reviewedPrice)) return item.reviewedPrice!
    if (isServiceItem(item)) {
      const service = services[item.serviceId]
      if (!service || service.is_quote_based) return null
      return service.price
    }
    if (item.productId === undefined) return null
    const product = products[item.productId]
    if (!product) return null

    // For merchandise with variants, use variant price
    if (item.variantId && variants[item.productId]) {
      const variant = variants[item.productId].find(v => v.id === item.variantId)
      if (variant) return variant.price
    }

    return product.price
  }

  const hasQuoteBasedItems = cartItems.some(item => {
    if (isServiceItem(item)) {
      const service = services[item.serviceId]
      return service?.is_quote_based ?? false
    }
    return false
  })
  const hasReviewedItems = cartItems.some(item => Boolean(item.recommendationId))

  useEffect(() => {
    if (!hasReviewedItems) return
    setAppliedDiscountCode(null)
    setDiscountAmount(0)
    setDiscountCodeData(null)
  }, [hasReviewedItems])

  const calculateSubtotal = () => {
    return cartItems.reduce((total, item) => {
      const price = getItemPrice(item)
      if (price !== null) {
        return total + (price * item.quantity)
      }
      return total
    }, 0)
  }

  const calculateFinalTotal = () => {
    const subtotal = calculateSubtotal()
    return Math.max(0, subtotal - discountAmount)
  }

  const hasMerchandise = cartItems.some(
    (item) => item.itemType === 'product' && item.variantId != null
  )
  const effectiveFinalTotal = calculateFinalTotal() + (hasMerchandise ? shippingCost : 0)

  // Prefill shipping address from user profile when cart has merchandise (only when form is still empty)
  useEffect(() => {
    if (!user || !hasMerchandise || loading || !authSession?.access_token) return
    if (shippingAddress.address1) return // user may have already entered data
    let cancelled = false
    fetch('/api/user/profile', {
      headers: { Authorization: `Bearer ${authSession.access_token}` },
    })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled || !data?.profile?.shipping_address) return
        const sa = data.profile.shipping_address as Record<string, string | undefined>
        setShippingAddress({
          address1: sa.address1 ?? '',
          address2: sa.address2 ?? '',
          city: sa.city ?? '',
          state_code: sa.state_code ?? '',
          zip: sa.zip ?? '',
          country_code: sa.country_code ?? 'US',
          phone: sa.phone ?? '',
        })
      })
      .catch(() => {})
    return () => { cancelled = true }
    // Intentionally omit shippingAddress.address1: we only prefill when empty and must not re-run when user types
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, hasMerchandise, loading, authSession?.access_token])

  // Suggest city/state when user enters 5-digit ZIP (US only); only fill when city or state is empty
  useEffect(() => {
    if (shippingAddress.country_code !== 'US') return
    const zip5 = shippingAddress.zip.replace(/\D/g, '').slice(0, 5)
    if (zip5.length !== 5) return
    if (shippingAddress.city.trim() && shippingAddress.state_code.trim()) return
    const timer = setTimeout(() => {
      setAddressSuggestLoading(true)
      fetch(`/api/address/suggest?zip=${encodeURIComponent(zip5)}`)
        .then((r) => r.json())
        .then((data) => {
          if (data.city != null || data.state != null) {
            setShippingAddress((prev) => ({
              ...prev,
              city: prev.city.trim() ? prev.city : (data.city ?? ''),
              state_code: prev.state_code.trim() ? prev.state_code : (data.state ?? ''),
            }))
          }
        })
        .catch(() => {})
        .finally(() => setAddressSuggestLoading(false))
    }, 500)
    return () => clearTimeout(timer)
  }, [shippingAddress.zip, shippingAddress.country_code, shippingAddress.city, shippingAddress.state_code])

  const isShippingAddressComplete = useCallback(() => {
    if (!hasMerchandise) return true
    const a = shippingAddress
    return Boolean(
      a.address1?.trim() &&
        a.city?.trim() &&
        a.state_code?.trim() &&
        a.zip?.trim() &&
        a.country_code?.trim()
    )
  }, [hasMerchandise, shippingAddress])

  const shippingQuoteKey = JSON.stringify({ items: cartItems, address: shippingAddress })
  const addressAccepted = acceptedAddress === JSON.stringify(shippingAddress)
  const currentShippingQuote = !!shippingQuote && shippingQuote.key === shippingQuoteKey &&
    Date.parse(shippingQuote.expiresAt) > Date.now()
  const merchandisePaymentBlocked = hasMerchandise && (!addressAccepted || !currentShippingQuote)
  const quotePaymentBlocked = hasMerchandise && addressAccepted && !currentShippingQuote

  useEffect(() => {
    if (!shippingQuote) return
    const expiresAt = Date.parse(shippingQuote.expiresAt)
    const timer = window.setTimeout(() => {
      setShippingQuote((current) => current === shippingQuote ? null : current)
    }, Math.max(0, expiresAt - Date.now() + 1))
    return () => window.clearTimeout(timer)
  }, [shippingQuote])

  // Fetch shipping cost when address is complete (merchandise only)
  useEffect(() => {
    setShippingQuote(null)
    if (!hasMerchandise || !isShippingAddressComplete() || !authSession?.access_token) {
      setShippingCost(0)
      return
    }
    let cancelled = false
    const key = shippingQuoteKey
    const timer = setTimeout(async () => {
      setShippingLoading(true)
      try {
        const items = cartItems
        const recipient = {
          address1: shippingAddress.address1.trim(),
          address2: shippingAddress.address2?.trim() || undefined,
          city: shippingAddress.city.trim(),
          state_code: shippingAddress.state_code.trim(),
          zip: shippingAddress.zip.trim(),
          country_code: shippingAddress.country_code.trim(),
        }
        const res = await fetch('/api/checkout/shipping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authSession.access_token}` },
          body: JSON.stringify({ items, recipient }),
        })
        if (res.ok && !cancelled) {
          const data = await res.json()
          setShippingCost(data.shipping_cost ?? 0)
          setShippingQuote(data.quote_id && data.expires_at ? { id: data.quote_id, expiresAt: data.expires_at, key } : null)
        } else {
          if (!cancelled) setShippingCost(0)
        }
      } catch {
        if (!cancelled) setShippingCost(0)
      } finally {
        if (!cancelled) setShippingLoading(false)
      }
    }, 600)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [
    hasMerchandise,
    isShippingAddressComplete,
    shippingAddress.address1,
    shippingAddress.address2,
    shippingAddress.city,
    shippingAddress.state_code,
    shippingAddress.zip,
    shippingAddress.country_code,
    cartItems,
    authSession?.access_token,
    shippingQuoteKey,
    shippingRetry,
  ])

  // Cart management handlers
  const handleQuantityChange = (productId: number, quantity: number, variantId?: number) => {
    const updated = updateCartItemQuantity(productId, quantity, variantId)
    setCartItems(updated)
    
    // Redirect to store if cart is empty
    if (updated.length === 0) {
      router.push('/store')
    }
  }

  const handleRemoveItem = (productId: number, variantId?: number) => {
    const updated = removeFromCart(productId, variantId)
    setCartItems(updated)
    
    // Redirect to store if cart is empty
    if (updated.length === 0) {
      router.push('/store')
    }
  }

  const handleServiceQuantityChange = (serviceId: string, quantity: number) => {
    const updated = updateServiceQuantity(serviceId, quantity)
    setCartItems(updated)
    if (updated.length === 0) router.push('/store')
  }

  const handleRemoveService = (serviceId: string) => {
    const updated = removeServiceFromCart(serviceId)
    setCartItems(updated)
    if (updated.length === 0) router.push('/store')
  }

  const handleVariantChange = (
    productId: number,
    oldVariantId: number | undefined,
    newVariantId: number,
    printfulVariantId: number
  ) => {
    const cart = getCart()
    const updatedCart = cart.map(item => {
      if (item.productId === productId && item.variantId === oldVariantId) {
        return {
          ...item,
          variantId: newVariantId,
          printfulVariantId: printfulVariantId,
        }
      }
      return item
    })
    saveCart(updatedCart)
    setCartItems(updatedCart)
  }

  const handleDiscountApply = async (code: string) => {
    try {
      const session = await getCurrentSession()
      const response = await fetch('/api/discount-codes/validate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session && { Authorization: `Bearer ${session.access_token}` }),
        },
        body: JSON.stringify({
          code,
          productIds: cartItems.map(item => item.productId),
        }),
      })

      if (!response.ok) {
        const error = await response.json()
        return { success: false, error: error.error || 'Invalid discount code' }
      }

      const data = await response.json()
      setAppliedDiscountCode(code)
      setDiscountCodeData(data.discountCode)

      // Calculate discount amount
      const subtotal = calculateSubtotal()
      let discount = 0

      if (data.discountCode.discount_type === 'percentage') {
        discount = subtotal * (data.discountCode.discount_value / 100)
      } else {
        discount = Math.min(data.discountCode.discount_value, subtotal)
      }

      setDiscountAmount(discount)
      return { success: true, discount }
    } catch (error) {
      return { success: false, error: 'Failed to validate discount code' }
    }
  }

  const handleDiscountRemove = () => {
    setAppliedDiscountCode(null)
    setDiscountAmount(0)
    setDiscountCodeData(null)
  }

  const handleValidateAddress = async () => {
    if (shippingAddress.country_code !== 'US') return
    setAcceptedAddress(null)
    setAddressValidateResult(null)
    setAddressValidateLoading(true)
    try {
      const res = await fetch('/api/address/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          address1: shippingAddress.address1.trim(),
          address2: shippingAddress.address2?.trim() || undefined,
          city: shippingAddress.city.trim(),
          state_code: shippingAddress.state_code.trim(),
          zip: shippingAddress.zip.trim(),
          country_code: shippingAddress.country_code,
        }),
      })
      const data = await res.json()
      if (data.valid && data.standardized) {
        setAddressValidateResult({
          valid: true,
          standardized: {
            address1: data.standardized.address1 ?? '',
            address2: data.standardized.address2 ?? '',
            city: data.standardized.city ?? '',
            state_code: data.standardized.state_code ?? '',
            zip: data.standardized.zip ?? '',
            country_code: 'US',
          },
        })
      } else {
        setAddressValidateResult({ valid: false, message: res.status === 503
          ? 'Address verification is unavailable. Payment is paused. Please try again later or contact support for manual verification.'
          : 'We could not verify this address. Review it and try again, or contact support for manual verification.' })
      }
    } catch {
      setAddressValidateResult({ valid: false, message: 'Address verification is unavailable. Payment is paused. Please try again later or contact support for manual verification.' })
    } finally {
      setAddressValidateLoading(false)
    }
  }

  const handleUseValidatedAddress = () => {
    if (addressValidateResult?.valid && addressValidateResult.standardized) {
      setShippingAddress(addressValidateResult.standardized)
      setAcceptedAddress(JSON.stringify(addressValidateResult.standardized))
      setAddressValidateResult(null)
    }
  }

  const handleManualReview = async (action: 'request' | 'status') => {
    setManualReviewBusy(true)
    setManualReviewMessage(null)
    try {
      const session = authSession ?? await getCurrentSession()
      if (!session?.access_token) {
        router.push('/auth/login?redirect=/checkout')
        return
      }
      const response = await fetch(`/api/address/manual-review${action === 'status' ? '/status' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ shippingAddress, cartItems }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Manual review is unavailable')
      if (result.approved || result.status === 'approved') {
        setAcceptedAddress(JSON.stringify(shippingAddress))
        setManualReviewMessage('Manual verification is approved for this address and cart. You can continue checkout.')
      } else if (action === 'status' && result.reviewStatus === 'renewal_required') {
        setAcceptedAddress(null)
        setManualReviewMessage('The prior qualification is no longer current. Request a new manual review before checkout. Payment remains paused.')
      } else if (action === 'status') {
        setAcceptedAddress(null)
        setManualReviewMessage('Review is still pending. Payment remains paused.')
      } else {
        setAcceptedAddress(null)
        setManualReviewMessage('Review requested. Check approval here before checkout. Payment remains paused.')
      }
    } catch {
      setManualReviewMessage('Manual review is unavailable. Payment remains paused. Please contact support.')
    } finally {
      setManualReviewBusy(false)
    }
  }

  const handleCheckout = async () => {
    try {
      const session = authSession ?? (await getCurrentSession())
      if (!session?.access_token) {
        router.push('/auth/login?redirect=/checkout')
        return
      }
      if (hasMerchandise && !isShippingAddressComplete()) {
        alert('Please enter your full shipping address so we can deliver your order.')
        return
      }
      if (hasMerchandise && acceptedAddress !== JSON.stringify(shippingAddress)) {
        setAddressValidateResult({ valid: false, message: 'Validate and accept your shipping address before payment. If verification is unavailable, contact support for manual verification.' })
        return
      }
      if (hasMerchandise && (!shippingQuote || shippingQuote.key !== shippingQuoteKey ||
          Date.parse(shippingQuote.expiresAt) <= Date.now())) {
        alert('Shipping quote has expired or changed. Recalculate shipping before checkout.')
        return
      }
      const subtotal = calculateSubtotal()
      const hasPaidItems = subtotal > 0 || hasQuoteBasedItems

      const orderData: Record<string, unknown> = {
        cartItems,
        discountCode: appliedDiscountCode,
        subtotal,
        discountAmount,
        finalTotal: effectiveFinalTotal,
        hasQuoteBasedItems,
      }
      if (hasReviewedItems) {
        const cartFingerprint = JSON.stringify({ cartItems, shippingAddress: hasMerchandise ? shippingAddress : null })
        const stored = JSON.parse(localStorage.getItem('accelerated_checkout_key') || 'null') as { fingerprint?: string; key?: string } | null
        const checkoutKey = stored?.fingerprint === cartFingerprint && stored.key
          ? stored.key : window.crypto.randomUUID()
        localStorage.setItem('accelerated_checkout_key', JSON.stringify({ fingerprint: cartFingerprint, key: checkoutKey }))
        orderData.checkoutKey = checkoutKey
      }
      if (hasMerchandise) {
        orderData.shippingAddress = {
          address1: shippingAddress.address1.trim(),
          address2: shippingAddress.address2?.trim() || undefined,
          city: shippingAddress.city.trim(),
          state_code: shippingAddress.state_code.trim(),
          zip: shippingAddress.zip.trim(),
          country_code: shippingAddress.country_code.trim(),
          phone: shippingAddress.phone?.trim() || undefined,
        }
        orderData.shippingCost = shippingCost
        orderData.shippingQuoteId = shippingQuote?.id
        orderData.tax = 0
      }

      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify(orderData),
      })

      if (!response.ok) {
        const error = await response.json()
        if (response.status === 401) {
          router.push('/auth/login?redirect=/checkout')
          router.refresh()
          return
        }
        alert(error.error || 'Failed to process checkout')
        return
      }

      const { order } = await response.json()
      if (hasReviewedItems) localStorage.removeItem('accelerated_checkout_key')

      // Clear cart
      clearCart()

      if (hasPaidItems && storePaymentMode === 'installments' && !hasReviewedItems) {
        const userEmail = user?.email || ''
        const installmentRes = await fetch('/api/installments/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: order.id,
            clientEmail: userEmail,
            baseAmount: effectiveFinalTotal,
            numInstallments: storeNumInstallments,
            productName: 'Store Order',
            successUrl: `${window.location.origin}/purchases?orderId=${order.id}`,
            cancelUrl: `${window.location.origin}/checkout`,
          }),
        })

        if (installmentRes.ok) {
          const installmentData = await installmentRes.json()
          if (installmentData.checkoutUrl) {
            window.location.href = installmentData.checkoutUrl
            return
          }
        }
        router.push(`/checkout/payment?orderId=${order.id}`)
      } else if (hasReviewedItems ? order.status === 'pending' : hasPaidItems) {
        router.push(`/checkout/payment?orderId=${order.id}`)
      } else {
        router.push(`/purchases?orderId=${order.id}`)
      }
    } catch (error) {
      console.error('Checkout error:', error)
      alert('Failed to process checkout')
    }
  }

  // Wait for both cart and auth to be ready before showing sign-in gate or checkout
  if (loading || authLoading) {
    return (
      <div className="dark agent-ops-page flex min-h-screen items-center justify-center text-foreground">
        <div className="agent-ops-card rounded-lg border px-6 py-4 text-muted-foreground">Loading checkout...</div>
      </div>
    )
  }

  // Require sign-in so we can deliver orders and follow up / upsell
  if (!user) {
    return (
      <div className="dark agent-ops-page min-h-screen px-4 pb-12 pt-24 text-foreground">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <button
              onClick={() => router.push('/store')}
              className="agent-ops-button-muted"
            >
              <ArrowLeft size={20} />
              Back to Store
            </button>
          </div>
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="agent-ops-command-card max-w-xl rounded-xl border p-6 sm:p-8"
          >
            <div className="mb-4 flex items-center gap-3">
              <Lock className="flex-shrink-0 text-radiant-gold" size={28} />
              <div>
                <p className="agent-ops-eyebrow">Secure checkout</p>
                <h2 className="mt-2 text-2xl font-bold">Sign in to continue</h2>
              </div>
            </div>
            <p className="text-muted-foreground mb-6">
              We require an account so we can deliver your order and follow up with you. Sign in or create an account to continue.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/auth/login?redirect=/checkout"
                className="agent-ops-button-primary px-6 py-3"
              >
                <LogIn size={20} />
                Sign in
              </Link>
              <Link
                href="/auth/signup?redirect=/checkout"
                className="agent-ops-button-muted px-6 py-3"
              >
                Create account
              </Link>
            </div>
          </motion.div>
        </div>
      </div>
    )
  }

  const subtotal = calculateSubtotal()
  const hasPaidItems = subtotal > 0 || hasQuoteBasedItems

  return (
    <div className="dark agent-ops-page min-h-screen px-4 pb-12 pt-24 text-foreground">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="agent-ops-surface-header mb-6 rounded-xl border p-5 sm:p-6"
        >
          <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <button
              onClick={() => router.push('/store')}
              className="agent-ops-button-muted w-fit"
            >
              <ArrowLeft size={20} />
              Back to Store
            </button>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Link href="/help" className="text-muted-foreground hover:text-foreground transition-colors" aria-label="Help">
                <HelpCircle size={20} />
              </Link>
            </div>
          </div>
          <p className="agent-ops-eyebrow">AmaduTown, LLC checkout</p>
          <div className="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div>
              <h1 className="text-3xl font-bold sm:text-4xl">Review order and payment path</h1>
              <p className="mt-2 max-w-3xl text-muted-foreground">
                Confirm delivery details, apply any discount, and choose how this purchase should be paid.
              </p>
            </div>
            <div className="grid gap-2 text-sm sm:grid-cols-3 lg:min-w-[24rem]">
              <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-3 py-2">
                <div className="flex items-center gap-2 text-radiant-gold">
                  <CheckCircle2 size={14} />
                  <span className="font-semibold">Cart ready</span>
                </div>
                <p className="mt-1 text-muted-foreground">{cartItems.length} item{cartItems.length === 1 ? '' : 's'}</p>
              </div>
              <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-3 py-2">
                <div className="flex items-center gap-2 text-radiant-gold">
                  <ShieldCheck size={14} />
                  <span className="font-semibold">Account</span>
                </div>
                <p className="mt-1 text-muted-foreground">Signed in</p>
              </div>
              <div className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 px-3 py-2">
                <div className="flex items-center gap-2 text-radiant-gold">
                  <PackageCheck size={14} />
                  <span className="font-semibold">Delivery</span>
                </div>
                <p className="mt-1 text-muted-foreground">{hasMerchandise ? 'Address required' : 'Digital/service'}</p>
              </div>
            </div>
          </div>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Content */}
          <div className="lg:col-span-2 space-y-6">
            {/* Review Step (user is always set here) */}
            {step === 'review' && (
              <motion.div
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                className="space-y-6"
              >
                {/* Campaign Enrollment Banner (uses shared hook to avoid duplicate fetch with OrderSummary) */}
                <CampaignEnrollmentBanner
                  campaign={firstCampaign ? { name: firstCampaign.name, slug: firstCampaign.slug, campaign_type: firstCampaign.campaign_type, enrollment_deadline: firstCampaign.enrollment_deadline } : null}
                />

                {hasMerchandise && (
                  <div className="agent-ops-card rounded-xl border p-5 sm:p-6">
                    <p className="agent-ops-eyebrow mb-2">Delivery</p>
                    <h2 className="text-xl font-bold mb-3">Shipping address</h2>
                    <p className="text-muted-foreground text-sm mb-4">
                      Required for physical products. We’ll deliver your order to this address.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="md:col-span-2">
                        <label className="block text-sm font-medium text-foreground/90 mb-1">Street address</label>
                        <AddressAutocomplete
                          value={shippingAddress.address1}
                          onChange={(v) => { setAcceptedAddress(null); setShippingAddress((a) => ({ ...a, address1: v })) }}
                          onPlaceSelect={(addr) => {
                            const country = ['US', 'CA', 'GB'].includes(addr.country_code) ? addr.country_code : 'OTHER'
                            setShippingAddress((prev) => ({
                              ...prev,
                              address1: addr.address1,
                              address2: addr.address2 || prev.address2,
                              city: addr.city,
                              state_code: addr.state_code,
                              zip: addr.zip,
                              country_code: country,
                            }))
                            setAddressValidateResult(null)
                            setAcceptedAddress(null)
                          }}
                          placeholder="Start typing your address…"
                          className="w-full rounded-lg border border-silicon-slate/70 bg-silicon-slate/25 px-4 py-2 text-foreground placeholder:text-muted-foreground/90 outline-none transition-colors focus:border-radiant-gold/70"
                          countryRestriction={['US', 'CA', 'GB'].includes(shippingAddress.country_code) ? shippingAddress.country_code : undefined}
                        />
                      </div>
                      <div className="md:col-span-2">
                        <input
                          type="text"
                          value={shippingAddress.address2}
                          onChange={(e) => { setAcceptedAddress(null); setShippingAddress((a) => ({ ...a, address2: e.target.value })) }}
                          placeholder="Address line 2 (optional)"
                          className="w-full rounded-lg border border-silicon-slate/70 bg-silicon-slate/25 px-4 py-2 text-foreground placeholder:text-muted-foreground/90 outline-none transition-colors focus:border-radiant-gold/70"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground/90 mb-1">City</label>
                        <input
                          type="text"
                          value={shippingAddress.city}
                          onChange={(e) => { setAcceptedAddress(null); setShippingAddress((a) => ({ ...a, city: e.target.value })) }}
                          placeholder="City"
                          className="w-full rounded-lg border border-silicon-slate/70 bg-silicon-slate/25 px-4 py-2 text-foreground placeholder:text-muted-foreground/90 outline-none transition-colors focus:border-radiant-gold/70"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground/90 mb-1">State / Province</label>
                        <input
                          type="text"
                          value={shippingAddress.state_code}
                          onChange={(e) => { setAcceptedAddress(null); setShippingAddress((a) => ({ ...a, state_code: e.target.value })) }}
                          placeholder="e.g. CA"
                          className="w-full rounded-lg border border-silicon-slate/70 bg-silicon-slate/25 px-4 py-2 text-foreground placeholder:text-muted-foreground/90 outline-none transition-colors focus:border-radiant-gold/70"
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground/90 mb-1">ZIP / Postal code</label>
                        <input
                          type="text"
                          value={shippingAddress.zip}
                          onChange={(e) => { setAcceptedAddress(null); setShippingAddress((a) => ({ ...a, zip: e.target.value })) }}
                          placeholder="ZIP code"
                          className="w-full rounded-lg border border-silicon-slate/70 bg-silicon-slate/25 px-4 py-2 text-foreground placeholder:text-muted-foreground/90 outline-none transition-colors focus:border-radiant-gold/70"
                        />
                        {shippingAddress.country_code === 'US' && (
                          <p className="text-xs text-muted-foreground/90 mt-1">City & state suggested when you enter a 5-digit ZIP.</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground/90 mb-1">Country</label>
                        <select
                          value={shippingAddress.country_code}
                          onChange={(e) => {
                            setShippingAddress((a) => ({ ...a, country_code: e.target.value }))
                            setAddressValidateResult(null)
                            setAcceptedAddress(null)
                          }}
                          className="w-full rounded-lg border border-silicon-slate/70 bg-silicon-slate/25 px-4 py-2 text-foreground outline-none transition-colors focus:border-radiant-gold/70"
                        >
                          <option value="US">United States</option>
                          <option value="CA">Canada</option>
                          <option value="GB">United Kingdom</option>
                          <option value="OTHER">Other</option>
                        </select>
                      </div>
                    </div>
                    {shippingAddress.country_code === 'US' && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleValidateAddress}
                          disabled={addressValidateLoading || !isShippingAddressComplete()}
                          className="agent-ops-button-secondary text-sm disabled:pointer-events-none disabled:opacity-50"
                        >
                          {addressValidateLoading ? 'Validating…' : 'Validate with USPS'}
                        </button>
                        <button type="button" onClick={() => handleManualReview('request')}
                          disabled={manualReviewBusy || !isShippingAddressComplete()}
                          className="agent-ops-button-secondary text-sm disabled:pointer-events-none disabled:opacity-50">
                          Request manual review
                        </button>
                        <button type="button" onClick={() => handleManualReview('status')}
                          disabled={manualReviewBusy || !isShippingAddressComplete()}
                          className="agent-ops-button-secondary text-sm disabled:pointer-events-none disabled:opacity-50">
                          Check approval
                        </button>
                        {addressSuggestLoading && (
                          <span className="text-xs text-muted-foreground">Suggesting city & state…</span>
                        )}
                      </div>
                    )}
                    {manualReviewMessage && <p role="status" className="mt-2 text-sm text-foreground/90">{manualReviewMessage}</p>}
                    {addressValidateResult && (
                      <div className={`mt-3 p-3 rounded-lg border ${addressValidateResult.valid ? 'border-green-500/50 bg-green-500/10' : 'border-amber-500/50 bg-amber-500/10'}`}>
                        {addressValidateResult.valid ? (
                          <div>
                            <p className="text-sm text-foreground/90 mb-2">USPS standardized address:</p>
                            <p className="text-sm text-muted-foreground font-mono mb-2">
                              {addressValidateResult.standardized.address1}
                              {addressValidateResult.standardized.address2 ? `, ${addressValidateResult.standardized.address2}` : ''}
                              <br />
                              {addressValidateResult.standardized.city}, {addressValidateResult.standardized.state_code} {addressValidateResult.standardized.zip}
                            </p>
                            <button
                              type="button"
                              onClick={handleUseValidatedAddress}
                              className="agent-ops-button-primary text-sm"
                            >
                              Use this address
                            </button>
                          </div>
                        ) : (
                          <p className="text-sm text-amber-200/90">{addressValidateResult.message}</p>
                        )}
                      </div>
                    )}
                    {acceptedAddress === JSON.stringify(shippingAddress) && (
                      <p role="status" className="mt-3 text-sm text-green-300">Address reviewed and accepted. We will verify it again before payment.</p>
                    )}
                    {shippingLoading && (
                      <p className="text-sm text-muted-foreground mt-2">Calculating shipping…</p>
                    )}
                    {!shippingLoading && hasMerchandise && isShippingAddressComplete() && shippingCost > 0 && (
                      <p className="text-sm text-muted-foreground mt-2">Shipping: ${shippingCost.toFixed(2)}</p>
                    )}
                  </div>
                )}

                {/* Discount Code */}
                {!hasReviewedItems ? <div className="agent-ops-card rounded-xl border p-5 sm:p-6">
                  <p className="agent-ops-eyebrow mb-2">Adjustment</p>
                  <h2 className="text-xl font-bold mb-4">Discount code</h2>
                  <DiscountCodeForm
                    onApply={handleDiscountApply}
                    appliedCode={appliedDiscountCode}
                    discountAmount={discountAmount}
                    onRemove={handleDiscountRemove}
                  />
                </div> : <p className="text-sm text-muted-foreground">Reviewed offers use the approved price; discounts and installments are unavailable for this cart.</p>}

                {/* Payment Options */}
                {hasPaidItems && effectiveFinalTotal > 0 && !hasReviewedItems && !hasMerchandise && (
                  <div className="agent-ops-card rounded-xl border p-5 sm:p-6">
                    <p className="agent-ops-eyebrow mb-2">Payment path</p>
                    <h2 className="text-xl font-bold mb-4">Payment options</h2>
                    <InstallmentOption
                      baseAmount={effectiveFinalTotal}
                      defaultInstallments={3}
                      minInstallments={2}
                      maxInstallments={12}
                      selectedMode={storePaymentMode}
                      onSelect={(mode, count) => {
                        setStorePaymentMode(mode)
                        if (count) setStoreNumInstallments(count)
                      }}
                    />
                  </div>
                )}

                {/* Checkout Button */}
                <div className="agent-ops-command-card rounded-xl border p-5 sm:p-6"
                  style={quotePaymentBlocked ? { background: '#121e31' } : undefined}>
                  <button
                    onClick={handleCheckout}
                    disabled={merchandisePaymentBlocked}
                    aria-describedby={merchandisePaymentBlocked ? 'shipping-payment-gate' : undefined}
                    className={`${merchandisePaymentBlocked ? 'agent-ops-button-muted cursor-not-allowed opacity-70' : 'agent-ops-button-primary'} w-full px-6 py-4 text-base`}
                    style={quotePaymentBlocked ? { backgroundColor: '#334155', borderColor: '#94a3b8', color: '#f8fafc', opacity: 1 } : undefined}
                  >
                    {hasPaidItems ? (
                      <>
                        <Lock size={20} />
                        Proceed to Payment
                      </>
                    ) : (
                      'Complete Free Order'
                    )}
                  </button>
                  {hasMerchandise && !addressAccepted && (
                    <ManualShippingVerification />
                  )}
                  {hasMerchandise && addressAccepted && !currentShippingQuote && (
                    <div className="mt-3 space-y-2 text-sm">
                      <p id="shipping-payment-gate" role="status" className="text-amber-200">
                        {shippingLoading
                          ? 'Calculating a current shipping quote. Payment remains paused.'
                          : 'A current shipping quote is unavailable or expired. Payment remains paused until we can calculate one.'}
                      </p>
                      {!shippingLoading && <button type="button" className="agent-ops-button-secondary"
                        onClick={() => setShippingRetry((value) => value + 1)}>
                        Retry shipping quote
                      </button>}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </div>

          {/* Order Summary Sidebar */}
          <div className="lg:col-span-1">
            <OrderSummary
              cartItems={cartItems}
              products={products}
              services={services}
              variants={variants}
              subtotal={subtotal}
              discountAmount={discountAmount}
              finalTotal={effectiveFinalTotal}
              shippingCost={hasMerchandise ? shippingCost : undefined}
              hasQuoteBasedItems={hasQuoteBasedItems}
              editable={!hasReviewedItems}
              onQuantityChange={handleQuantityChange}
              onServiceQuantityChange={handleServiceQuantityChange}
              onRemoveItem={handleRemoveItem}
              onRemoveService={handleRemoveService}
              onVariantChange={handleVariantChange}
              activeCampaign={firstCampaign ? { name: firstCampaign.name, slug: firstCampaign.slug } : null}
            />
          </div>
        </div>

        {/* Exit Intent Components — only one popup per session; none for free-only carts */}
        {step === 'review' && (
          <>
            <ExitIntentPopup
              discountAmount={20}
              appliedDiscountCode={appliedDiscountCode}
              showDiscountPopups={subtotal > 0}
              onApplyDiscount={() => {
                handleDiscountApply('EXIT20').catch(console.error)
              }}
            />
            <ScrollOffer
              scrollThreshold={60}
              discountAmount={15}
              appliedDiscountCode={appliedDiscountCode}
              showDiscountPopups={subtotal > 0}
              onApplyDiscount={() => {
                handleDiscountApply('SCROLL15').catch(console.error)
              }}
            />
            <TimeBasedPopup
              delay={30000}
              discountAmount={10}
              appliedDiscountCode={appliedDiscountCode}
              showDiscountPopups={subtotal > 0}
              onApplyDiscount={() => {
                handleDiscountApply('TIME10').catch(console.error)
              }}
            />
          </>
        )}
      </div>
    </div>
  )
}
