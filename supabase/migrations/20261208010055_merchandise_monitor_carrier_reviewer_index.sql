-- Cover the auth.users reviewer foreign key for delete/update checks.
-- Existing RLS, grants, and append-only evidence rules remain unchanged.
create index if not exists merchandise_monitor_carrier_evidence_reviewer_id_idx
  on public.merchandise_monitor_carrier_evidence (reviewer_id);
