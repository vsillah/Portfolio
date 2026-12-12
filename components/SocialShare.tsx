'use client'

import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Twitter, Facebook, Linkedin, Share2, CheckCircle, Image as ImageIcon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { getCurrentSession } from '@/lib/auth'

interface SocialShareProps {
  orderId: number
  /** Single product title (used if productTitles not provided) */
  productTitle?: string
  /** All item names (products + services) for the prefill message */
  productTitles?: string[]
  /** Public product image URLs to preview and attach when Web Share supports files */
  productImages?: string[]
  /** Override programme discount text (e.g. "$5" or "10%"); if not set, fetched from store settings */
  programmeDiscount?: string
  /** Optional return path for a bounded review fixture; normal purchase flows keep their default path. */
  returnPath?: string
  onShareComplete?: (platform: string, discountEarned: number) => void
}

const DEFAULT_PROGRAMME_DISCOUNT = '$5'
const SHARE_DRAFT_PREFIX = 'amadutown:purchase-share:'

function formatProgrammeDiscount(type: 'fixed' | 'percentage', value: number): string {
  return type === 'percentage' ? `${value}%` : `$${value}`
}

function safeImageUrls(values: string[] | undefined): string[] {
  return (values ?? []).filter((value, index, all) => {
    if (!value || all.indexOf(value) !== index) return false
    if (value.startsWith('/')) return true
    try {
      return new URL(value).protocol === 'https:'
    } catch {
      return false
    }
  }).slice(0, 4)
}

