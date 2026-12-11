"""Conservative numeric accounting for captured CLI output.

No transcript text is returned. Parsing does not establish client permissions,
served effort, or missing-call coverage. Callers must preserve these limits.

Field references (reviewed 2026-12-11):
https://learn.chatgpt.com/docs/non-interactive-mode
https://developers.openai.com/api/docs/guides/prompt-caching
https://developers.openai.com/api/docs/guides/reasoning
https://code.claude.com/docs/en/agent-sdk/cost-tracking
https://platform.claude.com/docs/en/build-with-claude/prompt-caching
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from decimal import Decimal
from typing import Any

METHOD = "aaiaw-cli-usage-v1"
MAX_COUNT = 9007199254740991
MAX_TRACE_BYTES = 8 * 1024 * 1024
MAX_EVENTS = 50000
BUCKETS = ("uncached_input", "cache_read_input", "cache_write_input", "output")
ROLES = {"orchestrator", "advisor", "builder", "grunt", "escalation"}
ALIASES = {"opus", "sonnet", "haiku", "fable"}
ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}\Z")


class AccountingError(ValueError):
    """A malformed or ambiguous trace cannot support accepted accounting."""


def _identifier(value: Any, label: str) -> str:
    if not isinstance(value, str) or not ID.fullmatch(value):
        raise AccountingError(f"Invalid {label}; expected a bounded identifier.")
    return value


def _count(value: Any) -> int | None:
    if value is not None and (type(value) is not int or not 0 <= value <= MAX_COUNT):
        raise AccountingError("Token counters must be nonnegative safe integers or null.")
    return value


def _money(value: Any) -> float | int | None:
    if value is not None and (
        type(value) not in (int, float) or not 0 <= value <= MAX_COUNT
        or (type(value) is float and not math.isfinite(value))
    ):
        raise AccountingError("Reported cost must be finite and nonnegative.")
    return value


def _unknown_tokens() -> dict[str, int | None]:
    return {key: None for key in (*BUCKETS, "reasoning_output")}


def _unknown_cost() -> dict[str, Any]:
    return {"amount": None, "currency": None, "kind": "unknown",
            "source": None, "price_basis": None}


def _events(text: str) -> list[dict[str, Any]]:
    if not isinstance(text, str):
        raise AccountingError("Trace exceeds the bounded text input.")
    try:
        if len(text.encode("utf-8")) > MAX_TRACE_BYTES:
            raise AccountingError("Trace exceeds the bounded text input.")
    except UnicodeError as error:
        raise AccountingError("Trace is not valid Unicode text.") from error
    if not text.strip():
        return []

    def pairs(items: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in items:
            if key in result:
                raise AccountingError("Trace contains a duplicate JSON key.")
            result[key] = value
        return result

    def constant(_: str) -> None:
        raise AccountingError("Trace contains a nonfinite JSON number.")

    def decimal(value: str) -> float:
        parsed = float(value)
        if not math.isfinite(parsed):
            raise AccountingError("Trace contains an overflowing JSON number.")
        return parsed

    def parse(value: str) -> Any:
        return json.loads(value, object_pairs_hook=pairs,
                          parse_constant=constant, parse_float=decimal)

    try:
        try:
            decoded = parse(text)
            events = decoded if isinstance(decoded, list) else [decoded]
        except json.JSONDecodeError:
            events = [parse(line) for line in text.splitlines() if line.strip()]
    except AccountingError:
        raise
    except (ValueError, RecursionError) as error:
        raise AccountingError("Trace is not a complete supported JSON or JSONL stream.") from error
    if len(events) > MAX_EVENTS or any(not isinstance(item, dict) for item in events):
        raise AccountingError("Trace must contain a bounded list of JSON event objects.")
    if any(item.get("type") is not None and not isinstance(item["type"], str) for item in events):
        raise AccountingError("Event type must be a string when present.")
    return events


def _raw(record_id: str, scope: str, source: str, mode: str,
         counts: dict[str, int | None], *, cumulative: bool = False,
         baseline: str | None = None) -> dict[str, Any]:
    return {
        "record_id": record_id, "scope_id": scope,
        "counter_kind": "cumulative" if cumulative else "delta",
        "baseline_record_id": baseline, "source": source, "source_mode": mode,
        "counts": counts,
    }


def _event_id(event: dict[str, Any], fallback: str) -> str:
    for key in ("uuid", "event_id", "id", "turn_id"):
        if event.get(key) is not None:
            return _identifier(event[key], "event identifier")
    return fallback


def _dedupe(records: list[dict[str, Any]], diagnostics: list[str]) -> list[dict[str, Any]]:
    seen: dict[tuple[str, str, str], dict[str, Any]] = {}
    kept = []
    for record in records:
        key = (record["source"], record["scope_id"], record["record_id"])
        if key in seen:
            if seen[key]["counts"] != record["counts"]:
                raise AccountingError("The same usage identity has conflicting counters.")
            if "Repeated usage records were deduplicated." not in diagnostics:
                diagnostics.append("Repeated usage records were deduplicated.")
            continue
        seen[key] = record
        kept.append(record)
    return kept


def _sum(values: list[int | None]) -> int | None:
    if not values or any(value is None for value in values):
        return None
    total = sum(value for value in values if value is not None)
    if total > MAX_COUNT:
        raise AccountingError("Accumulated usage exceeds the supported integer range.")
    return total


def _codex_counts(usage: Any) -> dict[str, int | None]:
    if not isinstance(usage, dict):
        raise AccountingError("Codex usage must be an object.")
    result: dict[str, int | None] = {}
    for key in ("input_tokens", "cached_input_tokens", "output_tokens", "reasoning_output_tokens"):
        if key in usage:
            result[key] = _count(usage[key])
    for group, fields in (
        ("input_tokens_details", ("cached_tokens", "cache_write_tokens")),
        ("output_tokens_details", ("reasoning_tokens",)),
    ):
        if group not in usage:
            continue
        details = usage[group]
        if not isinstance(details, dict):
            raise AccountingError("Codex usage details must be an object.")
        for field in fields:
            if field in details:
                result[f"{group}.{field}"] = _count(details[field])
    for flat, nested in (
        ("cached_input_tokens", "input_tokens_details.cached_tokens"),
        ("reasoning_output_tokens", "output_tokens_details.reasoning_tokens"),
    ):
        if flat in result and nested in result and result[flat] != result[nested]:
            raise AccountingError("Overlapping usage fields disagree.")
    return result


def _codex_tokens(counts: dict[str, int | None]) -> dict[str, int | None]:
    incoming = counts.get("input_tokens")
    cached = counts.get("cached_input_tokens", counts.get("input_tokens_details.cached_tokens"))
    written = counts.get("input_tokens_details.cache_write_tokens")
    output = counts.get("output_tokens")
    reasoning = counts.get("reasoning_output_tokens", counts.get("output_tokens_details.reasoning_tokens"))
    if incoming is not None and cached is not None and cached > incoming:
        raise AccountingError("Cached input exceeds total input.")
    if incoming is not None and written is not None and written > incoming:
        raise AccountingError("Cache writes exceed total input.")
    ordinary = None
    if incoming is not None and cached is not None and written is not None:
        ordinary = incoming - cached - written
        if ordinary < 0:
            raise AccountingError("Input cache subsets exceed total input.")
    if output is not None and reasoning is not None and reasoning > output:
        raise AccountingError("Reasoning output exceeds the output total.")
    return dict(zip((*BUCKETS, "reasoning_output"),
                    (ordinary, cached, written, output, reasoning)))


def _model(role: str, requested: str, effort: str, actual: str | None,
           records: list[dict[str, Any]], tokens: dict[str, int | None]) -> dict[str, Any]:
    return {
        "roles": [role], "requested_model": requested, "actual_model": actual,
        "requested_effort": effort, "actual_effort": None, "raw_usage": records,
        "normalized_tokens": tokens, "completeness": "partial" if records else "unknown",
    }


def _codex(events: list[dict[str, Any]], scope: str, role: str,
           requested: str, effort: str, diagnostics: list[str]) -> tuple[list[dict[str, Any]], str, str | None, str]:
    session = None
    turn = 0
    status = "unknown"
    records: list[dict[str, Any]] = []
    for event in events:
        kind = event.get("type")
        if kind == "thread.started":
            found = _identifier(event.get("thread_id"), "session identifier")
            if session is not None and session != found:
                raise AccountingError("Multiple sessions require separate accounting scopes.")
            session = found
        elif kind == "turn.started":
            turn += 1
        elif kind in {"turn.completed", "turn.failed"}:
            status = "completed" if kind == "turn.completed" else "failed"
            usage = event.get("usage")
            if usage is None:
                diagnostics.append("A terminal Codex event has no usage counters.")
                continue
            counts = _codex_counts(usage)
            if not counts:
                diagnostics.append("A terminal Codex event contains no recognized counters.")
                continue
            records.append(_raw(
                _event_id(event, f"turn-{turn or 1}"), scope,
                "codex.exec.turn.usage", "agent_events", counts,
            ))
        elif kind == "error":
            status = "failed"
    records = _dedupe(records, diagnostics)
    normalized = [_codex_tokens(record["counts"]) for record in records]
    tokens = {key: _sum([item[key] for item in normalized]) for key in (*BUCKETS, "reasoning_output")}
    if records and tokens["cache_write_input"] is None:
        diagnostics.append("Cache-write usage is absent; ordinary input cannot be separated from writes.")
    diagnostics.append("Codex exec usage does not establish served model, effective effort, or child-call coverage.")
    return [_model(role, requested, effort, None, records, tokens)], (
        "agent_events" if records else "unknown"
    ), session, status


CLAUDE_FIELDS = {
    "inputTokens": "uncached_input", "cacheReadInputTokens": "cache_read_input",
    "cacheCreationInputTokens": "cache_write_input", "outputTokens": "output",
}
CLAUDE_USAGE_FIELDS = {
    "input_tokens": "uncached_input", "cache_read_input_tokens": "cache_read_input",
    "cache_creation_input_tokens": "cache_write_input", "output_tokens": "output",
}


def _claude_counts(usage: Any, fields: dict[str, str]) -> dict[str, int | None]:
    if not isinstance(usage, dict):
        raise AccountingError("Claude usage must be an object.")
    return {key: _count(usage[key]) for key in fields if key in usage}


def _cumulative(records: list[dict[str, Any]], fresh: bool | None,
                diagnostics: list[str]) -> dict[str, int | None]:
    records[:] = _dedupe(records, diagnostics)
    for index, record in enumerate(records):
        record["baseline_record_id"] = records[index - 1]["record_id"] if index else None
        if index:
            previous = records[index - 1]["counts"]
            if previous.keys() != record["counts"].keys():
                raise AccountingError("Cumulative counter fields changed inside the session.")
            for key, value in record["counts"].items():
                earlier = previous[key]
                if value is not None and earlier is not None and value < earlier:
                    raise AccountingError("Cumulative counters reset; use separate verified scopes.")
    tokens = _unknown_tokens()
    if not records:
        return tokens
    if fresh is not True and len(records) == 1:
        diagnostics.append("A cumulative snapshot needs a fresh-session guarantee or an earlier baseline.")
        return tokens
    first = records[0]["counts"]
    last = records[-1]["counts"]
    for field, bucket in CLAUDE_FIELDS.items():
        value = last.get(field)
        baseline = 0 if fresh is True else first.get(field)
        if value is not None and baseline is not None:
            tokens[bucket] = value - baseline
    return tokens


def _claude(events: list[dict[str, Any]], scope: str, role: str, requested: str,
            effort: str, fresh: bool | None, version: str | None,
            diagnostics: list[str]) -> tuple[list[dict[str, Any]], str, str | None, str, dict[str, Any]]:
    root_events = [event for event in events if not event.get("parent_tool_use_id")]
    results = [event for event in root_events if event.get("type") == "result"]
    sessions = {_identifier(event["session_id"], "session identifier")
                for event in root_events if event.get("session_id") is not None}
    if len(sessions) > 1:
        raise AccountingError("Multiple sessions require separate accounting scopes.")
    session = next(iter(sessions), None)
    status = "unknown"
    groups: dict[str, list[dict[str, Any]]] = {}
    result_ids: dict[str, dict[str, Any]] = {}
    costs: list[float | int | None] = []
    list_priced = True
    crash = False
    previous_models: set[str] = set()
    for event in results:
        status = "completed" if event.get("subtype") == "success" and not event.get("is_error") else "failed"
        by_model = event.get("modelUsage", event.get("model_usage"))
        if by_model is not None and not isinstance(by_model, dict):
            raise AccountingError("Claude modelUsage must be a model map.")
        # A crash can replace earlier spend with zeros. Keep previous evidence as a
        # partial lower bound instead of interpreting that reset as zero consumption.
        if event.get("subtype") == "error_during_execution":
            crash = True
            diagnostics.append("Crash-result counters may be zeroed; final spend remains incomplete.")
            continue
        if not by_model:
            continue
        numeric: dict[str, dict[str, int | None]] = {}
        pricing: dict[str, str | None] = {}
        for name, usage in by_model.items():
            _identifier(name, "model identifier")
            numeric[name] = _claude_counts(usage, CLAUDE_FIELDS)
            basis = usage.get("costBasis")
            pricing[name] = basis if isinstance(basis, str) and basis in {"list", "managed", "unknown"} else None
            if usage.get("costBasis") != "list":
                list_priced = False
        reported_cost = _money(event.get("total_cost_usd"))
        signature = {"counts": numeric, "cost": reported_cost, "pricing": pricing}
        event_id = _event_id(event, "snapshot-" + hashlib.sha256(
            json.dumps(signature, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()[:24])
        if event_id in result_ids:
            if result_ids[event_id] != signature:
                raise AccountingError("The same result identity has conflicting numeric evidence.")
            diagnostics.append("Repeated result snapshots were deduplicated.")
            continue
        if not previous_models.issubset(numeric):
            raise AccountingError("A cumulative model map lost a previously reported model.")
        previous_models = set(numeric)
        if costs and costs[-1] is not None and reported_cost is not None and reported_cost < costs[-1]:
            raise AccountingError("Cumulative cost reset; use separate verified scopes.")
        result_ids[event_id] = signature
        costs.append(reported_cost)
        for name, counts in numeric.items():
            if not counts:
                continue
            records = groups.setdefault(name, [])
            records.append(_raw(event_id, f"{scope}/{name}", "claude.result.modelUsage",
                                "provider_tree_totals", counts, cumulative=True))
    models = []
    for name, records in groups.items():
        tokens = _cumulative(records, fresh, diagnostics)
        actual = None if name in ALIASES else name
        models.append(_model(role, requested, effort, actual, records, tokens))
    cost = _unknown_cost()
    if models:
        if fresh is not True:
            diagnostics.append("Only the increment after the first supplied snapshot is measured; earlier call usage is unresolved.")
        if costs and costs[-1] is not None and version and list_priced and not crash:
            if fresh is True:
                amount = costs[-1]
            elif len(costs) > 1 and costs[0] is not None:
                amount = float(Decimal(str(costs[-1])) - Decimal(str(costs[0])))
            else:
                amount = None
            if amount is not None:
                if amount < 0:
                    raise AccountingError("Cumulative cost reset; use separate verified scopes.")
                cost = {"amount": amount, "currency": "USD", "kind": "estimated",
                        "source": "claude.result.total_cost_usd",
                        "price_basis": f"Claude Code {version} bundled list-price table"}
        elif any(value is not None for value in costs):
            diagnostics.append("Reported cost lacks verified window or versioned list-price provenance.")
        mode = "provider_tree_totals"
    else:
        # Result usage is per-turn root-only. Assistant output counts are response-
        # start placeholders, so only result output is eligible for normalization.
        records = []
        messages = [event for event in root_events if event.get("type") == "assistant"]
        source_events = results if any(isinstance(event.get("usage"), dict) for event in results) and not crash else messages
        is_result = source_events is results
        observed_models: set[str] = set()
        for index, event in enumerate(source_events):
            message = event if is_result else event.get("message", {})
            if not isinstance(message, dict) or not isinstance(message.get("usage"), dict):
                continue
            fields = CLAUDE_USAGE_FIELDS if is_result else {
                key: value for key, value in CLAUDE_USAGE_FIELDS.items() if key != "output_tokens"
            }
            counts = _claude_counts(message["usage"], fields)
            if not counts:
                continue
            if not is_result and message.get("model"):
                name = _identifier(message["model"], "model identifier")
                if name not in ALIASES:
                    observed_models.add(name)
            identified = any(message.get(key) is not None or event.get(key) is not None
                             for key in ("uuid", "event_id", "id", "turn_id"))
            if not identified and len(source_events) > 1:
                raise AccountingError("Multiple root-only usage frames need stable identities for deduplication.")
            record_id = _event_id(message, _event_id(event, "single-result"))
            records.append(_raw(record_id, scope, "claude.result.usage" if is_result else "claude.assistant.input_usage",
                                "agent_events", counts))
        records = _dedupe(records, diagnostics)
        tokens = {bucket: _sum([record["counts"].get(field) for record in records])
                  for field, bucket in CLAUDE_USAGE_FIELDS.items()}
        tokens["reasoning_output"] = None
        if len(observed_models) > 1:
            raise AccountingError("Root-only fallback contains multiple served models; cannot allocate its totals.")
        actual = next(iter(observed_models), None)
        models = [_model(role, requested, effort, actual, records, tokens)]
        mode = "agent_events" if records else "unknown"
        if records:
            diagnostics.append("Fallback usage covers only the main loop, not child or native-advisor usage.")
            if not is_result:
                diagnostics.append("Assistant output counts are placeholders and were excluded.")
    diagnostics.append("Effective effort is not established by the documented Claude result fields.")
    if len(models) > 1:
        diagnostics.append("Multiple served model slices are retained; their internal role attribution is unverified.")
    return models, mode, session, status, cost


def normalize_trace(client: str, text: str, *, scope_id: str, role: str,
                    requested_model: str, requested_effort: str = "high",
                    fresh_session: bool | None = None,
                    client_version: str | None = None) -> dict[str, Any]:
    """Extract contract-shaped numeric evidence from one bounded client stream.

    All model entries are returned in models. model is the first entry for
    single-model callers. Consumers must not discard extra model slices.
    Fresh-session evidence comes from the launcher, never from a model's text.
    No path here certifies complete whole-tree accounting or effective effort.
    """
    if not isinstance(client, str) or not isinstance(role, str) or client not in {"codex", "claude_code"} or role not in ROLES:
        raise AccountingError("Unsupported client or role.")
    _identifier(scope_id, "scope identifier")
    _identifier(requested_model, "requested model identifier")
    if not isinstance(requested_effort, str) or requested_effort not in {"minimal", "low", "medium", "high", "xhigh", "max"}:
        raise AccountingError("Unsupported requested effort.")
    if fresh_session is not None and type(fresh_session) is not bool:
        raise AccountingError("Fresh-session evidence must be boolean or null.")
    if client_version is not None:
        _identifier(client_version, "client version")
    events = _events(text)
    diagnostics: list[str] = []
    cost = _unknown_cost()
    if client == "codex":
        models, mode, session, status = _codex(events, scope_id, role, requested_model,
                                               requested_effort, diagnostics)
    else:
        models, mode, session, status, cost = _claude(
            events, scope_id, role, requested_model, requested_effort,
            fresh_session, client_version, diagnostics,
        )
    if not events:
        diagnostics.append("No client events were captured.")
    observed = {model["actual_model"] for model in models if model["actual_model"] is not None}
    counters_complete = all(
        all(model["normalized_tokens"][key] is not None for key in BUCKETS) for model in models
    )
    return {
        "model": models[0], "models": models, "source_mode": mode,
        "completeness": "partial" if any(model["raw_usage"] for model in models) else "unknown",
        "session_id": session, "observed_model": next(iter(observed)) if len(observed) == 1 else None,
        "observed_effort": None, "cost": cost, "diagnostics": list(dict.fromkeys(diagnostics)),
        "terminal_status": status, "method": METHOD,
        "counters_complete": counters_complete, "fresh_session_required": True,
    }
