"""Bounded subprocess adapters for the Simple profile.

Preflight invokes metadata commands only. Inference occurs only in run_client().
No function changes personal settings, copies credentials, or bypasses approvals.
"""

from __future__ import annotations

import json
import math
import os
from pathlib import Path
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
from typing import Any

MAX_CAPTURE_BYTES = 8 * 1024 * 1024
MAX_PROMPT_BYTES = 1024 * 1024
MAX_SCHEMA_BYTES = 256 * 1024
MAX_DIAGNOSTIC_CHARACTERS = 64 * 1024
REQUIRED_ADVISOR_FEATURES = (
    "shell_tool", "apps", "plugins", "memories", "request_permissions_tool",
)
OPTIONAL_ADVISOR_FEATURES = (
    "browser_use", "browser_use_external", "computer_use",
    "image_generation", "view_image", "skill_search", "code_mode",
)
HOOK_WARNING = (
    "Inherited trusted hooks and client startup processes can act outside model "
    "tools. This adapter does not provide full-host isolation."
)


def _diagnostic_records(stdout: str) -> list[dict[str, Any]]:
    """Read bounded structured records without trusting their shape."""
    segments = [stdout]
    if len(stdout) > MAX_DIAGNOSTIC_CHARACTERS:
        half = MAX_DIAGNOSTIC_CHARACTERS // 2
        segments = [stdout[:half], stdout[-half:]]
    records = []
    for limited in segments:
        try:
            records.append(json.loads(limited))
        except (ValueError, RecursionError):
            lines = limited.splitlines()
            if len(lines) > 256:
                lines = lines[:128] + lines[-128:]
            for line in lines:
                try:
                    records.append(json.loads(line))
                except (ValueError, RecursionError):
                    continue
    return [record for record in records if isinstance(record, dict)]


def _structured_failure_observed(stdout: str) -> bool:
    """Explicit terminal errors can accompany a zero process exit status."""
    error_seen = False
    terminal_failure = None
    for record in _diagnostic_records(stdout):
        kind = record.get("type")
        if kind == "error":
            error_seen = True
        elif kind == "turn.failed":
            terminal_failure = True
        elif kind == "turn.completed":
            terminal_failure = False
        elif kind == "result" and type(record.get("is_error")) is bool:
            terminal_failure = record["is_error"]
    return error_seen if terminal_failure is None else terminal_failure


def _structured_error_fields(stdout: str) -> str:
    """Inspect error messages only, never ordinary assistant/result text."""
    messages = []
    for record in _diagnostic_records(stdout):
        kind = record.get("type")
        if not isinstance(kind, str):
            continue
        if kind not in {"error", "turn.failed"} and not (
                kind == "result" and record.get("is_error") is True):
            continue
        if kind == "error" and isinstance(record.get("message"), str):
            messages.append(record["message"])
        error = record.get("error")
        if isinstance(error, str):
            messages.append(error)
        elif isinstance(error, dict):
            messages.extend(error[key] for key in ("message", "code", "type")
                            if isinstance(error.get(key), str))
        if kind == "result" and isinstance(record.get("errors"), list):
            messages.extend(value for value in record["errors"] if isinstance(value, str))
    return "\n".join(messages)[:MAX_DIAGNOSTIC_CHARACTERS]


