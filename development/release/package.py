"""Build downloadable AAIAW packages from a clean checkout."""
import hashlib
import json
import re
import shutil
import stat
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "release-assets"
COLLECTION_ZIP = "AAIAW-Complete-Collection.zip"
CHECKSUMS = "SHA256SUMS.txt"
SBOM = "runtime-sbom.cdx.json"
SOCIAL_PREVIEW = "social-preview.png"
VENDOR_NOTICE_EPISODES = frozenset({3, 6})
VENDOR_NOTICES = (
    Path("docs/policies/THIRD_PARTY_NOTICES.md"),
    Path("development/config/vendor-runtime.json"),
)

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


def release_input(root, relative):
    path = root / relative
    if not path.is_file() or path.resolve() != path or not path.is_relative_to(root):
        raise ValueError(f"Release input must be a regular file in the checkout: {relative}")
    return path


def add_member(archive, name, content, executable=False):
    """Use a stable ZIP timestamp and normalized mode independent of checkout mtimes."""
    member = zipfile.ZipInfo(name)
    member.create_system = 3  # Normalize Unix regular-file mode on all build hosts.
    member.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
    member.compress_type = zipfile.ZIP_DEFLATED
    archive.writestr(member, content)


def add_files(archive, paths, root=ROOT):
    for relative in paths:
        path = release_input(root, relative)
        add_member(archive, relative.as_posix(), path.read_bytes(), bool(path.stat().st_mode & stat.S_IXUSR))


def standalone_zip_members(app, root=ROOT):
    """The same standalone app, not an installed PWA or a network-dependent wrapper."""
    index = release_input(root, Path(app["slug"]) / "index.html")
    members = {"index.html": index.read_bytes(), "LICENSE": release_input(root, Path("LICENSE")).read_bytes()}
    if app["episode"] in VENDOR_NOTICE_EPISODES:
        for path in VENDOR_NOTICES:
            members[path.as_posix()] = release_input(root, path).read_bytes()
    return members


def expected_assets(apps):
    names = [COLLECTION_ZIP, SBOM, SOCIAL_PREVIEW, CHECKSUMS]
    for app in apps:
        asset, screenshot, kind = (app[key] for key in ("asset", "screenshot", "package"))
        if kind not in ("html", "zip") or not asset.endswith("." + kind):
            raise ValueError(f"Invalid primary release asset: {asset}")
        if not screenshot.endswith(".png"):
            raise ValueError(f"Invalid release screenshot: {screenshot}")
        names.extend((asset, screenshot))
        if "zip_asset" in app:
            extra = app["zip_asset"]
            if kind != "html" or extra != asset.removesuffix(".html") + ".zip":
                raise ValueError(f"Invalid additional release ZIP for {asset}")
            names.append(extra)
    if len(set(names)) != len(names) or any(not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]*", name) for name in names):
        raise ValueError("Duplicate or invalid release asset filename")
    return set(names)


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
    apps = json.loads((ROOT / "development/config/apps.json").read_text(encoding="utf-8"))
    expected = expected_assets(apps)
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
    (OUT / SBOM).write_text(json.dumps(sbom, indent=2) + "\n", encoding="utf-8")
    tracked = tracked_files()
    for app in apps:
        slug = app["slug"]
        asset = app["asset"]
        if app["package"] == "html":
            shutil.copyfile(release_input(ROOT, Path(slug) / "index.html"), OUT / asset)
            if "zip_asset" in app:
                with zipfile.ZipFile(OUT / app["zip_asset"], "w", zipfile.ZIP_DEFLATED) as z:
                    for name, content in standalone_zip_members(app).items():
                        add_member(z, name, content)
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
                add_member(z, "index.html", decorate(launcher, kit_home))
        else:
            raise ValueError(f"Unknown packaging type: {app['package']}")
    with zipfile.ZipFile(OUT / COLLECTION_ZIP, "w", zipfile.ZIP_DEFLATED) as z:
        # Include the complete tracked source tree, including development guides
        # and their linked resources; never include untracked local data.
        offline = offline_pages(apps)
        assert set(offline) <= {path.as_posix() for path in tracked}
        add_files(z, (path for path in tracked if path.as_posix() not in offline))
        for name, content in offline.items():
            add_member(z, name, content)
        add_member(z, SBOM, (OUT / SBOM).read_bytes())
    for name in [a["screenshot"] for a in apps] + [SOCIAL_PREVIEW]:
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
            extra = next((app for app in apps if app.get("zip_asset") == path.name), None)
            if extra is not None:
                members = standalone_zip_members(extra)
                assert len(z.namelist()) == len(members) and set(z.namelist()) == set(members), path
                assert all(z.read(name) == content for name, content in members.items()), path
                assert z.read("index.html") == (OUT / extra["asset"]).read_bytes(), path
            if path.name == COLLECTION_ZIP:
                assert len(z.namelist()) == len(set(z.namelist())), "Duplicate paths in collection"
                assert set(z.namelist()) == {p.as_posix() for p in tracked} | {SBOM}, "Unexpected collection inventory"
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
                    entry = app["slug"] + "/index.html"
                    assert z.read(entry) == release_input(ROOT, Path(entry)).read_bytes(), f"Packaged application differs: {entry}"
                assert not any(name.startswith("01-Excel-Difference-Detective/") for name in z.namelist()), "Retired Excel path in release"
    assets = sorted(p for p in OUT.iterdir() if p.is_file() and p.name != CHECKSUMS)
    assert {p.name for p in assets} == expected - {CHECKSUMS}, "Unexpected or missing release assets"
    (OUT / CHECKSUMS).write_text("".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in assets), encoding="utf-8")
    print(f"Packaged and checksummed {len(assets)} assets for v{manifest['version']}")


if __name__ == "__main__":
    main()
