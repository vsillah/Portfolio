import { notFound } from 'next/navigation'
import { MerchandiseHistoricalRecovery } from '@/components/admin/MerchandiseHistoricalRecovery'

/** Local, inert fixture route for desktop/mobile review recordings. */
export default function HistoricalMerchandiseReviewFixture() {
  if (process.env.NODE_ENV !== 'development') notFound()
  return <main className="mx-auto max-w-6xl bg-gray-950 px-4 py-8 sm:px-6">
    <MerchandiseHistoricalRecovery synthetic />
  </main>
}
