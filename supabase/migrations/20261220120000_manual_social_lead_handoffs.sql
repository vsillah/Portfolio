-- Deliberate, internal social-to-sales intake. No provider or outreach actions.
CREATE TABLE public.manual_social_lead_handoffs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  handoff_key TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('linkedin', 'facebook')),
  profile_url TEXT,
  interaction_url TEXT,
  contact_name TEXT,
  rationale TEXT NOT NULL,
  identity_verified BOOLEAN NOT NULL,
  follow_up_intent BOOLEAN NOT NULL,
  disposition TEXT NOT NULL CHECK (disposition IN ('needs_review', 'linked', 'created')),
  review_reason TEXT,
  contact_submission_id BIGINT REFERENCES public.contact_submissions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (profile_url IS NOT NULL OR interaction_url IS NOT NULL)
);

CREATE INDEX manual_social_lead_handoffs_contact_idx
  ON public.manual_social_lead_handoffs(contact_submission_id)
  WHERE contact_submission_id IS NOT NULL;
CREATE INDEX manual_social_lead_handoffs_key_idx ON public.manual_social_lead_handoffs(handoff_key, created_at DESC);

ALTER TABLE public.manual_social_lead_handoffs ENABLE ROW LEVEL SECURITY;
-- Remove inherited default grants before granting the runtime role what it uses.
REVOKE ALL ON public.manual_social_lead_handoffs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT ON public.manual_social_lead_handoffs TO service_role;
-- Identity inserts do not require direct sequence access.
REVOKE ALL ON SEQUENCE public.manual_social_lead_handoffs_id_seq FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.record_manual_social_lead_handoff(
  p_fingerprint TEXT,
  p_handoff_key TEXT,
  p_platform TEXT,
  p_profile_url TEXT,
  p_interaction_url TEXT,
  p_contact_name TEXT,
  p_rationale TEXT,
  p_identity_verified BOOLEAN,
  p_follow_up_intent BOOLEAN
) RETURNS JSONB
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_prior public.manual_social_lead_handoffs%ROWTYPE;
  v_terminal public.manual_social_lead_handoffs%ROWTYPE;
  v_contact_id BIGINT;
  v_count INTEGER;
  v_disposition TEXT := 'needs_review';
  v_reason TEXT;
  v_source TEXT;
  v_profile_column TEXT;
  v_id BIGINT;
  v_removed_at TIMESTAMPTZ;
