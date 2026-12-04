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
