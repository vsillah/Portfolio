import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261213050000_prepare_instagram_platform_submission_review.sql', 'utf8')

describe('Instagram platform-submission review migration contract', () => {
  it('defines an append-only six-receipt internal review path', () => {
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS public.social_content_platform_submission_receipts')
    expect(migration).toContain("receipt_kind TEXT NOT NULL CHECK (receipt_kind IN ('source', 'voice', 'framework', 'privacy', 'visual', 'challenger'))")
    expect(migration).toContain('UNIQUE (social_content_id, content_updated_at, receipt_kind)')
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON public.social_content_platform_submission_receipts')
    expect(migration).toContain('pg_advisory_xact_lock(hashtextextended(p_idempotency_key, 0))')
    expect(migration).toContain('p_calendar_item_id')
    expect(migration).toContain("v_item.platform IS DISTINCT FROM 'instagram'")
    expect(migration).toContain('jsonb_array_length(v_item.carousel_slides), 0) <> 8')
    expect(migration).toContain("Instagram visual receipt must bind all eight carousel asset hashes")
    expect(migration).toContain("'external_execution', false")
    expect(migration).not.toMatch(/net\.http|http_post|INSERT INTO public\.social_content_publishes/i)
  })
})