export default function SocialShare({
  orderId,
  productTitle,
  productTitles,
  productImages,
  programmeDiscount: programmeDiscountProp,
  returnPath,
  onShareComplete,
}: SocialShareProps) {
  const router = useRouter()
  const [sharedPlatforms, setSharedPlatforms] = useState<Set<string>>(new Set())
  const [sharing, setSharing] = useState<string | null>(null)
  const [programmeDiscountFromSettings, setProgrammeDiscountFromSettings] = useState<string>(DEFAULT_PROGRAMME_DISCOUNT)
  const [shareNote, setShareNote] = useState('')
  const [authRequired, setAuthRequired] = useState(false)

  const merchandiseText =
    productTitles && productTitles.length > 0
      ? productTitles.join(' and ')
      : productTitle ?? 'some great stuff'
  const programmeDiscount = programmeDiscountProp ?? programmeDiscountFromSettings
  const defaultShareNote = `I just got ${merchandiseText} from AmaduTown, LLC, and I’m excited to put it to use. If you’ve been thinking about one too, this link saves ${programmeDiscount}.`
  const imageUrls = useMemo(() => safeImageUrls(productImages), [productImages])
  const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/store?ref=${orderId}`
  const draftKey = `${SHARE_DRAFT_PREFIX}${orderId}`

  useEffect(() => {
    fetch('/api/store-settings')
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        const s = data?.social_share_discount
        if (s && (s.type === 'fixed' || s.type === 'percentage') && typeof s.value === 'number') {
          setProgrammeDiscountFromSettings(formatProgrammeDiscount(s.type, s.value))
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    let restoredNote: string | null = null
    try {
      const raw = sessionStorage.getItem(draftKey)
      if (raw) {
        const draft = JSON.parse(raw) as { orderId?: number; note?: string }
        if (draft.orderId === orderId && typeof draft.note === 'string' && draft.note.trim()) {
          restoredNote = draft.note
        }
      }
    } catch {
      // Storage can be unavailable in private browsing; sharing still works.
    }
    setShareNote(restoredNote ?? defaultShareNote)
  }, [defaultShareNote, draftKey, orderId])

  const persistDraft = () => {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({
        orderId,
        note: shareNote || defaultShareNote,
        imageUrls,
      }))
    } catch {
      // Storage can be unavailable in private browsing; sharing still works.
    }
  }

  const startAuthRecovery = () => {
    persistDraft()
    setAuthRequired(true)
    router.push(`/auth/login?redirect=${encodeURIComponent(returnPath ?? `/purchases?orderId=${orderId}`)}`)
  }

  const buildShareFiles = async () => {
    if (!imageUrls.length || typeof File === 'undefined') return []
    const files: File[] = []
    for (const [index, imageUrl] of imageUrls.entries()) {
      try {
        const response = await fetch(imageUrl)
        if (!response.ok) continue
        const blob = await response.blob()
        const extension = blob.type.split('/')[1] || 'jpg'
        files.push(new File([blob], `amadutown-purchase-${orderId}-${index + 1}.${extension}`, { type: blob.type || 'image/jpeg' }))
      } catch {
        // A preview image may be unavailable; text and the store link remain shareable.
      }
    }
    return files
  }

  const recordShare = async (platform: string, shareUrlToUse: string, session: Awaited<ReturnType<typeof getCurrentSession>>) => {
    const response = await fetch('/api/social-share', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(session && { Authorization: `Bearer ${session.access_token}` }),
      },
      body: JSON.stringify({ orderId, platform, shareUrl: shareUrlToUse }),
    })

    if (response.status === 401) {
      startAuthRecovery()
      return
    }
    if (!response.ok) return

    const data = await response.json()
    setSharedPlatforms((current) => new Set([...current, platform]))
    if (onShareComplete && data.discountEarned) {
      onShareComplete(platform, data.discountEarned)
    }
  }

  const handleShare = async (platform: string) => {
    if (sharedPlatforms.has(platform)) return
    setSharing(platform)

    try {
      const session = await getCurrentSession()
      if (!session) {
        startAuthRecovery()
        return
      }

      if (platform === 'native') {
        if (!navigator.share) return
        const files = await buildShareFiles()
        const shareData: ShareData = { title: 'My AmaduTown purchase', text: shareNote || defaultShareNote, url: shareUrl }
        if (files.length && navigator.canShare?.({ files })) shareData.files = files
        await navigator.share(shareData)
        await recordShare(platform, 'web-share', session)
        return
      }

      const note = shareNote || defaultShareNote
      let shareUrlToUse = shareUrl
      switch (platform) {
        case 'twitter':
          shareUrlToUse = `https://twitter.com/intent/tweet?text=${encodeURIComponent(note)}&url=${encodeURIComponent(shareUrl)}`
          window.open(shareUrlToUse, '_blank', 'width=550,height=420')
          break
        case 'facebook':
          shareUrlToUse = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`
          window.open(shareUrlToUse, '_blank', 'width=550,height=420')
          break
        case 'linkedin':
          shareUrlToUse = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`
          window.open(shareUrlToUse, '_blank', 'width=550,height=420')
          break
        default:
          return
      }

      await recordShare(platform, shareUrlToUse, session)
    } catch (error) {
      console.error('Error sharing:', error)
    } finally {
      setSharing(null)
    }
  }

  const platforms = [
    { id: 'twitter', label: 'Twitter', icon: Twitter, color: 'text-blue-400' },
    { id: 'facebook', label: 'Facebook', icon: Facebook, color: 'text-blue-500' },
    { id: 'linkedin', label: 'LinkedIn', icon: Linkedin, color: 'text-blue-600' },
  ]

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
      <div className="flex items-center gap-2 mb-4">
        <Share2 className="text-purple-400" size={24} />
        <h3 className="text-xl font-bold">Share Your Purchase</h3>
      </div>
      <p className="text-gray-400 mb-6 text-sm">
        Start with a personal note and your purchased item image, then choose where to share it.
      </p>

      <div className="grid gap-5 md:grid-cols-[minmax(0,180px)_minmax(0,1fr)] mb-6">
        <div className="rounded-lg border border-gray-700 bg-gray-800/70 p-3">
          {imageUrls.length ? (
            <div className="grid grid-cols-2 gap-2">
              {imageUrls.map((imageUrl, index) => (
                <img key={imageUrl} src={imageUrl} alt={`Purchased item ${index + 1}`} className="aspect-square w-full rounded-md object-cover" />
              ))}
            </div>
          ) : (
            <div className="flex min-h-32 flex-col items-center justify-center gap-2 text-center text-sm text-gray-400">
              <ImageIcon size={24} aria-hidden />
              <span>Item image unavailable</span>
            </div>
          )}
        </div>
        <div>
          <label htmlFor={`purchase-share-note-${orderId}`} className="mb-2 block text-sm font-semibold text-gray-200">Your note</label>
          <textarea
            id={`purchase-share-note-${orderId}`}
            value={shareNote}
            onChange={(event) => setShareNote(event.target.value)}
            rows={5}
            maxLength={500}
            className="w-full rounded-lg border border-gray-700 bg-gray-800 px-3 py-3 text-sm text-gray-100 outline-none transition focus:border-purple-500"
          />
          <p className="mt-2 text-xs text-gray-500">Your note and item image stay ready if sign-in is required.</p>
        </div>
      </div>

      {authRequired && (
        <div role="status" className="mb-4 rounded-lg border border-radiant-gold/40 bg-radiant-gold/10 p-3 text-sm text-radiant-gold">
          Sign in with the account used for this purchase. Your note and image will be restored when you return.
        </div>
      )}

      <button
        type="button"
        onClick={() => handleShare('native')}
        disabled={sharing !== null || sharedPlatforms.has('native')}
        className="mb-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border-2 border-purple-500/60 bg-purple-500/15 px-4 py-3 font-semibold text-purple-200 transition hover:bg-purple-500/25 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {sharedPlatforms.has('native') ? <CheckCircle size={18} /> : <Share2 size={18} />}
        {sharedPlatforms.has('native') ? 'Shared with image' : 'Share with image'}
      </button>

      <div className="grid grid-cols-3 gap-3">
        {platforms.map((platform) => {
          const Icon = platform.icon
          const isShared = sharedPlatforms.has(platform.id)
          const isSharing = sharing === platform.id

          return (
            <motion.button
              key={platform.id}
              onClick={() => handleShare(platform.id)}
              disabled={isSharing || isShared || sharing !== null}
              whileHover={{ scale: isShared ? 1 : 1.05 }}
              whileTap={{ scale: isShared ? 1 : 0.95 }}
              className={`p-4 rounded-lg border-2 transition-colors ${
                isShared
                  ? 'bg-green-600/20 border-green-600/50'
                  : 'bg-gray-800 border-gray-700 hover:border-purple-500'
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              {isShared ? (
                <div className="flex flex-col items-center gap-2">
                  <CheckCircle className="text-green-400" size={24} />
                  <span className="text-xs text-green-400 font-semibold">Shared!</span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <Icon className={platform.color} size={24} />
                  <span className="text-xs text-gray-400">{isSharing ? 'Opening…' : platform.label}</span>
                </div>
              )}
            </motion.button>
          )
        })}
      </div>

      {sharedPlatforms.size > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 p-3 bg-green-600/20 border border-green-600/50 rounded-lg text-center"
        >
          <p className="text-sm text-green-400">
            Thanks for sharing! You&apos;ve earned a discount on your next purchase.
          </p>
        </motion.div>
      )}
    </div>
  )
}
