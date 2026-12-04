-- Repair privileges left by broad public-schema default grants. The fulfillment
-- functions are security invoker and need these operations as service_role.
revoke all privileges on table public.merchandise_fulfillment_jobs from service_role;
revoke all privileges on table public.merchandise_fulfillment_receipts from service_role;
grant select, insert, update on table public.merchandise_fulfillment_jobs to service_role;
grant select, insert on table public.merchandise_fulfillment_receipts to service_role;

revoke all privileges on sequence public.merchandise_fulfillment_receipts_id_seq from anon, authenticated;
revoke all privileges on sequence public.merchandise_fulfillment_receipts_id_seq from service_role;
grant usage, select on sequence public.merchandise_fulfillment_receipts_id_seq to service_role;
