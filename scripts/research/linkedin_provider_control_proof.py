"""Phase 5N-I: deterministic, synthetic-only provider-control proof.

No adapter, I/O, credential, real source admission, or provider selection exists here.
A passing case is a review candidate and always remains Unscored.
"""

from dataclasses import dataclass
from decimal import Decimal

from linkedin_synthetic_provider_proof import COST_CATEGORIES, LINEAGE_KINDS

DAY = 86400
REGION = "us-east-1"
ROLES = (
    ("owner", "owner:vambah-sillah"),
    ("reviewer", "reviewer:portfolio-integration-captain"),
    ("service", "service:portfolio-linkedin-private-evidence"),
    ("audit", "verifier:portfolio-audit"),
    ("deletion", "verifier:portfolio-deletion"),
)
PLANES = ("object", "metadata", "audit", "log", "inventory", "backup")
FORBIDDEN_FLAGS = (
    "write", "scoring", "receipt", "linkage", "notification", "external_action",
)


@dataclass(frozen=True)
class Copy:
    identity: str
    kind: str
    parent: str | None
    version: str
    source_hash: str
    region: str
    present: bool
    deletion_proof: str
    restored_proof: str
    deletion_proof_at: int | None = None
    restored_proof_at: int | None = None
    backup_erased_at: int | None = None


@dataclass(frozen=True)
class Case:
    roles: tuple[tuple[str, str], ...]
    regions: tuple[tuple[str, str], ...]
    replication: bool
    cross_region_copy: bool
    failover: bool
    export_count: int
    raw_bytes: int
    total_bytes: int
    operations: int
    drill_count: int
    horizon_days: int
    cost_lines: tuple[tuple[str, Decimal], ...]
    non_recurring: bool
    cost_enforced: bool
    observation_at: int | None
    platform_rights_authority: bool
    old_hash: str
    new_hash: str
    old_lineage_invalidated_at: int | None
    refresh_at: int
    score_state: str
    expected: tuple[Copy, ...]
    deleted: tuple[Copy, ...]
    restored: tuple[Copy, ...]
    tombstones: tuple[str, ...]
    deletion_trigger_at: int
    deletion_directed_by: str
    deletion_verified_at: int | None
    restore_at: int
    restore_verified_at: int | None
    verifier: str
    cleanup_verifier: str
    mutable_artifacts: tuple[str, ...]
    cleanup_verified: tuple[str, ...]
    cleanup_verified_at: int | None
    audit_events: tuple[tuple[int, str, int, str], ...]
    flags: tuple[tuple[str, bool], ...]
    automatic_renewal: bool = False


@dataclass(frozen=True)
class Result:
    status: str
    blockers: tuple[str, ...]
    estimated_usd: Decimal | None
    score_state: str = "Unscored"
    selected_provider: None = None
    receipt: None = None
    actionable: bool = False


def _hash(value: str) -> bool:
    return len(value) == 64 and all(c in "0123456789abcdef" for c in value)


def _copies(copies: tuple[Copy, ...]) -> dict[str, Copy]:
    return {copy.identity: copy for copy in copies}