def classify_failure(stderr: str, stdout: str = "") -> str:
    """Return a fixed diagnostic hint, never a proven cause or matched content.

    Only bounded stderr and known structured error fields are inspected. Paths,
    URLs, credentials, ordinary assistant text and arbitrary excerpts are never
    returned by this function.
    """
    text = (stderr[:MAX_DIAGNOSTIC_CHARACTERS] + "\n" + _structured_error_fields(stdout)).lower()
    if "aaiaw supervisor:" in text:
        return "supervision"
    if (any(value in text for value in (
            "authentication failed", "authentication_error", "not logged in",
            "invalid api key", "incorrect api key", "missing api key",
            "401 unauthorized", "403 forbidden"))
            or re.search(r"\bstatus(?: code)?\s*[:=]\s*(?:401|403)\b", text)):
        return "authentication"
    if (any(value in text for value in ("model_not_found", "unsupported model", "unknown model"))
            or re.search(r"\bmodel\b[^\n]{0,160}\b(?:not found|not supported|unavailable|"
                         r"does not exist|not accessible|access denied)\b", text)):
        return "model_access"
    if any(value in text for value in (
            "error sending request", "failed to connect", "could not resolve host",
            "dns error", "dns resolution failed", "network is unreachable",
            "connection refused", "connection reset", "tls handshake failed",
            "certificate verify failed", "certificate verification failed",
            "stream disconnected before completion")):
        return "network"
    if any(value in text for value in (
            "permission denied", "operation not permitted", "sandbox initialization failed",
            "failed to initialize sandbox", "sandbox setup failed", "bwrap:",
            "not inside a trusted directory")):
        return "sandbox_or_permission"
    if any(value in text for value in (
            "unexpected argument", "unrecognized option", "unknown option", "invalid command",
            "unknown subcommand", "unrecognized subcommand", "invalid json schema",
            "invalid schema", "failed to parse schema", "invalid configuration",
            "error parsing configuration")):
        return "invalid_command_or_schema"
    return "unknown"


def _failure_hint(result: dict[str, Any]) -> None:
    """Attach fixed fields without retaining a raw diagnostic excerpt."""
    failed = (result.get("returncode") != 0 or result.get("timed_out")
              or result.get("output_limited") or _structured_failure_observed(result.get("stdout", "")))
    result["failure_category"] = None
    if failed:
        category = classify_failure(result.get("stderr", ""), result.get("stdout", ""))
        result["failure_category"] = category
        result["diagnostics"].append(
            f"Client failure hint: {category}. This classification does not establish a cause."
        )


def _client_name(client: str) -> str:
    if client == "claude":
        return "claude_code"
    if client not in {"codex", "claude_code"}:
        raise ValueError("client must be codex or claude_code")
    return client


def _positive_number(value: Any, label: str) -> float:
    if type(value) not in (int, float) or not math.isfinite(value) or value <= 0:
        raise ValueError(f"{label} must be a finite positive number")
    return float(value)


def _resolve_launch(client: str, executable: str | None,
                    env: dict[str, str]) -> tuple[list[str], str | None]:
    """Avoid Windows batch shims. Use native executables or a known Node entry."""
    default = "codex" if client == "codex" else "claude"
    search_path = env.get("PATH")
    resolved = executable
    if resolved is None and os.name == "nt":
        resolved = shutil.which(default + ".exe", path=search_path)
    if resolved is None:
        resolved = shutil.which(default, path=search_path)
    elif not Path(resolved).is_file():
        resolved = shutil.which(str(resolved), path=search_path)
    if not resolved or not Path(resolved).is_file():
        return [], f"{default} executable was not found"
    path = Path(resolved).resolve()
    if path.suffix.lower() not in {".cmd", ".bat", ".ps1"}:
        return [str(path)], None
    native = path.with_suffix(".exe")
    if native.is_file():
        return [str(native.resolve())], None
    package_entries = [Path("node_modules/@openai/codex/bin/codex.js")]
    if client == "claude_code":
        package_root = path.parent / "node_modules/@anthropic-ai/claude-code"
        native_entry = package_root / "bin/claude.exe"
        if native_entry.is_file():
            try:
                with native_entry.open("rb") as stream:
                    header = stream.read(4)
                if header.startswith(b"MZ") or (os.name != "nt" and header == b"\x7fELF"):
                    return [str(native_entry.resolve())], None
            except OSError:
                pass
        # Current packages provide an official native-binary Node launcher;
        # older packages expose cli.js. Neither path invokes the shell shim.
        package_entries = [
            Path("node_modules/@anthropic-ai/claude-code/cli-wrapper.cjs"),
            Path("node_modules/@anthropic-ai/claude-code/cli.js"),
        ]
    node = shutil.which("node.exe" if os.name == "nt" else "node", path=search_path)
    for package_entry in package_entries:
        entry = path.parent / package_entry
        if entry.is_file() and node and Path(node).suffix.lower() not in {".cmd", ".bat", ".ps1"}:
            return [str(Path(node).resolve()), str(entry.resolve())], None
    return [], (
        f"{default} resolves to a shell shim without a verified native or Node "
        "entrypoint; automatic execution is unsupported"
    )


