-- Run after the format migration on staging. The probe uses the live constraint
-- expression on a temporary table and makes no persistent row changes.
BEGIN;

DO $test$
DECLARE
  v_definition text;
  v_default text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_definition
  FROM pg_constraint
  WHERE conrelid = 'public.social_content_queue'::regclass
    AND conname = 'social_content_queue_content_format_check'
    AND contype = 'c';
  IF v_definition IS NULL THEN
    RAISE EXCEPTION 'Social Content format constraint is missing';
  END IF;

  SELECT pg_get_expr(d.adbin, d.adrelid) INTO v_default
  FROM pg_attribute a
  JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attrelid = 'public.social_content_queue'::regclass
    AND a.attname = 'content_format';
  IF v_default IS NULL OR v_default NOT LIKE '%single_image%' THEN
    RAISE EXCEPTION 'Existing single_image default changed';
  END IF;

  EXECUTE format('CREATE TEMP TABLE social_format_probe (content_format text NOT NULL, %s) ON COMMIT DROP', v_definition);
  INSERT INTO social_format_probe(content_format)
  VALUES ('single_image'), ('carousel'), ('text_only');

  BEGIN
    INSERT INTO social_format_probe(content_format) VALUES ('unsupported');
    RAISE EXCEPTION 'Unsupported Social Content format was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  IF (SELECT count(*) FROM social_format_probe) <> 3 THEN
    RAISE EXCEPTION 'Social Content format probe changed the accepted row count';
  END IF;
END
$test$;

ROLLBACK;
