import { uspsStandardizeAddress } from '@/lib/usps'
import { recordUspsValidationFailure, uspsFailureCategory } from '@/lib/usps-validation-diagnostics'
import { completeShipping } from '@/lib/printful-fulfillment'

type Address = { address1: string; address2?: string; city: string; state_code: string; zip: string; country_code: string; phone?: string }
export type AddressQualification =
  | { qualified: true }
  | { qualified: false; blocker: 'address_incomplete' | 'address_unsupported' | 'address_invalid' | 'address_correction_required' | 'address_validation_unavailable'; standardized?: Address }

const canonical = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ').toUpperCase()

/** Revalidate at each charge boundary. No address or provider error enters logs or response text. */
export async function qualifyMerchandiseAddress(input: unknown): Promise<AddressQualification> {
  if (!completeShipping(input)) return { qualified: false, blocker: 'address_incomplete' }
  const address = input as Address
  if (address.country_code !== 'US') return { qualified: false, blocker: 'address_unsupported' }
  if (!process.env.USPS_CLIENT_ID || !process.env.USPS_CLIENT_SECRET) {
    return { qualified: false, blocker: 'address_validation_unavailable' }
  }
  try {
    const result = await uspsStandardizeAddress({
      streetAddress: address.address1.trim(),
      secondaryAddress: address.address2?.trim() || undefined,
      city: address.city.trim(),
      state: address.state_code.trim().toUpperCase(),
      ZIPCode: address.zip.replace(/\D/g, '').slice(0, 5),
    })
    if (!result?.address) {
      recordUspsValidationFailure('invalid_address')
      return { qualified: false, blocker: 'address_invalid' }
    }
    const standard = result.address
    const standardized: Address = {
      address1: (standard.streetAddress ?? '').trim(),
      address2: (standard.secondaryAddress ?? '').trim(),
      city: (standard.city ?? '').trim(),
      state_code: (standard.state ?? '').trim().toUpperCase(),
      zip: `${(standard.ZIPCode ?? '').trim()}${standard.ZIPPlus4 ? `-${standard.ZIPPlus4.trim()}` : ''}`,
      country_code: 'US',
      ...(address.phone ? { phone: address.phone } : {}),
    }
    if (!completeShipping(standardized)) {
      recordUspsValidationFailure('invalid_address')
      return { qualified: false, blocker: 'address_invalid' }
    }
    for (const key of ['address1', 'address2', 'city', 'state_code', 'zip'] as const) {
      if (canonical(address[key]) !== canonical(standardized[key])) {
        return { qualified: false, blocker: 'address_correction_required', standardized }
      }
    }
    return { qualified: true }
  } catch (error) {
    recordUspsValidationFailure(uspsFailureCategory(error))
    return { qualified: false, blocker: 'address_validation_unavailable' }
  }
}
