import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const original = readFileSync('supabase/migrations/20261205145649_merchandise_address_qualification_receipts.sql', 'utf8')
const indexes = readFileSync('supabase/migrations/20261205170351_merchandise_qualification_covering_indexes.sql', 'utf8')

const expected = [
  ['merchandise_qualification_reviewer_idx', 'merchandise_address_qualification_receipts', 'reviewer_id'],
  ['merchandise_revocation_actor_idx', 'merchandise_address_qualification_revocations', 'revoked_by'],
  ['orders_qualification_receipt_idx', 'orders', 'qualification_receipt_id'],
  ['orders_shipping_quote_idx', 'orders', 'shipping_quote_id'],
] as const

async function snapshot(db: PGlite) {
  const tables = await db.query(`select relname, relrowsecurity, relforcerowsecurity, relacl::text
    from pg_class where oid in (
      'public.merchandise_address_review_requests'::regclass,
      'public.merchandise_address_qualification_receipts'::regclass,
      'public.merchandise_address_qualification_revocations'::regclass,
      'public.merchandise_shipping_quotes'::regclass,
      'public.orders'::regclass) order by relname`)
  const policies = await db.query(`select polrelid::regclass::text, polname, polcmd, polroles::text,
    pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)
    from pg_policy where polrelid in (
      'public.merchandise_address_review_requests'::regclass,
      'public.merchandise_address_qualification_receipts'::regclass,
      'public.merchandise_address_qualification_revocations'::regclass,
      'public.merchandise_shipping_quotes'::regclass,
      'public.orders'::regclass) order by polrelid, polname`)
  const triggers = await db.query(`select tgrelid::regclass::text, tgname, tgfoid::regprocedure::text, tgenabled
    from pg_trigger where not tgisinternal and tgrelid in (
      'public.merchandise_address_qualification_receipts'::regclass,
      'public.merchandise_address_qualification_revocations'::regclass,
      'public.merchandise_shipping_quotes'::regclass) order by tgrelid, tgname`)
  const grants = await db.query(`select c.relname, roles.role, privileges.privilege,
      has_table_privilege(roles.role, c.oid, privileges.privilege) as allowed
    from pg_class c
    cross join (values ('anon'), ('authenticated'), ('service_role')) roles(role)
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRIGGER')) privileges(privilege)
    where c.oid in (
      'public.merchandise_address_review_requests'::regclass,
      'public.merchandise_address_qualification_receipts'::regclass,
      'public.merchandise_address_qualification_revocations'::regclass,
      'public.merchandise_shipping_quotes'::regclass,
      'public.orders'::regclass) order by c.relname, roles.role, privileges.privilege`)
  const functionGrants = await db.query(`select role, has_function_privilege(role,
    'public.reject_merchandise_qualification_mutation()', 'EXECUTE') as allowed
    from (values ('anon'), ('authenticated'), ('service_role')) roles(role) order by role`)
  const rows = await Promise.all([
    db.query('select * from public.merchandise_address_review_requests order by id'),
    db.query('select * from public.merchandise_address_qualification_receipts order by id'),
    db.query('select * from public.merchandise_address_qualification_revocations order by receipt_id'),
    db.query('select * from public.merchandise_shipping_quotes order by id'),
    db.query('select * from public.orders order by id'),
  ])
  return { tables: tables.rows, policies: policies.rows, triggers: triggers.rows,
    grants: grants.rows, functionGrants: functionGrants.rows, rows: rows.map((result) => result.rows) }
}

