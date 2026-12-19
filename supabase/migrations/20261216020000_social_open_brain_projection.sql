-- Current owner-verified pins only. No raw records, backfill or application writer.
create table public.social_open_brain_projection (
  scope text primary key check (scope = 'portfolio-public-social/v1'),
  checked_at timestamptz not null,
  pins jsonb not null check (jsonb_typeof(pins) = 'object')
);
alter table public.social_open_brain_projection enable row level security;
revoke all on public.social_open_brain_projection from public, anon, authenticated, service_role;
grant select on public.social_open_brain_projection to service_role;
