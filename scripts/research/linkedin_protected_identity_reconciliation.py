"""Local Phase 5N-N identity reconciliation. Inputs stay in process memory only.

This is a read-only diagnostic, not source admission, an observation receipt, or scoring.
The only public result is aggregate counts, typed exclusions, booleans and a digest of
those safe aggregate outcomes. Never pass private inputs to exception messages.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import posixpath
import re
import zipfile
from collections import Counter
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree as ET

from linkedin_owner_export_review import _column, _identity

CONTRACT = "linkedin-protected-identity-reconciliation-v2"
MAP_VERSION = "linkedin-protected-identity-map-v2"
SCHEMA_VERSION = "linkedin-protected-identity-sheet-v2"
ATTESTATION_VERSION = "linkedin-protected-activity-attestation-v1"
MAP_KEYS = frozenset({"schema_version", "entries"})
ENTRY_KEYS = frozenset({"export_url", "first_party_url", "activity_url", "entity_urn", "attestation_sha256"})
ATTESTATION_KEYS = frozenset({"version", "provenance_version", "entries"})
ATTESTED_ENTRY_KEYS = frozenset({"export_url", "activity_url", "entity_urn"})
SCHEMA_KEYS = frozenset({"version", "sheet_name", "headers", "url_header", "header_row_1based"})
FORBIDDEN_FLAGS = ("write", "scoring", "receipt", "linkage", "notification", "external_action")
HASH_RE = re.compile(r"[0-9a-f]{64}\Z")
ACTIVITY_RE = re.compile(r"https://www\.linkedin\.com/(?:feed/update/urn:li:activity:|posts/[^/?#]+-activity-)[0-9]+/?\Z")
MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"
NS = {"m": MAIN_NS, "r": REL_NS, "p": PKG_REL_NS}


class _SheetError(ValueError):
    def __init__(self, code: str):
        self.code = code


def _schema_descriptor(data: bytes, expected_sha256: str) -> dict:
    try:
        descriptor = json.loads(data.decode("utf-8"), object_pairs_hook=_unique_pairs)
        if (not isinstance(descriptor, dict) or set(descriptor) != SCHEMA_KEYS
                or descriptor["version"] != SCHEMA_VERSION
                or not isinstance(descriptor["sheet_name"], str)
                or not descriptor["sheet_name"]
                or not isinstance(descriptor["headers"], list)
                or not descriptor["headers"]
                or any(not isinstance(value, str) or not value
                       for value in descriptor["headers"])
                or len(set(descriptor["headers"])) != len(descriptor["headers"])
                or type(descriptor["header_row_1based"]) is not int
                or not 1 <= descriptor["header_row_1based"] <= 100
                or descriptor["url_header"] not in descriptor["headers"]):
            raise ValueError()
        normalized = json.dumps(descriptor, sort_keys=True, separators=(",", ":")).encode()
        if not HASH_RE.fullmatch(expected_sha256) or hashlib.sha256(normalized).hexdigest() != expected_sha256:
            raise ValueError()
        return descriptor
    except (ValueError, UnicodeError, TypeError, KeyError):
        raise _SheetError("SCHEMA_DRIFT") from None


def _selected_rows(data: bytes, descriptor: dict) -> list[list[str]]:
    """Inspect package metadata, then read only the explicitly named worksheet."""
    try:
        if len(data) > 5_000_000:
            raise _SheetError("SCHEMA_DRIFT")
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = archive.infolist()
            names = [item.filename for item in infos]
            if (len(names) != len(set(names)) or any(
                    name.startswith("/") or ".." in Path(name).parts for name in names)
                    or any(name.startswith("xl/externalLinks/") or name.endswith("vbaProject.bin")
                           for name in names)
                    or any(item.file_size > 10_000_000 for item in infos)
                    or sum(item.file_size for item in infos) > 20_000_000):
                raise _SheetError("SCHEMA_DRIFT")
            workbook = ET.fromstring(archive.read("xl/workbook.xml"))
            sheets = workbook.findall(".//m:sheets/m:sheet", NS)
            selected = [sheet for sheet in sheets if sheet.get("name") == descriptor["sheet_name"]]
            if not selected:
                raise _SheetError("SHEET_MISSING")
            if len(selected) != 1:
                raise _SheetError("SHEET_AMBIGUOUS")
            relations = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
            rid = selected[0].get(f"{{{REL_NS}}}id")
            targets = [rel for rel in relations.findall("p:Relationship", NS)
                       if rel.get("Id") == rid and rel.get("Type", "").endswith("/worksheet")
                       and rel.get("TargetMode") != "External"]
            if len(targets) != 1:
                raise _SheetError("SHEET_AMBIGUOUS")
            raw_target = targets[0].get("Target", "")
            target = posixpath.normpath(raw_target.lstrip("/") if raw_target.startswith("/xl/")
                                        else posixpath.join("xl", raw_target))
            if not target.startswith("xl/worksheets/") or target not in names:
                raise _SheetError("SHEET_MISSING")
            # No other worksheet XML is opened. Shared strings are a workbook-wide pool.
            shared = []
            if "xl/sharedStrings.xml" in names:
                root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
                shared = root.findall("m:si", NS)
            root = ET.fromstring(archive.read(target))
            rows = []
            all_rows = root.findall(".//m:sheetData/m:row", NS)
            header_row = descriptor["header_row_1based"]
            if len(all_rows) < header_row:
                raise _SheetError("HEADER_MISSING")
            for position, row in enumerate(all_rows, 1):
                # Prefix values are never decoded or returned. Only row/cell structure is checked.
                if row.get("r") != str(position):
                    raise _SheetError("PREFIX_SHAPE_DRIFT" if position <= header_row else "ROW_SCHEMA_DRIFT")
                if position < header_row:
                    cells = row.findall("m:c", NS)
                    if not cells or len({cell.get("r") for cell in cells}) != len(cells) or any(
                            not re.fullmatch(r"[A-Z]+" + str(position), cell.get("r", ""))
                            for cell in cells):
                        raise _SheetError("PREFIX_SHAPE_DRIFT")
                    continue
                cells = {}
                for cell in row.findall("m:c", NS):
                    index = _column(cell.get("r", ""))
                    if index in cells:
                        raise _SheetError("HEADER_DUPLICATE" if not rows else "SCHEMA_DRIFT")
                    value = cell.find("m:v", NS)
                    inline = cell.find("m:is", NS)
                    raw = value.text or "" if value is not None else ""
                    if cell.get("t") == "s":
                        raw = "".join(node.text or "" for node in shared[int(raw)].findall(".//m:t", NS))
                    elif cell.get("t") == "inlineStr" and inline is not None:
                        raw = "".join(node.text or "" for node in inline.findall(".//m:t", NS))
                    cells[index] = raw
                rows.append([cells.get(index, "") for index in range(max(cells, default=-1) + 1)])
                if position == header_row:
                    header = rows[0]
                    if len(set(header)) != len(header):
                        raise _SheetError("HEADER_DUPLICATE")
                    if any(value not in header for value in descriptor["headers"]):
                        raise _SheetError("HEADER_MISSING")
                    if header != descriptor["headers"]:
                        raise _SheetError("SCHEMA_DRIFT")
            return rows
    except _SheetError:
        raise
    except Exception:
        raise _SheetError("SCHEMA_DRIFT") from None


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
        pattern = r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-3]):[0-5]\d|[+-]14:00)"
        if not start or not end or not re.fullmatch(pattern, start) or not re.fullmatch(pattern, end):
            return False
        left = datetime.fromisoformat(start.replace("Z", "+00:00"))
        right = datetime.fromisoformat(end.replace("Z", "+00:00"))
        return left <= right
    except (TypeError, ValueError):
        return False


def _safe_identity(url: str) -> str | None:
    try:
        return _identity(url)[0]
    except Exception:
        return None


def _attestations(data: bytes | None, expected_sha256: str | None) -> tuple[dict, bool]:
    if data is None and expected_sha256 is None:
        return {}, True
    if (data is None or not isinstance(expected_sha256, str) or
            not HASH_RE.fullmatch(expected_sha256) or
            hashlib.sha256(data).hexdigest() != expected_sha256):
        raise _SheetError("ATTESTATION_HASH_DRIFT")
    try:
        packet = json.loads(data.decode("utf-8"), object_pairs_hook=_unique_pairs)
        if (not isinstance(packet, dict) or set(packet) != ATTESTATION_KEYS or
                packet["version"] != ATTESTATION_VERSION or
                not isinstance(packet["provenance_version"], str) or
                not packet["provenance_version"] or
                not isinstance(packet["entries"], list)):
            raise ValueError()
        entries = {}
        urns = set()
        for item in packet["entries"]:
            if (not isinstance(item, dict) or set(item) != ATTESTED_ENTRY_KEYS or
                    any(not isinstance(item[key], str) or not item[key] for key in ATTESTED_ENTRY_KEYS) or
                    not ACTIVITY_RE.fullmatch(item["activity_url"]) or
                    not re.fullmatch(r"urn:li:(?:ugcPost|share):[0-9]+", item["entity_urn"]) or
                    item["export_url"] in entries or item["entity_urn"] in urns):
                raise ValueError()
            entries[item["export_url"]] = item
            urns.add(item["entity_urn"])
        return entries, True
    except (ValueError, UnicodeError, TypeError, KeyError):
        raise _SheetError("ATTESTATION_SCHEMA_DRIFT") from None


def reconcile(workbook: bytes, identity_map: bytes, schema_descriptor: bytes, *, expected_source_sha256: str,
              expected_schema_sha256: str, expected_map_sha256: str,
              acquisition_start: str | None, acquisition_end: str | None,
              flags: dict[str, bool] | None = None,
              attestation: bytes | None = None, expected_attestation_sha256: str | None = None) -> dict:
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
        descriptor = _schema_descriptor(schema_descriptor, expected_schema_sha256)
        rows = _selected_rows(workbook, descriptor)
    except _SheetError as error:
        exclusions[error.code] += 1
        return _safe_result(counts, exclusions, source_bound=True, schema_bound=False,
                            map_bound=True, interval_valid=True, flags_disabled=True)
    except Exception:
        exclusions["SCHEMA_DRIFT"] += 1
        return _safe_result(counts, exclusions, source_bound=True, schema_bound=False,
                            map_bound=True, interval_valid=True, flags_disabled=True)
    if not rows:
        exclusions["HEADER_MISSING"] += 1
    else:
        header = rows[0]
        if len(set(header)) != len(header):
            exclusions["HEADER_DUPLICATE"] += 1
        elif any(value not in header for value in descriptor["headers"]):
            exclusions["HEADER_MISSING"] += 1
        elif header != descriptor["headers"]:
            exclusions["SCHEMA_DRIFT"] += 1
        else:
            schema_bound = True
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
                   for key in ("export_url", "first_party_url", "entity_urn")) or
               any(entry[key] is not None and (not isinstance(entry[key], str) or not entry[key])
                   for key in ("activity_url", "attestation_sha256")) for entry in entries):
            raise ValueError()
    except (ValueError, UnicodeError, TypeError):
        exclusions["MAP_SCHEMA_DRIFT"] += 1
        return _safe_result(counts, exclusions, source_bound=True, schema_bound=True,
                            map_bound=False, interval_valid=True, flags_disabled=True)

    try:
        attested, _ = _attestations(attestation, expected_attestation_sha256)
    except _SheetError as error:
        exclusions[error.code] += 1
        return _safe_result(counts, exclusions, source_bound=True, schema_bound=True,
                            map_bound=True, interval_valid=True, flags_disabled=True)
    except Exception:
        exclusions["ATTESTATION_SCHEMA_DRIFT"] += 1
        return _safe_result(counts, exclusions, source_bound=True, schema_bound=True,
                            map_bound=True, interval_valid=True, flags_disabled=True)

    counts["export_rows"] = max(0, len(rows) - 1)
    counts["map_entries"] = len(entries)
    if not counts["export_rows"]:
        exclusions["EMPTY_EXPORT"] += 1
    by_url = {}
    by_identity = {}
    ambiguous_urls = set()
    ambiguous_identities = set()
    consumed_attestations = set()
    for entry in entries:
        url = entry["export_url"]
        urn = entry["entity_urn"]
        export_identity = _safe_identity(url)
        first_party_identity = _safe_identity(entry["first_party_url"])
        activity_url = entry["activity_url"]
        attestation_hash = entry["attestation_sha256"]
        if activity_url is None and attestation_hash is None:
            valid = bool(export_identity and first_party_identity and urn == export_identity == first_party_identity)
        else:
            proof = attested.get(url)
            valid = bool(isinstance(activity_url, str) and ACTIVITY_RE.fullmatch(activity_url) and
                         export_identity is None and first_party_identity == urn and
                         isinstance(attestation_hash, str) and
                         attestation_hash == expected_attestation_sha256 and proof and
                         proof["activity_url"] == activity_url and proof["entity_urn"] == urn and
                         url == activity_url)
            if valid:
                consumed_attestations.add(url)
        if not valid:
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
    if set(attested) != consumed_attestations:
        exclusions["UNMATCHED_ATTESTATION"] += len(set(attested) - consumed_attestations)

    seen_urls = set()
    seen_urns = set()
    for row in rows[1:]:
        if len(row) > len(descriptor["headers"]):
            exclusions["ROW_SCHEMA_DRIFT"] += 1
            continue
        url_index = descriptor["headers"].index(descriptor["url_header"])
        url = row[url_index] if len(row) > url_index else ""
        urn = _safe_identity(url)
        if urn is None and ACTIVITY_RE.fullmatch(url):
            urn = by_url.get(url)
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
    # Every exclusion invalidates the entire candidate, including otherwise matched rows.
    if exclusions:
        counts["matched"] = 0
        counts["excluded"] = counts["export_rows"]
    return _safe_result(counts, exclusions, source_bound=True, schema_bound=True,
                        map_bound=True, interval_valid=True, flags_disabled=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Local aggregate LinkedIn identity reconciliation")
    parser.add_argument("--workbook", required=True)
    parser.add_argument("--identity-map", required=True)
    parser.add_argument("--schema-descriptor", required=True)
    parser.add_argument("--expected-source-sha256", required=True)
    parser.add_argument("--expected-schema-sha256", required=True)
    parser.add_argument("--expected-map-sha256", required=True)
    parser.add_argument("--attestation")
    parser.add_argument("--expected-attestation-sha256")
    parser.add_argument("--acquisition-start", required=True)
    parser.add_argument("--acquisition-end", required=True)
    args = parser.parse_args(argv)
    try:
        workbook = Path(args.workbook).read_bytes()
        identity_map = Path(args.identity_map).read_bytes()
        schema_descriptor = Path(args.schema_descriptor).read_bytes()
        attestation = Path(args.attestation).read_bytes() if args.attestation else None
    except Exception:
        print(json.dumps(_safe_result(Counter(), Counter({"INPUT_UNREADABLE": 1}),
                                      source_bound=False, schema_bound=False, map_bound=False,
                                      interval_valid=False, flags_disabled=True), sort_keys=True))
        return 2
    result = reconcile(workbook, identity_map, schema_descriptor,
                       expected_source_sha256=args.expected_source_sha256,
                       expected_schema_sha256=args.expected_schema_sha256,
                       expected_map_sha256=args.expected_map_sha256,
                       attestation=attestation,
                       expected_attestation_sha256=args.expected_attestation_sha256,
                       acquisition_start=args.acquisition_start,
                       acquisition_end=args.acquisition_end,
                       flags=dict.fromkeys(FORBIDDEN_FLAGS, False))
    print(json.dumps(result, sort_keys=True))
    return 0 if not result["exclusions"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
