'use client'

import { useState, useEffect } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { motion, AnimatePresence } from 'framer-motion'
import { DollarSign, Plus, Minus, Trash2, Edit2, X, Check, Clock, Users, Sparkles } from 'lucide-react'
import { formatCurrency } from '@/lib/pricing-model'

export interface ProductVariant {
  id: number
  product_id: number
  printful_variant_id: number
  size: string | null
  color: string
  color_code: string | null
  price: number
  is_available: boolean
  mockup_urls: string[]
}

interface Product {
  id: number
  title: string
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

interface CartItem {
  recommendationId?: string
  reviewedPrice?: number
  productId?: number
  serviceId?: string
  quantity: number
  variantId?: number
  printfulVariantId?: number
  itemType: 'product' | 'service'
}

interface OrderSummaryProps {
  cartItems: CartItem[]
  products: Record<number, Product>
  services?: Record<string, Service>
  variants?: Record<number, ProductVariant[]> // productId -> variants
  subtotal: number
  discountAmount: number
  finalTotal: number
  /** When present (e.g. merchandise), shown between discount and total */
  shippingCost?: number
  hasQuoteBasedItems?: boolean
  editable?: boolean
  onQuantityChange?: (productId: number, quantity: number, variantId?: number) => void
  onServiceQuantityChange?: (serviceId: string, quantity: number) => void
  onRemoveItem?: (productId: number, variantId?: number) => void
  onRemoveService?: (serviceId: string) => void
  onVariantChange?: (productId: number, oldVariantId: number | undefined, newVariantId: number, printfulVariantId: number) => void
  /** When provided, campaign note uses this instead of fetching /api/campaigns/active (avoids duplicate request) */
  activeCampaign?: { name: string; slug: string } | null
}

// Standard clothing size order from smallest to largest
const SIZE_ORDER: Record<string, number> = {
  'XS': 1, 'S': 2, 'M': 3, 'L': 4, 'XL': 5,
  '2XL': 6, 'XXL': 6, '3XL': 7, 'XXXL': 7, '4XL': 8, '5XL': 9,
}

const merchandiseCurrency = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const sortSizes = (sizes: string[]): string[] => {
  return sizes.sort((a, b) => {
    const orderA = SIZE_ORDER[a.toUpperCase()] ?? 100
    const orderB = SIZE_ORDER[b.toUpperCase()] ?? 100
    if (orderA !== 100 && orderB !== 100) return orderA - orderB
    if (orderA !== 100) return -1
    if (orderB !== 100) return 1
    return a.localeCompare(b)
  })
}

export default function OrderSummary({
  cartItems,
  products,
  services = {},
  variants = {},
  subtotal,
  discountAmount,
  finalTotal,
  shippingCost,
  hasQuoteBasedItems = false,
  editable = false,
  onQuantityChange,
  onServiceQuantityChange,
  onRemoveItem,
  onRemoveService,
  onVariantChange,
  activeCampaign: activeCampaignProp,
}: OrderSummaryProps) {
  const hasPaidItems = subtotal > 0
  const [editingItem, setEditingItem] = useState<{ productId: number; variantId?: number } | null>(null)
  const [activeCampaignFetched, setActiveCampaignFetched] = useState<{ name: string; slug: string } | null>(null)

  useEffect(() => {
    if (activeCampaignProp !== undefined) return
    fetch('/api/campaigns/active')
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json) => {
        const campaigns = json.data || []
        if (campaigns.length > 0) {
          setActiveCampaignFetched({ name: campaigns[0].name, slug: campaigns[0].slug })
        }
      })
      .catch(() => {})
  }, [activeCampaignProp])

  const activeCampaign = activeCampaignProp !== undefined ? activeCampaignProp : activeCampaignFetched
  const formattedTotal = shippingCost === undefined
    ? formatCurrency(finalTotal)
    : merchandiseCurrency.format(finalTotal)

  const getItemPrice = (item: CartItem): number | null => {
    if (item.recommendationId && Number.isFinite(item.reviewedPrice)) return item.reviewedPrice!
    if (item.itemType === 'service' && item.serviceId) {
      const service = services[item.serviceId]
      if (!service || service.is_quote_based) return null
      return service.price
    }

    if (item.itemType === 'product' && item.productId) {
      const product = products[item.productId]
      if (!product) return null

      // For merchandise with variants, get variant price
      if (item.variantId && variants[item.productId]) {
        const variant = variants[item.productId].find(v => v.id === item.variantId)
        if (variant) return variant.price
      }

      return product.price
    }

    return null
  }

  const getItemVariant = (item: CartItem): ProductVariant | null => {
    if (!item.productId || !item.variantId || !variants[item.productId]) return null
    return variants[item.productId].find(v => v.id === item.variantId) || null
  }

  const getUniqueKey = (item: CartItem): string => {
    if (item.recommendationId) return `reviewed-${item.recommendationId}`
    if (item.itemType === 'service' && item.serviceId) {
      return `service-${item.serviceId}`
    }
    return `product-${item.productId}-${item.variantId || 'no-variant'}`
  }

  return (
    <div className="agent-ops-card rounded-xl border p-5 sm:p-6 lg:sticky lg:top-24">
      <p className="agent-ops-eyebrow mb-2">Order</p>
      <h2 className="text-xl font-bold mb-4">Order summary</h2>

      {/* Items */}
      <div className="mb-4 max-h-96 space-y-4 overflow-y-auto pr-1">
        {cartItems.map((item) => {
          // Render service item
          if (item.itemType === 'service' && item.serviceId) {
            const service = services[item.serviceId]
            if (!service) return null

            const price = item.recommendationId && Number.isFinite(item.reviewedPrice)
              ? item.reviewedPrice! : service.is_quote_based ? null : service.price

            return (
              <motion.div
                key={getUniqueKey(item)}
                layout
                className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 p-3"
              >
                <div className="flex items-start gap-3">
                  {/* Service Image */}
                  <div className="w-14 h-14 bg-gradient-to-br from-bronze/20 to-radiant-gold/20 rounded-lg flex-shrink-0 flex items-center justify-center overflow-hidden relative">
                    {service.image_url ? (
                      <Image
                        src={service.image_url}
                        alt={service.title}
                        fill
                        className="object-cover"
                        sizes="56px"
                      />
                    ) : (
                      <Users className="text-muted-foreground" size={20} />
                    )}
                  </div>

                  {/* Service Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-white font-medium text-sm line-clamp-1">{service.title}</p>
                      <span className="rounded border border-radiant-gold/35 bg-radiant-gold/10 px-1.5 py-0.5 text-[10px] text-radiant-gold">
                        Service
                      </span>
                    </div>
                    
                    {/* Duration info */}
                    {service.duration_description && (
                      <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                        <Clock size={10} />
                        {service.duration_description}
                      </p>
                    )}

                    {/* Price per item */}
                    <p className="text-xs text-muted-foreground mt-1">
                      {service.is_quote_based 
                        ? 'Contact for Pricing' 
                        : price !== null 
                          ? `${formatCurrency(price)} each` 
                          : 'Free'}
                    </p>

                    {/* Quantity and Actions */}
                    {editable ? (
                      <div className="flex items-center gap-2 mt-2">
                        {/* Quantity Controls */}
                        <div className="flex items-center gap-1 rounded border border-silicon-slate/70 bg-silicon-slate/30">
                          <button
                            onClick={() => onServiceQuantityChange?.(item.serviceId!, Math.max(1, item.quantity - 1))}
                            className="rounded-l p-1 transition-colors hover:bg-radiant-gold/20"
                            title="Decrease quantity"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="text-xs text-white w-6 text-center">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => onServiceQuantityChange?.(item.serviceId!, item.quantity + 1)}
                            className="rounded-r p-1 transition-colors hover:bg-radiant-gold/20"
                            title="Increase quantity"
                          >
                            <Plus size={12} />
                          </button>
                        </div>

                        {/* Delete Button */}
                        <button
                          onClick={() => onRemoveService?.(item.serviceId!)}
                          className="ml-auto rounded border border-silicon-slate/70 bg-silicon-slate/20 p-1.5 text-muted-foreground transition-colors hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300"
                          title="Remove item"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground mt-1">Qty: {item.quantity}</p>
                    )}
                  </div>

                  {/* Item Total */}
                  <div className="text-white font-semibold text-sm">
                    {service.is_quote_based
                      ? 'Quote'
                      : price !== null
                        ? formatCurrency(price * item.quantity)
                        : 'Free'}
                  </div>
                </div>
              </motion.div>
            )
          }

          // Render product item
          if (item.itemType === 'product' && item.productId) {
            const product = products[item.productId]
            if (!product) return null

            const price = getItemPrice(item)
            const variant = getItemVariant(item)
            const productVariants = variants[item.productId] || []
            const isEditing = editingItem?.productId === item.productId && editingItem?.variantId === item.variantId
            const hasVariants = productVariants.length > 0

            return (
              <motion.div
                key={getUniqueKey(item)}
                layout
                className="rounded-lg border border-silicon-slate/70 bg-silicon-slate/20 p-3"
              >
                <div className="flex items-start gap-3">
                  {/* Product Image */}
                  <div className="w-14 h-14 bg-gradient-to-br from-bronze/20 to-radiant-gold/20 rounded-lg flex-shrink-0 flex items-center justify-center overflow-hidden relative">
                    {product.image_url ? (
                      <Image
                        src={product.image_url}
                        alt={product.title}
                        fill
                        className="object-cover"
                        sizes="56px"
                      />
                    ) : (
                      <DollarSign className="text-muted-foreground" size={20} />
                    )}
                  </div>

                  {/* Product Info */}
                  <div className="flex-1 min-w-0">
                    <p className="text-white font-medium text-sm line-clamp-1">{product.title}</p>
                    
                    {/* Variant info */}
                    {variant && (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {variant.size && <span>{variant.size}</span>}
                        {variant.size && variant.color && <span> / </span>}
                        {variant.color && <span>{variant.color}</span>}
                      </p>
                    )}

                    {/* Price per item */}
                    <p className="text-xs text-muted-foreground mt-1">
                      {price !== null ? `${formatCurrency(price)} each` : 'Free'}
                    </p>

                    {/* Quantity and Actions */}
                    {editable ? (
                      <div className="flex items-center gap-2 mt-2">
                        {/* Quantity Controls */}
                        <div className="flex items-center gap-1 rounded border border-silicon-slate/70 bg-silicon-slate/30">
                          <button
                            onClick={() => onQuantityChange?.(item.productId!, Math.max(1, item.quantity - 1), item.variantId)}
                            className="rounded-l p-1 transition-colors hover:bg-radiant-gold/20"
                            title="Decrease quantity"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="text-xs text-white w-6 text-center">
                            {item.quantity}
                          </span>
                          <button
                            onClick={() => onQuantityChange?.(item.productId!, item.quantity + 1, item.variantId)}
                            className="rounded-r p-1 transition-colors hover:bg-radiant-gold/20"
                            title="Increase quantity"
                          >
                            <Plus size={12} />
                          </button>
                        </div>

                        {/* Edit Variant Button */}
                        {hasVariants && (
                          <button
                            onClick={() => setEditingItem(isEditing ? null : { productId: item.productId!, variantId: item.variantId })}
                            className={`p-1.5 rounded transition-colors ${
                              isEditing ? 'bg-radiant-gold text-imperial-navy' : 'border border-silicon-slate/70 bg-silicon-slate/20 text-foreground hover:bg-radiant-gold/20'
                            }`}
                            title="Edit size/color"
                          >
                            <Edit2 size={12} />
                          </button>
                        )}

                        {/* Delete Button */}
                        <button
                          onClick={() => onRemoveItem?.(item.productId!, item.variantId)}
                          className="ml-auto rounded border border-silicon-slate/70 bg-silicon-slate/20 p-1.5 text-muted-foreground transition-colors hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300"
                          title="Remove item"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground mt-1">Qty: {item.quantity}</p>
                    )}
                  </div>

                  {/* Item Total */}
                  <div className="text-white font-semibold text-sm">
                    {price !== null
                      ? formatCurrency(price * item.quantity)
                      : 'Free'}
                  </div>
                </div>

                {/* Variant Editor */}
                <AnimatePresence>
                  {isEditing && hasVariants && (
                    <VariantEditor
                      variants={productVariants}
                      currentVariantId={item.variantId}
                      onSelect={(newVariant) => {
                        onVariantChange?.(item.productId!, item.variantId, newVariant.id, newVariant.printful_variant_id)
                        setEditingItem(null)
                      }}
                      onClose={() => setEditingItem(null)}
                    />
                  )}
                </AnimatePresence>
              </motion.div>
            )
          }

          return null
        })}
      </div>

      {/* Totals */}
      <div className="space-y-2 border-t border-silicon-slate/70 pt-4">
        {hasQuoteBasedItems && (
          <div className="mb-2 rounded border border-yellow-500/35 bg-yellow-500/10 p-2 text-xs text-yellow-300">
            Some items require a custom quote
          </div>
        )}
        <div className="flex justify-between text-muted-foreground">
          <span>Subtotal</span>
          <span>{hasPaidItems ? formatCurrency(subtotal) : 'Free'}</span>
        </div>
        {discountAmount > 0 && (
          <motion.div
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            className="flex justify-between text-radiant-gold"
          >
            <span>Discount</span>
            <span>-{formatCurrency(discountAmount)}</span>
          </motion.div>
        )}
        {shippingCost !== undefined && shippingCost > 0 && (
          <div className="flex justify-between text-muted-foreground">
            <span>Shipping</span>
            <span>{merchandiseCurrency.format(shippingCost)}</span>
          </div>
        )}
        <div className="flex justify-between text-xl font-bold text-foreground pt-2 border-t border-silicon-slate">
          <span>Total</span>
          <span>
            {hasQuoteBasedItems 
              ? `${formattedTotal}+`
              : hasPaidItems 
                ? formattedTotal
                : 'Free'}
          </span>
        </div>
        {activeCampaign && (
          <Link
            href={`/campaigns/${activeCampaign.slug}`}
            className="mt-3 flex items-center gap-2 rounded border border-radiant-gold/35 bg-radiant-gold/10 p-2 text-xs text-radiant-gold transition-colors hover:bg-radiant-gold/15"
          >
            <Sparkles className="w-3.5 h-3.5 flex-shrink-0" />
            <span>Eligible for: <strong>{activeCampaign.name}</strong></span>
          </Link>
        )}
      </div>
    </div>
  )
}

