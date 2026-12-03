-- Cover the STOP event reference without changing inbound or send behavior.
create index warm_sms_phone_suppressions_first_stop_event_idx
  on public.warm_sms_phone_suppressions(first_stop_event_id);
