-- Owner-only intake. The application can only read these attestations. Never
-- populate from queue metadata or backfill deterministic/legacy review flags.
create table public.social_calendar_review_results (
  calendar_item_id uuid not null references public.social_content_calendar_items(id),
  social_content_id uuid not null references public.social_content_queue(id),
  content_updated_at text not null,
  position smallint not null check (position between 1 and 5),
  version text not null check (version = 'social-calendar-five-reviews/v1'),
  binding jsonb not null,
  review jsonb not null,
  recorded_at timestamptz not null default now(),
  primary key (calendar_item_id, social_content_id, content_updated_at, position),
  check (binding ?& array['calendar_item_id','social_content_id','content_updated_at','creative_sha256']
    and binding->>'calendar_item_id' = calendar_item_id::text
    and binding->>'social_content_id' = social_content_id::text
    and binding->>'content_updated_at' = content_updated_at),
  check (review ?& array['agent_key','decision','creative_sha256','result_sha256','run_id','completed_at','predecessor_sha256']
    and review->>'agent_key' = (array['chief-of-staff','research-source-register','voice-content-architect','strategic-narrative','decision-journal'])[position]
    and review->>'decision' = 'passed' and review->>'creative_sha256' = binding->>'creative_sha256'
    and review->>'result_sha256' ~ '^[0-9a-f]{64}$'
    and (review->>'run_id')::uuid is not null)
);
create unique index social_calendar_review_run_once on public.social_calendar_review_results (((review->>'run_id')::uuid));
create unique index social_calendar_review_result_once on public.social_calendar_review_results ((review->>'result_sha256'));

alter table public.social_calendar_review_results enable row level security;
revoke all on public.social_calendar_review_results from public, anon, authenticated, service_role;
grant select on public.social_calendar_review_results to service_role;

create function public.prevent_social_calendar_review_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Calendar agent results are immutable';
end;
$$;
revoke all on function public.prevent_social_calendar_review_change() from public, anon, authenticated, service_role;
create trigger social_calendar_review_immutable
  before update or delete or truncate on public.social_calendar_review_results
  for each statement execute function public.prevent_social_calendar_review_change();
