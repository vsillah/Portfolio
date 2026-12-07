import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it } from 'vitest'

const fulfillment = readFileSync('supabase/migrations/20261204041935_merchandise_fulfillment_receipts.sql', 'utf8')
const recovery = readFileSync('supabase/migrations/20261206124937_merchandise_historical_recovery.sql', 'utf8')
const repair = readFileSync('supabase/migrations/20261206154243_merchandise_historical_recovery_contract_repair.sql', 'utf8')
const legacy = readFileSync('supabase/migrations/20261207150446_merchandise_recovery_legacy_processing.sql', 'utf8')
const reviewer = '11111111-1111-4111-8111-111111111111'
const owner = '22222222-2222-4222-8222-222222222222'
const key = '33333333-3333-4333-8333-333333333333'
const noMatch = '44444444-4444-4444-8444-444444444444'
const draft = '55555555-5555-4555-8555-555555555555'
const order8Evidence = '88888888-8888-4888-8888-888888888881'
const order25Evidence = '88888888-8888-4888-8888-888888888825'
const order27Evidence = '88888888-8888-4888-8888-888888888827'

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
      printful_order_id bigint, fulfillment_status text, tracking_number text,
      tracking_url text, shipping_address jsonb
    );
    create table public.order_items (order_id bigint references public.orders(id), product_id bigint);
    create table public.product_variants (id bigint primary key);
    grant select, update on public.orders to service_role;
    grant select on public.order_items to service_role;
  `)
  await db.exec(fulfillment)
  await db.exec(recovery)
  await db.exec(repair)
  await db.exec(legacy)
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

async function syntheticHistoricalShapes(db: PGlite) {
  await db.exec(`
    insert into public.orders(id,status,stripe_payment_intent_id,printful_order_id,shipping_address) values
      (8,'completed','pi_synthetic_8',null,'{"city":"Synthetic Town"}'),
      (25,'completed','pi_synthetic_25',252500,'{}'),
      (27,'pending','pi_synthetic_incomplete_27',null,'{}'),
      (28,'completed','pi_synthetic_28',null,'{}');
    update public.orders set fulfillment_status='processing' where id=25;
    insert into public.order_items(order_id,product_id) values (8,18),(25,125),(27,127),(28,128);
    insert into public.merchandise_recovery_evidence
      (id,order_id,checked_scope,checked_at,expires_at,outcome,provider_fingerprint,
        payment_outcome,payment_intent_fingerprint,shipment_outcome,evidence_digest,supplied_by) values
      ('${order8Evidence}',8,'portfolio-order-8',now()-interval '1 minute',now()+interval '20 minutes',
        'no_match',null,null,null,null,repeat('1',64),'${reviewer}'),
      ('${order25Evidence}',25,'portfolio-order-25',now()-interval '1 minute',now()+interval '20 minutes',
        'exactly_one_unconfirmed_draft',
        encode(sha256(convert_to('printful-order:v1:252500','UTF8')),'hex'),
        'captured_no_refund_no_dispute',
        encode(sha256(convert_to('stripe-payment-intent:v1:pi_synthetic_25','UTF8')),'hex'),
        'none',repeat('2',64),'${reviewer}'),
      ('${order27Evidence}',27,'portfolio-order-27',now()-interval '1 minute',now()+interval '20 minutes',
        'no_match',null,'incomplete_no_charge',
        encode(sha256(convert_to('stripe-payment-intent:v1:pi_synthetic_incomplete_27','UTF8')),'hex'),
        null,repeat('3',64),'${reviewer}'),
      ('88888888-8888-4888-8888-888888888828',28,'portfolio-order-28',now()-interval '1 minute',
        now()+interval '20 minutes','exactly_one_unconfirmed_draft',
        encode(sha256(convert_to('printful-order:v1:252500','UTF8')),'hex'),
        null,null,null,repeat('4',64),'${reviewer}');
  `)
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
        const prepare = await db.query<{ allowed: boolean }>(
          "select has_function_privilege($1, 'public.prepare_merchandise_recovery_step(uuid,text,uuid)', 'EXECUTE') as allowed", [role])
        expect(prepare.rows[0].allowed).toBe(false)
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

  it('opens synthetic 8, 25, and 27 through the functions and rolls every case back', async () => {
    const db = await database()
    try {
      await syntheticHistoricalShapes(db)
      await db.exec('begin')
      await db.exec('set role service_role')
      const addressCase = (await open(db, 8, 'paid_missing_fulfillment_order', order8Evidence)).rows[0].value
      const draftCase = (await open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence,
        '25252525-2525-4252-8252-252525252525')).rows[0].value
      const unpaidCase = (await open(db, 27, 'payment_incomplete_no_provider_order', order27Evidence,
        '27272727-2727-4272-8272-272727272727')).rows[0].value
      expect((await open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence,
        '25252525-2525-4252-8252-252525252525')).rows[0].value).toBe(draftCase)
      for (const [id, state] of [
        [addressCase, 'address_recovery_planned'],
        [draftCase, 'draft_adoption_prepared'],
        [unpaidCase, 'stale_checkout_cleanup_recommended'],
      ]) {
        expect((await db.query<{ value: boolean }>(
          'select public.prepare_merchandise_recovery_step($1,$2,$3) as value',
          [id, state, reviewer])).rows[0].value).toBe(true)
      }
      await db.exec('reset role')
      const { rows } = await db.query<{ order_id: number; payment_intent_masked: string; provider_fingerprint: string | null }>(
        'select order_id,payment_intent_masked,provider_fingerprint from public.merchandise_recovery_cases order by order_id')
      expect(rows.map((row) => row.order_id)).toEqual([8, 25, 27])
      expect(rows[2].payment_intent_masked).toBe('••••e_27')
      expect(rows[1].provider_fingerprint).toMatch(/^[a-f0-9]{64}$/)
      expect(JSON.stringify(rows)).not.toContain('pi_synthetic_')
      expect(JSON.stringify(rows)).not.toContain('252500')
      expect((await db.query('select 1 from public.merchandise_fulfillment_jobs')).rowCount).toBe(0)
      expect((await db.query<{ printful_order_id: number | null }>(
        'select printful_order_id from public.orders where id=25')).rows[0].printful_order_id).toBe(252500)
      await db.exec('rollback')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(0)
    } finally { await db.close() }
  })

  it('rejects mismatched drafts and PaymentIntents with charged or inconclusive evidence', async () => {
    const db = await database()
    try {
      await syntheticHistoricalShapes(db)
      await db.exec('update public.orders set printful_order_id=252501 where id=25')
      await db.exec('set role service_role')
      await expect(open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rejects.toThrow()
      await expect(open(db, 27, 'payment_incomplete_no_provider_order', null)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec("update public.orders set printful_order_id=252500, fulfillment_status='shipped' where id=25")
      await db.exec('set role service_role')
      await expect(open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec("update public.orders set stripe_payment_intent_id='pi_synthetic_other' where id=27")
      await db.exec('set role service_role')
      await expect(open(db, 27, 'payment_incomplete_no_provider_order', order27Evidence)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec(`insert into public.orders(id,status,stripe_payment_intent_id,shipping_address) values
        (29,'pending','pi_synthetic_29','{}'),(30,'pending','pi_synthetic_30','{}');
        insert into public.order_items(order_id,product_id) values (29,129),(30,130);
        insert into public.merchandise_recovery_evidence
          (order_id,checked_scope,checked_at,expires_at,outcome,payment_outcome,
            payment_intent_fingerprint,evidence_digest,supplied_by) values
          (29,'portfolio-order-29',now()-interval '1 minute',now()+interval '20 minutes',
            'no_match','charged',encode(sha256(convert_to('stripe-payment-intent:v1:pi_synthetic_29','UTF8')),'hex'),
            repeat('5',64),'${reviewer}'),
          (30,'portfolio-order-30',now()-interval '1 minute',now()+interval '20 minutes',
            'no_match','inconclusive',encode(sha256(convert_to('stripe-payment-intent:v1:pi_synthetic_30','UTF8')),'hex'),
            repeat('6',64),'${reviewer}');`)
      const charged = (await db.query<{ id: string }>(
        'select id from public.merchandise_recovery_evidence where order_id=29')).rows[0].id
      const uncertain = (await db.query<{ id: string }>(
        'select id from public.merchandise_recovery_evidence where order_id=30')).rows[0].id
      await db.exec('set role service_role')
      await expect(open(db, 29, 'payment_incomplete_no_provider_order', charged)).rejects.toThrow()
      await expect(open(db, 30, 'payment_incomplete_no_provider_order', uncertain)).rejects.toThrow()
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(0)
    } finally { await db.close() }
  })

  it('blocks duplicate local drafts and preparation after provider or payment state changes', async () => {
    const db = await database()
    try {
      await syntheticHistoricalShapes(db)
      await db.exec('set role service_role')
      const draftCase = (await open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rows[0].value
      const unpaidCase = (await open(db, 27, 'payment_incomplete_no_provider_order', order27Evidence,
        '27272727-2727-4272-8272-272727272727')).rows[0].value
      await expect(open(db, 28, 'existing_unconfirmed_provider_draft',
        '88888888-8888-4888-8888-888888888828',
        '28282828-2828-4282-8282-282828282828')).rejects.toThrow()
      await db.exec('reset role')
      await db.exec("update public.orders set printful_order_id=252501 where id=25")
      await db.exec("update public.orders set stripe_payment_intent_id='pi_synthetic_changed_27' where id=27")
      await db.exec('set role service_role')
      await expect(db.query('select public.prepare_merchandise_recovery_step($1,$2,$3)',
        [draftCase, 'draft_adoption_prepared', reviewer])).rejects.toThrow()
      await expect(db.query('select public.prepare_merchandise_recovery_step($1,$2,$3)',
        [unpaidCase, 'stale_checkout_cleanup_recommended', reviewer])).rejects.toThrow()
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(2)
      expect((await db.query('select 1 from public.merchandise_fulfillment_jobs')).rowCount).toBe(0)
    } finally { await db.close() }
  })

  it('blocks expired or conflicting no-charge receipts and rolls back initial event failure', async () => {
    const db = await database()
    try {
      await syntheticHistoricalShapes(db)
      await db.exec(`insert into public.orders(id,status,stripe_payment_intent_id,shipping_address)
        values (31,'pending','pi_synthetic_31','{}');
        insert into public.order_items(order_id,product_id) values (31,131);
        insert into public.merchandise_recovery_evidence
          (order_id,checked_scope,checked_at,expires_at,outcome,payment_outcome,
            payment_intent_fingerprint,evidence_digest,supplied_by) values
          (31,'portfolio-order-31',now()-interval '2 hours',now()-interval '1 hour',
            'no_match','incomplete_no_charge',encode(sha256(convert_to('stripe-payment-intent:v1:pi_synthetic_31','UTF8')),'hex'),
            repeat('7',64),'${reviewer}');`)
      const expired = (await db.query<{ id: string }>(
        'select id from public.merchandise_recovery_evidence where order_id=31')).rows[0].id
      await db.exec('set role service_role')
      await expect(open(db, 31, 'payment_incomplete_no_provider_order', expired)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec(`insert into public.merchandise_recovery_evidence
        (order_id,checked_scope,checked_at,expires_at,outcome,evidence_digest,supplied_by)
        values (27,'portfolio-order-27',now(),now()+interval '20 minutes',
          'inconclusive',repeat('8',64),'${reviewer}');`)
      await db.exec('set role service_role')
      await expect(open(db, 27, 'payment_incomplete_no_provider_order', order27Evidence)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec(`create function public.reject_recovery_event_repair() returns trigger language plpgsql as $$
        begin raise exception 'synthetic repair event failure'; end $$;
        create trigger reject_recovery_event_repair before insert on public.merchandise_recovery_case_events
        for each row execute function public.reject_recovery_event_repair();`)
      await db.exec('set role service_role')
      await expect(open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rejects.toThrow(
        'synthetic repair event failure')
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(0)
    } finally { await db.close() }
  })

  it('prepares the exact order-25 legacy processing draft without external side effects', async () => {
    const db = await database()
    try {
      await syntheticHistoricalShapes(db)
      await db.exec('begin')
      await db.exec('set role service_role')
      const id = (await open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rows[0].value
      expect((await open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rows[0].value).toBe(id)
      expect((await db.query<{ value: boolean }>(
        'select public.prepare_merchandise_recovery_step($1,$2,$3) as value',
        [id, 'draft_adoption_prepared', reviewer])).rows[0].value).toBe(true)
      await db.exec('reset role')
      const order = await db.query<{ printful_order_id: number; fulfillment_status: string; tracking_number: string | null }>(
        'select printful_order_id, fulfillment_status, tracking_number from public.orders where id=25')
      expect(order.rows[0]).toEqual({ printful_order_id: 252500, fulfillment_status: 'processing', tracking_number: null })
      expect((await db.query('select 1 from public.merchandise_fulfillment_jobs')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_fulfillment_receipts')).rowCount).toBe(0)
      await db.exec('rollback')
      expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(0)
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(0)
    } finally { await db.close() }
  })

  it('blocks order-25 duplicate provider identities at open and at preparation', async () => {
    const db = await database()
    try {
      await syntheticHistoricalShapes(db)
      await db.exec('update public.orders set printful_order_id=252500 where id=28')
      await db.exec('set role service_role')
      await expect(open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec('update public.orders set printful_order_id=null where id=28')
      await db.exec('set role service_role')
      const id = (await open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rows[0].value
      await db.exec('reset role')
      await db.exec('update public.orders set printful_order_id=252500 where id=28')
      await db.exec('set role service_role')
      await expect(db.query('select public.prepare_merchandise_recovery_step($1,$2,$3)',
        [id, 'draft_adoption_prepared', reviewer])).rejects.toThrow()
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(1)
    } finally { await db.close() }
  })

  it('blocks order-25 tracking and active fulfillment at both recovery gates', async () => {
    const db = await database()
    try {
      await syntheticHistoricalShapes(db)
      await db.exec("update public.orders set tracking_number='SYNTHETIC-TRACK' where id=25")
      await db.exec('set role service_role')
      await expect(open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec("update public.orders set tracking_number=null, tracking_url='https://example.invalid/synthetic' where id=25")
      await db.exec('set role service_role')
      await expect(open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec('update public.orders set tracking_url=null where id=25')
      await db.exec(`insert into public.merchandise_fulfillment_jobs(order_id,external_id,state)
        values (25,'portfolio-order-25','processing')`)
      await db.exec('set role service_role')
      await expect(open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec('delete from public.merchandise_fulfillment_jobs where order_id=25')
      await db.exec('set role service_role')
      const id = (await open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rows[0].value
      await db.exec('reset role')
      await db.exec("update public.orders set tracking_number='SYNTHETIC-LATE' where id=25")
      await db.exec('set role service_role')
      await expect(db.query('select public.prepare_merchandise_recovery_step($1,$2,$3)',
        [id, 'draft_adoption_prepared', reviewer])).rejects.toThrow()
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(1)
    } finally { await db.close() }
  })

  it('requires current no-shipment and no-refund or dispute evidence for legacy processing', async () => {
    const cases = [
      [null, 'none', false],
      ['charged', 'none', false],
      ['captured_no_refund_no_dispute', null, false],
      ['captured_no_refund_no_dispute', 'present', false],
      ['captured_no_refund_no_dispute', 'inconclusive', false],
      ['captured_no_refund_no_dispute', 'none', true],
    ] as const
    for (const [payment, shipment, mismatch] of cases) {
      const db = await database()
      try {
        await syntheticHistoricalShapes(db)
        const evidenceId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        await db.query(`insert into public.merchandise_recovery_evidence
          (id,order_id,checked_scope,checked_at,expires_at,outcome,provider_fingerprint,
            payment_outcome,payment_intent_fingerprint,shipment_outcome,evidence_digest,supplied_by)
          values ($1,25,'portfolio-order-25',now(),now()+interval '20 minutes',
            'exactly_one_unconfirmed_draft',
            encode(sha256(convert_to('printful-order:v1:252500','UTF8')),'hex'),$2,
            case when $2::text is null then null when $4::boolean then repeat('f',64) else
              encode(sha256(convert_to('stripe-payment-intent:v1:pi_synthetic_25','UTF8')),'hex') end,
            $3,repeat('e',64),$5)`, [evidenceId, payment, shipment, mismatch, reviewer])
        await db.exec('set role service_role')
        await expect(open(db, 25, 'existing_unconfirmed_provider_draft', evidenceId)).rejects.toThrow()
        await db.exec('reset role')
        expect((await db.query('select 1 from public.merchandise_recovery_cases')).rowCount).toBe(0)
      } finally { await db.close() }
    }
  })

  it('rejects expired or conflicting legacy draft evidence and active jobs after opening', async () => {
    const db = await database()
    try {
      await syntheticHistoricalShapes(db)
      const expired = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      await db.exec(`insert into public.merchandise_recovery_evidence
        (id,order_id,checked_scope,checked_at,expires_at,outcome,provider_fingerprint,
          payment_outcome,payment_intent_fingerprint,shipment_outcome,evidence_digest,supplied_by)
        values ('${expired}',25,'portfolio-order-25',now()-interval '2 hours',
          now()-interval '1 hour','exactly_one_unconfirmed_draft',
          encode(sha256(convert_to('printful-order:v1:252500','UTF8')),'hex'),
          'captured_no_refund_no_dispute',
          encode(sha256(convert_to('stripe-payment-intent:v1:pi_synthetic_25','UTF8')),'hex'),
          'none',repeat('e',64),'${reviewer}')`)
      await db.exec('set role service_role')
      await expect(open(db, 25, 'existing_unconfirmed_provider_draft', expired)).rejects.toThrow()
      await db.exec('reset role')
      await db.exec('set role service_role')
      const id = (await open(db, 25, 'existing_unconfirmed_provider_draft', order25Evidence)).rows[0].value
      await db.exec('reset role')
      await db.exec(`insert into public.merchandise_fulfillment_jobs(order_id,external_id,state)
        values (25,'portfolio-order-25','processing')`)
      await db.exec('set role service_role')
      await expect(db.query('select public.prepare_merchandise_recovery_step($1,$2,$3)',
        [id, 'draft_adoption_prepared', reviewer])).rejects.toThrow()
      await db.exec('reset role')
      await db.exec('delete from public.merchandise_fulfillment_jobs where order_id=25')
      await db.exec(`insert into public.merchandise_recovery_evidence
        (order_id,checked_scope,checked_at,expires_at,outcome,evidence_digest,supplied_by)
        values (25,'portfolio-order-25',now(),now()+interval '20 minutes',
          'inconclusive',repeat('d',64),'${reviewer}')`)
      await db.exec('set role service_role')
      await expect(db.query('select public.prepare_merchandise_recovery_step($1,$2,$3)',
        [id, 'draft_adoption_prepared', reviewer])).rejects.toThrow()
      await db.exec('reset role')
      expect((await db.query('select 1 from public.merchandise_recovery_case_events')).rowCount).toBe(1)
    } finally { await db.close() }
  })
})
