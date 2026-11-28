"""Pure Phase 5N-H completeness probe. Invented inputs only; no I/O or authority.

Even a structurally complete proposal stops at owner_decision_required. This
module cannot validate a real owner, platform right, provider, or deletion proof.
"""

from dataclasses import dataclass
from decimal import Decimal


REQUIRED_DECISIONS = (
    "source_route", "source_identity", "source_version_hash", "source_observation",
    "member_account", "post_entity_mapping", "purpose", "derivative_boundary",
    "forbidden_uses", "review_audience", "downstream_exclusions",
    "provider_boundary", "credential_isolation", "public_store_isolation",
    "privacy_classification", "field_minimization", "audit_redaction",
    "incident_path", "cross_border_handling", "deletion_request_path",
    "retention_right", "transformation_right", "verification_right",
    "refresh_right", "deletion_right", "retention_interval",
    "refresh_interval", "supersession", "old_lineage_invalidation",
    "deletion_deadline", "complete_lineage_scope", "backup_treatment",
    "restore_tombstone_gate", "proof_freshness", "primary_region",
    "replica_region", "metadata_region", "audit_region", "log_region",
    "inventory_region", "backup_region", "reviewer_identity",
    "service_identity", "owner_identity", "audit_verifier_identity",
    "deletion_verifier_identity", "grant_expiry", "workload_horizon",
    "cost_categories", "maximum_cost", "funding_owner", "stop_authority",
    "rollback_authority",
)

FORBIDDEN_SCOPE_WORDS = frozenset({
    "all", "any", "public", "shared", "global", "unbounded", "forever",
    "automatic", "wildcard", "unknown", "default", "implicit",
})


@dataclass(frozen=True)
class ProposedAnswer:
    key: str
    value: str
    evidence_kind: str
    source_binding: str
    account_binding: str
    asserted_at: int
    expires_at: int


@dataclass(frozen=True)
class PacketProposal:
    source_binding: str
    account_binding: str
    answers: tuple[ProposedAnswer, ...]
    retention_days: int
    refresh_days: int
    deletion_days: int
    proof_freshness_seconds: int
    max_cost_usd: Decimal
    external_actions_disabled: bool = True


@dataclass(frozen=True)
class PacketReview:
    status: str
    blockers: tuple[str, ...]
    score_state: str = "Unscored"
    actionable: bool = False
    selected_provider: None = None
    receipt: None = None
    production_write_enabled: bool = False
    external_action_enabled: bool = False


def _exact_synthetic(value: str) -> bool:
    if not isinstance(value, str) or not value.startswith("synthetic-"):
        return False
    if len(value) > 120 or not all(c in "abcdefghijklmnopqrstuvwxyz0123456789-" for c in value):
        return False
    parts = value.split("-")
    return all(parts) and not (set(parts) & FORBIDDEN_SCOPE_WORDS)


def review(proposal: PacketProposal, *, now: int) -> PacketReview:
    """Check synthetic proposal shape, then require a separate real owner decision."""
    blockers = []
    if not (_exact_synthetic(proposal.source_binding)
            and _exact_synthetic(proposal.account_binding)):
        blockers.append("exact synthetic source and account binding required")

    seen: dict[str, ProposedAnswer] = {}
    for answer in proposal.answers:
        if answer.key not in REQUIRED_DECISIONS:
            blockers.append(f"unknown decision: {answer.key}")
        if answer.key in seen:
            blockers.append(f"duplicate decision: {answer.key}")
            if answer.value != seen[answer.key].value:
                blockers.append(f"conflicting decision: {answer.key}")
        seen[answer.key] = answer
        if not _exact_synthetic(answer.value):
            blockers.append(f"overly broad or unbound answer: {answer.key}")
        if answer.evidence_kind != "invented-test-assertion":
            blockers.append(f"inferred or non-synthetic authority: {answer.key}")
        if (answer.source_binding != proposal.source_binding
                or answer.account_binding != proposal.account_binding):
            blockers.append(f"source or account drift: {answer.key}")
        if not answer.asserted_at <= now < answer.expires_at:
            blockers.append(f"expired or future answer: {answer.key}")

    for key in REQUIRED_DECISIONS:
        if key not in seen:
            blockers.append(f"missing decision: {key}")

    if not (type(proposal.retention_days) is int and
            type(proposal.refresh_days) is int and
            type(proposal.deletion_days) is int and
            0 < proposal.refresh_days <= proposal.retention_days <= 30 and
            0 < proposal.deletion_days <= proposal.retention_days):
        blockers.append("inactive 30-day ceiling or exact intervals violated")
    if not (type(proposal.proof_freshness_seconds) is int and
            0 < proposal.proof_freshness_seconds <= 86400):
        blockers.append("bounded fresh proof window absent")
    if not isinstance(proposal.max_cost_usd, Decimal) or not (
            proposal.max_cost_usd.is_finite() and proposal.max_cost_usd > 0):
        blockers.append("finite maximum cost absent")
    if proposal.external_actions_disabled is not True:
        blockers.append("external action enabled")

    return PacketReview(
        "deferred" if blockers else "owner_decision_required",
        tuple(dict.fromkeys(blockers)),
    )
