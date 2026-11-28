"""Pure synthetic repeat-observation diagnostics; never an evidence or scoring adapter.

Inputs must be invented fixtures. The result is aggregate review evidence only and
always Unscored. This module has no production imports or I/O.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from fractions import Fraction
from statistics import median


@dataclass(frozen=True)
class CandidateRules:
    minimum_age_days: int
    band_start_days: int
    band_end_days: int
    top_k: int
    minimum_tau: Fraction
    maximum_reversals: int
    maximum_displacement: int


@dataclass(frozen=True)
class SyntheticAuthority:
    source_policy_issued: bool
    source_policy_current: bool
    privacy_and_rights_approved: bool
    metric_equivalence_approved: bool
    account_and_identity_verified: bool
    topic_and_promise_approved: bool
    structural_pattern_approved: bool
    age_effect_review_approved: bool
    threshold_policy_approved: bool
    holdout_generalization_approved: bool
    retention_and_refresh_approved: bool
    conflicting_policy_decisions: bool = False


@dataclass(frozen=True)
class UnpublishedTarget:
    content_version: str
    structural_pattern: str


@dataclass(frozen=True)
class SyntheticPost:
    fixture_id: str
    publication_day: date
    account: str
    format: str
    topic: str
    promise: str
    structural_pattern: str
    already_published: bool = True


@dataclass(frozen=True)
class SyntheticObservation:
    fixture_id: str
    impressions: int | None
    engagement_numerator: int | None
    account: str
    format: str
    topic: str
    promise: str
    structural_pattern: str


@dataclass(frozen=True)
class Snapshot:
    day: date
    source_version: str
    schema_version: str
    metric_definition: str
    observations: tuple[SyntheticObservation, ...]


@dataclass(frozen=True)
class SyntheticCohort:
    posts: tuple[SyntheticPost, ...]
    snapshots: tuple[Snapshot, Snapshot, Snapshot]


@dataclass(frozen=True)
class PairDiagnostic:
    interval: str
    tau_b: Fraction | None
    reversals: int
    ties: int
    top_k_overlap: int
    maximum_rank_displacement: Fraction
    median_rank_displacement: Fraction


@dataclass(frozen=True)
class CohortDiagnostic:
    cohort_size: int
    intervals: tuple[PairDiagnostic, ...]
    boundary_exits: int
    passed_candidate_thresholds: bool


@dataclass(frozen=True)
class DiagnosticResult:
    status: str
    reasons: tuple[str, ...]
    calibration: CohortDiagnostic | None
    holdout: CohortDiagnostic | None
    target_pattern_bound: bool
    # Deliberately no score, receipt, packet, calendar or execution fields.


_AUTHORITY_FIELDS = (
    "source_policy_issued", "source_policy_current", "privacy_and_rights_approved",
    "metric_equivalence_approved", "account_and_identity_verified",
    "topic_and_promise_approved", "structural_pattern_approved",
    "age_effect_review_approved", "threshold_policy_approved",
    "holdout_generalization_approved", "retention_and_refresh_approved",
)


def _ranks(values: dict[str, Fraction]) -> dict[str, Fraction]:
    """Average ranks for ties, descending; keys only break ordering deterministically."""
    ordered = sorted(values, key=lambda key: (-values[key], key))
    ranks: dict[str, Fraction] = {}
    for key in ordered:
        ranks[key] = Fraction(1 + sum(values[other] > values[key] for other in ordered)) \
            + Fraction(sum(values[other] == values[key] for other in ordered) - 1, 2)
    return ranks


def _compare(first: dict[str, Fraction], second: dict[str, Fraction],
             interval: str, top_k: int) -> PairDiagnostic:
    ids = sorted(first)
    concordant = discordant = first_ties = second_ties = both_ties = 0
    for index, left in enumerate(ids):
        for right in ids[index + 1:]:
            a = (first[left] > first[right]) - (first[left] < first[right])
            b = (second[left] > second[right]) - (second[left] < second[right])
            if a == b == 0:
                both_ties += 1
            elif a == 0:
                first_ties += 1
            elif b == 0:
                second_ties += 1
            elif a == b:
                concordant += 1
            else:
                discordant += 1
    # tau-b excludes pairs tied in both series from both denominator terms.
    left_pairs = concordant + discordant + second_ties
    right_pairs = concordant + discordant + first_ties
    denominator_squared = left_pairs * right_pairs
    tau = None if denominator_squared == 0 else Fraction(concordant - discordant, 1) / \
        Fraction.from_float(denominator_squared ** .5).limit_denominator(10**9)
    # Pair counts are exact; the square-root representation is deterministic.
    first_ranks, second_ranks = _ranks(first), _ranks(second)
    displacement = [abs(first_ranks[key] - second_ranks[key]) for key in ids]
    first_top = set(sorted(ids, key=lambda key: (first_ranks[key], key))[:top_k])
    second_top = set(sorted(ids, key=lambda key: (second_ranks[key], key))[:top_k])
    return PairDiagnostic(interval, tau, discordant, first_ties + second_ties + both_ties,
                          len(first_top & second_top), max(displacement),
                          Fraction(median(displacement)))


def _cohort(cohort: SyntheticCohort, target: UnpublishedTarget,
            rules: CandidateRules, label: str) -> tuple[CohortDiagnostic | None, set[str]]:
    reasons: set[str] = set()
    posts = cohort.posts
    if len(posts) < 6 or len({post.fixture_id for post in posts}) != len(posts):
        reasons.add(f"{label}: fewer than five other distinct comparables")
    if len(cohort.snapshots) != 3:
        return None, {f"{label}: three snapshots required"}
    t0, t7, t14 = cohort.snapshots
    if t7.day != t0.day + timedelta(days=7) or t14.day != t0.day + timedelta(days=14):
        reasons.add(f"{label}: observation cadence changed")
    if len({item.source_version for item in cohort.snapshots}) != 1 or \
            len({item.schema_version for item in cohort.snapshots}) != 1 or \
            any(not item.source_version or not item.schema_version for item in cohort.snapshots):
        reasons.add(f"{label}: source or schema drift")
    if len({item.metric_definition for item in cohort.snapshots}) != 1 or \
            any(not item.metric_definition for item in cohort.snapshots):
        reasons.add(f"{label}: metric definition changed or missing")
    reference = None
    boundary_exits = 0
    for post in posts:
        if not post.fixture_id.startswith("synthetic-") or not post.already_published:
            reasons.add(f"{label}: unpublished or non-synthetic post")
        binding = (post.account, post.format, post.topic, post.promise, post.structural_pattern)
        if not all(binding) or post.format != "image" or post.structural_pattern != target.structural_pattern:
            reasons.add(f"{label}: account, format, topic, promise, or pattern drift")
        if reference is None:
            reference = binding
        elif binding != reference:
            reasons.add(f"{label}: account, format, topic, promise, or pattern drift")
        # Day precision: require both possible ends of age to fit at each observation.
        for snapshot in cohort.snapshots:
            age = (snapshot.day - post.publication_day).days
            if age - 1 < rules.minimum_age_days or age - 1 < rules.band_start_days or \
                    age + 1 > rules.band_end_days:
                if snapshot is t0:
                    reasons.add(f"{label}: immature or outside age band at T0")
                else:
                    boundary_exits += 1
    if boundary_exits:
        reasons.add(f"{label}: age-band boundary exit")
    series: list[dict[str, Fraction]] = []
    expected = {post.fixture_id: post for post in posts}
    for snapshot in cohort.snapshots:
        seen: set[str] = set()
        values: dict[str, Fraction] = {}
        for observation in snapshot.observations:
            key = observation.fixture_id
            if key in seen or key not in expected:
                reasons.add(f"{label}: duplicate or unknown observation")
                continue
            seen.add(key)
            post = expected[key]
            if (observation.account, observation.format, observation.topic,
                    observation.promise, observation.structural_pattern) != \
                    (post.account, post.format, post.topic, post.promise, post.structural_pattern):
                reasons.add(f"{label}: identity, account, format, topic, promise, or pattern drift")
            if observation.impressions is None or observation.impressions <= 0:
                reasons.add(f"{label}: missing or invalid reported impressions denominator")
            if observation.engagement_numerator is None or observation.engagement_numerator < 0:
                reasons.add(f"{label}: missing or invalid engagement numerator")
            if observation.impressions is not None and observation.impressions > 0 and \
                    observation.engagement_numerator is not None and observation.engagement_numerator >= 0:
                values[key] = Fraction(observation.engagement_numerator, observation.impressions)
        if seen != set(expected):
            reasons.add(f"{label}: missing or removed post")
        series.append(values)
    if reasons:
        return None, reasons
    intervals = (_compare(series[0], series[1], "T0→T+7", rules.top_k),
                 _compare(series[1], series[2], "T+7→T+14", rules.top_k),
                 _compare(series[0], series[2], "T0→T+14", rules.top_k))
    passed = all(item.tau_b is not None and item.tau_b >= rules.minimum_tau and
                 item.reversals <= rules.maximum_reversals and
                 item.maximum_rank_displacement <= rules.maximum_displacement
                 for item in intervals)
    return CohortDiagnostic(len(posts), intervals, 0, passed), reasons


def diagnose(calibration: SyntheticCohort, holdout: SyntheticCohort,
             target: UnpublishedTarget, rules: CandidateRules,
             authority: SyntheticAuthority) -> DiagnosticResult:
    """Return redacted aggregate diagnostics. Status is always Unscored."""
    reasons = {f"missing authority: {field}" for field in _AUTHORITY_FIELDS
               if not getattr(authority, field)}
    if authority.conflicting_policy_decisions:
        reasons.add("conflicting policy decisions")
    if not target.content_version or not target.structural_pattern or \
            not target.content_version.startswith("synthetic-") or \
            not target.structural_pattern.startswith("synthetic-"):
        reasons.add("unpublished target version or independent pattern binding is invalid")
    if rules.minimum_age_days <= 0 or rules.band_start_days < rules.minimum_age_days or \
            rules.band_end_days < rules.band_start_days or rules.top_k <= 0 or \
            rules.maximum_reversals < 0 or rules.maximum_displacement < 0 or \
            not -1 <= rules.minimum_tau <= 1:
        reasons.add("candidate maturity, band, rank, or sensitivity threshold invalid")
    if rules.top_k > min(len(calibration.posts), len(holdout.posts)):
        reasons.add("candidate top-k exceeds cohort size")
    if {post.fixture_id for post in calibration.posts} & \
            {post.fixture_id for post in holdout.posts}:
        reasons.add("calibration and holdout overlap")
    if calibration.posts and holdout.posts and \
            {(post.account, post.format, post.topic, post.promise, post.structural_pattern)
             for post in calibration.posts} != \
            {(post.account, post.format, post.topic, post.promise, post.structural_pattern)
             for post in holdout.posts}:
        reasons.add("calibration and holdout binding drift")
    if any(post.fixture_id == target.content_version for post in calibration.posts + holdout.posts):
        reasons.add("unpublished target entered historical cohort")
    calibration_result, calibration_reasons = _cohort(calibration, target, rules, "calibration")
    holdout_result, holdout_reasons = _cohort(holdout, target, rules, "holdout")
    reasons.update(calibration_reasons | holdout_reasons)
    if calibration_result and not calibration_result.passed_candidate_thresholds:
        reasons.add("calibration: candidate rank sensitivity failed")
    if holdout_result and not holdout_result.passed_candidate_thresholds:
        reasons.add("holdout: candidate generalization failed")
    if reasons:
        # No partial diagnostics leave a failed or unapproved review.
        calibration_result = holdout_result = None
    else:
        reasons.add("synthetic candidate pass; production scoring and all side effects disabled")
    return DiagnosticResult("Unscored", tuple(sorted(reasons)), calibration_result,
                            holdout_result, not bool(reasons - {
                                "synthetic candidate pass; production scoring and all side effects disabled"}))
