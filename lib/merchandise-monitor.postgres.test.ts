import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const migration = readFileSync('supabase/migrations/20261207205157_merchandise_fulfillment_monitor.sql', 'utf8')
const baselineTransactionMigration = readFileSync('supabase/migrations/20261211153000_merchandise_monitor_baseline_transaction.sql', 'utf8')
const hash = 'a'.repeat(64)
async function fixture() {
  const db = new PGlite()
  await db.exec(`
    create schema auth; create table auth.users(id uuid primary key);
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create table public.orders(
      id bigint primary key,
      final_amount numeric,
      stripe_payment_intent_id text
    );
    create table public.merchandise_recovery_evidence(
      order_id bigint,
      payment_outcome text,
      payment_intent_fingerprint text,
      created_at timestamptz default now()
    );
    create table public.merchandise_fulfillment_jobs(order_id bigint primary key references public.orders(id));
    grant select on public.orders, public.merchandise_recovery_evidence to service_role;
    grant select on public.merchandise_fulfillment_jobs to service_role;
  `)
  await db.exec(migration)
  await db.exec(baselineTransactionMigration)
  // PGlite requires UPDATE for FOR KEY SHARE; production service_role has it.
  await db.exec('grant select, update on public.orders, public.merchandise_recovery_evidence to service_role')
  return db
}

describe('merchandise monitor migration', () => {
  it('uses RLS, least privilege, immutable evidence and no client access', async () => {
    const db = await fixture()
    try {
      for (const table of ['merchandise_monitor_payment_baselines','merchandise_monitor_checkpoints',
        'merchandise_monitor_incident_events','merchandise_monitor_cursor','merchandise_monitor_carrier_evidence']) {
        const { rows } = await db.query<{ rls: boolean }>(
          `select relrowsecurity as rls from pg_class where oid=('public.' || $1)::regclass`, [table])
        expect(rows[0].rls).toBe(true)
        for (const role of ['anon', 'authenticated']) {
          const result = await db.query<{ allowed: boolean }>(
            `select has_table_privilege($1,'public.' || $2,'SELECT') as allowed`, [role, table])
          expect(result.rows[0].allowed).toBe(false)
        }
      }
      for (const role of ['anon', 'authenticated']) {
        const result = await db.query<{ allowed: boolean }>(
          `select has_function_privilege($1,'public.record_merchandise_monitor_observation(bigint,bigint,text,text,text,text[],boolean,boolean)','EXECUTE') as allowed`, [role])
        expect(result.rows[0].allowed).toBe(false)
      }
      expect((await db.query<{ allowed: boolean }>(`select has_table_privilege('service_role','public.merchandise_monitor_incident_events','DELETE') as allowed`)).rows[0].allowed).toBe(false)
      expect((await db.query<{ allowed: boolean }>(`select has_function_privilege('service_role','public.record_merchandise_monitor_payment_baselines(jsonb)','EXECUTE') as allowed`)).rows[0].allowed).toBe(true)
      expect((await db.query<{ allowed: boolean }>(`select has_function_privilege('anon','public.record_merchandise_monitor_payment_baselines(jsonb)','EXECUTE') as allowed`)).rows[0].allowed).toBe(false)
    } finally { await db.close() }
  })

  it('serializes repeated observations, resolves only verified parity, and leaves no fixture rows', async () => {
    const db = await fixture()
    try {
      await db.exec('begin')
      await db.exec(`insert into public.orders(id) values(12); insert into public.merchandise_fulfillment_jobs(order_id) values(12);`)
      await db.exec('set role service_role')
      const call = (codes: string[], parity: boolean) => db.query<{ changes: number }>(
        `select public.record_merchandise_monitor_observation(12,77,'inprocess',$1,null,$2::text[],false,$3) as changes`,
        [hash, codes, parity])
      expect((await call(['stale_processing'], false)).rows[0].changes).toBe(1)
      expect((await call(['stale_processing'], false)).rows[0].changes).toBe(0)
      expect((await call([], false)).rows[0].changes).toBe(0)
      expect((await call([], true)).rows[0].changes).toBe(1)
      expect((await call([], true)).rows[0].changes).toBe(0)
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_monitor_incident_events')).rowCount).toBe(2)
      await db.exec('rollback')
      expect((await db.query('select 1 from public.merchandise_monitor_incident_events')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_monitor_checkpoints')).rowCount).toBe(0)
    } finally { await db.close() }
  })

  it('accepts one atomic batch and rolls back the whole batch on mismatch', async () => {
    const db = await fixture()
    try {
      const digest = 'b'.repeat(64)
      await db.exec(`
        insert into public.orders(id,final_amount,stripe_payment_intent_id) values (21,20,'pi_21'),(22,21,'pi_22');
        insert into public.merchandise_recovery_evidence(order_id,payment_outcome,payment_intent_fingerprint)
        values (21,'captured_no_refund_no_dispute','fp-21'),(22,'captured_no_refund_no_dispute','fp-22');
        set role service_role;
      `)
      const batch = JSON.stringify([
        { order_id: 21, payment_intent_digest: digest, approved_total_cents: 2000, currency: 'USD', item_digest: digest, recipient_digest: digest },
        { order_id: 22, payment_intent_digest: digest, approved_total_cents: 2100, currency: 'USD', item_digest: digest, recipient_digest: digest },
      ])
      expect((await db.query<{ accepted: number }>(`select public.record_merchandise_monitor_payment_baselines($1::jsonb) as accepted`, [batch])).rows[0].accepted).toBe(2)
      expect((await db.query(`select 1 from public.merchandise_monitor_payment_baselines`)).rowCount).toBe(2)
      await db.exec('begin')
      await expect(db.query(`select public.record_merchandise_monitor_payment_baselines($1::jsonb)`, [JSON.stringify([
        { ...JSON.parse(batch)[0] },
        { ...JSON.parse(batch)[1], approved_total_cents: 2199 },
      ])])).rejects.toThrow('Merchandise payment amount evidence mismatch')
      await db.exec('rollback')
      expect((await db.query(`select 1 from public.merchandise_monitor_payment_baselines`)).rowCount).toBe(2)
    } finally { await db.close() }
  })
})
