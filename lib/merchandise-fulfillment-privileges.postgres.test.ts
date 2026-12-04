import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const original = readFileSync('supabase/migrations/20261204041935_merchandise_fulfillment_receipts.sql', 'utf8')
const repair = readFileSync('supabase/migrations/20261204121745_merchandise_fulfillment_least_privilege.sql', 'utf8')

async function database() {
  const db = new PGlite()
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create table public.orders (
      id bigint primary key, status text not null, printful_order_id bigint,
      fulfillment_status text
    );
    create table public.product_variants (id bigint primary key);
    grant select, update on public.orders to service_role;
  `)
  await db.exec(original)
  // Reproduce the broad existing ACLs independently of the explicit grants in
  // the original migration. This fixture never reaches a hosted database.
  await db.exec(`
    grant all privileges on public.merchandise_fulfillment_jobs,
      public.merchandise_fulfillment_receipts to service_role;
    grant all privileges on sequence public.merchandise_fulfillment_receipts_id_seq
      to anon, authenticated, service_role;
  `)
  return db
}

async function tablePrivileges(db: PGlite, name: string, role: string) {
  const result = await db.query<{ privilege: string; allowed: boolean }>(`
    select privilege, has_table_privilege($1, 'public.' || $2, privilege) as allowed
    from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) privilege
    order by privilege`, [role, name])
  return Object.fromEntries(result.rows.map(({ privilege, allowed }) => [privilege, allowed]))
}

async function sequencePrivileges(db: PGlite, role: string) {
  const result = await db.query<{ privilege: string; allowed: boolean }>(`
    select privilege, has_sequence_privilege($1,
      'public.merchandise_fulfillment_receipts_id_seq', privilege) as allowed
    from unnest(array['USAGE','SELECT','UPDATE']) privilege
    order by privilege`, [role])
  return Object.fromEntries(result.rows.map(({ privilege, allowed }) => [privilege, allowed]))
}

describe('merchandise fulfillment least-privilege migration', () => {
  it('narrows both tables and the identity sequence, retains RLS and function execution boundaries, and is idempotent', async () => {
    const db = await database()
    try {
      await db.exec(repair)
      const expectedJobs = { SELECT: true, INSERT: true, UPDATE: true, DELETE: false,
        TRUNCATE: false, REFERENCES: false, TRIGGER: false, MAINTAIN: false }
      const expectedReceipts = { ...expectedJobs, UPDATE: false }
      expect(await tablePrivileges(db, 'merchandise_fulfillment_jobs', 'service_role')).toEqual(expectedJobs)
      expect(await tablePrivileges(db, 'merchandise_fulfillment_receipts', 'service_role')).toEqual(expectedReceipts)
      for (const role of ['anon', 'authenticated']) {
        expect(Object.values(await tablePrivileges(db, 'merchandise_fulfillment_jobs', role)).every((value) => !value)).toBe(true)
        expect(Object.values(await tablePrivileges(db, 'merchandise_fulfillment_receipts', role)).every((value) => !value)).toBe(true)
        expect(await sequencePrivileges(db, role)).toEqual({ USAGE: false, SELECT: false, UPDATE: false })
      }
      expect(await sequencePrivileges(db, 'service_role')).toEqual({ USAGE: true, SELECT: true, UPDATE: false })

      const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(`
        select relname, relrowsecurity from pg_class where oid in (
          'public.merchandise_fulfillment_jobs'::regclass,
          'public.merchandise_fulfillment_receipts'::regclass) order by relname`)
      expect(rls.rows).toHaveLength(2)
      expect(rls.rows.every(({ relrowsecurity }) => relrowsecurity)).toBe(true)
      for (const signature of [
        'claim_merchandise_fulfillment(bigint)',
        'finish_merchandise_fulfillment(bigint,bigint,text,text)',
        'block_merchandise_fulfillment(bigint,text)',
        'record_merchandise_tracking(bigint,bigint)',
      ]) {
        for (const role of ['anon', 'authenticated']) {
          const { rows } = await db.query<{ allowed: boolean }>(
            `select has_function_privilege($1, 'public.' || $2, 'EXECUTE') as allowed`, [role, signature])
          expect(rows[0].allowed).toBe(false)
        }
        const { rows } = await db.query<{ allowed: boolean }>(
          `select has_function_privilege('service_role', 'public.' || $1, 'EXECUTE') as allowed`, [signature])
        expect(rows[0].allowed).toBe(true)
      }
      await db.exec(repair)
      expect(await tablePrivileges(db, 'merchandise_fulfillment_jobs', 'service_role')).toEqual(expectedJobs)
      expect(await tablePrivileges(db, 'merchandise_fulfillment_receipts', 'service_role')).toEqual(expectedReceipts)
    } finally {
      await db.close()
    }
  })

  it('preserves the service-role claim, finish, block, and tracking lifecycle with zero retained fixture rows', async () => {
    const db = await database()
    try {
      await db.exec(repair)
      await db.exec('begin')
      await db.exec(`insert into public.orders (id,status,fulfillment_contract_version)
        values (1,'completed',1),(2,'completed',1),(3,'pending',1)`)
      await db.exec('set role service_role')
      expect((await db.query<{ value: boolean }>(
        'select public.claim_merchandise_fulfillment(1) as value')).rows[0].value).toBe(true)
      expect((await db.query<{ value: boolean }>(
        'select public.claim_merchandise_fulfillment(1) as value')).rows[0].value).toBe(false)
      expect((await db.query<{ value: boolean }>(
        "select public.finish_merchandise_fulfillment(1,700,'pending',null) as value")).rows[0].value).toBe(true)
      expect((await db.query<{ value: boolean }>(
        "select public.record_merchandise_tracking(1,700) as value")).rows[0].value).toBe(true)
      expect((await db.query<{ value: boolean }>(
        "select public.block_merchandise_fulfillment(2,'shipping_incomplete') as value")).rows[0].value).toBe(true)
      expect((await db.query<{ value: boolean }>(
        'select public.claim_merchandise_fulfillment(3) as value')).rows[0].value).toBe(false)
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_fulfillment_jobs')).rowCount).toBe(2)
      expect((await db.query('select 1 from public.merchandise_fulfillment_receipts')).rowCount).toBe(4)
      await db.exec('rollback')
      expect((await db.query('select 1 from public.orders')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_fulfillment_jobs')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_fulfillment_receipts')).rowCount).toBe(0)
    } finally {
      await db.close()
    }
  })

  it('rolls back a claim atomically when receipt insertion fails', async () => {
    const db = await database()
    try {
      await db.exec(repair)
      await db.exec(`insert into public.orders (id,status,fulfillment_contract_version) values (1,'completed',1);
        create function public.reject_claim_receipt() returns trigger language plpgsql as $$
        begin raise exception 'synthetic receipt failure'; end $$;
        create trigger reject_claim_receipt before insert on public.merchandise_fulfillment_receipts
          for each row execute function public.reject_claim_receipt();`)
      await db.exec('set role service_role')
      await expect(db.query('select public.claim_merchandise_fulfillment(1)')).rejects.toThrow('synthetic receipt failure')
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_fulfillment_jobs')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_fulfillment_receipts')).rowCount).toBe(0)
    } finally {
      await db.close()
    }
  })
})
