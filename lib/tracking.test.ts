import { describe, expect, it } from 'vitest'
import { normalizeTrackingUrl } from './tracking'

describe('normalizeTrackingUrl', () => {
  it('accepts HTTPS carrier links and normalizes whitespace', () => {
    expect(normalizeTrackingUrl('  https://www.ups.com/track?loc=en_US&tracknum=1Z999  '))
      .toBe('https://www.ups.com/track?loc=en_US&tracknum=1Z999')
  })

  it.each([
    'http://www.ups.com/track/1Z999',
    'https://myorders.co/track/1Z999',
    'https://example.com/track/1Z999',
    'not-a-url',
    '',
    null,
  ])('rejects an untrusted tracking URL: %s', (value) => {
    expect(normalizeTrackingUrl(value)).toBeNull()
  })
})
