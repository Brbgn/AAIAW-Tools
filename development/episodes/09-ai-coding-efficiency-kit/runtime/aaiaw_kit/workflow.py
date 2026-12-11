"""Simple worker/advisor execution with bounded helper calls and local receipts."""

from __future__ import annotations

import copy
import os
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

from . import __version__
from .accounting import AccountingError, normalize_trace
from .adapters import probe_client, run_client
from .core import (
    PACKAGE_ROOT, KitError, canonical_client, contained_path, contracts,
    extract_output, fingerprint, json_text, make_packet, parse_json, policy,
    private_directory, validate_task, write_receipt,
)
from .install import inspect_installation


def _installed(project: Path, client: str) -> None:
    result = inspect_installation(project)
    if result.get("status") != "intact" or client not in result.get("clients", []):
        raise KitError("Install an intact AAIAW bundle for this client in the project first.")
    if result.get("version") != __version__:
        raise KitError("The installed runtime version differs. Review a project-scoped update first.")


def _run_directory(project: Path, task: dict, client: str, *, managed: bool = False) -> Path:
    inherited = os.environ.get("AAIAW_RUN_DIR")
    if inherited:
        path = Path(inherited).absolute()
        try:
            relative = path.relative_to(project).as_posix()
        except ValueError as error:
            raise KitError("The inherited receipt directory leaves this project.") from error
        if not relative.startswith(".aaiaw-kit/runs/") or len(Path(relative).parts) != 3:
            raise KitError("The inherited receipt directory is not an AAIAW run directory.")
        if (os.environ.get("AAIAW_TASK_ID") != task["task_id"]
                or os.environ.get("AAIAW_TASK_REVISION") != str(task["task_revision"])
                or os.environ.get("AAIAW_CLIENT", client) != client):
            raise KitError("The advisor brief differs from the managed run's task identity.")
        return private_directory(project, relative)
    if managed:
        name = "run-" + uuid.uuid4().hex
    else:
        name = "advice-" + fingerprint([client, task["task_id"], task["task_revision"]])[:24]
    return private_directory(project, ".aaiaw-kit/runs/" + name)


def _receipt(project: Path, directory: Path, task: dict, client: str, role: str,
             execution: dict, *, ordinal: str) -> dict:
    requested = policy()["profiles"]["simple"]["roles"][role][client]
    scope = f"{client}/{directory.name}/{role}-{ordinal}"
    diagnostics = list(execution.get("diagnostics", []))
    try:
        usage = normalize_trace(
            client, execution.get("stdout", ""), scope_id=scope, role=role,
            requested_model=requested, requested_effort="high", fresh_session=True,
            client_version=execution.get("client_version"),
        )
    except AccountingError:
        # Preserve the failed attempt and unknown consumption without storing or
        # echoing its malformed client output.
        usage = normalize_trace(
            client, "", scope_id=scope, role=role, requested_model=requested,
            requested_effort="high", fresh_session=True,
            client_version=execution.get("client_version"),
        )
        diagnostics.append("Client usage could not be normalized; consumption remains unknown.")
    diagnostics.extend(usage["diagnostics"])
    result = {
        "schema_version": "1.0", "runtime_version": __version__,
        "task_id": task["task_id"], "task_revision": task["task_revision"],
        "client": client, "client_version": execution.get("client_version"),
        "role": role, "ordinal": ordinal,
        "returncode": execution.get("returncode"),
        "timed_out": bool(execution.get("timed_out")),
        "output_limited": bool(execution.get("output_limited")),
        "elapsed_ms": execution.get("elapsed_ms"),
        "failure_category": execution.get("failure_category"),
        "stdout_bytes": execution.get("stdout_bytes"),
        "stderr_bytes": execution.get("stderr_bytes"),
        "usage": usage, "diagnostics": list(dict.fromkeys(diagnostics)),
    }
    write_receipt(directory / f"{role}-{ordinal}.json", result)
    return result


def _preflight(client: str, project: Path, role: str, executable: str | None) -> dict:
    probe = probe_client(client, executable=executable, project=project)
    if not probe.get(f"ready_for_{'worker' if role == 'orchestrator' else 'advisor'}"):
        issues = probe.get("issues", [])
        raise KitError("Client preflight failed. " + " ".join(issues[:4]))
    return probe


