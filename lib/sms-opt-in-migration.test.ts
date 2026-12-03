import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261202233945_sms_opt_in_verification_gate.sql'), 'utf8')
const tables = ['sms_opt_in_evidence', 'sms_opt_in_challenges', 'sms_opt_in_receipts', 'sms_recipient_approval_receipts']

describe('SMS opt-in migration static security gate', () => {
  it('enables RLS and revokes default public grants on every new table', () => {
    for (const table of tables) {
      expect(sql).toContain(`create table public.${table}`)
      expect(sql).toContain(`alter table public.${table} enable row level security`)
      expect(sql).toContain(`revoke all on public.${table} from public, anon, authenticated, service_role`)
    }
  })

  it('keeps service-only access, immutable receipts, and disabled execution', () => {
    expect(sql).not.toMatch(/grant\s+[^;]+\s+to\s+(?:anon|authenticated)\b/i)
    expect(sql).not.toMatch(/security\s+definer/i)
    expect(sql).not.toMatch(/create\s+policy/i)
    expect(sql).toContain('send_eligible boolean not null default false check (send_eligible = false)')
    expect(sql).toContain('provider_submission_enabled boolean not null default false check (provider_submission_enabled = false)')
    expect(sql).toContain('create unique index sms_opt_in_one_verified_receipt_per_challenge')
    expect(sql).not.toMatch(/grant\s+update\s+on\s+public\.sms_opt_in_evidence/i)
  })
})
