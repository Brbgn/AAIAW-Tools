"""Offline contract checks. Numeric fixtures are synthetic, never model measurements."""

import copy
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest


FOUNDATION = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "aaiaw_efficiency_validator", FOUNDATION / "tools" / "validate.py"
)
assert SPEC is not None and SPEC.loader is not None
validator = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = validator
SPEC.loader.exec_module(validator)


class ContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.policy = validator.load_json(FOUNDATION / "policy" / "profiles.json")
        cls.task = validator.load_json(FOUNDATION / "examples" / "task.example.json")
        cls.unmeasured = validator.load_json(
            FOUNDATION / "examples" / "run-unmeasured.example.json"
        )
        cls.advice = validator.load_json(
            FOUNDATION / "examples" / "advice.example.json"
        )
        cls.escalation = validator.load_json(
            FOUNDATION / "examples" / "advice-escalation.example.json"
        )

    def errors(self, kind, record, task=None):
        return validator.validate_contract(
            kind, record, self.policy, self.task if task is None else task
        )

    def synthetic_run(self):
        """Construct an in-memory execution-shaped fixture without calling a model."""
        run = copy.deepcopy(self.unmeasured)
        run.update(
            run_id="synthetic-test-run",
            evidence_kind="measured",
            status="success",
        )
        run["client"]["version"] = "synthetic-test-version"
        model = run["models"][0]
        model.update(
            actual_model=model["requested_model"],
            actual_effort="high",
            completeness="complete",
        )
        model["raw_usage"] = [
            {
                "record_id": "synthetic-event-1",
                "scope_id": "openai/synthetic-session/gpt-6.1-terra",
                "counter_kind": "delta",
                "baseline_record_id": None,
                "source": "synthetic.fixture.v1",
                "source_mode": "agent_events",
                "counts": {
                    "input_tokens": 140,
                    "cached_input_tokens": 40,
                    "cache_write_tokens": 0,
                    "output_tokens": 30,
                    "reasoning_output_tokens": 10,
                },
            }
        ]
        model["normalized_tokens"] = {
            "uncached_input": 100,
            "cache_read_input": 40,
            "cache_write_input": 0,
            "output": 30,
            "reasoning_output": 10,
        }
        run["accounting"] = {
            "scope": "whole_tree",
            "source_mode": "agent_events",
            "completeness": "complete",
            "deduplicated": True,
            "fresh_session": True,
            "method": "synthetic-fixture-v1",
        }
        run["verification"] = {
            "status": "passed",
            "evidence": ["fixtures/synthetic-verification.txt"],
        }
        return run

    def synthetic_cumulative_run(self):
        run = self.synthetic_run()
        run["accounting"]["fresh_session"] = False
        first = copy.deepcopy(run["models"][0]["raw_usage"][0])
        first.update(record_id="synthetic-baseline", counter_kind="cumulative")
        first["counts"] = {
            "input_tokens": 100,
            "cached_input_tokens": 20,
            "cache_write_tokens": 0,
            "output_tokens": 10,
            "reasoning_output_tokens": 4,
        }
        last = copy.deepcopy(first)
        last.update(
            record_id="synthetic-terminal",
            baseline_record_id="synthetic-baseline",
        )
        last["counts"] = {
            "input_tokens": 240,
            "cached_input_tokens": 60,
            "cache_write_tokens": 0,
            "output_tokens": 40,
            "reasoning_output_tokens": 14,
        }
        run["models"][0]["raw_usage"] = [first, last]
        return run

    def test_checked_in_example_shapes_and_policy_are_valid(self):
        self.assertEqual(validator.validate_policy(self.policy), [])
        self.assertEqual(self.errors("task", self.task), [])
        self.assertEqual(self.errors("advice", self.advice), [])
        self.assertEqual(self.errors("run", self.unmeasured), [])

    def test_synthetic_complete_run_is_valid(self):
        self.assertEqual(self.errors("run", self.synthetic_run()), [])

    def test_not_run_cannot_report_zero_usage_or_cost(self):
        for field in ("uncached_input", "output", "reasoning_output"):
            with self.subTest(field=field):
                run = copy.deepcopy(self.unmeasured)
                run["models"][0]["normalized_tokens"][field] = 0
                self.assertTrue(self.errors("run", run))
        run = copy.deepcopy(self.unmeasured)
        run["cost"]["amount"] = 0
        self.assertTrue(self.errors("run", run))

    def test_not_run_cannot_carry_raw_measurements(self):
        run = copy.deepcopy(self.unmeasured)
        run["models"][0]["raw_usage"] = self.synthetic_run()["models"][0]["raw_usage"]
        self.assertTrue(self.errors("run", run))

    def test_success_requires_observed_model_effort_and_client(self):
        for location, key in (
            ("model", "actual_model"),
            ("model", "actual_effort"),
            ("client", "version"),
        ):
            with self.subTest(key=key):
                run = self.synthetic_run()
                target = run["models"][0] if location == "model" else run["client"]
                target[key] = None
                self.assertTrue(self.errors("run", run))

    def test_success_cannot_hide_exact_model_or_effort_substitution(self):
        for key, value in (("actual_model", "gpt-6.2-sol"), ("actual_effort", "low")):
            with self.subTest(key=key):
                run = self.synthetic_run()
                run["models"][0][key] = value
                self.assertTrue(self.errors("run", run))

    def test_noninteger_negative_boolean_and_unsafe_counts_are_rejected(self):
        for value in (True, False, -1, 0.5, 9007199254740992):
            for location in ("raw", "normalized"):
                with self.subTest(value=value, location=location):
                    run = self.synthetic_run()
                    model = run["models"][0]
                    target = (
                        model["raw_usage"][0]["counts"]
                        if location == "raw"
                        else model["normalized_tokens"]
                    )
                    target["output_tokens" if location == "raw" else "output"] = value
                    self.assertTrue(self.errors("run", run))

    def test_raw_usage_rejects_transcript_content(self):
        run = self.synthetic_run()
        run["models"][0]["raw_usage"][0]["counts"]["prompt"] = "synthetic text"
        self.assertTrue(self.errors("run", run))

    def test_mixed_tree_and_leaf_sources_are_rejected(self):
        run = self.synthetic_run()
        tree = copy.deepcopy(run["models"][0]["raw_usage"][0])
        tree.update(record_id="synthetic-tree-event", source_mode="provider_tree_totals")
        run["models"][0]["raw_usage"].append(tree)
        self.assertTrue(self.errors("run", run))

    def test_duplicate_raw_identity_is_rejected(self):
        for conflicting in (False, True):
            with self.subTest(conflicting=conflicting):
                run = self.synthetic_run()
                duplicate = copy.deepcopy(run["models"][0]["raw_usage"][0])
                if conflicting:
                    duplicate["counts"]["output_tokens"] += 1
                run["models"][0]["raw_usage"].append(duplicate)
                self.assertTrue(self.errors("run", run))

    def test_same_event_id_in_distinct_model_scopes_is_valid(self):
        run = self.synthetic_run()
        advisor = copy.deepcopy(run["models"][0])
        advisor.update(
            roles=["advisor"], requested_model="gpt-6.2-sol", actual_model="gpt-6.2-sol"
        )
        advisor["raw_usage"][0]["scope_id"] = "openai/synthetic-session/gpt-6.2-sol"
        run["models"].append(advisor)
        self.assertEqual(self.errors("run", run), [])

    def test_valid_resumed_cumulative_chain_is_accepted(self):
        self.assertEqual(self.errors("run", self.synthetic_cumulative_run()), [])

    def test_missing_cumulative_baseline_is_rejected(self):
        run = self.synthetic_cumulative_run()
        run["models"][0]["raw_usage"].pop(0)
        self.assertTrue(self.errors("run", run))

    def test_resumed_baseline_only_cannot_claim_complete_normalization(self):
        run = self.synthetic_cumulative_run()
        run["models"][0]["raw_usage"].pop()
        self.assertTrue(self.errors("run", run))

    def test_resumed_baseline_only_can_preserve_unknown_usage(self):
        run = self.synthetic_cumulative_run()
        run["status"] = "incomplete"
        run["accounting"]["completeness"] = "partial"
        model = run["models"][0]
        model["raw_usage"].pop()
        model["completeness"] = "partial"
        model["normalized_tokens"] = dict.fromkeys(model["normalized_tokens"])
        self.assertEqual(self.errors("run", run), [])

    def test_cumulative_branch_is_rejected(self):
        run = self.synthetic_cumulative_run()
        branch = copy.deepcopy(run["models"][0]["raw_usage"][1])
        branch["record_id"] = "synthetic-branch"
        run["models"][0]["raw_usage"].append(branch)
        self.assertTrue(self.errors("run", run))

    def test_cumulative_reset_and_cross_scope_reference_are_rejected(self):
        run = self.synthetic_cumulative_run()
        run["models"][0]["raw_usage"][1]["counts"]["input_tokens"] = 90
        self.assertTrue(self.errors("run", run))
        run = self.synthetic_cumulative_run()
        run["models"][0]["raw_usage"][1]["scope_id"] = "openai/other-session/gpt-6.1-terra"
        self.assertTrue(self.errors("run", run))

    def test_delta_record_cannot_reference_a_baseline(self):
        run = self.synthetic_run()
        run["models"][0]["raw_usage"][0]["baseline_record_id"] = "synthetic-baseline"
        self.assertTrue(self.errors("run", run))

    def test_scope_cannot_mix_delta_and_cumulative_counters(self):
        run = self.synthetic_cumulative_run()
        delta = copy.deepcopy(run["models"][0]["raw_usage"][0])
        delta.update(record_id="synthetic-delta", counter_kind="delta")
        run["models"][0]["raw_usage"].append(delta)
        self.assertTrue(self.errors("run", run))

    def test_reasoning_is_a_subset_not_an_additional_output_bucket(self):
        run = self.synthetic_run()
        run["models"][0]["normalized_tokens"]["reasoning_output"] = 31
        self.assertTrue(self.errors("run", run))

    def test_missing_reasoning_breakdown_does_not_invalidate_known_totals(self):
        run = self.synthetic_run()
        run["models"][0]["normalized_tokens"]["reasoning_output"] = None
        self.assertEqual(self.errors("run", run), [])

    def test_advice_and_run_cannot_target_a_stale_task_revision(self):
        for kind, original in (("advice", self.advice), ("run", self.synthetic_run())):
            with self.subTest(kind=kind):
                record = copy.deepcopy(original)
                record["task_revision"] += 1
                self.assertTrue(self.errors(kind, record))

    def test_simple_profile_does_not_gain_an_escalation_role(self):
        self.assertTrue(self.errors("advice", self.escalation))

    def test_super_saver_escalation_with_evidence_is_valid(self):
        task = copy.deepcopy(self.task)
        task["profile"] = "super-saver"
        self.assertEqual(self.errors("advice", self.escalation, task=task), [])

    def test_escalation_requires_question_evidence_and_reason(self):
        task = copy.deepcopy(self.task)
        task["profile"] = "super-saver"
        for field, value in (("question", None), ("evidence", []), ("escalation", None)):
            with self.subTest(field=field):
                advice = copy.deepcopy(self.escalation)
                advice[field] = value
                self.assertTrue(self.errors("advice", advice, task=task))

    def test_revise_requires_an_action_and_need_evidence_requires_a_question(self):
        advice = copy.deepcopy(self.advice)
        advice["decision"] = "revise"
        self.assertTrue(self.errors("advice", advice))
        advice = copy.deepcopy(self.advice)
        advice["question"] = None
        self.assertTrue(self.errors("advice", advice))

    def test_advisor_assignment_cannot_have_a_write_scope(self):
        task = copy.deepcopy(self.task)
        task["owner_role"] = "advisor"
        self.assertTrue(self.errors("task", task, task=task))

    def test_task_scope_rejects_parent_absolute_and_windows_paths(self):
        for path in ("../secret", "src/../secret", "/etc/passwd", "C:/temp/file", "src\\file"):
            with self.subTest(path=path):
                task = copy.deepcopy(self.task)
                task["scope"]["read_paths"] = [path]
                self.assertTrue(self.errors("task", task, task=task))

    def test_trailing_newline_cannot_bypass_an_anchored_field(self):
        task = copy.deepcopy(self.task)
        task["scope"]["read_paths"] = ["src/file.py\n"]
        self.assertTrue(self.errors("task", task))
        task = copy.deepcopy(self.task)
        task["task_id"] += "\n"
        self.assertTrue(self.errors("task", task))

    def test_successful_profile_requires_its_configured_model_and_effort(self):
        for requested in ("unconfigured-model", "gpt-6.2-astra"):
            with self.subTest(model=requested):
                run = self.synthetic_run()
                run["models"][0]["requested_model"] = requested
                run["models"][0]["actual_model"] = requested
                self.assertTrue(self.errors("run", run))
        run = self.synthetic_run()
        run["models"][0]["requested_effort"] = "low"
        run["models"][0]["actual_effort"] = "low"
        self.assertTrue(self.errors("run", run))
        run["status"] = "incomplete"
        self.assertEqual(self.errors("run", run), [])

    def test_complete_accounting_cannot_omit_the_orchestrator(self):
        run = self.synthetic_run()
        model = run["models"][0]
        model["roles"] = ["advisor"]
        model["requested_model"] = model["actual_model"] = "gpt-6.2-sol"
        run["status"] = "incomplete"
        self.assertTrue(self.errors("run", run))
        run["accounting"]["completeness"] = "partial"
        self.assertEqual(self.errors("run", run), [])

    def test_estimated_cost_needs_currency_and_a_price_basis(self):
        run = self.synthetic_run()
        run["cost"] = {
            "amount": 0.001,
            "currency": "USD",
            "kind": "estimated",
            "source": "synthetic-price-fixture",
            "price_basis": "synthetic-rate-version-1",
        }
        self.assertEqual(self.errors("run", run), [])
        for field in ("currency", "source", "price_basis"):
            with self.subTest(field=field):
                invalid = copy.deepcopy(run)
                invalid["cost"][field] = None
                self.assertTrue(self.errors("run", invalid))

    def test_unknown_schema_keyword_is_rejected(self):
        self.assertTrue(
            validator.validate_shape("https://example.invalid", {"type": "string", "format": "uri"})
        )

    def test_fixed_context_intervention_cannot_disappear(self):
        manifest = validator.load_json(FOUNDATION / "benchmarks/baselines.json")
        self.assertEqual(validator.validate_baselines(manifest, self.policy), [])
        for arm in manifest["baselines"]:
            if arm["context_policy"] in {"fixed_context_only", "fixed_context_plus_kit"}:
                with self.subTest(arm=arm["id"]):
                    changed = copy.deepcopy(manifest)
                    candidate = next(item for item in changed["baselines"] if item["id"] == arm["id"])
                    candidate["context_file"] = None
                    self.assertTrue(validator.validate_baselines(changed, self.policy))

    def test_native_baseline_cannot_silently_change_its_model(self):
        manifest = validator.load_json(FOUNDATION / "benchmarks/baselines.json")
        arm = next(item for item in manifest["baselines"] if item["id"] == "codex-worker-alone")
        arm["model_roles"]["main"]["requested_model"] = "gpt-6.2-astra"
        self.assertTrue(validator.validate_baselines(manifest, self.policy))

    def test_loader_rejects_duplicate_keys_nonfinite_and_malformed_json(self):
        cases = ('{"a":1,"a":2}', '{"n":NaN}', '{"n":Infinity}', '{"n":-Infinity}',
                 '{"n":1e9999}', '{')
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.json"
            for content in cases:
                with self.subTest(content=content):
                    path.write_text(content, encoding="utf-8")
                    with self.assertRaises(ValueError):
                        validator.load_json(path)


if __name__ == "__main__":
    unittest.main()