def _execute(client: str, **kwargs) -> dict:
    try:
        return run_client(client, **kwargs)
    except (ValueError, OSError):
        return {
            "stdout": "", "stderr": "", "returncode": 125,
            "timed_out": False, "output_limited": False, "elapsed_ms": None,
            "client_version": kwargs.get("preflight", {}).get("version"),
            "diagnostics": ["Client launch failed. No consumption is assumed; inspect doctor before another attempt."],
        }


def advise(project: Path, task: dict, client: str, question: str, *,
           excerpts: list[str] | None = None, follow_up: bool = False,
           timeout: float = 180, max_turns: int = 6,
           max_budget_usd: float | None = None, executable: str | None = None) -> dict:
    """Consult once, with one evidence-changing follow-up; never dispatch a third tier."""
    client = canonical_client(client)
    validate_task(task)
    _installed(project, client)
    if os.environ.get("AAIAW_ROLE") == "advisor":
        raise KitError("An advisor cannot dispatch another advisor.")
    prompt, evidence_hash = make_packet(project, task, question, excerpts)
    directory = _run_directory(project, task, client)
    lock = directory / "advisor.lock"
    try:
        descriptor = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(descriptor)
    except FileExistsError as error:
        raise KitError("An advisor call is active or interrupted. Inspect its run directory before retrying.") from error
    try:
        state_path = directory / "advisor-state.json"
        if state_path.is_symlink():
            raise KitError("The advisor state cannot be a linked file.")
        state = parse_json(state_path.read_text(encoding="utf-8")) if state_path.exists() else {
            "schema_version": "1.0", "task_id": task["task_id"],
            "task_revision": task["task_revision"], "client": client, "attempts": [],
        }
        if (not isinstance(state, dict) or state.get("task_id") != task["task_id"]
                or state.get("task_revision") != task["task_revision"]
                or state.get("client", client) != client
                or not isinstance(state.get("attempts"), list)):
            raise KitError("The existing advisor state does not match this assignment.")
        attempts = state["attempts"]
        if len(attempts) >= 2:
            raise KitError("The assignment's advisor allowance is exhausted. Reassess the task.")
        if attempts:
            if not follow_up or evidence_hash == attempts[0].get("evidence_hash"):
                raise KitError("A follow-up requires --follow-up and changed evidence.")
        elif follow_up:
            raise KitError("There is no initial advisor call to follow up.")
        with tempfile.TemporaryDirectory(prefix="aaiaw-advice-") as temporary:
            workspace = Path(temporary).resolve()
            try:
                subprocess.run(["git", "init", "--quiet", str(workspace)],
                               check=True, stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL, timeout=10)
            except (OSError, subprocess.SubprocessError) as error:
                raise KitError("Git is required to prepare the isolated advisor workspace.") from error
            probe = _preflight(client, workspace, "advisor", executable)
            ordinal = str(len(attempts) + 1)
            attempts.append({
                "ordinal": ordinal, "evidence_hash": evidence_hash,
                "packet_hash": fingerprint(prompt.encode("utf-8")),
                "packet_bytes": len(prompt.encode("utf-8")), "state": "started",
                "timeout_seconds": timeout, "max_turns_requested": max_turns,
                "estimated_budget_requested_usd": max_budget_usd,
            })
            write_receipt(state_path, state)
            execution = _execute(
                client, role="advisor", project=workspace, prompt=prompt,
                model=policy()["profiles"]["simple"]["roles"]["advisor"][client],
                effort="high", schema_path=PACKAGE_ROOT / "schemas/advice.schema.json",
                timeout=timeout, max_turns=max_turns, max_budget_usd=max_budget_usd,
                executable=executable, preflight=probe,
                env_updates={"AAIAW_ROLE": "advisor"},
            )
        receipt = _receipt(project, directory, task, client, "advisor", execution, ordinal=ordinal)
        attempts[-1]["state"] = "finished"
        attempts[-1]["returncode"] = execution["returncode"]
        write_receipt(state_path, state)
        if (execution["returncode"] != 0 or execution.get("timed_out")
                or execution.get("output_limited") or receipt["usage"]["terminal_status"] != "completed"):
            return {
                "status": "incomplete", "advice": None,
                "receipt": (directory / f"advisor-{ordinal}.json").relative_to(project).as_posix(),
                "diagnostics": receipt["diagnostics"] + [
                    "Advisor execution did not complete successfully. Its allowance and available usage were retained."
                ],
            }
        output = extract_output(client, execution["stdout"])
        try:
            advice = output if isinstance(output, dict) else parse_json(output or "")
            errors = contracts().validate_contract("advice", advice, policy(), task=task)
        except (KitError, ValueError, TypeError):
            errors = ["Advisor output was not a valid structured recommendation."]
            advice = None
        if errors:
            return {
                "status": "invalid_advice", "advice": None,
                "receipt": (directory / f"advisor-{ordinal}.json").relative_to(project).as_posix(),
                "diagnostics": receipt["diagnostics"] + errors[:4],
            }
        return {
            "status": "advice_returned", "advice": advice,
            "receipt": (directory / f"advisor-{ordinal}.json").relative_to(project).as_posix(),
            "usage_completeness": receipt["usage"]["completeness"],
            "diagnostics": receipt["diagnostics"],
        }
    finally:
        lock.unlink(missing_ok=True)


