"""Invented-only Phase 5N-I regression cases."""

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
from linkedin_provider_control_proof import (  # noqa: E402
    COST_CATEGORIES, DAY, FORBIDDEN_FLAGS, LINEAGE_KINDS, PLANES, REGION,
    ROLES, Case, Copy, evaluate,
)

NOW = 2_000_000
OLD = "a" * 64
NEW = "b" * 64
ROOT = "synthetic-raw"


def fixture():
    originals = tuple(Copy("synthetic-" + kind.replace("_", "-"), kind,
                           None if kind == "raw" else ROOT, "synthetic-v1",
                           OLD, REGION, True, "", "") for kind in LINEAGE_KINDS)
    deleted = tuple(replace(c, present=False, deletion_proof="synthetic-proof-first-" + c.kind,
                            deletion_proof_at=NOW - 85,
                            backup_erased_at=NOW - 10 if c.kind == "backup" else None)
                    for c in originals)
    restored = tuple(replace(c, restored_proof="synthetic-proof-second-" + c.kind,
                             restored_proof_at=NOW - 45)
                     for c in deleted)
    return Case(
        ROLES, tuple((p, REGION) for p in PLANES), False, False, False,
        1, 25_000_000, 100_000_000, 50_000, 1, 30,
        tuple((name, Decimal("0.50")) for name in COST_CATEGORIES)
        + (("taxes_fees", Decimal("0.50")),), True, True,
        NOW - 20 * DAY, True, OLD, NEW, NOW - 100, NOW - 100, "Unscored",
        originals, deleted, restored, tuple(c.identity for c in originals),
        NOW - 90, ROLES[0][1], NOW - 80, NOW - 50, NOW - 40,
        ROLES[4][1], ROLES[4][1], ("synthetic-cache-run", "synthetic-index-run"),
        ("synthetic-cache-run", "synthetic-index-run"), NOW - 39,
        ((1, "synthetic-admission", NOW - 101, ROLES[3][1]),
         (2, "synthetic-invalidation", NOW - 100, ROLES[3][1]),
         (3, "synthetic-deletion", NOW - 80, ROLES[3][1]),
         (4, "synthetic-restore-redeletion", NOW - 40, ROLES[3][1]),
         (5, "synthetic-cleanup", NOW - 39, ROLES[3][1])),
        tuple((name, False) for name in FORBIDDEN_FLAGS),
    )


def blocked(case, fragment):
    result = evaluate(case, now=NOW)
    assert result.status == "deferred" and result.score_state == "Unscored"
    assert fragment in " | ".join(result.blockers), result.blockers
    assert result.selected_provider is None and result.receipt is None and not result.actionable


def replace_event_time(event, time):
    sequence, kind, _, actor = event
    return sequence, kind, time, actor