BEGIN
  IF p_platform NOT IN ('linkedin', 'facebook')
     OR length(coalesce(p_fingerprint, '')) <> 64
     OR length(coalesce(p_handoff_key, '')) <> 64
     OR length(coalesce(p_rationale, '')) NOT BETWEEN 8 AND 500
     OR (p_profile_url IS NULL AND p_interaction_url IS NULL)
     OR length(coalesce(p_contact_name, '')) > 160 THEN
    RAISE EXCEPTION 'Invalid manual social handoff';
  END IF;

  -- Serialize both same-person and same-profile attempts before checking matches.
  PERFORM pg_advisory_xact_lock(hashtext('manual-social-name:' || lower(coalesce(p_contact_name, ''))));
  PERFORM pg_advisory_xact_lock(hashtext('manual-social-key:' || p_handoff_key));
  IF p_profile_url IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('manual-social-profile:' || p_profile_url));
  END IF;

  SELECT * INTO v_prior FROM public.manual_social_lead_handoffs WHERE fingerprint = p_fingerprint;
  IF FOUND THEN
    IF v_prior.disposition IN ('linked', 'created') AND v_prior.contact_submission_id IS NULL THEN
      RETURN jsonb_build_object('id', v_prior.id, 'disposition', 'needs_review',
        'review_reason', 'The earlier contact is no longer available. Review before another handoff.',
        'contact_id', null, 'replayed', true);
    END IF;
    RETURN jsonb_build_object('id', v_prior.id, 'disposition', v_prior.disposition,
      'review_reason', v_prior.review_reason, 'contact_id', v_prior.contact_submission_id, 'replayed', true);
  END IF;

  SELECT * INTO v_terminal FROM public.manual_social_lead_handoffs
    WHERE handoff_key = p_handoff_key AND disposition IN ('linked', 'created')
    ORDER BY id DESC LIMIT 1;
  IF FOUND THEN
    v_reason := 'This interaction already has a completed lead handoff. Review changed evidence before another link.';
  END IF;

  IF v_reason IS NOT NULL THEN
    NULL;
  ELSIF p_profile_url IS NULL THEN
    v_reason := 'An interaction link does not verify the author’s profile.';
  ELSIF NOT p_identity_verified THEN
    v_reason := 'Verify the profile belongs to this person before linking a lead.';
  ELSIF NOT p_follow_up_intent THEN
    v_reason := 'Record a specific follow-up reason before adding to Sales.';
  ELSIF nullif(btrim(coalesce(p_contact_name, '')), '') IS NULL THEN
    v_reason := 'A verified contact name is required.';
  ELSE
    v_source := CASE p_platform WHEN 'linkedin' THEN 'warm_linkedin' ELSE 'other' END;
    v_profile_column := CASE p_platform WHEN 'linkedin' THEN 'linkedin_url' ELSE 'facebook_profile_url' END;

    EXECUTE format('SELECT count(*), min(id) FROM public.contact_submissions WHERE lower(regexp_replace(regexp_replace(regexp_replace(regexp_replace(%I, ''^http(s)?://(www[.]|m[.])'', ''https://''), ''^http://'', ''https://''), ''[?#].*$'', ''''), ''/+$'', '''')) = $1', v_profile_column)
      INTO v_count, v_contact_id USING lower(p_profile_url);

    IF v_count > 1 THEN
      v_reason := 'Multiple contacts have this profile. Resolve the match manually.';
    ELSIF v_count = 1 THEN
      SELECT removed_at INTO v_removed_at FROM public.contact_submissions WHERE id = v_contact_id;
      IF v_removed_at IS NOT NULL THEN
        v_reason := 'The matching contact was removed. Review before restoring any sales link.';
        v_contact_id := NULL;
      ELSE
        v_disposition := 'linked';
        -- Deliberately no contact UPDATE: owner, status, suppression and source stay intact.
      END IF;
    ELSE
      -- Name alone is never proof. Also avoid the legacy name/source/company unique index.
      SELECT count(*) INTO v_count FROM public.contact_submissions
        WHERE lower(name) = lower(p_contact_name) AND (email IS NULL OR email = '');
      IF v_count > 0 THEN
        v_reason := 'A name-only contact may already exist. Review before creating.';
      ELSE
        INSERT INTO public.contact_submissions
          (name, email, message, lead_source, outreach_status, relationship_strength,
           linkedin_url, facebook_profile_url, warm_source_detail)
        VALUES
          (p_contact_name, NULL, p_rationale, v_source, 'not_contacted', 'weak',
           CASE WHEN p_platform = 'linkedin' THEN p_profile_url END,
           CASE WHEN p_platform = 'facebook' THEN p_profile_url END,
           'Manual ' || p_platform || ' social lead handoff')
        RETURNING id INTO v_contact_id;
        v_disposition := 'created';
      END IF;
    END IF;
  END IF;

  INSERT INTO public.manual_social_lead_handoffs
    (fingerprint, handoff_key, platform, profile_url, interaction_url, contact_name, rationale,
     identity_verified, follow_up_intent, disposition, review_reason, contact_submission_id)
  VALUES
    (p_fingerprint, p_handoff_key, p_platform, p_profile_url, p_interaction_url, nullif(p_contact_name, ''), p_rationale,
     p_identity_verified, p_follow_up_intent, v_disposition, v_reason, v_contact_id)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('id', v_id, 'disposition', v_disposition,
    'review_reason', v_reason, 'contact_id', v_contact_id, 'replayed', false);
END;
$$;

REVOKE ALL ON FUNCTION public.record_manual_social_lead_handoff(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,BOOLEAN,BOOLEAN)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_manual_social_lead_handoff(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,BOOLEAN,BOOLEAN) TO service_role;