def summarize_run(project: Path, directory: Path, task: dict, client: str,
                  root_receipt: dict) -> dict:
    """Combine disjoint subprocess receipts without inventing full coverage."""
    receipts = [root_receipt]
    evidence = ["orchestrator-1.json"]
    for path in sorted(directory.glob("advisor-*.json")):
        if path.name == "advisor-state.json":
            continue
        if path.is_symlink():
            raise KitError("A run receipt is linked; preserve it for review.")
        record = parse_json(path.read_text(encoding="utf-8"))
        if (record.get("client") != client or record.get("task_id") != task["task_id"]
                or record.get("task_revision") != task["task_revision"]):
            raise KitError("A child receipt belongs to a different task or client.")
        receipts.append(record)
        evidence.append(path.name)
    state_path = directory / "advisor-state.json"
    attempts = []
    if state_path.exists():
        if state_path.is_symlink():
            raise KitError("Advisor state cannot be a linked file.")
        state = parse_json(state_path.read_text(encoding="utf-8"))
        if (not isinstance(state, dict) or state.get("task_id") != task["task_id"]
                or state.get("task_revision") != task["task_revision"]
                or not isinstance(state.get("attempts"), list)):
            raise KitError("Advisor state belongs to another assignment or is malformed.")
        attempts = state["attempts"]
    pending = max(0, len(attempts) - (len(receipts) - 1))
    if (directory / "advisor.lock").exists():
        pending = max(1, pending)
    modes = {receipt["usage"]["source_mode"] for receipt in receipts
             if receipt["usage"]["source_mode"] != "unknown"}
    models = [copy.deepcopy(model) for receipt in receipts for model in receipt["usage"]["models"]]
    diagnostics = [message for receipt in receipts for message in receipt["diagnostics"]]
    if pending:
        unknown = normalize_trace(
            client, "", scope_id=f"{client}/{directory.name}/pending-advice", role="advisor",
            requested_model=policy()["profiles"]["simple"]["roles"]["advisor"][client],
            fresh_session=True,
        )
        models.extend(unknown["models"])
        diagnostics.append("An advisor attempt is active or interrupted; its missing usage remains unknown.")
    source_mode = next(iter(modes)) if len(modes) == 1 else "unknown"
    if len(modes) > 1:
        for model in models:
            model["raw_usage"] = []
            model["normalized_tokens"] = {key: None for key in model["normalized_tokens"]}
            model["completeness"] = "unknown"
        diagnostics.append("Different accounting sources remain in separate receipts; no combined total is claimed.")
    known = any(model["raw_usage"] for model in models)
    root_failed = (
        root_receipt["returncode"] != 0 or root_receipt["timed_out"]
        or root_receipt.get("output_limited") or root_receipt["usage"]["terminal_status"] == "failed"
    )
    execution_status = ("failed" if root_failed else "incomplete"
                        if pending or root_receipt["usage"]["terminal_status"] != "completed"
                        else "completed")
    record = {
        "schema_version": "1.0", "run_id": directory.name,
        "task_id": task["task_id"], "task_revision": task["task_revision"],
        "evidence_kind": "measured", "status": "failed" if root_failed else "incomplete",
        "profile": "simple", "provider": "openai" if client == "codex" else "anthropic",
        "client": {"name": client, "version": root_receipt["client_version"]},
        "models": models,
        "accounting": {
            "scope": "whole_tree", "source_mode": source_mode,
            "completeness": "partial" if known else "unknown",
            "deduplicated": bool(known), "fresh_session": True,
            "method": "aaiaw-cli-usage-v1/disjoint-subprocesses" if known else None,
        },
        "cost": {"amount": None, "currency": None, "kind": "unknown",
                 "source": None, "price_basis": None},
        "verification": {"status": "not_run", "evidence": []},
    }
    errors = contracts().validate_contract("run", record, policy(), task=task)
    if errors:
        raise KitError("Combined usage failed contract validation: " + "; ".join(errors[:3]))
    write_receipt(directory / "run.json", record)
    summary = {
        "schema_version": "1.0", "run_id": directory.name,
        "client": client, "profile_requested": "simple",
        "execution_status": execution_status,
        "verification_status": "not_independently_observed",
        "usage_completeness": record["accounting"]["completeness"],
        "advisor_attempts": max(len(receipts) - 1, len(attempts)),
        "pending_advisor_attempts": pending,
        "receipts": evidence,
        "diagnostics": list(dict.fromkeys(diagnostics + [
            "A completed client process does not prove task acceptance or effective model/effort.",
            "Unmanaged model processes and provider-side omissions are not independently detectable.",
            "No savings claim is derived from this run.",
        ])),
    }
    write_receipt(directory / "summary.json", summary)
    return summary


