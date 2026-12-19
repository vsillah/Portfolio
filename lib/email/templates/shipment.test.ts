import { describe, expect, it } from 'vitest'
import { buildShipmentEmail } from './shipment'

const baseInput = {
  clientName: 'Guest Buyer',
  orderId: 25,
  trackingNumber: '1Z999',
  carrier: 'UPS',
  purchasesUrl: 'https://amadutown.com/purchases?orderId=25',
}

describe('buildShipmentEmail', () => {
  it('uses a trusted carrier URL for the tracking CTA', () => {
    const email = buildShipmentEmail({
      ...baseInput,
      trackingUrl: 'https://www.ups.com/track?loc=en_US&tracknum=1Z999',
    })

    expect(email.html).toContain('https://www.ups.com/track?loc=en_US&tracknum=1Z999')
    expect(email.text).toContain('Track your package: https://www.ups.com/track?loc=en_US&tracknum=1Z999')
  })

  it('falls back to the tracking number for an untrusted provider URL', () => {
    const email = buildShipmentEmail({ ...baseInput, trackingUrl: 'https://myorders.co/track/1Z999' })

    expect(email.html).not.toContain('myorders.co')
    expect(email.html).toContain('Tracking number:')
    expect(email.text).toContain('Tracking number: 1Z999')
  })
})
