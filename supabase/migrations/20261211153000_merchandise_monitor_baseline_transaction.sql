-- Keep payment-baseline writes atomic while digest derivation remains in the
-- protected application runtime. The function returns only an accepted count.
create function public.record_merchandise_monitor_payment_baselines(p_baselines jsonb)
returns integer
language plpgsql
security definer
set search_path = '' as $$
declare
  v_row jsonb;
  v_order_id bigint;
  v_payment_intent_digest text;
  v_approved_total_cents bigint;
  v_currency text;
  v_item_digest text;
  v_recipient_digest text;
  v_final_amount numeric;
  v_payment_intent_id text;
  v_existing record;
  v_seen bigint[] := '{}';
  v_accepted integer := 0;
begin
  if jsonb_typeof(p_baselines) <> 'array' or jsonb_array_length(p_baselines) = 0 or
     jsonb_array_length(p_baselines) > 32 then
    raise exception 'Invalid merchandise baseline batch';
  end if;

  for v_row in select value from jsonb_array_elements(p_baselines) loop
    begin
      v_order_id := (v_row ->> 'order_id')::bigint;
      v_approved_total_cents := (v_row ->> 'approved_total_cents')::bigint;
    exception when others then
      raise exception 'Invalid merchandise baseline identity';
    end;
    v_payment_intent_digest := v_row ->> 'payment_intent_digest';
    v_currency := v_row ->> 'currency';
    v_item_digest := v_row ->> 'item_digest';
    v_recipient_digest := v_row ->> 'recipient_digest';

    if v_order_id is null or v_order_id <= 0 or v_order_id = any(v_seen) or
       v_payment_intent_digest !~ '^[a-f0-9]{64}$' or
       v_item_digest !~ '^[a-f0-9]{64}$' or
       v_recipient_digest !~ '^[a-f0-9]{64}$' or
       v_approved_total_cents is null or v_approved_total_cents < 0 or
       v_currency !~ '^[A-Z]{3}$' then
      raise exception 'Invalid merchandise baseline evidence';
    end if;
    v_seen := array_append(v_seen, v_order_id);

    perform pg_advisory_xact_lock(v_order_id);
    select o.final_amount, o.stripe_payment_intent_id
      into v_final_amount, v_payment_intent_id
      from public.orders o
     where o.id = v_order_id
     for key share;
    if not found or v_payment_intent_id is null or
       round(v_final_amount * 100)::bigint <> v_approved_total_cents then
      raise exception 'Merchandise payment amount evidence mismatch';
    end if;

    if not exists (
      select 1
        from public.merchandise_recovery_evidence e
       where e.order_id = v_order_id
         and e.payment_outcome = 'captured_no_refund_no_dispute'
         and e.payment_intent_fingerprint is not null
         and e.created_at = (
           select max(latest.created_at)
             from public.merchandise_recovery_evidence latest
            where latest.order_id = v_order_id
         )
    ) then
      raise exception 'Merchandise payment evidence unavailable';
    end if;

    select b.approved_total_cents, b.currency, b.item_digest,
           b.recipient_digest, b.payment_intent_digest
      into v_existing
      from public.merchandise_monitor_payment_baselines b
     where b.order_id = v_order_id;
    if found then
      if v_existing.approved_total_cents is distinct from v_approved_total_cents or
         v_existing.currency is distinct from v_currency or
         v_existing.item_digest is distinct from v_item_digest or
         v_existing.recipient_digest is distinct from v_recipient_digest or
         v_existing.payment_intent_digest is distinct from v_payment_intent_digest then
        raise exception 'Immutable paid baseline conflict';
      end if;
    else
      insert into public.merchandise_monitor_payment_baselines(
        order_id, payment_intent_digest, approved_total_cents, currency,
        item_digest, recipient_digest
      ) values (
        v_order_id, v_payment_intent_digest, v_approved_total_cents, v_currency,
        v_item_digest, v_recipient_digest
      );
    end if;
    v_accepted := v_accepted + 1;
  end loop;
  return v_accepted;
end $$;

revoke all on function public.record_merchandise_monitor_payment_baselines(jsonb)
  from public, anon, authenticated;
grant execute on function public.record_merchandise_monitor_payment_baselines(jsonb)
  to service_role;
