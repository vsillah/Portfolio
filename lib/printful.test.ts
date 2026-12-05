import { describe, expect, it, vi } from 'vitest'
import {
  calculatePriceWithMarkup,
  mapProductTypeToCategory,
  parsePrintfulPrice,
} from './printful'

describe('parsePrintfulPrice', () => {
  it('parses numeric strings and treats invalid input as 0', () => {
    expect(parsePrintfulPrice('19.99')).toBe(19.99)
    expect(parsePrintfulPrice('0')).toBe(0)
    expect(parsePrintfulPrice('not-a-price')).toBe(0)
    expect(parsePrintfulPrice('')).toBe(0)
  })
})

describe('paid merchandise provider request', () => {
  it('submits a new order for confirmation without exposing recipient data in logs', async () => {
    vi.stubEnv('PRINTFUL_API_KEY', 'synthetic-key')
    vi.stubEnv('PRINTFUL_STORE_ID', '12345')
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify({ result: { id: 5, status: 'pending' } }) })
    vi.stubGlobal('fetch', fetchMock)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.resetModules()
    try {
      const { printful } = await import('./printful')
      await printful.createOrder('synthetic-1', {
        name: 'Fixture Buyer', email: 'fixture@example.test', address1: 'Synthetic Street',
        city: 'Example', state_code: 'NY', country_code: 'US', zip: '10001',
      }, [{ variant_id: 1, quantity: 1 }])
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(fetchMock.mock.calls[0][0]).toBe('https://api.printful.com/orders?confirm=1')
      expect(log).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
      log.mockRestore()
    }
  })
})

describe('shipping rate response', () => {
  const recipient = { address1: '1 Fiction Way', city: 'Example', state_code: 'NY', country_code: 'US', zip: '00000' }
  const items = [{ variant_id: 222, quantity: 1 }]
  const standard = { id: 'STANDARD', name: 'Standard', rate: '8.79', currency: 'USD', minDeliveryDays: 4, maxDeliveryDays: 7 }

  async function clientWithResponse(result: unknown) {
    vi.stubEnv('PRINTFUL_API_KEY', 'synthetic-key')
    vi.stubEnv('PRINTFUL_STORE_ID', '12345')
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify({ result }) })
    vi.stubGlobal('fetch', fetchMock)
    vi.resetModules()
    const { printful } = await import('./printful')
    return { printful, fetchMock }
  }

  it('returns the unwrapped Printful array and makes only a shipping-rate request', async () => {
    try {
      const { printful, fetchMock } = await clientWithResponse([standard])
      expect(await printful.calculateShipping(recipient, items)).toEqual([standard])
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(fetchMock).toHaveBeenCalledWith('https://api.printful.com/shipping/rates', expect.objectContaining({
        method: 'POST', body: JSON.stringify({ recipient, items }),
      }))
      expect(fetchMock.mock.calls[0][1].headers['X-PF-Store-Id']).toBe('12345')
    } finally {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    }
  })

  it.each([[], {}, { items: [standard] }, null])('fails closed for an empty or malformed result: %j', async (result) => {
    try {
      const { printful, fetchMock } = await clientWithResponse(result)
      expect(await printful.calculateShipping(recipient, items)).toEqual([])
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    }
  })
})

describe('calculatePriceWithMarkup', () => {
  it('applies percentage markup to the base Printful cost', () => {
    expect(calculatePriceWithMarkup(20, 50)).toBe(30)
    expect(calculatePriceWithMarkup(10, 0)).toBe(10)
    expect(calculatePriceWithMarkup(8.5, 100)).toBe(17)
  })
})

describe('mapProductTypeToCategory', () => {
  it('maps apparel, houseware, travel, and office types', () => {
    expect(mapProductTypeToCategory('Unisex Hoodie')).toBe('apparel')
    expect(mapProductTypeToCategory('Ceramic Mug')).toBe('houseware')
    expect(mapProductTypeToCategory('Canvas Tote Bag')).toBe('travel')
    expect(mapProductTypeToCategory('Sticker Sheet')).toBe('office')
  })

  it('defaults unrecognized product types to apparel', () => {
    expect(mapProductTypeToCategory('Poster')).toBe('apparel')
  })
})
