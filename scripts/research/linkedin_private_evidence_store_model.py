"""Pure, invented-only Phase 5N-E private evidence-store contract model.

No adapter, command entry point, storage client, or production authority exists here.
All states remain Unscored. Callers must supply synthetic values only.
"""

from __future__ import annotations

from dataclasses import dataclass, replace


class ContractRejected(ValueError):
    """A redacted, fail-closed contract rejection."""

    def __init__(self, reason: str):
        super().__init__(reason)


@dataclass(frozen=True)
class Capabilities:
    source_encrypted: bool
    derivative_encrypted: bool
    metadata_encrypted: bool
    backup_encrypted: bool
    transport_encrypted: bool
    deny_by_default: bool
    private_only: bool
    append_only_audit: bool
    immutable_provenance: bool
    deletion_proof: bool
    restore_redeletion: bool


@dataclass(frozen=True)
class Authority:
    owner_authorized: bool
    source_policy_issued: bool
    privacy_approved: bool
    rights_approved: bool
    retention_approved: bool
    account_verified: bool
    purpose_approved: bool
    exclusions_reviewed: bool
    conflicting_decision: bool = False


@dataclass(frozen=True)
class Binding:
    fixture_id: str
    version: str
    sha256: str
    provenance: str
    observed_at: int
    owner: str
    account: str
    purpose: str
    exclusions: tuple[str, ...]
    privacy: str
    rights: str
    policy: str
    policy_expires_at: int
    delete_or_refresh_by: int
    parent_id: str | None = None
    parent_version: str | None = None
    parent_sha256: str | None = None


@dataclass(frozen=True)
class Evidence:
    binding: Binding
    kind: str  # source or derivative
    active: bool = True


@dataclass(frozen=True)
class AuditEvent:
    sequence: int
    action: str
    subject: str
    version: str
    at: int
    proof: str  # invented, non-secret verification label; never raw material


@dataclass(frozen=True)
class State:
    evidence: tuple[Evidence, ...] = ()
    audit: tuple[AuditEvent, ...] = ()
    run_artifacts: tuple[str, ...] = ()
    backup_pending: tuple[str, ...] = ()
    status: str = "Unscored"


_ROLES = {
    "owner": {"admit", "refresh", "delete", "restore"},
    "reviewer": {"inspect_metadata"},
    "isolated_service": {"derive", "cleanup"},
    "audit_verifier": {"inspect_audit", "verify_cleanup", "verify_deletion"},
}


def authorize(role: str, action: str, *, now: int, expires_at: int) -> None:
    """No client/public role, implicit grant, or untimed access."""
    if role not in _ROLES or action not in _ROLES[role] or now >= expires_at:
        raise ContractRejected("access denied")


def _event(state: State, action: str, binding: Binding, at: int, proof: str) -> tuple[AuditEvent, ...]:
    if not proof.startswith("synthetic-proof-") or len(proof) > 80 or any(
            char not in "abcdefghijklmnopqrstuvwxyz0123456789-" for char in proof):
        raise ContractRejected("verification proof absent")
    return state.audit + (AuditEvent(len(state.audit) + 1, action, binding.fixture_id,
                                     binding.version, at, proof),)


def _validate(binding: Binding, authority: Authority, caps: Capabilities, now: int) -> None:
    if not all(vars(caps).values()):
        raise ContractRejected("required private-store capability absent")
    if not all(value for key, value in vars(authority).items() if key != "conflicting_decision") or authority.conflicting_decision:
        raise ContractRejected("owning authority unresolved")
    if not binding.fixture_id.startswith("synthetic-") or not binding.version.startswith("synthetic-"):
        raise ContractRejected("synthetic identity required")
    if len(binding.sha256) != 64 or any(c not in "0123456789abcdef" for c in binding.sha256):
        raise ContractRejected("exact hash absent")
    if not all((binding.provenance, binding.owner, binding.account, binding.purpose,
                binding.exclusions, binding.privacy, binding.rights, binding.policy)):
        raise ContractRejected("exact provenance binding incomplete")
    labels = (binding.fixture_id, binding.version, binding.provenance, binding.owner,
              binding.account, binding.purpose, binding.privacy, binding.rights,
              binding.policy, *binding.exclusions)
    if any(not label.startswith("synthetic-") or len(label) > 80 or any(
            char not in "abcdefghijklmnopqrstuvwxyz0123456789-" for char in label)
           for label in labels):
        raise ContractRejected("synthetic labels required")
    if binding.observed_at > now or not (now < binding.policy_expires_at and now < binding.delete_or_refresh_by):
        raise ContractRejected("observation or authority expired")
    if binding.delete_or_refresh_by - now > 30 * 86400:
        raise ContractRejected("inactive governance ceiling exceeded")


def _active(state: State, fixture_id: str) -> Evidence:
    matches = [item for item in state.evidence if item.binding.fixture_id == fixture_id and item.active]
    if len(matches) != 1:
        raise ContractRejected("active evidence unavailable")
    return matches[0]


