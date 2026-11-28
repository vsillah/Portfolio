"""Synthetic-only Phase 5N-F store-selection gate; no provider adapter or I/O."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Candidate:
    name: str
    encryption_at_rest: bool
    encryption_in_transit: bool
    separate_raw_and_derivatives: bool
    least_privilege_reviewer: bool
    least_privilege_service: bool
    immutable_provenance: bool
    append_only_audit: bool
    complete_lineage_inventory: bool
    independent_deletion_verifier: bool
    all_versions_and_copies_deletable: bool
    backups_excluded_or_bounded: bool
    restore_redeletion_gate: bool
    owner_and_rights_approved: bool
    provider_boundary_approved: bool
    cost_bounded: bool
    migration_and_rollback_defined: bool
    source_binding_current: bool
    external_actions_disabled: bool
    max_delete_or_refresh_days: int


GATES = (
    "encryption_at_rest", "encryption_in_transit", "separate_raw_and_derivatives",
    "least_privilege_reviewer", "least_privilege_service", "immutable_provenance",
    "append_only_audit", "complete_lineage_inventory",
    "independent_deletion_verifier", "all_versions_and_copies_deletable",
    "backups_excluded_or_bounded", "restore_redeletion_gate",
    "owner_and_rights_approved", "provider_boundary_approved", "cost_bounded",
    "migration_and_rollback_defined", "source_binding_current",
    "external_actions_disabled",
)


@dataclass(frozen=True)
class Decision:
    status: str
    candidate: str | None
    blockers: tuple[str, ...]
    score_state: str = "Unscored"
    production_write_enabled: bool = False
    external_action_enabled: bool = False


def evaluate(candidate: Candidate) -> Decision:
    """An asserted capability is never provider proof or owner authorization."""
    if not candidate.name.startswith("synthetic-"):
        return Decision("deferred", None, ("synthetic identity required",))
    blockers = tuple(gate for gate in GATES if not getattr(candidate, gate))
    if not 0 < candidate.max_delete_or_refresh_days <= 30:
        blockers += ("inactive 30-day ceiling",)
    return Decision("eligible_for_owner_review" if not blockers else "deferred",
                    candidate.name if not blockers else None, blockers)


def select(candidates: tuple[Candidate, ...]) -> Decision:
    """Review-only decision: never chooses a live provider or enables a write."""
    if not candidates:
        return Decision("deferred", None, ("candidate evidence absent",))
    reviews = tuple(evaluate(candidate) for candidate in candidates)
    if any(review.status == "deferred" for review in reviews):
        return Decision("deferred", None, tuple(sorted({blocker for review in reviews
                                                        for blocker in review.blockers})))
    return Decision("owner_decision_required", None, ("live provider selection prohibited",))
