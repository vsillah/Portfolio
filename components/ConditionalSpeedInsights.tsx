"use client";

import { usePathname } from "next/navigation";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { isInstagramHandoffReadinessFixturePath } from '@/lib/instagram-handoff-readiness-fixture'

export default function ConditionalSpeedInsights() {
  const pathname = usePathname();
  if (pathname === "/work/trumpet-trainer/recruitment" || pathname === "/admin/outreach/aca-review-qa" || pathname === "/admin/content/merchandise/historical-review" || pathname === "/sms-opt-in" || pathname === "/admin/outreach/sms-authorization-qa" || pathname === "/admin/outreach/sms-consent-qa" || pathname === "/admin/outreach/sms-invitation-control-qa" || isInstagramHandoffReadinessFixturePath(pathname)) return null;
  return <SpeedInsights />;
}
