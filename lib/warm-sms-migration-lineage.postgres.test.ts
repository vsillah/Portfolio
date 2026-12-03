import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const directory = 'supabase/migrations'
const inboundVersion = '20261203020028_warm_sms_telnyx_inbound_compliance.sql'
const indexVersion = '20261203035800_warm_sms_stop_event_covering_index.sql'
const inboundSql = readFileSync(`${directory}/${inboundVersion}`, 'utf8')
const indexSql = readFileSync(`${directory}/${indexVersion}`, 'utf8')
const profileId = '11111111-1111-4111-8111-111111111111'
const duplicateProfileId = '22222222-2222-4222-8222-222222222222'
const eventId = '33333333-3333-4333-8333-333333333333'
const messageId = '44444444-4444-4444-8444-444444444444'
const fingerprint = 'a'.repeat(64)

describe('warm SMS migration lineage and index', () => {
  it('binds the staging receipt to one unchanged repository SQL version', () => {
    const files = readdirSync(directory).filter((name) => name.endsWith('_warm_sms_telnyx_inbound_compliance.sql'))
    expect(files).toEqual([inboundVersion])
    expect(createHash('sha256').update(inboundSql).digest('hex'))
      .toBe('7e12ef15c7a0f4b06d741dc6aff52d2769a9cdb485067688642041cc31528dcd')
    expect(inboundVersion < indexVersion).toBe(true)
  })

  it('adds only the covering index and preserves private, provider-free STOP suppression', async () => {
    const db = new PGlite()
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
        create table public.outreach_queue(id uuid primary key, contact_submission_id bigint, status text);`)
      await db.exec(inboundSql)

      await db.exec('begin')
      await db.exec(indexSql)
      expect((await db.query(`select indexname from pg_indexes where schemaname = 'public'
        and tablename = 'warm_sms_phone_suppressions' and indexname = 'warm_sms_phone_suppressions_first_stop_event_idx'`)).rowCount).toBe(1)
      await db.exec('rollback')
      expect((await db.query(`select indexname from pg_indexes where schemaname = 'public'
        and tablename = 'warm_sms_phone_suppressions' and indexname = 'warm_sms_phone_suppressions_first_stop_event_idx'`)).rowCount).toBe(0)

      await db.exec(indexSql)
      const indexes = await db.query<{ indexdef: string }>(`select indexdef from pg_indexes
        where schemaname = 'public' and tablename = 'warm_sms_phone_suppressions'
          and indexname = 'warm_sms_phone_suppressions_first_stop_event_idx'`)
      expect(indexes.rows).toHaveLength(1)
      expect(indexes.rows[0].indexdef).toMatch(/USING btree \(first_stop_event_id\)$/)
      expect(indexSql.replace(/--[^\n]*\n/g, '').trim()).toMatch(/^create index [\s\S]*\(first_stop_event_id\);$/i)

      const access = await db.query<{ name: string; rls: boolean; anon: boolean; authenticated: boolean; service: boolean }>(`
        select c.relname as name, c.relrowsecurity as rls,
          has_table_privilege('anon', c.oid, 'SELECT') as anon,
          has_table_privilege('authenticated', c.oid, 'SELECT') as authenticated,
          has_table_privilege('service_role', c.oid, 'SELECT') as service
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname in
          ('warm_sms_telnyx_profile_binding','warm_sms_telnyx_inbound_events','warm_sms_phone_suppressions','warm_sms_send_claims')
        order by c.relname`)
      expect(access.rows).toHaveLength(4)
      expect(access.rows.every((row) => row.rls && !row.anon && !row.authenticated && !row.service)).toBe(true)

      await db.query(`insert into public.warm_sms_telnyx_profile_binding(assigned_profile_id,rejected_duplicate_profile_id)
        values ($1,$2)`, [profileId, duplicateProfileId])
      await db.exec('set role service_role')
      expect((await db.query<{ result: string }>(`select public.warm_sms_ingest_telnyx_event(
        $1::uuid,$2::uuid,$3::uuid,now(),'stop',null,$4,$5) as result`,
      [eventId, profileId, messageId, fingerprint, 'b'.repeat(64)])).rows[0].result).toBe('recorded')
      expect((await db.query<{ result: string }>(`select public.warm_sms_claim_send_if_clear(
        $1::uuid,1,'synthetic-queue',$2,'synthetic-idempotency-key') as result`,
      [profileId, fingerprint])).rows[0].result).toBe('suppressed')
      await db.exec('reset role')
      expect((await db.query('select 1 from public.warm_sms_phone_suppressions')).rowCount).toBe(1)
      expect((await db.query('select 1 from public.warm_sms_send_claims')).rowCount).toBe(0)
      await db.exec('set role anon')
      await expect(db.query('select 1 from public.warm_sms_phone_suppressions')).rejects.toThrow()
      await expect(db.query(`select public.warm_sms_claim_send_if_clear(
        $1::uuid,1,'synthetic-queue',$2,'synthetic-idempotency-key')`,
      [profileId, fingerprint])).rejects.toThrow()
    } finally {
      await db.close()
    }
  })
})
