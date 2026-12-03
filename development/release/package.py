"""Build downloadable AAIAW packages from a clean checkout."""
import hashlib
import json
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "release-assets"

# Also support direct invocation as python3 development/release/package.py.
if __package__ in (None, ""):
    sys.path.insert(0, str(ROOT))
from development.scripts.appearance import decorate


def tracked_files(root=ROOT):
    output = subprocess.check_output(["git", "ls-files", "-z"], cwd=root)
    return sorted({Path(name) for name in output.decode("utf-8").split("\0") if name})


def kit_files(tracked, directory):
    base = Path(directory)
    return [path for path in tracked if path.is_relative_to(base)
            and not any(part.startswith(".") or part == "__pycache__" for part in path.parts)]


def add_files(archive, paths, root=ROOT):
    for relative in paths:
        path = root / relative
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f"Release input must be a regular file in the checkout: {relative}")
        archive.write(path, relative.as_posix())


def main():
    manifest = json.loads((ROOT / "development/release/manifest.json").read_text(encoding="utf-8"))
    assert re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"]), "Invalid release version"
    assert (ROOT / manifest["notes"]).is_file()
    OUT.mkdir(exist_ok=True)
    sbom = {
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "version": 1,
        "metadata": {"component": {"type": "application", "name": "AAIAW Tools", "version": manifest["version"]}},
        "components": [
            {"type": "library", "name": "JSZip", "version": "3.10.1", "purl": "pkg:npm/jszip@3.10.1", "licenses": [{"license": {"id": "MIT"}}], "description": "Bundled in Excel Difference Detective and Performance Management Studio (the same JSZip bundle)."},
            {"type": "library", "name": "pako", "licenses": [{"license": {"id": "MIT"}}], "description": "Bundled by JSZip in Excel Difference Detective and Performance Management Studio; exact embedded version not independently verified."}
        ]
    }
    (OUT / "runtime-sbom.cdx.json").write_text(json.dumps(sbom, indent=2) + "\n", encoding="utf-8")
    apps = json.loads((ROOT / "development/config/apps.json").read_text(encoding="utf-8"))
    tracked = tracked_files()
    for app in apps:
        slug = app["slug"]
        asset = app["asset"]
        if app["package"] == "html":
            shutil.copyfile(ROOT / slug / "index.html", OUT / asset)
        elif app["package"] == "zip":
            with zipfile.ZipFile(OUT / asset, "w", zipfile.ZIP_DEFLATED) as z:
                add_files(z, [*kit_files(tracked, slug), Path("LICENSE")])
                kit_home = slug + "/index.html"
                launcher = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
                            '<meta name="viewport" content="width=device-width,initial-scale=1">'
                            '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">'
                            '<title>AAIAW learning kit</title></head><body><main class="aa-launcher">'
                            '<h1>SOP Knowledge Kit</h1><p>Open the catalog to find the included examples and source documents.</p>'
                            f'<p><a href="{kit_home}">Open the kit</a></p>'
                            '<p><a href="https://brbgn.github.io/AAIAW-Tools/">All AAIAW tools online</a></p></main></body></html>')
                z.writestr("index.html", decorate(launcher, kit_home))
        else:
            raise ValueError(f"Unknown packaging type: {app['package']}")
    with zipfile.ZipFile(OUT / "AAIAW-Complete-Collection.zip", "w", zipfile.ZIP_DEFLATED) as z:
        # Include the complete tracked source tree, including development guides
        # and their linked resources; never include untracked local data.
        add_files(z, tracked)
        z.write(OUT / "runtime-sbom.cdx.json", "runtime-sbom.cdx.json")
    for name in [a["screenshot"] for a in apps] + ["social-preview.png"]:
        path = OUT / name
        assert path.is_file() and path.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), f"Missing PNG {name}"
    for path in OUT.glob("*.zip"):
        with zipfile.ZipFile(path) as z:
            assert z.testzip() is None, path
            assert "index.html" in z.namelist()
            kit = next((app for app in apps if app["package"] == "zip" and app["asset"] == path.name), None)
            if kit is not None:
                names = {p.as_posix() for p in kit_files(tracked, kit["slug"])} | {"LICENSE", "index.html"}
                assert len(z.namelist()) == len(names) and set(z.namelist()) == names, f"Unexpected files in {path.name}"
                assert kit["slug"] + "/index.html" in names
            if path.name == "AAIAW-Complete-Collection.zip":
                required_paths = {
                    "development/config/apps.json",
                    "development/config/performance-budgets.json",
                    "development/release/manifest.json",
                    "development/release/NOTES.md",
                    "development/release/package.py",
                    "development/scripts/generate_catalog.py",
                    "development/tests/browser.test.cjs",
                    "development/templates/application-starter/README.md",
                    "docs/REPOSITORY_MAP.md",
                }
                assert required_paths.issubset(z.namelist()), "Missing development resource in collection"
                for name in sorted(required_paths):
                    assert z.read(name) == (ROOT / name).read_bytes(), f"Collection resource differs: {name}"
                for name in ("LICENSE", "docs/policies/THIRD_PARTY_NOTICES.md",
                             "docs/policies/ACCESSIBILITY.md", "docs/project/CHANGELOG.md",
                             "docs/README.md"):
                    assert name in z.namelist(), f"Missing collection document: {name}"
                    assert z.read(name) == (ROOT / name).read_bytes(), f"Collection document differs: {name}"
                for app in apps:
                    assert app["slug"] + "/index.html" in z.namelist()
                assert not any(name.startswith("01-Excel-Difference-Detective/") for name in z.namelist()), "Retired Excel path in release"
    assets = sorted(p for p in OUT.iterdir() if p.is_file() and p.name != "SHA256SUMS.txt")
    expected = {a["asset"] for a in apps} | {a["screenshot"] for a in apps} | {"AAIAW-Complete-Collection.zip", "social-preview.png", "runtime-sbom.cdx.json"}
    assert {p.name for p in assets} == expected, "Unexpected or missing release assets"
    (OUT / "SHA256SUMS.txt").write_text("".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in assets), encoding="utf-8")
    print(f"Packaged and checksummed {len(assets)} assets for v{manifest['version']}")


if __name__ == "__main__":
    main()
