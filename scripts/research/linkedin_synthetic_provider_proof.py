"""Pure Phase 5N-G decision probe. Invented inputs only; no provider adapter or I/O.

Every result is a review candidate. This module cannot issue policy, select a
provider, persist evidence, activate scoring, or perform an external action.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal


DECISIONS = (
    "source", "account", "purpose", "provider_boundary", "privacy", "rights",
    "retention", "refresh", "deletion_deadline", "backup_handling",
    "regional_residency", "operational_identities",
)
ROLES = ("reviewer", "service", "owner", "audit_verifier", "deletion_verifier")
ACTIONS = {
    "reviewer": frozenset({"inspect_private_metadata"}),
    "service": frozenset({"derive_disposable", "cleanup_disposable"}),
    "owner": frozenset({"propose_admission", "direct_deletion", "review_restore"}),
    "audit_verifier": frozenset({"inspect_audit", "verify_provenance"}),
    "deletion_verifier": frozenset({"inspect_inventory", "verify_deletion", "verify_cleanup"}),
}
COST_CATEGORIES = (
    "storage", "versions", "operations", "retrieval", "transfer", "keys",
    "logs", "inventory", "backup", "verification_labor", "contingency",
)
LINEAGE_KINDS = (
    "raw", "derivative", "object_version", "cache", "index", "replica",
    "inventory", "metadata", "backup",
)


@dataclass(frozen=True)
class OwnerDecisionCandidate:
    fields: tuple[tuple[str, str], ...] = ()
    # These are proposed decisions, not an issued owner receipt.


@dataclass(frozen=True)
class Grant:
    role: str
    actor: str
    scope: str
    purpose: str
    issued_at: int
    expires_at: int
    actions: frozenset[str]


@dataclass(frozen=True)
class Rate:
    category: str
    quantity: Decimal
    unit: str
    usd_per_unit: Decimal
    source_url: str
    retrieved_on: int
    expires_on: int
    region: str
    limitation: str


@dataclass(frozen=True)
class CostCase:
    region: str
    workload: str
    cap_usd: Decimal
    rates: tuple[Rate, ...]


@dataclass(frozen=True)
class Copy:
    identity: str
    kind: str
    parent: str | None
    version: str
    present: bool
    deletion_verified: bool
    proof: str
    retention_until: int = 0


@dataclass(frozen=True)
class DrillCase:
    root: str
    source_hash: str
    provenance: str
    source_expires_at: int
    deadline: int
    expected: tuple[Copy, ...]
    observed: tuple[Copy, ...]
    restored: tuple[Copy, ...]
    tombstones: tuple[str, ...]
    run_artifacts: tuple[str, ...]
    owner_decisions: OwnerDecisionCandidate
    grants: tuple[Grant, ...]
    cost: CostCase
    privacy_cleared: bool
    rights_cleared: bool
    verifier_actor: str
    cleanup_verifier_actor: str


@dataclass(frozen=True)
class ReviewCandidate:
    status: str
    blockers: tuple[str, ...]
    estimated_usd: Decimal | None
    score_state: str = "Unscored"
    production_write_enabled: bool = False
    external_action_enabled: bool = False


def _synthetic(value: str) -> bool:
    return value.startswith("synthetic-") and len(value) <= 100 and all(
        c in "abcdefghijklmnopqrstuvwxyz0123456789-" for c in value
    )


def check_decisions(candidate: OwnerDecisionCandidate) -> tuple[str, ...]:
    fields = dict(candidate.fields)
    if len(fields) != len(candidate.fields):
        return ("duplicate owner decision",)
    return tuple(f"owner decision absent: {name}" for name in DECISIONS
                 if not _synthetic(fields.get(name, ""))) + tuple(
        f"unknown owner decision: {name}" for name in fields if name not in DECISIONS
    )


def check_grants(grants: tuple[Grant, ...], now: int, deadline: int) -> tuple[str, ...]:
    blockers = []
    if {grant.role for grant in grants} != set(ROLES) or len(grants) != len(ROLES):
        blockers.append("five distinct roles required")
    actors = [grant.actor for grant in grants]
    if len(set(actors)) != len(actors):
        blockers.append("role actors must be separate")
    for grant in grants:
        if (grant.role not in ACTIONS or grant.actions != ACTIONS[grant.role]
                or grant.role == "service" and any(
                    action in grant.actions for action in ACTIONS["owner"] |
                    ACTIONS["audit_verifier"] | ACTIONS["deletion_verifier"]
                )):
            blockers.append(f"role escalation: {grant.role}")
        if not all(_synthetic(value) for value in
                   (grant.actor, grant.scope, grant.purpose)):
            blockers.append(f"grant binding absent: {grant.role}")
        if not (grant.issued_at <= now < grant.expires_at <= deadline):
            blockers.append(f"grant expired or unbounded: {grant.role}")
    return tuple(blockers)


def check_cost(cost: CostCase, now: int) -> tuple[Decimal | None, tuple[str, ...]]:
    blockers = []
    if not _synthetic(cost.workload) or not _synthetic(cost.region):
        blockers.append("workload or region unbound")
    if not cost.cap_usd.is_finite() or cost.cap_usd <= 0:
        blockers.append("cost cap absent")
    if len(cost.rates) != len(COST_CATEGORIES) or {r.category for r in cost.rates} != set(COST_CATEGORIES):
        blockers.append("cost categories incomplete or duplicated")
    total = Decimal("0")
    for rate in cost.rates:
        if (rate.region != cost.region or not rate.unit or
                not rate.source_url.startswith("https://") or not rate.limitation):
            blockers.append(f"rate provenance or region drift: {rate.category}")
        if not (rate.retrieved_on <= now < rate.expires_on):
            blockers.append(f"rate source expired: {rate.category}")
        if any(not value.is_finite() or value < 0 for value in
               (rate.quantity, rate.usd_per_unit)):
            blockers.append(f"rate or quantity invalid: {rate.category}")
        else:
            total += rate.quantity * rate.usd_per_unit
    if cost.cap_usd.is_finite() and total > cost.cap_usd:
        blockers.append("cost cap overflow")
    return (total if not blockers else None), tuple(blockers)


def _lineage(copies: tuple[Copy, ...], root: str) -> tuple[str, ...]:
    blockers = []
    by_id = {copy.identity: copy for copy in copies}
    if len(by_id) != len(copies):
        blockers.append("duplicate copy identity")
    if set(LINEAGE_KINDS) - {copy.kind for copy in copies}:
        blockers.append("lineage kinds incomplete")
    if root not in by_id or by_id[root].kind != "raw" or by_id[root].parent is not None:
        blockers.append("raw root absent")
    for copy in copies:
        if (not _synthetic(copy.identity) or not _synthetic(copy.version)
                or copy.kind not in LINEAGE_KINDS or not _synthetic(copy.proof)):
            blockers.append(f"copy binding incomplete: {copy.identity}")
        if copy.identity != root:
            ancestors = set()
            parent = copy.parent
            while parent != root:
                if parent is None or parent not in by_id or parent in ancestors:
                    blockers.append(f"orphan or cyclic lineage: {copy.identity}")
                    break
                ancestors.add(parent)
                parent = by_id[parent].parent
    return tuple(blockers)


def check_deletion(case: DrillCase) -> tuple[str, ...]:
    blockers = list(_lineage(case.expected, case.root))
    expected = {copy.identity: copy for copy in case.expected}
    observed = {copy.identity: copy for copy in case.observed}
    if set(expected) != set(observed) or len(observed) != len(case.observed):
        blockers.append("lineage inventory mismatch")
    for identity, copy in expected.items():
        actual = observed.get(identity)
        if actual is None:
            continue
        if (actual.kind, actual.parent, actual.version) != (copy.kind, copy.parent, copy.version):
            blockers.append(f"copy/version drift: {identity}")
        if actual.present or not actual.deletion_verified or not _synthetic(actual.proof):
            blockers.append(f"deletion unverified: {identity}")
        if actual.kind == "backup" and actual.retention_until > case.deadline:
            blockers.append("backup conflicts with deletion deadline")
    if (len(case.tombstones) != len(expected) or
            set(case.tombstones) != set(expected)):
        blockers.append("tombstone inventory incomplete")
    return tuple(blockers)


def check_restore(case: DrillCase) -> tuple[str, ...]:
    blockers = []
    expected = {copy.identity: copy for copy in case.expected}
    deleted = {copy.identity: copy for copy in case.observed}
    if (len(case.restored) != len(expected) or
            {copy.identity for copy in case.restored} != set(expected)):
        blockers.append("restored lineage inventory incomplete")
    for copy in case.restored:
        original = expected.get(copy.identity)
        if original is None or (copy.kind, copy.parent, copy.version) != (
                original.kind, original.parent, original.version):
            blockers.append(f"restored copy drift: {copy.identity}")
        if (copy.identity not in case.tombstones or copy.present or
                not copy.deletion_verified or not _synthetic(copy.proof)):
            blockers.append(f"restore re-deletion unverified: {copy.identity}")
        original_deletion = deleted.get(copy.identity)
        if original_deletion is None or copy.proof == original_deletion.proof:
            blockers.append(f"restore proof reused: {copy.identity}")
    return tuple(blockers)


def evaluate(case: DrillCase, *, now: int) -> ReviewCandidate:
    blockers = []
    if not (_synthetic(case.root) and len(case.source_hash) == 64 and
            all(c in "0123456789abcdef" for c in case.source_hash) and
            _synthetic(case.provenance)):
        blockers.append("immutable synthetic provenance absent")
    if not now < case.source_expires_at <= case.deadline:
        blockers.append("source expired or exceeds deletion deadline")
    blockers.extend(check_decisions(case.owner_decisions))
    blockers.extend(check_grants(case.grants, now, case.deadline))
    total, cost_blockers = check_cost(case.cost, now)
    blockers.extend(cost_blockers)
    if not case.privacy_cleared or not case.rights_cleared:
        blockers.append("privacy or rights unresolved")
    blockers.extend(check_deletion(case))
    blockers.extend(check_restore(case))
    if case.run_artifacts:
        blockers.append("disposable artifacts remain")
    actors = {grant.role: grant.actor for grant in case.grants}
    if (case.verifier_actor != actors.get("deletion_verifier") or
            case.cleanup_verifier_actor != actors.get("deletion_verifier") or
            case.verifier_actor in {actors.get("service"), actors.get("owner")}):
        blockers.append("independent verifier absent")
    return ReviewCandidate("deferred" if blockers else "synthetic_proof_candidate",
                           tuple(dict.fromkeys(blockers)), total)
