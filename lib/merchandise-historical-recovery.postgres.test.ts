import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const fulfillment = readFileSync('supabase/migrations/20261204041935_merchandise_fulfillment_receipts.sql', 'utf8')
const recovery = readFileSync('supabase/migrations/20261206124937_merchandise_historical_recovery.sql', 'utf8')
const reviewer = '11111111-1111-4111-8111-111111111111'
const owner = '22222222-2222-4222-8222-222222222222'
const key = '33333333-3333-4333-8333-333333333333'
const noMatch = '44444444-4444-4444-8444-444444444444'
const draft = '55555555-5555-4555-8555-555555555555'

async function database() {
  const db = new PGlite()
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key);
    insert into auth.users(id) values ('${reviewer}'),('${owner}');
    create role anon; create role authenticated; create role service_role bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    create table public.orders (
      id bigint primary key, status text not null, stripe_payment_intent_id text,
      printful_order_id bigint, fulfillment_status text, shipping_address jsonb
    );
    create table public.order_items (order_id bigint references public.orders(id), product_id bigint);
    create table public.product_variants (id bigint primary key);
    grant select, update on public.orders to service_role;
    grant select on public.order_items to service_role;
  `)
  await db.exec(fulfillment)
  await db.exec(recovery)
  await db.exec(`
    insert into public.orders(id,status,stripe_payment_intent_id,shipping_address) values
      (1,'completed','pi_test_1234','{"city":"Somewhere"}'),
      (2,'completed','pi_test_5678','{"address1":"Road","city":"Town","country_code":"US","zip":"00000"}'),
      (3,'pending',null,'{}'),
      (4,'completed','pi_test_9999','{}');
    insert into public.order_items(order_id,product_id) values (1,11),(2,12),(3,13),(4,14);
    insert into public.merchandise_recovery_evidence
      (id,order_id,checked_scope,checked_at,expires_at,outcome,provider_fingerprint,evidence_digest,supplied_by)
      values
      ('${noMatch}',1,'portfolio-order-1',now()-interval '1 minute',now()+interval '20 minutes',
        'no_match',null,repeat('a',64),'${reviewer}'),
      ('${draft}',2,'portfolio-order-2',now()-interval '1 minute',now()+interval '20 minutes',
        'exactly_one_unconfirmed_draft',repeat('b',64),repeat('c',64),'${reviewer}');
  `)
  return db
}

async function open(db: PGlite, orderId: number, classification: string, evidenceId: string | null, idempotencyKey = key) {
  return db.query<{ value: string }>(
    'select public.open_merchandise_recovery_case($1,$2,$3,$4,$5,$6) as value',
    [orderId, classification, evidenceId, reviewer, owner, idempotencyKey])
}

describe('historical merchandise recovery migration', () => {
  it('keeps client roles and evidence production locked while service role may open cases', async () => {
    const db = await database()
    try {
      for (const role of ['anon', 'authenticated']) {
        for (const table of ['merchandise_recovery_evidence', 'merchandise_recovery_cases', 'merchandise_recovery_case_events']) {
          const { rows } = await db.query<{ allowed: boolean }>(
            "select has_table_privilege($1, 'public.' || $2, 'SELECT') as allowed", [role, table])
          expect(rows[0].allowed).toBe(false)
        }
        const { rows } = await db.query<{ allowed: boolean }>(
          "select has_function_privilege($1, 'public.open_merchandise_recovery_case(bigint,text,uuid,uuid,uuid,uuid)', 'EXECUTE') as allowed", [role])
        expect(rows[0].allowed).toBe(false)
      }
      const { rows } = await db.query<{ allowed: boolean }>(
        "select has_table_privilege('service_role','public.merchandise_recovery_evidence','INSERT') as allowed")
      expect(rows[0].allowed).toBe(false)
      const rls = await db.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where oid in
        ('public.merchandise_recovery_evidence'::regclass,'public.merchandise_recovery_cases'::regclass,
        'public.merchandise_recovery_case_events'::regclass)`)
      expect(rls.rows).toHaveLength(3)
      expect(rls.rows.every((row) => row.relrowsecurity)).toBe(true)
    } finally { await db.close() }
  })

  it('classifies only exact current evidence, remains idempotent, and prepares no provider call', async () => {
    const db = await database()
    try {
      await db.exec('begin')
      await db.exec('set role service_role')
      const a = (await open(db, 1, 'paid_missing_fulfillment_order', noMatch)).rows[0].value
      expect((await open(db, 1, 'paid_missing_fulfillment_order', noMatch)).rows[0].value).toBe(a)
      await db.exec('savepoint different_key')
      await expect(open(db, 1, 'paid_missing_fulfillment_order', noMatch,
        '99999999-9999-4999-8999-999999999999')).rejects.toThrow()
      await db.exec('rollback to savepoint different_key')
      const b = (await open(db, 2, 'existing_unconfirmed_provider_draft', draft,
        '66666666-6666-4666-8666-666666666666')).rows[0].value
      const c = (await open(db, 3, 'payment_incomplete_no_provider_order', null,
        '77777777-7777-4777-8777-777777777777')).rows[0].value
      expect((await db.query<{ value: boolean }>(
        'select public.prepare_merchandise_recovery_step($1,$2,$3) as value',
        [a, 'address_recovery_planned', reviewer])).rows[0].value).toBe(true)
      expect((await db.query<{ value: boolean }>(
        'select public.prepare_merchandise_recovery_step($1,$2,$3) as value',
        [b, 'draft_adoption_prepared', reviewer])).rows[0].value).toBe(true)
      expect((await db.query<{ value: boolean }>(
        'select public.prepare_merchandise_recovery_step($1,$2,$3) as value',
        [c, 'stale_checkout_cleanup_recommended', reviewer])).rows[0].value).toBe(true)
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(3)
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(6)
      expect((await db.query('select 1 from public.merchandise_fulfillment_jobs')).rowCount).toBe(0)
      expect((await db.query<{ printful_order_id: number | null }>('select printful_order_id from public.orders')).rows
        .every((row) => row.printful_order_id === null)).toBe(true)
      await db.exec('rollback')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(0)
    } finally { await db.close() }
  })

  it('rejects no-match assumptions, stale or conflicting receipts, duplicate drafts, and unpaid fulfillment', async () => {
    const db = await database()
    try {
      await db.exec('set role service_role')
      await expect(open(db, 1, 'existing_unconfirmed_provider_draft', noMatch)).rejects.toThrow()
      await expect(open(db, 2, 'paid_missing_fulfillment_order', draft)).rejects.toThrow()
      await expect(open(db, 3, 'paid_missing_fulfillment_order', null)).rejects.toThrow()
      await expect(open(db, 4, 'paid_missing_fulfillment_order', null)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec("update public.orders set stripe_payment_intent_id='pi_uncertain' where id=3")
      await db.exec('set role service_role')
      await expect(open(db, 3, 'payment_incomplete_no_provider_order', null)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec(`insert into public.merchandise_recovery_evidence
        (order_id,checked_scope,checked_at,expires_at,outcome,evidence_digest,supplied_by)
        values (1,'portfolio-order-1',now(),now()+interval '20 minutes','inconclusive',repeat('d',64),'${reviewer}')`)
      await db.exec('set role service_role')
      await expect(open(db, 1, 'paid_missing_fulfillment_order', noMatch)).rejects.toThrow()
      await expect(open(db, 3, 'payment_incomplete_no_provider_order', draft)).rejects.toThrow()
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(0)
    } finally { await db.close() }
  })

  it('prevents case mutation and rolls back case insertion if the initial event fails', async () => {
    const db = await database()
    try {
      await db.exec(`create function public.reject_recovery_event() returns trigger language plpgsql as $$
        begin raise exception 'synthetic event failure'; end $$;
        create trigger reject_recovery_event before insert on public.merchandise_recovery_case_events
        for each row execute function public.reject_recovery_event();`)
      await db.exec('set role service_role')
      await expect(open(db, 1, 'paid_missing_fulfillment_order', noMatch)).rejects.toThrow('synthetic event failure')
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(0)
      await db.exec('drop trigger reject_recovery_event on public.merchandise_recovery_case_events')
      await db.exec('set role service_role')
      const id = (await open(db, 1, 'paid_missing_fulfillment_order', noMatch)).rows[0].value
      await db.exec('reset role')
      await expect(db.query('update public.merchandise_recovery_cases set classification=$1 where id=$2',
        ['payment_incomplete_no_provider_order', id])).rejects.toThrow('append-only')
    } finally { await db.close() }
  })

  it('keeps one canonical case per provider fingerprint even across orders', async () => {
    const db = await database()
    try {
      await db.exec(`insert into public.merchandise_recovery_evidence
        (order_id,checked_scope,checked_at,expires_at,outcome,provider_fingerprint,evidence_digest,supplied_by)
        values (4,'portfolio-order-4',now()-interval '1 minute',now()+interval '20 minutes',
        'exactly_one_unconfirmed_draft',repeat('b',64),repeat('e',64),'${reviewer}')`)
      const { rows } = await db.query<{ id: string }>(`select id from public.merchandise_recovery_evidence
        where order_id=4`)
      await db.exec('set role service_role')
      await open(db, 2, 'existing_unconfirmed_provider_draft', draft)
      await expect(open(db, 4, 'existing_unconfirmed_provider_draft', rows[0].id,
        '88888888-8888-4888-8888-888888888888')).rejects.toThrow()
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(1)
    } finally { await db.close() }
  })
})
