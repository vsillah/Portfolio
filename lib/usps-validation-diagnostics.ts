export type UspsValidationFailureCategory =
  | 'oauth_rejected'
  | 'addresses_entitlement_rejected'
  | 'endpoint_mismatch'
  | 'provider_outage'
  | 'invalid_address'
  | 'unknown_failure'

/** Fixed diagnostic fields only. Never retain a provider response or request URL. */
export class UspsValidationError extends Error {
  constructor(readonly category: UspsValidationFailureCategory) {
    super(`USPS validation failed: ${category}`)
    this.name = 'UspsValidationError'
  }
}

export function uspsFailureCategory(error: unknown): UspsValidationFailureCategory {
  return error instanceof UspsValidationError ? error.category : 'unknown_failure'
}

export function recordUspsValidationFailure(category: UspsValidationFailureCategory): void {
  console.warn('[usps-validation]', { category })
}
