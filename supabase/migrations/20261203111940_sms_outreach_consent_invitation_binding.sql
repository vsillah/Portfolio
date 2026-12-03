-- Unapplied, provider-disabled draft. These private records bind review evidence;
-- neither table grants SMS consent, link delivery, provider access, or send authority.
create unique index if not exists outreach_queue_id_contact_binding_idx
  on public.outreach_queue (id, contact_submission_id);

create table public.sms_opt_in_contact_bindings (
  evidence_id uuid primary key references public.sms_opt_in_evidence(evidence_id),
  contact_key uuid not null,
  contact_submission_id bigint not null references public.contact_submissions(id),
  outreach_queue_id uuid,
  bound_at timestamptz not null,
  binding_source text not null check (binding_source in ('trusted_opt_in_redemption', 'trusted_contact_reconciliation')),
  binding_receipt_digest text not null unique check (binding_receipt_digest ~ '^[a-f0-9]{64}$'),
  foreign key (outreach_queue_id, contact_submission_id)
    references public.outreach_queue (id, contact_submission_id)
);
create unique index sms_opt_in_evidence_contact_key_idx
  on public.sms_opt_in_evidence (evidence_id, contact_key);
alter table public.sms_opt_in_contact_bindings
  add constraint sms_opt_in_binding_evidence_contact_fk
  foreign key (evidence_id, contact_key)
  references public.sms_opt_in_evidence (evidence_id, contact_key);
create index sms_opt_in_contact_bindings_contact_idx
  on public.sms_opt_in_contact_bindings (contact_submission_id, bound_at desc);
alter table public.sms_opt_in_contact_bindings enable row level security;
revoke all on public.sms_opt_in_contact_bindings from public, anon, authenticated, service_role;
grant select, insert on public.sms_opt_in_contact_bindings to service_role;

create table public.sms_consent_invitation_receipts (
  invitation_id uuid primary key,
  token_digest text not null unique check (token_digest ~ '^[a-f0-9]{64}$'),
  contact_submission_id bigint not null references public.contact_submissions(id),
  record_kind text not null check (record_kind in ('contact_plan', 'outreach_queue')),
  outreach_queue_id uuid,
  channel text not null check (channel in ('reviewed_email', 'manual_social')),
  disclosure_version text not null,
  message_version_digest text not null check (message_version_digest ~ '^[a-f0-9]{64}$'),
  original_message_digest text not null check (original_message_digest ~ '^[a-f0-9]{64}$'),
  rights_basis_digest text not null check (rights_basis_digest ~ '^[a-f0-9]{64}$'),
  suppression_checked_at timestamptz not null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  redeemed_at timestamptz,
  issued_at timestamptz,
  send_eligible boolean not null default false check (send_eligible = false),
  provider_calls_enabled boolean not null default false check (provider_calls_enabled = false),
  check ((record_kind = 'contact_plan' and outreach_queue_id is null)
    or (record_kind = 'outreach_queue' and outreach_queue_id is not null)),
  check (suppression_checked_at <= created_at
    and suppression_checked_at >= created_at - interval '24 hours'),
  check (expires_at > created_at and expires_at <= created_at + interval '7 days'),
  check (revoked_at is null or revoked_at >= created_at),
  check (issued_at is null or (issued_at >= created_at and issued_at < expires_at)),
  check (redeemed_at is null or (issued_at is not null
    and redeemed_at >= issued_at and redeemed_at < expires_at)),
  check (revoked_at is null or redeemed_at is null),
  foreign key (outreach_queue_id, contact_submission_id)
    references public.outreach_queue (id, contact_submission_id)
);
create index sms_consent_invitation_contact_idx
  on public.sms_consent_invitation_receipts (contact_submission_id, created_at desc);
alter table public.sms_consent_invitation_receipts enable row level security;
revoke all on public.sms_consent_invitation_receipts from public, anon, authenticated, service_role;
grant select, insert on public.sms_consent_invitation_receipts to service_role;
-- No issuer or redemption endpoint is shipped in this round. A later reviewed
-- migration must grant only the columns needed for atomic revoke/redeem.

comment on table public.sms_opt_in_contact_bindings is
  'Trusted provenance mapping only. A matching contact key is not phone ownership or SMS consent.';
comment on table public.sms_consent_invitation_receipts is
  'Private single-purpose invitation identity, never SMS send authority. No issuer or redemption is enabled.';
