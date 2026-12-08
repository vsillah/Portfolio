import { NextRequest, NextResponse } from 'next/server'
import { printful } from '@/lib/printful'
import { runMerchandiseMonitor } from '@/lib/merchandise-monitor.server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: NextRequest) {
  if (!process.env.CRON_SECRET || request.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // A configured schedule is inert until the separate activation gate.
  if (process.env.MERCHANDISE_MONITOR_ENABLED !== 'true' || process.env.NEXT_PUBLIC_APP_ENV !== 'production')
    return NextResponse.json({ enabled: false, checked: 0 })
  try {
    const result = await runMerchandiseMonitor(printful)
    return NextResponse.json({ enabled: true, ...result })
  } catch {
    console.error('[Merchandise monitor] Reconciliation unavailable')
    return NextResponse.json({ error: 'Reconciliation unavailable' }, { status: 503 })
  }
}
