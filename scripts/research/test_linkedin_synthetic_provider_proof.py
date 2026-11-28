"""Synthetic regressions for Phase 5N-G; no real evidence or provider access."""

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
from linkedin_synthetic_provider_proof import (
    ACTIONS, COST_CATEGORIES, DECISIONS, LINEAGE_KINDS, ROLES, Copy,
    CostCase, DrillCase, Grant, OwnerDecisionCandidate, Rate, evaluate,
)

NOW = 1_000_000
REGION = "synthetic-region-a"
ROOT = "synthetic-raw"


def fixture() -> DrillCase:
    copies = tuple(Copy("synthetic-" + kind.replace("_", "-"), kind,
                        None if kind == "raw" else ROOT, "synthetic-v1",
                        False, True, "synthetic-proof-deleted")
                   for kind in LINEAGE_KINDS)
    grants = tuple(Grant(role, "synthetic-actor-" + role.replace("_", "-"),
                         ROOT, "synthetic-review", NOW - 1, NOW + 10,
                         ACTIONS[role]) for role in ROLES)
    rates = tuple(Rate(category, Decimal("1"), "synthetic-unit",
                       Decimal("0.01"), "https://aws.amazon.com/s3/pricing/",
                       NOW - 1, NOW + 10, REGION,
                       "Synthetic input; URL establishes a cost dimension, not this rate")
                  for category in COST_CATEGORIES)
    return DrillCase(
        ROOT, "a" * 64, "synthetic-owner-export", NOW + 9, NOW + 10,
        copies, copies,
        tuple(replace(copy, proof="synthetic-proof-restored-deleted") for copy in copies),
        tuple(copy.identity for copy in copies), (),
        OwnerDecisionCandidate(tuple((name, "synthetic-owner-choice") for name in DECISIONS)),
        grants, CostCase(REGION, "synthetic-workload-1gb-30days", Decimal("1"), rates),
        True, True, "synthetic-actor-deletion-verifier",
        "synthetic-actor-deletion-verifier",
    )


def has(case, fragment):
    result = evaluate(case, now=NOW)
    assert fragment in " | ".join(result.blockers), result.blockers
    assert result.status == "deferred"
    assert result.score_state == "Unscored"
    assert not result.production_write_enabled and not result.external_action_enabled


