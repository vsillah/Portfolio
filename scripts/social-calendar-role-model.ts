import { generateJsonCompletion, type LlmJsonRequest, type LlmJsonResponse } from '../lib/llm-dispatch'
import { assertCalendarBudget, CalendarSpendBlocked, type CalendarWorker } from './social-calendar-budget'
import { claimCalendarTurn } from './social-calendar-budget-claim'

function requireModelPermission(coordinated: boolean) {
  if (process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL || process.env.VERCEL_TARGET_ENV
    || process.env.NODE_ENV === 'test' || process.env.VITEST || process.env.SOCIAL_CALENDAR_TEST_MODE
    || (coordinated && process.env.SOCIAL_CALENDAR_ALLOW_MODEL !== 'staging')) {
    throw Error('Model dispatch is disabled.')
  }
}

export function completeRole(request: LlmJsonRequest, coordinated: boolean, worker?: CalendarWorker): Promise<LlmJsonResponse> {
  requireModelPermission(coordinated)
  assertCalendarBudget(worker)
  if (!worker || worker.phase !== 'production') throw new CalendarSpendBlocked()
  return claimCalendarTurn(request, worker, coordinated).then(verified => {
    requireModelPermission(coordinated)
    return generateJsonCompletion(verified)
  })
}