class ProviderControlProofTests(unittest.TestCase):
    def test_complete_case_remains_review_only(self):
        result = evaluate(fixture(), now=NOW)
        self.assertEqual(result.status, "synthetic_proof_candidate", result.blockers)
        self.assertEqual(result.estimated_usd, Decimal("6.00"))
        self.assertEqual(result.score_state, "Unscored")
        self.assertIsNone(result.selected_provider)

    def test_roles_regions_and_workload(self):
        case = fixture()
        blocked(replace(case, roles=case.roles[:-1] + (("deletion", ROLES[2][1]),)), "roles")
        blocked(replace(case, regions=case.regions[:-1] + (("backup", "us-west-2"),)), "region")
        for field in ("replication", "cross_region_copy", "failover", "automatic_renewal"):
            blocked(replace(case, **{field: True}), "region" if field != "automatic_renewal" else "renewal")
        for field, value in (("export_count", 2), ("raw_bytes", 25_000_001),
                             ("total_bytes", 100_000_001), ("operations", 50_001),
                             ("drill_count", 2), ("horizon_days", 31)):
            blocked(replace(case, **{field: value}), "bounded workload")

    def test_cost_rights_time_and_refresh(self):
        case = fixture()
        blocked(replace(case, cost_lines=case.cost_lines[:-1]), "cost categories")
        expensive = case.cost_lines[:-1] + (("taxes_fees", Decimal("4.50")),)
        blocked(replace(case, cost_lines=expensive), "cost ceiling")
        blocked(replace(case, non_recurring=False), "cost ceiling")
        blocked(replace(case, cost_enforced=False), "cost ceiling")
        blocked(replace(case, observation_at=None), "observation time")
        blocked(replace(case, platform_rights_authority=False), "platform-rights")
        blocked(replace(case, new_hash=OLD), "refresh hash")
        blocked(replace(case, old_lineage_invalidated_at=case.refresh_at + 1), "invalidation")
        blocked(replace(case, score_state="Scored"), "invalidation")

    def test_exact_deletion_restore_and_cleanup(self):
        case = fixture()
        blocked(replace(case, deleted=case.deleted[:-1]), "cardinality")
        blocked(replace(case, restored=case.restored + (case.restored[0],)), "cardinality")
        blocked(replace(case, tombstones=case.tombstones + (case.tombstones[0],)), "cardinality")
        blocked(replace(case, deleted=(replace(case.deleted[0], present=True),) + case.deleted[1:]), "ambiguity")
        blocked(replace(case, restored=(replace(case.restored[0], source_hash=NEW),) + case.restored[1:]), "hash drift")
        blocked(replace(case, restored=(replace(case.restored[0], restored_proof=case.deleted[0].deletion_proof),) + case.restored[1:]), "fresh restore")
        blocked(replace(case, deletion_verified_at=case.deletion_trigger_at + DAY + 1), "24-hour active")
        blocked(replace(case, deletion_directed_by=ROLES[2][1]), "owner deletion")
        blocked(replace(case, restore_verified_at=case.restore_at + DAY + 1), "24-hour restore")
        blocked(replace(case, restore_verified_at=NOW - DAY - 1), "24-hour restore")
        backup = tuple(replace(c, backup_erased_at=case.deletion_trigger_at + 30 * DAY + 1)
                       if c.kind == "backup" else c for c in case.deleted)
        blocked(replace(case, deleted=backup), "backup outer")
        blocked(replace(case, cleanup_verified=case.cleanup_verified[:-1]), "zero-artifact")
        blocked(replace(case, cleanup_verifier=ROLES[2][1]), "independent")
        blocked(replace(case, audit_events=()), "audit")

    def test_every_action_switch_fails(self):
        case = fixture()
        for name in FORBIDDEN_FLAGS:
            with self.subTest(name=name):
                flags = tuple((key, key == name) for key in FORBIDDEN_FLAGS)
                blocked(replace(case, flags=flags), "downstream action")

    def test_each_copy_has_fresh_bounded_unique_proof(self):
        case = fixture()
        for phase, field, start, end in (
                ("deleted", "deletion_proof_at", case.deletion_trigger_at,
                 case.deletion_trigger_at + DAY),
                ("restored", "restored_proof_at", case.restore_at,
                 case.restore_at + DAY)):
            copies = getattr(case, phase)
            for timestamp in (None, start - 1, end + 1):
                with self.subTest(phase=phase, timestamp=timestamp):
                    changed = (replace(copies[0], **{field: timestamp}),) + copies[1:]
                    blocked(replace(case, **{phase: changed}), "per-copy proof time")
        duplicate_first = (replace(case.deleted[1],
                                   deletion_proof=case.deleted[0].deletion_proof),)
        blocked(replace(case, deleted=case.deleted[:1] + duplicate_first + case.deleted[2:]),
                "duplicate or incomplete")
        duplicate_phase = (replace(case.restored[0],
                                   restored_proof=case.deleted[1].deletion_proof),)
        blocked(replace(case, restored=duplicate_phase + case.restored[1:]),
                "duplicate or incomplete")

    def test_lifecycle_and_audit_times_are_bound(self):
        case = fixture()
        blocked(replace(case, deletion_trigger_at=case.refresh_at - 1), "restore sequence")
        blocked(replace(case, cleanup_verified_at=case.restore_verified_at - 1),
                "cleanup verification time")
        blocked(replace(case, cleanup_verified_at=NOW + 1), "cleanup verification time")
        events = list(case.audit_events)
        for index, time in ((0, case.refresh_at + 1),
                            (1, case.refresh_at + 1),
                            (2, case.deletion_trigger_at - 1),
                            (3, case.restore_at - 1),
                            (4, case.cleanup_verified_at - 1)):
            with self.subTest(event=index):
                changed = events.copy()
                changed[index] = replace_event_time(changed[index], time)
                blocked(replace(case, audit_events=tuple(changed)), "audit")
        reordered = list(case.audit_events)
        reordered[2], reordered[3] = reordered[3], reordered[2]
        blocked(replace(case, audit_events=tuple(reordered)), "audit")

    def test_pure_standard_library_and_no_io(self):
        path = Path(__file__).with_name("linkedin_provider_control_proof.py")
        tree = ast.parse(path.read_text())
        imports = {node.module.split(".")[0] for node in ast.walk(tree)
                   if isinstance(node, ast.ImportFrom) and node.module}
        self.assertEqual(imports, {"dataclasses", "decimal", "linkedin_synthetic_provider_proof"})
        names = {node.id for node in ast.walk(tree) if isinstance(node, ast.Name)}
        self.assertFalse(names & {"open", "print", "exec", "socket", "sqlite3", "requests",
                                  "httpx", "subprocess", "os", "Path"})
        with patch.object(builtins, "open", side_effect=AssertionError("filesystem")), \
             patch.object(socket, "socket", side_effect=AssertionError("network")), \
             patch.object(sqlite3, "connect", side_effect=AssertionError("database")):
            self.assertEqual(evaluate(fixture(), now=NOW).status, "synthetic_proof_candidate")


if __name__ == "__main__":
    unittest.main()
