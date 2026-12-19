import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { buildModelUsageImportPlan, importModelUsagePacket, type ModelUsageImportPacket } from '@/lib/model-usage'
import { buildModelUsageImportPacketFromRequest, type ModelUsageImportRequest } from '@/lib/model-usage-source-readers'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const body = (await request.json().catch(() => ({}))) as ModelUsageImportRequest

  try {
    const importPacket: ModelUsageImportPacket = buildModelUsageImportPacketFromRequest(body)
    if (body.dryRun === true) {
      const plan = buildModelUsageImportPlan(importPacket)
      const sessionIds = [...new Set(plan.eventRows.flatMap(row =>
        row.source_type === 'codex_session_import' && row.source_id ? [row.source_id] : []
      ))]
      if (sessionIds.length) {
        try {
          const { supabaseAdmin } = await import('@/lib/supabase')
          if (!supabaseAdmin) throw new Error('Database unavailable')
          const { data, error } = await supabaseAdmin
            .from('model_usage_events')
            .select('source_id')
            .eq('source_type', 'codex_session_import')
            .in('source_id', sessionIds)
          if (error || !data) throw new Error('Lookup failed')

          const imported = new Set(data.map((row: { source_id: string }) => row.source_id))
          for (const id of sessionIds) {
            if (imported.has(id)) plan.warnings.push(`Codex session ${id} already imported; remove before importing.`)
          }
        } catch {
          return NextResponse.json({
            error: 'Could not check for previously imported Codex sessions. Retry the dry run before importing.',
          }, { status: 503 })
        }
      }

      return NextResponse.json({
        ok: true,
        dryRun: true,
        eventCount: plan.eventRows.length,
        subscriptionAllocationCount: plan.subscriptionAllocationRows.length,
        warnings: plan.warnings,
      })
    }

    const result = await importModelUsagePacket(importPacket)
    return NextResponse.json(result)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to import model usage packet'
    console.error('[model-usage-import] import failed:', error)
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
