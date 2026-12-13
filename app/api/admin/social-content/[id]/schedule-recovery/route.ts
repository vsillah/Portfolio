import { NextRequest, NextResponse } from 'next/server'
import { verifyAdmin, isAuthError } from '@/lib/auth-server'
import { supabaseAdmin } from '@/lib/supabase'
import { isAcceleratedCampaignRecordId } from '@/lib/accelerated-campaign-activation'
import {
  createSupabaseSocialScheduleRecoveryRepository,
  resolveSocialScheduleRecovery,
  SocialScheduleRecoveryError,
  type ScheduleRecoveryAction,
} from '@/lib/social-schedule-recovery'

export const dynamic = 'force-dynamic'
const SCHEDULE_RECOVERY_SERVER_TIMEOUT_MS = 15_000

class ScheduleRecoveryTimeoutError extends Error {}

function isAction(value: unknown): value is ScheduleRecoveryAction {
  return value === 'reschedule_reconfirm' || value === 'cancel_scheduled_publication'
}

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  const startedAt = Date.now()
  const respond = (body: Record<string, unknown>, status = 200) => {
    const durationMs = Math.max(0, Date.now() - startedAt)
    console.info('[social-schedule-recovery]', { response_status: status, duration_ms: durationMs })
    return NextResponse.json(body, {
      status,
      headers: { 'Server-Timing': `schedule-recovery;dur=${durationMs}` },
    })
  }

  const auth = await verifyAdmin(request)
  if (isAuthError(auth)) {
    return respond({ error: auth.error }, auth.status)
  }

  const admin = supabaseAdmin
  if (!admin) {
    return respond({ error: 'Server configuration error' }, 500)
  }

  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  if (!isAction(body.action)) {
    return respond({ error: 'Valid recovery action is required.' }, 400)
  }
  if (isAcceleratedCampaignRecordId(params.id) && body.action !== 'cancel_scheduled_publication') {
    return respond({ error: 'The approved campaign time cannot be changed through schedule recovery.' }, 409)
  }
  if (typeof body.work_item_id !== 'string' || !body.work_item_id.trim()) {
    return respond({ error: 'Canonical recovery work item is required.' }, 400)
  }

  const controller = new AbortController()
  let deadline: ReturnType<typeof setTimeout> | undefined
  try {
    const result = await Promise.race([
      resolveSocialScheduleRecovery({
        repository: createSupabaseSocialScheduleRecoveryRepository(admin),
        contentId: params.id,
        workItemId: body.work_item_id.trim(),
        action: body.action,
        scheduledFor: typeof body.scheduled_for === 'string' ? body.scheduled_for : null,
        reconfirmPublicationIntent: body.reconfirm_publication_intent === true,
        actorId: auth.user.id,
        signal: controller.signal,
      }),
      new Promise<never>((_, reject) => {
        deadline = setTimeout(() => {
          controller.abort()
          reject(new ScheduleRecoveryTimeoutError())
        }, SCHEDULE_RECOVERY_SERVER_TIMEOUT_MS)
      }),
    ])
    return respond(result)
  } catch (error) {
    if (error instanceof ScheduleRecoveryTimeoutError || controller.signal.aborted) {
      return respond({
        error: 'Schedule recovery decision timed out. Refresh to confirm the canonical state before deciding again.',
        code: 'schedule_recovery_timeout',
      }, 504)
    }
    if (error instanceof SocialScheduleRecoveryError) {
      return respond({ error: error.message, code: error.code }, error.status)
    }
    console.error('[social-schedule-recovery] failed', { response_status: 500, duration_ms: Math.max(0, Date.now() - startedAt) })
    return respond({ error: 'Failed to apply schedule recovery decision.' }, 500)
  } finally {
    if (deadline) clearTimeout(deadline)
  }
}
