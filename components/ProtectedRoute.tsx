'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/AuthProvider'

interface ProtectedRouteProps {
  children: React.ReactNode
  requireAdmin?: boolean
}

export default function ProtectedRoute({ children, requireAdmin = false }: ProtectedRouteProps) {
  const { user, profile, loading, isAdmin, authError } = useAuth()
  const router = useRouter()
  const [profileTimedOut, setProfileTimedOut] = useState(false)

  useEffect(() => {
    if (!user || profile || !requireAdmin) {
      setProfileTimedOut(false)
      return
    }
    const timeout = window.setTimeout(() => setProfileTimedOut(true), 12_000)
    return () => window.clearTimeout(timeout)
  }, [user, profile, requireAdmin])

  useEffect(() => {
    // Wait for loading to complete AND profile to be fetched (if user exists)
    if (!loading && !authError) {
      if (!user) {
        const redirectPath = `${window.location.pathname}${window.location.search}${window.location.hash}`
        router.push('/auth/login?redirect=' + encodeURIComponent(redirectPath))
      } else if (requireAdmin) {
        // If we have a user but no profile yet, wait a bit longer (profile might still be loading)
        if (profile === null && user) {
          // Profile is still loading, don't redirect yet
          return
        }
        if (!isAdmin) {
          router.push('/')
        }
      }
    }
  }, [user, profile, loading, isAdmin, authError, requireAdmin, router])

  if (authError && !loading) {
    return (
      <div role="alert" className="min-h-screen bg-black flex flex-col items-center justify-center gap-4 px-6 text-center text-white">
        <p>Session verification failed. Admin data remains unavailable.</p>
        <button type="button" className="rounded border border-white px-4 py-2" onClick={() => window.location.reload()}>
          Retry session verification
        </button>
      </div>
    )
  }

  // Only show loading screen if we don't have valid user/profile data yet
  // This prevents the loading flash when auth state changes but we already have valid credentials
  const shouldShowLoading = loading && (!user || !profile)
  
  if (shouldShowLoading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-white">Loading...</div>
      </div>
    )
  }

  // If we have a user but profile is still null, show loading (profile fetch might be in progress)
  if (user && profile === null && requireAdmin) {
    if (profileTimedOut && !loading) {
      return (
        <div role="alert" className="min-h-screen bg-black flex flex-col items-center justify-center gap-4 px-6 text-center text-white">
          <p>Admin access could not be verified. The page is still protected.</p>
          <button type="button" className="rounded border border-white px-4 py-2" onClick={() => window.location.reload()}>
            Retry session verification
          </button>
        </div>
      )
    }
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-white">Loading profile...</div>
      </div>
    )
  }

  if (!user) {
    return null
  }

  if (requireAdmin && !isAdmin) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="text-red-500">Access denied. Admin privileges required.</div>
      </div>
    )
  }

  return <>{children}</>
}
