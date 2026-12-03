import type { Metadata } from 'next'
import SmsOptInPreparation from '@/components/SmsOptInPreparation'

export const metadata: Metadata = {
  title: 'SMS opt-in | AmaduTown',
  description: 'Review AmaduTown SMS consent terms and the current verification status.',
}

export default function SmsOptInPage() {
  return <SmsOptInPreparation />
}
