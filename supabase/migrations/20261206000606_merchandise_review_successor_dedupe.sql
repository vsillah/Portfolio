-- New review requests use a deterministic, server-HMAC-bound key for the
-- initial request or for one successor to a consumed/expired request.
-- Historical rows remain unchanged and may retain a NULL key.
alter table public.merchandise_address_review_requests
  add column request_key text unique check (request_key is null or length(request_key) = 64);
