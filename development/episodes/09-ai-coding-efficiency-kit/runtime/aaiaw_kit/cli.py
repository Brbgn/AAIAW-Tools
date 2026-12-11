"""Command-line entrypoint. Install/doctor/preview are offline or metadata-only."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import __version__
from .adapters import probe_client
from .bundle import render_bundle
from .core import (
    PACKAGE_ROOT, KitError, canonical_client, contained_path, json_text, parse_json,
    project_root, validate_task,
)
from .install import install_bundle, inspect_installation, uninstall_bundle
from .workflow import advise, run_task


def _client(value: str) -> str:
    if value == "both":
        return value
    try:
        return canonical_client(value)
    except KitError as error:
        raise argparse.ArgumentTypeError(str(error)) from error


def _positive(value: str) -> float:
    try:
        number = float(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("Use a positive finite number.") from error
    if not 0 < number <= 3600:
        raise argparse.ArgumentTypeError("Use a number greater than zero and at most 3600.")
    return number


def _task(value: str) -> dict:
    if value == "-":
        text = sys.stdin.read(131073)
    else:
        path = Path(value)
        if not path.is_file() or path.stat().st_size > 131072:
            raise KitError("The task must be a JSON file of at most 128 KiB.")
        text = path.read_text(encoding="utf-8")
    task = parse_json(text)
    validate_task(task)
    return task


def parser() -> argparse.ArgumentParser:
    result = argparse.ArgumentParser(
        description="AAIAW Simple implementation preview. No automatic model calls during setup."
    )
    result.add_argument("--version", action="version", version=__version__)
    commands = result.add_subparsers(dest="command", required=True)
    for action in ("install", "update"):
        command = commands.add_parser(action)
        command.add_argument("--project", default=".")
        command.add_argument("--client", type=_client, default=None if action == "update" else "codex")
        command.add_argument("--dry-run", action="store_true")
    command = commands.add_parser("uninstall")
    command.add_argument("--project", default=".")
    command.add_argument("--dry-run", action="store_true")
    command = commands.add_parser("doctor")
    command.add_argument("--project", default=".")
    command.add_argument("--client", type=_client, default="codex")
    command.add_argument("--executable", help="Explicit client executable for this metadata check.")
    command = commands.add_parser("example-task")
    command.add_argument("--project", default=".")
    command = commands.add_parser("report")
    command.add_argument("--project", default=".")
    command.add_argument("--run-id", required=True)
    for action in ("run", "advise"):
        command = commands.add_parser(action)
        command.add_argument("--project", default=".")
        command.add_argument("--client", type=_client, default="codex")
        command.add_argument("--task", required=True, help="Task JSON path, or - for stdin.")
        command.add_argument("--timeout", type=_positive, default=300 if action == "run" else 180)
        command.add_argument("--max-turns", type=int, default=12 if action == "run" else 6)
        command.add_argument("--max-budget-usd", type=_positive, default=None,
                             help="Claude estimate stop for this invocation only; separate advice is excluded and overshoot is possible.")
        command.add_argument("--executable", help="Explicit client executable.")
        command.add_argument("--dry-run", action="store_true",
                             help="Validate the task and show the requested route without model calls.")
        if action == "advise":
            command.add_argument("--question", required=True)
            command.add_argument("--excerpt", action="append", default=[])
            command.add_argument("--follow-up", action="store_true")
    return result


def dispatch(args: argparse.Namespace) -> dict:
    project = project_root(args.project)
    client = getattr(args, "client", "codex")
    if args.command == "update" and client is None:
        installed = inspect_installation(project)
        if installed.get("status") != "intact":
            raise KitError("An intact existing installation is required for update.")
        clients = installed["clients"]
    else:
        clients = ["codex", "claude_code"] if client == "both" else [client]
    if args.command in {"install", "update"}:
        return install_bundle(
            project, render_bundle(clients), version=__version__, clients=clients,
            dry_run=args.dry_run, update=args.command == "update",
        )
    if args.command == "uninstall":
        return uninstall_bundle(project, dry_run=args.dry_run)
    if args.command == "doctor":
        probes = {value: probe_client(value, executable=args.executable, project=project)
                  for value in clients}
        byte_counts = {
            name: len((PACKAGE_ROOT / "skills" / name / "SKILL.md").read_bytes())
            for name in ("aaiaw-work", "aaiaw-advice")
        }
        return {
            "runtime_version": __version__, "profile_available": "simple",
            "installation": inspect_installation(project), "clients": probes,
            "skill_utf8_bytes": byte_counts, "skill_tokens": None,
            "live_compatibility": "A metadata check is not a live model test.",
            "platform_validation": "See the repository validation record for observed platforms.",
        }
    if args.command == "example-task":
        return {
            "schema_version": "1.0", "task_id": "replace-with-task-id", "task_revision": 1,
            "goal": "Replace this with the requested outcome.",
            "profile": "simple", "owner_role": "orchestrator",
            "scope": {"read_paths": ["."], "write_paths": []},
            "constraints": ["Preserve applicable project instructions."],
            "acceptance": ["Replace this with an observable acceptance criterion."],
            "context": {"evidence_paths": [], "decisions": []},
            "verification": {"commands": [], "expected": ["Specify the relevant expected result."]},
            "stop_if": ["A required decision or permission is missing."],
        }
    if args.command == "report":
        if not args.run_id or any(char not in "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_" for char in args.run_id):
            raise KitError("Use the run ID returned by a managed execution.")
        path = contained_path(project, f".aaiaw-kit/runs/{args.run_id}/run.json")
        if path.stat().st_size > 131072:
            raise KitError("The run record exceeds the report size limit.")
        return parse_json(path.read_text(encoding="utf-8"))
    if client == "both":
        raise KitError("Choose one client for each model execution.")
    if not 1 <= args.max_turns <= 50:
        raise KitError("Use a maximum turn count from 1 through 50.")
    task = _task(args.task)
    if args.dry_run:
        from .core import make_packet, policy
        role = "advisor" if args.command == "advise" else "orchestrator"
        packet_bytes = None
        if role == "advisor":
            packet, _ = make_packet(project, task, args.question, args.excerpt)
            packet_bytes = len(packet.encode("utf-8"))
        return {
            "status": "preview_only", "model_calls": 0, "client": client, "role": role,
            "requested_model": policy()["profiles"]["simple"]["roles"][role][client],
            "requested_effort": "high", "packet_bytes": packet_bytes,
            "timeout_seconds": args.timeout, "max_turns_requested": args.max_turns,
            "estimated_budget_requested_usd": args.max_budget_usd,
            "capability_note": "Client-specific controls require doctor/preflight. Codex has no asserted per-run cost cap.",
        }
    common = dict(
        timeout=args.timeout, max_turns=args.max_turns,
        max_budget_usd=args.max_budget_usd, executable=args.executable,
    )
    if args.command == "advise":
        return advise(project, task, client, args.question, excerpts=args.excerpt,
                      follow_up=args.follow_up, **common)
    return run_task(project, task, client, **common)


def main(argv: list[str] | None = None) -> int:
    try:
        result = dispatch(parser().parse_args(argv))
        print(json_text(result), end="")
        if result.get("status") in {"incomplete", "invalid_advice"} or result.get("execution_status") in {"failed", "incomplete"}:
            return 2
        if "clients" in result and isinstance(result["clients"], dict):
            if any(not item.get("ready_for_worker") or not item.get("ready_for_advisor")
                   for item in result["clients"].values()):
                return 2
        return 0
    except (ValueError, OSError) as error:
        print(json.dumps({"status": "blocked", "error": str(error)}), file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print('{"status":"interrupted","usage":"incomplete"}', file=sys.stderr)
        return 130
