-- Historical review only. This migration neither changes orders nor invokes a provider.
-- A separately authorized reconciliation supplies these immutable, short-lived receipts.
create table public.merchandise_recovery_evidence (
  id uuid primary key default gen_random_uuid(),
  order_id bigint not null references public.orders(id),
  checked_scope text not null check (length(trim(checked_scope)) between 8 and 160),
  checked_at timestamptz not null,
  expires_at timestamptz not null,
  outcome text not null check (outcome in ('no_match', 'exactly_one_unconfirmed_draft', 'not_checked', 'inconclusive')),
  provider_fingerprint text check (provider_fingerprint is null or provider_fingerprint ~ '^[a-f0-9]{64}$'),
  evidence_digest text not null unique check (evidence_digest ~ '^[a-f0-9]{64}$'),
  supplied_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint merchandise_recovery_evidence_expiry check (expires_at > checked_at and expires_at <= checked_at + interval '24 hours'),
  constraint merchandise_recovery_evidence_fingerprint check
    ((outcome = 'exactly_one_unconfirmed_draft') = (provider_fingerprint is not null))
);
create index merchandise_recovery_draft_evidence
  on public.merchandise_recovery_evidence(provider_fingerprint)
  where provider_fingerprint is not null;
create index merchandise_recovery_evidence_order_idx
  on public.merchandise_recovery_evidence(order_id, checked_at desc);

create table public.merchandise_recovery_cases (
  id uuid primary key default gen_random_uuid(),
  order_id bigint not null unique references public.orders(id),
  classification text not null check (classification in
    ('paid_missing_fulfillment_order', 'existing_unconfirmed_provider_draft', 'payment_incomplete_no_provider_order')),
  evidence_id uuid unique references public.merchandise_recovery_evidence(id),
  payment_intent_masked text,
  provider_fingerprint text unique,
  reviewer_id uuid not null references auth.users(id),
  rollback_owner_id uuid not null references auth.users(id),
  idempotency_key uuid not null unique,
  created_at timestamptz not null default now(),
  constraint merchandise_recovery_case_evidence_shape check
    ((classification = 'payment_incomplete_no_provider_order' and evidence_id is null and provider_fingerprint is null)
      or (classification = 'paid_missing_fulfillment_order' and evidence_id is not null and provider_fingerprint is null)
      or (classification = 'existing_unconfirmed_provider_draft' and evidence_id is not null and provider_fingerprint is not null))
);
create table public.merchandise_recovery_case_events (
  id bigint generated always as identity primary key,
  case_id uuid not null references public.merchandise_recovery_cases(id),
  state text not null check (state in
    ('review_open', 'address_recovery_planned', 'draft_adoption_prepared', 'stale_checkout_cleanup_recommended')),
  reviewer_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (case_id, state)
);
create index merchandise_recovery_events_case_idx
  on public.merchandise_recovery_case_events(case_id, id desc);

create function public.reject_merchandise_recovery_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Recovery evidence and cases are append-only';
end $$;
create trigger merchandise_recovery_evidence_immutable before update or delete on public.merchandise_recovery_evidence
for each row execute function public.reject_merchandise_recovery_mutation();
create trigger merchandise_recovery_cases_immutable before update or delete on public.merchandise_recovery_cases
for each row execute function public.reject_merchandise_recovery_mutation();
create trigger merchandise_recovery_events_immutable before update or delete on public.merchandise_recovery_case_events
for each row execute function public.reject_merchandise_recovery_mutation();

alter table public.merchandise_recovery_evidence enable row level security;
alter table public.merchandise_recovery_cases enable row level security;
alter table public.merchandise_recovery_case_events enable row level security;
revoke all on public.merchandise_recovery_evidence, public.merchandise_recovery_cases,
  public.merchandise_recovery_case_events from public, anon, authenticated, service_role;
grant select on public.merchandise_recovery_evidence to service_role;
grant select, insert on public.merchandise_recovery_cases, public.merchandise_recovery_case_events to service_role;
revoke all on sequence public.merchandise_recovery_case_events_id_seq from public, anon, authenticated, service_role;
grant usage, select on sequence public.merchandise_recovery_case_events_id_seq to service_role;

