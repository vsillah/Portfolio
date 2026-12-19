// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(new URL('../supabase/migrations/20261217143000_add_facebook_research_platform.sql', import.meta.url), 'utf8')

describe('Facebook research platform migration contract', () => {
  it('is additive, locked, exact-definition guarded, and replay-safe', () => {
    expect(migration).toContain('DO $migration$')
    expect(migration).toContain('LOCK TABLE public.social_content_research_packets IN SHARE ROW EXCLUSIVE MODE')
    expect(migration).toContain('social_content_research_packets_platform_check')
    expect(migration).toContain("'facebook'::text")
    expect(migration).toContain('constraint_definition <> expected_definition')
    expect(migration).toContain('IF constraint_definition = desired_definition THEN')
    expect(migration).not.toMatch(/ILIKE|regexp_matches/)
    expect(migration).not.toMatch(/UPDATE public\.social_content_research_packets|DELETE FROM public\.social_content_research_packets/)
  })
})
