"""Regression checks for portable metadata and receipt/input boundaries."""

import json
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))
from aaiaw_kit.bundle import render_bundle, validate_skill
from aaiaw_kit.core import KitError, parse_json, write_receipt


class CoreBoundaryTests(unittest.TestCase):
    def test_authored_skills_use_valid_quoted_yaml_metadata(self):
        for name in ("aaiaw-work", "aaiaw-advice"):
            content = (ROOT / "skills" / name / "SKILL.md").read_bytes().replace(b"\r\n", b"\n")
            validate_skill(content, name)
            validate_skill(content.replace(b"\n", b"\r\n"), name)
        bad = b"---\nname: aaiaw-work\ndescription: A workflow: with an ambiguous colon\n---\nBody\n"
        with self.assertRaises(KitError):
            validate_skill(bad, "aaiaw-work")
        with self.assertRaises(KitError):
            validate_skill(b'---\nname: aaiaw-work\n"missing-key"\n---\nBody\n', "aaiaw-work")

    def test_windows_utf8_bom_is_accepted_but_nonfinite_json_is_not(self):
        self.assertEqual(parse_json('\ufeff{"task_revision":1}'), {"task_revision": 1})
        for text in ('{"value":NaN}', '{"value":1e9999}', '{"value":1,"value":2}'):
            with self.subTest(text=text):
                with self.assertRaises(KitError):
                    parse_json(text)

    def test_foreign_pending_receipt_is_never_deleted(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "record.json"
            pending = Path(directory) / "record.json.pending"
            pending.write_text("Preserve another writer.", encoding="utf-8")
            with self.assertRaises(KitError):
                write_receipt(target, {"count": 1})
            self.assertEqual(pending.read_text(), "Preserve another writer.")
            self.assertFalse(target.exists())

    def test_receipt_write_is_json_and_replaces_only_its_destination(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "record.json"
            write_receipt(target, {"count": None})
            write_receipt(target, {"count": 12})
            self.assertEqual(json.loads(target.read_text()), {"count": 12})
            self.assertFalse(target.with_suffix(".json.pending").exists())

    def test_bundle_contains_supervisor_and_excludes_development_traces(self):
        files = render_bundle(["codex", "claude_code"])
        self.assertIn(".aaiaw-kit/runtime/aaiaw_kit/process_supervisor.py", files)
        self.assertFalse(any("/tests/" in path or "/validation/" in path or "/runs/" in path
                             for path in files))


if __name__ == "__main__":
    unittest.main()
