"""Generate and validate the public catalog from apps.json."""
import argparse
import html
import json
import re
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

try:
    from .appearance import decorate
except ImportError:
    from appearance import decorate

ROOT = Path(__file__).resolve().parents[2]
SITE = "https://brbgn.github.io/AAIAW-Tools/"
GITHUB = "https://github.com/Brbgn/AAIAW-Tools/"
RELEASE = GITHUB + "releases/latest/download/"


def esc(value):
    return html.escape(str(value), quote=True)


def load():
    apps = json.loads((ROOT / "development/config/apps.json").read_text(encoding="utf-8"))
    for key in ("episode", "slug", "asset", "screenshot"):
        assert len({a[key] for a in apps}) == len(apps), f"Duplicate {key}"
    assert all(type(a.get("homepage_featured", False)) is bool for a in apps)
    assert sum(a.get("homepage_featured", False) for a in apps) <= 1, "Only one homepage feature is allowed"
    names = [a["asset"] for a in apps] + [a["screenshot"] for a in apps]
    names.extend(a["zip_asset"] for a in apps if "zip_asset" in a)
    reserved = {"AAIAW-Complete-Collection.zip", "social-preview.png", "runtime-sbom.cdx.json", "SHA256SUMS.txt"}
    assert len(set(names)) == len(names) and not (set(names) & reserved)
    for a in apps:
        assert isinstance(a["episode"], int) and a["episode"] > 0
        assert re.fullmatch(r"[A-Za-z0-9-]+", a["slug"]) and a["slug"].startswith(f'{a["episode"]:02}-')
        assert a["package"] in ("html", "zip") and a["asset"].endswith("." + a["package"])
        assert isinstance(a["archive_resources"], list)
        if "zip_asset" in a:
            assert a["package"] == "html" and a["zip_asset"] == a["asset"][:-5] + ".zip"
        assert a["baseline"] is None or re.fullmatch(r"v\d+\.\d+\.\d+", a["baseline"])
        assert isinstance(a["demo"], list) and isinstance(a["smoke"], list)
        for step in a["demo"] + a["smoke"]:
            action = step["action"]
            assert action in ("click", "wait", "scroll", "waitText", "fill", "assertText", "assertCount")
            if action != "waitText":
                assert isinstance(step["selector"], str) and step["selector"]
            if action in ("waitText", "fill", "assertText"):
                assert isinstance(step["text"], str)
            if action == "assertCount":
                assert isinstance(step["count"], int) and step["count"] >= 0
        for filename in ("AGENTS.md", "CHANGELOG.md", "tests/browser.cjs"):
            assert (ROOT / a["slug"] / filename).is_file()
        assert re.fullmatch(r"\d+\.\d+\.\d+", a["version"])
        assert re.fullmatch(r"[A-Za-z0-9.-]+", a["asset"])
        assert re.fullmatch(r"[A-Za-z0-9.-]+\.png", a["screenshot"])
        assert (ROOT / a["slug"] / "index.html").is_file()
        assert a["guide"] == a["slug"] + "/README.md" and (ROOT / a["guide"]).is_file()
        assert len(a["tutorial"]) >= 3
        assert "|" not in a["name"] and "|" not in a["description"]
    return sorted(apps, key=lambda a: a["episode"], reverse=True)


def replace_region(text, name, content):
    start, end = f"<!-- BEGIN {name} -->", f"<!-- END {name} -->"
    assert text.count(start) == text.count(end) == 1, name
    before, remainder = text.split(start)
    _, after = remainder.split(end)
    return before + start + "\n" + content + "\n" + end + after


PWA_HEAD = (
    '<link rel="manifest" href="manifest.webmanifest">'
    '<meta name="theme-color" content="#0a192d">'
    '<link rel="apple-touch-icon" href="assets/pwa/apple-touch-icon.png">'
)
PWA_PANEL = (
    '<link rel="stylesheet" href="assets/pwa.css">'
)
PWA_CONTROLS = (
    '<section class="aa-pwa" id="pwa-tools" aria-labelledby="pwa-title" hidden>'
    '<h2 id="pwa-title">Install or use offline</h2>'
    '<p>Installation is optional. Prepare the collection once while online to use supported tools offline.</p>'
    '<p id="pwa-status" class="aa-pwa-status" role="status" data-state="not-prepared">Checking offline availability…</p>'
    '<p id="pwa-connection" class="hint"></p>'
    '<div class="links"><button type="button" id="pwa-prepare" hidden>Prepare for offline use</button>'
    '<button type="button" id="pwa-update" hidden>Check for updates</button>'
    '<button type="button" id="pwa-install" hidden>Install AAIAW</button>'
    '<a id="pwa-reopen" href="index.html" hidden>Open the prepared collection</a>'
    '<a href="offline-help.html">Installation and offline help</a></div>'
    '</section><script src="assets/pwa.js" defer></script>'
)


