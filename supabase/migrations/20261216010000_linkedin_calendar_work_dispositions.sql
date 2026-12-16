-- Owner only. No backfill, no automatic cancellation and no service RPC.
create table public.linkedin_calendar_work_dispositions (
  work_item_id uuid primary key references public.agent_work_items(id),
  run_id uuid not null unique references public.agent_runs(id),
  calendar_item_id uuid not null references public.social_content_calendar_items(id),
  decided_by_user_id uuid not null references auth.users(id),
  decided_at timestamptz not null,
  authorization_sha256 text not null check (authorization_sha256 ~ '^[a-f0-9]{64}$'),
  prior_work_version text not null, prior_run_version text not null,
  prior_sha256 text not null check (prior_sha256 ~ '^[a-f0-9]{64}$'),
  recorded_at timestamptz not null default now(),
  check (decided_at <= recorded_at)
);
alter table public.linkedin_calendar_work_dispositions enable row level security;
revoke all on public.linkedin_calendar_work_dispositions from public, anon, authenticated, service_role;
grant select on public.linkedin_calendar_work_dispositions to service_role;

-- An ordinary claim can assign even a cancelled work item. Guard the two
-- disposition-bound records at the mutation boundary, including stale clients.
create function public.guard_linkedin_calendar_disposition() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'linkedin_calendar_work_dispositions' then
    raise exception 'Immutable calendar disposition';
  elsif tg_table_name = 'agent_work_items' then
    if exists (select from public.linkedin_calendar_work_dispositions where work_item_id = old.id) then
      raise exception 'Retired calendar work';
    end if;
  elsif exists (select from public.linkedin_calendar_work_dispositions where run_id = old.id) then
    raise exception 'Retired calendar run';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.guard_linkedin_calendar_disposition() from public, anon, authenticated, service_role;
create trigger linkedin_disposition_immutable before update or delete or truncate
  on public.linkedin_calendar_work_dispositions for each statement execute function public.guard_linkedin_calendar_disposition();
create trigger linkedin_disposed_work before update or delete on public.agent_work_items
  for each row execute function public.guard_linkedin_calendar_disposition();
create trigger linkedin_disposed_run before update or delete on public.agent_runs
  for each row execute function public.guard_linkedin_calendar_disposition();
