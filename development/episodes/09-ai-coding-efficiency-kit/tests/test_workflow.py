"""Offline workflow integration with temporary installs and synthetic CLI output.

The fake events are constructed only in test memory. No model is invoked and no
test receipt is retained as compatibility or savings evidence.
"""

import contextlib
import copy
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import tomllib
import unittest
from unittest import mock


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))
from aaiaw_kit import __version__, cli, core, workflow
from aaiaw_kit.bundle import render_bundle
from aaiaw_kit.install import install_bundle, inspect_installation


class WorkflowIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.project = Path(self.temporary.name) / "fictional-project"
        self.project.mkdir()
        (self.project / "src").mkdir()
        (self.project / "src/labels.py").write_text("LABEL = 'Availablity'\n")
        (self.project / "AGENTS.md").write_text("Preserve the fictional catalog behavior.\n")
        (self.project / "src/AGENTS.md").write_text("Keep public label names accessible.\n")
        (self.project / "unrelated").mkdir()
        (self.project / "unrelated/AGENTS.md").write_text("UNRELATED_INSTRUCTION_SENTINEL\n")
        self.task = {
            "schema_version": "1.0", "task_id": "synthetic-label-task", "task_revision": 1,
            "goal": "Correct the fictional label spelling.",
            "profile": "simple", "owner_role": "orchestrator",
            "scope": {"read_paths": ["src"], "write_paths": ["src/labels.py"]},
            "constraints": ["Preserve unrelated content."],
            "acceptance": ["The label spells Availability."],
            "context": {"evidence_paths": ["src/labels.py"], "decisions": []},
            "verification": {"commands": [], "expected": ["Inspect the resulting label."]},
            "stop_if": ["The required outcome is unclear."],
        }
        self.bundle = render_bundle(["codex", "claude_code"])
        install_bundle(self.project, self.bundle, version=__version__, clients=["codex", "claude_code"])
        environment = mock.patch.dict(os.environ, {}, clear=False)
        environment.start()
        self.addCleanup(environment.stop)
        for key in list(os.environ):
            if key.startswith("AAIAW_"):
                del os.environ[key]
        self.probe = mock.patch.object(
            workflow, "probe_client",
            return_value={"ready_for_worker": True, "ready_for_advisor": True,
                          "issues": [], "client_version": "synthetic-client"},
        )
        self.probe_mock = self.probe.start()
        self.addCleanup(self.probe.stop)

    def advice(self, task=None):
        task = self.task if task is None else task
        return {
            "schema_version": "1.0", "task_id": task["task_id"],
            "task_revision": task["task_revision"], "decision": "proceed",
            "summary": "The provided fictional evidence supports the bounded edit.",
            "question": None,
            "evidence": [{"path": "src/labels.py", "finding": "The label contains the described spelling."}],
            "recommended_changes": [], "escalation": None,
        }

    def execution(self, output="SYNTHETIC_FINAL_OUTPUT_SENTINEL", *, client="codex",
                  returncode=0, timed_out=False, output_limited=False, terminal="completed",
                  counters=True):
        if client == "codex":
            events = [
                {"type": "thread.started", "thread_id": "synthetic-session"},
                {"type": "turn.started"},
                {"type": "item.completed", "item": {
                    "type": "agent_message", "text": json.dumps(output) if isinstance(output, dict) else output,
                }},
                {"type": "turn.completed" if terminal == "completed" else "turn.failed",
                 "event_id": "synthetic-terminal"},
            ]
            if counters:
                events[-1]["usage"] = {
                    "input_tokens": 120, "cached_input_tokens": 20,
                    "output_tokens": 30, "reasoning_output_tokens": 7,
                }
            stdout = "\n".join(json.dumps(event) for event in events) + "\n"
        else:
            event = {
                "type": "result", "subtype": "success" if terminal == "completed" else "error_max_turns",
                "is_error": terminal != "completed", "session_id": "synthetic-session",
                "uuid": "synthetic-result",
                "structured_output": output if isinstance(output, dict) else None,
                "result": output if isinstance(output, str) else "",
            }
            if counters:
                event["modelUsage"] = {"claude-opus-synthetic": {
                    "inputTokens": 120, "outputTokens": 30,
                    "cacheReadInputTokens": 20, "cacheCreationInputTokens": 0,
                }}
            stdout = json.dumps(event)
        return {
            "stdout": stdout, "stderr": "", "returncode": returncode,
            "timed_out": timed_out, "output_limited": output_limited,
            "elapsed_ms": 5, "client_version": "synthetic-client",
            "diagnostics": [],
        }

    def read(self, relative):
        return json.loads((self.project / relative).read_text())

    def files_snapshot(self):
        return {path.relative_to(self.project).as_posix(): path.read_bytes()
                for path in self.project.rglob("*") if path.is_file()}

    def test_managed_worker_can_finish_without_an_advisor(self):
        with mock.patch.object(workflow, "run_client", return_value=self.execution()) as run:
            result = workflow.run_task(self.project, self.task, "codex")
        self.assertEqual(run.call_count, 1)
        self.assertEqual(run.call_args.kwargs["role"], "orchestrator")
        self.assertEqual(result["execution_status"], "completed")
        self.assertEqual(result["advisor_attempts"], 0)
        self.assertEqual(result["result"], "SYNTHETIC_FINAL_OUTPUT_SENTINEL")
        record = self.read(result["run_record"])
        self.assertEqual(record["status"], "incomplete")
        self.assertEqual(record["verification"]["status"], "not_run")
        self.assertEqual(record["accounting"]["completeness"], "partial")
        self.assertIsNone(record["cost"]["amount"])
        self.assertEqual(record["models"][0]["normalized_tokens"]["output"], 30)
        for path in (self.project / ".aaiaw-kit/runs").rglob("*.json"):
            self.assertNotIn("SYNTHETIC_FINAL_OUTPUT_SENTINEL", path.read_text())
        self.assertEqual(inspect_installation(self.project)["status"], "intact")

    def test_managed_advisor_receipt_is_linked_and_counted_once(self):
        calls = []

        def fake_run(client, **kwargs):
            calls.append(kwargs["role"])
            if kwargs["role"] == "advisor":
                return self.execution(self.advice())
            with mock.patch.dict(os.environ, kwargs["env_updates"]):
                advice = workflow.advise(self.project, self.task, client, "Is this local edit sufficient?")
                self.assertEqual(advice["status"], "advice_returned")
                self.assertTrue(advice["receipt"].startswith(
                    Path(kwargs["env_updates"]["AAIAW_RUN_DIR"]).relative_to(self.project).as_posix()
                ))
            return self.execution()

        with mock.patch.object(workflow, "run_client", side_effect=fake_run):
            result = workflow.run_task(self.project, self.task, "codex")
        self.assertEqual(calls, ["orchestrator", "advisor"])
        self.assertEqual(result["advisor_attempts"], 1)
        self.assertEqual(set(result["receipts"]), {"orchestrator-1.json", "advisor-1.json"})
        record = self.read(result["run_record"])
        self.assertEqual([model["roles"] for model in record["models"]], [["orchestrator"], ["advisor"]])
        scopes = [model["raw_usage"][0]["scope_id"] for model in record["models"]]
        self.assertEqual(len(set(scopes)), 2)

    def test_standalone_followup_requires_changed_evidence_and_has_one_allowance(self):
        with mock.patch.object(workflow, "run_client", return_value=self.execution(self.advice())) as run:
            self.assertEqual(workflow.advise(self.project, self.task, "codex", "Check the edit.")["status"],
                             "advice_returned")
            with self.assertRaises(core.KitError):
                workflow.advise(self.project, self.task, "codex", "Another question.")
            with self.assertRaises(core.KitError):
                workflow.advise(self.project, self.task, "codex", "Another question.", follow_up=True)
            (self.project / "src/labels.py").write_text("LABEL = 'Availability'\n")
            self.assertEqual(
                workflow.advise(self.project, self.task, "codex", "Check this new evidence.", follow_up=True)["status"],
                "advice_returned",
            )
            (self.project / "src/labels.py").write_text("LABEL = 'Availability now'\n")
            with self.assertRaises(core.KitError):
                workflow.advise(self.project, self.task, "codex", "A third review.", follow_up=True)
        self.assertEqual(run.call_count, 2)

    def test_invalid_profiles_stop_before_client_calls_or_receipt_creation(self):
        for profile in ("advanced", "super-saver"):
            with self.subTest(profile=profile):
                task = copy.deepcopy(self.task)
                task["profile"] = profile
                with mock.patch.object(workflow, "run_client") as run:
                    with self.assertRaises(core.KitError):
                        workflow.run_task(self.project, task, "codex")
                    with self.assertRaises(core.KitError):
                        workflow.advise(self.project, task, "codex", "Question.")
                run.assert_not_called()
        self.probe_mock.assert_not_called()
        self.assertFalse((self.project / ".aaiaw-kit/runs").exists())

    def test_invalid_and_stale_advice_is_not_returned_to_the_worker(self):
        for kind in ("malformed", "wrong_id", "stale_revision", "escalation"):
            with self.subTest(kind=kind):
                task = copy.deepcopy(self.task)
                task["task_id"] += "-" + kind
                advice = self.advice(task)
                if kind == "malformed":
                    advice = "not valid JSON"
                elif kind == "wrong_id":
                    advice["task_id"] = "different-assignment"
                elif kind == "stale_revision":
                    advice["task_revision"] = 2
                else:
                    advice.update(decision="escalate", question="A specialist question",
                                  escalation={"reason": "Synthetic recommendation", "requested_role": "escalation"})
                with mock.patch.object(workflow, "run_client", return_value=self.execution(advice)) as run:
                    result = workflow.advise(self.project, task, "codex", "Inspect this task.")
                self.assertEqual(result["status"], "invalid_advice")
                self.assertIsNone(result["advice"])
                self.assertEqual(run.call_count, 1)
                self.assertTrue((self.project / result["receipt"]).is_file())

    def test_inherited_task_identity_and_advisor_nesting_are_checked(self):
        directory = self.project / ".aaiaw-kit/runs/run-synthetic"
        for updates in (
            {"AAIAW_ROLE": "advisor"},
            {"AAIAW_RUN_DIR": str(directory), "AAIAW_TASK_ID": "different",
             "AAIAW_TASK_REVISION": "1"},
            {"AAIAW_RUN_DIR": str(directory), "AAIAW_TASK_ID": self.task["task_id"],
             "AAIAW_TASK_REVISION": "2"},
        ):
            with self.subTest(updates=updates), mock.patch.dict(os.environ, updates):
                with mock.patch.object(workflow, "run_client") as run:
                    with self.assertRaises(core.KitError):
                        workflow.advise(self.project, self.task, "codex", "Inspect.")
                    run.assert_not_called()

    def test_failed_or_timed_out_worker_retains_available_usage(self):
        for timed_out in (False, True):
            with self.subTest(timed_out=timed_out):
                execution = self.execution(returncode=124 if timed_out else 1,
                                           timed_out=timed_out, terminal="failed")
                with mock.patch.object(workflow, "run_client", return_value=execution):
                    result = workflow.run_task(self.project, self.task, "codex")
                self.assertEqual(result["execution_status"], "failed")
                record = self.read(result["run_record"])
                self.assertEqual(record["status"], "failed")
                self.assertEqual(record["models"][0]["normalized_tokens"]["output"], 30)
                self.assertEqual(record["accounting"]["completeness"], "partial")

    def test_timed_out_advisor_keeps_its_receipt_and_consumes_allowance(self):
        with mock.patch.object(workflow, "run_client", return_value=self.execution(
            self.advice(), returncode=124, timed_out=True, terminal="failed"
        )) as run:
            result = workflow.advise(self.project, self.task, "codex", "Inspect.")
            self.assertEqual(result["status"], "incomplete")
            self.assertIsNone(result["advice"])
            receipt = self.read(result["receipt"])
            self.assertTrue(receipt["timed_out"])
            self.assertEqual(receipt["usage"]["models"][0]["normalized_tokens"]["output"], 30)
            with self.assertRaises(core.KitError):
                workflow.advise(self.project, self.task, "codex", "Retry without evidence.")
        self.assertEqual(run.call_count, 1)

    def test_absent_usage_is_unknown_and_never_reported_as_zero(self):
        with mock.patch.object(workflow, "run_client", return_value=self.execution(counters=False)):
            result = workflow.run_task(self.project, self.task, "codex")
        self.assertEqual(result["usage_completeness"], "unknown")
        record = self.read(result["run_record"])
        self.assertEqual(record["models"][0]["raw_usage"], [])
        self.assertTrue(all(value is None for value in record["models"][0]["normalized_tokens"].values()))
        self.assertIsNone(record["cost"]["amount"])

    def test_cli_previews_do_not_probe_invoke_models_or_create_receipts(self):
        task_path = self.project / "task.json"
        task_path.write_text(json.dumps(self.task))
        before = self.files_snapshot()
        with mock.patch.object(cli, "probe_client") as probe, \
                mock.patch.object(cli, "run_task") as run, mock.patch.object(cli, "advise") as advise:
            for action in ("run", "advise"):
                args = [action, "--project", str(self.project), "--client", "codex",
                        "--task", str(task_path), "--dry-run"]
                if action == "advise":
                    args += ["--question", "Is the bounded change sufficient?"]
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    self.assertEqual(cli.main(args), 0)
                result = json.loads(output.getvalue())
                self.assertEqual(result["status"], "preview_only")
                self.assertEqual(result["model_calls"], 0)
            probe.assert_not_called()
            run.assert_not_called()
            advise.assert_not_called()
        self.assertEqual(self.files_snapshot(), before)

    def test_packet_includes_only_relevant_instructions_and_bounded_evidence(self):
        packet, first_hash = core.make_packet(self.project, self.task, "Inspect this label.")
        self.assertIn("Preserve the fictional catalog behavior.", packet)
        self.assertIn("Keep public label names accessible.", packet)
        self.assertIn("LABEL = 'Availablity'", packet)
        self.assertNotIn("UNRELATED_INSTRUCTION_SENTINEL", packet)
        self.assertEqual(first_hash, core.make_packet(self.project, self.task, "A different question.")[1])
        changed = copy.deepcopy(self.task)
        changed["context"]["evidence_paths"] = ["unrelated/AGENTS.md"]
        with self.assertRaises(core.KitError):
            core.make_packet(self.project, changed, "Inspect this file.")
        (self.project / "src/labels.py").write_text("x" * (core.MAX_PACKET_BYTES + 1))
        with self.assertRaises(core.KitError):
            core.make_packet(self.project, self.task, "Inspect this oversized evidence.")

    def test_excerpt_can_select_a_bounded_range_without_truncating_instructions(self):
        (self.project / "src/labels.py").write_text("first line\n" + "middle\n" * 10000 + "last line\n")
        packet, _ = core.make_packet(self.project, self.task, "Inspect the first two lines.",
                                     ["src/labels.py:1:2"])
        self.assertIn("first line", packet)
        self.assertNotIn("last line", packet)
        self.assertIn("Keep public label names accessible.", packet)
        (self.project / "AGENTS.md").write_text("rules " * 6000)
        with self.assertRaises(core.KitError):
            core.make_packet(self.project, self.task, "Inspect.", ["src/labels.py:1:2"])

    def test_both_client_bundle_is_deterministic_and_installed_configs_parse(self):
        self.assertEqual(self.bundle, render_bundle(["claude_code", "codex"]))
        definition = tomllib.loads((self.project / ".codex/agents/aaiaw-advisor.toml").read_text())
        self.assertEqual(definition["model"], "gpt-6.2-sol")
        self.assertEqual(definition["model_reasoning_effort"], "high")
        claude = (self.project / ".claude/agents/aaiaw-advisor.md").read_text()
        self.assertTrue(claude.startswith("---\n"))
        header, body = claude[4:].split("\n---\n", 1)
        fields = dict(line.split(": ", 1) for line in header.splitlines())
        self.assertEqual(fields["model"], "opus")
        self.assertEqual(fields["effort"], "high")
        self.assertEqual(fields["tools"], "Read, Grep, Glob")
        self.assertIn("Agent", fields["disallowedTools"])
        self.assertTrue(body.strip())
        completed = subprocess.run(
            [sys.executable, "-B", str(self.project / ".aaiaw-kit/kit.py"), "--version"],
            cwd=self.project, capture_output=True, text=True, timeout=10, check=False,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertEqual(completed.stdout.strip(), __version__)
        self.assertEqual(inspect_installation(self.project)["status"], "intact")

    def test_update_without_client_selection_preserves_installed_clients(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            self.assertEqual(cli.main(["update", "--project", str(self.project)]), 0)
        result = json.loads(output.getvalue())
        self.assertEqual(set(result["clients"]), {"codex", "claude_code"})
        self.assertTrue((self.project / ".claude/agents/aaiaw-advisor.md").is_file())
        self.assertTrue((self.project / ".codex/agents/aaiaw-advisor.toml").is_file())

    def test_zero_exit_does_not_hide_failed_terminal_event_or_output_limit(self):
        for execution in (self.execution(terminal="failed"), self.execution(output_limited=True)):
            with self.subTest(execution=execution["output_limited"]):
                with mock.patch.object(workflow, "run_client", return_value=execution):
                    result = workflow.run_task(self.project, self.task, "codex")
                self.assertIn(result["execution_status"], {"failed", "incomplete"})

    def test_error_result_cannot_return_advice_despite_valid_structured_output(self):
        execution = self.execution(self.advice(), client="claude_code", terminal="failed", returncode=0)
        with mock.patch.object(workflow, "run_client", return_value=execution):
            result = workflow.advise(self.project, self.task, "claude_code", "Inspect.")
        self.assertIn(result["status"], {"incomplete", "invalid_advice"})
        self.assertIsNone(result["advice"])

    def test_started_advisor_attempt_without_receipt_is_not_reported_as_zero(self):
        def fake_run(client, **kwargs):
            directory = Path(kwargs["env_updates"]["AAIAW_RUN_DIR"])
            core.write_receipt(directory / "advisor-state.json", {
                "schema_version": "1.0", "task_id": self.task["task_id"],
                "task_revision": 1,
                "attempts": [{"ordinal": "1", "state": "started",
                              "evidence_hash": "0" * 64, "packet_hash": "1" * 64, "packet_bytes": 100}],
            })
            (directory / "advisor.lock").write_text("synthetic interrupted attempt")
            return self.execution()

        with mock.patch.object(workflow, "run_client", side_effect=fake_run):
            result = workflow.run_task(self.project, self.task, "codex")
        self.assertEqual(result["advisor_attempts"], 1)
        self.assertIn(result["execution_status"], {"failed", "incomplete"})


if __name__ == "__main__":
    unittest.main()
