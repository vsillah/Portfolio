"""In-memory, invented-only Phase 5N-D replay of the Phase 5N-C diagnostics.

No CLI, file adapter, provider adapter, persistence, or action surface is exported.
Every candidate rule and authority flag below is a synthetic test input, not policy.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import date, timedelta
from fractions import Fraction
import json

from linkedin_repeat_observation_synthetic import (
    CandidateRules, Snapshot, SyntheticAuthority, SyntheticCohort,
    SyntheticObservation, SyntheticPost, UnpublishedTarget, diagnose,
)


T0 = date(2026, 11, 1)
TARGET = UnpublishedTarget("synthetic-signals-alignment-momentum-v1", "synthetic-three-beat-pattern")
BASE_RULES = CandidateRules(14, 15, 90, 3, Fraction(-1), 15, 6)
STRICT_RULES = CandidateRules(14, 15, 90, 3, Fraction(9, 10), 0, 0)
OTHER_RULES = CandidateRules(21, 22, 60, 2, Fraction(1, 2), 2, 2)
# These booleans only let invented data reach the pure diagnostic branch.
TEST_AUTHORITY = SyntheticAuthority(*([True] * 11))


def _cohort(prefix: str, rows: tuple[tuple[int, ...], ...] | None = None) -> SyntheticCohort:
    rows = rows or ((60, 50, 40, 30, 20, 10),) * 3
    posts = tuple(SyntheticPost(
        f"synthetic-{prefix}-{index}", T0 - timedelta(days=30),
        "synthetic-account", "image", "synthetic-topic", "synthetic-promise",
        TARGET.structural_pattern,
    ) for index in range(6))
    snapshots = tuple(Snapshot(
        T0 + timedelta(days=7 * step), "synthetic-source-v1",
        "synthetic-schema-v1", "synthetic-lifetime-rate-v1",
        tuple(SyntheticObservation(
            post.fixture_id, 100, rows[step][index], post.account, post.format,
            post.topic, post.promise, post.structural_pattern,
        ) for index, post in enumerate(posts)),
    ) for step in range(3))
    return SyntheticCohort(posts, snapshots)  # type: ignore[arg-type]


def _post(cohort: SyntheticCohort, **changes: object) -> SyntheticCohort:
    return replace(cohort, posts=(replace(cohort.posts[0], **changes), *cohort.posts[1:]))


def _snapshot(cohort: SyntheticCohort, step: int, **changes: object) -> SyntheticCohort:
    snapshots = list(cohort.snapshots)
    snapshots[step] = replace(snapshots[step], **changes)
    return replace(cohort, snapshots=tuple(snapshots))  # type: ignore[arg-type]


def _observation(cohort: SyntheticCohort, **changes: object) -> SyntheticCohort:
    first = cohort.snapshots[0]
    return _snapshot(cohort, 0, observations=(replace(first.observations[0], **changes),
                                              *first.observations[1:]))


def _scenario(name: str, *, calibration: SyntheticCohort | None = None,
              holdout: SyntheticCohort | None = None, target: UnpublishedTarget = TARGET,
              rules: CandidateRules = BASE_RULES,
              authority: SyntheticAuthority = TEST_AUTHORITY) -> dict[str, object]:
    result = diagnose(calibration or _cohort("cal"), holdout or _cohort("hold"),
                      target, rules, authority)
    def intervals(cohort: object) -> list[dict[str, object]] | None:
        if cohort is None:
            return None
        return [
            {"interval": item.interval, "tau_b": str(item.tau_b) if item.tau_b is not None else None,
             "reversals": item.reversals, "ties": item.ties,
             "top_k_overlap": item.top_k_overlap,
             "maximum_rank_displacement": str(item.maximum_rank_displacement),
             "median_rank_displacement": str(item.median_rank_displacement)}
            for item in cohort.intervals  # type: ignore[attr-defined]
        ]
    return {"scenario": name, "status": result.status,
            "outcome_class": "synthetic_candidate_pass" if result.calibration and result.holdout
            else "unresolved_fail_closed", "reasons": list(result.reasons),
            "calibration": intervals(result.calibration), "holdout": intervals(result.holdout),
            "target_pattern_bound": result.target_pattern_bound}


def replay() -> tuple[dict[str, object], ...]:
    """Replay fixed scenarios; all results remain review-only and Unscored."""
    base = _cohort("cal")
    first = base.snapshots[0]
    one = ((60, 50, 40, 30, 20, 10), (50, 60, 40, 30, 20, 10), (50, 60, 40, 30, 20, 10))
    many = ((60, 50, 40, 30, 20, 10), (10, 20, 30, 40, 50, 60), (10, 20, 30, 40, 50, 60))
    top = ((60, 50, 40, 30, 20, 10), (60, 50, 30, 40, 20, 10), (60, 50, 30, 40, 20, 10))
    tie = ((60, 50, 40, 30, 20, 10), (60, 60, 40, 30, 20, 10), (60, 60, 40, 30, 20, 10))
    scenarios = [
        _scenario("stable ranks"),
        _scenario("one inversion", calibration=_cohort("cal", one)),
        _scenario("multiple inversions in holdout", holdout=_cohort("hold", many)),
        _scenario("ties", calibration=_cohort("cal", tie)),
        _scenario("top-k movement and displacement", calibration=_cohort("cal", top)),
        _scenario("age-band exit", calibration=_post(base, publication_day=T0 - timedelta(days=76))),
        _scenario("immature row", calibration=_post(base, publication_day=T0 - timedelta(days=14))),
        _scenario("missing impressions", calibration=_observation(base, impressions=None)),
        _scenario("missing numerator", calibration=_observation(base, engagement_numerator=None)),
        _scenario("removed post", calibration=_snapshot(base, 2, observations=base.snapshots[2].observations[:-1])),
        _scenario("duplicate observation", calibration=_snapshot(base, 0, observations=first.observations + first.observations[:1])),
        _scenario("unknown observation", calibration=_snapshot(base, 0, observations=first.observations +
                  (replace(first.observations[0], fixture_id="synthetic-unknown"),))),
        _scenario("account drift", calibration=_post(base, account="synthetic-other-account")),
        _scenario("identity drift", calibration=_observation(base, account="synthetic-other-account")),
        _scenario("format drift", calibration=_post(base, format="text")),
        _scenario("topic drift", calibration=_post(base, topic="synthetic-other-topic")),
        _scenario("promise drift", calibration=_post(base, promise="synthetic-other-promise")),
        _scenario("pattern drift", calibration=_post(base, structural_pattern="synthetic-other-pattern")),
        _scenario("schema drift", calibration=_snapshot(base, 1, schema_version="synthetic-schema-v2")),
        _scenario("source drift", calibration=_snapshot(base, 1, source_version="synthetic-source-v2")),
        _scenario("metric-definition drift", calibration=_snapshot(base, 1, metric_definition="synthetic-other-rate")),
        _scenario("changed cadence", calibration=_snapshot(base, 1, day=T0 + timedelta(days=8))),
        _scenario("calibration-holdout overlap", holdout=_cohort("cal")),
        _scenario("authority absent", authority=replace(TEST_AUTHORITY, source_policy_issued=False)),
        _scenario("conflicting decisions", authority=replace(TEST_AUTHORITY, conflicting_policy_decisions=True)),
        _scenario("strict candidate threshold", calibration=_cohort("cal", one), rules=STRICT_RULES),
        _scenario("alternate candidate threshold", calibration=_cohort("cal", one), rules=OTHER_RULES),
        _scenario("holdout threshold disagreement", holdout=_cohort("hold", many), rules=STRICT_RULES),
        _scenario("target entered cohort", calibration=_post(base, fixture_id=TARGET.content_version)),
        _scenario("unpublished historical post", calibration=_post(base, already_published=False)),
    ]
    return tuple(scenarios)


def canonical_bytes() -> bytes:
    """Stable aggregate bytes, with no fixture identity or raw observation fields."""
    return json.dumps(replay(), sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")