def evaluate(case: Case, *, now: int) -> Result:
    blockers: list[str] = []
    if case.roles != ROLES or len({actor for _, actor in case.roles}) != 5:
        blockers.append("exact distinct roles required")
    if (case.regions != tuple((plane, REGION) for plane in PLANES)
            or case.replication or case.cross_region_copy or case.failover):
        blockers.append("region or replication boundary drift")
    if not (case.export_count == 1 and 0 < case.raw_bytes <= 25_000_000
            and case.raw_bytes <= case.total_bytes <= 100_000_000
            and 0 < case.operations <= 50_000 and case.drill_count == 1
            and 0 < case.horizon_days <= 30 and not case.automatic_renewal):
        blockers.append("bounded workload or renewal violated")
    categories = [name for name, _ in case.cost_lines]
    total = None
    if (set(categories) != set(COST_CATEGORIES) | {"taxes_fees"}
            or len(categories) != len(set(categories))
            or any(not isinstance(amount, Decimal) or not amount.is_finite() or amount < 0
                   for _, amount in case.cost_lines)):
        blockers.append("all-in cost categories invalid")
    else:
        total = sum((amount for _, amount in case.cost_lines), Decimal(0))
        if total >= Decimal("9.99") or not case.non_recurring or not case.cost_enforced:
            blockers.append("hard non-recurring cost ceiling absent")
    if case.observation_at is None or case.observation_at > now or case.observation_at <= 0:
        blockers.append("exact export observation time absent")
    elif (case.refresh_at > case.observation_at + 30 * DAY
          or case.deletion_trigger_at > case.observation_at + 30 * DAY):
        blockers.append("30-day observation ceiling exceeded")
    if not case.platform_rights_authority:
        blockers.append("platform-rights authority absent")
    if (not _hash(case.old_hash) or not _hash(case.new_hash)
            or case.old_hash == case.new_hash
            or case.old_lineage_invalidated_at != case.refresh_at
            or case.score_state != "Unscored"):
        blockers.append("refresh hash, supersession, or immediate invalidation drift")
    expected = _copies(case.expected)
    deleted = _copies(case.deleted)
    restored = _copies(case.restored)
    identities = set(expected)
    if (not identities or len(expected) != len(case.expected)
            or {c.kind for c in case.expected} != set(LINEAGE_KINDS)
            or len(deleted) != len(case.deleted) or set(deleted) != identities
            or len(restored) != len(case.restored) or set(restored) != identities
            or len(case.tombstones) != len(identities)
            or set(case.tombstones) != identities):
        blockers.append("exact lineage and tombstone cardinality absent")
    roots = [c for c in case.expected if c.kind == "raw" and c.parent is None]
    if len(roots) != 1:
        blockers.append("exact raw root absent")
    root = roots[0].identity if len(roots) == 1 else None
    proof_references: list[str] = []
    for identity, original in expected.items():
        if (not identity.startswith("synthetic-") or not original.version.startswith("synthetic-")
                or original.source_hash != case.old_hash or original.region != REGION
                or (identity != root and original.parent != root)):
            blockers.append("lineage binding or hash drift")
        for observed, phase in ((deleted.get(identity), "deletion"),
                                (restored.get(identity), "restore")):
            if (observed is None or (observed.kind, observed.parent, observed.version,
                                     observed.source_hash, observed.region) !=
                    (original.kind, original.parent, original.version,
                     original.source_hash, original.region) or observed.present):
                blockers.append(f"{phase} copy ambiguity or hash drift")
                continue
            proof = observed.deletion_proof if phase == "deletion" else observed.restored_proof
            if not proof.startswith("synthetic-proof-"):
                blockers.append(f"{phase} proof absent")
            else:
                proof_references.append(proof)
            proof_at = (observed.deletion_proof_at if phase == "deletion"
                        else observed.restored_proof_at)
            start = case.deletion_trigger_at if phase == "deletion" else case.restore_at
            verified_at = (case.deletion_verified_at if phase == "deletion"
                           else case.restore_verified_at)
            if (proof_at is None or verified_at is None or proof_at < start
                    or proof_at > start + DAY or proof_at > verified_at or proof_at > now):
                blockers.append(f"{phase} per-copy proof time invalid")
            first_deletion = deleted.get(identity)
            if phase == "restore" and (first_deletion is None
                                        or proof == first_deletion.deletion_proof
                                        or observed.deletion_proof != first_deletion.deletion_proof
                                        or observed.deletion_proof_at != first_deletion.deletion_proof_at):
                blockers.append("fresh restore re-deletion proof absent")
            if original.kind == "backup":
                outer = case.deletion_trigger_at + 30 * DAY
                if (observed.backup_erased_at is None
                        or observed.backup_erased_at > outer
                        or (case.observation_at is not None
                            and observed.backup_erased_at > case.observation_at + 30 * DAY)):
                    blockers.append("backup outer erase ceiling conflict")
    if len(proof_references) != 2 * len(identities) or len(set(proof_references)) != len(proof_references):
        blockers.append("duplicate or incomplete per-copy proof references")
    if (case.deletion_verified_at is None or case.deletion_verified_at < case.deletion_trigger_at
            or case.deletion_verified_at > case.deletion_trigger_at + DAY
            or case.deletion_verified_at > now):
        blockers.append("24-hour active deletion proof absent or stale")
    if case.deletion_directed_by != ROLES[0][1]:
        blockers.append("owner deletion direction absent")
    if (case.deletion_trigger_at < case.refresh_at
            or case.deletion_verified_at is None
            or case.restore_at < case.deletion_verified_at):
        blockers.append("restore sequence invalid")
    if (case.restore_verified_at is None or case.restore_verified_at < case.restore_at
            or case.restore_verified_at > case.restore_at + DAY
            or case.restore_verified_at > now
            or now - case.restore_verified_at > DAY):
        blockers.append("fresh 24-hour restore verification absent")
    if (case.verifier != ROLES[4][1] or case.cleanup_verifier != ROLES[4][1]
            or case.verifier == ROLES[2][1]):
        blockers.append("independent deletion and cleanup verifier absent")
    if (len(set(case.mutable_artifacts)) != len(case.mutable_artifacts)
            or set(case.cleanup_verified) != set(case.mutable_artifacts)
            or len(case.cleanup_verified) != len(case.mutable_artifacts)
            or any(not artifact.startswith("synthetic-") for artifact in case.mutable_artifacts)):
        blockers.append("zero-artifact cleanup unverified")
    if (case.cleanup_verified_at is None or case.restore_verified_at is None
            or case.cleanup_verified_at < case.restore_verified_at
            or case.cleanup_verified_at > now):
        blockers.append("cleanup verification time invalid")
    audit_kinds = (
        "synthetic-admission", "synthetic-invalidation", "synthetic-deletion",
        "synthetic-restore-redeletion", "synthetic-cleanup",
    )
    audit_times = tuple(time for _, _, time, _ in case.audit_events)
    if (tuple(sequence for sequence, _, _, _ in case.audit_events)
            != tuple(range(1, len(case.audit_events) + 1))
            or tuple(kind for _, kind, _, _ in case.audit_events) != audit_kinds
            or audit_times != tuple(sorted(audit_times))
            or any(time > now or actor != ROLES[3][1]
                   for _, _, time, actor in case.audit_events)):
        blockers.append("minimum immutable audit lineage absent")
    elif (audit_times[0] > case.refresh_at
          or audit_times[1] != case.refresh_at
          or case.deletion_verified_at is None
          or not case.deletion_trigger_at <= audit_times[2] <= case.deletion_verified_at
          or case.restore_verified_at is None
          or not case.restore_at <= audit_times[3] <= case.restore_verified_at
          or audit_times[4] != case.cleanup_verified_at):
        blockers.append("audit event lifecycle time mismatch")
    flags = dict(case.flags)
    if (len(flags) != len(case.flags) or set(flags) != set(FORBIDDEN_FLAGS)
            or any(flags.values())):
        blockers.append("write or downstream action flag enabled")
    return Result("deferred" if blockers else "synthetic_proof_candidate",
                  tuple(dict.fromkeys(blockers)), total)
