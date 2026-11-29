import { describe, expect, it, vi } from 'vitest'
import * as base from './route'
import * as nested from './[...path]/route'

describe('synthetic Instagram fixture API lock', () => {
  it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const)('blocks %s before any database or external read/write', async (method) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    for (const handler of [base[method], nested[method]]) {
      const response = await handler()
      expect(response.status).toBe(409)
      await expect(response.json()).resolves.toEqual({ error: 'Synthetic Instagram review is read only.' })
    }
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
