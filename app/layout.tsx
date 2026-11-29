import type { Metadata } from 'next'
import { Orbitron, Inter, Cormorant_Garamond } from 'next/font/google'
import './globals.css'
import FixtureAwareAuthProvider from '@/components/FixtureAwareAuthProvider'
import { ThemeProvider } from '@/components/ThemeProvider'
import ConditionalSpeedInsights from '@/components/ConditionalSpeedInsights'
import FlowingMesh from '@/components/ui/FlowingMesh'
import DevBanner from '@/components/DevBanner'
import '@/lib/env-check'

// AmaduTown Brand Typography
const orbitron = Orbitron({
  subsets: ['latin'],
  variable: '--font-orbitron',
  display: 'swap',
})

const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-cormorant',
  display: 'swap',
})

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Vambah Sillah | Director of Product Strategy at a Fortune 500 Company, AI Automations specialist, Author, Hip Hop Artist, and Co-Founder of AmaduTown Advisory Solutions, LLC',
  description: 'IT Product Manager with a proven track record of applying agile methodology to continuously evolve products to delight customers',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html
      lang="en"
      className={`${orbitron.variable} ${inter.variable} ${cormorant.variable} relative`}
      suppressHydrationWarning
    >
      <body className="font-body selection:bg-radiant-gold/30 selection:text-imperial-navy dark:selection:text-white relative">
        {/* Subtle gold flowy background — softer on light, current strength on dark */}
        <div className="fixed inset-0 z-0 pointer-events-none opacity-50 dark:opacity-100" aria-hidden>
          <FlowingMesh className="fixed inset-0" opacity={1} />
        </div>
        <DevBanner />
        <ThemeProvider>
          <div className="relative z-10">
            <FixtureAwareAuthProvider>{children}</FixtureAwareAuthProvider>
          </div>
        </ThemeProvider>
        <ConditionalSpeedInsights />
      </body>
    </html>
  )
}
