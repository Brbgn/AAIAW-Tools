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
from development.scripts.generate_catalog import offline_pages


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


def verify_runtime_vendor(root=ROOT):
    """Check the exact reviewed script in both distributable applications."""
    vendor = json.loads((root / "development/config/vendor-runtime.json").read_text(encoding="utf-8"))
    version = vendor["jszip"]["version"]
    expected = vendor["jszip"]["bundleSha256"]
    script = re.compile(rb"<script(?:\s[^>]*)?>([\s\S]*?)</script>")
    marker = f"JSZip v{version} -".encode("ascii")
    source = (root / "03-Excel-Difference-Detective/index.html").read_bytes()
    matches = [
        body for body in map(bytes.strip, script.findall(source))
        if body.startswith(b"/*!") and marker in body
    ]
    if len(matches) != 1 or hashlib.sha256(matches[0]).hexdigest() != expected:
        raise ValueError("Excel Difference Detective's JSZip does not match the reviewed npm bundle.")
    studio = (root / "06-Performance-Management-Studio/index.html").read_bytes()
    matches_in_studio = [
        body for body in map(bytes.strip, script.findall(studio))
        if body.startswith(b"/*!") and marker in body
    ]
    # Studio combines the complete vendor script and the compiled Core script.
    if len(matches_in_studio) != 1 or not matches_in_studio[0].startswith(matches[0] + b"\n"):
        raise ValueError("Performance Management Studio does not contain the reviewed JSZip bundle.")
    return vendor


def main():
    manifest = json.loads((ROOT / "development/release/manifest.json").read_text(encoding="utf-8"))
    assert re.fullmatch(r"\d+\.\d+\.\d+", manifest["version"]), "Invalid release version"
    assert (ROOT / manifest["notes"]).is_file()
    vendor = verify_runtime_vendor()
    OUT.mkdir(exist_ok=True)
    jszip = vendor["jszip"]
    pako = vendor["pako"]
    jszip_purl = f"pkg:npm/jszip@{jszip['version']}"
    pako_purl = f"pkg:npm/pako@{pako['version']}"
    sbom = {
        "bomFormat": "CycloneDX",
        "specVersion": "1.5",
        "version": 1,
        "metadata": {"component": {"type": "application", "name": "AAIAW Tools", "version": manifest["version"]}},
        "components": [
            {
                "type": "library", "name": "JSZip", "version": jszip["version"],
                "bom-ref": jszip_purl, "purl": jszip_purl, "licenses": [{"license": {"id": "MIT"}}],
                "hashes": [{"alg": "SHA-256", "content": jszip["bundleSha256"]}],
                "externalReferences": [{"type": "distribution", "url": jszip["packageUrl"]}],
                "description": "SHA-256 identifies the standalone minified JSZip script (surrounding whitespace excluded)."
            },
            {
                "type": "library", "name": "pako", "version": pako["version"],
                "bom-ref": pako_purl, "purl": pako_purl, "licenses": [{"license": {"id": "MIT"}}],
                "externalReferences": [{"type": "distribution", "url": pako["packageUrl"]}],
                "description": "Bundled by JSZip in Excel Difference Detective and Performance Management Studio."
            }
        ],
        "dependencies": [{"ref": jszip_purl, "dependsOn": [pako_purl]}]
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
        offline = offline_pages(apps)
        assert set(offline) <= {path.as_posix() for path in tracked}
        add_files(z, (path for path in tracked if path.as_posix() not in offline))
        for name, content in offline.items():
            z.writestr(zipfile.ZipInfo.from_file(ROOT / name, name), content, zipfile.ZIP_DEFLATED)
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
                assert len(z.namelist()) == len(set(z.namelist())), "Duplicate paths in collection"
                required_paths = {
                    "development/config/apps.json",
                    "development/config/performance-budgets.json",
                    "development/config/vendor-runtime.json",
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
