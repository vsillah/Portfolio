-- Add Facebook to the existing research-packet platform contract.
-- This migration is intentionally limited to one CHECK constraint. It does not
-- rewrite rows, change RLS/grants, enable a provider, or authorize collection.
-- Rollback: restore the exact original definition below after checking dependent
-- rows and applying the same lock and drift guard.
DO $migration$
DECLARE
  constraint_name text;
  constraint_definition text;
  platform_check_count integer;
  expected_definition text := $expected$CHECK ((platform = ANY (ARRAY['youtube'::text, 'youtube_shorts'::text, 'instagram'::text, 'instagram_reels'::text, 'tiktok'::text, 'x'::text, 'linkedin'::text, 'other'::text])))$expected$;
  desired_definition text := $desired$CHECK ((platform = ANY (ARRAY['youtube'::text, 'youtube_shorts'::text, 'instagram'::text, 'instagram_reels'::text, 'tiktok'::text, 'x'::text, 'linkedin'::text, 'facebook'::text, 'other'::text])))$desired$;
BEGIN
  IF to_regclass('public.social_content_research_packets') IS NULL THEN
    RAISE EXCEPTION 'facebook research platform migration drift: social_content_research_packets is missing';
  END IF;

  LOCK TABLE public.social_content_research_packets IN SHARE ROW EXCLUSIVE MODE;

  SELECT count(*) INTO platform_check_count
  FROM pg_constraint c
  WHERE c.conrelid = 'public.social_content_research_packets'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ~ '(^|[^[:alnum:]_])platform([^[:alnum:]_]|$)';
  IF platform_check_count <> 1 THEN
    RAISE EXCEPTION 'facebook research platform migration drift: expected one platform CHECK constraint, found %', platform_check_count;
  END IF;

  SELECT c.conname, pg_get_constraintdef(c.oid)
    INTO constraint_name, constraint_definition
  FROM pg_constraint c
  WHERE c.conrelid = 'public.social_content_research_packets'::regclass
    AND c.contype = 'c'
    AND c.conname = 'social_content_research_packets_platform_check';

  IF constraint_name IS NULL THEN
    RAISE EXCEPTION 'facebook research platform migration drift: expected constraint social_content_research_packets_platform_check is missing';
  END IF;
  IF constraint_definition = desired_definition THEN
    RETURN;
  END IF;
  IF constraint_definition <> expected_definition THEN
    RAISE EXCEPTION 'facebook research platform migration drift: unexpected exact constraint definition %', constraint_definition;
  END IF;

  EXECUTE format('ALTER TABLE public.social_content_research_packets DROP CONSTRAINT %I', constraint_name);
  EXECUTE format($sql$
    ALTER TABLE public.social_content_research_packets
    ADD CONSTRAINT %I CHECK (platform IN (
      'youtube', 'youtube_shorts', 'instagram', 'instagram_reels',
      'tiktok', 'x', 'linkedin', 'facebook', 'other'
    ))
  $sql$, constraint_name);
END
$migration$;
