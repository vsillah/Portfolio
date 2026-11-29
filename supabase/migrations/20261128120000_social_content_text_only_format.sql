-- Preserve the existing default and rows while allowing an explicit text-only format.
ALTER TABLE public.social_content_queue
  DROP CONSTRAINT IF EXISTS social_content_queue_content_format_check;

ALTER TABLE public.social_content_queue
  ADD CONSTRAINT social_content_queue_content_format_check
  CHECK (content_format IN ('single_image', 'carousel', 'text_only')) NOT VALID;

ALTER TABLE public.social_content_queue
  VALIDATE CONSTRAINT social_content_queue_content_format_check;

COMMENT ON COLUMN public.social_content_queue.content_format IS
  'single_image (default, backward compatible), carousel, or text_only';
