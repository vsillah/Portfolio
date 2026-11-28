"""Pure proposed Phase 5N-P gate. Invented metadata only; no I/O or authority.

The returned candidate is never an issued policy, receipt, score, or source admission.
Private bindings are compared in memory and never returned.
"""

import re
from datetime import datetime, timedelta, timezone

SOURCE_SHA256 = "235d0302a761205ed835a8c7e05502024690823d6d9358c8af48b31da035a79c"
SCHEMA_SHA256 = "4f49c84ac68a2a76507c32a7ad846d64e2e539106cda56e2eab9fb749abfcbe8"
SOURCE_CLASS = "owner_downloaded_creator_analytics_xlsx"
PURPOSE = "owner_internal_lifetime_image_cohort_review"
ALLOWED_FIELDS = frozenset({"canonical_entity", "publication_day", "image_format", "reported_lifetime_impressions"})
LOCKS = ("scoring", "receipt", "linkage", "notification", "provider", "production_write",
         "external_action", "persistence", "publishing", "deployment")
HASH = re.compile(r"[0-9a-f]{64}\Z")
TIME = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)\Z")


def _instant(value):
    if not isinstance(value, str) or not TIME.fullmatch(value):
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError:
        return None


def evaluate(candidate: dict) -> dict:
    """Return a typed aggregate gate; treat every caller assertion as unverified here."""
    reasons = set()
    if not isinstance(candidate, dict):
        return {"status": "Unscored", "blockers": ["CONTRACT_DRIFT"], "locks_disabled": True,
                "zero_persistence": True}
    required = {"source_class", "source_version", "source_sha256", "schema_version", "schema_sha256",
                "map_version", "map_sha256", "provenance_version", "provenance_sha256",
                "attestation_version", "attestation_sha256", "account_version", "account_sha256",
                "expected_bindings", "account_boundary", "purpose", "fields",
                "acquisition_start", "acquisition_end", "observation_start", "observation_end",
                "observation_basis", "platform_rights", "privacy_review", "owner_authority",
                "now", "platform_expiry", "owner_delete", "refresh", "cleanup_verified", "locks"}
    if set(candidate) != required:
        reasons.add("CONTRACT_DRIFT")
    if candidate.get("source_class") != SOURCE_CLASS or candidate.get("account_boundary") != "owner_member_only":
        reasons.add("SOURCE_BOUNDARY")
    if candidate.get("purpose") != PURPOSE:
        reasons.add("PURPOSE_UNSUPPORTED")
    if candidate.get("source_sha256") != SOURCE_SHA256 or candidate.get("schema_sha256") != SCHEMA_SHA256:
        reasons.add("SOURCE_OR_SCHEMA_DRIFT")
    for key in ("source_version", "schema_version", "map_version", "provenance_version",
                "attestation_version", "account_version"):
        if not isinstance(candidate.get(key), str) or not candidate[key] or "/" in candidate[key]:
            reasons.add("VERSION_UNBOUND")
    for key in ("map_sha256", "provenance_sha256", "attestation_sha256", "account_sha256"):
        if not isinstance(candidate.get(key), str) or not HASH.fullmatch(candidate[key]):
            reasons.add("HASH_UNBOUND")
    binding_keys = ("source_version", "source_sha256", "schema_version", "schema_sha256",
                    "map_version", "map_sha256", "provenance_version", "provenance_sha256",
                    "attestation_version", "attestation_sha256", "account_version", "account_sha256")
    expected = candidate.get("expected_bindings")
    if not isinstance(expected, dict) or set(expected) != set(binding_keys) or any(
            candidate.get(key) != expected.get(key) for key in binding_keys):
        reasons.add("BINDING_DRIFT")
    fields = candidate.get("fields")
    if (not isinstance(fields, list) or any(not isinstance(field, str) for field in fields)
            or len(fields) != len(set(fields)) or set(fields) != ALLOWED_FIELDS):
        reasons.add("FIELDS_UNSUPPORTED")
    acquisition = [_instant(candidate.get(key)) for key in ("acquisition_start", "acquisition_end")]
    observation = [_instant(candidate.get(key)) for key in ("observation_start", "observation_end")]
    now = _instant(candidate.get("now"))
    platform_expiry = _instant(candidate.get("platform_expiry"))
    if None in acquisition or acquisition[0] > acquisition[1]:
        reasons.add("ACQUISITION_INTERVAL")
    # This attests when the export values were seen; it cannot prove LinkedIn's metric snapshot instant.
    if (None in observation or observation[0] > observation[1]
            or candidate.get("observation_basis") != "owner_attested_export_display_interval"):
        reasons.add("OBSERVATION_INTERVAL_UNPROVED")
    if None not in acquisition and None not in observation and (
            observation[0] < acquisition[0] or observation[1] > acquisition[1]):
        reasons.add("OBSERVATION_OUTSIDE_ACQUISITION")
    if (now is None or None in observation or
            (now is not None and now < observation[1]) or
            (now is not None and now >= observation[0] + timedelta(days=30))):
        reasons.add("CONSERVATIVE_EXPIRY")
    if platform_expiry is None or now is None or (platform_expiry is not None and now >= platform_expiry):
        reasons.add("PLATFORM_EXPIRY")
    if candidate.get("platform_rights") != "separately_reviewed_permitted_for_ephemeral_internal_use":
        reasons.add("PLATFORM_RIGHTS_UNRESOLVED")
    if candidate.get("privacy_review") is not True or candidate.get("owner_authority") is not True:
        reasons.add("OWNER_OR_PRIVACY_UNRESOLVED")
    if candidate.get("owner_delete") is True:
        reasons.add("OWNER_DELETION")
    if candidate.get("refresh") is True:
        reasons.add("REFRESH_REQUIRES_NEW_REVIEW")
    if candidate.get("cleanup_verified") is not True:
        reasons.add("CLEANUP_UNVERIFIED")
    if candidate.get("locks") != dict.fromkeys(LOCKS, False):
        reasons.add("ACTION_LOCK")
    return {"status": "Human QA candidate" if not reasons else "Unscored",
            "blockers": sorted(reasons), "locks_disabled": "ACTION_LOCK" not in reasons,
            "zero_persistence": True}
