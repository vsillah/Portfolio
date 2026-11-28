"""Pure synthetic Phase 5N-P preflight. Always Unscored; no protected I/O."""

import hashlib
import json
import re
from datetime import datetime, timedelta, timezone

SOURCE_CLASS = "owner_downloaded_creator_analytics_xlsx"
PURPOSE = "owner_internal_lifetime_image_cohort_review"
ALLOWED_FIELDS = frozenset({"canonical_entity", "publication_day", "image_format", "reported_lifetime_impressions"})
LOCKS = ("scoring", "receipt", "linkage", "notification", "provider", "production_write",
         "external_action", "persistence", "publishing", "deployment")
LINEAGE_KEYS = ("source_version", "source_sha256", "schema_version", "schema_sha256",
                "map_version", "map_sha256", "provenance_version", "provenance_sha256",
                "attestation_version", "attestation_sha256", "account_version", "account_sha256")
AUTHORITY_KINDS = ("owner", "platform_rights", "privacy", "observation")
DECISIONS = {"owner": "approved_exact_lineage_ephemeral_qualification",
             "platform_rights": "permitted_exact_fields_ephemeral_internal_use",
             "privacy": "approved_minimized_ephemeral_internal_use",
             "observation": "attested_export_display_interval"}
BOUND_KEYS = set(LINEAGE_KEYS) | {"source_class", "account_boundary", "purpose", "fields",
                                  "acquisition_start", "acquisition_end", "observation_start", "observation_end"}
HASH = re.compile(r"[0-9a-f]{64}\Z")
TIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)\Z")


def _instant(value):
    if not isinstance(value, str) or not TIME.fullmatch(value):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError:
        return None


def envelope_hash(value):
    """Canonical digest for a caller-supplied envelope; not an authority signature."""
    try:
        return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"),
                                         ensure_ascii=False).encode()).hexdigest()
    except (TypeError, ValueError):
        return None


def evaluate(candidate):
    """Check invented metadata only. Private bindings never leave this function."""
    reasons = set()
    if not isinstance(candidate, dict):
        return {"status": "Unscored", "preflight": "blocked", "blockers": ["CONTRACT_DRIFT"],
                "locks_disabled": True, "zero_persistence": True}
    required = BOUND_KEYS | {"authority_envelope", "expected_envelope_sha256", "now",
                             "owner_delete", "refresh", "cleanup_verified", "locks"}
    if set(candidate) != required:
        reasons.add("CONTRACT_DRIFT")
    if candidate.get("source_class") != SOURCE_CLASS or candidate.get("account_boundary") != "owner_member_only":
        reasons.add("SOURCE_BOUNDARY")
    if candidate.get("purpose") != PURPOSE:
        reasons.add("PURPOSE_UNSUPPORTED")
    for key in LINEAGE_KEYS:
        value = candidate.get(key)
        if key.endswith("_sha256"):
            if not isinstance(value, str) or not HASH.fullmatch(value):
                reasons.add("HASH_UNBOUND")
        elif not isinstance(value, str) or not value or "/" in value:
            reasons.add("VERSION_UNBOUND")
    fields = candidate.get("fields")
    if (not isinstance(fields, list) or any(not isinstance(field, str) for field in fields)
            or len(fields) != len(set(fields)) or set(fields) != ALLOWED_FIELDS):
        reasons.add("FIELDS_UNSUPPORTED")
    envelope = candidate.get("authority_envelope")
    expected_hash = candidate.get("expected_envelope_sha256")
    if (not isinstance(envelope, dict) or set(envelope) != {"version", "bound", "authorities"}
            or not isinstance(envelope.get("version"), str) or not envelope["version"]
            or not isinstance(expected_hash, str) or not HASH.fullmatch(expected_hash)
            or envelope_hash(envelope) != expected_hash):
        reasons.add("AUTHORITY_ENVELOPE_UNBOUND")
    bound = envelope.get("bound") if isinstance(envelope, dict) else None
    if (not isinstance(bound, dict) or set(bound) != BOUND_KEYS
            or any(candidate.get(key) != bound.get(key) for key in BOUND_KEYS)):
        reasons.add("BINDING_DRIFT")
    acquisition = [_instant(candidate.get(key)) for key in ("acquisition_start", "acquisition_end")]
    observation = [_instant(candidate.get(key)) for key in ("observation_start", "observation_end")]
    now = _instant(candidate.get("now"))
    if None in acquisition or acquisition[0] > acquisition[1]:
        reasons.add("ACQUISITION_INTERVAL")
    if None in observation or observation[0] > observation[1]:
        reasons.add("OBSERVATION_INTERVAL_UNPROVED")
    if None not in acquisition and None not in observation and (
            observation[0] < acquisition[0] or observation[1] > acquisition[1]):
        reasons.add("OBSERVATION_OUTSIDE_ACQUISITION")
    if (now is None or None in observation or
            (now is not None and now < observation[1]) or
            (now is not None and now >= observation[0] + timedelta(days=30))):
        reasons.add("CONSERVATIVE_EXPIRY")
    authorities = envelope.get("authorities") if isinstance(envelope, dict) else None
    if not isinstance(authorities, dict) or set(authorities) != set(AUTHORITY_KINDS):
        reasons.add("AUTHORITY_MISSING")
    else:
        for kind in AUTHORITY_KINDS:
            record = authorities[kind]
            if not isinstance(record, dict) or set(record) != {"version", "sha256", "decision", "expires_at"}:
                reasons.add("AUTHORITY_MISSING")
                continue
            if (not isinstance(record["version"], str) or not record["version"]
                    or not isinstance(record["sha256"], str) or not HASH.fullmatch(record["sha256"])):
                reasons.add("AUTHORITY_UNBOUND")
            if record["decision"] != DECISIONS[kind]:
                reasons.add("AUTHORITY_DECISION")
            expiry = _instant(record["expires_at"])
            if expiry is None or now is None or now >= expiry:
                reasons.add("AUTHORITY_EXPIRED")
            if kind == "observation" and expiry is not None and None not in observation and (
                    expiry > observation[0] + timedelta(days=30)):
                reasons.add("OBSERVATION_AUTHORITY_OVERLONG")
    if candidate.get("owner_delete") is not False:
        reasons.add("OWNER_DELETION")
    if candidate.get("refresh") is not False:
        reasons.add("REFRESH_REQUIRES_NEW_REVIEW")
    if candidate.get("cleanup_verified") is not True:
        reasons.add("CLEANUP_UNVERIFIED")
    if candidate.get("locks") != dict.fromkeys(LOCKS, False):
        reasons.add("ACTION_LOCK")
    return {"status": "Unscored", "preflight": "blocked" if reasons else "protected_qualification_eligible",
            "blockers": sorted(reasons), "locks_disabled": "ACTION_LOCK" not in reasons,
            "zero_persistence": True}
