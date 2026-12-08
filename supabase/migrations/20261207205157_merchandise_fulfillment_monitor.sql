-- Dormant until the application monitor is separately activated. No order,
-- fulfillment job, payment, or customer notification is mutated here.
create table public.merchandise_monitor_payment_baselines (
  order_id bigint primary key references public.orders(id),
  payment_intent_digest text not null check (payment_intent_digest ~ '^[a-f0-9]{64}$'),
  approved_total_cents bigint not null check (approved_total_cents >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  item_digest text not null check (item_digest ~ '^[a-f0-9]{64}$'),
  recipient_digest text not null check (recipient_digest ~ '^[a-f0-9]{64}$'),
  recorded_at timestamptz not null default now()
);
create table public.merchandise_monitor_checkpoints (
  order_id bigint primary key references public.orders(id),
  provider_order_id bigint,
  provider_status text,
  tracking_digest text check (tracking_digest ~ '^[a-f0-9]{64}$'),
  observed_digest text not null check (observed_digest ~ '^[a-f0-9]{64}$'),
  checked_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  terminal boolean not null default false
);
create table public.merchandise_monitor_incident_events (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id),
  code text not null check (code ~ '^[a-z_]{3,80}$'),
  state text not null check (state in ('open','resolved')),
  observation_digest text not null check (observation_digest ~ '^[a-f0-9]{64}$'),
  owner text not null default 'operator' check (owner = 'operator'),
  created_at timestamptz not null default now()
);
create index merchandise_monitor_events_latest_idx on public.merchandise_monitor_incident_events(order_id, code, id desc);
create index merchandise_monitor_events_queue_idx on public.merchandise_monitor_incident_events(created_at desc, order_id);
create table public.merchandise_monitor_cursor (
  singleton boolean primary key default true check (singleton),
  last_order_id bigint not null default 0 check (last_order_id >= 0),
  checked_at timestamptz
);
insert into public.merchandise_monitor_cursor(singleton) values (true);
create table public.merchandise_monitor_carrier_evidence (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id),
  tracking_digest text not null check (tracking_digest ~ '^[a-f0-9]{64}$'),
  evidence_reference text not null check (evidence_reference ~ '^[A-Za-z0-9][A-Za-z0-9:/._-]{7,299}$'),
  reviewer_id uuid not null references auth.users(id),
  attested_at timestamptz not null default now(),
  unique(order_id,tracking_digest,evidence_reference)
);
create index merchandise_monitor_carrier_evidence_order_idx on public.merchandise_monitor_carrier_evidence(order_id,tracking_digest);

create function public.reject_merchandise_monitor_evidence_mutation() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin raise exception 'Monitoring evidence is append-only'; end $$;
create trigger merchandise_monitor_baselines_immutable before update or delete on public.merchandise_monitor_payment_baselines
for each row execute function public.reject_merchandise_monitor_evidence_mutation();
create trigger merchandise_monitor_events_immutable before update or delete on public.merchandise_monitor_incident_events
for each row execute function public.reject_merchandise_monitor_evidence_mutation();
create trigger merchandise_monitor_carrier_evidence_immutable before update or delete on public.merchandise_monitor_carrier_evidence
for each row execute function public.reject_merchandise_monitor_evidence_mutation();

