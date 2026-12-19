export type ClaimParameters = [scope: string, plan: string, position: number, request: string, totalMicros: number]

export type CalendarCostPolicy = {
  enabled: boolean
  capMicros: number
  scopeSha256: string | null
  // Independently authenticated provider ceilings for the full plan, then
  // the exact current request once its predecessor and run ID are known.
  verifiedBounds: unknown
  verifiedRequest: unknown
  reserve: { query: (sql: string, params: ClaimParameters) => Promise<unknown> } | null
}

// No enrolled provider guarantee, activation or SQL transport. No caller,
// environment variable, local file or worker can supply a grant.
export function readCalendarCostPolicy(): CalendarCostPolicy {
  return { enabled: false, capMicros: 0, scopeSha256: null, verifiedBounds: null, verifiedRequest: null, reserve: null }
}
