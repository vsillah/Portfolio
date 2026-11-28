"""Synthetic security and isolation regressions for the Phase 5N-E model."""

import ast
import builtins
from dataclasses import replace
from pathlib import Path
import socket
import sqlite3
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent))
from linkedin_private_evidence_store_model import (
    Authority, Binding, Capabilities, ContractRejected, State, add_run_artifact,
    admit, authorize, cleanup, derive, invalidate, restore, verify_deletion,
    verify_zero_artifacts,
)


NOW = 1000000
CAPS = Capabilities(*([True] * 11))
AUTH = Authority(*([True] * 8))
HASH_A = "a" * 64
HASH_B = "b" * 64


def source(**changes):
    return replace(Binding(
        "synthetic-source-a", "synthetic-version-a", HASH_A,
        "synthetic-owner-export", NOW - 1, "synthetic-owner", "synthetic-account",
        "synthetic-review", ("synthetic-no-public-use",), "synthetic-private",
        "synthetic-owner-rights", "synthetic-unissued-test-policy", NOW + 86400,
        NOW + 86400), **changes)


def derivative(**changes):
    return replace(source(fixture_id="synthetic-derivative-a", version="synthetic-derivative-v1",
                          sha256=HASH_B, provenance="synthetic-derived", parent_id="synthetic-source-a",
                          parent_version="synthetic-version-a", parent_sha256=HASH_A), **changes)


def admitted():
    return admit(State(), source(), AUTH, CAPS, role="owner", now=NOW,
                 access_expires_at=NOW + 10)


