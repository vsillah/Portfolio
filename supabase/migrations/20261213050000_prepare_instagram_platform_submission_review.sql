-- Prepare an internal, receipt-backed Instagram platform-submission review.
-- This transaction records attributable evidence only. It never uploads,
-- calls a provider, schedules externally, publishes, or enables execution.

CREATE TABLE IF NOT EXISTS public.social_content_platform_submission_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  social_content_id UUID NOT NULL REFERENCES public.social_content_queue(id) ON DELETE RESTRICT,
  calendar_item_id UUID NOT NULL REFERENCES public.social_content_calendar_items(id) ON DELETE RESTRICT,
  campaign_id UUID NOT NULL REFERENCES public.attraction_campaigns(id) ON DELETE RESTRICT,
  receipt_kind TEXT NOT NULL CHECK (receipt_kind IN ('source', 'voice', 'framework', 'privacy', 'visual', 'challenger')),
  receipt_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (LOWER(status) IN ('approved', 'passed', 'complete')),
  content_updated_at TIMESTAMPTZ NOT NULL,
  source_content_updated_at TIMESTAMPTZ NOT NULL,
  evidence_ref TEXT NOT NULL,
  evidence_sha256 TEXT NOT NULL CHECK (evidence_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_payload JSONB NOT NULL CHECK (jsonb_typeof(receipt_payload) = 'object'),
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT social_content_platform_submission_receipt_identity
    UNIQUE (social_content_id, content_updated_at, receipt_kind)
);

CREATE INDEX IF NOT EXISTS idx_social_content_platform_submission_receipts_item
  ON public.social_content_platform_submission_receipts (social_content_id, content_updated_at, receipt_kind);

ALTER TABLE public.social_content_platform_submission_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.social_content_platform_submission_receipts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.social_content_platform_submission_receipts TO service_role;

CREATE OR REPLACE FUNCTION public.prevent_social_content_platform_submission_receipt_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'social_content_platform_submission_receipts are immutable';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_social_content_platform_submission_receipt_mutation() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS prevent_social_content_platform_submission_receipt_mutation
  ON public.social_content_platform_submission_receipts;
CREATE TRIGGER prevent_social_content_platform_submission_receipt_mutation
  BEFORE UPDATE OR DELETE ON public.social_content_platform_submission_receipts
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_social_content_platform_submission_receipt_mutation();

