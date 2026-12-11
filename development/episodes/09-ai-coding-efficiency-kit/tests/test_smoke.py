"""Disposable live-smoke failure evidence without model calls or raw content."""

import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))
from aaiaw_kit.accounting import normalize_trace
from aaiaw_kit.core import KitError

spec = importlib.util.spec_from_file_location("aaiaw_smoke", ROOT / "tools/smoke.py")
smoke_tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke_tool)


class SmokeEvidenceTests(unittest.TestCase):
    def test_failed_worker_preserves_diagnostics_without_raw_output_or_advisor(self):
        def failed_worker(project, task, client, **kwargs):
            directory = project / ".aaiaw-kit/runs/fictional-failure"
            directory.mkdir(parents=True)
            receipt = {
                "returncode": 1, "timed_out": False, "output_limited": False,
                "client_version": "fictional", "elapsed_ms": 4,
                "diagnostics": ["Client failure hint: network."],
                "stdout": "PRIVATE-RAW-CONTENT", "stderr": "PRIVATE-RAW-CONTENT",
                "usage": normalize_trace(
                    "codex", "", scope_id="fictional", role="orchestrator",
                    requested_model="fictional", fresh_session=True,
                ),
            }
            (directory / "orchestrator-1.json").write_text(json.dumps(receipt), encoding="utf-8")
            (directory / "run.json").write_text('{"status":"failed"}', encoding="utf-8")
            return {
                "run_record": ".aaiaw-kit/runs/fictional-failure/run.json",
                "execution_status": "failed", "advisor_attempts": 0,
            }

        with mock.patch.object(smoke_tool, "run_task", side_effect=failed_worker), \
                mock.patch.object(smoke_tool, "advise") as advisor:
            result = smoke_tool.smoke("codex", live=True)
        advisor.assert_not_called()
        self.assertEqual(result["status"], "worker_check_failed")
        self.assertEqual(result["client_invocation_attempts"], 1)
        self.assertEqual(result["worker"]["execution"]["returncode"], 1)
        self.assertEqual(result["worker"]["execution"]["diagnostics"], ["Client failure hint: network."])
        self.assertNotIn("PRIVATE-RAW-CONTENT", json.dumps(result))

    def test_preflight_exception_is_redacted_and_stops_before_advice(self):
        with mock.patch.object(smoke_tool, "run_task", side_effect=KitError("PRIVATE-RAW-CONTENT")), \
                mock.patch.object(smoke_tool, "advise") as advisor:
            result = smoke_tool.smoke("codex", live=True)
        advisor.assert_not_called()
        self.assertEqual(result["status"], "blocked")
        self.assertEqual(result["error_type"], "KitError")
        self.assertNotIn("PRIVATE-RAW-CONTENT", json.dumps(result))


if __name__ == "__main__":
    unittest.main()
