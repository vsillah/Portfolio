"""Invented-only regression and side-effect checks for repeat diagnostics."""

import ast
import builtins
import json
import socket
import sqlite3
import sys
import unittest
from dataclasses import replace
from datetime import date, timedelta
from fractions import Fraction
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
from linkedin_repeat_observation_synthetic import (
    CandidateRules, Snapshot, SyntheticAuthority, SyntheticCohort,
    SyntheticObservation, SyntheticPost, UnpublishedTarget, diagnose,
)


T0 = date(2026, 11, 1)
TARGET = UnpublishedTarget("synthetic-signals-alignment-momentum-v1", "synthetic-three-beat-pattern")
RULES = CandidateRules(14, 15, 90, 3, Fraction(1, 2), 2, 3)
AUTHORITY = SyntheticAuthority(*([True] * 11))


def cohort(prefix="cal", values=None):
    values = values or ((6, 5, 4, 3, 2, 1),) * 3
    posts = tuple(SyntheticPost(f"synthetic-{prefix}-{i}", T0 - timedelta(days=30),
                                "synthetic-account", "image", "synthetic-topic",
                                "synthetic-promise", TARGET.structural_pattern) for i in range(6))
    snapshots = tuple(Snapshot(T0 + timedelta(days=7 * step), "synthetic-source-v1",
                               "synthetic-schema-v1", "synthetic-lifetime-rate-v1",
                               tuple(SyntheticObservation(post.fixture_id, 100, values[step][i],
                                                          post.account, post.format, post.topic,
                                                          post.promise, post.structural_pattern)
                                     for i, post in enumerate(posts)))
                      for step in range(3))
    return SyntheticCohort(posts, snapshots)


def run(cal=None, hold=None, **kwargs):
    return diagnose(cal or cohort(), hold or cohort("hold"), TARGET, RULES,
                    replace(AUTHORITY, **kwargs))