def _lifetime_mode() -> str | None:
    if sys.platform.startswith("linux"):
        return "linux_subreaper"
    if sys.platform == "win32":
        return "windows_job"
    return None


def _terminate_supervisor(process: subprocess.Popen[bytes]) -> list[str]:
    """Ask the per-run owner to stop its children before it exits."""
    warnings = []
    if process.pid <= 1:
        return ["invalid owned PID; no process was signaled"]
    if process.poll() is not None:
        return warnings
    try:
        # SIGTERM lets Linux reap its adopted children. On Windows,
        # TerminateProcess closes the supervisor's non-inherited job handle,
        # which terminates every process assigned to that job.
        process.terminate()
    except ProcessLookupError:
        return warnings
    except PermissionError:
        warnings.append("operating-system permissions prevented supervisor cleanup")
    try:
        code = process.wait(timeout=4)
        if code == 125:
            warnings.append("supervisor reported a cleanup or launch failure; descendant cleanup is unverified")
    except subprocess.TimeoutExpired:
        warnings.append("supervisor cleanup interval expired; descendant cleanup is unverified")
        try:
            process.kill()
        except ProcessLookupError:
            pass
        except PermissionError:
            warnings.append("operating-system permissions prevented supervisor cleanup")
        try:
            process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            warnings.append("owned supervisor is still running; external cleanup is required")
    return list(dict.fromkeys(warnings))


def _execute(argv: list[str], *, cwd: Path, env: dict[str, str], input_text: str = "",
             timeout: float = 10, max_output_bytes: int = MAX_CAPTURE_BYTES) -> dict[str, Any]:
    """Drain both pipes while bounding output, input, and elapsed execution."""
    timeout = _positive_number(timeout, "timeout")
    payload = input_text.encode("utf-8")
    if len(payload) > MAX_PROMPT_BYTES:
        raise ValueError("prompt exceeds the subprocess input limit")
    started = time.monotonic()
    result: dict[str, Any] = {
        "stdout": "", "stderr": "", "returncode": None, "timed_out": False,
        "elapsed_ms": 0, "output_limited": False, "diagnostics": [],
        "lifetime_control": _lifetime_mode(),
        "stdout_bytes": 0, "stderr_bytes": 0, "failure_category": None,
    }
    if result["lifetime_control"] is None:
        result["returncode"] = 125
        result["diagnostics"].append(
            "managed execution is unsupported on this platform; "
            "Linux subreaper or Windows Job Object ownership is required"
        )
        _failure_hint(result)
        return result
    supervisor = Path(__file__).with_name("process_supervisor.py")
    supervised_argv = [sys.executable, "-I", str(supervisor), "--parent-pid", str(os.getpid()), "--", *argv]
    options: dict[str, Any] = {"start_new_session": True} if os.name != "nt" else {
        "creationflags": subprocess.CREATE_NEW_PROCESS_GROUP,
    }
    try:
        process = subprocess.Popen(
            supervised_argv, cwd=str(cwd), env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, shell=False, **options,
        )
    except OSError:
        result["returncode"] = 127
        result["diagnostics"].append("client process could not be started")
        result["elapsed_ms"] = round((time.monotonic() - started) * 1000)
        _failure_hint(result)
        return result
    events: queue.Queue[tuple[str, bytes | None]] = queue.Queue(maxsize=32)
    stopping = threading.Event()
    buffers = {"stdout": bytearray(), "stderr": bytearray()}

    def publish(name: str, chunk: bytes | None) -> None:
        while not stopping.is_set():
            try:
                events.put((name, chunk), timeout=0.05)
                return
            except queue.Full:
                continue

    def read_pipe(name: str, pipe: Any) -> None:
        try:
            while not stopping.is_set():
                chunk = os.read(pipe.fileno(), 65536)
                if not chunk:
                    break
                publish(name, chunk)
        except (OSError, ValueError):
            pass
        finally:
            publish(name, None)

    def write_input() -> None:
        try:
            assert process.stdin is not None
            process.stdin.write(payload)
            process.stdin.flush()
        except (OSError, ValueError):
            pass
        finally:
            try:
                process.stdin.close()
            except (OSError, ValueError, AttributeError):
                pass

    readers = [
        threading.Thread(target=read_pipe, args=(name, pipe), daemon=True)
        for name, pipe in (("stdout", process.stdout), ("stderr", process.stderr))
    ]
    writer = threading.Thread(target=write_input, daemon=True)
    for thread in [*readers, writer]:
        thread.start()
    open_pipes = {"stdout", "stderr"}
    size = 0
    try:
        while open_pipes or process.poll() is None:
            remaining = timeout - (time.monotonic() - started)
            if remaining <= 0:
                result["timed_out"] = True
                result["diagnostics"].append("client timed out; owned process-tree cleanup was requested")
                result["diagnostics"] += _terminate_supervisor(process)
                break
            try:
                name, chunk = events.get(timeout=min(remaining, 0.05))
            except queue.Empty:
                continue
            if chunk is None:
                open_pipes.discard(name)
                continue
            allowed = max(0, max_output_bytes - size)
            buffers[name].extend(chunk[:allowed])
            size += min(allowed, len(chunk))
            if len(chunk) > allowed:
                result["output_limited"] = True
                result["diagnostics"].append("client output exceeded the capture limit; owned process-tree cleanup was requested")
                result["diagnostics"] += _terminate_supervisor(process)
                break
        if process.poll() is None:
            result["diagnostics"] += _terminate_supervisor(process)
        try:
            result["returncode"] = process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            result["diagnostics"].append("client exit was not confirmed after cleanup")
    finally:
        stopping.set()
        for thread in [*readers, writer]:
            thread.join(timeout=0.25)
        for pipe, thread in ((process.stdin, writer), (process.stdout, readers[0]),
                             (process.stderr, readers[1])):
            if thread.is_alive():
                result["diagnostics"].append("client pipe cleanup remains incomplete after termination")
                continue
            try:
                pipe.close()
            except (OSError, ValueError, AttributeError):
                pass
        if process.poll() is None:
            result["diagnostics"] += _terminate_supervisor(process)
    result["stdout"] = buffers["stdout"].decode("utf-8", errors="replace")
    result["stderr"] = buffers["stderr"].decode("utf-8", errors="replace")
    # Counts describe retained capture bytes. Output after a capture/timeout
    # stop can be absent, so these are not total client output measurements.
    result["stdout_bytes"] = len(buffers["stdout"])
    result["stderr_bytes"] = len(buffers["stderr"])
    if "AAIAW supervisor:" in result["stderr"]:
        result["diagnostics"].append(
            "process lifetime supervision reported a failure; review local stderr before retrying"
        )
    result["elapsed_ms"] = round((time.monotonic() - started) * 1000)
    _failure_hint(result)
    return result


