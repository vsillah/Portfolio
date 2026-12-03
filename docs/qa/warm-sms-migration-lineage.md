# Warm SMS inbound migration lineage

The inbound compliance SQL merged in `78f90c255e7b750f795c35f22b0ecee750a488e7` under local version `20261203010000`. Staging recorded the same SQL bytes as applied version `20261203020028` (SHA-256 `7e12ef15c7a0f4b06d741dc6aff52d2769a9cdb485067688642041cc31528dcd`). This change aligns the repository filename with that staging receipt. The SQL body is unchanged; the original version is retired as a repository filename, not represented as another migration or a history repair.

`20261203035800_warm_sms_stop_event_covering_index.sql` only adds the index on `public.warm_sms_phone_suppressions(first_stop_event_id)`. It does not modify the approved tables, functions, RLS, grants, consent rules, or provider and send gates.

Before any remote migration operation, the Integration Captain must compare the target's migration history and SQL hash with this mapping. A target that recorded `20261203010000`, a different hash under `20261203020028`, or a changed schema needs a separate reviewed reconciliation. Do not run a broad migration push or automatic history repair on that target. This development lane does not apply either migration remotely.
