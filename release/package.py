"""Build downloadable AAIAW packages from a clean checkout."""
import hashlib
import json
import re
import shutil
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "release-assets"
EXCEL = "01-Excel-Difference-Detective"
SOP = "04-SOP-Knowledge-Kit"
MEETING = "05-Meeting-Intelligence-Tracker"


def add_tree(archive, directory):
    for path in sorted((ROOT / directory).rglob("*")):
        if path.is_file() and not any(part.startswith(".") or part == "__pycache__" for part in path.relative_to(ROOT).parts):
            archive.write(path, path.relative_to(ROOT).as_posix())


def main():
    manifest = json.loads((ROOT / "release/manifest.json").read_text(encoding="utf-8"))
    assert re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"]), "Invalid release version"
    assert (ROOT / manifest["notes"]).is_file()
    OUT.mkdir(exist_ok=True)
    sbom = {
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "version": 1,
        "metadata": {"component": {"type": "application", "name": "AAIAW Tools", "version": manifest["version"]}},
        "components": [
            {"type": "library", "name": "JSZip", "version": "3.10.1", "purl": "pkg:npm/jszip@3.10.1", "licenses": [{"license": {"id": "MIT"}}], "description": "Bundled in Excel Difference Detective."},
            {"type": "library", "name": "pako", "licenses": [{"license": {"id": "MIT"}}], "description": "Bundled by JSZip; exact embedded version not independently verified."}
        ]
    }
    (OUT / "runtime-sbom.cdx.json").write_text(json.dumps(sbom, indent=2) + "\n", encoding="utf-8")
    shutil.copyfile(ROOT / EXCEL / "index.html", OUT / "Excel-Difference-Detective.html")
    shutil.copyfile(ROOT / MEETING / "index.html", OUT / "Meeting-Intelligence-Tracker.html")
    with zipfile.ZipFile(OUT / "SOP-Knowledge-Kit.zip", "w", zipfile.ZIP_DEFLATED) as z:
        add_tree(z, SOP)
        z.write(ROOT / "LICENSE", "LICENSE")
        z.writestr("index.html", '<!doctype html><html lang="en"><meta charset="utf-8"><title>AAIAW SOP Knowledge Kit</title><h1>AAIAW SOP Knowledge Kit</h1><p><a href="04-SOP-Knowledge-Kit/index.html">Open the fictional SOP catalog</a></p><p><a href="https://brbgn.github.io/AAIAW-Tools/">All AAIAW tools online</a></p></html>')
    with zipfile.ZipFile(OUT / "AAIAW-Complete-Collection.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for directory in (EXCEL, SOP, MEETING, "docs", "assets/branding"):
            add_tree(z, directory)
        for name in ("index.html", "downloads.html", "tutorials.html", "status.html", "apps.json", "README.md", "LICENSE", "THIRD_PARTY_NOTICES.md", "CHANGELOG.md", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "SUPPORT.md", "ACCESSIBILITY.md", "CODE_OF_CONDUCT.md", "CITATION.cff"):
            z.write(ROOT / name, name)
        z.write(OUT / "runtime-sbom.cdx.json", "runtime-sbom.cdx.json")
    for name in ("excel-screenshot.png", "sop-screenshot.png", "meeting-screenshot.png", "social-preview.png"):
        path = OUT / name
        assert path.is_file() and path.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), f"Missing PNG {name}"
    for path in OUT.glob("*.zip"):
        with zipfile.ZipFile(path) as z:
            assert z.testzip() is None, path
            assert "index.html" in z.namelist()
    assets = sorted(p for p in OUT.iterdir() if p.is_file() and p.name != "SHA256SUMS.txt")
    assert len(assets) == 9, "Unexpected release asset count"
    (OUT / "SHA256SUMS.txt").write_text("".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in assets), encoding="utf-8")
    print(f"Packaged and checksummed {len(assets)} assets for v{manifest['version']}")


if __name__ == "__main__":
    main()
