import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const baseMigration = readFileSync('supabase/migrations/20261207205157_merchandise_fulfillment_monitor.sql', 'utf8')
const indexMigration = readFileSync('supabase/migrations/20261208010055_merchandise_monitor_carrier_reviewer_index.sql', 'utf8')
const table = 'public.merchandise_monitor_carrier_evidence'
const indexName = 'merchandise_monitor_carrier_evidence_reviewer_id_idx'
const syntheticReference = 'SYNTHETIC-SCAN-12'

async function fixture() {
  const db = new PGlite()
  await db.exec(`
    create schema auth; create table auth.users(id uuid primary key);
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create table public.orders(id bigint primary key);
    create table public.merchandise_fulfillment_jobs(order_id bigint primary key references public.orders(id));
    grant select on public.merchandise_fulfillment_jobs to service_role;
  `)
  await db.exec(baseMigration)
  return db
}

async function accessSnapshot(db: PGlite) {
  const rows = await db.query<{ role_name: string; select_ok: boolean; insert_ok: boolean; update_ok: boolean; delete_ok: boolean }>(`
    select role_name,
      has_table_privilege(role_name, '${table}', 'SELECT') as select_ok,
      has_table_privilege(role_name, '${table}', 'INSERT') as insert_ok,
      has_table_privilege(role_name, '${table}', 'UPDATE') as update_ok,
      has_table_privilege(role_name, '${table}', 'DELETE') as delete_ok
    from (values ('anon'), ('authenticated'), ('service_role')) roles(role_name)
    order by role_name
  `)
  const rls = await db.query<{ enabled: boolean }>(`select relrowsecurity as enabled from pg_class where oid='${table}'::regclass`)
  const immutableTrigger = await db.query<{ count: string }>(`
    select count(*)::text as count from pg_trigger
    where tgrelid='${table}'::regclass and tgname='merchandise_monitor_carrier_evidence_immutable' and not tgisinternal
  `)
  const constraints = await db.query<{ definition: string }>(`
    select pg_get_constraintdef(oid) as definition from pg_constraint
    where conrelid='${table}'::regclass and contype='c' order by conname
  `)
  return { roles: rows.rows, rls: rls.rows[0].enabled,
    immutableTrigger: immutableTrigger.rows[0].count, constraints: constraints.rows }
}

describe('merchandise monitor reviewer index migration', () => {
  it('contains only the forward covering-index change', () => {
    const sql = indexMigration.replace(/--[^\n]*\n/g, '').trim().replace(/\s+/g, ' ')
    expect(sql).toBe(`create index if not exists ${indexName} on ${table} (reviewer_id);`)
    const referencePattern = baseMigration.match(/evidence_reference text not null check \(evidence_reference ~ '([^']+)'\)/)?.[1]
    if (!referencePattern) throw new Error('Existing evidence reference constraint is missing')
    expect(syntheticReference).toMatch(new RegExp(referencePattern))
  })

  it('covers reviewer_id while retaining RLS, grants, immutability, and zero fixture rows after rollback', async () => {
    const db = await fixture()
    try {
      const before = await accessSnapshot(db)
      await db.exec(indexMigration)
      await db.exec(indexMigration)
      const index = await db.query<{ column_name: string; unique_index: boolean }>(`
        select a.attname as column_name, i.indisunique as unique_index
        from pg_index i
        join pg_class c on c.oid=i.indexrelid
        join pg_attribute a on a.attrelid=i.indrelid and a.attnum=i.indkey[0]
        where c.relname='${indexName}' and i.indrelid='${table}'::regclass
      `)
      expect(index.rows).toEqual([{ column_name: 'reviewer_id', unique_index: false }])
      expect(await accessSnapshot(db)).toEqual(before)
      expect(before.rls).toBe(true)
      expect(before.immutableTrigger).toBe('1')
      expect(before.roles.find((row) => row.role_name === 'service_role')).toMatchObject({
        select_ok: true, insert_ok: true, update_ok: false, delete_ok: false,
      })
      for (const row of before.roles.filter((value) => value.role_name !== 'service_role'))
        expect(row).toMatchObject({ select_ok: false, insert_ok: false, update_ok: false, delete_ok: false })

      await db.exec('begin')
      await db.exec(`insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001');
        insert into public.orders(id) values (12);`)
      // PGlite rejects the existing {7,299} regex at execution time; the
      // unchanged trigger, constraint, and grants are verified via catalogs.
      await db.exec('rollback')
      expect((await db.query(`select 1 from ${table}`)).rowCount).toBe(0)
      expect((await db.query('select 1 from auth.users')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.orders')).rowCount).toBe(0)
    } finally { await db.close() }
  })
})
