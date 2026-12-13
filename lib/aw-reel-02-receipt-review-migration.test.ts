import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261212200000_aw_reel_02_receipt_review.sql', 'utf8')

describe('AW-REEL-02 receipt-review migration contract', () => {
  it('is additive, exact-record bound, immutable, service-role-only, and external-execution closed', () => {
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.social_content_receipt_review_receipts')
    expect(migration).toContain("CHECK (kind IN ('source','voice','framework','privacy','visual','challenger'))")
    expect(migration).toContain("'1a0d1218-a8de-4ee1-9587-bbd66917d389'::UUID")
    expect(migration).toContain("'f58a9fd41745c83681acb60fe74caa2eed66cba5'")
    expect(migration).toContain("'02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34'")
    expect(migration).toContain("'9353315a21d1f81bea1f7c747402f1918bc689abf0e7dd30146d8278ac4e1da7'")
    expect(migration).toContain("'6d8fe4fa9ea18ea78ef66ec642242e612a9b68b2e371ec390da20d969f234b95'")
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON public.social_content_receipt_review_receipts')
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.record_aw_reel_02_receipt_review')
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.record_aw_reel_02_receipt_review')
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.prepare_aw_reel_02_youtube_platform_submission_review')
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.prepare_aw_reel_02_youtube_platform_submission_review')
    expect(migration).toContain("'external_execution',false")
    expect(migration).toContain('external execution remains disabled')
  })
})
