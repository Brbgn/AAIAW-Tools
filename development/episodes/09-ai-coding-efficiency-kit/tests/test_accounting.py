"""Synthetic accounting tests. No client invocation or observed usage claims."""

import copy
import importlib.util
import json
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "aaiaw_accounting", ROOT / "runtime/aaiaw_kit/accounting.py"
)
assert SPEC is not None and SPEC.loader is not None
accounting = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(accounting)


class AccountingTests(unittest.TestCase):
    def codex(self, events=None, **options):
        text = ((ROOT / "tests/fixtures/usage/codex-synthetic.jsonl").read_text()
                if events is None else "\n".join(json.dumps(item) for item in events))
        return accounting.normalize_trace(
            "codex", text, scope_id="synthetic/run-1", role="orchestrator",
            requested_model="gpt-6.1-terra", **options
        )

    def claude_event(self):
        return json.loads((ROOT / "tests/fixtures/usage/claude-synthetic.json").read_text())

    def claude(self, events=None, **options):
        options.setdefault("fresh_session", True)
        options.setdefault("client_version", "synthetic-test-version")
        text = json.dumps(self.claude_event()) if events is None else "\n".join(
            json.dumps(item) for item in events
        )
        return accounting.normalize_trace(
            "claude_code", text, scope_id="synthetic/run-2", role="orchestrator",
            requested_model="sonnet", **options
        )

    def test_codex_does_not_invent_cache_writes_or_served_identity(self):
        result = self.codex()
        self.assertEqual(result["model"]["normalized_tokens"], {
            "uncached_input": None, "cache_read_input": 700, "cache_write_input": None,
            "output": 180, "reasoning_output": 120,
        })
        self.assertIsNone(result["observed_model"])
        self.assertIsNone(result["observed_effort"])
        self.assertEqual(result["completeness"], "partial")
        self.assertFalse(result["counters_complete"])

    def test_codex_cache_subsets_are_disjoint_when_all_fields_exist(self):
        result = self.codex([{"type": "turn.completed", "usage": {
            "input_tokens": 1200, "cached_input_tokens": 700,
            "input_tokens_details": {"cached_tokens": 700, "cache_write_tokens": 200},
            "output_tokens": 180, "reasoning_output_tokens": 120,
        }}])
        self.assertEqual(result["model"]["normalized_tokens"]["uncached_input"], 300)
        self.assertEqual(result["model"]["normalized_tokens"]["cache_write_input"], 200)
        self.assertEqual(result["model"]["normalized_tokens"]["output"], 180)
        self.assertTrue(result["counters_complete"])
        self.assertEqual(result["completeness"], "partial")

    def test_codex_duplicate_terminal_does_not_double_count(self):
        event = {"type": "turn.completed", "usage": {
            "input_tokens": 100, "cached_input_tokens": 20, "output_tokens": 10
        }}
        result = self.codex([{"type": "turn.started"}, event, copy.deepcopy(event)])
        self.assertEqual(len(result["model"]["raw_usage"]), 1)
        self.assertEqual(result["model"]["normalized_tokens"]["output"], 10)

    def test_conflicting_codex_identity_is_rejected(self):
        first = {"type": "turn.completed", "turn_id": "same-turn", "usage": {"output_tokens": 10}}
        second = copy.deepcopy(first)
        second["usage"]["output_tokens"] = 20
        with self.assertRaises(accounting.AccountingError):
            self.codex([first, second])

    def test_multiple_codex_turns_are_counted_once_each(self):
        result = self.codex([
            {"type": "turn.started"},
            {"type": "turn.completed", "usage": {"output_tokens": 10}},
            {"type": "turn.started"},
            {"type": "turn.failed", "usage": {"output_tokens": 4}},
        ])
        self.assertEqual(result["model"]["normalized_tokens"]["output"], 14)
        self.assertEqual(result["terminal_status"], "failed")

    def test_invalid_or_overlapping_counts_are_rejected(self):
        invalid = [True, -1, 0.5, 2**53, "10"]
        for value in invalid:
            with self.subTest(value=value), self.assertRaises(accounting.AccountingError):
                self.codex([{"type": "turn.completed", "usage": {"input_tokens": value}}])
        for usage in (
            {"input_tokens": 100, "cached_input_tokens": 101},
            {"input_tokens": 100, "cached_input_tokens": 80,
             "input_tokens_details": {"cache_write_tokens": 30}},
            {"output_tokens": 10, "reasoning_output_tokens": 11},
            {"cached_input_tokens": 4, "input_tokens_details": {"cached_tokens": 5}},
        ):
            with self.subTest(usage=usage), self.assertRaises(accounting.AccountingError):
                self.codex([{"type": "turn.completed", "usage": usage}])

    def test_claude_prefers_whole_tree_totals_and_preserves_input_categories(self):
        result = self.claude()
        self.assertEqual(result["source_mode"], "provider_tree_totals")
        self.assertEqual(result["model"]["normalized_tokens"], {
            "uncached_input": 100, "cache_read_input": 200, "cache_write_input": 300,
            "output": 400, "reasoning_output": None,
        })
        self.assertEqual(result["observed_model"], "claude-sonnet-synthetic")
        self.assertIsNone(result["observed_effort"])
        self.assertEqual(result["cost"]["kind"], "estimated")
        self.assertEqual(result["cost"]["amount"], 0.01)
        self.assertEqual(result["completeness"], "partial")

    def test_claude_never_drops_an_extra_model_slice(self):
        event = self.claude_event()
        event["modelUsage"]["claude-opus-synthetic"] = {
            "inputTokens": 10, "cacheReadInputTokens": 20, "cacheCreationInputTokens": 30,
            "outputTokens": 40, "costBasis": "list",
        }
        result = self.claude([event])
        self.assertEqual(len(result["models"]), 2)
        self.assertIsNone(result["observed_model"])
        self.assertEqual(sum(m["normalized_tokens"]["output"] for m in result["models"]), 440)
        self.assertNotEqual(result["models"][0]["raw_usage"][0]["scope_id"],
                            result["models"][1]["raw_usage"][0]["scope_id"])

    def test_claude_cumulative_snapshots_are_not_summed(self):
        first = self.claude_event()
        last = copy.deepcopy(first)
        last["uuid"] = "synthetic-result-2"
        last["modelUsage"]["claude-sonnet-synthetic"]["outputTokens"] = 600
        last["total_cost_usd"] = 0.02
        result = self.claude([first, last, copy.deepcopy(last)])
        self.assertEqual(result["model"]["normalized_tokens"]["output"], 600)
        self.assertEqual(result["cost"]["amount"], 0.02)
        records = result["model"]["raw_usage"]
        self.assertEqual(len(records), 2)
        self.assertEqual(records[1]["baseline_record_id"], records[0]["record_id"])

    def test_resumed_cumulative_window_uses_explicit_baseline(self):
        first = self.claude_event()
        last = copy.deepcopy(first)
        last["uuid"] = "synthetic-result-2"
        last["modelUsage"]["claude-sonnet-synthetic"]["outputTokens"] += 50
        last["total_cost_usd"] = 0.015
        result = self.claude([first, last], fresh_session=False)
        self.assertEqual(result["model"]["normalized_tokens"]["output"], 50)
        self.assertEqual(result["model"]["normalized_tokens"]["uncached_input"], 0)
        self.assertEqual(result["cost"]["amount"], 0.005)
        self.assertEqual(result["completeness"], "partial")

    def test_single_unscoped_cumulative_snapshot_cannot_be_consumption(self):
        for fresh in (False, None):
            with self.subTest(fresh=fresh):
                result = self.claude(fresh_session=fresh)
                self.assertTrue(all(value is None for value in result["model"]["normalized_tokens"].values()))
                self.assertIsNone(result["cost"]["amount"])

    def test_counter_reset_and_conflicting_result_ids_are_rejected(self):
        first = self.claude_event()
        last = copy.deepcopy(first)
        last["modelUsage"]["claude-sonnet-synthetic"]["outputTokens"] = 50
        for identity in ("synthetic-result-1", "synthetic-result-2"):
            with self.subTest(identity=identity), self.assertRaises(accounting.AccountingError):
                last["uuid"] = identity
                self.claude([first, last])

    def test_conflicting_cost_for_same_result_is_rejected(self):
        first = self.claude_event()
        conflicting = copy.deepcopy(first)
        conflicting["total_cost_usd"] = 0.02
        with self.assertRaises(accounting.AccountingError):
            self.claude([first, conflicting])

    def test_cumulative_map_cannot_silently_drop_a_model(self):
        first = self.claude_event()
        first["modelUsage"]["claude-opus-synthetic"] = {
            "inputTokens": 1, "cacheReadInputTokens": 2, "cacheCreationInputTokens": 3,
            "outputTokens": 4, "costBasis": "list",
        }
        later = self.claude_event()
        later["uuid"] = "synthetic-result-2"
        with self.assertRaises(accounting.AccountingError):
            self.claude([first, later])

    def test_cumulative_cost_reset_is_rejected(self):
        first = self.claude_event()
        later = copy.deepcopy(first)
        later["uuid"] = "synthetic-result-2"
        later["total_cost_usd"] = 0.005
        with self.assertRaises(accounting.AccountingError):
            self.claude([first, later])

    def test_invalid_cost_does_not_escape_as_an_overflow_error(self):
        event = self.claude_event()
        event["total_cost_usd"] = 10**400
        with self.assertRaises(accounting.AccountingError):
            self.claude([event])

    def test_model_alias_is_not_served_identity(self):
        event = self.claude_event()
        event["modelUsage"]["sonnet"] = event["modelUsage"].pop("claude-sonnet-synthetic")
        self.assertIsNone(self.claude([event])["observed_model"])

    def test_cost_needs_version_and_known_list_price_basis(self):
        self.assertIsNone(self.claude(client_version=None)["cost"]["amount"])
        event = self.claude_event()
        event["modelUsage"]["claude-sonnet-synthetic"]["costBasis"] = "managed"
        self.assertIsNone(self.claude([event])["cost"]["amount"])

    def test_error_result_retains_usage(self):
        event = self.claude_event()
        event["subtype"] = "error_max_budget_usd"
        event["is_error"] = True
        result = self.claude([event])
        self.assertEqual(result["terminal_status"], "failed")
        self.assertEqual(result["model"]["normalized_tokens"]["output"], 400)
        self.assertEqual(result["cost"]["amount"], 0.01)

    def test_crash_zeroes_do_not_replace_prior_spend(self):
        first = self.claude_event()
        crash = copy.deepcopy(first)
        crash.update(uuid="synthetic-crash", subtype="error_during_execution", is_error=True)
        crash["modelUsage"]["claude-sonnet-synthetic"] = {key: 0 for key in accounting.CLAUDE_FIELDS}
        crash["total_cost_usd"] = 0
        result = self.claude([first, crash])
        self.assertEqual(result["model"]["normalized_tokens"]["output"], 400)
        self.assertIsNone(result["cost"]["amount"])
        self.assertEqual(result["terminal_status"], "failed")

    def test_assistant_fallback_deduplicates_and_excludes_placeholder_output(self):
        assistant = {"type": "assistant", "session_id": "synthetic-session", "message": {
            "id": "synthetic-msg", "model": "claude-sonnet-synthetic",
            "content": [{"type": "text", "text": "Fictional sensitive text."}],
            "usage": {"input_tokens": 10, "cache_read_input_tokens": 20,
                      "cache_creation_input_tokens": 30, "output_tokens": 1},
        }}
        result = self.claude([assistant, copy.deepcopy(assistant)])
        self.assertEqual(result["model"]["normalized_tokens"]["uncached_input"], 10)
        self.assertIsNone(result["model"]["normalized_tokens"]["output"])
        self.assertIsNone(result["cost"]["amount"])
        self.assertEqual(result["source_mode"], "agent_events")

    def test_root_only_fallback_does_not_mix_child_streams(self):
        root = {"type": "assistant", "session_id": "root-session", "message": {
            "id": "root-message", "model": "claude-sonnet-synthetic",
            "usage": {"input_tokens": 10, "cache_read_input_tokens": 20,
                      "cache_creation_input_tokens": 30, "output_tokens": 1},
        }}
        child = copy.deepcopy(root)
        child["session_id"] = "child-session"
        child["parent_tool_use_id"] = "task-call"
        child["message"]["id"] = "child-message"
        child["message"]["model"] = "claude-opus-synthetic"
        child["message"]["usage"]["input_tokens"] = 100
        result = self.claude([root, child])
        self.assertEqual(result["model"]["normalized_tokens"]["uncached_input"], 10)
        self.assertEqual(result["observed_model"], "claude-sonnet-synthetic")

    def test_untyped_event_and_complex_price_basis_fail_safely(self):
        with self.assertRaises(accounting.AccountingError):
            self.codex([{"type": ["turn.completed"]}])
        event = self.claude_event()
        event["modelUsage"]["claude-sonnet-synthetic"]["costBasis"] = {"untrusted": "value"}
        self.assertIsNone(self.claude([event])["cost"]["amount"])

    def test_missing_fields_never_default_to_zero(self):
        event = self.claude_event()
        del event["modelUsage"]["claude-sonnet-synthetic"]["cacheCreationInputTokens"]
        self.assertIsNone(self.claude([event])["model"]["normalized_tokens"]["cache_write_input"])
        self.assertIsNone(self.codex([])["model"]["normalized_tokens"]["output"])

    def test_exports_contain_no_answer_or_tool_content(self):
        for result in (self.codex(), self.claude()):
            serialized = json.dumps(result)
            self.assertNotIn("Fictional answer content", serialized)
            self.assertNotIn('"result":', serialized)
            self.assertNotIn('"content":', serialized)
            self.assertNotIn('"text":', serialized)

    def test_multiple_sessions_require_separate_scopes(self):
        first = self.claude_event()
        last = copy.deepcopy(first)
        last["session_id"] = "another-session"
        with self.assertRaises(accounting.AccountingError):
            self.claude([first, last])

    def test_parser_rejects_malformed_duplicate_and_nonfinite_json(self):
        for text in ('{"type":"result","type":"result"}', '{"x":NaN}', '{"x":1e9999}', '{',
                     'not JSON', '[1,2]', '{"type":"result"}\n{'):
            with self.subTest(text=text), self.assertRaises(accounting.AccountingError):
                accounting.normalize_trace("codex", text, scope_id="test", role="advisor",
                                           requested_model="gpt-6.2-sol")

    def test_aggregate_records_fit_stage1_shapes(self):
        spec = importlib.util.spec_from_file_location("stage1_validator", ROOT / "tools/validate.py")
        validator = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(validator)
        schema = validator.load_json(ROOT / "schemas/run.schema.json")
        shape = dict(schema["$defs"]["model"], **{"$defs": schema["$defs"]})
        for result in (self.codex(), self.claude()):
            for model in result["models"]:
                self.assertEqual(validator.validate_shape(model, shape), [])


if __name__ == "__main__":
    unittest.main()