def managed_pwa(document, enabled=True, controls=False):
    """The offline collection must not inherit hosted-only manifest or registration markup."""
    document = re.sub(r'<!-- BEGIN AAIAW PWA HEAD -->.*?<!-- END AAIAW PWA HEAD -->\n?', "", document, flags=re.S)
    document = re.sub(r'\n?<!-- BEGIN AAIAW PWA CONTROLS -->.*?<!-- END AAIAW PWA CONTROLS -->', "", document, flags=re.S)
    if enabled:
        head = PWA_HEAD + (PWA_PANEL if controls else "")
        document = document.replace("</head>", f"<!-- BEGIN AAIAW PWA HEAD -->{head}<!-- END AAIAW PWA HEAD -->\n</head>", 1)
        if controls:
            intro_end = "</header>"
            intro_start = document.index('<header class="intro"')
            index = document.index(intro_end, intro_start) + len(intro_end)
            document = document[:index] + f"\n<!-- BEGIN AAIAW PWA CONTROLS -->\n{PWA_CONTROLS}\n<!-- END AAIAW PWA CONTROLS -->" + document[index:]
    return document


def app_link(label, href, app, primary=False):
    style = ' class="primary"' if primary else ""
    return f'<a{style} href="{esc(href)}" aria-label="{esc(label + ": " + app["name"])}">{esc(label)}</a>'


def card(a, offline=False):
    featured = a.get("homepage_featured", False)
    guide = f'tutorials.html#episode-{a["episode"]:02}' if offline else GITHUB + "blob/main/" + a["guide"]
    links = [
        app_link("Open tool", a["slug"] + "/index.html", a, primary=True),
        app_link("Guide and examples", guide, a),
    ]
    if not offline:
        links.append(app_link("Download", RELEASE + a["asset"], a))
    style = "tool featured" if featured else "tool"
    label = "Featured · " if featured else ""
    preview = " · Early public preview" if "early public preview" in a["kind"].lower() else ""
    return (
        f'<section class="{style}"><div><p class="tag">{label}Episode {a["episode"]:02} · {esc(a["category"])} · v{esc(a["version"])}{preview}</p>'
        f'<h2>{esc(a["name"])}</h2><p>{esc(a["description"])}</p></div><div class="links">'
        + "".join(links) + '</div></section>'
    )


def site_nav(current, offline=False):
    tabs = (("index.html", "All tools"), ("downloads.html", "Downloads"),
            ("tutorials.html", "Tutorials"), ("status.html", "Project status"))
    if offline:
        tabs = (("index.html", "All tools"), ("tutorials.html", "Tutorials"))
    items = "".join(
        f'<a href="{href}"' + (' aria-current="page"' if href == current else '') + f'>{label}</a>'
        for href, label in tabs
    )
    return ('<a class="skip-link" href="#main-content">Skip to content</a>\n'
            '<header class="site-header"><div class="site-bar">'
            f'<nav aria-label="Site">{items}</nav></div></header>')


def page(title, description, path, body, offline=False):
    canonical = SITE + path
    return decorate(managed_pwa((
        '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{esc(title)} | AAIAW Tools</title><meta name="description" content="{esc(description)}">'
        f'<link rel="canonical" href="{canonical}"><link rel="icon" href="assets/branding/logo.svg" type="image/svg+xml">'
        '<link rel="stylesheet" href="assets/site.css">'
        f'<meta property="og:title" content="{esc(title)} | AAIAW Tools"><meta property="og:description" content="{esc(description)}">'
        f'<meta property="og:url" content="{canonical}"></head><body>'
        + site_nav(path, offline) + '<main id="main-content">' + body + '</main></body></html>\n'
    ), enabled=not offline), 'index.html')


def tutorial_sections(apps, offline=False):
    sections = []
    for a in apps:
        tool = a["slug"] + ("/index.html" if offline else "/")
        guide = a["guide"] if offline else GITHUB + "blob/main/" + a["guide"]
        label = "Full guide (Markdown)" if offline else "Full guide"
        build_path = f'docs/build-with-ai/{a["episode"]:02}.md'
        build_link = ""
        if (ROOT / build_path).is_file():
            build_link = app_link(
                "Build with your AI (Markdown)" if offline else "Build with your AI",
                build_path if offline else GITHUB + "blob/main/" + build_path, a
            )
        sections.append(
            f'<section class="tutorial" id="episode-{a["episode"]:02}"><h2>{esc(a["name"])}</h2><div class="links">'
            + app_link("Open the tool", tool, a) + app_link(label, guide, a) + build_link + '</div>'
            + "".join(f'<label><input type="checkbox"> <span>{esc(step)}</span></label>' for step in a["tutorial"])
            + "</section>"
        )
    return "".join(sections)


