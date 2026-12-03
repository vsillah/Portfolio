-- Extend the merged, unapplied private invitation contract. No provider or send grant.
alter table public.sms_consent_invitation_receipts
  add column contact_key uuid not null unique,
  add column idempotency_key uuid not null unique,
  add column approved_by uuid references auth.users(id),
  add column approved_at timestamptz,
  add constraint sms_invitation_approval_order check (
    (approved_by is null and approved_at is null and issued_at is null)
    or (approved_by is not null and approved_at is not null and
      approved_at >= created_at and approved_at < expires_at and
      (issued_at is null or issued_at >= approved_at))
  );

create unique index sms_invitation_exact_binding_idx
  on public.sms_consent_invitation_receipts
  (invitation_id, contact_key, contact_submission_id);

alter table public.sms_opt_in_contact_bindings
  add column invitation_id uuid not null unique,
  add constraint sms_binding_invitation_identity_fk
    foreign key (invitation_id, contact_key, contact_submission_id)
    references public.sms_consent_invitation_receipts
      (invitation_id, contact_key, contact_submission_id);

-- A nullable queue FK alone cannot prove that the invitation and evidence
-- refer to the same queue. This invoker trigger checks both null and UUID cases.
create function public.sms_check_invitation_evidence_binding()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if new.binding_source <> 'trusted_opt_in_redemption' or not exists (
    select 1 from public.sms_consent_invitation_receipts i
    where i.invitation_id = new.invitation_id
      and i.contact_key = new.contact_key
      and i.contact_submission_id = new.contact_submission_id
      and i.outreach_queue_id is not distinct from new.outreach_queue_id
      and i.redeemed_at is not null
      and i.revoked_at is null
  ) then
    raise exception 'invitation_binding_mismatch';
  end if;
  return new;
end $$;
revoke all on function public.sms_check_invitation_evidence_binding() from public, anon, authenticated;
create trigger sms_check_invitation_evidence_binding_before_insert
  before insert on public.sms_opt_in_contact_bindings
  for each row execute function public.sms_check_invitation_evidence_binding();

-- Only these lifecycle columns may change through the service role.
grant update (issued_at, redeemed_at, revoked_at)
  on public.sms_consent_invitation_receipts to service_role;

-- Claim and both evidence writes commit together. Any insert error rolls back
-- redeemed_at, leaving the link available for a safe retry. No API role access.
create function public.sms_redeem_invitation_with_pending_evidence(
  p_invitation_id uuid, p_token_digest text, p_now timestamptz,
  p_evidence jsonb, p_binding jsonb)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
declare claimed_rows integer;
begin
  update public.sms_consent_invitation_receipts
    set redeemed_at = p_now
    where invitation_id = p_invitation_id
      and token_digest = p_token_digest
      and issued_at is not null and issued_at <= p_now
      and expires_at > p_now
      and revoked_at is null and redeemed_at is null;
  get diagnostics claimed_rows = row_count;
  if claimed_rows <> 1 then return false; end if;
  insert into public.sms_opt_in_evidence
    (evidence_id,idempotency_key,contact_key,normalized_phone,phone_fingerprint,
     ownership_attested,consent_selected,brand_identity,program,disclosure_version,
     disclosure_text,privacy_path,terms_path,third_party_promotional_sharing,
     capture_source,captured_at,capture_state,send_eligible)
  values
    ((p_evidence->>'evidence_id')::uuid,(p_evidence->>'idempotency_key')::uuid,
     (p_evidence->>'contact_key')::uuid,p_evidence->>'normalized_phone',p_evidence->>'phone_fingerprint',
     (p_evidence->>'ownership_attested')::boolean,(p_evidence->>'consent_selected')::boolean,
     p_evidence->>'brand_identity',p_evidence->>'program',p_evidence->>'disclosure_version',
     p_evidence->>'disclosure_text',p_evidence->>'privacy_path',p_evidence->>'terms_path',
     (p_evidence->>'third_party_promotional_sharing')::boolean,p_evidence->>'capture_source',
     (p_evidence->>'captured_at')::timestamptz,p_evidence->>'capture_state',
     (p_evidence->>'send_eligible')::boolean);
  insert into public.sms_opt_in_contact_bindings
    (evidence_id,invitation_id,contact_key,contact_submission_id,outreach_queue_id,
     bound_at,binding_source,binding_receipt_digest)
  values
    ((p_binding->>'evidence_id')::uuid,(p_binding->>'invitation_id')::uuid,
     (p_binding->>'contact_key')::uuid,(p_binding->>'contact_submission_id')::bigint,
     (p_binding->>'outreach_queue_id')::uuid,(p_binding->>'bound_at')::timestamptz,
     p_binding->>'binding_source',p_binding->>'binding_receipt_digest');
  return true;
end $$;
revoke all on function public.sms_redeem_invitation_with_pending_evidence(uuid,text,timestamptz,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.sms_redeem_invitation_with_pending_evidence(uuid,text,timestamptz,jsonb,jsonb) to service_role;
comment on table public.sms_consent_invitation_receipts is
  'Private server-issued invitation. Contact identity is created with the invitation; redemption remains pending evidence, never SMS authority.';
