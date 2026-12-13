export const SOCIAL_SCHEDULE_RECOVERY_CLIENT_TIMEOUT_MS = 20_000

export type ScheduleRecoveryTelemetry = {
  response_status: number | 'timeout' | 'network_error'
  duration_ms: number
}

export type ScheduleRecoveryDecision = {
  action: 'reschedule_reconfirm' | 'cancel_scheduled_publication'
  work_item_id: string
  scheduled_for: string | null
  reconfirm_publication_intent: boolean
}

export function logScheduleRecoveryTelemetry(telemetry: ScheduleRecoveryTelemetry) {
  console.info('[social-schedule-recovery]', telemetry)
}

function isAbortError(error: unknown): boolean {
  return (error instanceof Error || error instanceof DOMException) && error.name === 'AbortError'
}

export async function postScheduleRecoveryDecision(
  url: string,
  accessToken: string,
  decision: ScheduleRecoveryDecision,
  onTelemetry: (telemetry: ScheduleRecoveryTelemetry) => void = logScheduleRecoveryTelemetry,
): Promise<{ response: Response; data: Record<string, unknown> }> {
  const startedAt = performance.now()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), SOCIAL_SCHEDULE_RECOVERY_CLIENT_TIMEOUT_MS)

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(decision),
      signal: controller.signal,
    })
    onTelemetry({
      response_status: typeof response.status === 'number' ? response.status : 0,
      duration_ms: Math.max(0, Math.round(performance.now() - startedAt)),
    })
    const data = await response.json().catch(() => ({})) as Record<string, unknown>
    return { response, data }
  } catch (error) {
    onTelemetry({
      response_status: isAbortError(error) ? 'timeout' : 'network_error',
      duration_ms: Math.max(0, Math.round(performance.now() - startedAt)),
    })
    throw error
  } finally {
    clearTimeout(timeout)
  }
}