def offline_pages(apps):
    homepage = (ROOT / "index.html").read_text(encoding="utf-8")
    homepage = replace_region(homepage, "SITE_NAV", site_nav("index.html", offline=True))
    homepage = replace_region(homepage, "APP_CATALOG", "\n".join(
        card(a, offline=True) for a in sorted(apps, key=lambda a: not a.get("homepage_featured", False))
    ))
    footer = ('<p class="footer">This copy works offline. Use workplace data only with your organization’s approval. '
              f'<a href="{SITE}downloads.html">Check for updates (online)</a>. '
              '<a href="docs/GETTING_STARTED.md">Getting started (Markdown)</a>. '
              '<a href="docs/PRIVACY.md">Privacy (Markdown)</a>. '
              '<a href=".github/SUPPORT.md">Support (Markdown)</a>.</p>')
    homepage = replace_region(homepage, "COLLECTION_FOOTER", footer)
    intro = ('<header class="intro"><p class="kicker">Offline walkthroughs</p><h1>Try the fictional examples</h1>'
             '<p>Open a tool and follow its checklist. Your checkmarks are not saved. '
             'If your browser downloads a Markdown guide instead of opening it, read it in any text editor. '
             'The build guides require a separate approved AI tool; the examples below do not.</p></header>')
    return {
        "index.html": decorate(managed_pwa(homepage, enabled=False), "index.html"),
        "tutorials.html": page("Tutorials", "Offline AAIAW walkthroughs.", "tutorials.html",
                               intro + tutorial_sections(apps, offline=True), offline=True),
    }


