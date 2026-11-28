"""Synthetic regressions for the Phase 5N-F fail-closed selection gate."""

import ast
from dataclasses import replace
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parent))
from linkedin_private_store_selection import Candidate, GATES, evaluate, select


def complete() -> Candidate:
    return Candidate("synthetic-complete", *([True] * len(GATES)), 30)


class SelectionTests(unittest.TestCase):
    def test_each_security_authority_cost_and_lifecycle_gate_fails_closed(self):
        for gate in GATES:
            with self.subTest(gate=gate):
                result = evaluate(replace(complete(), **{gate: False}))
                self.assertEqual(result.status, "deferred")
                self.assertIn(gate, result.blockers)
                self.assertEqual(result.score_state, "Unscored")
                self.assertFalse(result.production_write_enabled)
                self.assertFalse(result.external_action_enabled)

    def test_deletion_lineage_backup_and_restore_are_independent_gates(self):
        for gate in ("complete_lineage_inventory", "independent_deletion_verifier",
                     "all_versions_and_copies_deletable", "backups_excluded_or_bounded",
                     "restore_redeletion_gate"):
            self.assertEqual(evaluate(replace(complete(), **{gate: False})).blockers, (gate,))

    def test_refresh_supersession_drift_and_rollback_remain_unscored(self):
        for gate in ("source_binding_current", "migration_and_rollback_defined"):
            result = evaluate(replace(complete(), **{gate: False}))
            self.assertEqual((result.status, result.score_state), ("deferred", "Unscored"))
        for days in (0, 31):
            result = evaluate(replace(complete(), max_delete_or_refresh_days=days))
            self.assertEqual(result.blockers, ("inactive 30-day ceiling",))

    def test_even_complete_synthetic_evidence_cannot_select_or_activate(self):
        result = select((complete(),))
        self.assertEqual(result.status, "owner_decision_required")
        self.assertIsNone(result.candidate)
        self.assertEqual(result.score_state, "Unscored")
        self.assertFalse(result.production_write_enabled or result.external_action_enabled)

    def test_zero_artifact_and_no_io_surface(self):
        self.assertEqual(select(()).blockers, ("candidate evidence absent",))
        path = Path(__file__).with_name("linkedin_private_store_selection.py")
        tree = ast.parse(path.read_text())
        imports = {node.module.split(".")[0] for node in ast.walk(tree)
                   if isinstance(node, ast.ImportFrom) and node.module}
        self.assertLessEqual(imports, {"dataclasses"})
        self.assertFalse({node.id for node in ast.walk(tree) if isinstance(node, ast.Name)} &
                         {"open", "print", "exec", "eval", "socket", "sqlite3", "requests",
                          "httpx", "subprocess", "os", "Path"})
        self.assertFalse(set(vars(select((complete(),)))) &
                         {"receipt", "packet", "store", "artifact", "notification"})


if __name__ == "__main__":
    unittest.main()