def admit(state: State, binding: Binding, authority: Authority, caps: Capabilities,
          *, role: str, now: int, access_expires_at: int) -> State:
    authorize(role, "admit", now=now, expires_at=access_expires_at)
    _validate(binding, authority, caps, now)
    if binding.parent_id or binding.parent_version or binding.parent_sha256:
        raise ContractRejected("source lineage must be empty")
    if any(item.binding.fixture_id == binding.fixture_id for item in state.evidence):
        raise ContractRejected("source identity already used")
    return replace(state, evidence=state.evidence + (Evidence(binding, "source"),),
                   audit=_event(state, "admit", binding, now, "synthetic-proof-admit"))


def derive(state: State, binding: Binding, authority: Authority, caps: Capabilities,
           *, role: str, now: int, access_expires_at: int) -> State:
    authorize(role, "derive", now=now, expires_at=access_expires_at)
    _validate(binding, authority, caps, now)
    parent = _active(state, binding.parent_id or "")
    if parent.kind != "source" or (binding.parent_version, binding.parent_sha256) != (
            parent.binding.version, parent.binding.sha256):
        raise ContractRejected("exact source lineage mismatch")
    if (binding.owner, binding.account, binding.purpose, binding.exclusions,
            binding.privacy, binding.rights, binding.policy) != (
            parent.binding.owner, parent.binding.account, parent.binding.purpose,
            parent.binding.exclusions, parent.binding.privacy, parent.binding.rights,
            parent.binding.policy):
        raise ContractRejected("derivative authority drift")
    if binding.policy_expires_at > parent.binding.policy_expires_at or binding.delete_or_refresh_by > parent.binding.delete_or_refresh_by:
        raise ContractRejected("derivative retention exceeds source")
    if any(item.binding.fixture_id == binding.fixture_id for item in state.evidence):
        raise ContractRejected("derivative identity already used")
    return replace(state, evidence=state.evidence + (Evidence(binding, "derivative"),),
                   audit=_event(state, "derive", binding, now, "synthetic-proof-derive"))


def invalidate(state: State, fixture_id: str, *, action: str, role: str,
               now: int, access_expires_at: int, proof: str) -> State:
    if action not in {"delete", "refresh", "supersede", "stale", "source_drift"}:
        raise ContractRejected("unsupported invalidation")
    authorize(role, "delete" if action == "delete" else "refresh", now=now,
              expires_at=access_expires_at)
    source = _active(state, fixture_id)
    if source.kind != "source":
        raise ContractRejected("source required")
    affected = {fixture_id}
    affected.update(item.binding.fixture_id for item in state.evidence
                    if item.binding.parent_id == fixture_id and item.active)
    audit = _event(state, action, source.binding, now, proof)
    return replace(state, evidence=tuple(replace(item, active=False)
                                         if item.binding.fixture_id in affected else item
                                         for item in state.evidence),
                   run_artifacts=tuple(item for item in state.run_artifacts if item not in affected),
                   backup_pending=tuple(sorted(set(state.backup_pending) | affected)),
                   audit=audit, status="Unscored")


def verify_deletion(state: State, fixture_id: str, *, proof: str, role: str,
                    now: int, access_expires_at: int) -> State:
    authorize(role, "verify_deletion", now=now, expires_at=access_expires_at)
    if fixture_id not in state.backup_pending:
        raise ContractRejected("deletion verification not pending")
    binding = next(item.binding for item in state.evidence if item.binding.fixture_id == fixture_id)
    return replace(state, backup_pending=tuple(item for item in state.backup_pending if item != fixture_id),
                   audit=_event(state, "deletion_verified", binding, now, proof))


def restore(state: State, fixture_id: str, *, role: str, now: int,
            access_expires_at: int, redeletion_proof: str) -> State:
    authorize(role, "restore", now=now, expires_at=access_expires_at)
    item = next((item for item in state.evidence if item.binding.fixture_id == fixture_id), None)
    if item is None or item.active:
        raise ContractRejected("restore target unavailable")
    root_id = item.binding.parent_id or fixture_id
    if not any(entry.kind == "source" and entry.binding.fixture_id == root_id and not entry.active
               for entry in state.evidence):
        raise ContractRejected("source lineage unavailable")
    lineage = {root_id}
    while True:
        descendants = {entry.binding.fixture_id for entry in state.evidence
                       if entry.binding.parent_id in lineage}
        if descendants <= lineage:
            break
        lineage.update(descendants)
    if fixture_id not in lineage or any(pending in lineage for pending in state.backup_pending):
        raise ContractRejected("backup deletion unverified")
    # Restore never reactivates evidence. The restored copy must be re-deleted.
    return replace(state, audit=_event(state, "restore_redeleted", item.binding, now, redeletion_proof))


def add_run_artifact(state: State, fixture_id: str, *, role: str,
                     now: int, access_expires_at: int) -> State:
    authorize(role, "derive", now=now, expires_at=access_expires_at)
    _active(state, fixture_id)
    return replace(state, run_artifacts=state.run_artifacts + (fixture_id,))


def cleanup(state: State, *, role: str, now: int, access_expires_at: int) -> State:
    authorize(role, "cleanup", now=now, expires_at=access_expires_at)
    return replace(state, run_artifacts=())


def verify_zero_artifacts(state: State, *, role: str, now: int, access_expires_at: int) -> bool:
    authorize(role, "verify_cleanup", now=now, expires_at=access_expires_at)
    if state.run_artifacts:
        raise ContractRejected("run artifacts remain")
    return True
