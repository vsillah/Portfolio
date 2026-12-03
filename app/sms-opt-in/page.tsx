import type { Metadata } from 'next'
import SmsInvitationRedemptionQa from '@/components/SmsInvitationRedemptionQa'

export const metadata: Metadata = {
  title: 'SMS opt-in | AmaduTown',
  description: 'Review AmaduTown SMS consent terms and the current verification status.',
}

export default function SmsOptInPage({ searchParams }: { searchParams?: { qa?: string } }) {
  return <SmsInvitationRedemptionQa synthetic={process.env.NODE_ENV === 'development' && searchParams?.qa === '1'} />
}
