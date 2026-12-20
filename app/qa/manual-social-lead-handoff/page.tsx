import { notFound } from 'next/navigation'
import SocialLeadHandoffContent from '@/components/admin/outreach/SocialLeadHandoffContent'

export default function ManualSocialLeadHandoffQaPage() {
  if (process.env.NODE_ENV !== 'development') notFound()
  return <SocialLeadHandoffContent preview />
}
