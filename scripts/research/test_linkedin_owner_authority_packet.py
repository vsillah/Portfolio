"""Synthetic-only Phase 5N-H completeness and isolation regressions."""

import ast
import builtins
from dataclasses import replace
from decimal import Decimal
from pathlib import Path
import socket
import sqlite3
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
from linkedin_owner_authority_packet import (  # noqa: E402
    PacketProposal, ProposedAnswer, REQUIRED_DECISIONS, review,
)

NOW = 1_000_000
SOURCE = "synthetic-source-v1"
ACCOUNT = "synthetic-member-account-v1"


def fixture() -> PacketProposal:
    return PacketProposal(
        SOURCE, ACCOUNT,
        tuple(ProposedAnswer(key, f"synthetic-choice-{index}",
                             "invented-test-assertion", SOURCE, ACCOUNT,
                             NOW - 1, NOW + 100)
              for index, key in enumerate(REQUIRED_DECISIONS)),
        20, 10, 20, 3600, Decimal("5"),
    )


def held(proposal: PacketProposal, fragment: str) -> None:
    result = review(proposal, now=NOW)
    assert result.status == "deferred" and fragment in " | ".join(result.blockers)
    assert result.score_state == "Unscored"
    assert not result.actionable and result.selected_provider is None
    assert result.receipt is None
    assert not result.production_write_enabled and not result.external_action_enabled


class PacketTests(unittest.TestCase):
    def test_apparently_complete_packet_still_requires_real_owner_decision(self):
        result = review(fixture(), now=NOW)
        self.assertEqual(result.status, "owner_decision_required")
        self.assertEqual(result.blockers, ())
        self.assertEqual(result.score_state, "Unscored")
        self.assertFalse(result.actionable)
        self.assertIsNone(result.selected_provider)
        self.assertIsNone(result.receipt)
        self.assertFalse(result.production_write_enabled or result.external_action_enabled)

    def test_each_missing_decision_fails_closed(self):
        case = fixture()
        for key in REQUIRED_DECISIONS:
            with self.subTest(key=key):
                held(replace(case, answers=tuple(a for a in case.answers if a.key != key)),
                     f"missing decision: {key}")

    def test_duplicate_conflicting_unknown_and_inferred_answers_fail_closed(self):
        case = fixture()
        first = case.answers[0]
        held(replace(case, answers=case.answers + (first,)), "duplicate decision")
        held(replace(case, answers=case.answers +
                     (replace(first, value="synthetic-different"),)),
             "conflicting decision")
        held(replace(case, answers=case.answers +
                     (replace(first, key="unknown_key"),)), "unknown decision")
        held(replace(case, answers=(replace(first, evidence_kind="inferred"),)
                     + case.answers[1:]), "inferred or non-synthetic authority")

    def test_expiry_drift_and_broad_scope_fail_closed(self):
        case = fixture()
        first = case.answers[0]
        held(replace(case, answers=(replace(first, expires_at=NOW),)
                     + case.answers[1:]), "expired or future answer")
        held(replace(case, answers=(replace(first, source_binding="synthetic-other"),)
                     + case.answers[1:]), "source or account drift")
        for value in ("*", "synthetic-all-accounts", "synthetic-public",
                      "synthetic-unbounded", "synthetic-implicit"):
            with self.subTest(value=value):
                held(replace(case, answers=(replace(first, value=value),)
                             + case.answers[1:]), "overly broad or unbound")

    def test_intervals_cost_and_external_switch_fail_closed(self):
        case = fixture()
        for change in ({"retention_days": 31}, {"refresh_days": 21},
                       {"deletion_days": 0}, {"proof_freshness_seconds": 0},
                       {"proof_freshness_seconds": 86401},
                       {"max_cost_usd": Decimal("Infinity")},
                       {"max_cost_usd": Decimal("NaN")},
                       {"external_actions_disabled": False}):
            with self.subTest(change=change):
                result = review(replace(case, **change), now=NOW)
                self.assertEqual(result.status, "deferred")
                self.assertFalse(result.actionable or result.production_write_enabled
                                 or result.external_action_enabled)

    def test_model_has_no_io_or_selection_surface(self):
        path = Path(__file__).with_name("linkedin_owner_authority_packet.py")
        tree = ast.parse(path.read_text())
        imports = {node.module.split(".")[0] for node in ast.walk(tree)
                   if isinstance(node, ast.ImportFrom) and node.module}
        imports |= {alias.name.split(".")[0] for node in ast.walk(tree)
                    if isinstance(node, ast.Import) for alias in node.names}
        self.assertLessEqual(imports, {"dataclasses", "decimal"})
        names = {node.id for node in ast.walk(tree) if isinstance(node, ast.Name)}
        self.assertFalse(names & {"open", "print", "exec", "eval", "socket", "sqlite3",
                                  "requests", "httpx", "subprocess", "os", "Path"})
        with patch.object(builtins, "open", side_effect=AssertionError("filesystem")), \
             patch.object(socket, "socket", side_effect=AssertionError("network")), \
             patch.object(sqlite3, "connect", side_effect=AssertionError("database")):
            result = review(fixture(), now=NOW)
        self.assertEqual(result.status, "owner_decision_required")
        self.assertIsNone(result.receipt)
        self.assertIsNone(result.selected_provider)


if __name__ == "__main__":
    unittest.main()
