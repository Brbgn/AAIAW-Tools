"""Conservative change-aware CI policy. Unknown or unverified inputs run everything."""
import json
import os
import re
import subprocess
from pathlib import Path

DOCS = frozenset({
    "README.md", ".github/CONTRIBUTING.md", ".github/SUPPORT.md",
    ".github/CODE_OF_CONDUCT.md",
    "docs/AAIAW_CORE_ARCHITECTURE.md", "docs/ARCHITECTURE.md",
    "docs/AUTOMATION.md", "docs/DESIGN_SYSTEM.md", "docs/DEVELOPMENT_GUIDE.md",
    "docs/GETTING_STARTED.md", "docs/QUALITY_REPORTS.md",
    "docs/REPOSITORY_MAP.md", "docs/ROADMAP.md",
})
SHA = re.compile(r"[0-9a-f]{40}")
RAW = re.compile(rb":100644 100644 [0-9a-f]{40} [0-9a-f]{40} M")
STABLE = re.compile(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)")


def docs_only(raw):
    """Only existing ordinary files on an explicit allowlist; no modes/renames/deletions."""
    if not isinstance(raw, bytes) or not raw.endswith(b"\0"):
        return False
    entries = raw[:-1].split(b"\0")
    if len(entries) < 2 or len(entries) % 2:
        return False
    seen = set()
    for metadata, path in zip(entries[::2], entries[1::2]):
        if not RAW.fullmatch(metadata):
            return False
        try:
            name = path.decode("utf-8", errors="strict")
        except UnicodeError:
            return False
        if name not in DOCS or name in seen:
            return False
        seen.add(name)
    return bool(seen)


def choose_scope(event, raw, base_valid, baseline_ok, release_ok):
    if (event in ("pull_request", "push") and base_valid is True
            and baseline_ok is True and release_ok is True and docs_only(raw)):
        return "docs-only"
    return "full"


def git(*args):
    return subprocess.check_output(["git", *args], timeout=15, stderr=subprocess.DEVNULL)


def api(path):
    return json.loads(subprocess.check_output(
        ["gh", "api", path], timeout=20, stderr=subprocess.DEVNULL
    ))


def published_release(repo, version, expected):
    if not isinstance(version, str) or not STABLE.fullmatch(version):
        return False
    release = api(f"repos/{repo}/releases/tags/v{version}")
    assets = release.get("assets", [])
    if not isinstance(assets, list):
        return False
    return (release.get("tag_name") == "v" + version
            and release.get("draft") is False
            and release.get("prerelease") is False
            and bool(release.get("published_at"))
            and {a.get("name") for a in assets
                 if a.get("state") == "uploaded"
                 and type(a.get("size")) is int and a["size"] > 0} >= expected)


def validated_base(repo, base):
    result = api(f"repos/{repo}/actions/workflows/validate.yml/runs"
                 f"?head_sha={base}&event=push&status=success&per_page=10")
    return any(run.get("head_sha") == base and run.get("head_branch") == "main"
               and run.get("event") == "push" and run.get("status") == "completed"
               and run.get("conclusion") == "success"
               for run in result.get("workflow_runs", []))


def inspect_diff(event, base, expected_head, pr_head):
    if not SHA.fullmatch(base) or base == "0" * 40 or not SHA.fullmatch(expected_head):
        return None
    if git("rev-parse", "HEAD").decode().strip() != expected_head or base == expected_head:
        return None
    if event == "pull_request":
        if not SHA.fullmatch(pr_head):
            return None
        if git("rev-parse", "HEAD^1").decode().strip() != base:
            return None
        if git("rev-parse", "HEAD^2").decode().strip() != pr_head:
            return None
    elif event != "push":
        return None
    git("merge-base", "--is-ancestor", base, expected_head)
    return git("diff", "--raw", "-z", "--no-abbrev", "--no-renames",
               "--no-ext-diff", base, expected_head, "--")


def main():
    scope, release_ok = "full", False
    reason = "Full validation is the default."
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    event = os.environ.get("GITHUB_EVENT_NAME", "")
    base = os.environ.get("AAIAW_BASE_SHA", "")
    expected_head = os.environ.get("GITHUB_SHA", "")
    pr_head = os.environ.get("AAIAW_PR_HEAD_SHA", "")
    try:
        # Never pass unchecked repository/version strings into API paths.
        if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
            raise ValueError("Invalid repository context")
        version = json.loads(Path("development/release/manifest.json").read_text())["version"]
        apps = json.loads(Path("development/config/apps.json").read_text())
        expected = {"AAIAW-Complete-Collection.zip", "SHA256SUMS.txt",
                    "runtime-sbom.cdx.json", "social-preview.png"}
        expected.update(app[key] for app in apps for key in ("asset", "screenshot"))
        expected.update(app["zip_asset"] for app in apps if "zip_asset" in app)
        release_ok = published_release(repo, version, expected)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
        release_ok = False
    try:
        if release_ok and event in ("pull_request", "push"):
            raw = inspect_diff(event, base, expected_head, pr_head)
            if docs_only(raw):
                baseline = validated_base(repo, base)
                scope = choose_scope(event, raw, True, baseline, release_ok)
                if scope == "docs-only":
                    reason = ("Only existing allowlisted documentation files changed; "
                              "base main validation succeeded and the manifest release is published. "
                              "Core, browser and packaging jobs are intentionally out of scope.")
                else:
                    reason = "Documentation changed, but a successful base validation was not confirmed."
    except (OSError, ValueError, TypeError, KeyError, AttributeError, subprocess.SubprocessError):
        scope = "full"
        reason = "Change scope or baseline could not be verified; running all tests."
    print(f"Validation scope: {scope}. {reason}")
    print(f"Existing published release confirmed: {release_ok}")
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        out.write(f"scope={scope}\nrelease_published={str(release_ok).lower()}\n")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        summary.write(f"## Validation scope: {scope}\n\n{reason}\n\n"
                      f"Existing published release confirmed: {release_ok}.\n")


if __name__ == "__main__":
    main()
