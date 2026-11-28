"""Synthetic-only Phase 5N-N regression coverage."""

import contextlib
import hashlib
import io
import json
import socket
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
import linkedin_protected_identity_reconciliation as target
from test_linkedin_owner_export_review import HEADERS, SCHEMA_HASH, workbook

URL = "https://www.linkedin.com/posts/synthetic-ugcPost-1234567890-example"
URN = "urn:li:ugcPost:1234567890"


def map_bytes(entries=None):
    if entries is None:
        entries = [{"export_url": URL, "first_party_url": URL, "entity_urn": URN}]
    return json.dumps({"schema_version": target.MAP_VERSION, "entries": entries}).encode()


def evaluate(source=None, mapping=None, **changes):
    source = source if source is not None else workbook()
    mapping = mapping if mapping is not None else map_bytes()
    options = dict(expected_source_sha256=hashlib.sha256(source).hexdigest(),
                   expected_schema_sha256=SCHEMA_HASH,
                   expected_map_sha256=hashlib.sha256(mapping).hexdigest(),
                   acquisition_start="2026-11-20", acquisition_end="2026-11-21",
                   flags=dict.fromkeys(target.FORBIDDEN_FLAGS, False))
    options.update(changes)
    return target.reconcile(source, mapping, **options)


class ReconciliationTests(unittest.TestCase):
    def test_matching_stays_aggregate_and_unscored(self):
        result = evaluate()
        self.assertEqual(result["counts"], {"export_rows": 1, "map_entries": 1,
                                             "matched": 1, "excluded": 0})
        self.assertEqual(result["exclusions"], {})
        self.assertFalse(result["invariants"]["metric_observation_authoritative"])
        self.assertTrue(result["invariants"]["external_actions_disabled"])
        serialized = json.dumps(result)
        for private in (URL, URN, "1234567890", "synthetic-column", "42"):
            self.assertNotIn(private, serialized)
        self.assertEqual(result, evaluate())

    def test_hash_and_schema_drift_stop_before_reconciliation(self):
        self.assertIn("SOURCE_HASH_DRIFT", evaluate(expected_source_sha256="0" * 64)["exclusions"])
        self.assertIn("MAP_HASH_DRIFT", evaluate(expected_map_sha256="0" * 64)["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(expected_schema_sha256="0" * 64)["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(workbook(header=["changed"] + HEADERS[1:]))["exclusions"])

    def test_missing_duplicate_conflict_and_malformed(self):
        self.assertIn("MISSING_IDENTITY", evaluate(mapping=map_bytes([]))["exclusions"])
        duplicate = evaluate(mapping=map_bytes([{"export_url": URL, "first_party_url": URL,
                                                  "entity_urn": URN}] * 2))
        self.assertIn("DUPLICATE_OR_CONFLICTING_MAP", duplicate["exclusions"])
        self.assertEqual(duplicate["counts"]["matched"], 0)
        conflicting = evaluate(mapping=map_bytes([{"export_url": URL, "first_party_url": URL,
                                                    "entity_urn": "urn:li:share:1234567890"}]))
        self.assertIn("MAP_IDENTITY_CONFLICT", conflicting["exclusions"])
        self.assertEqual(conflicting["counts"]["matched"], 0)
        malformed = evaluate(source=workbook(url="https://www.linkedin.com/feed/update/urn:li:activity:123"))
        self.assertIn("MALFORMED_EXPORT_URL", malformed["exclusions"])
        duplicate_keys = b'{"schema_version":"x","schema_version":"y","entries":[]}'
        self.assertIn("MAP_SCHEMA_DRIFT", evaluate(mapping=duplicate_keys)["exclusions"])

    def test_acquisition_is_not_observation_authority(self):
        valid = evaluate(acquisition_start="2020-01-01", acquisition_end="2026-11-21")
        self.assertTrue(valid["invariants"]["acquisition_interval_valid"])
        self.assertFalse(valid["invariants"]["metric_observation_authoritative"])
        invalid = evaluate(acquisition_start="2026-11-22", acquisition_end="2026-11-21")
        self.assertIn("ACQUISITION_INTERVAL_INVALID", invalid["exclusions"])
        self.assertEqual(invalid["counts"]["export_rows"], 0)

    def test_every_external_flag_blocks(self):
        for name in target.FORBIDDEN_FLAGS:
            with self.subTest(name=name):
                flags = dict.fromkeys(target.FORBIDDEN_FLAGS, False)
                flags[name] = True
                result = evaluate(flags=flags)
                self.assertIn("EXTERNAL_ACTION_FLAG", result["exclusions"])
                self.assertEqual(result["counts"]["matched"], 0)

    def test_exception_redaction_and_zero_io(self):
        source, mapping = workbook(), map_bytes()
        with patch.object(target, "_read_rows", side_effect=ValueError("private post copy")):
            result = evaluate(source, mapping)
        self.assertEqual(result["exclusions"], {"WORKBOOK_UNSUPPORTED": 1})
        self.assertNotIn("private post copy", json.dumps(result))
        with patch("socket.socket", side_effect=AssertionError("network")), \
             patch("sqlite3.connect", side_effect=AssertionError("database")), \
             patch.object(Path, "write_bytes", side_effect=AssertionError("write")), \
             patch.object(Path, "write_text", side_effect=AssertionError("write")):
            self.assertEqual(evaluate(source, mapping)["counts"]["matched"], 1)

    def test_cli_stdout_stderr_and_no_persisted_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source_path = root / "private-copy-and-metrics.xlsx"
            map_path = root / "private-identifiers.json"
            source_path.write_bytes(workbook())
            map_path.write_bytes(map_bytes())
            before = {path.name for path in root.iterdir()}
            args = ["--workbook", str(source_path), "--identity-map", str(map_path),
                    "--expected-source-sha256", hashlib.sha256(source_path.read_bytes()).hexdigest(),
                    "--expected-schema-sha256", SCHEMA_HASH,
                    "--expected-map-sha256", hashlib.sha256(map_path.read_bytes()).hexdigest(),
                    "--acquisition-start", "2026-11-20", "--acquisition-end", "2026-11-21"]
            stdout, stderr = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                self.assertEqual(target.main(args), 0)
            self.assertEqual(stderr.getvalue(), "")
            self.assertEqual(before, {path.name for path in root.iterdir()})
            self.assertNotIn(str(root), stdout.getvalue())
            self.assertNotIn(URL, stdout.getvalue())
            self.assertNotIn(URN, stdout.getvalue())
            with patch.object(Path, "read_bytes", side_effect=OSError("private credentials")), \
                 contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                self.assertEqual(target.main(args), 2)
            self.assertNotIn("credentials", stdout.getvalue() + stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
