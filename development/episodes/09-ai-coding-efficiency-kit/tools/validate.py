#!/usr/bin/env python3
"""Offline Stage 1 consistency checks. No model calls, shell execution or network.

This is a deliberately bounded JSON Schema interpreter, not a general validator.
Unsupported schema keywords fail closed. Runtime accounting and permission
enforcement belong to the later client adapters.
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
MAX_COUNT = 9007199254740991
BUCKETS = ("uncached_input", "cache_read_input", "cache_write_input", "output")
KEYWORDS = {
    "$schema", "$defs", "$ref", "title", "description", "type", "properties",
    "required", "additionalProperties", "enum", "const", "items", "minItems",
    "minLength", "minimum", "maximum", "anyOf", "pattern",
}
TYPES = {"object", "array", "string", "integer", "number", "boolean", "null"}


def load_json(path: Path) -> Any:
    """Reject duplicate keys and JavaScript-only NaN/Infinity values."""
    def pairs(items: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in items:
            if key in result:
                raise ValueError(f"{path}: duplicate JSON key {key!r}")
            result[key] = value
        return result

    def constant(value: str) -> None:
        raise ValueError(f"{path}: non-JSON numeric value {value}")

    def decimal(value: str) -> float:
        result = float(value)
        if not math.isfinite(result):
            raise ValueError(f"{path}: numeric value exceeds finite representation")
        return result

    return json.loads(path.read_text(encoding="utf-8"),
                      object_pairs_hook=pairs, parse_constant=constant, parse_float=decimal)


def _number(value: Any) -> bool:
    return type(value) in (int, float) and (
        type(value) is int or math.isfinite(value)
    )


def _same_json(left: Any, right: Any) -> bool:
    if type(left) is bool or type(right) is bool:
        return type(left) is type(right) and left == right
    if _number(left) and _number(right):
        return left == right
    if type(left) is not type(right):
        return False
    if isinstance(left, dict):
        return left.keys() == right.keys() and all(
            _same_json(left[key], right[key]) for key in left
        )
    if isinstance(left, list):
        return len(left) == len(right) and all(
            _same_json(a, b) for a, b in zip(left, right)
        )
    return left == right


def _resolve(schema: dict[str, Any], ref: str) -> dict[str, Any]:
    if not isinstance(ref, str) or not re.fullmatch(r"#/\$defs/[A-Za-z0-9_-]+", ref):
        raise ValueError(f"unsupported schema reference {ref!r}")
    target = schema.get("$defs", {}).get(ref.rsplit("/", 1)[1])
    if not isinstance(target, dict):
        raise ValueError(f"missing schema reference {ref}")
    return target


def _check_schema(node: Any, root: dict[str, Any], stack: tuple[str, ...] = ()) -> None:
    if not isinstance(node, dict):
        raise ValueError("schema nodes must be objects in the supported subset")
    unknown = set(node) - KEYWORDS
    if unknown:
        raise ValueError(f"unsupported schema keyword(s): {', '.join(sorted(unknown))}")
    if "$schema" in node and node["$schema"] != "https://json-schema.org/draft/2020-12/schema":
        raise ValueError("unsupported schema dialect")
    if "type" in node and node["type"] not in TYPES:
        raise ValueError("unsupported schema type")
    if "$ref" in node:
        ref = node["$ref"]
        if ref in stack:
            raise ValueError("recursive references are outside the supported subset")
        _check_schema(_resolve(root, ref), root, stack + (ref,))
    for key in ("properties", "$defs"):
        if key in node:
            if not isinstance(node[key], dict):
                raise ValueError(f"schema {key} must be an object")
            for value in node[key].values():
                _check_schema(value, root, stack)
    if "required" in node and (
        not isinstance(node["required"], list)
        or any(not isinstance(value, str) for value in node["required"])
        or len(set(node["required"])) != len(node["required"])
    ):
        raise ValueError("schema required must contain unique property names")
    if "additionalProperties" in node:
        extra = node["additionalProperties"]
        if isinstance(extra, dict):
            _check_schema(extra, root, stack)
        elif type(extra) is not bool:
            raise ValueError("invalid additionalProperties schema")
    if "items" in node:
        _check_schema(node["items"], root, stack)
    if "anyOf" in node:
        if not isinstance(node["anyOf"], list) or not node["anyOf"]:
            raise ValueError("schema anyOf must be a nonempty array")
        for branch in node["anyOf"]:
            _check_schema(branch, root, stack)
    if "enum" in node and (not isinstance(node["enum"], list) or not node["enum"]):
        raise ValueError("schema enum must be a nonempty array")
    for key in ("minItems", "minLength"):
        if key in node and (type(node[key]) is not int or node[key] < 0):
            raise ValueError(f"invalid schema {key}")
    for key in ("minimum", "maximum"):
        if key in node and not _number(node[key]):
            raise ValueError(f"invalid schema {key}")
    if "pattern" in node:
        if not isinstance(node["pattern"], str):
            raise ValueError("schema pattern must be a string")
        re.compile(node["pattern"])


def validate_shape(data: Any, schema: dict[str, Any]) -> list[str]:
    """Validate only the explicitly supported subset, including unused branches."""
    try:
        _check_schema(schema, schema)
    except (ValueError, TypeError, re.error) as error:
        return [f"schema: {error}"]

    def walk(value: Any, node: dict[str, Any], path: str) -> list[str]:
        errors: list[str] = []
        if "$ref" in node:
            errors.extend(walk(value, _resolve(schema, node["$ref"]), path))
        type_checks = {
            "object": isinstance(value, dict),
            "array": isinstance(value, list),
            "string": isinstance(value, str),
            "integer": _number(value) and value == int(value),
            "number": _number(value),
            "boolean": type(value) is bool,
            "null": value is None,
        }
        if "type" in node and not type_checks[node["type"]]:
            return errors + [f"{path}: expected {node['type']}"]
        if "const" in node and not _same_json(value, node["const"]):
            errors.append(f"{path}: unexpected constant")
        if "enum" in node and not any(_same_json(value, item) for item in node["enum"]):
            errors.append(f"{path}: value is not in the allowed enum")
        if "anyOf" in node and all(walk(value, branch, path) for branch in node["anyOf"]):
            errors.append(f"{path}: does not match any permitted shape")
        if isinstance(value, dict):
            props = node.get("properties", {})
            for key in node.get("required", []):
                if key not in value:
                    errors.append(f"{path}.{key}: required")
            for key, child in value.items():
                if key in props:
                    errors.extend(walk(child, props[key], f"{path}.{key}"))
                elif node.get("additionalProperties") is False:
                    errors.append(f"{path}.{key}: unspecified property")
                elif isinstance(node.get("additionalProperties"), dict):
                    errors.extend(walk(child, node["additionalProperties"], f"{path}.{key}"))
        if isinstance(value, list):
            if len(value) < node.get("minItems", 0):
                errors.append(f"{path}: too few items")
            if "items" in node:
                for index, child in enumerate(value):
                    errors.extend(walk(child, node["items"], f"{path}[{index}]"))
        if isinstance(value, str):
            if len(value) < node.get("minLength", 0):
                errors.append(f"{path}: string is too short")
            if "pattern" in node and re.search(node["pattern"], value) is None:
                errors.append(f"{path}: string does not match pattern")
        if _number(value):
            if "minimum" in node and value < node["minimum"]:
                errors.append(f"{path}: below minimum")
            if "maximum" in node and value > node["maximum"]:
                errors.append(f"{path}: above maximum")
        return errors

    return walk(data, schema, "$")


def validate_policy(policy: dict[str, Any]) -> list[str]:
    """Protect the agreed initial profiles from accidental configuration drift."""
    errors: list[str] = []
    expected = {
        "simple": {"orchestrator": ("gpt-6.1-terra", "sonnet"),
                   "advisor": ("gpt-6.2-sol", "opus")},
        "advanced": {"orchestrator": ("gpt-6.2-sol", "opus"),
                     "advisor": ("gpt-6.2-astra", "fable"),
                     "builder": ("gpt-6.1-terra", "sonnet"),
                     "grunt": ("gpt-6-luna", "haiku")},
        "super-saver": {"orchestrator": ("gpt-6.1-terra", "sonnet"),
                        "advisor": ("gpt-6.2-sol", "opus"),
                        "grunt": ("gpt-6-luna", "haiku"),
                        "escalation": ("gpt-6.2-astra", "fable")},
    }
    fixed = {"schema_version": "1.0", "stage": "foundation", "status": "unpublished",
             "default_profile": "simple", "initial_effort": "high",
             "stage1_model_calls_allowed": False, "measurements_available": False}
    for key, value in fixed.items():
        if not _same_json(policy.get(key), value):
            errors.append(f"policy.{key}: inconsistent Stage 1 setting")
    profiles = policy.get("profiles", {})
    if set(profiles) != set(expected):
        errors.append("policy.profiles: expected the three agreed profiles")
    for name, mapping in expected.items():
        profile = profiles.get(name, {})
        roles = profile.get("roles", {})
        if set(roles) != set(mapping):
            errors.append(f"policy.{name}: role set differs from agreed profile")
        for role, (codex, claude) in mapping.items():
            if roles.get(role) != {"codex": codex, "claude_code": claude, "effort": "high"}:
                errors.append(f"policy.{name}.{role}: model or effort mapping drift")
        if set(profile.get("optional_roles", [])) != set(mapping) - {"orchestrator"}:
            errors.append(f"policy.{name}: all non-root roles must be optional")
    selection = policy.get("profile_selection", {})
    for key, value in {
        "explicit_profile_wins": True, "auto_requires_verified_root_model": True,
        "auto_does_not_change_root_model": True, "auto_unresolved_action": "report_unresolved",
        "default_applies_when": "no_profile_and_no_auto_selection_requested",
    }.items():
        if not _same_json(selection.get(key), value):
            errors.append(f"policy.profile_selection.{key}: inconsistent selection rule")
    wanted_rules = {
        ("codex", "gpt-6.2-sol", "advanced"),
        ("codex", "gpt-6.1-terra", "super-saver"),
        ("claude_code", "opus", "advanced"),
        ("claude_code", "sonnet", "super-saver"),
    }
    rules = selection.get("auto_rules", [])
    found_rules = {(r.get("client"), r.get("root_model", r.get("root_model_alias")),
                    r.get("profile")) for r in rules}
    if found_rules != wanted_rules or len(rules) != len(wanted_rules):
        errors.append("policy.profile_selection.auto_rules: unverified or conflicting root mapping")
    dispatch = policy.get("dispatch_policy", {})
    for key, value in {
        "dispatcher": "orchestrator_only", "topology": "flat",
        "max_concurrent_workers": 2, "corrective_retries": 1,
        "retry_exhausted_action": "root_reassessment",
        "advisor_initial_consultations": 1, "advisor_followups_with_new_evidence": 1,
        "advisor_required_for_every_task": False, "delegation_required": False,
        "advisor_may_write": False, "children_may_dispatch": False,
        "parallel_writes": "non_overlapping_paths_or_isolated_worktrees",
        "super_saver_escalation": "advisor_recommendation_then_root_dispatch",
        "native_advisor_inheritance": "disable_or_report_unresolved",
    }.items():
        if not _same_json(dispatch.get(key), value):
            errors.append(f"policy.dispatch_policy.{key}: inconsistent dispatch rule")
    resolution = policy.get("model_resolution", {})
    for key, value in {
        "actual_model_must_be_recorded": True, "actual_effort_must_be_recorded": True,
        "unavailable_model_action": "report_unresolved",
        "unsupported_effort_action": "report_unsupported", "silent_substitution_allowed": False,
    }.items():
        if not _same_json(resolution.get(key), value):
            errors.append(f"policy.model_resolution.{key}: inconsistent resolution rule")
    codex_ids = {pair[0] for mapping in expected.values() for pair in mapping.values()}
    claude_aliases = {pair[1] for mapping in expected.values() for pair in mapping.values()}
    if resolution.get("codex", {}).get("kind") != "exact_id" or set(
        resolution.get("codex", {}).get("supported_ids", [])
    ) != codex_ids:
        errors.append("policy.model_resolution.codex: exact supported IDs must match profiles")
    claude = resolution.get("claude_code", {})
    if (claude.get("kind") != "alias" or claude.get("resolve_actual_model_required") is not True
            or set(claude.get("requested_aliases", [])) != claude_aliases):
        errors.append("policy.model_resolution.claude_code: aliases require actual model resolution")
    return errors


def _usage_errors(run: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    accounting = run["accounting"]
    seen: set[tuple[str, str, str]] = set()
    scope_owner: dict[tuple[str, str], int] = {}
    for index, model in enumerate(run["models"]):
        prefix = f"models[{index}]"
        tokens = model["normalized_tokens"]
        for field, value in tokens.items():
            if value is not None and (type(value) is not int or not 0 <= value <= MAX_COUNT):
                errors.append(f"{prefix}.{field}: token count must be an integer")
        if (tokens["reasoning_output"] is not None and tokens["output"] is not None
                and tokens["reasoning_output"] > tokens["output"]):
            errors.append(f"{prefix}: reasoning_output is a subset of output")
        if any(value is not None for value in tokens.values()) and (
            not model["raw_usage"] or accounting["source_mode"] == "unknown"
            or not accounting["method"]
        ):
            errors.append(f"{prefix}: normalized counts require raw evidence and a known method")
        if model["completeness"] == "complete" and (
            any(tokens[key] is None for key in BUCKETS) or not model["raw_usage"]
            or not model["actual_model"] or not model["actual_effort"]
        ):
            errors.append(f"{prefix}: complete usage requires resolved identities and four known buckets")
        groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for record in model["raw_usage"]:
            key = (record["source"], record["scope_id"], record["record_id"])
            if key in seen:
                errors.append(f"{prefix}: duplicate usage record {key}")
            seen.add(key)
            scope = key[:2]
            if scope in scope_owner and scope_owner[scope] != index:
                errors.append(f"{prefix}: one scope cannot be copied into multiple model entries")
            scope_owner[scope] = index
            groups.setdefault(scope, []).append(record)
            if record["source_mode"] != accounting["source_mode"]:
                errors.append(f"{prefix}: raw source_mode conflicts with whole-tree accounting")
            if not record["counts"]:
                errors.append(f"{prefix}: raw record needs observed counter fields")
            for field, count in record["counts"].items():
                if count is not None and (type(count) is not int or not 0 <= count <= MAX_COUNT):
                    errors.append(f"{prefix}.{field}: raw count must be an integer")
        for scope, records in groups.items():
            kinds = {record["counter_kind"] for record in records}
            if len(kinds) != 1:
                errors.append(f"{prefix}: mixed delta and cumulative counters in one scope")
                continue
            if kinds == {"delta"}:
                if any(record["baseline_record_id"] is not None for record in records):
                    errors.append(f"{prefix}: delta records cannot have a baseline")
                continue
            positions = {record["record_id"]: pos for pos, record in enumerate(records)}
            by_id = {record["record_id"]: record for record in records}
            roots = [record for record in records if record["baseline_record_id"] is None]
            if len(roots) != 1:
                errors.append(f"{prefix}: cumulative scope requires one baseline root")
            used_baselines: set[str] = set()
            for record in records:
                baseline_id = record["baseline_record_id"]
                if baseline_id is None:
                    continue
                if baseline_id in used_baselines:
                    errors.append(f"{prefix}: overlapping cumulative branches would double-count usage")
                used_baselines.add(baseline_id)
                if baseline_id not in by_id:
                    errors.append(f"{prefix}: cumulative baseline missing from the same scope")
                    continue
                if positions[baseline_id] >= positions[record["record_id"]]:
                    errors.append(f"{prefix}: cumulative baseline must precede its successor")
                previous = by_id[baseline_id]["counts"]
                if previous.keys() != record["counts"].keys():
                    errors.append(f"{prefix}: cumulative counter fields changed within a scope")
                for field, value in record["counts"].items():
                    old = previous.get(field)
                    if value is not None and old is not None and value < old:
                        errors.append(f"{prefix}: cumulative counter reset requires adapter handling")
            if accounting["fresh_session"] is not True and len(records) == 1 and (
                model["completeness"] == "complete" or any(value is not None for value in tokens.values())
            ):
                errors.append(f"{prefix}: resumed cumulative baseline alone is not measured consumption")
    if accounting["completeness"] == "complete" and (
        accounting["source_mode"] == "unknown" or not accounting["deduplicated"]
        or not accounting["method"]
        or any(model["completeness"] != "complete" for model in run["models"])
        or not any("orchestrator" in model["roles"] for model in run["models"])
    ):
        errors.append("accounting: complete whole-tree accounting requires the orchestrator and known, deduplicated model usage")
    return errors


def validate_contract(kind: str, record: dict[str, Any], policy: dict[str, Any],
                      task: dict[str, Any] | None = None, root: Path = ROOT) -> list[str]:
    if kind not in {"task", "advice", "run"}:
        return [f"unknown contract kind {kind!r}"]
    errors = validate_shape(record, load_json(root / "schemas" / f"{kind}.schema.json"))
    if errors:
        return errors
    if type(record["task_revision"]) is not int:
        errors.append("task_revision: expected a positive integer representation")
    if task is not None and (
        record["task_id"] != task["task_id"] or record["task_revision"] != task["task_revision"]
    ):
        errors.append("task identity: record belongs to a different or stale task revision")
    if kind == "task":
        roles = policy["profiles"][record["profile"]]["roles"]
        if record["owner_role"] not in roles:
            errors.append("owner_role: role is unavailable in this profile")
        if record["owner_role"] in {"advisor", "escalation"} and record["scope"]["write_paths"]:
            errors.append("scope.write_paths: advisory work must have an empty write scope")
    elif kind == "advice":
        decision = record["decision"]
        if decision in {"need_evidence", "escalate"} and not record["question"]:
            errors.append("advice: this decision requires a focused question")
        if decision == "revise" and not record["recommended_changes"]:
            errors.append("advice: revise requires a recommended change")
        if decision == "escalate":
            if not record["evidence"] or not record["escalation"]:
                errors.append("advice: escalation requires evidence and a reason")
            if task is not None and "escalation" not in policy["profiles"][task["profile"]]["roles"]:
                errors.append("advice: the task profile has no escalation role")
        elif record["escalation"] is not None:
            errors.append("advice: only an escalate decision may contain an escalation object")
    else:
        errors.extend(_usage_errors(record))
        client = record["client"]["name"]
        if {"codex": "openai", "claude_code": "anthropic"}[client] != record["provider"]:
            errors.append("run: client and provider adapter do not match")
        if task is not None and record["profile"] != task["profile"]:
            errors.append("run: profile differs from its task")
        roles = policy["profiles"][record["profile"]]["roles"]
        for model in record["models"]:
            if len(set(model["roles"])) != len(model["roles"]):
                errors.append("run: duplicate role within one model usage entry")
            for role in model["roles"]:
                if role not in roles:
                    errors.append(f"run: {role} is unavailable in the selected profile")
            if record["status"] == "success":
                for role in model["roles"]:
                    if role in roles and (
                        model["requested_model"] != roles[role][client]
                        or model["requested_effort"] != roles[role]["effort"]
                    ):
                        errors.append("run: success requires model and effort requests matching the supplied profile policy")
                if not model["actual_model"] or not model["actual_effort"]:
                    errors.append("run: success requires observed model and effort identities")
                if client == "codex" and model["actual_model"] != model["requested_model"]:
                    errors.append("run: success cannot conceal an exact-model substitution")
                if model["actual_effort"] != model["requested_effort"]:
                    errors.append("run: success cannot conceal an effort substitution")
        if record["status"] == "not_run":
            if record["evidence_kind"] != "example":
                errors.append("run: not_run cannot be measured evidence")
            if (record["client"]["version"] is not None
                    or record["verification"] != {"status": "not_run", "evidence": []}
                    or record["cost"] != {"amount": None, "currency": None, "kind": "unknown",
                                          "source": None, "price_basis": None}):
                errors.append("run: not_run cannot contain observed outcomes or costs")
            if record["accounting"] != {
                "scope": "whole_tree", "source_mode": "unknown", "completeness": "unknown",
                "deduplicated": False, "fresh_session": None, "method": None,
            }:
                errors.append("run: not_run cannot declare completed accounting")
            for model in record["models"]:
                if (model["actual_model"] is not None or model["actual_effort"] is not None
                        or model["raw_usage"] or model["completeness"] != "unknown"
                        or any(value is not None for value in model["normalized_tokens"].values())):
                    errors.append("run: not_run measurements must be null, never invented zeros")
        if record["status"] == "success" and (
            record["verification"]["status"] != "passed" or not record["verification"]["evidence"]
            or not record["client"]["version"]
            or not any("orchestrator" in model["roles"] for model in record["models"])
        ):
            errors.append("run: success requires an orchestrator, client version and verified acceptance evidence")
        if record["verification"]["status"] in {"passed", "failed"} and not record["verification"]["evidence"]:
            errors.append("verification: checked outcomes require evidence paths")
        cost = record["cost"]
        if cost["amount"] is not None:
            if cost["kind"] == "unknown" or not cost["currency"] or not cost["source"]:
                errors.append("cost: a known amount requires currency and provenance")
            if cost["kind"] == "estimated" and not cost["price_basis"]:
                errors.append("cost: an estimate requires a versioned price basis")
        elif cost["kind"] != "unknown":
            errors.append("cost: an unavailable amount must remain unknown")
    return errors


def validate_baselines(manifest: dict[str, Any], policy: dict[str, Any],
                       root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    if (manifest.get("schema_version") != "1.0" or manifest.get("stage") != 1
            or manifest.get("measurement_status") != "not_run"
            or manifest.get("launchable_in_stage1") is not False):
        errors.append("baselines: Stage 1 is an unmeasured, nonlaunchable specification")
    arms = manifest.get("baselines", [])
    ids = [arm["id"] for arm in arms]
    if len(set(ids)) != len(ids):
        errors.append("baselines: duplicate comparison ID")
    native_expected = {
        "codex-premium-alone", "codex-worker-alone", "codex-worker-context-only",
        "claude-premium-alone", "claude-worker-alone", "claude-worker-context-only",
        "claude-native-advisor", "claude-opusplan",
    }
    kit_expected = {
        f"{client}-kit-{profile}" for client in ("codex", "claude")
        for profile in policy["profiles"]
    }
    if set(ids) != native_expected | kit_expected:
        errors.append("baselines: expected eight native and six future kit arms")
    for arm in arms:
        label = f"baselines.{arm['id']}"
        if arm["execution_status"] != "not_run" or arm["launchable_in_stage1"] is not False:
            errors.append(f"{label}: has no Stage 1 execution evidence")
        if arm["harness"] not in {"codex", "claude_code"}:
            errors.append(f"{label}: unsupported client")
            continue
        entry = arm["entrypoint"]
        if entry["requires_locked_model_ids"] is not True:
            errors.append(f"{label}: model identities must be locked before measurement")
        for model in arm["model_roles"].values():
            if (model["requested_effort"] != "high" or model["resolved_model_id"] is not None
                    or model["effective_effort"] is not None):
                errors.append(f"{label}: requests High but cannot claim observed resolution")
        if arm["kind"] == "kit":
            profile = arm["profile"]
            expected = policy["profiles"].get(profile, {}).get("roles", {})
            actual = arm["model_roles"]
            if set(actual) != set(expected) or any(
                actual[role]["requested_model"] != mapping[arm["harness"]]
                for role, mapping in expected.items() if role in actual
            ):
                errors.append(f"{label}: models must match shared profile policy")
            if (entry["status"] != "not_implemented" or entry["executable"] is not None
                    or entry["argv_template"] is not None
                    or arm["readiness"] != ("requires_stage2" if profile == "simple" else "requires_stage3")):
                errors.append(f"{label}: future runtime must stay explicitly unimplemented")
        elif arm["kind"] == "native":
            if arm["profile"] is not None or entry["status"] != "documented_template":
                errors.append(f"{label}: native baseline must remain a documented template")
            worker = policy["profiles"]["simple"]["roles"]["orchestrator"]
            premium = policy["profiles"]["advanced"]["roles"]["orchestrator"]
            native_roles = {
                "premium-alone": {"main": premium},
                "worker-alone": {"main": worker},
                "worker-context-only": {"main": worker},
                "native-advisor": {"main": worker, "advisor": premium},
                "opusplan": {"planning": premium, "execution": worker},
            }.get(arm["arm"], {})
            if set(arm["model_roles"]) != set(native_roles) or any(
                arm["model_roles"][role]["requested_model"] != mapping[arm["harness"]]
                for role, mapping in native_roles.items() if role in arm["model_roles"]
            ):
                errors.append(f"{label}: native role requests differ from the defined comparison")
            argv = entry.get("argv_template", [])
            if any(flag in argv for flag in (
                "--dangerously-skip-permissions", "--yolo",
                "--dangerously-bypass-approvals-and-sandbox", "--full-auto",
            )):
                errors.append(f"{label}: unsupported or permission-bypassing recipe")
            if arm["harness"] == "codex" and "agents.enabled=false" not in argv:
                errors.append(f"{label}: single-model baseline must disable delegation")
            if arm["harness"] == "claude_code":
                if "--disallowedTools" not in argv or "Agent" not in argv:
                    errors.append(f"{label}: native baseline must disable unrelated subagents")
                disabled = entry["environment_template"].get("CLAUDE_CODE_DISABLE_ADVISOR_TOOL")
                if arm["arm"] != "native-advisor" and disabled != "1":
                    errors.append(f"{label}: unrelated native advisor must be disabled")
                if arm["arm"] == "native-advisor" and disabled is not None:
                    errors.append(f"{label}: native-advisor arm must not disable its intervention")
        else:
            errors.append(f"{label}: unknown comparison kind")
        path = arm.get("context_file")
        context = arm.get("context_policy")
        if context in {"fixed_context_only", "fixed_context_plus_kit"}:
            if path != "benchmarks/contexts/minimal-context.md" or not (root / path).is_file():
                errors.append(f"{label}: missing fixed context intervention")
        elif context == "task_only":
            if path is not None:
                errors.append(f"{label}: task-only arm cannot include the context intervention")
        else:
            errors.append(f"{label}: unknown context policy")
    return errors


def check_foundation(root: Path = ROOT) -> list[str]:
    errors: list[str] = []
    try:
        policy = load_json(root / "policy/profiles.json")
        errors.extend(validate_policy(policy))
        task = load_json(root / "examples/task.example.json")
        for filename, kind, context in (
            ("task.example.json", "task", None),
            ("advice.example.json", "advice", task),
            ("advice-escalation.example.json", "advice", None),
            ("run-unmeasured.example.json", "run", task),
        ):
            errors.extend(f"{filename}: {error}" for error in validate_contract(
                kind, load_json(root / "examples" / filename), policy, task=context, root=root
            ))
        unmeasured = load_json(root / "examples/run-unmeasured.example.json")
        if unmeasured["status"] != "not_run" or unmeasured["evidence_kind"] != "example":
            errors.append("run-unmeasured.example.json: must remain explicitly unmeasured")
        errors.extend(validate_baselines(load_json(root / "benchmarks/baselines.json"), policy, root))
        tasks = load_json(root / "benchmarks/tasks.json")
        if (tasks["schema_version"] != "1.0" or tasks["stage"] != 1
                or tasks["status"] != "specification_only" or tasks["measurement_status"] != "not_run"
                or tasks["fixture_status"] != "not_implemented"):
            errors.append("tasks: fictional fixture specifications have no measured results")
        ids = [task["id"] for task in tasks["tasks"]]
        if len(set(ids)) != len(ids) or set(ids) != {f"T{i:02}" for i in range(1, 13)}:
            errors.append("tasks: expected twelve uniquely identified task specifications")
        for item in tasks["tasks"]:
            if (item["status"] != "specification_only" or item["result_status"] != "not_run"
                    or not item["acceptance_criteria"] or not item["fixture_requirements"]
                    or not item["prompt"] or not item["prohibited_shortcuts"]):
                errors.append(f"tasks.{item['id']}: incomplete or prematurely measured specification")
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        errors.append(f"foundation: malformed or missing input: {error}")
    return errors


def main() -> int:
    errors = check_foundation()
    if errors:
        print("Stage 1 foundation validation failed:", file=sys.stderr)
        for error in errors:
            print(f"- {error}", file=sys.stderr)
        return 1
    print("Stage 1 foundation valid: 3 profiles, 3 contracts, 4 examples, "
          "14 comparison arms and 12 task specifications.")
    print("Offline consistency only. Model trials and savings measurements: not run.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
