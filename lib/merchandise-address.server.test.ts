import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UspsValidationError } from './usps-validation-diagnostics'

const standardize = vi.hoisted(() => vi.fn())
vi.mock('@/lib/usps', () => ({ uspsStandardizeAddress: standardize }))
import { qualifyMerchandiseAddress } from './merchandise-address.server'

const address = { address1: '10 EXAMPLE ST', address2: '', city: 'EXAMPLE', state_code: 'NY', zip: '10001', country_code: 'US' }
const result = { address: { streetAddress: '10 EXAMPLE ST', secondaryAddress: '', city: 'EXAMPLE', state: 'NY', ZIPCode: '10001' } }

describe('merchandise address qualification', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubEnv('USPS_CLIENT_ID', 'fixture-id')
    vi.stubEnv('USPS_CLIENT_SECRET', 'fixture-secret')
  })

  it('blocks incomplete and unsupported delivery without provider calls', async () => {
    expect(await qualifyMerchandiseAddress(null)).toEqual({ qualified: false, blocker: 'address_incomplete' })
    expect(await qualifyMerchandiseAddress({ ...address, country_code: 'CA' })).toEqual({ qualified: false, blocker: 'address_unsupported' })
    expect(standardize).not.toHaveBeenCalled()
  })

  it('fails closed when validation is unavailable', async () => {
    vi.stubEnv('USPS_CLIENT_ID', '')
    expect(await qualifyMerchandiseAddress(address)).toEqual({ qualified: false, blocker: 'address_validation_unavailable' })
    expect(standardize).not.toHaveBeenCalled()
  })

  it('blocks invalid provider results and errors without disclosing provider detail', async () => {
    standardize.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('private address in provider error'))
    expect(await qualifyMerchandiseAddress(address)).toEqual({ qualified: false, blocker: 'address_invalid' })
    expect(await qualifyMerchandiseAddress(address)).toEqual({ qualified: false, blocker: 'address_validation_unavailable' })
    expect(console.warn).toHaveBeenNthCalledWith(1, '[usps-validation]', { category: 'invalid_address' })
    expect(console.warn).toHaveBeenNthCalledWith(2, '[usps-validation]', { category: 'unknown_failure' })
  })

  it('records only the typed provider category and keeps payment blocked', async () => {
    standardize.mockRejectedValueOnce(new UspsValidationError('addresses_entitlement_rejected'))
    expect(await qualifyMerchandiseAddress(address)).toEqual({ qualified: false, blocker: 'address_validation_unavailable' })
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('[usps-validation]', { category: 'addresses_entitlement_rejected' })
  })

  it('requires reviewed correction before a qualified result', async () => {
    standardize.mockResolvedValue(result)
    const correction = await qualifyMerchandiseAddress({ ...address, address1: '10 Example Street' })
    expect(correction).toMatchObject({ qualified: false, blocker: 'address_correction_required', standardized: address })
    expect(await qualifyMerchandiseAddress(address)).toEqual({ qualified: true })
  })
})
