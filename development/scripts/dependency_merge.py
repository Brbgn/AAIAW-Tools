"""Fail-closed Dependabot eligibility policy. Run only from trusted main."""
import argparse
import base64
import json
import os
import re
import subprocess

REPO = "Brbgn/AAIAW-Tools"
BOT = "dependabot[bot]"
REQUIRED = {
    "repository", "Browser regression (chromium)",
    "Browser regression (firefox)", "Browser regression (webkit)",
    "Validate release packaging", "quality", "analyze",
}
VERSION = re.compile(r"(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)")


def safe_versions(old, new):
    """Only exact, increasing, same-major stable development dependencies."""
    if not isinstance(old, dict) or not isinstance(new, dict):
        return False
    if {k: v for k, v in old.items() if k != "devDependencies"} != {
        k: v for k, v in new.items() if k != "devDependencies"
    }:
        return False
    a, b = old.get("devDependencies"), new.get("devDependencies")
    if not isinstance(a, dict) or not isinstance(b, dict) or a.keys() != b.keys():
        return False
    changed = False
    for name in a:
        if a[name] == b[name]:
            continue
        if not isinstance(a[name], str) or not isinstance(b[name], str):
            return False
        x, y = VERSION.fullmatch(a[name]), VERSION.fullmatch(b[name])
        if not x or not y:
            return False
        before, after = tuple(map(int, x.groups())), tuple(map(int, y.groups()))
        if before[0] == 0 or before[0] != after[0] or after <= before:
            return False
        changed = True
    return changed


def safe_checks(checks):
    """Every required GitHub Actions check must be successful."""
    selected = {}
    for check in checks:
        if check.get("app", {}).get("id") != 15368 or check.get("name") not in REQUIRED:
            continue
        name = check["name"]
        if name not in selected or check["id"] > selected[name]["id"]:
            selected[name] = check
    return set(selected) == REQUIRED and all(
        c.get("status") == "completed" and c.get("conclusion") == "success"
        for c in selected.values()
    )


def safe_files(files):
    return len(files) == 2 and {f.get("filename") for f in files} == {
        "package.json", "package-lock.json"
    } and all(f.get("status") == "modified" for f in files)


def safe_commits(commits):
    return bool(commits) and all(
        (c.get("author") or {}).get("login") == BOT
        and c.get("commit", {}).get("verification", {}).get("verified") is True
        for c in commits
    )


def api(path, token, *args):
    env = dict(os.environ, GH_TOKEN=token)
    return json.loads(subprocess.check_output(
        ["gh", "api", path, *args], env=env, text=True
    ))


def manifest(sha, token):
    obj = api(f"repos/{REPO}/contents/package.json?ref={sha}", token)
    return json.loads(base64.b64decode(obj["content"]))


def eligible(pr, main, token):
    n = pr["number"]
    prefix = f"repos/{REPO}/pulls/{n}"
    if (
        pr.get("draft") or pr.get("state") != "open"
        or pr.get("user", {}).get("login") != BOT
        or pr.get("base", {}).get("ref") != "main"
        or pr.get("base", {}).get("sha") != main
        or (pr.get("head", {}).get("repo") or {}).get("full_name") != REPO
        or not pr.get("head", {}).get("ref", "").startswith("dependabot/npm_and_yarn/")
        or pr.get("mergeable") is not True
        or pr.get("mergeable_state") != "clean"
        or pr.get("changed_files") != 2
        or not 1 <= pr.get("commits", 0) <= 100
    ):
        return False
    head = pr["head"]["sha"]
    files = api(prefix + "/files?per_page=100", token)
    commits = api(prefix + "/commits?per_page=100", token)
    if not safe_files(files) or len(commits) != pr["commits"] or not safe_commits(commits):
        return False
    if not safe_versions(manifest(main, token), manifest(head, token)):
        return False
    checks = api(f"repos/{REPO}/commits/{head}/check-runs?per_page=100", token)
    if checks.get("total_count", 101) > 100 or not safe_checks(checks["check_runs"]):
        return False
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    if os.environ.get("GITHUB_REPOSITORY") != REPO or os.environ.get("GITHUB_REF") != "refs/heads/main":
        raise SystemExit("Refusing to run outside trusted main.")
    read_token = os.environ["GH_TOKEN"]
    merge_token = os.environ.get("AAIAW_MERGE_TOKEN", "")
    prefix = f"repos/{REPO}"
    if merge_token:
        try:
            # Authenticated identity endpoint rejects invalid or expired tokens.
            identity = api("user", merge_token)
            if identity.get("login") != "Brbgn":
                raise ValueError("Unexpected token owner")
            if api(prefix, merge_token).get("full_name") != REPO:
                raise ValueError("Unexpected repository")
        except (subprocess.CalledProcessError, ValueError, KeyError):
            raise SystemExit("Merge token authentication or repository verification failed.") from None
        print("Merge token present; authenticated owner and repository read verified. Write permission is not proven until an eligible merge.")
    else:
        print("Merge token not configured; reporting-only mode.")
    if args.verify_only:
        if not merge_token:
            raise SystemExit("Verification failed: merge token not configured.")
        print("Verification-only mode: no pull requests modified.")
        return
    pulls = api(prefix + "/pulls?state=open&base=main&per_page=100", read_token)
    for item in pulls:
        if item.get("user", {}).get("login") != BOT:
            continue
        n = item["number"]
        main_sha = api(prefix + "/branches/main", read_token)["commit"]["sha"]
        pr = api(prefix + f"/pulls/{n}", read_token)
        if not eligible(pr, main_sha, read_token):
            print(f"PR #{n}: not eligible or checks incomplete; left open.")
            continue
        if not merge_token:
            print(f"PR #{n}: eligible; reporting only because merge token is not configured.")
            continue
        # The strict main ruleset is the final gate. Expected head SHA prevents
        # merging a changed proposal. No admin bypass or untrusted checkout.
        result = api(prefix + f"/pulls/{n}/merge", merge_token,
                     "--method", "PUT", "-f", f"sha={pr['head']['sha']}",
                     "-f", "merge_method=merge")
        if result.get("merged") is not True:
            raise SystemExit(f"PR #{n}: GitHub did not confirm merge.")
        print(f"PR #{n}: merged {result['sha']}.")


if __name__ == "__main__":
    main()
