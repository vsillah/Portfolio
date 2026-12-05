-- Cover the four foreign-key columns added by merchandise qualification.
-- These non-unique indexes leave receipt, quote and order semantics unchanged.
create index merchandise_qualification_reviewer_idx
  on public.merchandise_address_qualification_receipts (reviewer_id);
create index merchandise_revocation_actor_idx
  on public.merchandise_address_qualification_revocations (revoked_by);
create index orders_qualification_receipt_idx
  on public.orders (qualification_receipt_id);
create index orders_shipping_quote_idx
  on public.orders (shipping_quote_id);
