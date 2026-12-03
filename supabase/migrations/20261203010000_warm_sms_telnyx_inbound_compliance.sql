-- Inbound receipt and STOP suppression commit together. No provider execution is enabled.
-- Privileged setup must insert exactly one binding after the assigned profile is verified.
-- No API role can insert, update, or delete this identity. The unused same-name profile is explicit.
create table public.warm_sms_telnyx_profile_binding (
  singleton boolean primary key default true check (singleton),
  assigned_profile_id uuid not null unique,
  rejected_duplicate_profile_id uuid not null unique,
  bound_at timestamptz not null default now(),
  check (assigned_profile_id <> rejected_duplicate_profile_id)
);
alter table public.warm_sms_telnyx_profile_binding enable row level security;
revoke all on public.warm_sms_telnyx_profile_binding from public, anon, authenticated, service_role;

create table public.warm_sms_telnyx_inbound_events (
  event_id uuid primary key,
  profile_id uuid not null,
  message_id uuid not null,
  occurred_at timestamptz not null,
  event_kind text not null check (event_kind in ('stop','help','review_required','delivery')),
  delivery_status text check (delivery_status in ('sent','delivered','sending_failed','delivery_failed','delivery_unconfirmed')),
  phone_fingerprint text check (phone_fingerprint ~ '^[a-f0-9]{64}$'),
  payload_digest text not null check (payload_digest ~ '^[a-f0-9]{64}$'),
  recorded_at timestamptz not null default now(),
  check ((event_kind in ('stop','help','review_required') and phone_fingerprint is not null and delivery_status is null)
    or (event_kind = 'delivery' and phone_fingerprint is null and delivery_status is not null))
);
create table public.warm_sms_phone_suppressions (
  phone_fingerprint text primary key check (phone_fingerprint ~ '^[a-f0-9]{64}$'),
  first_stop_event_id uuid not null references public.warm_sms_telnyx_inbound_events(event_id),
  suppressed_at timestamptz not null default now()
);
create table public.warm_sms_send_claims (
  idempotency_key text primary key check (length(idempotency_key) between 16 and 300),
  outreach_queue_id text not null unique,
  contact_submission_id bigint not null,
  profile_id uuid not null,
  phone_fingerprint text not null check (phone_fingerprint ~ '^[a-f0-9]{64}$'),
  claimed_at timestamptz not null default now()
);
alter table public.warm_sms_send_claims enable row level security;
revoke all on public.warm_sms_send_claims from public, anon, authenticated, service_role;

create index warm_sms_telnyx_message_idx on public.warm_sms_telnyx_inbound_events(message_id, occurred_at desc);
alter table public.warm_sms_telnyx_inbound_events enable row level security;
alter table public.warm_sms_phone_suppressions enable row level security;
revoke all on public.warm_sms_telnyx_inbound_events from public, anon, authenticated, service_role;
revoke all on public.warm_sms_phone_suppressions from public, anon, authenticated, service_role;

create or replace function public.warm_sms_ingest_telnyx_event(
  p_event_id uuid, p_profile_id uuid, p_message_id uuid, p_occurred_at timestamptz,
  p_event_kind text, p_delivery_status text, p_phone_fingerprint text, p_payload_digest text
) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare existing_digest text;
begin
  if not exists (
    select 1 from public.warm_sms_telnyx_profile_binding
    where singleton = true and assigned_profile_id = p_profile_id
      and rejected_duplicate_profile_id <> p_profile_id
  ) then
    raise exception 'assigned_profile_binding_unavailable';
  end if;
  select payload_digest into existing_digest from public.warm_sms_telnyx_inbound_events where event_id = p_event_id;
  if existing_digest is not null then
    if existing_digest <> p_payload_digest then raise exception 'event_id_payload_conflict'; end if;
    return 'duplicate';
  end if;
  insert into public.warm_sms_telnyx_inbound_events
    (event_id,profile_id,message_id,occurred_at,event_kind,delivery_status,phone_fingerprint,payload_digest)
  values (p_event_id,p_profile_id,p_message_id,p_occurred_at,p_event_kind,p_delivery_status,p_phone_fingerprint,p_payload_digest)
  on conflict (event_id) do nothing;
  if not found then
    select payload_digest into existing_digest from public.warm_sms_telnyx_inbound_events where event_id = p_event_id;
    if existing_digest <> p_payload_digest then raise exception 'event_id_payload_conflict'; end if;
    return 'duplicate';
  end if;
  if p_event_kind = 'stop' then
    perform pg_advisory_xact_lock(hashtextextended(p_phone_fingerprint, 0));
    insert into public.warm_sms_phone_suppressions(phone_fingerprint,first_stop_event_id)
    values (p_phone_fingerprint,p_event_id) on conflict (phone_fingerprint) do nothing;
  end if;
  return 'recorded';
end $$;
revoke all on function public.warm_sms_ingest_telnyx_event(uuid,uuid,uuid,timestamptz,text,text,text,text) from public, anon, authenticated;
grant execute on function public.warm_sms_ingest_telnyx_event(uuid,uuid,uuid,timestamptz,text,text,text,text) to service_role;

-- STOP and the outbound claim acquire the same transaction lock. If STOP commits first,
-- the claim fails. A prior claim is immutable and cannot be retried after an uncertain send.
create or replace function public.warm_sms_claim_send_if_clear(
  p_profile_id uuid, p_contact_submission_id bigint, p_outreach_queue_id text,
  p_phone_fingerprint text, p_idempotency_key text
) returns text language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_phone_fingerprint !~ '^[a-f0-9]{64}$' or
     length(p_idempotency_key) not between 16 and 300 then
    return 'blocked';
  end if;
  if not exists (
    select 1 from public.warm_sms_telnyx_profile_binding
    where singleton = true and assigned_profile_id = p_profile_id
  ) then
    return 'blocked';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_phone_fingerprint, 0));
  if exists (select 1 from public.warm_sms_phone_suppressions
             where phone_fingerprint = p_phone_fingerprint) then
    return 'suppressed';
  end if;
  if not exists (
    select 1 from public.outreach_queue
    where id::text = p_outreach_queue_id
      and contact_submission_id = p_contact_submission_id
      and status = 'approved'
  ) then
    return 'blocked';
  end if;
  insert into public.warm_sms_send_claims
    (idempotency_key,outreach_queue_id,contact_submission_id,profile_id,phone_fingerprint)
  values (p_idempotency_key,p_outreach_queue_id,p_contact_submission_id,p_profile_id,p_phone_fingerprint)
  on conflict do nothing;
  if not found then return 'duplicate'; end if;
  return 'claimed';
end $$;
revoke all on function public.warm_sms_claim_send_if_clear(uuid,bigint,text,text,text) from public, anon, authenticated;
grant execute on function public.warm_sms_claim_send_if_clear(uuid,bigint,text,text,text) to service_role;
