import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SocialShare from './SocialShare'

const mocks = vi.hoisted(() => ({
  getCurrentSession: vi.fn(),
  push: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ getCurrentSession: mocks.getCurrentSession }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }))

function installFetch() {
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === '/api/store-settings') {
      return Promise.resolve(new Response(JSON.stringify({
        social_share_discount: { type: 'fixed', value: 7 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    }
    if (String(input) === '/api/social-share') {
      return Promise.resolve(new Response(JSON.stringify({ discountEarned: 7 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))
    }
    return Promise.resolve(new Response('', { status: 200 }))
  }))
}

describe('SocialShare', () => {
  beforeEach(() => {
    mocks.getCurrentSession.mockReset()
    mocks.push.mockReset()
    installFetch()
    sessionStorage.clear()
    vi.spyOn(window, 'open').mockImplementation(() => null)
  })

  it('shows the purchased image and an editable prewritten note', async () => {
    render(
      <SocialShare
        orderId={25}
        productTitles={['Premium Full Zip Hoodie']}
        productImages={['/products/hoodie.png']}
        programmeDiscount="$5"
      />,
    )

    expect(screen.getByRole('img', { name: 'Purchased item 1' })).toHaveAttribute('src', '/products/hoodie.png')
    await waitFor(() => expect(screen.getByLabelText('Your note')).toHaveValue(
      'I just got Premium Full Zip Hoodie from AmaduTown, LLC, and I’m excited to put it to use. If you’ve been thinking about one too, this link saves $5.',
    ))
    expect(screen.getByRole('button', { name: 'Share with image' })).toBeInTheDocument()
  })

  it('persists the note and routes guests through sign-in before recording a share', async () => {
    mocks.getCurrentSession.mockResolvedValue(null)
    render(<SocialShare orderId={25} productTitles={['Cuffed Beanie']} productImages={['/products/beanie.png']} />)

    fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'My own note' } })
    fireEvent.click(screen.getByRole('button', { name: 'Twitter' }))

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/auth/login?redirect=%2Fpurchases%3ForderId%3D25'))
    expect(JSON.parse(sessionStorage.getItem('amadutown:purchase-share:25') || '{}')).toMatchObject({
      orderId: 25,
      note: 'My own note',
      imageUrls: ['/products/beanie.png'],
    })
    expect(vi.mocked(fetch)).not.toHaveBeenCalledWith('/api/social-share', expect.anything())
  })

  it('preserves a bounded review return path while persisting the guest draft', async () => {
    mocks.getCurrentSession.mockResolvedValue(null)
    render(
      <SocialShare
        orderId={990001}
        productTitles={['Synthetic AmaduTown Hoodie']}
        productImages={['https://files.cdn.printful.com/files/0d6/0d6137c87be521f1c3f211a237ffff55_preview.png']}
        returnPath="/purchases?orderId=990001&qa_fixture=purchase_share_v1"
      />,
    )

    fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'Synthetic review note.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Twitter' }))

    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(
      '/auth/login?redirect=%2Fpurchases%3ForderId%3D990001%26qa_fixture%3Dpurchase_share_v1',
    ))
    expect(JSON.parse(sessionStorage.getItem('amadutown:purchase-share:990001') || '{}')).toMatchObject({
      orderId: 990001,
      note: 'Synthetic review note.',
      imageUrls: ['https://files.cdn.printful.com/files/0d6/0d6137c87be521f1c3f211a237ffff55_preview.png'],
    })
  })

  it('records an authenticated share using the edited note', async () => {
    mocks.getCurrentSession.mockResolvedValue({ access_token: 'session-token' })
    render(<SocialShare orderId={25} productTitles={['Cuffed Beanie']} programmeDiscount="$5" />)

    fireEvent.change(screen.getByLabelText('Your note'), { target: { value: 'A beanie I love.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Twitter' }))

    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/social-share',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer session-token' }),
        body: expect.stringContaining('A%20beanie%20I%20love.'),
      }),
    ))
    expect(await screen.findByText('Thanks for sharing! You\'ve earned a discount on your next purchase.')).toBeInTheDocument()
  })
})