create function public.record_merchandise_monitor_observation(
  p_order_id bigint, p_provider_order_id bigint, p_provider_status text,
  p_digest text, p_tracking_digest text, p_codes text[], p_terminal boolean, p_verified_parity boolean
) returns integer language plpgsql security invoker set search_path = '' as $$
declare v_code text; v_last text; v_changes integer := 0;
begin
  if p_digest !~ '^[a-f0-9]{64}$' or (p_tracking_digest is not null and p_tracking_digest !~ '^[a-f0-9]{64}$')
     or coalesce(array_length(p_codes,1),0) > 32
     or exists(select 1 from unnest(p_codes) code where code !~ '^[a-z_]{3,80}$') then
    raise exception 'Invalid monitoring observation';
  end if;
  if not exists(select 1 from public.merchandise_fulfillment_jobs where order_id=p_order_id) then
    raise exception 'Fulfillment job missing';
  end if;
  perform pg_advisory_xact_lock(p_order_id);
  insert into public.merchandise_monitor_checkpoints(order_id,provider_order_id,provider_status,tracking_digest,observed_digest,terminal)
  values(p_order_id,p_provider_order_id,left(p_provider_status,80),p_tracking_digest,p_digest,p_terminal)
  on conflict(order_id) do update set
    provider_order_id=excluded.provider_order_id, provider_status=excluded.provider_status,
    tracking_digest=excluded.tracking_digest, observed_digest=excluded.observed_digest, checked_at=now(), terminal=excluded.terminal,
    changed_at=case when public.merchandise_monitor_checkpoints.observed_digest is distinct from excluded.observed_digest
      then now() else public.merchandise_monitor_checkpoints.changed_at end;
  for v_code in select distinct code from unnest(p_codes) code loop
    select state into v_last from public.merchandise_monitor_incident_events
      where order_id=p_order_id and code=v_code order by id desc limit 1;
    if v_last is distinct from 'open' then
      insert into public.merchandise_monitor_incident_events(order_id,code,state,observation_digest)
      values(p_order_id,v_code,'open',p_digest);
      v_changes := v_changes + 1;
    end if;
  end loop;
  if p_verified_parity then
    for v_code in select distinct e.code from public.merchandise_monitor_incident_events e
      where e.order_id=p_order_id and not (e.code=any(p_codes)) and e.state='open'
      and e.id=(select max(e2.id) from public.merchandise_monitor_incident_events e2
        where e2.order_id=e.order_id and e2.code=e.code) loop
      insert into public.merchandise_monitor_incident_events(order_id,code,state,observation_digest)
      values(p_order_id,v_code,'resolved',p_digest);
      v_changes := v_changes + 1;
    end loop;
  end if;
  return v_changes;
end $$;

create function public.list_merchandise_monitor_open_incidents()
returns table(order_id bigint, code text, opened_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select last_event.order_id, last_event.code, last_event.created_at
  from (
    select distinct on (e.order_id,e.code) e.order_id,e.code,e.state,e.created_at
    from public.merchandise_monitor_incident_events e
    order by e.order_id,e.code,e.id desc
  ) last_event
  where last_event.state='open'
$$;

alter table public.merchandise_monitor_payment_baselines enable row level security;
alter table public.merchandise_monitor_checkpoints enable row level security;
alter table public.merchandise_monitor_incident_events enable row level security;
alter table public.merchandise_monitor_cursor enable row level security;
alter table public.merchandise_monitor_carrier_evidence enable row level security;
revoke all on public.merchandise_monitor_payment_baselines, public.merchandise_monitor_checkpoints,
  public.merchandise_monitor_incident_events, public.merchandise_monitor_cursor,
  public.merchandise_monitor_carrier_evidence from public, anon, authenticated, service_role;
grant select, insert on public.merchandise_monitor_payment_baselines to service_role;
grant select, insert, update on public.merchandise_monitor_checkpoints to service_role;
grant select, insert on public.merchandise_monitor_incident_events to service_role;
grant select, update on public.merchandise_monitor_cursor to service_role;
grant select, insert on public.merchandise_monitor_carrier_evidence to service_role;
revoke all on sequence public.merchandise_monitor_incident_events_id_seq from public, anon, authenticated, service_role;
grant usage, select on sequence public.merchandise_monitor_incident_events_id_seq to service_role;
revoke all on sequence public.merchandise_monitor_carrier_evidence_id_seq from public, anon, authenticated, service_role;
grant usage, select on sequence public.merchandise_monitor_carrier_evidence_id_seq to service_role;
revoke all on function public.reject_merchandise_monitor_evidence_mutation() from public, anon, authenticated;
revoke all on function public.record_merchandise_monitor_observation(bigint,bigint,text,text,text,text[],boolean,boolean) from public, anon, authenticated;
grant execute on function public.record_merchandise_monitor_observation(bigint,bigint,text,text,text,text[],boolean,boolean) to service_role;
revoke all on function public.list_merchandise_monitor_open_incidents() from public, anon, authenticated;
grant execute on function public.list_merchandise_monitor_open_incidents() to service_role;