def outputs(apps):
    homepage_apps = sorted(apps, key=lambda a: not a.get("homepage_featured", False))
    homepage = (ROOT / "index.html").read_text(encoding="utf-8")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    table = " · ".join(
        f'[**#{a["episode"]:02} {a["name"]}**]({SITE}{a["slug"]}/)' for a in apps
    )
    details = "\n\n".join(
        f'## AAIAW #{a["episode"]:02}: {a["name"]}\n\n'
        f'{a["category"]} · v{a["version"]}'
        + (' · **Early public preview**' if "early public preview" in a["kind"].lower() else "")
        + f'\n\n{a["description"]}\n\n'
        f'**[Open online]({SITE}{a["slug"]}/)** · [Guide and examples]({a["guide"]}) · '
        f'[Download {"ZIP" if a["package"] == "zip" else "HTML"}]({RELEASE}{a["asset"]})'
        + (f' · [Download ZIP]({RELEASE}{a["zip_asset"]})' if "zip_asset" in a else "")
        for a in apps
    )
    screenshots = "\n".join(f'- [{a["name"]}]({RELEASE}{a["screenshot"]})' for a in apps)
    downloads = ('<header class="intro"><p class="kicker">Files for offline use</p><h1>Download AAIAW tools</h1>'
                 '<p>Open standalone HTML in your browser. For a ZIP, extract it first, then open its index.html.</p>'
                 '<p class="hint">Downloads come from the latest published release. The online tools may have newer fixes, and downloaded files do not update automatically.</p></header>'
                 f'<section class="resource"><h2>Complete collection</h2><p>Get every tool and its fictional examples in one ZIP.</p><div class="links">'
                 f'<a class="primary" href="{RELEASE}AAIAW-Complete-Collection.zip">Download all tools</a><a href="{RELEASE}SHA256SUMS.txt">SHA-256 checksums</a>'
                 f'<a href="{GITHUB}releases/latest">Release notes</a>'
                 f'<a href="{GITHUB}blob/main/docs/GETTING_STARTED.md#verify-a-download-optional">How to verify a download</a></div></section>')
    tutorials = ('<header class="intro"><p class="kicker">Walkthroughs</p><h1>Try the fictional examples</h1>'
                 '<p>Open a tool and follow its checklist. Your checkmarks are not saved.</p>'
                 f'<p>Want to make your own version instead? <a href="{GITHUB}tree/main/docs/build-with-ai">Start the build lessons</a>. '
                 'You will use fictional data and your company-approved AI.</p></header>')
    collection_version = json.loads((ROOT / "development/release/manifest.json").read_text(encoding="utf-8"))["version"]
    status = ('<header class="intro"><p class="kicker">Builds and versions</p><h1>Project status</h1>'
              '<p>Check online tool versions and the latest GitHub runs. Offline downloads are separate release files. This page does not monitor uptime.</p>'
              f'<p>Website collection build: v{esc(collection_version)}. Check the <a href="{GITHUB}releases/latest">latest published release</a> for the current download build.</p></header>'
              '<table class="status-table" aria-label="Online tool versions"><thead><tr><th scope="col">Tool</th><th scope="col">Online version</th></tr></thead><tbody>')
    for a in apps:
        tool = a["slug"] + "/"
        guide = GITHUB + "blob/main/" + a["guide"]
        downloads += (f'<section class="tool"><div><p class="tag">{esc(a["kind"])} · Online v{esc(a["version"])}</p><h2>{esc(a["name"])}</h2><p>{esc(a["description"])}</p></div>'
                      f'<div class="links"><a href="{RELEASE}{esc(a["asset"])}">Download {esc(a["asset"])}</a>'
                      + (app_link("Download ZIP", RELEASE + a["zip_asset"], a) if "zip_asset" in a else "")
                      + app_link("Open online", tool, a) + app_link("Instructions", guide, a) + '</div></section>')
        status += f'<tr><th scope="row"><a href="{esc(tool)}" aria-label="{esc("Open tool: " + a["name"])}">{esc(a["name"])}</a></th><td>v{esc(a["version"])}</td></tr>'
    status += '</tbody></table>'
    downloads += f'<p class="hint">Use workplace data only with your organization’s approval. Read the <a href="{GITHUB}blob/main/docs/PRIVACY.md">privacy and data handling policy</a>.</p>'
    status += f'<section class="resource"><h2>Live project information</h2><div class="links"><a href="{GITHUB}actions/workflows/validate.yml">Validation runs</a><a href="{GITHUB}actions/workflows/codeql.yml">Code scanning runs</a><a href="{GITHUB}releases/latest">Latest release</a><a href="{GITHUB}issues">Known issues and reports</a></div><div class="badges"><img src="{GITHUB}actions/workflows/validate.yml/badge.svg?branch=main" alt="GitHub validation status"><img src="{GITHUB}actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL status"><img src="{GITHUB}actions/workflows/quality.yml/badge.svg?branch=main" alt="Quality reports status"><img src="{GITHUB}actions/workflows/live-smoke.yml/badge.svg?branch=main" alt="Live website smoke check status"></div><p class="hint">Badges show the latest workflow results. Functional checks use fictional data.</p></section>'
    status += f'<section class="resource"><h2>Benchmark reports</h2><p>Find Excel benchmarks in the quality workflow’s report artifacts. Results depend on browser, machine and workload.</p><a href="{GITHUB}actions/workflows/quality.yml">Quality and benchmark runs</a></section>'
    urls = [SITE, SITE+"downloads.html", SITE+"tutorials.html", SITE+"status.html", SITE+"offline-help.html"] + [SITE+a["slug"]+"/" for a in apps]
    sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(f"  <url><loc>{xml_escape(url)}</loc></url>\n" for url in urls) + "</urlset>\n"
    return {
        "index.html": decorate(managed_pwa(replace_region(replace_region(homepage, "SITE_NAV", site_nav("index.html")),
                                     "APP_CATALOG", "\n".join(map(card, homepage_apps))), controls=True), "index.html"),
        "README.md": replace_region(replace_region(replace_region(readme, "APP_CATALOG", table), "APP_DETAILS", details), "APP_SCREENSHOTS", screenshots),
        "downloads.html": page("Downloads", "Download AAIAW standalone HTML tools and learning kits.", "downloads.html", downloads),
        "tutorials.html": page("Tutorials", "Try step-by-step fictional business workflow examples.", "tutorials.html", tutorials + tutorial_sections(apps)),
        "status.html": page("Project status", "AAIAW tool versions, build status and release information.", "status.html", status),
        "sitemap.xml": sitemap,
        "robots.txt": "User-agent: *\nAllow: /\nSitemap: "+SITE+"sitemap.xml\n",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    changed = []
    for path, content in outputs(load()).items():
        target = ROOT / path
        if not target.exists() or target.read_text(encoding="utf-8") != content:
            changed.append(path)
            if not args.check:
                target.write_text(content, encoding="utf-8")
    if args.check and changed:
        raise SystemExit("Generated catalog is stale: " + ", ".join(changed))
    print("Catalog synchronized" if not changed else "Generated: " + ", ".join(changed))
