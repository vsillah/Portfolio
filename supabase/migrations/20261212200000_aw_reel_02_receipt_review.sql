-- AW-REEL-02 receipt review
--
-- This is an additive, version-bound internal review path. It records exactly
-- six immutable evidence receipts for one Social Content item and prepares a
-- pending YouTube platform-submission packet. It never uploads, calls a
-- provider, creates a platform draft, schedules, publishes, sends, or mutates
-- an order.

CREATE TABLE IF NOT EXISTS public.social_content_receipt_review_receipts (
  receipt_id TEXT PRIMARY KEY,
  social_content_id UUID NOT NULL REFERENCES public.social_content_queue(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('source','voice','framework','privacy','visual','challenger')),
  packet_id TEXT NOT NULL,
  evidence_fingerprint TEXT NOT NULL,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  source_commit TEXT NOT NULL,
  package_receipt_sha256 TEXT NOT NULL,
  mp4_sha256 TEXT NOT NULL,
  thumbnail_sha256 TEXT NOT NULL,
  content_version TEXT NOT NULL,
  source_content_updated_at TIMESTAMPTZ NOT NULL,
  content_updated_at TIMESTAMPTZ NOT NULL,
  claim TEXT NOT NULL,
  claim_boundaries JSONB NOT NULL,
  artifact_hashes JSONB NOT NULL,
  receipt JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (social_content_id, kind),
  UNIQUE (social_content_id, packet_id),
  CONSTRAINT social_content_receipt_review_boundaries_array
    CHECK (jsonb_typeof(claim_boundaries) = 'array'),
  CONSTRAINT social_content_receipt_review_hashes_object
    CHECK (jsonb_typeof(artifact_hashes) = 'object'),
  CONSTRAINT social_content_receipt_review_receipt_object
    CHECK (jsonb_typeof(receipt) = 'object')
);

ALTER TABLE public.social_content_receipt_review_receipts ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.reject_social_content_receipt_review_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'Social Content receipt-review receipts are immutable';
END;
$$;

DROP TRIGGER IF EXISTS social_content_receipt_review_immutable
  ON public.social_content_receipt_review_receipts;
CREATE TRIGGER social_content_receipt_review_immutable
  BEFORE UPDATE OR DELETE ON public.social_content_receipt_review_receipts
  FOR EACH ROW EXECUTE FUNCTION public.reject_social_content_receipt_review_change();

REVOKE ALL ON TABLE public.social_content_receipt_review_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.social_content_receipt_review_receipts TO service_role;
COMMENT ON TABLE public.social_content_receipt_review_receipts IS
  'Append-only, attributable Social Content review evidence. Rows never authorize external execution.';

