-- Staging only. Outside the production migration chain. No credentials,
-- triggers, backfill, approvals, release, queue creation or automatic launch.
create function public.staging_calendar_generated_copy(
  p_control uuid, p_queue jsonb, p_calendar jsonb, p_work jsonb, p_origin jsonb,
  p_receipt jsonb, p_pin text, p_signed jsonb, p_context jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  q public.social_content_queue%rowtype;
  c public.social_content_calendar_items%rowtype;
  w public.agent_work_items%rowtype;
  ctrl public.agent_runs%rowtype;
  s jsonb;
  expected_context jsonb;
  invalidated_at text;
  copy_text text;
  normalized text;
  saved_at timestamptz;
  n integer := jsonb_array_length(p_signed);
  i integer := 0;
begin
  if n is null or n not in (0,3) or (n=0) <> (p_context is null) then raise exception 'Invalid phase'; end if;
  -- Serialize with syncSocialProjection before taking any row locks.
  perform pg_advisory_xact_lock(hashtextextended('portfolio-public-social/v1',0));
  select * into strict q from public.social_content_queue where id=(p_queue->>'id')::uuid for update;
  select * into strict c from public.social_content_calendar_items where id=(p_calendar->>'id')::uuid for update;
  select * into strict w from public.agent_work_items where id=(p_work->>'id')::uuid for update;
  select * into strict ctrl from public.agent_runs where id=p_control for update;
  if to_jsonb(q) is distinct from p_queue or to_jsonb(c) is distinct from p_calendar
    or to_jsonb(w) is distinct from p_work or c.social_content_id is distinct from q.id
    or q.status <> 'draft' or q.scheduled_for is not null or q.reviewed_by is not null or q.published_at is not null
    or q.platform_post_id is not null or q.rag_context ?| array['generated_copy_provenance','mobile_decision_review',
      'copy_review_evidence_receipts','copy_review_candidate_projection','deterministic_visual_asset','media_review']
    or q.rag_context->>'source' is distinct from 'social_content_calendar_authorization'
    or coalesce(q.rag_context->'section_gate_reviews','{}'::jsonb) <> '{}'::jsonb
    or coalesce(q.rag_context->'copy_revision','{}'::jsonb) <> '{}'::jsonb
    or (q.rag_context ? 'platform_submission_gate' and q.rag_context->'platform_submission_gate' <> '{"status":"pending"}'::jsonb)
    or c.metadata->'external_execution_enabled' is distinct from 'false'::jsonb
    or w.metadata->'external_execution_enabled' is distinct from 'false'::jsonb
    or w.metadata->>'authorized_by' is distinct from ctrl.triggered_by_user_id::text
    or w.metadata->>'social_content_id' is distinct from q.id::text
    or w.metadata->>'calendar_item_id' is distinct from c.id::text
    or w.metadata->'draft_handoff_only' is distinct from 'true'::jsonb
    or c.metadata->'draft_handoff_only' is distinct from 'true'::jsonb
    or c.metadata#>>'{platform_draft_handoff,social_content_id}' is distinct from q.id::text
    or q.rag_context->>'calendar_item_id' is distinct from c.id::text
    or q.rag_context->>'authorized_by' is distinct from ctrl.triggered_by_user_id::text
    or c.authorization_status <> 'authorized' or c.due_status in ('completed','cancelled')
    or c.metadata->>'authorized_by' is distinct from ctrl.triggered_by_user_id::text
    or c.metadata#>>'{platform_draft_handoff,work_item_id}' is distinct from w.id::text
    or c.metadata#>>'{platform_draft_handoff,status}' is distinct from 'queued'
    or w.source_id is distinct from c.id::text or w.status not in ('queued','assigned','in_progress')
    or w.active_run_id is not null or w.approval_id is not null or w.blocker_summary is not null
    or ctrl.triggered_by_user_id is null or ctrl.status <> 'running'
    or ctrl.kind is distinct from 'social-calendar-coordination/staging-v1'
    or ctrl.subject_id is distinct from w.id::text
    or ctrl.current_step is distinct from (case when n=0 then 'scope' else 'generation' end)
    or (ctrl.outcome->>'content_updated_at')::timestamptz is distinct from q.updated_at
    or ctrl.outcome#>>'{production,coordination_id}' is distinct from p_control::text
    or ctrl.outcome#>>'{production,receipt_id}' is distinct from p_receipt->>'receipt_id'
    or ctrl.outcome->'external_execution' is distinct from 'false'::jsonb
    then raise exception 'Stale calendar authorization'; end if;
  if coalesce(c.metadata->>'source_work_item_id',c.agent_work_item_id::text) is distinct from p_origin->>'id'
    then raise exception 'Conflicting origin'; end if;
  if p_origin is not null then
    perform 1 from public.agent_work_items a where a.id=(p_origin->>'id')::uuid and to_jsonb(a)=p_origin for share;
    if not found then raise exception 'Origin changed'; end if;
  end if;
  if exists (select from public.social_content_publishes where content_id=q.id)
    or exists (select from public.social_content_platform_submission_receipts where social_content_id=q.id or calendar_item_id=c.id)
    or exists (select from public.social_calendar_review_results where social_content_id=q.id or calendar_item_id=c.id)
    or exists (select from public.social_content_calendar_items a where a.id<>c.id and
      (a.social_content_id=q.id or a.metadata->>'social_content_id'=q.id::text
        or a.metadata#>>'{platform_draft_handoff,social_content_id}'=q.id::text))
    or (select count(*) from public.agent_runs r where r.kind='social-calendar-production/v1'
      and r.subject_type='agent_work_item' and r.subject_id=w.id::text) <> n
    then raise exception 'Conflicting calendar history'; end if;
  perform 1 from public.social_topic_source_receipts r where r.receipt_id=p_receipt->>'receipt_id'
    and r.observed_at > clock_timestamp() - interval '7 days' and r.approved_at <= clock_timestamp()
    and (to_jsonb(r)-'created_at'-'updated_at') =
      (to_jsonb(jsonb_populate_record(null::public.social_topic_source_receipts,p_receipt))-'created_at'-'updated_at') for share;
  if not found then raise exception 'Changed source'; end if;
  if not exists (select from public.social_open_brain_projection h where h.scope='portfolio-public-social/v1'
    and h.checked_at between clock_timestamp()-interval '36 hours' and clock_timestamp()
    and h.pins->>(p_receipt->>'receipt_id')=p_pin) then raise exception 'Inactive source'; end if;
  if n=0 then return jsonb_build_object('id',q.id,'saved',false); end if;

  -- Compare each exact artifact verified by the worker and coordinator.
  for s in select value from jsonb_array_elements(p_signed) loop
    i := i+1;
    select a.metadata#>>'{output,post_text}' into strict copy_text
      from public.agent_runs r join public.agent_run_artifacts a on a.run_id=r.id
        join public.agent_handoffs h on h.run_id=r.id
      where r.id=(s->>'run_id')::uuid and r.status='completed' and r.kind='social-calendar-production/v1'
        and r.subject_type='agent_work_item' and r.subject_id=w.id::text
        and r.agent_key=(array['chief-of-staff','research-source-register','voice-content-architect'])[i]
        and r.agent_key=s->>'agent_key' and r.runtime=s->>'runtime'
        and r.metadata->'external_execution'='false'::jsonb and r.outcome->'external_execution'='false'::jsonb
        and a.artifact_type=r.kind and a.ref_id=q.id::text and a.metadata=s
        and a.idempotency_key=r.idempotency_key and h.idempotency_key=r.idempotency_key
        and h.handoff_type=r.kind and h.work_item_id=w.id and h.status='completed' and h.to_agent_key=r.agent_key
        and h.metadata->'external_execution'='false'::jsonb and h.metadata->>'result_sha256'=r.outcome->>'result_sha256'
        and (i=3 or ctrl.outcome#>>array['production','run_ids',(i-1)::text]=r.id::text)
        and (i<>3 or p_context#>>'{generated_copy_provenance,result_sha256}'=r.outcome->>'result_sha256')
      for share of r,a,h;
  end loop;
  -- Reconstruct the only allowed seed transition. Reject even nested
  -- additions to the draft context, including review or execution flags.
  invalidated_at := p_context->>'copy_approval_invalidated_at';
  expected_context := q.rag_context || jsonb_build_object(
    'copy_revision','{}'::jsonb,'section_gate_reviews','{}'::jsonb,'copy_approval_invalidated_at',invalidated_at,
    'generated_copy_provenance',jsonb_build_object(
      'run_id',s->>'run_id','coordination_id',p_control,'source_sha256',p_pin,'receipt_id',p_receipt->>'receipt_id',
      'result_sha256',p_context#>>'{generated_copy_provenance,result_sha256}',
      'seed_sha256',ctrl.outcome#>>'{production,seed_sha256}','external_execution',false));
  if q.rag_context ? 'platform_submission_gate' then
    expected_context := expected_context || jsonb_build_object('platform_submission_gate',jsonb_build_object(
      'status','pending','approved_by',null,'approved_at',null,'invalidated_at',invalidated_at,
      'invalidation_reason','copy_version_changed'));
  end if;
  if nullif(btrim(copy_text),'') is null or invalidated_at is null
    or invalidated_at::timestamptz < (s->>'completed_at')::timestamptz
    or p_context is distinct from expected_context
    then raise exception 'Invalid generated copy context'; end if;
  normalized := lower(btrim(regexp_replace(copy_text,'[[:space:]]+',' ','g')));
  perform pg_advisory_xact_lock(hashtextextended(normalized,0));
  if exists (select from public.social_content_queue x where lower(btrim(regexp_replace(x.post_text,'[[:space:]]+',' ','g')))=normalized)
    then raise exception 'Duplicate copy'; end if;
  update public.social_content_queue set post_text=copy_text, rag_context=p_context, updated_at=now()
    where id=q.id and status='draft' and updated_at=q.updated_at
      and exists (select from public.social_open_brain_projection h where h.scope='portfolio-public-social/v1'
        and h.checked_at > clock_timestamp()-interval '36 hours' and h.pins->>(p_receipt->>'receipt_id')=p_pin)
    returning updated_at into strict saved_at;
  if saved_at <= q.updated_at or saved_at <= (s->>'completed_at')::timestamptz then raise exception 'Version did not advance'; end if;
  return jsonb_build_object('id',q.id,'saved',true,'updated_at',saved_at);
end;
$$;
revoke all on function public.staging_calendar_generated_copy(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.staging_calendar_generated_copy(uuid,jsonb,jsonb,jsonb,jsonb,jsonb,text,jsonb,jsonb) to service_role;
