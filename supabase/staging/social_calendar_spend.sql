-- Protected staging draft only. Never install as a production migration or seed
-- an authorization from this file. No role membership or runtime grant is made.
begin;
-- Refuse a preexisting namespace or role instead of adopting unknown grants.
create schema social_calendar_spend;
create role social_calendar_spend_executor nologin;
revoke all on schema social_calendar_spend from public, anon, authenticated, service_role;
grant usage on schema social_calendar_spend to social_calendar_spend_executor;

-- The authorizing operator pins a canonical plan digest and all ten bounded
-- turn specifications. This validator checks order and the full worst-case quote.
create function social_calendar_spend.valid_plan(p_turns jsonb, p_limits bigint[], p_fixed bigint, p_total bigint)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  turn jsonb;
  i integer;
  expected_role text;
  roles text[] := array['chief-of-staff','research-source-register','voice-content-architect',
    'strategic-narrative','decision-journal'];
  n_in numeric;
  n_out numeric;
  rate_in numeric;
  rate_out numeric;
  fees numeric;
  calculated numeric := 0;
  call_cost numeric;
  registry_ids text[] := array[]::text[];
  worker_keys text[] := array[]::text[];
begin
  if (p_turns is null or jsonb_typeof(p_turns) <> 'array' or jsonb_array_length(p_turns) <> 10
    or p_limits is null or array_ndims(p_limits) <> 1 or array_lower(p_limits, 1) <> 1
    or array_upper(p_limits, 1) <> 10 or array_position(p_limits, null) is not null
    or p_fixed is null or p_fixed < 0 or p_fixed >= 10000000
    or p_total is null or p_total <= 0 or p_total >= 10000000) is not false then return false; end if;
  for i in 0..9 loop
    turn := p_turns->i;
    expected_role := roles[(i % 5) + 1];
    if i = 5 then
      registry_ids := array[]::text[];
      worker_keys := array[]::text[];
    end if;
    if (jsonb_typeof(turn) <> 'object' or
      (select count(*) from jsonb_object_keys(turn)) <> 12 or
      not (turn ?& array['phase','role','runtime','registryId','workerKeySha256','model','provider',
        'maxInputTokens','maxOutputTokens','inputMicrosPerMillion','outputMicrosPerMillion','allFeesMicros']) or
      jsonb_typeof(turn->'phase') <> 'string' or jsonb_typeof(turn->'role') <> 'string' or
      jsonb_typeof(turn->'runtime') <> 'string' or jsonb_typeof(turn->'registryId') <> 'string' or
      jsonb_typeof(turn->'workerKeySha256') <> 'string' or jsonb_typeof(turn->'model') <> 'string' or
      jsonb_typeof(turn->'provider') <> 'string' or
      jsonb_typeof(turn->'maxInputTokens') <> 'number' or jsonb_typeof(turn->'maxOutputTokens') <> 'number' or
      jsonb_typeof(turn->'inputMicrosPerMillion') <> 'number' or
      jsonb_typeof(turn->'outputMicrosPerMillion') <> 'number' or
      jsonb_typeof(turn->'allFeesMicros') <> 'number' or
      turn->>'phase' <> (case when i < 5 then 'production' else 'review' end) or
      turn->>'role' <> expected_role or
      turn->>'runtime' not in ('n8n','codex','hermes','opencode') or
      turn->>'registryId' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or
      turn->>'workerKeySha256' !~ '^[a-f0-9]{64}$' or
      turn->>'provider' not in ('openai','anthropic') or
      nullif(btrim(turn->>'model'),'') is null or
      (turn->>'maxInputTokens') !~ '^[0-9]+$' or
      (turn->>'maxOutputTokens') !~ '^[0-9]+$' or
      (turn->>'inputMicrosPerMillion') !~ '^[0-9]+$' or
      (turn->>'outputMicrosPerMillion') !~ '^[0-9]+$' or
      (turn->>'allFeesMicros') !~ '^[0-9]+$' or
      turn->>'registryId' = any(registry_ids) or
      turn->>'workerKeySha256' = any(worker_keys)) is not false then return false; end if;
    registry_ids := array_append(registry_ids, turn->>'registryId');
    worker_keys := array_append(worker_keys, turn->>'workerKeySha256');
    n_in := (turn->>'maxInputTokens')::numeric;
    n_out := (turn->>'maxOutputTokens')::numeric;
    rate_in := (turn->>'inputMicrosPerMillion')::numeric;
    rate_out := (turn->>'outputMicrosPerMillion')::numeric;
    fees := (turn->>'allFeesMicros')::numeric;
    if n_in <= 0 or n_out <= 0 or (i < 5 and n_out <> 1800)
      or greatest(n_in,n_out,rate_in,rate_out,fees) > 1000000000 then return false; end if;
    call_cost := ceil(n_in * rate_in / 1000000) + ceil(n_out * rate_out / 1000000) + fees;
    if p_limits[i + 1] <= 0 or p_limits[i + 1] >
      (case turn->>'runtime' when 'n8n' then 500000 when 'codex' then 1000000
        when 'hermes' then 100000 when 'opencode' then 100000 else 0 end)
      or call_cost > p_limits[i + 1] then return false; end if;
    calculated := calculated + call_cost;
  end loop;
  return calculated + p_fixed = p_total;
