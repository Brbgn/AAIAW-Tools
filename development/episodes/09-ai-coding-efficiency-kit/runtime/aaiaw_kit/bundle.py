"""Deterministic project bundle generated from the shared Simple policy."""

from __future__ import annotations

import json
import re
import tomllib

from . import __version__
from .core import PACKAGE_ROOT, KitError, canonical_client, policy


def validate_skill(content: bytes, name: str) -> None:
    """Validate the deliberately small YAML form authored by this package."""
    try:
        # Git commonly checks text out with CRLF on Windows. Validate the same
        # authored metadata without changing the bytes the installer owns.
        text = content.decode("utf-8").replace("\r\n", "\n")
        header, body = text.split("\n---\n", 1)
        lines = header.splitlines()
        if lines[:2] != ["---", f"name: {name}"] or len(lines) != 3:
            raise ValueError
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", name):
            raise ValueError
        if not lines[2].startswith("description: "):
            raise ValueError
        description = json.loads(lines[2].removeprefix("description: "))
        if not isinstance(description, str) or not description or len(description) > 1024:
            raise ValueError
        if not body.strip() or len(content) > 4096:
            raise ValueError
    except (ValueError, UnicodeError) as error:
        raise KitError("Skill metadata must use the package's valid quoted YAML form and compact body.") from error


def render_bundle(clients: list[str]) -> dict[str, bytes]:
    clients = sorted({canonical_client(client) for client in clients})
    if not clients:
        raise KitError("Choose at least one client.")
    files: dict[str, bytes] = {}
    source_paths = ["kit.py", "tools/validate.py", "policy/profiles.json",
                    "prompts/advisor.md"]
    source_paths += [f"schemas/{kind}.schema.json" for kind in ("task", "advice", "run")]
    source_paths += [path.relative_to(PACKAGE_ROOT).as_posix()
                     for path in sorted((PACKAGE_ROOT / "runtime/aaiaw_kit").glob("*.py"))]
    source_paths += [f"skills/{name}/SKILL.md" for name in ("aaiaw-work", "aaiaw-advice")]
    for name in source_paths:
        files[f".aaiaw-kit/{name}"] = (PACKAGE_ROOT / name).read_bytes()
    files[".aaiaw-kit/.gitignore"] = b"runs/\n*.pending\n__pycache__/\n"
    files[".aaiaw-kit/version.json"] = (
        json.dumps({"version": __version__, "profile": "simple", "clients": clients},
                   sort_keys=True, indent=2) + "\n"
    ).encode()
    advisor = policy()["profiles"]["simple"]["roles"]["advisor"]
    instructions = (PACKAGE_ROOT / "prompts/advisor.md").read_text(encoding="utf-8")
    for client in clients:
        prefix = ".agents" if client == "codex" else ".claude"
        for name in ("aaiaw-work", "aaiaw-advice"):
            body = files[f".aaiaw-kit/skills/{name}/SKILL.md"]
            validate_skill(body, name)
            files[f"{prefix}/skills/{name}/SKILL.md"] = body
        if client == "codex":
            # Native convenience definition. The managed helper supplies the
            # separate read-only process and accounting; this file does not.
            definition = (
                'name = "aaiaw-advisor"\n'
                'description = "Focused AAIAW advice when explicitly requested. '
                'Use the aaiaw-advice helper for controlled calls and accounting."\n'
                f'model = {json.dumps(advisor[client])}\n'
                f'model_reasoning_effort = {json.dumps(advisor["effort"])}\n'
                f'developer_instructions = {json.dumps(instructions)}\n'
                '\n[features]\nshell_tool = false\napps = false\nplugins = false\n'
                'memories = false\nrequest_permissions_tool = false\n'
            )
            tomllib.loads(definition)
            files[".codex/agents/aaiaw-advisor.toml"] = definition.encode()
        else:
            definition = (
                "---\nname: aaiaw-advisor\n"
                "description: Focused AAIAW advice when explicitly requested. "
                "Use the aaiaw-advice helper for controlled calls and accounting.\n"
                f"model: {advisor[client]}\neffort: {advisor['effort']}\n"
                "tools: Read, Grep, Glob\n"
                "disallowedTools: Agent, mcp__*\nmaxTurns: 6\n---\n\n"
                + instructions
            )
            files[".claude/agents/aaiaw-advisor.md"] = definition.encode()
    return files
