'use client'

import type { ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { AuthProvider } from '@/components/AuthProvider'
import { isInstagramHandoffReadinessFixturePath } from '@/lib/instagram-handoff-readiness-fixture'

export default function FixtureAwareAuthProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  if (isInstagramHandoffReadinessFixturePath(pathname)) return <>{children}</>
  return <AuthProvider>{children}</AuthProvider>
}