exception when others then return false;
end;
$$;

create table social_calendar_spend.pools (
  id uuid primary key,
  cap_micros bigint not null check (cap_micros > 0 and cap_micros < 10000000),
  reserved_micros bigint not null default 0 check (reserved_micros >= 0 and reserved_micros <= cap_micros),
  valid_from timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint bounded_pool_window check (isfinite(valid_from) and isfinite(expires_at)
    and valid_from < expires_at and expires_at <= valid_from + interval '30 days')
);
create table social_calendar_spend.authorizations (
  id uuid primary key,
  pool_id uuid not null references social_calendar_spend.pools(id),
  authorized_run_id uuid not null unique,
  scope_sha256 text not null unique check (scope_sha256 ~ '^[a-f0-9]{64}$'),
  plan_sha256 text not null check (plan_sha256 ~ '^[a-f0-9]{64}$'),
  provider_envelope_sha256 text not null check (provider_envelope_sha256 ~ '^[a-f0-9]{64}$'),
  valid_from timestamptz not null,
  turn_plan jsonb not null,
  role_limits_micros bigint[] not null,
  fixed_fees_micros bigint not null default 0 check (fixed_fees_micros >= 0),
  quoted_total_micros bigint not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  reserved_at timestamptz,
  constraint valid_authorized_plan check (social_calendar_spend.valid_plan(turn_plan, role_limits_micros, fixed_fees_micros, quoted_total_micros) is true),
  constraint valid_authorization_window check (isfinite(valid_from) and isfinite(expires_at)
    and valid_from < expires_at and expires_at <= valid_from + interval '7 days')
);
create table social_calendar_spend.claims (
  authorization_id uuid not null references social_calendar_spend.authorizations(id),
  position integer not null check (position between 1 and 10),
  request_sha256 text not null unique check (request_sha256 ~ '^[a-f0-9]{64}$'),
  claimed_at timestamptz not null,
  primary key (authorization_id, position)
);

create function social_calendar_spend.guard_authorization_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if to_jsonb(new) - 'reserved_at' - 'revoked_at' - 'expires_at'
      is distinct from to_jsonb(old) - 'reserved_at' - 'revoked_at' - 'expires_at'
    or (old.reserved_at is not null and new.reserved_at is distinct from old.reserved_at)
    or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
    or new.expires_at > old.expires_at then raise exception 'Immutable spend authorization'; end if;
  return new;
end;
$$;
create trigger guard_authorization_update before update on social_calendar_spend.authorizations
for each row execute function social_calendar_spend.guard_authorization_update();
create function social_calendar_spend.guard_ledger_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Spend authority and claims are permanent; revoke instead';
end;
$$;
create trigger guard_authorization_delete before delete on social_calendar_spend.authorizations
for each row execute function social_calendar_spend.guard_ledger_delete();