// Inline Variant Editor Component
function VariantEditor({
  variants,
  currentVariantId,
  onSelect,
  onClose,
}: {
  variants: ProductVariant[]
  currentVariantId?: number
  onSelect: (variant: ProductVariant) => void
  onClose: () => void
}) {
  const [selectedSize, setSelectedSize] = useState<string | null>(() => {
    const current = variants.find(v => v.id === currentVariantId)
    return current?.size || null
  })
  const [selectedColor, setSelectedColor] = useState<string | null>(() => {
    const current = variants.find(v => v.id === currentVariantId)
    return current?.color || null
  })

  // Extract unique sizes and colors
  const allSizes = [...new Set(variants.filter(v => v.size).map(v => v.size!))]
  const allColors = [...new Set(variants.map(v => v.color))]
  const sortedSizes = sortSizes(allSizes)

  // Get available options based on selection
  const availableColorsForSize = selectedSize
    ? [...new Set(variants.filter(v => v.size === selectedSize && v.is_available).map(v => v.color))]
    : allColors

  const availableSizesForColor = selectedColor
    ? sortSizes([...new Set(variants.filter(v => v.color === selectedColor && v.is_available).map(v => v.size!).filter(Boolean))])
    : sortedSizes

  // Find matching variant
  const selectedVariant = variants.find(
    v => v.size === selectedSize && v.color === selectedColor && v.is_available
  )

  const handleSizeChange = (size: string) => {
    setSelectedSize(size)
    // Auto-select first available color for this size if current color is not available
    if (!availableColorsForSize.includes(selectedColor || '')) {
      const firstAvailableColor = variants.find(v => v.size === size && v.is_available)?.color
      if (firstAvailableColor) setSelectedColor(firstAvailableColor)
    }
  }

  const handleColorChange = (color: string) => {
    setSelectedColor(color)
    // Auto-select first available size for this color if current size is not available
    if (sortedSizes.length > 0 && !availableSizesForColor.includes(selectedSize || '')) {
      const firstAvailableSize = variants.find(v => v.color === color && v.is_available)?.size
      if (firstAvailableSize) setSelectedSize(firstAvailableSize)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      className="mt-3 border-t border-silicon-slate/70 pt-3"
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs font-medium text-muted-foreground">Edit Options</span>
        <button
          onClick={onClose}
          className="rounded border border-transparent p-1 transition-colors hover:border-silicon-slate/70 hover:bg-silicon-slate/25"
        >
          <X size={14} className="text-muted-foreground" />
        </button>
      </div>

      {/* Size Selection */}
      {sortedSizes.length > 0 && (
        <div className="mb-3">
          <label className="text-xs text-muted-foreground mb-1.5 block">Size</label>
          <div className="flex flex-wrap gap-1.5">
            {availableSizesForColor.map((size) => {
              const isSelected = selectedSize === size
              const isAvailable = variants.some(v => v.size === size && v.is_available)
              
              return (
                <button
                  key={size}
                  onClick={() => handleSizeChange(size)}
                  disabled={!isAvailable}
                  className={`px-2.5 py-1 text-xs rounded transition-all ${
                    isSelected
                      ? 'bg-radiant-gold text-imperial-navy'
                      : isAvailable
                      ? 'border border-silicon-slate/70 bg-silicon-slate/20 text-foreground hover:bg-radiant-gold/20'
                      : 'border border-silicon-slate/50 bg-silicon-slate/10 text-muted-foreground cursor-not-allowed'
                  }`}
                >
                  {size}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Color Selection */}
      {allColors.length > 0 && (
        <div className="mb-3">
          <label className="text-xs text-muted-foreground mb-1.5 block">Color</label>
          <div className="flex flex-wrap gap-1.5">
            {availableColorsForSize.map((color) => {
              const isSelected = selectedColor === color
              const isAvailable = variants.some(v => v.color === color && v.is_available)
              
              return (
                <button
                  key={color}
                  onClick={() => handleColorChange(color)}
                  disabled={!isAvailable}
                  className={`px-2.5 py-1 text-xs rounded transition-all ${
                    isSelected
                      ? 'bg-radiant-gold text-imperial-navy'
                      : isAvailable
                      ? 'border border-silicon-slate/70 bg-silicon-slate/20 text-foreground hover:bg-radiant-gold/20'
                      : 'border border-silicon-slate/50 bg-silicon-slate/10 text-muted-foreground cursor-not-allowed'
                  }`}
                >
                  {color}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Apply Button */}
      <button
        onClick={() => selectedVariant && onSelect(selectedVariant)}
        disabled={!selectedVariant || selectedVariant.id === currentVariantId}
        className={`w-full py-2 text-xs font-medium rounded transition-colors flex items-center justify-center gap-1.5 ${
          selectedVariant && selectedVariant.id !== currentVariantId
            ? 'btn-gold'
            : 'border border-silicon-slate/70 bg-silicon-slate/20 text-muted-foreground cursor-not-allowed'
        }`}
      >
        <Check size={14} />
        {selectedVariant && selectedVariant.id !== currentVariantId
          ? `Update to ${selectedVariant.size ? selectedVariant.size + ' / ' : ''}${selectedVariant.color} - ${formatCurrency(selectedVariant.price)}`
          : 'Select different options'}
      </button>
    </motion.div>
  )
}