CREATE OR REPLACE FUNCTION public.record_aw_reel_02_receipt_review(
  p_social_content_id UUID,
  p_source_content_updated_at TIMESTAMPTZ,
  p_reviewer_id UUID,
  p_approved_packet_ids JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item public.social_content_queue%ROWTYPE;
  v_rag JSONB;
  v_hosting JSONB;
  v_side_effects JSONB;
  v_kind TEXT;
  v_packet_id TEXT;
  v_fingerprint TEXT;
  v_receipt_id TEXT;
  v_bundle JSONB := '{}'::JSONB;
  v_receipt JSONB;
  v_artifacts JSONB;
  v_existing_count INTEGER;
  v_projected_at TIMESTAMPTZ;
  v_content_version TEXT := 'aw-reel-02:sha256:02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34';
  v_privacy_receipt_id UUID := gen_random_uuid();
  v_run_id UUID := gen_random_uuid();
  v_approval_id UUID := gen_random_uuid();
  v_work_item_id UUID := gen_random_uuid();
  v_privacy_key TEXT := 'aw-reel-02:02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34:privacy';
  v_packet JSONB;
  v_candidate JSONB;
BEGIN
  IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_reviewer_id IS NULL THEN RAISE EXCEPTION 'Reviewer identity required'; END IF;
  IF p_social_content_id IS DISTINCT FROM '1a0d1218-a8de-4ee1-9587-bbd66917d389'::UUID THEN
    RAISE EXCEPTION 'AW-REEL-02 record required';
  END IF;
  IF jsonb_typeof(p_approved_packet_ids) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_approved_packet_ids) <> 6
     OR (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(p_approved_packet_ids)) <> 6 THEN
    RAISE EXCEPTION 'Exactly six unique attributable receipt packets are required';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('source','aw-reel-02-review-packet:source:92e17c254f2dc3daf5fa'),
      ('voice','aw-reel-02-review-packet:voice:70f460f8150840920210'),
      ('framework','aw-reel-02-review-packet:framework:4852db70285ed4bffa3a'),
      ('privacy','aw-reel-02-review-packet:privacy:b2a361c97016e6ce8aeb'),
      ('visual','aw-reel-02-review-packet:visual:237eddbeea8f973f240d'),
      ('challenger','aw-reel-02-review-packet:challenger:8e217ab0939568375083')
    ) expected(kind, packet_id)
    WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(p_approved_packet_ids) p WHERE p.value = expected.packet_id)
  ) THEN
    RAISE EXCEPTION 'Approved packet identities do not match the six AW-REEL-02 packets';
  END IF;

  SELECT * INTO v_item FROM public.social_content_queue
  WHERE id = p_social_content_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Canonical Social Content record missing'; END IF;
  v_rag := COALESCE(v_item.rag_context, '{}'::JSONB);
  v_hosting := COALESCE(v_rag -> 'asset_hosting', '{}'::JSONB);
  v_side_effects := v_rag -> 'side_effects';
  SELECT count(*) INTO v_existing_count
  FROM public.social_content_receipt_review_receipts
  WHERE social_content_id = p_social_content_id;
  IF v_item.status IS DISTINCT FROM 'draft'
     OR v_item.platform IS DISTINCT FROM 'youtube'
     OR (v_existing_count = 0 AND v_item.updated_at IS DISTINCT FROM p_source_content_updated_at)
     OR v_rag ->> 'candidate_id' IS DISTINCT FROM 'AW-REEL-02'
     OR v_rag ->> 'source_commit' IS DISTINCT FROM 'f58a9fd41745c83681acb60fe74caa2eed66cba5'
     OR v_rag ->> 'package_receipt_sha256' IS DISTINCT FROM '02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34'
     OR v_rag ->> 'claim' IS DISTINCT FROM 'The public Agentified workshop makes missing evidence and an explicit human disposition visible in its L16 audit lesson.'
     OR v_rag -> 'claim_boundaries' IS DISTINCT FROM '["No real stale-source incident claim","No learner or customer outcome claim","No live-provider behavior claim","No autonomous-agent execution claim"]'::JSONB
     OR v_rag ->> 'external_execution_enabled' IS DISTINCT FROM 'false'
     OR jsonb_typeof(v_side_effects) IS DISTINCT FROM 'object'
     OR COALESCE(v_side_effects ->> 'notify','true') IS DISTINCT FROM 'false'
     OR COALESCE(v_side_effects ->> 'upload','true') IS DISTINCT FROM 'false'
     OR COALESCE(v_side_effects ->> 'publish','true') IS DISTINCT FROM 'false'
     OR COALESCE(v_side_effects ->> 'schedule','true') IS DISTINCT FROM 'false'
     OR COALESCE(v_side_effects ->> 'cross_post','true') IS DISTINCT FROM 'false'
     OR COALESCE(v_side_effects ->> 'provider_calls','true') IS DISTINCT FROM 'false'
     OR v_hosting ->> 'source_commit' IS DISTINCT FROM 'f58a9fd41745c83681acb60fe74caa2eed66cba5'
     OR v_hosting ->> 'video_sha256' IS DISTINCT FROM '9353315a21d1f81bea1f7c747402f1918bc689abf0e7dd30146d8278ac4e1da7'
     OR v_hosting ->> 'thumbnail_sha256' IS DISTINCT FROM '6d8fe4fa9ea18ea78ef66ec642242e612a9b68b2e371ec390da20d969f234b95'
     OR v_item.video_url IS DISTINCT FROM v_hosting ->> 'video_url'
     OR v_item.image_url IS DISTINCT FROM v_hosting ->> 'thumbnail_url'
     OR v_item.scheduled_for IS NOT NULL OR v_item.published_at IS NOT NULL OR v_item.platform_post_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.social_content_publishes WHERE content_id = p_social_content_id)
  THEN
    RAISE EXCEPTION 'AW-REEL-02 evidence, claim, asset, lock, or publication state mismatched';
  END IF;

  IF v_existing_count NOT IN (0, 6) THEN RAISE EXCEPTION 'Partial AW-REEL-02 receipt set exists'; END IF;
  IF v_existing_count = 6 THEN
    SELECT id INTO v_privacy_receipt_id FROM public.social_content_decision_receipts
      WHERE idempotency_key = v_privacy_key AND social_content_id = p_social_content_id;
    IF v_privacy_receipt_id IS NULL OR v_rag ->> 'current_gate' IS DISTINCT FROM 'platform_submission' THEN
      RAISE EXCEPTION 'Existing AW-REEL-02 receipt set is not bound to its privacy decision';
    END IF;
    RETURN jsonb_build_object('recorded', true, 'idempotent_replay', true,
      'receipt_ids', (SELECT jsonb_agg(receipt_id ORDER BY kind) FROM public.social_content_receipt_review_receipts WHERE social_content_id = p_social_content_id),
      'privacy_decision_receipt_id', v_privacy_receipt_id, 'content_updated_at', v_item.updated_at,
      'content_version', v_content_version, 'external_execution', false);
  END IF;

  UPDATE public.social_content_queue SET updated_at = now()
    WHERE id = p_social_content_id RETURNING updated_at INTO v_projected_at;
  IF v_projected_at <= p_source_content_updated_at THEN RAISE EXCEPTION 'Receipt-review version did not advance'; END IF;

  FOR v_kind, v_packet_id, v_fingerprint IN
    SELECT * FROM (VALUES
      ('source','aw-reel-02-review-packet:source:92e17c254f2dc3daf5fa','92e17c254f2dc3daf5fa'),
      ('voice','aw-reel-02-review-packet:voice:70f460f8150840920210','70f460f8150840920210'),
      ('framework','aw-reel-02-review-packet:framework:4852db70285ed4bffa3a','4852db70285ed4bffa3a'),
      ('privacy','aw-reel-02-review-packet:privacy:b2a361c97016e6ce8aeb','b2a361c97016e6ce8aeb'),
      ('visual','aw-reel-02-review-packet:visual:237eddbeea8f973f240d','237eddbeea8f973f240d'),
      ('challenger','aw-reel-02-review-packet:challenger:8e217ab0939568375083','8e217ab0939568375083')
    ) expected(kind, packet_id, fingerprint)
  LOOP
    v_receipt_id := v_packet_id || ':approved';
    v_artifacts := jsonb_build_object(
      'source_commit','f58a9fd41745c83681acb60fe74caa2eed66cba5',
      'package_receipt_sha256','02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34',
      'master_sha256','9353315a21d1f81bea1f7c747402f1918bc689abf0e7dd30146d8278ac4e1da7',
      'thumbnail_sha256','6d8fe4fa9ea18ea78ef66ec642242e612a9b68b2e371ec390da20d969f234b95');
    v_receipt := jsonb_build_object(
      'receipt_id',v_receipt_id,'kind',v_kind,'packet_id',v_packet_id,
      'evidence_fingerprint',v_fingerprint,'status','approved',
      'social_content_id',p_social_content_id,'reviewer_id',p_reviewer_id,
      'source_commit','f58a9fd41745c83681acb60fe74caa2eed66cba5',
      'package_receipt_sha256','02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34',
      'content_version',v_content_version,'source_content_updated_at',p_source_content_updated_at,
      'content_updated_at',v_projected_at,'claim',v_rag ->> 'claim',
      'claim_boundaries',v_rag -> 'claim_boundaries','external_execution',false,
      'artifact_hashes',v_artifacts);
    IF v_kind = 'visual' THEN
      v_receipt := v_receipt || jsonb_build_object('asset_sha256','sha256:6d8fe4fa9ea18ea78ef66ec642242e612a9b68b2e371ec390da20d969f234b95','asset_path',v_item.image_url);
    END IF;
    INSERT INTO public.social_content_receipt_review_receipts
      (receipt_id,social_content_id,kind,packet_id,evidence_fingerprint,reviewer_id,source_commit,
       package_receipt_sha256,mp4_sha256,thumbnail_sha256,content_version,source_content_updated_at,
       content_updated_at,claim,claim_boundaries,artifact_hashes,receipt)
    VALUES (v_receipt_id,p_social_content_id,v_kind,v_packet_id,v_fingerprint,p_reviewer_id,
      'f58a9fd41745c83681acb60fe74caa2eed66cba5','02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34',
      '9353315a21d1f81bea1f7c747402f1918bc689abf0e7dd30146d8278ac4e1da7','6d8fe4fa9ea18ea78ef66ec642242e612a9b68b2e371ec390da20d969f234b95',
      v_content_version,p_source_content_updated_at,v_projected_at,v_rag ->> 'claim',v_rag -> 'claim_boundaries',v_artifacts,v_receipt);
    v_bundle := v_bundle || jsonb_build_object(v_kind, v_receipt);
  END LOOP;

  v_candidate := jsonb_build_object('post_text',v_item.post_text,'cta_text',v_item.cta_text,'cta_url',v_item.cta_url,
    'youtube_title',v_item.youtube_title,'youtube_description',v_item.youtube_description,'video_url',v_item.video_url,
    'media_sha256','9353315a21d1f81bea1f7c747402f1918bc689abf0e7dd30146d8278ac4e1da7','image_url',v_item.image_url,
    'visual_sha256','sha256:6d8fe4fa9ea18ea78ef66ec642242e612a9b68b2e371ec390da20d969f234b95','thumbnail_direction','A',
    'thumbnail_selection_receipt_id','aw-reel-02-review-packet:visual:237eddbeea8f973f240d:approved',
    'description_receipt_id','aw-reel-02-description:02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34',
    'evidence_receipt_id','aw-reel-02-evidence:02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34');
  v_packet := jsonb_build_object('version','social-content-decision-review/v1','platform','youtube',
    'approval_id',v_approval_id,'run_id',v_run_id,'work_item_id',v_work_item_id,'content_id',p_social_content_id,
    'content_version',v_content_version,'content_updated_at',v_projected_at,'prepared_from_content_updated_at',p_source_content_updated_at,
    'current_gate','privacy','next_gate','platform_submission','privacy_decision_receipt_id',v_privacy_receipt_id,
    'receipts',v_bundle,'candidate_projection',v_candidate,'external_execution',false);
  INSERT INTO public.agent_runs
    (id,agent_key,runtime,kind,title,status,subject_type,subject_id,subject_label,current_step,
     trigger_source,triggered_by_user_id,metadata,idempotency_key,updated_at)
  VALUES (v_run_id,'chief-of-staff','manual','social_content_review','AW-REEL-02 receipt review','waiting_for_approval',
    'social_content_internal_review',p_social_content_id::TEXT,'Social Content','Awaiting privacy decision',
    'portfolio_operator',p_reviewer_id,jsonb_build_object('review_packet',v_packet,'external_execution',false),v_privacy_key || ':run',v_projected_at);
  INSERT INTO public.agent_approvals (id,run_id,approval_type,status,requested_by_agent_key,metadata)
  VALUES (v_approval_id,v_run_id,'social_content_internal_review','pending','chief-of-staff',jsonb_build_object('review_packet',v_packet,'external_execution',false));
  INSERT INTO public.agent_work_items
    (id,title,objective,status,priority,owner_agent_key,owner_runtime,source_type,source_id,source_label,
     source_run_id,active_run_id,overlap_group,validation_summary,approval_id,metadata,idempotency_key,updated_at)
  VALUES (v_work_item_id,'Review AW-REEL-02 receipts','Review six exact attributable AW-REEL-02 receipts before platform submission.',
    'ready_for_review','high','chief-of-staff','manual','social_content_internal_review',p_social_content_id::TEXT,'Social Content',
    v_run_id,v_run_id,'social-content-review','Six immutable receipts recorded; external execution remains disabled.',v_approval_id,
    jsonb_build_object('review_packet',v_packet,'external_execution',false),v_privacy_key,v_projected_at);
  INSERT INTO public.social_content_decision_receipts
    (id,social_content_id,agent_run_id,agent_approval_id,agent_work_item_id,content_updated_at,decision,decided_by_user_id,
     current_gate,next_internal_gate,receipt_bundle,candidate_projection,idempotency_key,command_name,command_payload)
  VALUES (v_privacy_receipt_id,p_social_content_id,v_run_id,v_approval_id,v_work_item_id,v_projected_at,'approve',p_reviewer_id,
    'privacy','platform_submission',v_bundle,v_candidate,v_privacy_key,'approve_privacy',jsonb_build_object('external_execution',false));
  UPDATE public.social_content_queue SET rag_context = v_rag || jsonb_build_object(
    'content_version',v_content_version,'current_gate','platform_submission','latest_internal_decision_receipt_id',v_privacy_receipt_id,
    'latest_internal_decision','approve','latest_internal_decision_command','approve_privacy',
    'aw_reel_02_receipt_review',jsonb_build_object('receipt_ids',(SELECT jsonb_agg(receipt_id ORDER BY kind) FROM public.social_content_receipt_review_receipts WHERE social_content_id=p_social_content_id),'content_version',v_content_version,'external_execution',false),
    'copy_review_evidence_receipts',v_bundle,'copy_review_candidate_projection',v_candidate), updated_at = v_projected_at
  WHERE id = p_social_content_id;
  RETURN jsonb_build_object('recorded',true,'idempotent_replay',false,
    'receipt_ids',(SELECT jsonb_agg(receipt_id ORDER BY kind) FROM public.social_content_receipt_review_receipts WHERE social_content_id=p_social_content_id),
    'privacy_decision_receipt_id',v_privacy_receipt_id,'content_updated_at',v_projected_at,'content_version',v_content_version,'external_execution',false);
