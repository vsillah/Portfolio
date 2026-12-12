import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'
import { PURCHASE_SHARE_QA_FIXTURE } from '@/lib/purchase-share-qa-fixture'

describe('GET /api/qa/purchase-share', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('returns the synthetic order only from localhost development', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    const response = await GET(new NextRequest(`http://localhost/api/qa/purchase-share?fixture=${PURCHASE_SHARE_QA_FIXTURE}`))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({ fixture: PURCHASE_SHARE_QA_FIXTURE, externalExecution: false })
    expect(body.order.order_items[0].products.image_url).toBe('https://files.cdn.printful.com/files/0d6/0d6137c87be521f1c3f211a237ffff55_preview.png')
    expect(body.order.guest_email).toMatch(/\.invalid$/)
  })

  it('fails closed outside localhost development', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const response = await GET(new NextRequest(`https://preview.example.test/api/qa/purchase-share?fixture=${PURCHASE_SHARE_QA_FIXTURE}`))

    expect(response.status).toBe(404)
  })
})
