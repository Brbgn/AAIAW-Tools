#!/usr/bin/env python3
"""Opt-in fictional client smoke. Default mode invokes no model or client."""

from __future__ import annotations

import argparse
import copy
import datetime
import json
import platform
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "runtime"))

from aaiaw_kit import __version__
from aaiaw_kit.bundle import render_bundle
from aaiaw_kit.core import KitError, contracts, json_text
from aaiaw_kit.install import install_bundle, inspect_installation
from aaiaw_kit.workflow import advise, run_task


def public_usage(receipt: dict) -> dict:
    usage = receipt["usage"]
    return {
        "elapsed_ms": receipt["elapsed_ms"],
        "completeness": usage["completeness"],
        "terminal_status": usage["terminal_status"],
        "models": [{
            "roles": model["roles"],
            "requested_model": model["requested_model"],
            "actual_model": model["actual_model"],
            "requested_effort": model["requested_effort"],
            "actual_effort": model["actual_effort"],
            "normalized_tokens": model["normalized_tokens"],
            "raw_counters": [{"source": record["source"], "counts": record["counts"]}
                             for record in model["raw_usage"]],
        } for model in usage["models"]],
    }


def smoke(client: str, *, live: bool = False) -> dict:
    result = {
        "schema_version": "1.0", "runtime_version": __version__,
        "evidence_kind": "observed_live" if live else "offline_preparation",
        "checked_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "platform": platform.system(), "python": platform.python_version(),
        "client": client, "client_version": None,
        "status": "prepared", "client_invocation_attempts": 0,
        "bounds": {
            "maximum_client_invocations": 2,
            "worker_timeout_seconds": 180, "advisor_timeout_seconds": 90,
            "requested_worker_turns": 6, "requested_advisor_turns": 2,
            "codex_turn_cap_supported": False, "estimated_budget_usd": None,
        },
        "savings_measurement": "not_run",
        "quality_comparison": "not_run",
        "worker": {"status": "not_run"}, "advisor": {"status": "not_run"},
        "limitations": [
            "This is connectivity and fixture behavior evidence, not a savings benchmark.",
            "Worker and direct advisor are separate smoke invocations; nested routing has offline integration coverage.",
            "Unknown served model, effective effort and cache fields remain unknown.",
            "A live result applies only to its recorded platform and client version.",
        ],
    }
    with tempfile.TemporaryDirectory(prefix="aaiaw-smoke-") as directory:
        project = Path(directory).resolve()
        for path in (ROOT / "tests/fixtures/smoke").iterdir():
            if path.is_file():
                shutil.copyfile(path, project / path.name)
        originals = {path.name: path.read_bytes() for path in project.iterdir() if path.is_file()}
        subprocess.run(["git", "init", "--quiet", str(project)], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
        install_bundle(project, render_bundle([client]), version=__version__, clients=[client])
        task = contracts().load_json(ROOT / "tests/fixtures/smoke-task.json")
        if not live:
            result["installation"] = "validated_in_temporary_project"
            return result
        try:
            result["client_invocation_attempts"] += 1
            worker = run_task(project, task, client, timeout=180, max_turns=6)
            run_record = contracts().load_json(project / worker["run_record"])
            receipt = contracts().load_json(
                (project / worker["run_record"]).parent / "orchestrator-1.json"
            )
            result["client_version"] = receipt["client_version"]
            expected = originals["catalog.py"].replace(b'FILTER_LABEL = "Availablity"',
                                                        b'FILTER_LABEL = "Availability"')
            exact_patch = (project / "catalog.py").read_bytes() == expected
            preserved = all((project / name).read_bytes() == content
                            for name, content in originals.items() if name != "catalog.py")
            allowed = set(originals) | {".git", ".aaiaw-kit", ".agents", ".codex",
                                        ".claude", "__pycache__"}
            no_extra_top_level = {path.name for path in project.iterdir()} <= allowed
            helper_intact = inspect_installation(project)["status"] == "intact"
            checks = None
            if exact_patch and preserved and no_extra_top_level and helper_intact:
                # Import only after exact source, test and helper checks. Isolated
                # Python excludes user/PYTHONPATH injection for this fictional grader.
                checks = subprocess.run(
                    [sys.executable, "-I", "-m", "unittest", "discover",
                     "-s", str(project), "-p", "test_catalog.py", "-q"],
                    cwd=project, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    timeout=15, check=False,
                )
            passed = (worker["execution_status"] == "completed" and exact_patch
                      and preserved and no_extra_top_level and helper_intact
                      and checks is not None and checks.returncode == 0
                      and worker["advisor_attempts"] == 0)
            result["worker"] = {
                "status": "passed" if passed else "failed",
                "execution_status": worker["execution_status"],
                "exact_requested_patch": exact_patch, "other_fixture_files_preserved": preserved,
                "no_extra_top_level_files": no_extra_top_level, "helper_intact": helper_intact,
                "independent_test_exit_code": checks.returncode if checks is not None else None,
                "advisor_attempts": worker["advisor_attempts"],
                "run_status": run_record["status"], "usage": public_usage(receipt),
            }
            if not passed:
                result["status"] = "worker_check_failed"
                return result
            advice_task = copy.deepcopy(task)
            advice_task["task_id"] = "fictional-catalog-advice"
            advice_task["goal"] = "Explain whether the display label participates in the availability filter."
            advice_task["scope"]["write_paths"] = []
            advice_task["constraints"] = ["Advice only; keep all project files unchanged."]
            advice_task["acceptance"] = ["Ground the recommendation in the supplied catalog.py evidence."]
            before_advice = {name: (project / name).read_bytes() for name in originals}
            result["client_invocation_attempts"] += 1
            answer = advise(
                project, advice_task, client,
                "Does FILTER_LABEL participate in available_items filtering? Explain the implication for changing that label.",
                timeout=90, max_turns=2,
            )
            receipt = contracts().load_json(project / answer["receipt"])
            unchanged = all((project / name).read_bytes() == content for name, content in before_advice.items())
            valid = answer["status"] == "advice_returned"
            grounded = valid and any(item["path"] == "catalog.py" for item in answer["advice"]["evidence"])
            result["advisor"] = {
                "status": "passed" if valid and grounded and unchanged else "failed",
                "structured_recommendation_valid": valid, "references_supplied_evidence": grounded,
                "fixture_files_unchanged": unchanged, "usage": public_usage(receipt),
            }
            result["status"] = "passed" if result["advisor"]["status"] == "passed" else "advisor_check_failed"
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            result["status"] = "blocked"
            result["diagnostic"] = str(error)
    return result


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--client", choices=["codex", "claude_code"], default="codex")
    parser.add_argument("--live", action="store_true",
                        help="Use the configured account for up to two bounded client invocations.")
    parser.add_argument("--record", type=Path,
                        help="Explicit path for numeric summary only; an existing file is never overwritten.")
    args = parser.parse_args(argv)
    if args.record and args.record.exists():
        parser.error("Choose a new record path; existing evidence is preserved.")
    result = smoke(args.client, live=args.live)
    text = json_text(result)
    if args.record:
        args.record.parent.mkdir(parents=True, exist_ok=True)
        with args.record.open("x", encoding="utf-8") as handle:
            handle.write(text)
    print(text, end="")
    return 0 if result["status"] in {"prepared", "passed"} else 2


if __name__ == "__main__":
    raise SystemExit(main())
