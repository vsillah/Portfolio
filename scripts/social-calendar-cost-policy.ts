import type { LlmJsonResponse } from '../lib/llm-dispatch'

export type CalendarCostPolicy = {
  capMicros: number
  scopeSha256: string | null
  verifiedBounds: unknown
  // Only a durable, exclusive reservation for the entire chain may return
  // a single-use operation bound to this exact verified request.
  reserve: ((scope: string, totalMicros: number, requestSha256: string) => (() => Promise<LlmJsonResponse>) | null) | null
}

// No trusted provider ceilings or shared reservation service exist here.
// A worker, caller, environment flag or local file cannot supply either.
export function readCalendarCostPolicy(): CalendarCostPolicy {
  return { capMicros: 0, scopeSha256: null, verifiedBounds: null, reserve: null }
}