def _codex_options(role: str, preflight: dict[str, Any] | None = None) -> list[str]:
    options = ["-c", "agents.enabled=false"]
    for feature in (preflight or {}).get("delegation_features", []):
        if feature not in {"multi_agent", "multi_agent_v2"}:
            raise ValueError("unsupported delegation feature")
        options += ["-c", f"features.{feature}=false"]
    if role != "advisor":
        return options
    features = (preflight or {}).get("advisor_features", list(REQUIRED_ADVISOR_FEATURES))
    for feature in features:
        if feature not in REQUIRED_ADVISOR_FEATURES + OPTIONAL_ADVISOR_FEATURES:
            raise ValueError("unsupported advisor feature")
        options += ["-c", f"features.{feature}=false"]
    options += [
        "-c", "skills.bundled.enabled=false",
        "-c", "skills.include_instructions=false",
        "-c", 'web_search="disabled"',
    ]
    for name in (preflight or {}).get("mcp_names", []):
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", name):
            raise ValueError("unsupported MCP server identifier")
        options += ["-c", f"mcp_servers.{name}.enabled=false"]
    return options


def build_command(client: str, *, role: str, model: str, effort: str = "high",
                  schema_path: Path | None = None, max_turns: int = 6,
                  max_budget_usd: float | None = None, executable: str | None = None,
                  preflight: dict[str, Any] | None = None) -> dict[str, Any]:
    """Build argv and process-only overrides. The prompt is never an argument."""
    client = _client_name(client)
    if role not in {"orchestrator", "advisor"}:
        raise ValueError("Simple supports only orchestrator and advisor")
    if not isinstance(model, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}", model):
        raise ValueError("model must be an explicit model identifier or family alias")
    if effort not in {"minimal", "low", "medium", "high", "xhigh", "max"}:
        raise ValueError("unsupported effort value")
    if type(max_turns) is not int or not 1 <= max_turns <= 100:
        raise ValueError("max_turns must be an integer from 1 to 100")
    if max_budget_usd is not None:
        _positive_number(max_budget_usd, "max_budget_usd")
    prefix = list((preflight or {}).get("launch_prefix", []))
    if not prefix:
        prefix = [str(executable or ("codex" if client == "codex" else "claude"))]
    if any(Path(part).suffix.lower() in {".cmd", ".bat", ".ps1"} for part in prefix[:1]):
        raise ValueError("shell shims require a verified native or Node launch prefix")
    env = {"AAIAW_ROLE": role}
    diagnostics = [HOOK_WARNING]
    if client == "codex":
        argv = prefix + [
            "exec", "--model", model, "-c", f'model_reasoning_effort="{effort}"',
            "--sandbox", "read-only" if role == "advisor" else "workspace-write",
            "--ephemeral", "--json",
        ] + _codex_options(role, preflight)
        if schema_path is not None:
            argv += ["--output-schema", str(schema_path)]
        argv += ["-"]
        diagnostics.append(
            "Codex has no asserted per-run turn or dollar cap here. The timeout "
            "limits execution time and does not guarantee a token or spending cap."
        )
    else:
        env["CLAUDE_CODE_DISABLE_ADVISOR_TOOL"] = "1"
        argv = prefix + [
            "-p", "--model", model, "--effort", effort, "--output-format", "json",
            "--no-session-persistence", "--max-turns", str(max_turns),
        ]
        if role == "advisor":
            argv += ["--tools", "", "--disallowedTools", "Agent,mcp__*"]
        else:
            argv += ["--disallowedTools", "Agent"]
        if max_budget_usd is not None:
            argv += ["--max-budget-usd", str(max_budget_usd)]
            diagnostics.append("Claude's budget is an estimated-cost stop and can overshoot actual billing.")
        if schema_path is not None:
            schema_bytes = schema_path.read_bytes()
            if len(schema_bytes) > MAX_SCHEMA_BYTES:
                raise ValueError("output schema exceeds the adapter size limit")
            schema = json.loads(schema_bytes)
            argv += ["--json-schema", json.dumps(schema, separators=(",", ":"), allow_nan=False)]
    return {"argv": argv, "env_updates": env, "diagnostics": diagnostics}


