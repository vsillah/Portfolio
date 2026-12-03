-- UNAPPLIED DRAFT. No contact or outreach rows are changed by this migration.
-- Populate dispositions and approval receipts only through a separately reviewed action.
create table public.sms_outreach_dispositions (
  outreach_queue_id uuid primary key,
  contact_submission_id bigint not null,
  disposition text not null check (disposition in ('canonical', 'superseded')),
  canonical_queue_id uuid,
  rollback_owner text not null check (length(trim(rollback_owner)) > 0),
  review_channel text check (review_channel = 'manual_social'),
  decision_digest text not null check (decision_digest ~ '^[a-f0-9]{64}$'),
  recorded_at timestamptz not null,
  foreign key (outreach_queue_id, contact_submission_id)
    references public.outreach_queue (id, contact_submission_id),
  check ((disposition = 'canonical' and canonical_queue_id is null and review_channel = 'manual_social')
    or (disposition = 'superseded' and canonical_queue_id is not null
      and canonical_queue_id <> outreach_queue_id and review_channel is null))
);
create unique index sms_outreach_disposition_contact_binding
  on public.sms_outreach_dispositions (outreach_queue_id, contact_submission_id);
alter table public.sms_outreach_dispositions
  add constraint sms_superseded_canonical_fk
  foreign key (canonical_queue_id, contact_submission_id)
    references public.sms_outreach_dispositions (outreach_queue_id, contact_submission_id);
create unique index sms_one_canonical_outreach_per_contact
  on public.sms_outreach_dispositions (contact_submission_id) where disposition = 'canonical';
create function public.sms_check_canonical_disposition()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if new.disposition = 'superseded' and not exists (
    select 1 from public.sms_outreach_dispositions d
    where d.outreach_queue_id = new.canonical_queue_id
      and d.contact_submission_id = new.contact_submission_id
      and d.disposition = 'canonical'
  ) then raise exception 'canonical_disposition_missing'; end if;
  return new;
end $$;
create trigger sms_check_canonical_disposition_before_write
  before insert or update on public.sms_outreach_dispositions
  for each row execute function public.sms_check_canonical_disposition();
alter table public.sms_outreach_dispositions enable row level security;
revoke all on public.sms_outreach_dispositions from public, anon, authenticated, service_role;
grant select on public.sms_outreach_dispositions to service_role;

create table public.sms_consent_invitation_approvals (
  approval_id uuid primary key,
  contact_submission_id bigint not null references public.contact_submissions(id),
  outreach_queue_id uuid not null,
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  channel text not null check (channel = 'manual_social'),
  invitation_message text not null check (length(invitation_message) between 1 and 2000),
  message_version_digest text not null check (message_version_digest ~ '^[a-f0-9]{64}$'),
  original_message_digest text not null check (original_message_digest ~ '^[a-f0-9]{64}$'),
  recipient_identity_digest text not null check (recipient_identity_digest ~ '^[a-f0-9]{64}$'),
  rights_basis_digest text not null check (rights_basis_digest ~ '^[a-f0-9]{64}$'),
  suppression_receipt_digest text not null check (suppression_receipt_digest ~ '^[a-f0-9]{64}$'),
  suppression_checked_at timestamptz not null,
  suppression_clear boolean not null check (suppression_clear = true),
  issued_invitation_id uuid unique references public.sms_consent_invitation_receipts(invitation_id)
    deferrable initially deferred,
  foreign key (outreach_queue_id, contact_submission_id)
    references public.outreach_queue (id, contact_submission_id),
  check (expires_at > approved_at and expires_at <= approved_at + interval '7 days'),
  check (suppression_checked_at <= approved_at and suppression_checked_at >= approved_at - interval '24 hours'),
  check (revoked_at is null or revoked_at >= approved_at)
);
alter table public.sms_consent_invitation_approvals enable row level security;
revoke all on public.sms_consent_invitation_approvals from public, anon, authenticated, service_role;
grant select on public.sms_consent_invitation_approvals to service_role;
-- The issuer may atomically claim the invitation ID; revocation is one-way.
-- Approval message, identity, rights, and suppression contents are immutable.
grant update (issued_invitation_id, revoked_at) on public.sms_consent_invitation_approvals to service_role;
create function public.sms_guard_invitation_approval_update()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if (to_jsonb(new) - 'issued_invitation_id' - 'revoked_at')
      is distinct from (to_jsonb(old) - 'issued_invitation_id' - 'revoked_at')
    or (old.issued_invitation_id is not null and
      new.issued_invitation_id is distinct from old.issued_invitation_id)
    or (old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at)
    or (new.issued_invitation_id is not null and new.revoked_at is not null)
    or (new.issued_invitation_id is null and new.revoked_at is null) then
    raise exception 'approval_immutable_or_already_claimed';
  end if;
  return new;
