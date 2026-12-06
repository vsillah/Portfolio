import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const original = readFileSync('supabase/migrations/20261205145649_merchandise_address_qualification_receipts.sql', 'utf8')
const renewal = readFileSync('supabase/migrations/20261206000606_merchandise_review_successor_dedupe.sql', 'utf8')

describe('merchandise review successor migration', () => {
  it('retains historical requests and access controls, enforces successor uniqueness, and rolls back cleanly', async () => {
    const db = new PGlite()
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
        create schema auth; create table auth.users(id uuid primary key);
        create table public.orders(id bigint primary key);`)
      await db.exec(original)
      await db.exec(`insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111');
        insert into public.merchandise_address_review_requests
          (id,customer_id,address,cart,address_fingerprint,cart_fingerprint)
          values ('22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111','{}','{}',repeat('a',64),repeat('b',64));
        insert into public.merchandise_address_qualification_receipts
          (id,request_id,customer_id,address_fingerprint,cart_fingerprint,source,
           reviewer_id,evidence_reference,idempotency_key,expires_at)
          values ('33333333-3333-4333-8333-333333333333',
            '22222222-2222-4222-8222-222222222222',
            '11111111-1111-4111-8111-111111111111',repeat('a',64),repeat('b',64),
            'manual','11111111-1111-4111-8111-111111111111',
            'fixture-evidence','44444444-4444-4444-8444-444444444444',now() + interval '1 hour');`)
      const before = (await db.query('select * from public.merchandise_address_review_requests')).rows
      const beforeReceipts = (await db.query('select * from public.merchandise_address_qualification_receipts')).rows
      const access = async () => (await db.query(`select c.relrowsecurity, c.relforcerowsecurity,
          c.relacl::text, p.polname, t.tgname,
          has_table_privilege('anon', c.oid, 'SELECT') as anon_select,
          has_table_privilege('authenticated', c.oid, 'INSERT') as authenticated_insert
        from pg_class c
        left join pg_policy p on p.polrelid = c.oid
        left join pg_trigger t on t.tgrelid = c.oid and not t.tgisinternal
        where c.oid = 'public.merchandise_address_review_requests'::regclass`)).rows
      const beforeAccess = await access()
      expect(beforeAccess).toHaveLength(1)
      expect(beforeAccess[0]).toMatchObject({ relrowsecurity: true, anon_select: false, authenticated_insert: false })

      await db.exec('begin')
      await db.exec(renewal)
      expect((await db.query('select id, customer_id, address, cart, address_fingerprint, cart_fingerprint, created_at, expires_at from public.merchandise_address_review_requests')).rows)
        .toEqual(before)
      expect(await access()).toEqual(beforeAccess)
      expect((await db.query('select * from public.merchandise_address_qualification_receipts')).rows).toEqual(beforeReceipts)
      await db.exec('savepoint immutable_history')
      await expect(db.exec(`update public.merchandise_address_qualification_receipts
        set evidence_reference = 'changed-history'`)).rejects.toThrow('Qualification evidence is append-only')
      await db.exec('rollback to savepoint immutable_history')
      const key = 'c'.repeat(64)
      const insert = `insert into public.merchandise_address_review_requests
        (customer_id,address,cart,address_fingerprint,cart_fingerprint,request_key)
        values ('11111111-1111-4111-8111-111111111111','{}','{}',repeat('a',64),repeat('b',64),'${key}')`
      await db.exec(insert)
      await db.exec('savepoint duplicate_attempt')
      await expect(db.exec(insert)).rejects.toThrow()
      await db.exec('rollback to savepoint duplicate_attempt')
      expect((await db.query(`select count(*)::int as count from public.merchandise_address_review_requests where request_key = '${key}'`)).rows)
        .toEqual([{ count: 1 }])
      await db.exec('rollback')
      expect((await db.query('select * from public.merchandise_address_review_requests')).rows).toEqual(before)
      expect((await db.query('select * from public.merchandise_address_qualification_receipts')).rows).toEqual(beforeReceipts)
      expect(await access()).toEqual(beforeAccess)
      expect((await db.query(`select 1 from information_schema.columns where table_schema='public'
        and table_name='merchandise_address_review_requests' and column_name='request_key'`)).rowCount).toBe(0)
    } finally {
      await db.close()
    }
  })
})