def _feature_states(text: str) -> dict[str, bool]:
    result = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) >= 3 and parts[-1] in {"true", "false"}:
            result[parts[0]] = parts[-1] == "true"
    return result


def _probe(client: str, *, executable: str | None, timeout: float, project: Path,
           env: dict[str, str], effort: str = "high") -> dict[str, Any]:
    client = _client_name(client)
    timeout = _positive_number(timeout, "timeout")
    project = project.resolve()
    result: dict[str, Any] = {
        "client": client, "available": False, "version": None, "authenticated": None,
        "issues": [], "warnings": [HOOK_WARNING], "mcp_names": [],
        "ready_for_advisor": False, "ready_for_worker": False,
        "launch_prefix": [], "project": str(project),
        "advisor_features": list(REQUIRED_ADVISOR_FEATURES),
        "delegation_features": [],
        "lifetime_control": _lifetime_mode(),
    }
    prefix, error = _resolve_launch(client, executable, env)
    if error:
        result["issues"].append(error)
        return result
    if not project.is_dir():
        result["issues"].append("execution project is not a directory")
        return result
    result["available"] = True
    result["launch_prefix"] = prefix
    if result["lifetime_control"] is None:
        result["issues"].append(
            "managed execution requires Linux subreaper or Windows Job Object support; "
            "this platform is unsupported"
        )
        return result
    deadline = time.monotonic() + timeout

    def metadata(args: list[str]) -> dict[str, Any]:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return {"returncode": 124, "stdout": "", "stderr": "", "timed_out": True}
        return _execute(prefix + args, cwd=project, env=env, timeout=remaining,
                        max_output_bytes=512 * 1024)

    version = metadata(["--version"])
    match = re.search(r"\b[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?\b", version["stdout"])
    if version["returncode"] == 0 and match:
        result["version"] = match.group(0)
    else:
        result["issues"].append("client version could not be verified")
    help_result = metadata(["exec", "--help"] if client == "codex" else ["--help"])
    help_text = help_result["stdout"] + help_result["stderr"]
    required = (
        ("--model", "--sandbox", "--ephemeral", "--json", "--output-schema", "--config")
        if client == "codex"
        else ("--model", "--effort", "--tools", "--disallowedTools", "--output-format",
              "--no-session-persistence", "--max-turns", "--json-schema")
    )
    missing = [flag for flag in required if flag not in help_text]
    if help_result["returncode"] != 0 or missing:
        result["issues"].append("client is missing required documented command-line capabilities")
    result["supports_budget_flag"] = "--max-budget-usd" in help_text if client == "claude_code" else False
    auth = metadata(["login", "status"] if client == "codex" else ["auth", "status"])
    if client == "codex":
        auth_text = (auth["stdout"] + auth["stderr"]).lower()
        if auth["returncode"] == 0 and "logged in" in auth_text and "not logged in" not in auth_text:
            result["authenticated"] = True
        elif "not logged in" in auth_text:
            result["authenticated"] = False
    else:
        try:
            auth_data = json.loads(auth["stdout"])
            logged_in = auth_data.get("loggedIn")
            method = auth_data.get("authMethod")
            if type(logged_in) is bool:
                result["authenticated"] = logged_in and auth["returncode"] == 0
            elif method in {"none", "claude.ai", "oauth_token", "api_key", "api_key_helper", "third_party"}:
                result["authenticated"] = method != "none" and auth["returncode"] == 0
        except (ValueError, AttributeError):
            pass
    if result["authenticated"] is not True:
        result["issues"].append("an authenticated client session was not verified")
    if client == "codex":
        inventory = metadata(["mcp", "list", "--json"])
        try:
            servers = json.loads(inventory["stdout"])
            if inventory["returncode"] != 0 or not isinstance(servers, list):
                raise ValueError()
            names = [server["name"] for server in servers]
            if any(not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", name) for name in names):
                raise ValueError()
            result["mcp_names"] = sorted(set(names))
        except (ValueError, KeyError, TypeError):
            result["issues"].append("MCP configuration could not be safely enumerated")
        known = metadata(["features", "list"])
        states = _feature_states(known["stdout"])
        if known["returncode"] != 0 or not set(REQUIRED_ADVISOR_FEATURES).issubset(states):
            result["issues"].append("required advisor feature controls are not advertised")
        result["advisor_features"] += [name for name in OPTIONAL_ADVISOR_FEATURES if name in states]
        result["delegation_features"] = [
            name for name in ("multi_agent", "multi_agent_v2") if name in states
        ]
        options = _codex_options("advisor", result)
        effective = metadata(["features", "list", *options])
        disabled = _feature_states(effective["stdout"])
        if effective["returncode"] != 0 or any(disabled.get(name) is not False for name in result["advisor_features"]):
            result["issues"].append("advisor capability restrictions could not be verified")
        if any(disabled.get(name) is not False for name in result["delegation_features"]):
            result["issues"].append("native delegation remains enabled under the requested configuration")
        startup_common = ["app-server", "--print-startup-config"]
        advisor_startup = metadata(startup_common + options + ["-c", 'sandbox_mode="read-only"'])
        worker_startup = metadata(startup_common + _codex_options("orchestrator", result) + [
            "-c", 'sandbox_mode="workspace-write"',
        ])
        advisor_ok = advisor_startup["returncode"] == 0
        worker_ok = worker_startup["returncode"] == 0
        if not advisor_ok:
            result["warnings"].append("read-only advisor startup conflicts with client or managed configuration")
        if not worker_ok:
            result["warnings"].append("workspace-write worker startup conflicts with client or managed configuration")
        strict = metadata(startup_common + ["--strict-config"] + options + [
            "-c", 'sandbox_mode="read-only"',
        ])
        if strict["returncode"] != 0:
            result["warnings"].append(
                "Strict configuration validation did not pass. Existing settings were preserved; "
                "no strict-validation claim is made."
            )
    else:
        advisor_ok = worker_ok = True
        override = env.get("CLAUDE_CODE_EFFORT_LEVEL")
        if override is not None and override != effort:
            result["issues"].append("the environment effort override conflicts with the requested effort")
        if env.get("CLAUDE_CODE_SUBAGENT_MODEL_FORCE") in {"1", "true"}:
            result["warnings"].append("a forced native-subagent model is configured; native convenience definitions may differ")
        result["warnings"].append(
            "Claude managed settings and actual model/effort resolution require observed execution; "
            "help and authentication checks do not prove compatibility."
        )
    common_ok = not result["issues"]
    result["ready_for_advisor"] = common_ok and advisor_ok
    result["ready_for_worker"] = common_ok and worker_ok
    result["warnings"].append("Model availability and served model identity have not been verified by this metadata-only probe.")
    return result


def probe_client(client: str, *, executable: str | None = None, timeout: float = 10,
                 project: Path | None = None) -> dict[str, Any]:
    """Inspect local metadata without launching a model or exposing credentials."""
    return _probe(client, executable=executable, timeout=timeout,
                  project=project or Path.cwd(), env=dict(os.environ))


def run_client(client: str, *, role: str, project: Path, prompt: str, model: str,
               effort: str = "high", schema_path: Path | None = None, timeout: float = 180,
               max_turns: int = 6, max_budget_usd: float | None = None,
               executable: str | None = None, preflight: dict[str, Any] | None = None,
               env_updates: dict[str, str] | None = None) -> dict[str, Any]:
    """Execute one explicit fresh client call after metadata preflight."""
    client = _client_name(client)
    project = project.resolve()
    env = dict(os.environ)
    for key, value in (env_updates or {}).items():
        if not isinstance(key, str) or not isinstance(value, str) or "\x00" in key + value or "=" in key:
            raise ValueError("process environment overrides must be valid strings")
        env[key] = value
    env["AAIAW_ROLE"] = role
    if client == "claude_code":
        env["CLAUDE_CODE_DISABLE_ADVISOR_TOOL"] = "1"
    if (preflight is None or preflight.get("project") != str(project)
            or preflight.get("client") != client or executable is not None or env_updates):
        preflight = _probe(client, executable=executable, timeout=min(timeout, 15),
                           project=project, env=env, effort=effort)
    command = build_command(
        client, role=role, model=model, effort=effort, schema_path=schema_path,
        max_turns=max_turns, max_budget_usd=max_budget_usd, executable=executable,
        preflight=preflight,
    )
    env.update(command["env_updates"])
    public_argv = list(command["argv"])
    if "--json-schema" in public_argv:
        public_argv[public_argv.index("--json-schema") + 1] = "<output-schema-json>"
    result = {
        "stdout": "", "stderr": "", "returncode": None, "timed_out": False,
        "elapsed_ms": 0, "client_version": preflight.get("version"),
        "requested_model": model, "requested_effort": effort, "argv": public_argv,
        "diagnostics": list(command["diagnostics"]),
        "stdout_bytes": 0, "stderr_bytes": 0, "failure_category": None,
    }
    ready_key = "ready_for_advisor" if role == "advisor" else "ready_for_worker"
    if not preflight.get(ready_key):
        result["returncode"] = 125
        result["diagnostics"] += preflight.get("issues", []) + preflight.get("warnings", [])
        result["diagnostics"].append("client preflight blocked execution; no model call was launched")
        _failure_hint(result)
        return result
    if client == "claude_code" and max_budget_usd is not None and not preflight.get("supports_budget_flag"):
        result["returncode"] = 125
        result["diagnostics"].append("this client does not advertise the requested estimated-budget control")
        _failure_hint(result)
        return result
    execution = _execute(command["argv"], cwd=project, env=env, input_text=prompt,
                         timeout=timeout, max_output_bytes=MAX_CAPTURE_BYTES)
    result.update({key: value for key, value in execution.items() if key != "diagnostics"})
    result["diagnostics"] += preflight.get("warnings", []) + execution["diagnostics"]
    return result
