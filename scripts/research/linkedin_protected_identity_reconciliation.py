"""Local Phase 5N-N identity reconciliation. Inputs stay in process memory only.

This is a read-only diagnostic, not source admission, an observation receipt, or scoring.
The only public result is aggregate counts, typed exclusions, booleans and a digest of
those safe aggregate outcomes. Never pass private inputs to exception messages.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from collections import Counter
from datetime import date
from pathlib import Path

from linkedin_owner_export_review import _identity, _read_rows

CONTRACT = "linkedin-protected-identity-reconciliation-v1"
MAP_VERSION = "linkedin-protected-identity-map-v1"
MAP_KEYS = frozenset({"schema_version", "entries"})
ENTRY_KEYS = frozenset({"export_url", "first_party_url", "entity_urn"})
FORBIDDEN_FLAGS = ("write", "scoring", "receipt", "linkage", "notification", "external_action")
HASH_RE = re.compile(r"[0-9a-f]{64}\Z")


class _DuplicateKey(ValueError):
    pass


def _unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise _DuplicateKey()
        result[key] = value
    return result


def _safe_result(counts: Counter, exclusions: Counter, *, source_bound: bool,
                 schema_bound: bool, map_bound: bool, interval_valid: bool,
                 flags_disabled: bool) -> dict:
    aggregate = {
        "counts": {key: int(counts.get(key, 0)) for key in
                   ("export_rows", "map_entries", "matched", "excluded")},
        "exclusions": {key: exclusions[key] for key in sorted(exclusions)},
        "invariants": {
            "source_hash_bound": source_bound,
            "export_schema_bound": schema_bound,
            "identity_map_bound": map_bound,
            "acquisition_interval_valid": interval_valid,
            "metric_observation_authoritative": False,
            "external_actions_disabled": flags_disabled,
            "zero_persistence": True,
            "zero_network": True,
        },
    }
    canonical = json.dumps([CONTRACT, aggregate], sort_keys=True, separators=(",", ":"))
    return {**aggregate, "fingerprint": hashlib.sha256(canonical.encode()).hexdigest()}


def _interval(start: str | None, end: str | None) -> bool:
    try:
        return bool(start and end and re.fullmatch(r"\d{4}-\d{2}-\d{2}", start)
                    and re.fullmatch(r"\d{4}-\d{2}-\d{2}", end)
                    and date.fromisoformat(start) <= date.fromisoformat(end))
    except (TypeError, ValueError):
        return False


def _safe_identity(url: str) -> str | None:
    try:
        return _identity(url)[0]
    except Exception:
        return None


def reconcile(workbook: bytes, identity_map: bytes, *, expected_source_sha256: str,
              expected_schema_sha256: str, expected_map_sha256: str,
              acquisition_start: str | None, acquisition_end: str | None,
              flags: dict[str, bool] | None = None) -> dict:
    """Evaluate explicit bytes without I/O. Fail closed on any binding or ambiguity."""
    counts: Counter = Counter()
    exclusions: Counter = Counter()
    source_bound = bool(HASH_RE.fullmatch(expected_source_sha256) and
                        hashlib.sha256(workbook).hexdigest() == expected_source_sha256)
    map_bound = bool(HASH_RE.fullmatch(expected_map_sha256) and
                     hashlib.sha256(identity_map).hexdigest() == expected_map_sha256)
    schema_bound = False
    interval_valid = _interval(acquisition_start, acquisition_end)
    flags_disabled = flags == dict.fromkeys(FORBIDDEN_FLAGS, False)
    if not source_bound:
        exclusions["SOURCE_HASH_DRIFT"] += 1
    if not map_bound:
        exclusions["MAP_HASH_DRIFT"] += 1
    if not interval_valid:
        exclusions["ACQUISITION_INTERVAL_INVALID"] += 1
    if not flags_disabled:
        exclusions["EXTERNAL_ACTION_FLAG"] += 1
    if exclusions:
        return _safe_result(counts, exclusions, source_bound=source_bound,
                            schema_bound=False, map_bound=map_bound,
                            interval_valid=interval_valid, flags_disabled=flags_disabled)

    try:
        rows = _read_rows(workbook)
    except Exception:
        exclusions["WORKBOOK_UNSUPPORTED"] += 1
        return _safe_result(counts, exclusions, source_bound=True, schema_bound=False,
                            map_bound=True, interval_valid=True, flags_disabled=True)
    if not rows or len(rows[0]) != 15 or not HASH_RE.fullmatch(expected_schema_sha256):
        exclusions["SCHEMA_DRIFT"] += 1
    else:
        schema_bound = (hashlib.sha256("\x1f".join(rows[0]).encode()).hexdigest()
                        == expected_schema_sha256)
        if not schema_bound:
            exclusions["SCHEMA_DRIFT"] += 1
    if not schema_bound:
        return _safe_result(counts, exclusions, source_bound=True, schema_bound=False,
                            map_bound=True, interval_valid=True, flags_disabled=True)

    try:
        mapping = json.loads(identity_map.decode("utf-8"), object_pairs_hook=_unique_pairs)
        if (not isinstance(mapping, dict) or set(mapping) != MAP_KEYS or
                mapping["schema_version"] != MAP_VERSION or
                not isinstance(mapping["entries"], list)):
            raise ValueError()
        entries = mapping["entries"]
        if any(not isinstance(entry, dict) or set(entry) != ENTRY_KEYS or
               any(not isinstance(entry[key], str) or not entry[key]
                   for key in ENTRY_KEYS) for entry in entries):
            raise ValueError()
    except (ValueError, UnicodeError, TypeError):
        exclusions["MAP_SCHEMA_DRIFT"] += 1
        return _safe_result(counts, exclusions, source_bound=True, schema_bound=True,
                            map_bound=False, interval_valid=True, flags_disabled=True)

    counts["export_rows"] = max(0, len(rows) - 1)
    counts["map_entries"] = len(entries)
    if not counts["export_rows"]:
        exclusions["EMPTY_EXPORT"] += 1
    by_url = {}
    by_identity = {}
    ambiguous_urls = set()
    ambiguous_identities = set()
    for entry in entries:
        url = entry["export_url"]
        urn = entry["entity_urn"]
        export_identity = _safe_identity(url)
        first_party_identity = _safe_identity(entry["first_party_url"])
        if not export_identity or not first_party_identity or urn != export_identity or urn != first_party_identity:
            exclusions["MAP_IDENTITY_CONFLICT"] += 1
            ambiguous_urls.add(url)
            continue
        if url in by_url:
            ambiguous_urls.add(url)
        if urn in by_identity:
            ambiguous_identities.add(urn)
            ambiguous_urls.add(url)
            ambiguous_urls.add(by_identity[urn])
        by_url[url] = urn
        by_identity[urn] = url
    for url in ambiguous_urls:
        by_url.pop(url, None)
    if ambiguous_urls or ambiguous_identities:
        exclusions["DUPLICATE_OR_CONFLICTING_MAP"] += len(ambiguous_urls)

    seen_urls = set()
    seen_urns = set()
    for row in rows[1:]:
        if len(row) > 15:
            exclusions["ROW_SCHEMA_DRIFT"] += 1
            continue
        url = row[0] if row else ""
        urn = _safe_identity(url)
        if urn is None:
            exclusions["MALFORMED_EXPORT_URL"] += 1
        elif url in seen_urls or urn in seen_urns:
            exclusions["DUPLICATE_EXPORT_IDENTITY"] += 1
        elif url in ambiguous_urls:
            exclusions["AMBIGUOUS_IDENTITY"] += 1
        elif by_url.get(url) != urn:
            exclusions["MISSING_IDENTITY"] += 1
        else:
            counts["matched"] += 1
        seen_urls.add(url)
        if urn:
            seen_urns.add(urn)
    unmatched = set(by_url) - seen_urls
    if unmatched:
        exclusions["UNMATCHED_MAP_ENTRY"] += len(unmatched)
    counts["excluded"] = counts["export_rows"] - counts["matched"]
    # Any map ambiguity invalidates the entire candidate, including otherwise matched rows.
    if (exclusions["MAP_IDENTITY_CONFLICT"] or exclusions["DUPLICATE_OR_CONFLICTING_MAP"]
            or exclusions["UNMATCHED_MAP_ENTRY"]):
        counts["matched"] = 0
        counts["excluded"] = counts["export_rows"]
    return _safe_result(counts, exclusions, source_bound=True, schema_bound=True,
                        map_bound=True, interval_valid=True, flags_disabled=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Local aggregate LinkedIn identity reconciliation")
    parser.add_argument("--workbook", required=True)
    parser.add_argument("--identity-map", required=True)
    parser.add_argument("--expected-source-sha256", required=True)
    parser.add_argument("--expected-schema-sha256", required=True)
    parser.add_argument("--expected-map-sha256", required=True)
    parser.add_argument("--acquisition-start", required=True)
    parser.add_argument("--acquisition-end", required=True)
    args = parser.parse_args(argv)
    try:
        workbook = Path(args.workbook).read_bytes()
        identity_map = Path(args.identity_map).read_bytes()
    except Exception:
        print(json.dumps(_safe_result(Counter(), Counter({"INPUT_UNREADABLE": 1}),
                                      source_bound=False, schema_bound=False, map_bound=False,
                                      interval_valid=False, flags_disabled=True), sort_keys=True))
        return 2
    result = reconcile(workbook, identity_map,
                       expected_source_sha256=args.expected_source_sha256,
                       expected_schema_sha256=args.expected_schema_sha256,
                       expected_map_sha256=args.expected_map_sha256,
                       acquisition_start=args.acquisition_start,
                       acquisition_end=args.acquisition_end,
                       flags=dict.fromkeys(FORBIDDEN_FLAGS, False))
    print(json.dumps(result, sort_keys=True))
    return 0 if not result["exclusions"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
