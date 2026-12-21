'use client'

import ProtectedRoute from '@/components/ProtectedRoute'
import SocialLeadHandoffContent from '@/components/admin/outreach/SocialLeadHandoffContent'

export default function SocialLeadHandoffPage() {
  return <ProtectedRoute><SocialLeadHandoffContent /></ProtectedRoute>
}
