import { generateJsonCompletion, type LlmJsonRequest } from '../lib/llm-dispatch'

export function completeRole(request: LlmJsonRequest, coordinated: boolean) {
  if (process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL || process.env.VERCEL_TARGET_ENV
    || process.env.NODE_ENV === 'test' || process.env.VITEST || process.env.SOCIAL_CALENDAR_TEST_MODE
    || (coordinated && process.env.SOCIAL_CALENDAR_ALLOW_MODEL !== 'staging')) {
    throw Error('Model dispatch is disabled.')
  }
  return generateJsonCompletion({ ...request, singleAttempt: true })
}