class ContractTests(unittest.TestCase):
    def test_roles_are_deny_by_default_and_time_bound(self):
        for role, action in (("public", "inspect_metadata"), ("client", "inspect_metadata"),
                             ("reviewer", "derive"), ("isolated_service", "delete"),
                             ("audit_verifier", "admit")):
            with self.assertRaisesRegex(ContractRejected, "access denied"):
                authorize(role, action, now=NOW, expires_at=NOW + 1)
        with self.assertRaisesRegex(ContractRejected, "access denied"):
            authorize("reviewer", "inspect_metadata", now=NOW, expires_at=NOW)
        authorize("reviewer", "inspect_metadata", now=NOW, expires_at=NOW + 1)

    def test_all_capabilities_authorities_and_exact_bindings_required(self):
        for field in vars(CAPS):
            with self.subTest(field=field), self.assertRaises(ContractRejected):
                admit(State(), source(), AUTH, replace(CAPS, **{field: False}),
                      role="owner", now=NOW, access_expires_at=NOW + 10)
        for field in vars(AUTH):
            with self.subTest(field=field), self.assertRaises(ContractRejected):
                admit(State(), source(), replace(AUTH, **{field: field == "conflicting_decision"}), CAPS,
                      role="owner", now=NOW, access_expires_at=NOW + 10)
        for field, value in (("sha256", "bad"), ("account", ""), ("exclusions", ()),
                             ("provenance", "private/path"), ("owner", "person@example.invalid"),
                             ("policy_expires_at", NOW), ("observed_at", NOW + 1),
                             ("delete_or_refresh_by", NOW + 31 * 86400),
                             ("parent_id", "synthetic-parent")):
            with self.subTest(field=field), self.assertRaises(ContractRejected):
                admit(State(), source(**{field: value}), AUTH, CAPS,
                      role="owner", now=NOW, access_expires_at=NOW + 10)

    def test_source_derivative_separation_and_lineage(self):
        state = admitted()
        for changes in ({"parent_sha256": HASH_B}, {"account": "synthetic-other"},
                        {"delete_or_refresh_by": NOW + 2 * 86400}):
            with self.assertRaises(ContractRejected):
                derive(state, derivative(**changes), AUTH, CAPS, role="isolated_service",
                       now=NOW, access_expires_at=NOW + 10)
        state = derive(state, derivative(), AUTH, CAPS, role="isolated_service",
                       now=NOW, access_expires_at=NOW + 10)
        self.assertEqual(tuple(item.kind for item in state.evidence), ("source", "derivative"))
        self.assertEqual(tuple(event.sequence for event in state.audit), (1, 2))
        with self.assertRaises(ContractRejected):
            derive(state, derivative(), AUTH, CAPS, role="isolated_service",
                   now=NOW, access_expires_at=NOW + 10)

    def test_refresh_supersession_stale_drift_and_deletion_roll_back(self):
        for action in ("refresh", "supersede", "stale", "source_drift", "delete"):
            with self.subTest(action=action):
                state = derive(admitted(), derivative(), AUTH, CAPS, role="isolated_service",
                               now=NOW, access_expires_at=NOW + 10)
                state = add_run_artifact(state, "synthetic-derivative-a", role="isolated_service",
                                         now=NOW, access_expires_at=NOW + 10)
                state = invalidate(state, "synthetic-source-a", action=action, role="owner",
                                   now=NOW, access_expires_at=NOW + 10,
                                   proof="synthetic-proof-owner-direction")
                self.assertEqual(state.status, "Unscored")
                self.assertFalse(any(item.active for item in state.evidence))
                self.assertEqual(set(state.backup_pending), {"synthetic-source-a", "synthetic-derivative-a"})
                self.assertEqual(state.run_artifacts, ())
                self.assertEqual(len(state.audit), 3)
                with self.assertRaises(ContractRejected):
                    derive(state, derivative(fixture_id="synthetic-derivative-b"), AUTH, CAPS,
                           role="isolated_service", now=NOW, access_expires_at=NOW + 10)

    def test_backup_restore_requires_independent_redeletion_proof(self):
        state = invalidate(admitted(), "synthetic-source-a", action="delete", role="owner",
                           now=NOW, access_expires_at=NOW + 10,
                           proof="synthetic-proof-owner-direction")
        with self.assertRaisesRegex(ContractRejected, "backup deletion unverified"):
            restore(state, "synthetic-source-a", role="owner", now=NOW,
                    access_expires_at=NOW + 10, redeletion_proof="synthetic-proof-redeleted")
        with self.assertRaisesRegex(ContractRejected, "verification proof absent"):
            verify_deletion(state, "synthetic-source-a", proof="", role="audit_verifier",
                            now=NOW, access_expires_at=NOW + 10)
        with self.assertRaisesRegex(ContractRejected, "verification proof absent"):
            verify_deletion(state, "synthetic-source-a", proof="synthetic-proof-private/path",
                            role="audit_verifier", now=NOW, access_expires_at=NOW + 10)
        state = verify_deletion(state, "synthetic-source-a", proof="synthetic-proof-backup-erasure",
                                role="audit_verifier", now=NOW, access_expires_at=NOW + 10)
        with self.assertRaisesRegex(ContractRejected, "verification proof absent"):
            restore(state, "synthetic-source-a", role="owner", now=NOW,
                    access_expires_at=NOW + 10, redeletion_proof="")
        state = restore(state, "synthetic-source-a", role="owner", now=NOW,
                        access_expires_at=NOW + 10, redeletion_proof="synthetic-proof-redeleted")
        self.assertFalse(state.evidence[0].active)
        self.assertEqual(state.audit[-1].action, "restore_redeleted")

    def test_restore_requires_exact_lineage_wide_deletion_proofs(self):
        state = derive(admitted(), derivative(), AUTH, CAPS, role="isolated_service",
                       now=NOW, access_expires_at=NOW + 10)
        other_source = source(fixture_id="synthetic-source-b", version="synthetic-version-b",
                              sha256="c" * 64)
        state = admit(state, other_source, AUTH, CAPS, role="owner", now=NOW,
                      access_expires_at=NOW + 10)
        other_derivative = derivative(fixture_id="synthetic-derivative-b",
                                      parent_id="synthetic-source-b",
                                      parent_version="synthetic-version-b",
                                      parent_sha256="c" * 64)
        state = derive(state, other_derivative, AUTH, CAPS, role="isolated_service",
                       now=NOW, access_expires_at=NOW + 10)
        for fixture_id in ("synthetic-source-a", "synthetic-source-b"):
            state = invalidate(state, fixture_id, action="delete", role="owner",
                               now=NOW, access_expires_at=NOW + 10,
                               proof="synthetic-proof-owner-direction")
        state = verify_deletion(state, "synthetic-source-a", proof="synthetic-proof-source-a",
                                role="audit_verifier", now=NOW, access_expires_at=NOW + 10)
        audit_before = state.audit
        with self.assertRaisesRegex(ContractRejected, "backup deletion unverified"):
            restore(state, "synthetic-source-a", role="owner", now=NOW,
                    access_expires_at=NOW + 10, redeletion_proof="synthetic-proof-redeleted")
        self.assertEqual(state.audit, audit_before)
        state = verify_deletion(state, "synthetic-derivative-b", proof="synthetic-proof-other-lineage",
                                role="audit_verifier", now=NOW, access_expires_at=NOW + 10)
        with self.assertRaisesRegex(ContractRejected, "backup deletion unverified"):
            restore(state, "synthetic-source-a", role="owner", now=NOW,
                    access_expires_at=NOW + 10, redeletion_proof="synthetic-proof-redeleted")
        state = verify_deletion(state, "synthetic-derivative-a", proof="synthetic-proof-derivative-a",
                                role="audit_verifier", now=NOW, access_expires_at=NOW + 10)
        audit_before = state.audit
        state = restore(state, "synthetic-source-a", role="owner", now=NOW,
                        access_expires_at=NOW + 10, redeletion_proof="synthetic-proof-redeleted")
        self.assertEqual(state.audit[:-1], audit_before)
        self.assertEqual(state.audit[-1].action, "restore_redeleted")
        self.assertEqual(state.backup_pending, ("synthetic-source-b",))
        self.assertEqual(state.status, "Unscored")
        self.assertFalse(any(item.active for item in state.evidence))

    def test_independent_zero_artifact_cleanup_preserves_audit(self):
        state = add_run_artifact(admitted(), "synthetic-source-a", role="isolated_service",
                                 now=NOW, access_expires_at=NOW + 10)
        with self.assertRaisesRegex(ContractRejected, "run artifacts remain"):
            verify_zero_artifacts(state, role="audit_verifier", now=NOW,
                                  access_expires_at=NOW + 10)
        audit = state.audit
        state = cleanup(state, role="isolated_service", now=NOW,
                        access_expires_at=NOW + 10)
        self.assertTrue(verify_zero_artifacts(state, role="audit_verifier", now=NOW,
                                              access_expires_at=NOW + 10))
        self.assertEqual(state.audit, audit)

    def test_static_dynamic_isolation_and_no_action_outputs(self):
        path = Path(__file__).with_name("linkedin_private_evidence_store_model.py")
        tree = ast.parse(path.read_text())
        imports = {node.module.split(".")[0] for node in ast.walk(tree)
                   if isinstance(node, ast.ImportFrom) and node.module}
        imports |= {alias.name.split(".")[0] for node in ast.walk(tree)
                    if isinstance(node, ast.Import) for alias in node.names}
        self.assertLessEqual(imports, {"__future__", "dataclasses"})
        names = {node.id for node in ast.walk(tree) if isinstance(node, ast.Name)}
        self.assertFalse(names & {"open", "print", "exec", "eval", "socket", "sqlite3",
                                  "requests", "httpx", "subprocess", "os", "Path"})
        with patch.object(builtins, "open", side_effect=AssertionError("filesystem")), \
             patch.object(Path, "write_text", side_effect=AssertionError("filesystem")), \
             patch.object(Path, "write_bytes", side_effect=AssertionError("filesystem")), \
             patch.object(socket, "socket", side_effect=AssertionError("network/provider")), \
             patch.object(sqlite3, "connect", side_effect=AssertionError("database")):
            state = derive(admitted(), derivative(), AUTH, CAPS, role="isolated_service",
                           now=NOW, access_expires_at=NOW + 10)
            state = invalidate(state, "synthetic-source-a", action="delete", role="owner",
                               now=NOW, access_expires_at=NOW + 10,
                               proof="synthetic-proof-owner-direction")
        self.assertEqual(state.status, "Unscored")
        self.assertFalse(set(vars(state)) & {"score", "receipt", "packet_link", "calendar",
                                             "notification", "persistence", "enabled", "provider"})
        self.assertFalse(any("/" in str(value) or "@" in str(value)
                             for event in state.audit for value in vars(event).values()))


if __name__ == "__main__":
    unittest.main()