END;
$$;

CREATE OR REPLACE FUNCTION public.prepare_aw_reel_02_youtube_platform_submission_review(
  p_social_content_id UUID,
  p_expected_content_updated_at TIMESTAMPTZ,
  p_privacy_decision_receipt_id UUID,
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
  v_rag JSONB;
  v_privacy public.social_content_decision_receipts%ROWTYPE;
  v_run_id UUID := gen_random_uuid();
  v_approval_id UUID := gen_random_uuid();
  v_work_item_id UUID := gen_random_uuid();
  v_packet JSONB;
  v_candidate JSONB;
  v_receipts JSONB;
  v_existing public.agent_work_items%ROWTYPE;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF current_user <> 'service_role' THEN RAISE EXCEPTION 'Service role required'; END IF;
  IF p_social_content_id IS DISTINCT FROM '1a0d1218-a8de-4ee1-9587-bbd66917d389'::UUID
     OR p_triggered_by_user_id IS NULL OR NULLIF(BTRIM(p_idempotency_key),'') IS NULL THEN
    RAISE EXCEPTION 'Exact AW-REEL-02 platform-review identity required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_idempotency_key,0));
  SELECT * INTO v_existing FROM public.agent_work_items WHERE idempotency_key=p_idempotency_key;
  IF FOUND THEN RETURN jsonb_build_object('work_item_id',v_existing.id,'approval_id',v_existing.approval_id,'run_id',v_existing.active_run_id,
    'content_updated_at',p_expected_content_updated_at,'current_gate','platform_submission','next_gate','platform_submission','idempotent_replay',true,'external_execution',false); END IF;
  SELECT * INTO v_item FROM public.social_content_queue WHERE id=p_social_content_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Canonical Social Content record missing'; END IF;
  v_rag := COALESCE(v_item.rag_context,'{}'::JSONB);
  SELECT * INTO v_privacy FROM public.social_content_decision_receipts
    WHERE id=p_privacy_decision_receipt_id AND social_content_id=p_social_content_id AND decision='approve'
      AND current_gate='privacy' AND next_internal_gate='platform_submission' AND command_name='approve_privacy';
  IF NOT FOUND OR v_item.updated_at IS DISTINCT FROM p_expected_content_updated_at
     OR v_rag ->> 'current_gate' IS DISTINCT FROM 'platform_submission'
     OR v_rag ->> 'latest_internal_decision_receipt_id' IS DISTINCT FROM p_privacy_decision_receipt_id::TEXT
     OR v_rag ->> 'content_version' IS DISTINCT FROM 'aw-reel-02:sha256:02057f0a0dac3a29aee9dd9c7f4498dbff93b51741fc4b6fed41c40521b61d34'
     OR (SELECT count(*) FROM public.social_content_receipt_review_receipts WHERE social_content_id=p_social_content_id) <> 6
     OR v_item.scheduled_for IS NOT NULL OR v_item.published_at IS NOT NULL OR v_item.platform_post_id IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.social_content_publishes WHERE content_id=p_social_content_id) THEN
    RAISE EXCEPTION 'AW-REEL-02 receipt, version, or publication gate mismatch';
  END IF;
  v_receipts := v_privacy.receipt_bundle;
  v_candidate := v_privacy.candidate_projection;
  v_packet := jsonb_build_object('version','social-content-decision-review/v1','platform','youtube','approval_id',v_approval_id,
    'run_id',v_run_id,'work_item_id',v_work_item_id,'content_id',p_social_content_id,'content_version',v_rag ->> 'content_version',
    'content_updated_at',v_now,'prepared_from_content_updated_at',p_expected_content_updated_at,'current_gate','platform_submission',
    'next_gate','platform_submission','privacy_decision_receipt_id',p_privacy_decision_receipt_id,'receipts',v_receipts,
    'source_receipts',v_receipts,'candidate_projection',v_candidate,'idempotency_key',p_idempotency_key,'external_execution',false,
    'boundary','Internal platform-submission gate only. Uploads, provider calls, scheduling, publishing, and notifications remain closed.');
  INSERT INTO public.agent_runs
    (id,agent_key,runtime,kind,title,status,subject_type,subject_id,subject_label,current_step,trigger_source,triggered_by_user_id,metadata,idempotency_key,updated_at)
  VALUES (v_run_id,'chief-of-staff','manual','social_content_review','AW-REEL-02 YouTube platform-submission review','waiting_for_approval',
    'social_content_internal_review',p_social_content_id::TEXT,'Social Content','Awaiting platform-submission decision','portfolio_operator',p_triggered_by_user_id,
    jsonb_build_object('review_packet',v_packet,'external_execution',false),p_idempotency_key || ':run',v_now);
  INSERT INTO public.agent_approvals (id,run_id,approval_type,status,requested_by_agent_key,metadata)
  VALUES (v_approval_id,v_run_id,'social_content_internal_review','pending','chief-of-staff',jsonb_build_object('review_packet',v_packet,'external_execution',false));
  INSERT INTO public.agent_work_items
    (id,title,objective,status,priority,owner_agent_key,owner_runtime,source_type,source_id,source_label,source_run_id,active_run_id,overlap_group,validation_summary,approval_id,metadata,idempotency_key,updated_at)
  VALUES (v_work_item_id,'Review AW-REEL-02 YouTube platform submission','Review the exact AW-REEL-02 receipts and approved YouTube package.',
    'ready_for_review','high','chief-of-staff','manual','social_content_internal_review',p_social_content_id::TEXT,'Social Content',v_run_id,v_run_id,
    'social-content-review','Receipt review passed; external execution remains disabled.',v_approval_id,jsonb_build_object('review_packet',v_packet,'external_execution',false),p_idempotency_key,v_now);
  UPDATE public.social_content_queue SET rag_context = v_rag || jsonb_build_object('mobile_decision_review',v_packet,
    'aw_reel_02_platform_submission_review',jsonb_build_object('work_item_id',v_work_item_id,'approval_id',v_approval_id,'run_id',v_run_id,'external_execution',false)),
    updated_at=v_now WHERE id=p_social_content_id;
  RETURN jsonb_build_object('work_item_id',v_work_item_id,'approval_id',v_approval_id,'run_id',v_run_id,'content_updated_at',v_now,
    'current_gate','platform_submission','next_gate','platform_submission','idempotent_replay',false,'external_execution',false);
END;
$$;

REVOKE ALL ON FUNCTION public.record_aw_reel_02_receipt_review(UUID,TIMESTAMPTZ,UUID,JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_aw_reel_02_receipt_review(UUID,TIMESTAMPTZ,UUID,JSONB) TO service_role;
REVOKE ALL ON FUNCTION public.prepare_aw_reel_02_youtube_platform_submission_review(UUID,TIMESTAMPTZ,UUID,UUID,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_aw_reel_02_youtube_platform_submission_review(UUID,TIMESTAMPTZ,UUID,UUID,TEXT) TO service_role;

COMMENT ON FUNCTION public.record_aw_reel_02_receipt_review(UUID,TIMESTAMPTZ,UUID,JSONB) IS
  'Records exactly six immutable AW-REEL-02 review receipts; no external execution.';
COMMENT ON FUNCTION public.prepare_aw_reel_02_youtube_platform_submission_review(UUID,TIMESTAMPTZ,UUID,UUID,TEXT) IS
  'Prepares one pending AW-REEL-02 YouTube platform-submission review packet; no external execution.';