CREATE OR REPLACE FUNCTION public.prepare_instagram_platform_submission_review(
  p_social_content_id UUID,
  p_calendar_item_id UUID,
  p_campaign_id UUID,
  p_expected_content_updated_at TIMESTAMPTZ,
  p_source_content_updated_at TIMESTAMPTZ,
  p_receipts JSONB,
  p_triggered_by_user_id UUID,
  p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item public.social_content_queue%ROWTYPE;
  v_calendar public.social_content_calendar_items%ROWTYPE;
  v_existing_work public.agent_work_items%ROWTYPE;
  v_run_id UUID := gen_random_uuid();
  v_approval_id UUID := gen_random_uuid();
  v_work_item_id UUID := gen_random_uuid();
  v_prepared_version TIMESTAMPTZ;
  v_packet JSONB;
  v_receipt JSONB;
  v_kind TEXT;
  v_receipt_id TEXT;
  v_status TEXT;
  v_evidence_ref TEXT;
  v_evidence_sha256 TEXT;
  v_seen_receipt_ids TEXT[] := ARRAY[]::TEXT[];
  v_required_kinds TEXT[] := ARRAY['source', 'voice', 'framework', 'privacy', 'visual', 'challenger'];
  v_rebound_receipts JSONB := '{}'::JSONB;
  v_review_metadata JSONB;
BEGIN
  IF p_triggered_by_user_id IS NULL THEN
    RAISE EXCEPTION 'Authenticated operator identity is required';
  END IF;
  IF NULLIF(BTRIM(p_idempotency_key), '') IS NULL THEN
    RAISE EXCEPTION 'Instagram platform-submission review idempotency key is required';
  END IF;
  IF jsonb_typeof(p_receipts) IS DISTINCT FROM 'object'
     OR (SELECT count(*) FROM jsonb_object_keys(p_receipts)) <> 6 THEN
    RAISE EXCEPTION 'Exactly six attributable Instagram evidence receipts are required';
  END IF;
  FOREACH v_kind IN ARRAY v_required_kinds LOOP
    IF NOT (p_receipts ? v_kind) THEN
      RAISE EXCEPTION 'Instagram % receipt is missing', v_kind;
    END IF;
  END LOOP;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key, 0));

  SELECT * INTO v_existing_work
  FROM public.agent_work_items
  WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing_work.source_type IS DISTINCT FROM 'social_content_internal_review'
       OR v_existing_work.source_id IS DISTINCT FROM p_social_content_id::TEXT
       OR v_existing_work.metadata -> 'review_packet' ->> 'platform' IS DISTINCT FROM 'instagram'
       OR v_existing_work.metadata -> 'review_packet' ->> 'calendar_item_id' IS DISTINCT FROM p_calendar_item_id::TEXT
       OR v_existing_work.metadata -> 'review_packet' ->> 'campaign_id' IS DISTINCT FROM p_campaign_id::TEXT
       OR v_existing_work.metadata -> 'review_packet' ->> 'external_execution' IS DISTINCT FROM 'false' THEN
      RAISE EXCEPTION 'Existing Instagram review packet identity mismatch';
    END IF;
    RETURN jsonb_build_object(
      'work_item_id', v_existing_work.id,
      'approval_id', v_existing_work.approval_id,
      'run_id', v_existing_work.active_run_id,
      'current_gate', 'platform_submission',
      'idempotent_replay', true,
      'external_execution', false
    );
  END IF;

  SELECT * INTO v_item
  FROM public.social_content_queue
  WHERE id = p_social_content_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Social Content item not found'; END IF;
  IF v_item.updated_at IS DISTINCT FROM p_expected_content_updated_at THEN
    RAISE EXCEPTION 'Social Content Instagram review preparation is stale';
  END IF;
  IF v_item.platform IS DISTINCT FROM 'instagram'
     OR v_item.content_format IS DISTINCT FROM 'carousel'
     OR COALESCE(jsonb_array_length(v_item.carousel_slides), 0) <> 8
     OR COALESCE(array_length(v_item.carousel_slide_urls, 1), 0) <> 8 THEN
    RAISE EXCEPTION 'The exact eight-slide Instagram carousel is required';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(COALESCE(v_item.carousel_slide_urls, ARRAY[]::TEXT[])) AS slide_url
    WHERE slide_url IS NULL OR slide_url !~ '^https://[^[:space:]]+$'
  ) THEN
    RAISE EXCEPTION 'Every Instagram carousel slide must have an attributable HTTPS asset URL';
  END IF;
  IF v_item.scheduled_for IS NOT NULL OR v_item.published_at IS NOT NULL
     OR v_item.platform_post_id IS NOT NULL
     OR COALESCE(v_item.rag_context ->> 'external_execution_enabled', 'false') <> 'false'
     OR COALESCE(v_item.rag_context -> 'platform_submission_gate' ->> 'status', '') <> 'pending' THEN
    RAISE EXCEPTION 'Existing schedule, provider, or execution evidence blocks internal review preparation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.social_content_publishes p
    WHERE p.content_id = p_social_content_id
      AND (p.status <> 'skipped' OR p.platform_post_id IS NOT NULL OR p.platform_post_url IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'Existing provider submission evidence blocks internal review preparation';
  END IF;

  IF (v_item.rag_context ->> 'campaign_id') IS DISTINCT FROM p_campaign_id::TEXT
     OR (v_item.rag_context ->> 'calendar_item_id') IS DISTINCT FROM p_calendar_item_id::TEXT THEN
    RAISE EXCEPTION 'Social Content campaign or calendar binding mismatch';
  END IF;
  IF (v_item.rag_context -> 'platform_submission_reconciliation' ->> 'content_updated_at')::TIMESTAMPTZ
       IS DISTINCT FROM p_source_content_updated_at
     OR p_source_content_updated_at >= p_expected_content_updated_at THEN
    RAISE EXCEPTION 'December 13 source evidence is stale or incorrectly bound';
  END IF;

  SELECT * INTO v_calendar
  FROM public.social_content_calendar_items
  WHERE id = p_calendar_item_id
    AND social_content_id = p_social_content_id
    AND campaign_id = p_campaign_id
    AND channel = 'instagram'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Exact Instagram calendar and campaign binding is required';
  END IF;
  IF v_calendar.due_status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Linked Instagram calendar item is already completed or cancelled';
  END IF;

  FOREACH v_kind IN ARRAY v_required_kinds LOOP
    v_receipt := p_receipts -> v_kind;
    IF jsonb_typeof(v_receipt) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Instagram % receipt must be an object', v_kind;
    END IF;
    v_receipt_id := NULLIF(BTRIM(v_receipt ->> 'receipt_id'), '');
    v_status := LOWER(COALESCE(v_receipt ->> 'status', ''));
    v_evidence_ref := NULLIF(BTRIM(v_receipt ->> 'evidence_ref'), '');
    v_evidence_sha256 := LOWER(NULLIF(BTRIM(v_receipt ->> 'evidence_sha256'), ''));
    IF v_receipt_id IS NULL OR v_status NOT IN ('approved', 'passed', 'complete')
       OR (v_receipt ->> 'content_updated_at')::TIMESTAMPTZ IS DISTINCT FROM p_expected_content_updated_at
       OR v_evidence_ref IS NULL
       OR v_evidence_sha256 IS NULL OR v_evidence_sha256 !~ '^[a-f0-9]{64}$' THEN
      RAISE EXCEPTION 'Instagram % receipt is missing, stale, or unattributable', v_kind;
    END IF;
    IF v_kind = 'visual'
       AND ((v_receipt ->> 'asset_count')::INTEGER IS DISTINCT FROM 8
            OR jsonb_typeof(v_receipt -> 'asset_sha256s') IS DISTINCT FROM 'array'
            OR jsonb_array_length(v_receipt -> 'asset_sha256s') <> 8
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements_text(v_receipt -> 'asset_sha256s') AS asset_hash
              WHERE asset_hash.value !~ '^[a-f0-9]{64}$'
            )) THEN
      RAISE EXCEPTION 'Instagram visual receipt must bind all eight carousel asset hashes';
    END IF;
    IF v_receipt_id = ANY(v_seen_receipt_ids) THEN
      RAISE EXCEPTION 'Duplicate Instagram receipt identity for %', v_kind;
    END IF;
    v_seen_receipt_ids := array_append(v_seen_receipt_ids, v_receipt_id);
    v_rebound_receipts := jsonb_set(
      v_rebound_receipts,
      ARRAY[v_kind],
      jsonb_set(v_receipt, '{content_updated_at}', to_jsonb(v_prepared_version), true),
      true
    );
  END LOOP;

  -- The queue trigger supplies the review version. All six receipts and the
  -- packet are rebound to that one transaction-stable version.
  UPDATE public.social_content_queue
  SET updated_at = now()
  WHERE id = p_social_content_id
  RETURNING updated_at INTO v_prepared_version;
  IF v_prepared_version <= p_source_content_updated_at THEN
    RAISE EXCEPTION 'Instagram review version did not advance beyond source evidence';
  END IF;

  v_rebound_receipts := '{}'::JSONB;
  FOREACH v_kind IN ARRAY v_required_kinds LOOP
    v_rebound_receipts := jsonb_set(
      v_rebound_receipts,
      ARRAY[v_kind],
      jsonb_set(p_receipts -> v_kind, '{content_updated_at}', to_jsonb(v_prepared_version), true),
      true
    );
  END LOOP;

  v_packet := jsonb_build_object(
    'version', 'social-content-decision-review/v1',
    'platform', 'instagram',
    'content_id', p_social_content_id,
    'calendar_item_id', p_calendar_item_id,
    'campaign_id', p_campaign_id,
    'content_updated_at', v_prepared_version,
    'source_content_updated_at', p_source_content_updated_at,
    'prepared_from_content_updated_at', p_expected_content_updated_at,
    'current_gate', 'platform_submission',
    'next_gate', 'platform_submission',
    'receipts', v_rebound_receipts,
    'carousel_asset_count', 8,
    'external_execution', false,
    'boundary', 'Internal Instagram platform-submission readiness only. Provider calls, uploads, external scheduling, publishing, and notifications remain closed.'
  );

  FOREACH v_kind IN ARRAY v_required_kinds LOOP
    INSERT INTO public.social_content_platform_submission_receipts (
      social_content_id, calendar_item_id, campaign_id, receipt_kind, receipt_id,
      status, content_updated_at, source_content_updated_at, evidence_ref,
      evidence_sha256, receipt_payload, idempotency_key
    ) VALUES (
      p_social_content_id, p_calendar_item_id, p_campaign_id, v_kind,
      p_receipts -> v_kind ->> 'receipt_id',
      LOWER(p_receipts -> v_kind ->> 'status'), v_prepared_version,
      p_source_content_updated_at, p_receipts -> v_kind ->> 'evidence_ref',
      LOWER(p_receipts -> v_kind ->> 'evidence_sha256'),
      p_receipts -> v_kind,
      p_idempotency_key || ':' || v_kind
    );
  END LOOP;

  v_run_id := gen_random_uuid();
  v_approval_id := gen_random_uuid();
  v_work_item_id := gen_random_uuid();
  v_packet := v_packet || jsonb_build_object(
    'run_id', v_run_id,
    'approval_id', v_approval_id,
    'work_item_id', v_work_item_id
  );

  INSERT INTO public.agent_runs (
    id, agent_key, runtime, kind, title, status, subject_type, subject_id,
    subject_label, current_step, trigger_source, triggered_by_user_id,
    metadata, idempotency_key, updated_at
  ) VALUES (
    v_run_id, 'chief-of-staff', 'manual', 'social_content_review',
    'Social Content Instagram platform-submission review', 'waiting_for_approval',
    'social_content_internal_review', p_social_content_id::TEXT, 'Social Content',
    'Awaiting internal Instagram platform-submission readiness decision',
    'portfolio_operator', p_triggered_by_user_id,
    jsonb_build_object('review_packet', v_packet, 'external_execution', false),
    p_idempotency_key || ':run', v_prepared_version
  );

  INSERT INTO public.agent_approvals (
    id, run_id, approval_type, status, requested_by_agent_key, metadata
  ) VALUES (
    v_approval_id, v_run_id, 'social_content_internal_review', 'pending', 'chief-of-staff',
    jsonb_build_object('review_packet', v_packet, 'external_execution', false)
  );

  INSERT INTO public.agent_work_items (
    id, title, objective, status, priority, owner_agent_key, owner_runtime,
    source_type, source_id, source_label, source_run_id, active_run_id,
    overlap_group, validation_summary, approval_id, metadata, idempotency_key,
    updated_at
  ) VALUES (
    v_work_item_id,
    'Review Instagram platform-submission packet',
    'Review the exact version-bound six-receipt Instagram packet and record one internal readiness decision.',
    'ready_for_review', 'high', 'chief-of-staff', 'manual',
    'social_content_internal_review', p_social_content_id::TEXT, 'Social Content',
    v_run_id, v_run_id, 'social-content-review',
    'Six attributable immutable receipts are bound to the current eight-slide carousel; external execution remains disabled.',
    v_approval_id,
    jsonb_build_object('review_packet', v_packet, 'external_execution', false),
    p_idempotency_key, v_prepared_version
  );

  UPDATE public.social_content_queue
  SET rag_context = COALESCE(rag_context, '{}'::JSONB)
      || jsonb_build_object(
        'current_gate', 'platform_submission',
        'mobile_decision_review', v_packet,
        'platform_submission_review', jsonb_build_object(
          'status', 'ready_for_review',
          'platform', 'instagram',
          'content_updated_at', v_prepared_version,
          'source_content_updated_at', p_source_content_updated_at,
          'calendar_item_id', p_calendar_item_id,
          'campaign_id', p_campaign_id,
          'evidence_receipt_count', 6,
          'external_execution_enabled', false,
          'next_action', 'Human review of the internal Instagram packet'
        )
      ),
      updated_at = v_prepared_version
  WHERE id = p_social_content_id;

  v_review_metadata := jsonb_build_object(
    'status', 'ready_for_review',
    'platform', 'instagram',
    'content_updated_at', v_prepared_version,
    'source_content_updated_at', p_source_content_updated_at,
    'packet_version', 'social-content-decision-review/v1',
    'work_item_id', v_work_item_id,
    'approval_id', v_approval_id,
    'evidence_receipt_count', 6,
    'external_execution_enabled', false,
    'side_effects', jsonb_build_object(
      'provider_call', false, 'upload', false, 'publish', false,
      'external_schedule', false, 'notify', false
    )
  );
  UPDATE public.social_content_calendar_items
  SET metadata = COALESCE(metadata, '{}'::JSONB)
      || jsonb_build_object('platform_submission_review', v_review_metadata)
  WHERE id = p_calendar_item_id;

  RETURN jsonb_build_object(
    'work_item_id', v_work_item_id,
    'approval_id', v_approval_id,
    'run_id', v_run_id,
    'content_updated_at', v_prepared_version,
    'source_content_updated_at', p_source_content_updated_at,
    'current_gate', 'platform_submission',
    'next_gate', 'platform_submission',
    'receipt_kinds', to_jsonb(v_required_kinds),
    'idempotent_replay', false,
    'external_execution', false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_instagram_platform_submission_review(UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, JSONB, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_instagram_platform_submission_review(UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, JSONB, UUID, TEXT)
  TO service_role;

COMMENT ON FUNCTION public.prepare_instagram_platform_submission_review(UUID, UUID, UUID, TIMESTAMPTZ, TIMESTAMPTZ, JSONB, UUID, TEXT) IS
  'Idempotently records six immutable Instagram evidence receipts and prepares an internal platform-submission packet without external execution.';