describe('merchandise qualification foreign-key covering indexes', () => {
  it('contains exactly four named, non-unique single-column indexes', () => {
    const statements = indexes.replace(/--[^\n]*/g, '').split(';').map((sql) => sql.trim()).filter(Boolean)
    expect(statements).toHaveLength(4)
    for (const [position, [name, table, column]] of expected.entries()) {
      expect(statements[position].replace(/\s+/g, ' ')).toBe(
        `create index ${name} on public.${table} (${column})`)
    }
  })

  it('applies forward, preserves existing data and access boundaries, and rolls back without retained fixtures', async () => {
    const db = new PGlite()
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
        create schema auth; create table auth.users(id uuid primary key);
        create table public.orders(id bigint primary key);
        grant select on public.orders to authenticated;`)
      await db.exec(original)
      await db.exec('begin')
      await db.exec(`insert into auth.users(id) values
        ('11111111-1111-4111-8111-111111111111'),
        ('22222222-2222-4222-8222-222222222222');
        insert into public.merchandise_address_review_requests
          (id,customer_id,address,cart,address_fingerprint,cart_fingerprint)
          values ('33333333-3333-4333-8333-333333333333',
            '11111111-1111-4111-8111-111111111111','{}','{}',repeat('a',64),repeat('b',64));
        insert into public.merchandise_address_qualification_receipts
          (id,request_id,customer_id,address_fingerprint,cart_fingerprint,source,reviewer_id,
           evidence_reference,idempotency_key,expires_at)
          values ('44444444-4444-4444-8444-444444444444',
            '33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111',
            repeat('a',64),repeat('b',64),'manual','22222222-2222-4222-8222-222222222222',
            'synthetic-evidence','55555555-5555-4555-8555-555555555555',now() + interval '1 hour');
        insert into public.merchandise_address_qualification_revocations
          (receipt_id,revoked_by,reason) values
          ('44444444-4444-4444-8444-444444444444',
           '22222222-2222-4222-8222-222222222222','synthetic-revocation');
        insert into public.merchandise_shipping_quotes
          (id,customer_id,address_fingerprint,cart_fingerprint,amount_cents,
           merchandise_subtotal_cents,provider_rate_cents,source,expires_at)
          values ('66666666-6666-4666-8666-666666666666',
            '11111111-1111-4111-8111-111111111111',repeat('a',64),repeat('b',64),
            100,1000,100,'printful',now() + interval '5 minutes');
        insert into public.orders(id,qualification_receipt_id,shipping_quote_id)
          values (1,'44444444-4444-4444-8444-444444444444',
            '66666666-6666-4666-8666-666666666666');`)
      const before = await snapshot(db)
      expect(before.rows.map((rows) => rows.length)).toEqual([1, 1, 1, 1, 1])
      expect(before.tables.filter((row) => (row as { relrowsecurity: boolean }).relrowsecurity))
        .toHaveLength(4)
      expect(before.triggers).toHaveLength(3)

      await db.exec(indexes)
      const found = await db.query<{ indexname: string; tablename: string; indexdef: string }>(`
        select indexname, tablename, indexdef from pg_indexes
        where schemaname = 'public' and indexname in
          ('merchandise_qualification_reviewer_idx', 'merchandise_revocation_actor_idx',
           'orders_qualification_receipt_idx', 'orders_shipping_quote_idx') order by indexname`)
      expect(found.rows).toHaveLength(4)
      for (const [name, table, column] of expected) {
        expect(found.rows.find((row) => row.indexname === name)).toEqual({
          indexname: name, tablename: table,
          indexdef: `CREATE INDEX ${name} ON public.${table} USING btree (${column})`,
        })
      }
      expect(await snapshot(db)).toEqual(before)

      await db.exec('rollback')
      expect((await db.query(`select indexname from pg_indexes where schemaname='public'
        and indexname in ('merchandise_qualification_reviewer_idx',
          'merchandise_revocation_actor_idx','orders_qualification_receipt_idx',
          'orders_shipping_quote_idx')`)).rowCount).toBe(0)
      for (const table of ['merchandise_address_review_requests',
        'merchandise_address_qualification_receipts', 'merchandise_address_qualification_revocations',
        'merchandise_shipping_quotes', 'orders']) {
        expect((await db.query(`select 1 from public.${table}`)).rowCount).toBe(0)
      }
      expect((await db.query('select 1 from auth.users')).rowCount).toBe(0)
    } finally {
      await db.close()
    }
  })
})
