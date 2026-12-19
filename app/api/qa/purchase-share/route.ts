import { NextRequest, NextResponse } from 'next/server'
import { PURCHASE_SHARE_QA_FIXTURE, purchaseShareQaOrder } from '@/lib/purchase-share-qa-fixture'

export const dynamic = 'force-dynamic'

/** Development-only synthetic fixture. Production never serves this route. */
export async function GET(request: NextRequest) {
  const fixture = request.nextUrl.searchParams.get('fixture')
  const localDevelopment = process.env.NODE_ENV === 'development' &&
    (request.nextUrl.hostname === 'localhost' || request.nextUrl.hostname === '127.0.0.1')

  if (!localDevelopment || fixture !== PURCHASE_SHARE_QA_FIXTURE) {
    return NextResponse.json({ error: 'Unavailable' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
  }

  return NextResponse.json(
    { fixture: PURCHASE_SHARE_QA_FIXTURE, order: purchaseShareQaOrder, externalExecution: false },
    { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } },
  )
}