end $$;
create trigger sms_guard_invitation_approval_update_before_update
  before update on public.sms_consent_invitation_approvals
  for each row execute function public.sms_guard_invitation_approval_update();

-- A single transaction claims one Human approval and inserts its invitation.
-- Recheck the immutable bindings at write time; a concurrent claim or change fails closed.
create function public.sms_issue_approved_invitation(p_approval_id uuid, p_admin_id uuid,
  p_now timestamptz, p_row jsonb)
returns boolean language plpgsql security invoker set search_path = public, pg_temp as $$
declare claimed integer;
begin
  update public.sms_consent_invitation_approvals a
    set issued_invitation_id = (p_row->>'invitation_id')::uuid
    where a.approval_id = p_approval_id and a.approved_by = p_admin_id
      and a.issued_invitation_id is null and a.revoked_at is null
      and a.approved_at <= p_now and a.expires_at > p_now
      and (p_row->>'expires_at')::timestamptz <= a.expires_at
      and a.suppression_clear = true
      and a.suppression_checked_at <= p_now
      and a.suppression_checked_at >= p_now - interval '24 hours'
      and a.channel = 'manual_social'
      and a.contact_submission_id = (p_row->>'contact_submission_id')::bigint
      and a.outreach_queue_id = (p_row->>'outreach_queue_id')::uuid
      and a.message_version_digest = p_row->>'message_version_digest'
      and a.message_version_digest = encode(extensions.digest(convert_to(a.invitation_message,'UTF8'),'sha256'),'hex')
      and a.original_message_digest = p_row->>'original_message_digest'
      and a.rights_basis_digest = p_row->>'rights_basis_digest'
      and a.suppression_checked_at = (p_row->>'suppression_checked_at')::timestamptz
      and exists (select 1 from public.sms_outreach_dispositions d
        where d.outreach_queue_id = a.outreach_queue_id
          and d.contact_submission_id = a.contact_submission_id
          and d.disposition = 'canonical' and d.review_channel = 'manual_social')
      and exists (select 1 from public.contact_submissions c
        where c.id = a.contact_submission_id and c.do_not_contact = false
          and c.removed_at is null and c.is_test_data = false
          and lower(coalesce(c.outreach_status,'')) in
            ('new','not_contacted','draft','pending','approved','contacted','sequence_active','no_response','in_conversation','replied')
          and lower(coalesce(c.qualification_status,'')) not in
            ('invalid','duplicate','cancelled','completed','unqualified')
          and encode(extensions.digest(convert_to(c.id::text || ':' || lower(trim(c.name)) || ':' || lower(trim(c.email)),'UTF8'),'sha256'),'hex') = a.recipient_identity_digest
          and (select count(*) from public.contact_submissions same_email
            where lower(trim(same_email.email)) = lower(trim(c.email))) = 1)
      and not exists (select 1 from public.contact_communications comm
        where comm.contact_submission_id = a.contact_submission_id
          and lower(coalesce(comm.status,'')) in
            ('unsubscribed','opted_out','suppressed','do_not_contact'))
      and exists (select 1 from public.outreach_queue q
        where q.id = a.outreach_queue_id and q.contact_submission_id = a.contact_submission_id
          and q.is_test_data = false and q.status in ('draft','approved','sent','replied')
          and encode(extensions.digest(convert_to(q.body,'UTF8'),'sha256'),'hex') = a.original_message_digest);
  get diagnostics claimed = row_count;
  if claimed <> 1 then return false; end if;
  insert into public.sms_consent_invitation_receipts
    (invitation_id,token_digest,contact_key,idempotency_key,contact_submission_id,
     record_kind,outreach_queue_id,channel,disclosure_version,message_version_digest,
     original_message_digest,rights_basis_digest,suppression_checked_at,created_at,
     expires_at,approved_by,approved_at,issued_at,send_eligible,provider_calls_enabled)
  values
    ((p_row->>'invitation_id')::uuid,p_row->>'token_digest',(p_row->>'contact_key')::uuid,
     (p_row->>'idempotency_key')::uuid,(p_row->>'contact_submission_id')::bigint,
     'outreach_queue',(p_row->>'outreach_queue_id')::uuid,'manual_social',
     p_row->>'disclosure_version',p_row->>'message_version_digest',
     p_row->>'original_message_digest',p_row->>'rights_basis_digest',
     (p_row->>'suppression_checked_at')::timestamptz,p_now,
     (p_row->>'expires_at')::timestamptz,p_admin_id,p_now,p_now,false,false);
  return true;
end $$;
revoke all on function public.sms_issue_approved_invitation(uuid,uuid,timestamptz,jsonb)
  from public, anon, authenticated;
grant execute on function public.sms_issue_approved_invitation(uuid,uuid,timestamptz,jsonb)
  to service_role;
