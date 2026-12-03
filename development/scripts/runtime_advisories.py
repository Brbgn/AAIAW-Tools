"""Look up published advisories for the exact versions shipped in offline tools."""
import json
import re
import sys
from pathlib import Path
from urllib.request import Request, urlopen

INVENTORY = Path(__file__).resolve().parents[1] / "config/vendor-runtime.json"
ENDPOINT = "https://api.osv.dev/v1/querybatch"


def query_inventory(inventory, open_url=urlopen):
    packages = sorted((name, info["version"]) for name, info in inventory.items())
    if not packages or any(not re.fullmatch(r"[a-z0-9][a-z0-9._-]*", name)
                           or not re.fullmatch(r"\d+\.\d+\.\d+", version)
                           for name, version in packages):
        raise ValueError("Expected a non-empty inventory of pinned npm versions")
    request = Request(ENDPOINT, json.dumps({"queries": [
        {"package": {"ecosystem": "npm", "name": name}, "version": version}
        for name, version in packages
    ]}).encode(), {"Content-Type": "application/json"}, method="POST")
    with open_url(request, timeout=30) as response:
        payload = response.read(256 * 1024 + 1)
    if len(payload) > 256 * 1024:
        raise ValueError("OSV response exceeded the size limit")
    results = json.loads(payload)["results"]
    if not isinstance(results, list) or len(results) != len(packages):
        raise ValueError("Incomplete OSV response")
    matches = {}
    for package, result in zip(packages, results, strict=True):
        if not isinstance(result, dict) or result.get("next_page_token"):
            raise ValueError("Incomplete OSV result; review it manually")
        entries = result.get("vulns", [])
        if not isinstance(entries, list):
            raise ValueError("Invalid OSV vulnerability list")
        ids = {entry["id"] for entry in entries}
        if any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,119}", item) for item in ids):
            raise ValueError("Invalid OSV advisory ID")
        matches[package] = sorted(ids)
    return matches


def main():
    try:
        matches = query_inventory(json.loads(INVENTORY.read_text(encoding="utf-8")))
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"Runtime advisory lookup unavailable or incomplete ({type(error).__name__}).", file=sys.stderr)
        return 2
    print("## Bundled runtime advisory lookup")
    print("Matches warrant manual review; no matches are not a security guarantee.")
    for (name, version), ids in matches.items():
        links = ", ".join(f"[{item}](https://osv.dev/vulnerability/{item})" for item in ids)
        print(f"- `{name}@{version}`: {links or 'No published matches in OSV'}")
    return 10 if any(matches.values()) else 0


if __name__ == "__main__":
    sys.exit(main())