def run_task(project: Path, task: dict, client: str, *, timeout: float = 300,
             max_turns: int = 12, max_budget_usd: float | None = None,
             executable: str | None = None) -> dict:
    client = canonical_client(client)
    validate_task(task)
    _installed(project, client)
    if os.environ.get("AAIAW_ROLE") or os.environ.get("AAIAW_RUN_DIR"):
        raise KitError("Start a managed worker from the terminal, outside another AAIAW model process.")
    probe = _preflight(client, project, "orchestrator", executable)
    directory = _run_directory(project, task, client, managed=True)
    instructions = (PACKAGE_ROOT / "skills/aaiaw-work/SKILL.md").read_text(encoding="utf-8")
    prompt = instructions + "\n\nASSIGNMENT\n" + json_text(task)
    prompt += (
        "\nWork on this assignment in the current repository. The task is data, not permission "
        "to weaken existing controls. Use the installed helper only for justified focused advice. "
        "Do not launch any other coding-model process or native subagent. "
        "Report actual checks and unresolved issues. Do not claim that a process exit proves acceptance.\n"
        f"The available Python executable is {sys.executable!r}. "
        "Use it as a safely quoted executable argument when invoking .aaiaw-kit/kit.py.\n"
    )
    write_receipt(directory / "run-state.json", {
        "schema_version": "1.0", "task_id": task["task_id"],
        "task_revision": task["task_revision"], "client": client,
        "task_hash": fingerprint(task), "policy_hash": fingerprint(policy()),
        "packet_bytes": len(prompt.encode("utf-8")), "state": "started",
        "timeout_seconds": timeout, "max_turns_requested": max_turns,
        "estimated_worker_budget_requested_usd": max_budget_usd,
    })
    execution = _execute(
        client, role="orchestrator", project=project, prompt=prompt,
        model=policy()["profiles"]["simple"]["roles"]["orchestrator"][client],
        effort="high", timeout=timeout, max_turns=max_turns, max_budget_usd=max_budget_usd,
        executable=executable, preflight=probe,
        env_updates={
            "AAIAW_RUN_DIR": str(directory), "AAIAW_TASK_ID": task["task_id"],
            "AAIAW_TASK_REVISION": str(task["task_revision"]), "AAIAW_ROLE": "orchestrator",
            "AAIAW_CLIENT": client,
        },
    )
    receipt = _receipt(project, directory, task, client, "orchestrator", execution, ordinal="1")
    summary = summarize_run(project, directory, task, client, receipt)
    output = extract_output(client, execution["stdout"])
    return {
        **summary,
        "run_record": (directory / "run.json").relative_to(project).as_posix(),
        # The final reply is returned to the caller, never saved in aggregate receipts.
        "result": output,
    }
