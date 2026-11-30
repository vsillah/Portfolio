"""Invented Phase 5N-P preflight fixtures; no protected input or authority."""

import copy
import json
import re
import socket
import sqlite3
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import linkedin_operational_completion_policy as policy


def fixture():
    lineage = {key: ("invented-" + key + "-v2" if key.endswith("_version") else "a" * 64)
               for key in policy.LINEAGE_KEYS}
    bound = {**lineage, "source_class": policy.SOURCE_CLASS, "account_boundary": "owner_member_only",
             "purpose": policy.PURPOSE, "fields": sorted(policy.ALLOWED_FIELDS),
             "acquisition_start": "2026-11-20T09:00:00-05:00",
             "acquisition_end": "2026-11-20T10:00:00-05:00",
             "observation_start": "2026-11-20T09:15:00-05:00",
             "observation_end": "2026-11-20T09:45:00-05:00"}
    authorities = {kind: {"version": "invented-" + kind + "-v1", "sha256": "b" * 64,
                          "decision": policy.DECISIONS[kind], "expires_at": "2026-11-22T00:00:00Z"}
                   for kind in policy.AUTHORITY_KINDS}
    envelope = {"version": "invented-case-envelope-v1", "bound": copy.deepcopy(bound),
                "authorities": authorities}
    return {**bound, "authority_envelope": envelope,
            "expected_envelope_sha256": policy.envelope_hash(envelope),
            "now": "2026-11-21T00:00:00Z", "owner_delete": False, "refresh": False,
            "cleanup_verified": True, "locks": dict.fromkeys(policy.LOCKS, False)}


def rebound(item):
    item["expected_envelope_sha256"] = policy.envelope_hash(item["authority_envelope"])
    return item


class PolicyTests(unittest.TestCase):
    def blocked(self, item, reason):
        result = policy.evaluate(item)
        self.assertEqual(result["status"], "Unscored")
        self.assertEqual(result["preflight"], "blocked")
        self.assertIn(reason, result["blockers"])

    def test_passing_preflight_is_still_unscored_and_has_no_io(self):
        with patch("socket.socket", side_effect=AssertionError("network")), \
             patch("sqlite3.connect", side_effect=AssertionError("database")), \
             patch.object(Path, "write_bytes", side_effect=AssertionError("write")), \
             patch.object(Path, "write_text", side_effect=AssertionError("write")):
            result = policy.evaluate(fixture())
        self.assertEqual(result, {"status": "Unscored", "preflight": "protected_qualification_eligible",
                                  "blockers": [], "locks_disabled": True, "zero_persistence": True})
        output = json.dumps(result)
        for private in ("a" * 64, "invented-source", "owner_member_only", "09:15", "Human QA"):
            self.assertNotIn(private, output)

    def test_later_source_cannot_use_older_authority_envelope(self):
        item = fixture()
        item["source_sha256"] = "c" * 64
        self.blocked(item, "BINDING_DRIFT")
        item = fixture()
        item["authority_envelope"]["bound"]["source_sha256"] = "c" * 64
        self.blocked(item, "AUTHORITY_ENVELOPE_UNBOUND")
        for key in policy.LINEAGE_KEYS:
            item = fixture()
            item[key] = "c" * 64 if key.endswith("_sha256") else "different-version"
            self.blocked(item, "BINDING_DRIFT")

    def test_all_authorities_need_exact_current_record(self):
        for kind in policy.AUTHORITY_KINDS:
            with self.subTest(kind=kind):
                item = fixture()
                del item["authority_envelope"]["authorities"][kind]
                self.blocked(rebound(item), "AUTHORITY_MISSING")
                item = fixture()
                del item["authority_envelope"]["authorities"][kind]["expires_at"]
                self.blocked(rebound(item), "AUTHORITY_MISSING")
                for field, value, reason in (("version", "", "AUTHORITY_UNBOUND"),
                                             ("sha256", "invalid", "AUTHORITY_UNBOUND"),
                                             ("decision", "denied", "AUTHORITY_DECISION"),
                                             ("expires_at", "2026-11-20T00:00:00Z", "AUTHORITY_EXPIRED")):
                    item = fixture()
                    item["authority_envelope"]["authorities"][kind][field] = value
                    self.blocked(rebound(item), reason)
                item = fixture()
                item["authority_envelope"]["authorities"][kind]["version"] = "different"
                self.blocked(item, "AUTHORITY_ENVELOPE_UNBOUND")

    def test_observation_and_expiry(self):
        for key, value, reason in (("observation_start", None, "OBSERVATION_INTERVAL_UNPROVED"),
                                   ("observation_start", "2026-11-20T08:00:00-05:00", "OBSERVATION_OUTSIDE_ACQUISITION"),
                                   ("acquisition_start", "2026-11-21T00:00:00Z", "ACQUISITION_INTERVAL"),
                                   ("now", "2026-12-20T14:15:00Z", "CONSERVATIVE_EXPIRY")):
            item = fixture()
            item[key] = value
            self.blocked(item, reason)
        item = fixture()
        item["authority_envelope"]["authorities"]["observation"]["expires_at"] = "2027-01-01T00:00:00Z"
        self.blocked(rebound(item), "OBSERVATION_AUTHORITY_OVERLONG")

    def test_fields_purpose_deletion_refresh_cleanup_and_every_lock(self):
        for key, value, reason in (("fields", sorted(policy.ALLOWED_FIELDS | {"viewer_identity"}), "FIELDS_UNSUPPORTED"),
                                   ("purpose", "model_training", "PURPOSE_UNSUPPORTED"),
                                   ("account_boundary", "organization", "SOURCE_BOUNDARY"),
                                   ("owner_delete", True, "OWNER_DELETION"),
                                   ("refresh", True, "REFRESH_REQUIRES_NEW_REVIEW"),
                                   ("cleanup_verified", False, "CLEANUP_UNVERIFIED")):
            item = fixture()
            item[key] = value
            self.blocked(item, reason)
        for name in policy.LOCKS:
            item = fixture()
            item["locks"][name] = True
            self.blocked(item, "ACTION_LOCK")
            self.assertFalse(policy.evaluate(item)["locks_disabled"])

    def test_contract_drift_and_bad_envelope_are_redacted(self):
        item = fixture()
        item["unexpected"] = "private-value"
        self.blocked(item, "CONTRACT_DRIFT")
        item = fixture()
        item["authority_envelope"]["bound"]["source_sha256"] = object()
        result = policy.evaluate(item)
        self.assertIn("AUTHORITY_ENVELOPE_UNBOUND", result["blockers"])
        self.assertNotIn("private-value", json.dumps(result))

    def test_authorization_template_has_no_superseded_or_private_hash(self):
        doc = (Path(__file__).parents[2] / "docs/content-strategy/phase-5n-p-linkedin-operational-completion.md").read_text()
        template = doc.split("## Next protected-input authorization template", 1)[1]
        self.assertNotIn("235d0302", template)
        self.assertNotIn("4f49c84a", template)
        self.assertIsNone(re.search(r"[0-9a-f]{64}", template))
        self.assertIn("new case-specific owner-authority envelope", template)


if __name__ == "__main__":
    unittest.main()