-- The receipt producer is outside this lane. Only a separate authorization may grant it INSERT.
create function public.open_merchandise_recovery_case(
  p_order_id bigint, p_classification text, p_evidence_id uuid,
  p_reviewer_id uuid, p_rollback_owner_id uuid, p_idempotency_key uuid
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_evidence public.merchandise_recovery_evidence%rowtype;
  v_case_id uuid;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.fulfillment_contract_version <> 0 then
    raise exception 'Historical order required';
  end if;
  if not exists (select 1 from public.order_items where order_id = p_order_id and product_id is not null) then
    raise exception 'Merchandise item required';
  end if;
  if exists (select 1 from public.merchandise_fulfillment_jobs where order_id = p_order_id) then
    raise exception 'Existing fulfillment receipt blocks recovery';
  end if;
  if p_classification = 'payment_incomplete_no_provider_order' then
    if v_order.status not in ('pending', 'failed') or v_order.stripe_payment_intent_id is not null
      or v_order.printful_order_id is not null or p_evidence_id is not null then
      raise exception 'Unpaid case state mismatch';
    end if;
  elsif p_classification in ('paid_missing_fulfillment_order', 'existing_unconfirmed_provider_draft') then
    if v_order.status <> 'completed' or nullif(v_order.stripe_payment_intent_id, '') is null then
      raise exception 'Captured payment evidence required';
    end if;
    select * into v_evidence from public.merchandise_recovery_evidence
      where id = p_evidence_id and order_id = p_order_id
        and checked_scope = 'portfolio-order-' || p_order_id::text and checked_at <= now()
        and expires_at > now() and checked_at >= now() - interval '24 hours';
    if not found then raise exception 'Current external reconciliation required'; end if;
    if exists (select 1 from public.merchandise_recovery_evidence e
      where e.order_id = p_order_id and e.id <> p_evidence_id
        and e.checked_at >= v_evidence.checked_at and e.expires_at > now()) then
      raise exception 'Newer or conflicting reconciliation requires review';
    end if;
    if p_classification = 'paid_missing_fulfillment_order' then
      if v_evidence.outcome <> 'no_match' or v_order.printful_order_id is not null
        or (nullif(trim(v_order.shipping_address->>'address1'), '') is not null
          and nullif(trim(v_order.shipping_address->>'city'), '') is not null
          and nullif(trim(v_order.shipping_address->>'country_code'), '') is not null
          and nullif(trim(v_order.shipping_address->>'zip'), '') is not null) then
        raise exception 'No-provider address recovery state mismatch';
      end if;
    elsif v_evidence.outcome <> 'exactly_one_unconfirmed_draft' or v_order.printful_order_id is not null then
      raise exception 'One unconfirmed provider draft required';
    end if;
  else
    raise exception 'Unsupported recovery classification';
  end if;
  select id into v_case_id from public.merchandise_recovery_cases where order_id = p_order_id;
  if found then
    if exists (select 1 from public.merchandise_recovery_cases where id = v_case_id
      and classification = p_classification and evidence_id is not distinct from p_evidence_id
      and reviewer_id = p_reviewer_id and rollback_owner_id = p_rollback_owner_id
      and idempotency_key = p_idempotency_key) then return v_case_id; end if;
    raise exception 'Recovery case already exists with different binding';
  end if;
  insert into public.merchandise_recovery_cases (
    order_id, classification, evidence_id, payment_intent_masked, provider_fingerprint,
    reviewer_id, rollback_owner_id, idempotency_key
  ) values (p_order_id, p_classification, p_evidence_id,
    case when v_order.stripe_payment_intent_id is null then null
      else '••••' || right(v_order.stripe_payment_intent_id, 4) end,
    v_evidence.provider_fingerprint, p_reviewer_id, p_rollback_owner_id, p_idempotency_key)
  returning id into v_case_id;
  insert into public.merchandise_recovery_case_events(case_id, state, reviewer_id)
    values (v_case_id, 'review_open', p_reviewer_id);
  return v_case_id;
end $$;

create function public.prepare_merchandise_recovery_step(p_case_id uuid, p_state text, p_reviewer_id uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  v_case public.merchandise_recovery_cases%rowtype;
  v_order public.orders%rowtype;
begin
  select * into v_case from public.merchandise_recovery_cases where id = p_case_id;
  if not found then raise exception 'Recovery case missing'; end if;
  select * into v_order from public.orders where id = v_case.order_id for update;
  if v_order.fulfillment_contract_version <> 0 or
    exists (select 1 from public.merchandise_fulfillment_jobs where order_id = v_case.order_id) then
    raise exception 'Recovery order state changed';
  end if;
  if v_case.classification = 'paid_missing_fulfillment_order' and p_state = 'address_recovery_planned' then
    if v_order.status <> 'completed' or nullif(v_order.stripe_payment_intent_id, '') is null
      or v_order.printful_order_id is not null
      or (nullif(trim(v_order.shipping_address->>'address1'), '') is not null
        and nullif(trim(v_order.shipping_address->>'city'), '') is not null
        and nullif(trim(v_order.shipping_address->>'country_code'), '') is not null
        and nullif(trim(v_order.shipping_address->>'zip'), '') is not null)
      or not exists (select 1 from public.merchandise_recovery_evidence where id = v_case.evidence_id
        and outcome = 'no_match' and expires_at > now()) then
      raise exception 'Address recovery evidence is stale';
    end if;
  elsif v_case.classification = 'existing_unconfirmed_provider_draft' and p_state = 'draft_adoption_prepared' then
    if v_order.status <> 'completed' or nullif(v_order.stripe_payment_intent_id, '') is null
      or v_order.printful_order_id is not null or
      not exists (select 1 from public.merchandise_recovery_evidence where id = v_case.evidence_id
        and outcome = 'exactly_one_unconfirmed_draft' and provider_fingerprint = v_case.provider_fingerprint
        and expires_at > now()) then
      raise exception 'Provider draft evidence is stale';
    end if;
  elsif v_case.classification = 'payment_incomplete_no_provider_order' and p_state = 'stale_checkout_cleanup_recommended' then
    if v_order.status not in ('pending', 'failed') or v_order.stripe_payment_intent_id is not null
      or v_order.printful_order_id is not null then
      raise exception 'Unpaid order state changed';
    end if;
  else
    raise exception 'Recovery step is not allowed';
  end if;
  if v_case.evidence_id is not null and exists (
    select 1 from public.merchandise_recovery_evidence selected
    join public.merchandise_recovery_evidence newer on newer.order_id = selected.order_id
      and newer.id <> selected.id and newer.checked_at >= selected.checked_at and newer.expires_at > now()
    where selected.id = v_case.evidence_id) then
    raise exception 'Newer or conflicting reconciliation requires review';
  end if;
  insert into public.merchandise_recovery_case_events(case_id, state, reviewer_id)
    values (p_case_id, p_state, p_reviewer_id) on conflict (case_id, state) do nothing;
  return true;
end $$;

revoke all on function public.reject_merchandise_recovery_mutation() from public, anon, authenticated;
revoke all on function public.open_merchandise_recovery_case(bigint,text,uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.prepare_merchandise_recovery_step(uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.open_merchandise_recovery_case(bigint,text,uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.prepare_merchandise_recovery_step(uuid,text,uuid) to service_role;