create function social_calendar_spend.guard_pool_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id or new.cap_micros is distinct from old.cap_micros
    or new.valid_from is distinct from old.valid_from or new.reserved_micros < old.reserved_micros
    or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
    or new.expires_at > old.expires_at then raise exception 'Immutable spend pool'; end if;
  return new;
end;
$$;
create trigger guard_pool_update before update on social_calendar_spend.pools
for each row execute function social_calendar_spend.guard_pool_update();
create trigger guard_pool_delete before delete on social_calendar_spend.pools
for each row execute function social_calendar_spend.guard_ledger_delete();

create function social_calendar_spend.guard_claim_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Spend claims are permanent';
end;
$$;
create trigger guard_claim_change before update or delete on social_calendar_spend.claims
for each row execute function social_calendar_spend.guard_claim_change();

alter table social_calendar_spend.pools enable row level security;
alter table social_calendar_spend.authorizations enable row level security;
alter table social_calendar_spend.claims enable row level security;

-- The sole worker capability. Row locks serialize turns and shared-pool budget.
-- An uncertain call outcome must be reconciled by an administrator; never retry.
create function social_calendar_spend.claim_turn(
  p_scope text, p_plan text, p_position integer, p_request text, p_total bigint
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  authority social_calendar_spend.authorizations%rowtype;
  pool social_calendar_spend.pools%rowtype;
  next_position integer;
  at_time timestamptz := clock_timestamp();
begin
  if (p_scope is null or p_scope !~ '^[a-f0-9]{64}$'
    or p_plan is null or p_plan !~ '^[a-f0-9]{64}$'
    or p_request is null or p_request !~ '^[a-f0-9]{64}$'
    or p_position not between 1 and 10 or p_total is null
    or p_total <= 0 or p_total >= 10000000) is not false then return false; end if;
  select * into authority from social_calendar_spend.authorizations
    where scope_sha256 = p_scope for update;
  at_time := clock_timestamp();
  if not found or authority.plan_sha256 <> p_plan or authority.quoted_total_micros <> p_total
    or authority.revoked_at is not null or authority.valid_from > at_time
    or authority.expires_at <= at_time then return false; end if;
  select count(*) + 1 into next_position from social_calendar_spend.claims
    where authorization_id = authority.id;
  if p_position <> next_position or exists (
    select 1 from social_calendar_spend.claims where request_sha256 = p_request
  ) then return false; end if;
  if next_position = 1 then
    if authority.reserved_at is not null then return false; end if;
    select * into pool from social_calendar_spend.pools where id = authority.pool_id for update;
    if not found or pool.revoked_at is not null or pool.valid_from > at_time or pool.expires_at <= at_time
      or pool.reserved_micros + authority.quoted_total_micros > pool.cap_micros then return false; end if;
    at_time := clock_timestamp();
    if pool.expires_at <= at_time or authority.expires_at <= at_time then return false; end if;
    update social_calendar_spend.pools set reserved_micros = reserved_micros + authority.quoted_total_micros
      where id = pool.id;
    update social_calendar_spend.authorizations set reserved_at = at_time where id = authority.id;
  else
    if authority.reserved_at is null then return false; end if;
    select * into pool from social_calendar_spend.pools where id = authority.pool_id for share;
    at_time := clock_timestamp();
    if not found or pool.revoked_at is not null or pool.valid_from > at_time or pool.expires_at <= at_time
      or authority.expires_at <= at_time then return false; end if;
  end if;
  insert into social_calendar_spend.claims(authorization_id,position,request_sha256,claimed_at)
    values (authority.id,p_position,p_request,at_time);
  return true;
end;
$$;

revoke all on all tables in schema social_calendar_spend from public, anon, authenticated, service_role,
  social_calendar_spend_executor;
revoke all on all functions in schema social_calendar_spend from public, anon, authenticated, service_role,
  social_calendar_spend_executor;
grant execute on function social_calendar_spend.claim_turn(text,text,integer,text,bigint)
  to social_calendar_spend_executor;
commit;
