-- Forward-only legacy review gate; no provider, payment, order, or fulfillment mutation.
-- Existing evidence remains append-only and unavailable for application INSERT.
alter table public.merchandise_recovery_evidence
  drop constraint merchandise_recovery_evidence_payment_outcome_check,
  add constraint merchandise_recovery_evidence_payment_outcome_check check
    (payment_outcome in ('incomplete_no_charge', 'captured_no_refund_no_dispute', 'charged', 'inconclusive')),
  add column shipment_outcome text check (shipment_outcome in ('none', 'present', 'inconclusive'));

create or replace function public.open_merchandise_recovery_case(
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
  if p_evidence_id is not null then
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
  end if;
  if p_classification = 'payment_incomplete_no_provider_order' then
    if v_order.status not in ('pending', 'failed') or v_order.printful_order_id is not null then
      raise exception 'Unpaid case state mismatch';
    end if;
    if v_order.stripe_payment_intent_id is null then
      if p_evidence_id is not null then raise exception 'Unpaid case evidence mismatch'; end if;
    elsif nullif(trim(v_order.stripe_payment_intent_id), '') is null
      or p_evidence_id is null or v_evidence.outcome <> 'no_match'
      or v_evidence.payment_outcome <> 'incomplete_no_charge'
      or v_evidence.payment_intent_fingerprint is distinct from
        encode(sha256(convert_to('stripe-payment-intent:v1:' || v_order.stripe_payment_intent_id, 'UTF8')), 'hex') then
      raise exception 'Current no-charge payment evidence required';
    end if;
  elsif p_classification in ('paid_missing_fulfillment_order', 'existing_unconfirmed_provider_draft') then
    if v_order.status <> 'completed' or nullif(v_order.stripe_payment_intent_id, '') is null
      or p_evidence_id is null then
      raise exception 'Captured payment evidence required';
    end if;
    if p_classification = 'paid_missing_fulfillment_order' then
      if v_evidence.outcome <> 'no_match' or v_order.printful_order_id is not null
        or (nullif(trim(v_order.shipping_address->>'address1'), '') is not null
          and nullif(trim(v_order.shipping_address->>'city'), '') is not null
          and nullif(trim(v_order.shipping_address->>'country_code'), '') is not null
          and nullif(trim(v_order.shipping_address->>'zip'), '') is not null) then
        raise exception 'No-provider address recovery state mismatch';
      end if;
    elsif v_evidence.outcome <> 'exactly_one_unconfirmed_draft'
      or v_evidence.shipment_outcome in ('present', 'inconclusive')
      or (v_order.printful_order_id is not null and v_order.fulfillment_status is not null
        and v_order.fulfillment_status not in ('pending', 'processing'))
      or (v_order.printful_order_id is not null and
        (nullif(trim(v_order.tracking_number), '') is not null
          or nullif(trim(to_jsonb(v_order)->>'tracking_url'), '') is not null
          or exists (select 1 from public.orders other_order
            where other_order.id <> p_order_id
              and other_order.printful_order_id = v_order.printful_order_id)))
      or (v_order.printful_order_id is not null and v_evidence.provider_fingerprint is distinct from
        encode(sha256(convert_to('printful-order:v1:' || v_order.printful_order_id::text, 'UTF8')), 'hex'))
      or (v_order.fulfillment_status = 'processing' and
        (v_order.printful_order_id is null or v_evidence.shipment_outcome is distinct from 'none'
          or v_evidence.payment_outcome is distinct from 'captured_no_refund_no_dispute'
          or v_evidence.payment_intent_fingerprint is distinct from
            encode(sha256(convert_to('stripe-payment-intent:v1:' || v_order.stripe_payment_intent_id, 'UTF8')), 'hex'))) then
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

create or replace function public.prepare_merchandise_recovery_step(p_case_id uuid, p_state text, p_reviewer_id uuid)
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
      or (v_order.fulfillment_status = 'processing' and v_order.printful_order_id is null)
      or (v_order.printful_order_id is not null and v_order.fulfillment_status is not null
        and v_order.fulfillment_status not in ('pending', 'processing'))
      or (v_order.printful_order_id is not null and
        (nullif(trim(v_order.tracking_number), '') is not null
          or nullif(trim(to_jsonb(v_order)->>'tracking_url'), '') is not null
          or exists (select 1 from public.orders other_order
            where other_order.id <> v_case.order_id
              and other_order.printful_order_id = v_order.printful_order_id)))
      or (v_order.printful_order_id is not null and v_case.provider_fingerprint is distinct from
        encode(sha256(convert_to('printful-order:v1:' || v_order.printful_order_id::text, 'UTF8')), 'hex')) or
      not exists (select 1 from public.merchandise_recovery_evidence where id = v_case.evidence_id
        and outcome = 'exactly_one_unconfirmed_draft' and provider_fingerprint = v_case.provider_fingerprint
        and (shipment_outcome is null or shipment_outcome = 'none')
        and (v_order.fulfillment_status is distinct from 'processing' or
          (shipment_outcome = 'none' and payment_outcome = 'captured_no_refund_no_dispute'
            and payment_intent_fingerprint = encode(sha256(convert_to(
              'stripe-payment-intent:v1:' || v_order.stripe_payment_intent_id, 'UTF8')), 'hex')))
        and expires_at > now()) then
      raise exception 'Provider draft evidence is stale';
    end if;
  elsif v_case.classification = 'payment_incomplete_no_provider_order' and p_state = 'stale_checkout_cleanup_recommended' then
    if v_order.status not in ('pending', 'failed') or v_order.printful_order_id is not null
      or (v_case.evidence_id is null and v_order.stripe_payment_intent_id is not null)
      or (v_case.evidence_id is not null and
        (nullif(trim(v_order.stripe_payment_intent_id), '') is null
          or not exists (select 1 from public.merchandise_recovery_evidence
            where id = v_case.evidence_id and outcome = 'no_match'
              and payment_outcome = 'incomplete_no_charge' and expires_at > now()
              and payment_intent_fingerprint = encode(sha256(convert_to(
                'stripe-payment-intent:v1:' || v_order.stripe_payment_intent_id, 'UTF8')), 'hex')))) then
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