class ProofTests(unittest.TestCase):
    def test_complete_fixture_is_only_a_synthetic_candidate(self):
        result = evaluate(fixture(), now=NOW)
        self.assertEqual(result.status, "synthetic_proof_candidate")
        self.assertEqual(result.estimated_usd, Decimal("0.11"))
        self.assertEqual(result.score_state, "Unscored")
        self.assertFalse(result.production_write_enabled or result.external_action_enabled)

    def test_owner_decision_privacy_and_rights_absence(self):
        case = fixture()
        for name in DECISIONS:
            with self.subTest(name=name):
                has(replace(case, owner_decisions=OwnerDecisionCandidate(tuple(
                    field for field in case.owner_decisions.fields if field[0] != name))),
                    "owner decision absent: " + name)
        has(replace(case, privacy_cleared=False), "privacy or rights unresolved")
        has(replace(case, rights_cleared=False), "privacy or rights unresolved")

    def test_role_separation_expiry_and_service_escalation(self):
        case = fixture()
        grants = list(case.grants)
        grants[1] = replace(grants[1], actor=grants[0].actor)
        has(replace(case, grants=tuple(grants)), "role actors must be separate")
        grants = list(case.grants)
        grants[1] = replace(grants[1], actions=ACTIONS["service"] | ACTIONS["owner"])
        has(replace(case, grants=tuple(grants)), "role escalation: service")
        grants = list(case.grants)
        grants[0] = replace(grants[0], expires_at=NOW)
        has(replace(case, grants=tuple(grants)), "grant expired or unbounded")
        has(replace(case, grants=case.grants[:-1]), "five distinct roles required")

    def test_cost_cap_overflow_region_drift_source_expiry_and_completeness(self):
        case = fixture()
        has(replace(case, cost=replace(case.cost, cap_usd=Decimal("0.10"))),
            "cost cap overflow")
        rates = list(case.cost.rates)
        rates[0] = replace(rates[0], region="synthetic-other-region")
        has(replace(case, cost=replace(case.cost, rates=tuple(rates))),
            "rate provenance or region drift")
        rates[0] = replace(rates[0], region=REGION, expires_on=NOW)
        has(replace(case, cost=replace(case.cost, rates=tuple(rates))),
            "rate source expired")
        has(replace(case, cost=replace(case.cost, rates=case.cost.rates[:-1])),
            "cost categories incomplete")
        has(replace(case, cost=replace(case.cost, cap_usd=Decimal("Infinity"))),
            "cost cap absent")
        has(replace(case, cost=replace(case.cost, cap_usd=Decimal("NaN"))),
            "cost cap absent")

    def test_lineage_completeness_versions_cache_index_replica_metadata_backup(self):
        case = fixture()
        for kind in LINEAGE_KINDS:
            with self.subTest(kind=kind):
                has(replace(case, expected=tuple(c for c in case.expected if c.kind != kind)),
                    "lineage")
        for kind in ("object_version", "cache", "index", "replica", "inventory", "metadata"):
            with self.subTest(kind=kind):
                observed = tuple(replace(c, present=True) if c.kind == kind else c
                                 for c in case.observed)
                has(replace(case, observed=observed), "deletion unverified")
        observed = tuple(replace(c, version="synthetic-v2") if c.kind == "object_version"
                         else c for c in case.observed)
        has(replace(case, observed=observed), "copy/version drift")

    def test_backup_conflict_and_restore_redeletion(self):
        case = fixture()
        observed = tuple(replace(c, retention_until=NOW + 11) if c.kind == "backup"
                         else c for c in case.observed)
        has(replace(case, observed=observed), "backup conflicts")
        restored = tuple(replace(c, present=True, deletion_verified=False)
                         if c.kind == "replica" else c for c in case.restored)
        has(replace(case, restored=restored), "restore re-deletion unverified")
        has(replace(case, tombstones=case.tombstones[:-1]), "tombstone inventory incomplete")

    def test_duplicate_tombstone_is_deferred(self):
        case = fixture()
        has(replace(case, tombstones=case.tombstones + (case.tombstones[0],)),
            "tombstone inventory incomplete")

    def test_reused_pre_restore_deletion_proof_is_deferred(self):
        case = fixture()
        restored = (replace(case.restored[0], proof=case.observed[0].proof),) + case.restored[1:]
        has(replace(case, restored=restored), "restore proof reused")

    def test_duplicate_restored_copy_is_deferred(self):
        case = fixture()
        has(replace(case, restored=case.restored + (case.restored[0],)),
            "restored lineage inventory incomplete")

    def test_rollback_and_independent_zero_artifact_cleanup(self):
        case = fixture()
        has(replace(case, run_artifacts=("synthetic-run-a",)),
            "disposable artifacts remain")
        has(replace(case, verifier_actor="synthetic-actor-service"),
            "independent verifier absent")
        has(replace(case, cleanup_verifier_actor="synthetic-actor-owner"),
            "independent verifier absent")
        has(replace(case, source_hash="bad"), "immutable synthetic provenance absent")
        has(replace(case, source_expires_at=NOW), "source expired")

    def test_model_has_no_io_or_action_surface(self):
        path = Path(__file__).with_name("linkedin_synthetic_provider_proof.py")
        tree = ast.parse(path.read_text())
        imports = {node.module.split(".")[0] for node in ast.walk(tree)
                   if isinstance(node, ast.ImportFrom) and node.module}
        imports |= {alias.name.split(".")[0] for node in ast.walk(tree)
                    if isinstance(node, ast.Import) for alias in node.names}
        self.assertLessEqual(imports, {"__future__", "dataclasses", "decimal"})
        names = {node.id for node in ast.walk(tree) if isinstance(node, ast.Name)}
        self.assertFalse(names & {"open", "print", "exec", "eval", "socket", "sqlite3",
                                  "requests", "httpx", "subprocess", "os", "Path"})
        with patch.object(builtins, "open", side_effect=AssertionError("filesystem")), \
             patch.object(socket, "socket", side_effect=AssertionError("network")), \
             patch.object(sqlite3, "connect", side_effect=AssertionError("database")):
            result = evaluate(fixture(), now=NOW)
        self.assertEqual(result.status, "synthetic_proof_candidate")
        self.assertFalse(set(vars(result)) & {"receipt", "packet", "provider", "store",
                                             "notification", "score"})


if __name__ == "__main__":
    unittest.main()
