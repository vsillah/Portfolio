-- Draft only. Apply through the Portfolio migration gate before deploying code.
-- Existing orders are untouched; only new paid transitions can create a job.
alter table public.orders add column if not exists fulfillment_contract_version smallint not null default 0;
alter table public.product_variants add column if not exists printful_sync_variant_id bigint;
create table if not exists public.merchandise_fulfillment_jobs (
  order_id bigint primary key references public.orders(id),
  external_id text not null unique,
  state text not null check (state in ('submitting', 'awaiting_confirmation', 'processing', 'failed', 'reconciliation_required', 'shipped', 'delivered')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  provider_order_id bigint unique,
  provider_status text,
  failure_code text,
  retry_eligible boolean not null default false,
  claimed_at timestamptz,
  updated_at timestamptz not null default now(),
  tracking_updated_at timestamptz
);

create table if not exists public.merchandise_fulfillment_receipts (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id),
  event text not null check (event in ('claimed', 'provider_accepted', 'provider_failed', 'tracking_updated', 'recovery_reviewed')),
  code text,
  provider_order_id bigint,
  created_at timestamptz not null default now()
);
create index if not exists merchandise_fulfillment_receipts_order_idx
  on public.merchandise_fulfillment_receipts (order_id, created_at desc);

alter table public.merchandise_fulfillment_jobs enable row level security;
alter table public.merchandise_fulfillment_receipts enable row level security;
revoke all on public.merchandise_fulfillment_jobs from anon, authenticated;
revoke all on public.merchandise_fulfillment_receipts from anon, authenticated;
grant select, insert, update on public.merchandise_fulfillment_jobs to service_role;
grant select, insert on public.merchandise_fulfillment_receipts to service_role;
grant usage, select on sequence public.merchandise_fulfillment_receipts_id_seq to service_role;

create or replace function public.claim_merchandise_fulfillment(p_order_id bigint)
returns boolean language plpgsql security invoker set search_path = public as $$
declare v_external text := 'portfolio-order-' || p_order_id::text;
begin
  if not exists (select 1 from orders where id = p_order_id and status = 'completed' and fulfillment_contract_version = 1 and printful_order_id is null) then
    return false;
  end if;
  insert into merchandise_fulfillment_jobs (order_id, external_id, state, attempt_count, claimed_at)
  values (p_order_id, v_external, 'submitting', 1, now())
  on conflict (order_id) do nothing;
  if not found then return false; end if;
  insert into merchandise_fulfillment_receipts (order_id, event) values (p_order_id, 'claimed');
  return true;
end $$;

create or replace function public.finish_merchandise_fulfillment(
  p_order_id bigint, p_provider_order_id bigint, p_provider_status text, p_failure_code text
) returns boolean language plpgsql security invoker set search_path = public as $$
begin
  update merchandise_fulfillment_jobs set
    state = case when p_provider_order_id is null then 'reconciliation_required'
                 when p_provider_status = 'draft' then 'awaiting_confirmation'
                 when p_provider_status in ('failed', 'canceled') then 'reconciliation_required'
                 else 'processing' end,
    provider_order_id = p_provider_order_id,
    provider_status = left(p_provider_status, 80),
    failure_code = left(p_failure_code, 80),
    retry_eligible = false,
    updated_at = now()
  where order_id = p_order_id and state = 'submitting';
  if not found then return false; end if;
  insert into merchandise_fulfillment_receipts (order_id, event, code, provider_order_id)
  values (p_order_id, case when p_provider_order_id is not null then 'provider_accepted' else 'provider_failed' end,
          left(p_failure_code, 80), p_provider_order_id);
  if p_provider_order_id is not null then
    update orders set printful_order_id = p_provider_order_id,
      fulfillment_status = case when p_provider_status = 'draft' then 'pending' else 'processing' end
    where id = p_order_id and printful_order_id is null;
  end if;
  return true;
end $$;

create or replace function public.block_merchandise_fulfillment(p_order_id bigint, p_code text)
returns boolean language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from orders where id = p_order_id and status = 'completed' and fulfillment_contract_version = 1) then return false; end if;
  insert into merchandise_fulfillment_jobs (order_id, external_id, state, failure_code)
  values (p_order_id, 'portfolio-order-' || p_order_id::text, 'failed', left(p_code, 80))
  on conflict (order_id) do nothing;
  if not found then return false; end if;
  insert into merchandise_fulfillment_receipts (order_id, event, code)
  values (p_order_id, 'provider_failed', left(p_code, 80));
  return true;
end $$;

create or replace function public.record_merchandise_tracking(p_order_id bigint, p_provider_order_id bigint)
returns boolean language plpgsql security invoker set search_path = public as $$
begin
  update merchandise_fulfillment_jobs set state = 'shipped', provider_status = 'shipped',
    tracking_updated_at = now(), updated_at = now()
  where order_id = p_order_id and provider_order_id = p_provider_order_id
    and state in ('processing', 'awaiting_confirmation');
  if not found then return false; end if;
  insert into merchandise_fulfillment_receipts (order_id, event, provider_order_id)
  values (p_order_id, 'tracking_updated', p_provider_order_id);
  return true;
end $$;

revoke all on function public.claim_merchandise_fulfillment(bigint) from public, anon, authenticated;
revoke all on function public.finish_merchandise_fulfillment(bigint, bigint, text, text) from public, anon, authenticated;
revoke all on function public.block_merchandise_fulfillment(bigint, text) from public, anon, authenticated;
revoke all on function public.record_merchandise_tracking(bigint, bigint) from public, anon, authenticated;
grant execute on function public.claim_merchandise_fulfillment(bigint) to service_role;
grant execute on function public.finish_merchandise_fulfillment(bigint, bigint, text, text) to service_role;
grant execute on function public.block_merchandise_fulfillment(bigint, text) to service_role;
grant execute on function public.record_merchandise_tracking(bigint, bigint) to service_role;
