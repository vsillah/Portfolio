-- Provider-disabled preparation only. Do not apply remotely in this lane.
-- The public contact form's existing evidence remains pending and separate.
create table public.sms_opt_in_evidence (
  evidence_id uuid primary key,
  idempotency_key uuid not null unique,
  contact_key uuid not null,
  normalized_phone text not null check (normalized_phone ~ '^\+[1-9][0-9]{7,14}$'),
  phone_fingerprint text not null check (phone_fingerprint ~ '^[a-f0-9]{64}$'),
  ownership_attested boolean not null check (ownership_attested = true),
  consent_selected boolean not null check (consent_selected = true),
  brand_identity text not null check (brand_identity = 'AmaduTown Advisory Solutions, LLC'),
  program text not null,
  disclosure_version text not null,
  disclosure_text text not null,
  privacy_path text not null check (privacy_path = '/legal/privacy'),
  terms_path text not null check (terms_path = '/legal/terms#sms'),
  third_party_promotional_sharing boolean not null default false check (third_party_promotional_sharing = false),
  capture_source text not null check (capture_source = '/sms-opt-in'),
  captured_at timestamptz not null,
  capture_state text not null default 'pending_evidence' check (capture_state = 'pending_evidence'),
  send_eligible boolean not null default false check (send_eligible = false)
);
alter table public.sms_opt_in_evidence enable row level security;
revoke all on public.sms_opt_in_evidence from public, anon, authenticated, service_role;
grant select, insert on public.sms_opt_in_evidence to service_role;

create table public.sms_opt_in_challenges (
  challenge_id uuid primary key,
  evidence_id uuid not null references public.sms_opt_in_evidence(evidence_id),
  idempotency_key uuid not null unique,
  contact_key uuid not null,
  phone_fingerprint text not null check (phone_fingerprint ~ '^[a-f0-9]{64}$'),
  program text not null,
  disclosure_version text not null,
  issued_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > issued_at and expires_at <= issued_at + interval '10 minutes'),
  retry_count integer not null default 0 check (retry_count between 0 and 5),
  max_retries integer not null check (max_retries between 1 and 5),
  consumed_at timestamptz,
  challenge_state text not null default 'phone_control_challenge_pending' check (challenge_state = 'phone_control_challenge_pending'),
  provider_submission_enabled boolean not null default false check (provider_submission_enabled = false),
  check (retry_count <= max_retries)
);
create index sms_opt_in_challenges_evidence_idx on public.sms_opt_in_challenges(evidence_id);
alter table public.sms_opt_in_challenges enable row level security;
revoke all on public.sms_opt_in_challenges from public, anon, authenticated, service_role;
grant select, insert on public.sms_opt_in_challenges to service_role;
grant update (retry_count, consumed_at) on public.sms_opt_in_challenges to service_role;

create table public.sms_opt_in_receipts (
  receipt_id text primary key check (receipt_id ~ '^[a-f0-9]{64}$'),
  evidence_id uuid not null references public.sms_opt_in_evidence(evidence_id),
  challenge_id uuid references public.sms_opt_in_challenges(challenge_id),
  state text not null check (state in ('verified_opt_in', 'revoked', 'expired', 'number_reassigned', 'ownership_invalidated', 'suppressed')),
  proof_digest text check (proof_digest is null or proof_digest ~ '^[a-f0-9]{64}$'),
  recorded_at timestamptz not null,
  send_eligible boolean not null default false check (send_eligible = false),
  check (state <> 'verified_opt_in' or (challenge_id is not null and proof_digest is not null))
);
create unique index sms_opt_in_one_verified_receipt_per_challenge on public.sms_opt_in_receipts(challenge_id) where state = 'verified_opt_in';
create index sms_opt_in_receipts_evidence_idx on public.sms_opt_in_receipts(evidence_id, recorded_at desc);
alter table public.sms_opt_in_receipts enable row level security;
revoke all on public.sms_opt_in_receipts from public, anon, authenticated, service_role;
grant select, insert on public.sms_opt_in_receipts to service_role;

create table public.sms_recipient_approval_receipts (
  approval_id uuid primary key,
  recipient_key uuid not null,
  evidence_id uuid not null references public.sms_opt_in_evidence(evidence_id),
  message_version text not null,
  idempotency_key uuid not null,
  approved_by uuid not null,
  approved_at timestamptz not null,
  expires_at timestamptz not null check (expires_at > approved_at),
  exact_recipient boolean not null check (exact_recipient = true),
  send_eligible boolean not null default false check (send_eligible = false),
  unique (recipient_key, message_version, idempotency_key)
);
alter table public.sms_recipient_approval_receipts enable row level security;
revoke all on public.sms_recipient_approval_receipts from public, anon, authenticated, service_role;
grant select, insert on public.sms_recipient_approval_receipts to service_role;

comment on table public.sms_opt_in_evidence is 'Private immutable pending evidence. It cannot grant phone ownership, enrollment, re-opt-in, or SMS send authority.';
comment on table public.sms_opt_in_challenges is 'Provider-neutral challenge records; provider submission remains disabled.';
comment on table public.sms_opt_in_receipts is 'Append-only verification and invalidation receipts; suppression remains authoritative.';
comment on table public.sms_recipient_approval_receipts is 'Exact-recipient, message-version approval evidence; provider execution remains disabled.';
