"""Synthetic-only Phase 5N-N regression coverage."""

import contextlib
import hashlib
import io
import json
import socket
import sqlite3
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).parent))
import linkedin_protected_identity_reconciliation as target
URL = "https://www.linkedin.com/posts/synthetic-ugcPost-1234567890-example"
URN = "urn:li:ugcPost:1234567890"
HEADERS = ["synthetic-url", "synthetic-note"]
SHEET = "synthetic-selected"
ACTIVITY_URL = "https://www.linkedin.com/feed/update/urn:li:activity:9876543210"
CANONICAL_URL = URL


def schema_bytes(sheet=SHEET, headers=None, header_row=1):
    value = {"version": target.SCHEMA_VERSION, "sheet_name": sheet,
             "headers": HEADERS if headers is None else headers, "url_header": "synthetic-url",
             "header_row_1based": header_row}
    return json.dumps(value).encode()


def schema_hash(data):
    return hashlib.sha256(json.dumps(json.loads(data), sort_keys=True,
                                     separators=(",", ":")).encode()).hexdigest()


def workbook(*, header=HEADERS, url=URL, selected_name=SHEET, duplicate_sheet=False,
             extra_value="synthetic-safe", no_selected=False, prefix_rows=None):
    prefix_rows = [] if prefix_rows is None else prefix_rows
    sheet_names = [selected_name if not no_selected else "synthetic-other"] + [f"synthetic-aggregate-{i}" for i in range(5)]
    if duplicate_sheet:
        sheet_names[1] = selected_name
    workbook_xml = '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    workbook_xml += "".join(f'<sheet name="{escape(name)}" sheetId="{i}" r:id="rId{i}"/>'
                            for i, name in enumerate(sheet_names, 1)) + "</sheets></workbook>"
    rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    rels += "".join(f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>'
                    for i in range(1, 7)) + "</Relationships>"
    def xml_rows(values):
        body = ""
        for index, row in enumerate(values, 1):
            cells = "".join(f'<c r="{chr(65 + column)}{index}" t="inlineStr"><is><t>{escape(value)}</t></is></c>'
                            for column, value in enumerate(row))
            body += f'<row r="{index}">{cells}</row>'
        return ('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                f'<sheetData>{body}</sheetData></worksheet>')
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("xl/workbook.xml", workbook_xml)
        archive.writestr("xl/_rels/workbook.xml.rels", rels)
        for i in range(1, 7):
            rows = [*prefix_rows, header, [url, extra_value]] if i == 1 else [["unapproved-private-sentinel"], ["secret-never-parse"]]
            archive.writestr(f"xl/worksheets/sheet{i}.xml", xml_rows(rows))
    return buffer.getvalue()


def map_bytes(entries=None):
    if entries is None:
        entries = [map_entry()]
    return json.dumps({"schema_version": target.MAP_VERSION, "entries": entries}).encode()


def map_entry(export_url=URL, first_party_url=URL, entity_urn=URN,
              activity_url=None, attestation_sha256=None):
    return {"export_url": export_url, "first_party_url": first_party_url,
            "activity_url": activity_url, "entity_urn": entity_urn,
            "attestation_sha256": attestation_sha256}


def attestation_bytes(export_url=ACTIVITY_URL, activity_url=ACTIVITY_URL, entity_urn=URN):
    return json.dumps({"version": target.ATTESTATION_VERSION,
                       "provenance_version": "synthetic-operator-attestation-v1",
                       "entries": [{"export_url": export_url, "activity_url": activity_url,
                                    "entity_urn": entity_urn}]}).encode()


def evaluate(source=None, mapping=None, descriptor=None, **changes):
    source = source if source is not None else workbook()
    mapping = mapping if mapping is not None else map_bytes()
    descriptor = descriptor if descriptor is not None else schema_bytes()
    options = dict(expected_source_sha256=hashlib.sha256(source).hexdigest(),
                   expected_schema_sha256=schema_hash(descriptor),
                   expected_map_sha256=hashlib.sha256(mapping).hexdigest(),
                   acquisition_start="2026-11-20T09:00:00-05:00",
                   acquisition_end="2026-11-21T14:00:00Z",
                   flags=dict.fromkeys(target.FORBIDDEN_FLAGS, False))
    options.update(changes)
    return target.reconcile(source, mapping, descriptor, **options)


class ReconciliationTests(unittest.TestCase):
    def test_matching_stays_aggregate_and_unscored(self):
        result = evaluate()
        self.assertEqual(result["counts"], {"export_rows": 1, "map_entries": 1,
                                             "matched": 1, "excluded": 0})
        self.assertEqual(result["exclusions"], {})
        self.assertFalse(result["invariants"]["metric_observation_authoritative"])
        self.assertTrue(result["invariants"]["external_actions_disabled"])
        serialized = json.dumps(result)
        for private in (URL, URN, "1234567890", "synthetic-column", "42"):
            self.assertNotIn(private, serialized)
        self.assertEqual(result, evaluate())

    def test_hash_and_schema_drift_stop_before_reconciliation(self):
        self.assertIn("SOURCE_HASH_DRIFT", evaluate(expected_source_sha256="0" * 64)["exclusions"])
        self.assertIn("MAP_HASH_DRIFT", evaluate(expected_map_sha256="0" * 64)["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(expected_schema_sha256="0" * 64)["exclusions"])
        self.assertIn("HEADER_MISSING", evaluate(workbook(header=["changed"] + HEADERS[1:]))["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(workbook(header=HEADERS + ["extra"]))["exclusions"])

    def test_explicit_sheet_and_header_fail_closed(self):
        self.assertIn("SHEET_MISSING", evaluate(source=workbook(no_selected=True))["exclusions"])
        self.assertIn("SHEET_AMBIGUOUS", evaluate(source=workbook(duplicate_sheet=True))["exclusions"])
        self.assertIn("HEADER_DUPLICATE", evaluate(source=workbook(header=[HEADERS[0]] * 2))["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(descriptor=schema_bytes(),
                                               expected_schema_sha256="0" * 64)["exclusions"])

    def test_hash_bound_header_offset_and_prefix_drift(self):
        private = "private-prefix-never-decoded-or-fingerprinted"
        descriptor = schema_bytes(header_row=3)
        source = workbook(prefix_rows=[[private], ["private-second-prefix"]])
        result = evaluate(source=source, descriptor=descriptor)
        self.assertEqual(result["counts"]["matched"], 1)
        self.assertEqual(result, evaluate(source=workbook(prefix_rows=[["different-private"],
                                                          ["different-second"]]), descriptor=descriptor))
        self.assertNotIn(private, json.dumps(result))
        self.assertIn("SCHEMA_DRIFT", evaluate(source=source, descriptor=schema_bytes(header_row=2),
                                                expected_schema_sha256=schema_hash(descriptor))["exclusions"])
        self.assertIn("HEADER_MISSING", evaluate(descriptor=descriptor)["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(descriptor=schema_bytes(header_row=0))["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(descriptor=schema_bytes(header_row=101))["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(descriptor=schema_bytes(header_row=True))["exclusions"])
        self.assertIn("HEADER_DUPLICATE", evaluate(source=workbook(prefix_rows=[[private], ["second"]],
                                                    header=[HEADERS[0]] * 2), descriptor=descriptor)["exclusions"])
        self.assertIn("PREFIX_SHAPE_DRIFT", evaluate(source=workbook(prefix_rows=[[], ["second"]]),
                                                      descriptor=descriptor)["exclusions"])

    def test_attested_activity_exact_binding_and_fail_closed_drift(self):
        packet = attestation_bytes()
        digest = hashlib.sha256(packet).hexdigest()
        entry = map_entry(export_url=ACTIVITY_URL, first_party_url=CANONICAL_URL,
                          activity_url=ACTIVITY_URL, attestation_sha256=digest)
        source = workbook(url=ACTIVITY_URL)
        mapping = map_bytes([entry])
        options = dict(source=source, mapping=mapping, attestation=packet,
                       expected_attestation_sha256=digest)
        good = evaluate(**options)
        self.assertEqual(good["counts"]["matched"], 1)
        self.assertEqual(good, evaluate(**options))
        for secret in (ACTIVITY_URL, CANONICAL_URL, URN, "9876543210"):
            self.assertNotIn(secret, json.dumps(good))
        self.assertIn("ATTESTATION_HASH_DRIFT", evaluate(**{**options,
                      "expected_attestation_sha256": "0" * 64})["exclusions"])
        self.assertIn("MAP_HASH_DRIFT", evaluate(**{**options,
                      "expected_map_sha256": "0" * 64})["exclusions"])
        self.assertIn("SOURCE_HASH_DRIFT", evaluate(**{**options,
                      "expected_source_sha256": "0" * 64})["exclusions"])
        self.assertIn("SCHEMA_DRIFT", evaluate(**{**options,
                      "expected_schema_sha256": "0" * 64})["exclusions"])
        self.assertIn("MAP_IDENTITY_CONFLICT", evaluate(source=source, mapping=mapping)["exclusions"])
        self.assertIn("MAP_IDENTITY_CONFLICT", evaluate(source=source, mapping=map_bytes([
            map_entry(export_url=ACTIVITY_URL, first_party_url=CANONICAL_URL,
                      activity_url=ACTIVITY_URL, attestation_sha256=None)]),
            attestation=packet, expected_attestation_sha256=digest)["exclusions"])
        self.assertIn("MAP_IDENTITY_CONFLICT", evaluate(source=source, mapping=map_bytes([
            map_entry(export_url=ACTIVITY_URL, first_party_url=CANONICAL_URL,
                      activity_url=ACTIVITY_URL, entity_urn="urn:li:share:9876543210",
                      attestation_sha256=digest)]), attestation=packet,
            expected_attestation_sha256=digest)["exclusions"])
        self.assertIn("DUPLICATE_OR_CONFLICTING_MAP", evaluate(source=source,
            mapping=map_bytes([entry, entry]), attestation=packet,
            expected_attestation_sha256=digest)["exclusions"])
        duplicate_packet = json.dumps({"version": target.ATTESTATION_VERSION,
            "provenance_version": "synthetic-operator-attestation-v1",
            "entries": [json.loads(packet)["entries"][0]] * 2}).encode()
        self.assertIn("ATTESTATION_SCHEMA_DRIFT", evaluate(source=source, mapping=mapping,
            attestation=duplicate_packet,
            expected_attestation_sha256=hashlib.sha256(duplicate_packet).hexdigest())["exclusions"])
        self.assertIn("ATTESTATION_SCHEMA_DRIFT", evaluate(source=source, mapping=mapping,
            attestation=attestation_bytes(entity_urn="urn:li:activity:9876543210"),
            expected_attestation_sha256=hashlib.sha256(
                attestation_bytes(entity_urn="urn:li:activity:9876543210")).hexdigest())["exclusions"])
        with patch("socket.socket", side_effect=AssertionError("network")), \
             patch("sqlite3.connect", side_effect=AssertionError("database")), \
             patch.object(Path, "write_bytes", side_effect=AssertionError("write")), \
             patch.object(Path, "write_text", side_effect=AssertionError("write")):
            self.assertEqual(evaluate(**options)["counts"]["matched"], 1)
        with patch.object(target, "_attestations", side_effect=ValueError("private attestation")):
            redacted = evaluate(**options)
        self.assertEqual(redacted["exclusions"], {"ATTESTATION_SCHEMA_DRIFT": 1})
        self.assertNotIn("private attestation", json.dumps(redacted))

    def test_unselected_worksheets_are_not_opened(self):
        original = zipfile.ZipFile.read
        opened = []
        def tracking(archive, name, *args, **kwargs):
            opened.append(name)
            if isinstance(name, str) and name.startswith("xl/worksheets/") and name != "xl/worksheets/sheet1.xml":
                raise AssertionError("unselected worksheet opened")
            return original(archive, name, *args, **kwargs)
        with patch.object(zipfile.ZipFile, "read", tracking):
            self.assertEqual(evaluate()["counts"]["matched"], 1)
        self.assertEqual([name for name in opened if name.startswith("xl/worksheets/")],
                         ["xl/worksheets/sheet1.xml"])

    def test_missing_duplicate_conflict_and_malformed(self):
        self.assertIn("MISSING_IDENTITY", evaluate(mapping=map_bytes([]))["exclusions"])
        duplicate = evaluate(mapping=map_bytes([map_entry()] * 2))
        self.assertIn("DUPLICATE_OR_CONFLICTING_MAP", duplicate["exclusions"])
        self.assertEqual(duplicate["counts"]["matched"], 0)
        conflicting = evaluate(mapping=map_bytes([map_entry(entity_urn="urn:li:share:1234567890")]))
        self.assertIn("MAP_IDENTITY_CONFLICT", conflicting["exclusions"])
        self.assertEqual(conflicting["counts"]["matched"], 0)
        malformed = evaluate(source=workbook(url="https://www.linkedin.com/feed/update/urn:li:activity:123"))
        self.assertIn("MALFORMED_EXPORT_URL", malformed["exclusions"])
        duplicate_keys = b'{"schema_version":"x","schema_version":"y","entries":[]}'
        self.assertIn("MAP_SCHEMA_DRIFT", evaluate(mapping=duplicate_keys)["exclusions"])

    def test_acquisition_is_not_observation_authority(self):
        valid = evaluate(acquisition_start="2020-01-01T23:00:00-07:00",
                         acquisition_end="2020-01-02T06:00:00Z")
        self.assertTrue(valid["invariants"]["acquisition_interval_valid"])
        self.assertFalse(valid["invariants"]["metric_observation_authoritative"])
        for start, end in (("2026-11-22T00:00:00Z", "2026-11-21T00:00:00Z"),
                           ("2026-11-20T00:00:00", "2026-11-21T00:00:00Z"),
                           ("2026-11-20", "2026-11-21T00:00:00Z"),
                           ("bad", "2026-11-21T00:00:00Z")):
            invalid = evaluate(acquisition_start=start, acquisition_end=end)
            self.assertIn("ACQUISITION_INTERVAL_INVALID", invalid["exclusions"])
            self.assertEqual(invalid["counts"]["export_rows"], 0)

    def test_every_external_flag_blocks(self):
        for name in target.FORBIDDEN_FLAGS:
            with self.subTest(name=name):
                flags = dict.fromkeys(target.FORBIDDEN_FLAGS, False)
                flags[name] = True
                result = evaluate(flags=flags)
                self.assertIn("EXTERNAL_ACTION_FLAG", result["exclusions"])
                self.assertEqual(result["counts"]["matched"], 0)

    def test_exception_redaction_and_zero_io(self):
        source, mapping = workbook(), map_bytes()
        with patch.object(target, "_selected_rows", side_effect=ValueError("private post copy")):
            result = evaluate(source, mapping)
        self.assertEqual(result["exclusions"], {"SCHEMA_DRIFT": 1})
        self.assertNotIn("private post copy", json.dumps(result))
        with patch("socket.socket", side_effect=AssertionError("network")), \
             patch("sqlite3.connect", side_effect=AssertionError("database")), \
             patch.object(Path, "write_bytes", side_effect=AssertionError("write")), \
             patch.object(Path, "write_text", side_effect=AssertionError("write")):
            self.assertEqual(evaluate(source, mapping)["counts"]["matched"], 1)

    def test_cli_stdout_stderr_and_no_persisted_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source_path = root / "private-copy-and-metrics.xlsx"
            map_path = root / "private-identifiers.json"
            schema_path = root / "synthetic-schema.json"
            source_path.write_bytes(workbook())
            map_path.write_bytes(map_bytes())
            schema_path.write_bytes(schema_bytes())
            before = {path.name for path in root.iterdir()}
            args = ["--workbook", str(source_path), "--identity-map", str(map_path),
                    "--schema-descriptor", str(schema_path),
                    "--expected-source-sha256", hashlib.sha256(source_path.read_bytes()).hexdigest(),
                    "--expected-schema-sha256", schema_hash(schema_path.read_bytes()),
                    "--expected-map-sha256", hashlib.sha256(map_path.read_bytes()).hexdigest(),
                    "--acquisition-start", "2026-11-20T09:00:00-05:00",
                    "--acquisition-end", "2026-11-21T14:00:00Z"]
            stdout, stderr = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                self.assertEqual(target.main(args), 0)
            self.assertEqual(stderr.getvalue(), "")
            self.assertEqual(before, {path.name for path in root.iterdir()})
            self.assertNotIn(str(root), stdout.getvalue())
            self.assertNotIn(URL, stdout.getvalue())
            self.assertNotIn(URN, stdout.getvalue())
            with patch.object(Path, "read_bytes", side_effect=OSError("private credentials")), \
                 contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
                self.assertEqual(target.main(args), 2)
            self.assertNotIn("credentials", stdout.getvalue() + stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