class RepeatDiagnosticsTests(unittest.TestCase):
    def assert_failed(self, result, fragment):
        self.assertEqual(result.status, "Unscored")
        self.assertIsNone(result.calibration)
        self.assertIsNone(result.holdout)
        self.assertTrue(any(fragment in reason for reason in result.reasons), result.reasons)

    def test_stable_rank_is_aggregate_unscored(self):
        result = run()
        self.assertEqual(result.status, "Unscored")
        self.assertEqual(result.calibration.cohort_size, 6)
        self.assertEqual(result.holdout.cohort_size, 6)
        self.assertTrue(result.target_pattern_bound)
        self.assertTrue(all(item.tau_b == 1 and item.reversals == 0 and
                            item.top_k_overlap == 3 and item.maximum_rank_displacement == 0
                            for item in result.calibration.intervals))
        self.assertNotIn("synthetic-cal-", json.dumps(result.__dict__, default=str))

    def test_one_and_multiple_reversals_and_holdout_distinction(self):
        single = cohort(values=((6, 5, 4, 3, 2, 1), (5, 6, 4, 3, 2, 1),
                                (5, 6, 4, 3, 2, 1)))
        result = run(cal=single)
        self.assertEqual(result.calibration.intervals[0].reversals, 1)
        self.assertEqual(result.calibration.intervals[0].maximum_rank_displacement, 1)
        self.assertEqual(result.calibration.intervals[0].median_rank_displacement, 0)
        self.assertEqual(result.holdout.intervals[0].reversals, 0)
        multiple = cohort("hold", ((6, 5, 4, 3, 2, 1), (1, 2, 3, 4, 5, 6),
                                   (1, 2, 3, 4, 5, 6)))
        self.assert_failed(run(hold=multiple), "holdout: candidate generalization failed")

    def test_ties_have_explicit_tau_b_and_rank_displacement(self):
        tied = cohort(values=((6, 5, 4, 3, 2, 1), (6, 6, 4, 3, 2, 1),
                              (6, 6, 4, 3, 2, 1)))
        result = run(cal=tied)
        self.assertEqual(result.calibration.intervals[0].ties, 1)
        self.assertGreater(result.calibration.intervals[0].tau_b, Fraction(9, 10))
        self.assertEqual(result.calibration.intervals[0].maximum_rank_displacement, Fraction(1, 2))

    def test_missing_and_drift_fail_closed(self):
        base = cohort()
        first = base.snapshots[0]
        observation = first.observations[0]
        cases = (
            (replace(base, posts=base.posts[:5]), "fewer than five"),
            (replace(base, snapshots=(first, base.snapshots[1],
                                      replace(base.snapshots[2], observations=base.snapshots[2].observations[:-1]))), "missing or removed"),
            (replace(base, snapshots=(replace(first, observations=(replace(observation, impressions=None),)
                                      + first.observations[1:]), *base.snapshots[1:])), "denominator"),
            (replace(base, snapshots=(replace(first, observations=(replace(observation, engagement_numerator=None),)
                                      + first.observations[1:]), *base.snapshots[1:])), "numerator"),
            (replace(base, snapshots=(first, replace(base.snapshots[1], metric_definition="synthetic-other"),
                                      base.snapshots[2])), "metric definition"),
            (replace(base, snapshots=(first, replace(base.snapshots[1], schema_version="synthetic-other"),
                                      base.snapshots[2])), "schema drift"),
            (replace(base, snapshots=(first, replace(base.snapshots[1], day=T0 + timedelta(days=8)),
                                      base.snapshots[2])), "cadence"),
            (replace(base, snapshots=(replace(first, observations=(replace(observation, account="synthetic-other"),)
                                      + first.observations[1:]), *base.snapshots[1:])), "account"),
            (replace(base, posts=(replace(base.posts[0], format="text"),) + base.posts[1:]), "format"),
            (replace(base, posts=(replace(base.posts[0], topic="synthetic-other"),) + base.posts[1:]), "topic"),
            (replace(base, posts=(replace(base.posts[0], promise="synthetic-other"),) + base.posts[1:]), "promise"),
            (replace(base, posts=(replace(base.posts[0], publication_day=T0 - timedelta(days=76)),)
                     + base.posts[1:]), "boundary exit"),
        )
        for changed, reason in cases:
            with self.subTest(reason=reason):
                self.assert_failed(run(cal=changed), reason)

    def test_overlap_target_identity_and_authority_fail_closed(self):
        self.assert_failed(run(hold=cohort()), "overlap")
        self.assert_failed(run(cal=replace(cohort(), posts=(replace(cohort().posts[0],
                             fixture_id=TARGET.content_version),) + cohort().posts[1:])), "target entered")
        for name in AUTHORITY.__dataclass_fields__:
            if name == "conflicting_policy_decisions":
                self.assert_failed(run(**{name: True}), "conflicting policy")
            else:
                self.assert_failed(run(**{name: False}), f"missing authority: {name}")

    def test_pure_module_and_zero_action_surface(self):
        path = Path(__file__).with_name("linkedin_repeat_observation_synthetic.py")
        tree = ast.parse(path.read_text())
        imports = {node.module.split(".")[0] for node in ast.walk(tree)
                   if isinstance(node, ast.ImportFrom) and node.module}
        self.assertEqual(imports, {"__future__", "dataclasses", "datetime", "fractions", "statistics"})
        forbidden = {"open", "print", "exec", "eval", "requests", "fetch", "connect",
                     "write", "send", "notify", "persist", "score", "receipt", "calendar"}
        calls = {node.func.id for node in ast.walk(tree)
                 if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)}
        self.assertFalse(calls & forbidden)
        with patch.object(builtins, "open", side_effect=AssertionError("filesystem")), \
             patch.object(Path, "write_text", side_effect=AssertionError("filesystem")), \
             patch.object(Path, "write_bytes", side_effect=AssertionError("filesystem")), \
             patch.object(socket, "socket", side_effect=AssertionError("network/provider")), \
             patch.object(sqlite3, "connect", side_effect=AssertionError("database")):
            result = run()
        self.assertEqual(result.status, "Unscored")
        self.assertEqual(set(result.__dataclass_fields__),
                         {"status", "reasons", "calibration", "holdout", "target_pattern_bound"})


if __name__ == "__main__":
    unittest.main()
