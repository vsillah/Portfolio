"""Regression and isolation checks for invented, in-memory Phase 5N-D replay."""

import ast
import builtins
import json
import socket
import sqlite3
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
from linkedin_repeat_shadow_replay import canonical_bytes, replay


UNSUPPORTED = {
    "age-band exit", "immature row", "missing impressions", "missing numerator",
    "removed post", "duplicate observation", "unknown observation", "account drift",
    "identity drift", "format drift", "topic drift", "promise drift", "pattern drift",
    "schema drift", "source drift", "metric-definition drift", "changed cadence",
    "calibration-holdout overlap", "authority absent", "conflicting decisions",
    "target entered cohort", "unpublished historical post",
}


class ShadowReplayTests(unittest.TestCase):
    def test_all_scenarios_replay_twice_with_identical_aggregate_bytes(self):
        first, second = canonical_bytes(), canonical_bytes()
        self.assertEqual(first, second)
        rows = json.loads(first)
        self.assertEqual(len(rows), 30)
        self.assertEqual(len({row["scenario"] for row in rows}), 30)
        self.assertTrue(all(row["status"] == "Unscored" for row in rows))
        self.assertEqual(sum(row["outcome_class"] == "unresolved_fail_closed" for row in rows), 24)
        for row in rows:
            if row["scenario"] in UNSUPPORTED:
                self.assertEqual(row["outcome_class"], "unresolved_fail_closed")
                self.assertIsNone(row["calibration"])
                self.assertIsNone(row["holdout"])
        self.assertEqual(len(UNSUPPORTED), 22)

    def test_separate_holdout_rank_results_and_candidate_disagreements(self):
        rows = {row["scenario"]: row for row in replay()}
        stable = rows["stable ranks"]
        self.assertEqual(len(stable["calibration"]), 3)
        self.assertEqual(len(stable["holdout"]), 3)
        self.assertEqual([item["reversals"] for item in stable["calibration"]], [0, 0, 0])
        one = rows["one inversion"]
        self.assertEqual(one["calibration"][0]["reversals"], 1)
        self.assertEqual(one["holdout"][0]["reversals"], 0)
        self.assertEqual(one["calibration"][0]["maximum_rank_displacement"], "1")
        self.assertEqual(one["calibration"][0]["median_rank_displacement"], "0")
        self.assertGreater(rows["multiple inversions in holdout"]["holdout"][0]["reversals"], 1)
        self.assertEqual(rows["ties"]["calibration"][0]["ties"], 1)
        self.assertEqual(rows["top-k movement and displacement"]["calibration"][0]["top_k_overlap"], 2)
        self.assertEqual(rows["strict candidate threshold"]["outcome_class"], "unresolved_fail_closed")
        self.assertEqual(rows["alternate candidate threshold"]["outcome_class"], "synthetic_candidate_pass")
        self.assertIn("holdout: candidate generalization failed",
                      rows["holdout threshold disagreement"]["reasons"])

    def test_report_redacts_fixture_identity_raw_rows_and_source_like_paths(self):
        report = canonical_bytes().decode("ascii")
        for secret in (
            "synthetic-cal-0", "synthetic-hold-0", "synthetic-unknown",
            "synthetic-signals-alignment-momentum-v1", "synthetic-three-beat-pattern",
            "synthetic-source-v1", "synthetic-schema-v1", "synthetic-lifetime-rate-v1",
            "publication_day", "impressions", "engagement_numerator", "fixture_id",
            "/Users/", "file://", "https://", "source_path", "raw_rows",
        ):
            # A redacted reason may name the missing denominator, never its raw field/value.
            if secret == "impressions":
                self.assertNotIn('"impressions"', report)
            else:
                self.assertNotIn(secret, report)
        self.assertEqual(set(json.loads(report)[0]), {
            "scenario", "status", "outcome_class", "reasons", "calibration", "holdout",
            "target_pattern_bound",
        })

    def test_pure_import_graph_and_no_io_or_action_surface(self):
        directory = Path(__file__).parent
        allowed = {"__future__", "dataclasses", "datetime", "fractions", "statistics", "json",
                   "linkedin_repeat_observation_synthetic"}
        for name in ("linkedin_repeat_shadow_replay.py", "linkedin_repeat_observation_synthetic.py"):
            tree = ast.parse((directory / name).read_text())
            imports = {node.module.split(".")[0] for node in ast.walk(tree)
                       if isinstance(node, ast.ImportFrom) and node.module}
            imports |= {alias.name.split(".")[0] for node in ast.walk(tree)
                        if isinstance(node, ast.Import) for alias in node.names}
            self.assertFalse(imports - allowed, (name, imports - allowed))
            calls = {node.func.id for node in ast.walk(tree)
                     if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)}
            self.assertFalse(calls & {"open", "print", "exec", "eval", "connect", "write",
                                      "send", "notify", "persist", "receipt", "calendar"})
        with patch.object(builtins, "open", side_effect=AssertionError("filesystem")), \
             patch.object(Path, "write_text", side_effect=AssertionError("filesystem")), \
             patch.object(Path, "write_bytes", side_effect=AssertionError("filesystem")), \
             patch.object(socket, "socket", side_effect=AssertionError("network/provider")), \
             patch.object(sqlite3, "connect", side_effect=AssertionError("database")):
            rows = replay()
            self.assertEqual(canonical_bytes(), canonical_bytes())
        self.assertTrue(rows)
        self.assertFalse(any(key in rows[0] for key in (
            "score", "receipt", "packet_link", "calendar", "notification", "persisted",
            "execute", "enabled", "policy_approved")))


if __name__ == "__main__":
    unittest.main()
