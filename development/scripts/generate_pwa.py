"""Generate the deployment-scoped web manifest and verified offline snapshot."""
import argparse
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path
import re

try:
    from .generate_catalog import load, ROOT
except ImportError:
    from generate_catalog import load, ROOT

ICONS = (
    ("icon-192.png", 192, "any"),
    ("icon-512.png", 512, "any"),
    ("icon-maskable-512.png", 512, "maskable"),
)
SHELL = (
    "index.html", "tutorials.html", "downloads.html", "status.html", "offline-help.html",
    "assets/site.css", "assets/branding/logo.svg", "assets/pwa.js", "assets/pwa.css",
    "assets/pwa/apple-touch-icon.png",
    *(f"assets/pwa/{name}" for name, _, _ in ICONS),
)
# Only known first-party documents published byte-for-byte are included.
# The six linked Markdown evidence files below are served byte-for-byte by Pages.
# Other Markdown is not added automatically.
KIT = (
    "site.css", "SOPs/FIN-001.html", "SOPs/HR-003.html", "SOPs/IT-002.html",
    "Source_Pack/index.html",
    "Source_Pack/01_Old_Expense_SOP.md", "Source_Pack/02_Finance_Pilot_Announcement.md",
    "Source_Pack/03_Team_Chat_Excerpt.md", "Source_Pack/04_Process_Owner_Decision.md",
    "Source_Pack/05_IT_Access_Note.md", "Source_Pack/06_HR_Onboarding_Note.md",
    "FIN-001_Expense_Reimbursement.docx", "HR-003_New_Employee_Onboarding.docx",
    "IT-002_Account_Access_Reset.docx", "SOP_Template.docx", "SOP_Master_Ledger.xlsx",
    "Evidence_Register.csv", "Change_History.csv", "AI_SOP_Workflow_Prompts.txt",
)
SAFE_PATH = re.compile(r"[A-Za-z0-9._/-]+")
MANIFEST = {
    "id": "/AAIAW-Tools/",
    "name": "AAIAW Tools | Actual AI at Work",
    "short_name": "AAIAW Tools",
    "description": "Browser tools for managers and operations teams.",
    "start_url": "./",
    "scope": "./",
    "display": "standalone",
    "background_color": "#0a192d",
    "theme_color": "#0a192d",
    "icons": [
        {"src": f"assets/pwa/{name}", "sizes": f"{size}x{size}", "type": "image/png", "purpose": purpose}
        for name, size, purpose in ICONS
    ],
}


def serialize(data):
    return json.dumps(data, ensure_ascii=True, indent=2, sort_keys=True) + "\n"


def resource_bytes(path):
    if not SAFE_PATH.fullmatch(path) or any(p in ("", ".", "..") for p in path.split("/")):
        raise ValueError(f"Unsafe snapshot resource: {path}")
    target = ROOT / path
    if not target.is_file() or target.resolve() != target:
        raise ValueError(f"Snapshot resource must be a regular repository file: {path}")
    return target.read_bytes()


def outputs():
    manifest = serialize(MANIFEST)
    paths = list(SHELL)
    aliases = {"": "index.html"}
    for app in load():
        slug = app["slug"]
        entry = f"{slug}/index.html"
        paths.append(entry)
        aliases[f"{slug}/"] = entry
        if app["episode"] == 4:
            paths.extend(f"{slug}/{path}" for path in KIT)
            aliases[f"{slug}/Source_Pack/"] = f"{slug}/Source_Pack/index.html"
    if len(set(paths)) != len(paths):
        raise ValueError("Duplicate snapshot resource")
    source = ROOT / "development/pwa/service-worker.js.in"
    template = source.read_text(encoding="utf-8")
    generator_fingerprint = sha256(Path(__file__).read_bytes()).hexdigest()
    snapshot = {
        "resources": {name: sha256(resource_bytes(name)).hexdigest() for name in paths},
        "aliases": aliases,
    }
    snapshot["resources"]["manifest.webmanifest"] = sha256(manifest.encode("utf-8")).hexdigest()
    recovery_script = (source.parent / "recovery.js").read_text(encoding="utf-8")
    if "<" in recovery_script:
        raise ValueError("Recovery JS must not contain a literal HTML tag opener")
    recovery_hash = b64encode(sha256(recovery_script.encode("utf-8")).digest()).decode("ascii")
    build = sha256(
        serialize([snapshot, template, recovery_script, generator_fingerprint]).encode("utf-8")
    ).hexdigest()
    markers = ("BUILD", "SNAPSHOT", "RECOVERY_SCRIPT", "RECOVERY_HASH")
    if any(template.count(f"__AAIAW_{name}__") != 1 for name in markers):
        raise ValueError("Unexpected service worker template markers")
    worker = (
        template.replace("__AAIAW_BUILD__", json.dumps(build))
        .replace("__AAIAW_SNAPSHOT__", serialize(snapshot).strip())
        .replace("__AAIAW_RECOVERY_SCRIPT__", json.dumps(recovery_script))
        .replace("__AAIAW_RECOVERY_HASH__", json.dumps(recovery_hash))
    )
    return {"manifest.webmanifest": manifest, "service-worker.js": worker}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    changed = []
    for path, content in outputs().items():
        target = ROOT / path
        expected = content.encode("utf-8")
        if not target.is_file() or target.read_bytes() != expected:
            changed.append(path)
            if not args.check:
                target.write_bytes(expected)
    if changed and args.check:
        raise SystemExit("Generated PWA files are stale: " + ", ".join(changed))
    print("PWA snapshot synchronized" if not changed else "Generated: " + ", ".join(changed))
