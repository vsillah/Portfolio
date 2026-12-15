-- An approved calendar proposal is distinct from a schedule, a submission
-- decision and a release. The historical reconciliation RPC stays unchanged.
CREATE OR REPLACE FUNCTION public.check_agentified_instagram_carousel(
  p_package jsonb, p_calendar_id uuid, p_content_id uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  b jsonb := p_package->'binding';
  slides jsonb := p_package->'ordered_slides';
  slot timestamptz := (b->>'scheduled_for')::timestamptz;
  proof public.social_topic_source_receipts%ROWTYPE;
  research public.social_content_research_packets%ROWTYPE;
  freshness jsonb;
  hashes jsonb;
  urls text[];
  claims text;
  manifest text;
  c_row public.social_content_calendar_items%ROWTYPE;
  q_row public.social_content_queue%ROWTYPE;
  w public.agent_work_items%ROWTYPE;
  m jsonb;
  ctx jsonb;
  review jsonb;
  claim jsonb;
  draft jsonb;
  prepared jsonb;
  packet jsonb;
  jit jsonb;
  review_locks constant jsonb := '{"approve":false,"publish":false,"upload":false,"provider_calls":false,"provider_generation":false,"schedule":false,"external_schedule":false,"external_post":false,"slack_send":false,"sms":false,"gmail":false}';
BEGIN
  IF p_package->>'scope' IS DISTINCT FROM 'internal_calendar_intake'
    OR p_package->'external_execution' IS DISTINCT FROM 'false'::jsonb
    OR NOT COALESCE(b @> '{"product":"agentified","channel":"instagram","destination":"@amadutown"}'
      AND b->>'reference' ~ '^[A-Z0-9-]{3,64}$' AND length(trim(b->>'title'))>0, false)
    OR NOT COALESCE(isfinite(slot) AND (b->>'expires_at')::timestamptz > greatest(now(), slot)
      AND isfinite((b->>'expires_at')::timestamptz)
      AND (p_package->>'visual_human_qa_approved_at')::timestamptz <= (p_package->>'authorized_at')::timestamptz
      AND (p_package->>'authorized_at')::timestamptz <= now()
      AND (b->>'source_commit') ~ '^[a-f0-9]{40}$', false)
    OR EXISTS (SELECT FROM unnest(ARRAY['manifest_sha256','source_manifest_sha256','package_fingerprint','human_qa_sha256']) k
      WHERE coalesce(b->>k,'') !~ '^[a-f0-9]{64}$')
    OR jsonb_array_length(slides) IS DISTINCT FROM 8 THEN
    RAISE EXCEPTION 'Missing or expired authorized Instagram package';
  END IF;
  SELECT jsonb_agg(s->'asset_sha256' ORDER BY n), array_agg(s->>'asset_url' ORDER BY n),
    string_agg(s->>'claim', E'\n\n' ORDER BY n),
    '[' || string_agg('[' || n || ',' || (s->'asset_sha256')::text || ',' || (s->'claim')::text || ',' || (s->'source_sha256')::text || ']', ',' ORDER BY n) || ']'
    INTO hashes, urls, claims, manifest FROM jsonb_array_elements(slides) WITH ORDINALITY t(s,n);
  IF hashes IS DISTINCT FROM b->'asset_sha256s' OR claims IS DISTINCT FROM p_package->>'caption'
    OR encode(sha256(convert_to(manifest,'UTF8')),'hex') IS DISTINCT FROM b->>'source_manifest_sha256'
    OR (SELECT count(DISTINCT s->>'asset_sha256') FROM jsonb_array_elements(slides) s) <> 8
    OR (SELECT count(DISTINCT s->>'alt_text') FROM jsonb_array_elements(slides) s) <> 8
    OR (SELECT count(DISTINCT u) FROM unnest(urls) u) <> 8
    OR EXISTS (SELECT FROM jsonb_array_elements(slides) WITH ORDINALITY t(s,n)
      WHERE s->'order' IS DISTINCT FROM to_jsonb(n) OR nullif(trim(s->>'claim'),'') IS NULL
        OR nullif(trim(s->>'alt_text'),'') IS NULL OR coalesce(s->>'asset_sha256','') !~ '^[a-f0-9]{64}$'
        OR coalesce(s->>'asset_url','') !~ '^https://amadutown\.com/(campaigns|review-assets)/([a-z0-9_-]+/)*[a-z0-9_-]+\.(png|jpg|jpeg)$'
        OR coalesce(s->>'source_url','') !~ '^https://amadutown\.com/[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*$'
        OR coalesce(s->>'source_sha256','') !~ '^[a-f0-9]{64}$') THEN
    RAISE EXCEPTION 'Carousel order, claim, asset or alt binding mismatch';
  END IF;
  PERFORM 1 FROM public.attraction_campaigns
    WHERE id = (b->>'campaign_id')::uuid AND updated_at = (b->>'campaign_version')::timestamptz AND updated_at <= now()
      AND slug LIKE 'agentified-workshop-%'
      AND status = 'active' AND starts_at <= now() AND ends_at >= slot AND ends_at > now() FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Current active workshop version required'; END IF;
  SELECT * INTO proof FROM public.social_topic_source_receipts
    WHERE receipt_id = b->>'source_receipt_id' AND metadata->'instagram_carousel' = p_package
      AND product_identity = 'agentified' AND approval_status = 'approved' AND privacy_classification = 'public_safe'
      AND source_kind IN ('approved_repository_document','approved_repository_implementation','amadutown_product')
      AND NOT raw_content_included AND nullif(trim(approved_by),'') IS NOT NULL AND nullif(trim(provenance),'') IS NOT NULL
      AND observed_at <= approved_at AND approved_at <= now() AND approved_summary = replace(claims,E'\n\n',' ')
      AND summary_sha256 = encode(sha256(convert_to(approved_summary,'UTF8')),'hex')
      AND receipt_id = 'coverage:' || left(encode(sha256(convert_to(concat_ws('|',source_kind,source_id,product_identity,lifecycle_stage,summary_sha256),'UTF8')),'hex'),32)
    FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved public first-party receipt required'; END IF;
  SELECT * INTO research FROM public.social_content_research_packets
    WHERE id = (b->>'source_packet_id')::uuid AND updated_at = (b->>'source_version')::timestamptz AND updated_at <= now()
      AND status = 'approved' AND pattern_status = 'usable_framework' AND outlier_score IS NOT NULL
      AND source_url = proof.evidence_url AND nullif(trim(privacy_notes),'') IS NOT NULL
      AND pattern_packet#>'{practitioner_evidence,supported_claims}' = (SELECT jsonb_agg(s->'claim' ORDER BY n) FROM jsonb_array_elements(slides) WITH ORDINALITY t(s,n))
      AND pattern_packet#>>'{practitioner_evidence,source_provenance,0,source_id}' = proof.receipt_id
      AND pattern_packet#>'{practitioner_evidence,source_provenance,0,approved_for_public_use}' = 'true'::jsonb
      AND pattern_packet->'practitioner_evidence' @> '{"status":"approved","disclosure_boundary":{"classification":"anonymized"},"redaction_receipt":{"status":"passed"}}'
      AND pattern_packet#>'{practitioner_evidence,redaction_receipt,unresolved_identifier_types}' = '[]'::jsonb
      AND nullif(trim(pattern_packet#>>'{practitioner_evidence,redaction_receipt,receipt_id}'),'') IS NOT NULL
      AND (pattern_packet#>>'{practitioner_evidence,redaction_receipt,reviewed_at}')::timestamptz <= updated_at FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Exact approved research, claims and redaction required'; END IF;
  freshness := research.actor_metadata->'source_freshness_receipt';
  IF NOT COALESCE(freshness @> '{"status":"passed","provenance_status":"verified_primary_source","privacy_clearance":{"status":"cleared"},"rights_clearance":{"status":"cleared_for_bounded_claim_support"}}'
      AND freshness->>'source_url' = research.source_url AND freshness->>'evidence_version' = b->>'source_version'
      AND (freshness->>'observed_at')::timestamptz <= research.updated_at AND (freshness->>'expires_at')::timestamptz > greatest(slot,now())
      AND freshness->'source_hashes'->>research.source_url = freshness->>'source_sha256', false)
    OR EXISTS (SELECT FROM jsonb_array_elements(slides) s WHERE freshness->'source_hashes'->>(s->>'source_url') IS DISTINCT FROM s->>'source_sha256') THEN
    RAISE EXCEPTION 'Stale, changed or unverified first-party evidence';
  END IF;

  -- Include cancelled slots, superseded queue identities and skipped attempts.
  -- Follow the backlog's UTC Monday week and one slot per channel/day.
  IF (SELECT count(*) FROM public.social_content_calendar_items c
    WHERE c.id IS DISTINCT FROM p_calendar_id AND c.due_status IS DISTINCT FROM 'cancelled'
      AND date_trunc('week', c.scheduled_for AT TIME ZONE 'UTC')=date_trunc('week',slot AT TIME ZONE 'UTC')) >= 3 THEN
    RAISE EXCEPTION 'Weekly social calendar capacity exhausted';
  END IF;
  IF EXISTS (SELECT FROM public.social_content_calendar_items c WHERE c.id IS DISTINCT FROM p_calendar_id AND (
      c.social_content_id = p_content_id OR c.metadata->>'visual_source_manifest_sha256' = b->>'source_manifest_sha256'
      OR c.metadata#>>'{instagram_carousel,binding,reference}' = b->>'reference'
      OR c.metadata#>>'{instagram_carousel,binding,package_fingerprint}' = b->>'package_fingerprint'
      OR c.metadata#>'{visual_asset_binding,asset_sha256s}' ?| ARRAY(SELECT jsonb_array_elements_text(hashes))
      OR c.metadata#>'{visual_asset_binding,carousel_slide_urls}' ?| urls
      OR (c.channel='instagram' AND (c.title=b->>'title' OR c.metadata->>'agentified_asset_id'=b->>'reference'
        OR (c.scheduled_for AT TIME ZONE 'UTC')::date = (slot AT TIME ZONE 'UTC')::date
        OR (c.scheduled_for AT TIME ZONE 'America/New_York')::date = (slot AT TIME ZONE 'America/New_York')::date))))
    OR EXISTS (SELECT FROM public.social_content_queue q WHERE q.id IS DISTINCT FROM p_content_id AND (
      q.rag_context->>'calendar_item_id'=p_calendar_id::text OR q.carousel_slide_urls && urls
      OR (q.platform='instagram' AND q.post_text=claims)
      OR q.rag_context#>>'{mobile_decision_review,source_manifest_sha256}' = b->>'source_manifest_sha256'
      OR q.rag_context#>'{mobile_decision_review,asset_sha256s}' ?| ARRAY(SELECT jsonb_array_elements_text(hashes))
      OR q.rag_context#>'{calendar_metadata,visual_asset_binding,asset_sha256s}' ?| ARRAY(SELECT jsonb_array_elements_text(hashes))))
    OR EXISTS (SELECT FROM public.social_content_platform_submission_receipts r WHERE r.social_content_id IS DISTINCT FROM p_content_id AND
      (r.calendar_item_id=p_calendar_id OR r.receipt_payload->>'source_manifest_sha256'=b->>'source_manifest_sha256'
        OR r.receipt_payload->'asset_sha256s' ?| ARRAY(SELECT jsonb_array_elements_text(hashes)))) THEN
    RAISE EXCEPTION 'Duplicate or historical carousel identity, slot or assets';
  END IF;
  IF p_calendar_id IS NOT NULL THEN
    SELECT * INTO c_row FROM public.social_content_calendar_items WHERE id=p_calendar_id
      AND campaign_id=(b->>'campaign_id')::uuid AND channel='instagram' AND title=b->>'title'
      AND scheduled_for=slot AND due_status='planned' AND NOT autonomy_eligible
      AND social_content_id IS NOT DISTINCT FROM p_content_id
      AND authorization_status=CASE WHEN p_content_id IS NULL THEN 'pending' ELSE 'authorized' END FOR SHARE;
    m := c_row.metadata;
    IF m->'instagram_carousel' IS DISTINCT FROM p_package OR m->>'visual_source_manifest_sha256' IS DISTINCT FROM b->>'source_manifest_sha256'
      OR m#>'{visual_asset_binding,asset_sha256s}' IS DISTINCT FROM hashes OR m#>'{visual_asset_binding,carousel_slide_urls}' IS DISTINCT FROM to_jsonb(urls)
      OR m ?| ARRAY['cancelled_at','canceled_at','prior_gate','platform_submission_reconciliation','publication_cancelled_at','schedule_cancelled_at']
      OR NOT (m @> '{"product_identity":"agentified","external_execution_enabled":false,"upload_enabled":false,"publish_enabled":false,"outreach_send_enabled":false,"schedule_enabled":false,"provider_generation_enabled":false}') THEN
      RAISE EXCEPTION 'Calendar identity or execution boundary mismatch';
    END IF;
  END IF;
  IF p_content_id IS NOT NULL THEN
    SELECT * INTO q_row FROM public.social_content_queue WHERE id=p_content_id AND platform='instagram'
      AND target_platforms=ARRAY['instagram'] AND status='approved' AND reviewed_by IS NOT NULL AND content_format='carousel'
      AND scheduled_for IS NULL AND published_at IS NULL AND platform_post_id IS NULL
      AND image_url IS NULL AND video_url IS NULL AND companion_post_text IS NULL AND cta_url IS NULL AND cta_text IS NULL
      AND coalesce(cardinality(hashtags),0)=0 AND post_text=claims AND carousel_slide_urls=urls
      AND carousel_slides=(SELECT jsonb_agg(jsonb_build_object('type',CASE WHEN n=1 THEN 'cover' ELSE 'principle' END,
        'headline',s->'claim','alt_text',s->'alt_text','asset_sha256',s->'asset_sha256') ORDER BY n) FROM jsonb_array_elements(slides) WITH ORDINALITY t(s,n))
      FOR SHARE;
    ctx := q_row.rag_context;
    jit := research.actor_metadata->'instagram_carousel_review';
    IF p_calendar_id IS NULL OR ctx#>'{calendar_metadata,instagram_carousel}' IS DISTINCT FROM p_package
      OR ctx->>'calendar_item_id' IS DISTINCT FROM p_calendar_id::text OR ctx->>'campaign_id' IS DISTINCT FROM b->>'campaign_id'
      OR (ctx->>'scheduled_for')::timestamptz IS DISTINCT FROM slot
      OR ctx ?| ARRAY['prior_gate','cancelled_at','canceled_at','platform_submission_reconciliation','schedule_recovery_resolution','schedule_cancelled_at','publication_cancelled_at','accelerated_campaign_activation']
      OR NOT (ctx @> '{"source":"social_content_calendar_authorization","channel":"instagram","authorization_status":"authorized","publish_gate":"platform_review_gated","external_execution_enabled":false,"section_gate_reviews":{"privacy":{"status":"approved"},"asset_packet":{"status":"approved"},"visual_assets":{"status":"approved"}}}')
      OR ctx#>'{practitioner_content_quality,evidence_packet}' IS DISTINCT FROM research.pattern_packet->'practitioner_evidence'
      OR m#>>'{platform_draft_handoff,social_content_id}' IS DISTINCT FROM p_content_id::text
      OR NOT COALESCE(jit @> jsonb_build_object('external_execution',false,'scheduled_for',b->'scheduled_for',
        'package_fingerprint',b->'package_fingerprint','source_manifest_sha256',b->'source_manifest_sha256',
        'evidence_version',b->'source_version','review_checks',m->'review_checks','jit_refresh_status',m->'jit_refresh_status',
        'content_packet_status',m->'content_packet_status','jit_refresh_packet_sha256',m->'jit_refresh_packet_sha256',
        'jit_refreshed_at',m->'jit_refreshed_at') AND (jit->>'jit_refreshed_at')::timestamptz <= research.updated_at,false)
      OR NOT COALESCE(m @> '{"review_checks":{"source":"pass_with_jit_refresh","privacy":"pass","originality":"pass"},"jit_refresh_status":"passed_internal_review","content_packet_status":"human_review_ready"}'
        AND m->>'jit_refresh_packet_sha256' ~ '^[a-f0-9]{64}$' AND (m->>'jit_refreshed_at')::timestamptz BETWEEN slot - interval '48 hours' AND now(), false) THEN
      RAISE EXCEPTION 'Current exact approved carousel, privacy, JIT and execution locks required';
    END IF;
    SELECT * INTO STRICT w FROM public.agent_work_items WHERE source_type='social_content_calendar_authorization' AND source_id=p_calendar_id::text FOR SHARE;
    IF w.id::text IS DISTINCT FROM m#>>'{platform_draft_handoff,work_item_id}' OR w.metadata->>'social_content_id' IS DISTINCT FROM p_content_id::text
      OR w.metadata->>'calendar_item_id' IS DISTINCT FROM c_row.id::text OR (w.metadata->>'scheduled_for')::timestamptz IS DISTINCT FROM slot
      OR w.metadata->'draft_handoff_only' IS DISTINCT FROM 'true'::jsonb
      OR w.metadata->>'campaign_phase' IS DISTINCT FROM c_row.campaign_phase OR ctx->>'campaign_phase' IS DISTINCT FROM c_row.campaign_phase
      OR w.metadata->>'campaign_id' IS DISTINCT FROM b->>'campaign_id' OR w.metadata->>'channel' IS DISTINCT FROM 'instagram'
      OR w.metadata->'research_packet_ids' IS DISTINCT FROM jsonb_build_array(b->>'source_packet_id')
      OR w.metadata->'external_execution_enabled' IS DISTINCT FROM 'false'::jsonb
      OR EXISTS (SELECT FROM unnest(ARRAY[m,ctx,w.metadata,ctx->'calendar_metadata']) obj
        WHERE obj->'external_execution_enabled' IS DISTINCT FROM 'false'::jsonb
          OR obj ?| ARRAY['prior_gate','cancelled_at','canceled_at','release_id','claimed_at','platform_submission_reconciliation','schedule_recovery_resolution','schedule_cancelled_at','publication_cancelled_at']
          OR EXISTS (SELECT FROM jsonb_each(obj) e WHERE e.key IN ('provider_generation_enabled','schedule_enabled','upload_enabled','publish_enabled','outreach_send_enabled','external_execution') AND e.value <> 'false'::jsonb)
          OR EXISTS (SELECT FROM jsonb_each(obj->'side_effects') e WHERE e.key <> 'social_content_draft_created' AND e.value <> 'false'::jsonb)
          OR EXISTS (SELECT FROM jsonb_each(obj#>'{platform_submission_orchestration,sideEffectsUntilFinalGate}') e WHERE e.value <> 'false'::jsonb)) THEN
      RAISE EXCEPTION 'Linked work and research identity mismatch';
    END IF;
    review := w.metadata#>'{rolling_review,instagram}';
    claim := w.metadata#>'{rolling_review_claims,instagram}';
    draft := w.metadata#>'{channel_lanes,instagram,draft_packet}';
    prepared := m->'publish_preparation';
    packet := ctx->'mobile_decision_review';
    IF w.status='queued' THEN
      IF ctx ? 'latest_internal_decision_receipt_id' OR review IS NOT NULL OR draft IS NOT NULL
        OR (claim IS NOT NULL AND claim->>'status' IS DISTINCT FROM 'preparing')
        OR prepared->>'status'='ready'
        OR w.metadata->'side_effects' IS DISTINCT FROM '{"provider_generation":false,"upload":false,"external_schedule":false,"publish":false,"external_post":false,"social_content_draft_created":true}'::jsonb THEN
        RAISE EXCEPTION 'Expected a pristine queued handoff before review';
      END IF;
    ELSIF w.status='ready_for_review' THEN
      IF w.metadata->'side_effects' IS DISTINCT FROM review_locks OR review->'side_effects' IS DISTINCT FROM review_locks
        OR draft->'side_effects' IS DISTINCT FROM review_locks
        OR NOT COALESCE(review->>'status'='in_review' AND review->>'content_version' ~ '^[a-f0-9]{64}$'
          AND review->>'lineage' ~ '^[a-f0-9]{64}$' AND (review->>'prepared_at')::timestamptz <= now()
          AND (review->>'source_expires_at')::timestamptz = date_trunc('milliseconds',(freshness->>'expires_at')::timestamptz)
          AND (review->>'trigger_at')::timestamptz <= (review->>'prepared_at')::timestamptz
          AND review->>'review_path'='/admin/social-content/' || q_row.id::text || '?step=copy'
          AND claim->>'status'='prepared' AND claim->'lineage'=review->'lineage' AND claim->'content_version'=review->'content_version'
          AND claim->'source_expires_at'=review->'source_expires_at' AND claim->'completed_at'=review->'prepared_at'
          AND claim->'trigger_at'=review->'trigger_at' AND w.metadata#>>'{channel_lanes,instagram,status}'='in_review'
          AND draft @> '{"channel":"instagram","approval_status":"in_review"}'
          AND draft->'shared_source' @> jsonb_build_object('campaign_id',c_row.campaign_id,'work_item_id',w.id,'calendar_item_id',c_row.id,
            'social_content_id',q_row.id,'campaign_phase',c_row.campaign_phase,'channel','instagram','content_updated_at',packet->'content_updated_at')
          AND (draft#>>'{shared_source,scheduled_for}')::timestamptz=slot
          AND draft->'fields' @> jsonb_build_object('content_format','carousel','post_text',claims,'cta',null,'cta_url',null,
            'canonical_practitioner_copy',jsonb_build_object('post_text',claims,'cta_text',null,'hormozi_framework',q_row.hormozi_framework),
            'practitioner_quality_receipt',jsonb_build_object('status','passed','social_content_id',q_row.id))
          AND draft#>'{fields,hashtags}'=to_jsonb(q_row.hashtags)
          AND draft#>'{fields,practitioner_content_quality,evidence_packet,supported_claims}'=ctx#>'{practitioner_content_quality,evidence_packet,supported_claims}'
          AND draft#>'{fields,practitioner_content_quality,evidence_packet,redaction_receipt,receipt_id}'=ctx#>'{practitioner_content_quality,evidence_packet,redaction_receipt,receipt_id}'
          AND draft#>'{fields,practitioner_content_quality,framework_application,receipt_id}'=ctx#>'{practitioner_content_quality,framework_application,receipt_id}'
          AND draft#>'{fields,carousel_slides}'=q_row.carousel_slides AND draft#>'{fields,carousel_slide_urls}'=to_jsonb(urls)
          AND packet->>'current_gate'='platform_submission' AND packet->>'next_gate'='final_platform_submission_readiness'
          AND m->'platform_submission_review' @> jsonb_build_object('status','ready_for_review','external_execution_enabled',false,
            'work_item_id',packet->'work_item_id','approval_id',packet->'approval_id','content_updated_at',packet->'content_updated_at',
            'source_content_updated_at',packet->'source_content_updated_at'),false) THEN
        RAISE EXCEPTION 'Backlog work, version or reviewed packet changed';
      END IF;
      -- The backlog writes work first and then compares the resulting
      -- projection before persisting readiness. A decision needs both.
      IF (ctx ? 'latest_internal_decision_receipt_id' OR prepared->>'status'='ready')
        AND NOT COALESCE(prepared @> jsonb_build_object('status','ready','source_freshness_status','fresh',
          'work_item_id',w.id,'social_content_id',q_row.id,'content_updated_at',packet->'content_updated_at',
          'content_version',review->'content_version','source_lineage',review->'lineage','evidence_version',review->'lineage',
          'prepared_at',review->'prepared_at','trigger_at',review->'trigger_at','review_path',review->'review_path',
          'source_expires_at',review->'source_expires_at','action','review_receipt_backed_social_content_package')
          AND (prepared->>'scheduled_for')::timestamptz=slot,false) THEN
        RAISE EXCEPTION 'Calendar readiness no longer matches prepared work';
      END IF;
    ELSE
      RAISE EXCEPTION 'Inactive or unexpected handoff state';
    END IF;
    PERFORM 1 FROM public.social_content_publishes WHERE content_id=p_content_id FOR SHARE;
    IF (SELECT count(*) FROM public.social_content_publishes WHERE content_id=p_content_id) <> 1
      OR NOT EXISTS (SELECT FROM public.social_content_publishes WHERE content_id=p_content_id AND platform='instagram' AND status='pending'
        AND created_at=updated_at AND published_at IS NULL AND platform_post_id IS NULL AND platform_post_url IS NULL AND error_message IS NULL) THEN
      RAISE EXCEPTION 'Exactly one pristine pending Instagram publish record required';
    END IF;
  END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.intake_agentified_instagram_carousel(
  p_package jsonb, p_preview boolean, p_actor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  b jsonb := p_package->'binding';
  slot timestamptz := (b->>'scheduled_for')::timestamptz;
  existing public.social_content_calendar_items%ROWTYPE;
  meta jsonb;
  result_id uuid;
BEGIN
  IF p_preview IS NULL OR p_actor IS NULL OR slot <= now() THEN RAISE EXCEPTION 'Explicit future calendar intent and operator required'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('agentified-workshop:instagram',0));
  SELECT * INTO existing FROM public.social_content_calendar_items
    WHERE metadata#>>'{instagram_carousel,binding,reference}' = b->>'reference' FOR UPDATE;
  PERFORM public.check_agentified_instagram_carousel(p_package,existing.id,NULL);
  meta := jsonb_build_object(
    'instagram_carousel',p_package, 'product_identity','agentified','visual_source_manifest_sha256',b->>'source_manifest_sha256',
    'visual_human_qa_approved_at',p_package->>'visual_human_qa_approved_at',
    'visual_asset_binding',jsonb_build_object('kind','carousel','source_manifest_sha256',b->>'source_manifest_sha256',
      'asset_sha256s',b->'asset_sha256s','carousel_slide_urls',(SELECT jsonb_agg(s->'asset_url' ORDER BY n) FROM jsonb_array_elements(p_package->'ordered_slides') WITH ORDINALITY t(s,n))),
    'external_execution_enabled',false,'provider_generation_enabled',false,'upload_enabled',false,
    'schedule_enabled',false,'publish_enabled',false,'outreach_send_enabled',false);
  IF existing.id IS NOT NULL THEN
    IF existing.created_by IS DISTINCT FROM p_actor OR existing.metadata IS DISTINCT FROM meta OR existing.scheduled_for IS DISTINCT FROM slot
      OR existing.campaign_id IS DISTINCT FROM (b->>'campaign_id')::uuid OR existing.channel <> 'instagram'
      OR existing.title <> b->>'title' OR existing.due_status <> 'planned' OR existing.authorization_status <> 'pending'
      OR existing.social_content_id IS NOT NULL OR existing.agent_work_item_id IS NOT NULL OR existing.autonomy_eligible THEN
      RAISE EXCEPTION 'Existing Instagram intake changed or was cancelled';
    END IF;
    result_id := existing.id;
  ELSIF NOT p_preview THEN
    INSERT INTO public.social_content_calendar_items (campaign_id,channel,campaign_phase,title,planned_angle,
      scheduled_for,authorization_status,due_status,autonomy_eligible,metadata,created_by)
    VALUES ((b->>'campaign_id')::uuid,'instagram','teach',b->>'title',b->>'title',slot,'pending','planned',false,meta,p_actor)
    RETURNING id INTO result_id;
  END IF;
  RETURN jsonb_build_object('preview',p_preview,'calendar_item_id',result_id,'idempotent_replay',existing.id IS NOT NULL,
    'new_items',CASE WHEN existing.id IS NULL THEN 1 ELSE 0 END,'authorization_status','pending','autonomy_eligible',false,'external_execution',false);
END $$;

REVOKE ALL ON FUNCTION public.check_agentified_instagram_carousel(jsonb,uuid,uuid), public.intake_agentified_instagram_carousel(jsonb,boolean,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_agentified_instagram_carousel(jsonb,uuid,uuid), public.intake_agentified_instagram_carousel(jsonb,boolean,uuid) TO service_role;

-- A scoped intake and the historical importer must not win the same race.
CREATE UNIQUE INDEX IF NOT EXISTS agentified_single_carousel_reference
  ON public.social_content_calendar_items ((coalesce(metadata#>>'{instagram_carousel,binding,reference}',metadata->>'agentified_asset_id')))
  WHERE coalesce(metadata#>>'{instagram_carousel,binding,reference}',metadata->>'agentified_asset_id')='AW-IG-CAR-01';
CREATE UNIQUE INDEX IF NOT EXISTS agentified_single_carousel_queue
  ON public.social_content_queue ((rag_context#>>'{calendar_metadata,instagram_carousel,binding,reference}'))
  WHERE rag_context#>>'{calendar_metadata,instagram_carousel,binding,reference}'='AW-IG-CAR-01';

-- A fresh review starts at the real pre-review queue version. It never
-- manufactures a reconciliation timestamp or invokes the historical RPC.
CREATE OR REPLACE FUNCTION public.prepare_fresh_instagram_carousel_review(
  p_social_content_id uuid, p_calendar_item_id uuid, p_campaign_id uuid,
  p_expected_content_updated_at timestamptz, p_receipts jsonb, p_triggered_by_user_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
  q public.social_content_queue%ROWTYPE;
  c public.social_content_calendar_items%ROWTYPE;
  existing public.agent_work_items%ROWTYPE;
  pack jsonb;
  b jsonb;
  gate jsonb;
  review_version timestamptz := now();
  run_id uuid := gen_random_uuid();
  approval_id uuid := gen_random_uuid();
  work_id uuid := gen_random_uuid();
  review_id uuid := gen_random_uuid();
  k text;
  r jsonb;
  payload jsonb;
  rebound jsonb := '{}'::jsonb;
  packet jsonb;
  key_prefix text := concat_ws(':','fresh-instagram-carousel',p_social_content_id,p_calendar_item_id,p_campaign_id,extract(epoch from p_expected_content_updated_at));
BEGIN
  IF p_triggered_by_user_id IS NULL OR p_expected_content_updated_at IS NULL OR p_expected_content_updated_at >= review_version
    OR jsonb_typeof(p_receipts) IS DISTINCT FROM 'object' OR (SELECT count(DISTINCT trim(value->>'receipt_id')) FROM jsonb_each(p_receipts)) <> 6
    OR (SELECT count(*) FROM jsonb_each(p_receipts)) <> 6 THEN
    RAISE EXCEPTION 'Exact version, actor and six distinct approved receipts required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('agentified-workshop:instagram',0));
  SELECT * INTO STRICT q FROM public.social_content_queue WHERE id=p_social_content_id FOR UPDATE;
  SELECT * INTO STRICT c FROM public.social_content_calendar_items WHERE id=p_calendar_item_id AND campaign_id=p_campaign_id FOR UPDATE;
  pack := c.metadata->'instagram_carousel';
  b := pack->'binding';
  gate := q.rag_context->'platform_submission_gate';
  PERFORM public.check_agentified_instagram_carousel(pack,c.id,q.id);
  IF c.scheduled_for <= now() OR gate->>'status' IS DISTINCT FROM 'pending'
    OR gate - ARRAY['status','approved_fingerprint','invalidated_reason'] <> '{}'::jsonb OR gate->>'approved_fingerprint' IS NOT NULL
    OR q.rag_context ? 'latest_internal_decision_receipt_id' THEN
    RAISE EXCEPTION 'Past deadline, prior attempt or decision blocks fresh review';
  END IF;
  SELECT * INTO existing FROM public.agent_work_items WHERE idempotency_key=key_prefix;
  IF FOUND THEN
    packet := existing.metadata->'review_packet';
    IF existing.source_id IS DISTINCT FROM q.id::text OR existing.source_type IS DISTINCT FROM 'social_content_internal_review'
      OR packet IS DISTINCT FROM q.rag_context->'mobile_decision_review' OR packet->>'work_item_id' IS DISTINCT FROM existing.id::text
      OR (packet->>'content_updated_at')::timestamptz IS DISTINCT FROM q.updated_at
      OR existing.metadata->>'review_actor' IS DISTINCT FROM p_triggered_by_user_id::text
      OR existing.metadata->'submitted_receipts' IS DISTINCT FROM p_receipts
      OR (SELECT count(*) FROM public.social_content_platform_submission_receipts WHERE social_content_id=q.id AND content_updated_at=q.updated_at) <> 6 THEN
      RAISE EXCEPTION 'Stale or changed Instagram review replay';
    END IF;
    RETURN jsonb_build_object('work_item_id',existing.id,'content_updated_at',q.updated_at,'idempotent_replay',true,'external_execution',false);
  END IF;
  IF q.updated_at IS DISTINCT FROM p_expected_content_updated_at OR q.rag_context ?| ARRAY['mobile_decision_review','platform_submission_review']
    OR c.metadata ? 'platform_submission_review'
    OR EXISTS (SELECT FROM public.social_content_platform_submission_receipts WHERE social_content_id=q.id OR calendar_item_id=c.id)
    OR EXISTS (SELECT FROM public.agent_work_items WHERE source_type='social_content_internal_review' AND source_id=q.id::text
        AND metadata#>>'{review_packet,current_gate}'='platform_submission') THEN
    RAISE EXCEPTION 'Stale content or prior Instagram submission review';
  END IF;
  FOREACH k IN ARRAY ARRAY['source','voice','framework','privacy','visual','challenger'] LOOP
    r := p_receipts->k;
    IF NOT COALESCE(r->>'status'='approved' AND r->>'receipt_kind'=k AND r->>'social_content_id'=q.id::text
       AND r->>'campaign_id'=c.campaign_id::text AND r->>'calendar_item_id'=c.id::text
       AND nullif(trim(r->>'receipt_id'),'') IS NOT NULL AND nullif(trim(r->>'evidence_ref'),'') IS NOT NULL
       AND r->>'evidence_sha256' ~ '^[a-f0-9]{64}$' AND r->>'reviewed_by'=p_triggered_by_user_id::text
       AND (r->>'reviewed_at')::timestamptz BETWEEN q.updated_at AND now() AND (r->>'content_updated_at')::timestamptz=q.updated_at
       AND (r->>'expires_at')::timestamptz > c.scheduled_for AND (r->>'expires_at')::timestamptz <= (b->>'expires_at')::timestamptz
       AND r->'external_execution'='false'::jsonb AND r->>'source_manifest_sha256'=b->>'source_manifest_sha256'
       AND r->>'package_fingerprint'=b->>'package_fingerprint' AND r->>'packet_id'=b->>'source_packet_id'
       AND r->>'source_version'=b->>'source_version' AND r->>'manifest_sha256'=b->>'manifest_sha256',false)
       OR EXISTS (SELECT FROM public.social_content_platform_submission_receipts WHERE trim(receipt_id)=trim(r->>'receipt_id')) THEN
      RAISE EXCEPTION 'Missing, duplicate or mismatched % evidence receipt',k;
    END IF;
    IF k='visual' AND (r->'asset_count' IS DISTINCT FROM '8'::jsonb OR r->'asset_sha256s' IS DISTINCT FROM b->'asset_sha256s'
      OR r->'carousel_slide_urls' IS DISTINCT FROM to_jsonb(q.carousel_slide_urls)
      OR r->'alt_texts' IS DISTINCT FROM (SELECT jsonb_agg(s->'alt_text' ORDER BY n) FROM jsonb_array_elements(q.carousel_slides) WITH ORDINALITY t(s,n))
      OR r->>'caption_sha256' IS DISTINCT FROM encode(sha256(convert_to(q.post_text || E'\n','UTF8')),'hex')
      OR r->>'human_qa_sha256' IS DISTINCT FROM b->>'human_qa_sha256') THEN
      RAISE EXCEPTION 'Ordered Instagram images, caption or alt text mismatch';
    END IF;
    payload := r || jsonb_build_object('content_updated_at',review_version,'source_content_updated_at',q.updated_at,
      'readiness_packet_id',review_id,'carousel_asset_count',8);
    INSERT INTO public.social_content_platform_submission_receipts (social_content_id,calendar_item_id,campaign_id,
      receipt_kind,receipt_id,status,content_updated_at,source_content_updated_at,evidence_ref,evidence_sha256,receipt_payload,idempotency_key)
    VALUES (q.id,c.id,c.campaign_id,k,r->>'receipt_id','approved',review_version,q.updated_at,r->>'evidence_ref',r->>'evidence_sha256',payload,key_prefix||':'||k);
    rebound := rebound || jsonb_build_object(k,jsonb_build_object('receipt_id',r->>'receipt_id','status','approved',
      'content_updated_at',review_version,'evidence_ref',r->>'evidence_ref','evidence_sha256',r->>'evidence_sha256','receipt_payload',payload));
  END LOOP;
  packet := jsonb_build_object('version','social-content-decision-review/v1','platform','instagram',
    'current_gate','platform_submission','next_gate','final_platform_submission_readiness','external_execution',false,
    'content_id',q.id,'calendar_item_id',c.id,'campaign_id',c.campaign_id,'content_updated_at',review_version,
    'source_content_updated_at',q.updated_at,'prepared_from_content_updated_at',q.updated_at,'source_packet_id',b->>'source_packet_id',
    'source_manifest_sha256',b->>'source_manifest_sha256','asset_sha256s',b->'asset_sha256s','carousel_asset_count',8,
    'packet_id',review_id,'receipts',rebound,'work_item_id',work_id,'approval_id',approval_id,'run_id',run_id);
  INSERT INTO public.agent_runs(id,agent_key,runtime,kind,title,status,subject_type,subject_id,subject_label,
    current_step,trigger_source,triggered_by_user_id,metadata,idempotency_key,updated_at)
  VALUES (run_id,'chief-of-staff','manual','social_content_review','Instagram carousel review','waiting_for_approval',
    'social_content_internal_review',q.id::text,'Social Content','Awaiting internal review','portfolio_operator',p_triggered_by_user_id,
    jsonb_build_object('review_packet',packet,'external_execution',false),key_prefix||':run',review_version);
  INSERT INTO public.agent_approvals(id,run_id,approval_type,status,requested_by_agent_key,metadata)
  VALUES (approval_id,run_id,'social_content_internal_review','pending','chief-of-staff',jsonb_build_object('review_packet',packet,'external_execution',false));
  INSERT INTO public.agent_work_items(id,title,objective,status,priority,owner_agent_key,owner_runtime,source_type,source_id,
    source_label,source_run_id,active_run_id,overlap_group,validation_summary,approval_id,metadata,idempotency_key,updated_at)
  VALUES (work_id,'Review Instagram carousel','Check the version-bound internal submission packet.','ready_for_review','high',
    'chief-of-staff','manual','social_content_internal_review',q.id::text,'Social Content',run_id,run_id,'social-content-review',
    'Six immutable decisions. External execution remains disabled.',approval_id,
    jsonb_build_object('review_packet',packet,'review_actor',p_triggered_by_user_id,'submitted_receipts',p_receipts,'external_execution',false),key_prefix,review_version);
  UPDATE public.social_content_queue SET updated_at=review_version,rag_context=rag_context ||
    jsonb_build_object('mobile_decision_review',packet,'current_gate','platform_submission') WHERE id=q.id RETURNING updated_at INTO STRICT review_version;
  IF review_version IS DISTINCT FROM (packet->>'content_updated_at')::timestamptz THEN RAISE EXCEPTION 'Queue version drift'; END IF;
  UPDATE public.social_content_calendar_items SET metadata=metadata || jsonb_build_object('platform_submission_review',
    jsonb_build_object('status','ready_for_review','work_item_id',work_id,'approval_id',approval_id,'content_updated_at',review_version,
      'source_content_updated_at',q.updated_at,'external_execution_enabled',false)) WHERE id=c.id;
  RETURN jsonb_build_object('work_item_id',work_id,'approval_id',approval_id,'run_id',run_id,'content_updated_at',review_version,
    'current_gate','platform_submission','next_gate','final_platform_submission_readiness','idempotent_replay',false,'external_execution',false);
END $$;
REVOKE ALL ON FUNCTION public.prepare_fresh_instagram_carousel_review(uuid,uuid,uuid,timestamptz,jsonb,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_fresh_instagram_carousel_review(uuid,uuid,uuid,timestamptz,jsonb,uuid) TO service_role;
