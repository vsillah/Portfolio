"""Synthetic Phase 5N-P contract regressions. No protected input."""

import copy
import json
import socket
import sqlite3
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import linkedin_operational_completion_policy as policy


def fixture():
    bindings = {"source_version": "invented-source-v1", "source_sha256": policy.SOURCE_SHA256,
                "schema_version": "invented-schema-v1", "schema_sha256": policy.SCHEMA_SHA256,
                "map_version": "invented-map-v1", "map_sha256": "a" * 64,
                "provenance_version": "invented-provenance-v1", "provenance_sha256": "b" * 64,
                "attestation_version": "invented-attestation-v1", "attestation_sha256": "c" * 64,
                "account_version": "invented-account-v1", "account_sha256": "d" * 64}
    return {**bindings, "expected_bindings": copy.deepcopy(bindings),
            "source_class": policy.SOURCE_CLASS, "account_boundary": "owner_member_only",
            "purpose": policy.PURPOSE, "fields": sorted(policy.ALLOWED_FIELDS),
            "acquisition_start": "2026-11-20T09:00:00-05:00",
            "acquisition_end": "2026-11-20T10:00:00-05:00",
            "observation_start": "2026-11-20T09:15:00-05:00",
            "observation_end": "2026-11-20T09:45:00-05:00",
            "observation_basis": "owner_attested_export_display_interval",
            "platform_rights": "separately_reviewed_permitted_for_ephemeral_internal_use",
            "privacy_review": True, "owner_authority": True,
            "now": "2026-11-21T00:00:00Z", "platform_expiry": "2026-11-22T00:00:00Z",
            "owner_delete": False, "refresh": False, "cleanup_verified": True,
            "locks": dict.fromkeys(policy.LOCKS, False)}


class PolicyTests(unittest.TestCase):
    def assert_blocked(self, key, value, reason):
        item = fixture()
        item[key] = value
        result = policy.evaluate(item)
        self.assertEqual(result["status"], "Unscored")
        self.assertIn(reason, result["blockers"])

    def test_candidate_is_aggregate_only_and_has_no_io(self):
        with patch("socket.socket", side_effect=AssertionError("network")), \
             patch("sqlite3.connect", side_effect=AssertionError("database")), \
             patch.object(Path, "write_bytes", side_effect=AssertionError("write")), \
             patch.object(Path, "write_text", side_effect=AssertionError("write")):
            result = policy.evaluate(fixture())
        self.assertEqual(result, {"status": "Human QA candidate", "blockers": [],
                                  "locks_disabled": True, "zero_persistence": True})
        output = json.dumps(result)
        for private in (policy.SOURCE_SHA256, "invented-map", "owner_member_only", "09:15"):
            self.assertNotIn(private, output)

    def test_exact_version_hash_and_source_boundaries(self):
        for key, value, reason in (("source_sha256", "0" * 64, "SOURCE_OR_SCHEMA_DRIFT"),
                                   ("schema_sha256", "0" * 64, "SOURCE_OR_SCHEMA_DRIFT"),
                                   ("map_sha256", "0" * 64, "BINDING_DRIFT"),
                                   ("provenance_sha256", "0" * 64, "BINDING_DRIFT"),
                                   ("attestation_sha256", "0" * 64, "BINDING_DRIFT"),
                                   ("account_sha256", "0" * 64, "BINDING_DRIFT"),
                                   ("map_version", "other", "BINDING_DRIFT"),
                                   ("source_class", "api", "SOURCE_BOUNDARY"),
                                   ("account_boundary", "organization", "SOURCE_BOUNDARY")):
            with self.subTest(key=key):
                self.assert_blocked(key, value, reason)

    def test_intervals_and_conservative_expiry(self):
        self.assert_blocked("observation_start", "2026-11-20T08:00:00-05:00", "OBSERVATION_OUTSIDE_ACQUISITION")
        self.assert_blocked("observation_end", "2026-11-20T09:00:00-05:00", "OBSERVATION_INTERVAL_UNPROVED")
        self.assert_blocked("observation_basis", "acquisition_time", "OBSERVATION_INTERVAL_UNPROVED")
        self.assert_blocked("acquisition_start", "2026-11-21T00:00:00Z", "ACQUISITION_INTERVAL")
        self.assert_blocked("now", "2026-12-20T14:15:00Z", "CONSERVATIVE_EXPIRY")
        self.assert_blocked("now", "2026-11-20T13:00:00Z", "CONSERVATIVE_EXPIRY")
        self.assert_blocked("platform_expiry", "2026-11-20T00:00:00Z", "PLATFORM_EXPIRY")
        self.assert_blocked("observation_start", None, "OBSERVATION_INTERVAL_UNPROVED")

    def test_deletion_refresh_rights_fields_and_cleanup(self):
        for key, value, reason in (("owner_delete", True, "OWNER_DELETION"),
                                   ("refresh", True, "REFRESH_REQUIRES_NEW_REVIEW"),
                                   ("platform_rights", "help_page_only", "PLATFORM_RIGHTS_UNRESOLVED"),
                                   ("privacy_review", False, "OWNER_OR_PRIVACY_UNRESOLVED"),
                                   ("fields", sorted(policy.ALLOWED_FIELDS | {"viewer_identity"}), "FIELDS_UNSUPPORTED"),
                                   ("purpose", "model_training", "PURPOSE_UNSUPPORTED"),
                                   ("cleanup_verified", False, "CLEANUP_UNVERIFIED")):
            with self.subTest(key=key):
                self.assert_blocked(key, value, reason)

    def test_every_action_lock_and_contract_drift(self):
        for name in policy.LOCKS:
            with self.subTest(name=name):
                item = fixture()
                item["locks"][name] = True
                result = policy.evaluate(item)
                self.assertEqual(result["status"], "Unscored")
                self.assertFalse(result["locks_disabled"])
                self.assertIn("ACTION_LOCK", result["blockers"])
        self.assert_blocked("unexpected", True, "CONTRACT_DRIFT")


if __name__ == "__main__":
    unittest.main()
