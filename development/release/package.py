"""Build downloadable AAIAW packages from a clean checkout."""
import hashlib
import json
import re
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
COLLECTION_RESOURCES = (
    Path("LICENSE"),
    Path(".github/SECURITY.md"),
    Path(".github/SUPPORT.md"),
    Path("assets/branding/logo.svg"),
    Path("assets/site.css"),
    Path("docs/GETTING_STARTED.md"),
    Path("docs/PRIVACY.md"),
    Path("docs/PWA_INSTALLATION.md"),
    Path("docs/policies/ACCESSIBILITY.md"),
    Path("docs/AAIAW_CORE_RELEASE_AUDIT.md"),
    Path("docs/build-with-ai/README.md"),
    *VENDOR_NOTICES,
)
COLLECTION_README = (
    b"Actual AI at Work - Complete Collection\n\n"
    b"Extract the full ZIP and open index.html in your browser. Keep the folders together.\n"
    b"On any tool, All tools (offline) returns you to the local collection.\n"
    b"Open Tutorials for fictional exercises, the full guides and build lessons.\n"
    b"Start with fictional data; use workplace data only with your organization's approval.\n"
    b"The collection doesn't update automatically. Check for updates from Home when online.\n"
)

# Also support direct invocation as python3 development/release/package.py.
if __package__ in (None, ""):
    sys.path.insert(0, str(ROOT))
from development.scripts.appearance import MASTHEAD, decorate
from development.scripts.generate_catalog import GITHUB, SITE, load, offline_pages


def tracked_files(root=ROOT):
    output = subprocess.check_output(["git", "ls-files", "-z"], cwd=root)
    return sorted({Path(name) for name in output.decode("utf-8").split("\0") if name})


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


def episode_files(app):
    """Deliberately list resources per released episode, never scan a directory."""
    slug = app["slug"]
    if not re.fullmatch(r"[0-9]+-[A-Za-z0-9-]+", slug):
        raise ValueError(f"Invalid release episode directory: {slug}")
    names = ["index.html", "README.md", "CHANGELOG.md", *app["archive_resources"]]
    for name in names:
        if (not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9._/-]+", name)
                or any(not part or part.startswith(".") for part in name.split("/"))):
            raise ValueError(f"Invalid release resource for {slug}: {name}")
    return [Path(slug, name) for name in names]


def allowlisted_members(tracked, paths, root=ROOT):
    paths = list(paths)
    if len(set(paths)) != len(paths):
        raise ValueError("Duplicate release resource")
    missing = set(paths) - set(tracked)
    if missing:
        raise ValueError(f"Release resources must be tracked: {sorted(missing)}")
    return {path.as_posix(): release_input(root, path).read_bytes() for path in paths}


def with_download_home(source, link, label):
    """Change only the generated brand anchor in a distribution copy."""
    def replace(masthead):
        pattern = r'(<a class="aa-brand" href=")[^"]+(">[\s\S]+?<span>)Actual AI at Work(</span></a>)'
        changed, count = re.subn(pattern, lambda m: m[1] + link + m[2] + label + m[3], masthead[0])
        if count != 1:
            raise ValueError("Expected one AAIAW brand link in the downloaded app")
        return changed

    doc, count = MASTHEAD.subn(replace, source.decode("utf-8"))
    if count != 1:
        raise ValueError("Expected one AAIAW masthead in the downloaded app")
    return doc.encode("utf-8")


def collection_members(apps, tracked, sbom):
    pages = offline_pages(apps)
    paths = [*map(Path, pages), *COLLECTION_RESOURCES]
    for app in apps:
        paths.extend(episode_files(app))
        guide = f'docs/build-with-ai/{app["episode"]:02}.md'
        if (ROOT / guide).is_file():
            paths.append(Path(guide))
    members = allowlisted_members(tracked, paths)
    members.update({name: content.encode("utf-8") for name, content in pages.items()})
    for app in apps:
        entry = app["slug"] + "/index.html"
        members[entry] = with_download_home(members[entry], "../index.html", "All tools (offline)")
        guide = app["guide"]
        build = f'docs/build-with-ai/{app["episode"]:02}.md'
        if build in members:
            members[guide] = members[guide].replace(
                (GITHUB + "blob/main/" + build).encode("utf-8"), ("../" + build).encode("utf-8")
            )
        # The Studio guide can refer to the development docs, but only the
        # user-facing release audit is part of the archive.
        if app["episode"] == 6:
            members[guide] = members[guide].replace(
                b"[Core guide](../aaiaw-core/README.md)",
                f"[Core guide (online)]({GITHUB}blob/main/aaiaw-core/README.md)".encode("utf-8"),
            )
    members["README.txt"] = COLLECTION_README
    members[SBOM] = sbom
    return members


def write_zip(path, members):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in members.items():
            add_member(archive, name, content)


def standalone_zip_members(app, root=ROOT):
    """The same standalone app, not an installed PWA or a network-dependent wrapper."""
    index = release_input(root, Path(app["slug"]) / "index.html")
    members = {
        "index.html": with_download_home(index.read_bytes(), SITE, "AAIAW tools (online)"),
        "LICENSE": release_input(root, Path("LICENSE")).read_bytes(),
    }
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
    apps = load()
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
    archives = {}
    for app in apps:
        slug = app["slug"]
        asset = app["asset"]
        if app["package"] == "html":
            members = standalone_zip_members(app)
            (OUT / asset).write_bytes(members["index.html"])
            if "zip_asset" in app:
                archives[app["zip_asset"]] = members
        elif app["package"] == "zip":
            members = allowlisted_members(tracked, [*episode_files(app), Path("LICENSE")])
            kit_home = slug + "/index.html"
            launcher = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
                        '<meta name="viewport" content="width=device-width,initial-scale=1">'
                        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">'
                        '<title>AAIAW learning kit</title></head><body><main class="aa-launcher">'
                        '<h1>SOP Knowledge Kit</h1><p>Open the catalog to find the included examples and source documents.</p>'
                        f'<p><a href="{kit_home}">Open the kit</a></p>'
                        f'<p><a href="{SITE}">All AAIAW tools (online)</a></p></main></body></html>')
            members["index.html"] = decorate(launcher, kit_home).encode("utf-8")
            archives[asset] = members
        else:
            raise ValueError(f"Unknown packaging type: {app['package']}")
    archives[COLLECTION_ZIP] = collection_members(apps, tracked, (OUT / SBOM).read_bytes())
    for name, members in archives.items():
        write_zip(OUT / name, members)
    for name in [a["screenshot"] for a in apps] + [SOCIAL_PREVIEW]:
        path = OUT / name
        assert path.is_file() and path.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"), f"Missing PNG {name}"
    for name, members in archives.items():
        with zipfile.ZipFile(OUT / name) as z:
            assert z.testzip() is None, name
            assert len(z.namelist()) == len(members) and set(z.namelist()) == set(members), name
            assert all(z.read(path) == content for path, content in members.items()), name
    assets = sorted(p for p in OUT.iterdir() if p.is_file() and p.name != CHECKSUMS)
    assert {p.name for p in assets} == expected - {CHECKSUMS}, "Unexpected or missing release assets"
    (OUT / CHECKSUMS).write_text("".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in assets), encoding="utf-8")
    print(f"Packaged and checksummed {len(assets)} assets for v{manifest['version']}")


if __name__ == "__main__":
    main()
