-- Manual merchandise qualification is an audited exception to automated USPS checks.
-- The application service role is the only reader/writer. No client role can mint receipts.
create table public.merchandise_address_review_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id),
  address jsonb not null,
  cart jsonb not null,
  address_fingerprint text not null check (length(address_fingerprint) = 64),
  cart_fingerprint text not null check (length(cart_fingerprint) = 64),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  constraint review_request_expiry check (expires_at > created_at)
);

create table public.merchandise_address_qualification_receipts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.merchandise_address_review_requests(id),
  customer_id uuid not null references auth.users(id),
  address_fingerprint text not null check (length(address_fingerprint) = 64),
  cart_fingerprint text not null check (length(cart_fingerprint) = 64),
  source text not null check (source in ('manual', 'alternative_provider')),
  reviewer_id uuid not null references auth.users(id),
  evidence_reference text not null check (length(trim(evidence_reference)) between 8 and 300),
  idempotency_key uuid not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint receipt_expiry check (expires_at > created_at and expires_at <= created_at + interval '24 hours')
);

create table public.merchandise_address_qualification_revocations (
  receipt_id uuid primary key references public.merchandise_address_qualification_receipts(id),
  revoked_by uuid not null references auth.users(id),
  reason text not null check (length(trim(reason)) between 8 and 300),
  revoked_at timestamptz not null default now()
);

alter table public.orders add column qualification_receipt_id uuid
  references public.merchandise_address_qualification_receipts(id);

-- Shipping price is a separate, short-lived server decision. It is bound to
-- the same customer, address and complete cart, and cannot be edited in place.
create table public.merchandise_shipping_quotes (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id),
  address_fingerprint text not null check (length(address_fingerprint) = 64),
  cart_fingerprint text not null check (length(cart_fingerprint) = 64),
  amount_cents integer not null check (amount_cents >= 0),
  merchandise_subtotal_cents integer not null check (merchandise_subtotal_cents >= 0),
  provider_rate_cents integer not null check (provider_rate_cents >= 0),
  source text not null check (source in ('printful', 'free_threshold')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint shipping_quote_expiry check (expires_at > created_at and expires_at <= created_at + interval '15 minutes')
);
alter table public.orders add column shipping_quote_id uuid
  references public.merchandise_shipping_quotes(id);
create index merchandise_shipping_quote_current_idx on public.merchandise_shipping_quotes
  (customer_id, address_fingerprint, cart_fingerprint, expires_at desc);

create index merchandise_review_request_customer_idx on public.merchandise_address_review_requests(customer_id, created_at desc);
create index merchandise_qualification_current_idx on public.merchandise_address_qualification_receipts(customer_id, address_fingerprint, cart_fingerprint, expires_at desc);

create function public.reject_merchandise_qualification_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Qualification evidence is append-only';
end $$;
create trigger merchandise_receipt_immutable before update or delete on public.merchandise_address_qualification_receipts
for each row execute function public.reject_merchandise_qualification_mutation();
create trigger merchandise_revocation_immutable before update or delete on public.merchandise_address_qualification_revocations
for each row execute function public.reject_merchandise_qualification_mutation();
create trigger merchandise_shipping_quote_immutable before update or delete on public.merchandise_shipping_quotes
for each row execute function public.reject_merchandise_qualification_mutation();

alter table public.merchandise_address_review_requests enable row level security;
alter table public.merchandise_address_qualification_receipts enable row level security;
alter table public.merchandise_address_qualification_revocations enable row level security;
alter table public.merchandise_shipping_quotes enable row level security;
revoke all on public.merchandise_address_review_requests,
  public.merchandise_address_qualification_receipts,
  public.merchandise_address_qualification_revocations,
  public.merchandise_shipping_quotes from anon, authenticated;
revoke all on function public.reject_merchandise_qualification_mutation() from public, anon, authenticated;
