"""Generate and validate the public catalog from apps.json."""
import argparse
import html
import json
import re
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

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
    reserved = {"AAIAW-Complete-Collection.zip", "social-preview.png", "runtime-sbom.cdx.json", "SHA256SUMS.txt"}
    assert len(set(names)) == len(names) and not (set(names) & reserved)
    for a in apps:
        assert isinstance(a["episode"], int) and a["episode"] > 0
        assert re.fullmatch(r"[A-Za-z0-9-]+", a["slug"]) and a["slug"].startswith(f'{a["episode"]:02}-')
        assert a["package"] in ("html", "zip") and a["asset"].endswith("." + a["package"])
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


def app_link(label, href, app, primary=False):
    style = ' class="primary"' if primary else ""
    return f'<a{style} href="{esc(href)}" aria-label="{esc(label + ": " + app["name"])}">{esc(label)}</a>'


def card(a):
    links = (
        app_link("Open tool", a["slug"] + "/index.html", a, primary=True),
        app_link("Guide and examples", GITHUB + "blob/main/" + a["guide"], a),
        app_link("Download", RELEASE + a["asset"], a),
    )
    return (
        f'<section class="card"><div class="tag">EPISODE {a["episode"]:02} / {esc(a["category"].upper())} · v{esc(a["version"])}</div>'
        f'<h2>{esc(a["name"])}</h2><p>{esc(a["description"])}</p><div class="links">'
        + "".join(links) + '</div></section>'
    )


STYLE = """:root{color-scheme:dark;font:16px/1.6 system-ui,sans-serif;background:#0a192d;color:#f1f7ff}*{box-sizing:border-box}body{margin:0}main{max-width:980px;margin:auto;padding:28px 20px 60px}a{color:#9acaff}a:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid #8edfc2;outline-offset:3px}nav{display:flex;flex-wrap:wrap;gap:15px;margin-bottom:32px}h1{font-size:clamp(28px,5vw,46px);line-height:1.15}p{color:#bbd0e5}.card{background:#112941;border:1px solid #375573;border-radius:16px;padding:20px;margin:14px 0}.tag{color:#8edfc2;font-size:13px;font-weight:700}.links{display:flex;gap:14px;flex-wrap:wrap}h2{font-size:22px}summary{cursor:pointer;font-weight:700}li{margin:8px 0}label{display:block;margin:10px 0}.hint{font-size:13px}img{max-width:100%}"""


def page(title, description, path, body):
    canonical = SITE + path
    return (
        '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{esc(title)} | AAIAW Tools</title><meta name="description" content="{esc(description)}">'
        f'<link rel="canonical" href="{canonical}"><link rel="icon" href="assets/branding/logo.svg" type="image/svg+xml">'
        f'<meta property="og:title" content="{esc(title)} | AAIAW Tools"><meta property="og:description" content="{esc(description)}">'
        f'<meta property="og:url" content="{canonical}"><style>{STYLE}</style></head><body><main>'
        '<nav aria-label="Site"><a href="index.html">All tools</a><a href="downloads.html">Downloads</a><a href="tutorials.html">Tutorials</a><a href="status.html">Project status</a></nav>'
        + body + '</main></body></html>\n'
    )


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
        for a in apps
    )
    screenshots = "\n".join(f'- [{a["name"]}]({RELEASE}{a["screenshot"]})' for a in apps)
    downloads = '<h1>Download AAIAW tools</h1><p>Free educational tools, no account or installation needed for standalone HTML. Extract ZIP files before opening their index.html.</p><p>Downloads come from the latest published release. The online tools may have newer fixes, and downloaded files do not update automatically.</p>'
    tutorials = '<h1>Try the fictional examples</h1><p>Follow these short walkthroughs. Check off each step as you go; progress is not stored.</p>'
    status = '<h1>Project status</h1><p>Versions below come from the maintained application registry. Build and release links point to live GitHub results; this page is not an uptime monitor.</p>'
    for a in apps:
        tool = a["slug"] + "/"
        guide = GITHUB + "blob/main/" + a["guide"]
        downloads += (f'<section class="card"><p class="tag">{esc(a["kind"])} · tool v{esc(a["version"])}</p><h2>{esc(a["name"])}</h2><p>{esc(a["description"])}</p>'
                      f'<div class="links"><a href="{RELEASE}{esc(a["asset"])}">Download {esc(a["asset"])}</a>'
                      + app_link("Open online", tool, a) + app_link("Instructions", guide, a) + '</div></section>')
        tutorials += f'<section class="card"><h2>{esc(a["name"])}</h2><p>' + app_link("Open the tool", tool, a) + " · " + app_link("Full guide", guide, a) + '</p>'
        tutorials += "".join(f'<label><input type="checkbox"> {esc(step)}</label>' for step in a["tutorial"]) + "</section>"
        status += f'<section class="card"><h2>{esc(a["name"])}</h2><p>Published tool version {esc(a["version"])} · ' + app_link("Open tool", tool, a) + '</p></section>'
    downloads += f'<section class="card"><h2>Complete collection</h2><p><a href="{RELEASE}AAIAW-Complete-Collection.zip">Download all tools</a> · <a href="{RELEASE}SHA256SUMS.txt">SHA-256 checksums</a> · <a href="{GITHUB}releases/latest">Release notes and screenshots</a></p></section><p class="hint">Only use work data with your organization’s approval. Review important results independently.</p>'
    status += f'<section class="card"><h2>Live project information</h2><p><a href="{GITHUB}actions/workflows/validate.yml">Validation runs</a> · <a href="{GITHUB}actions/workflows/codeql.yml">Code scanning runs</a> · <a href="{GITHUB}releases/latest">Latest release</a> · <a href="{GITHUB}issues">Known issues and reports</a></p><p><img src="{GITHUB}actions/workflows/validate.yml/badge.svg?branch=main" alt="GitHub validation status"> <img src="{GITHUB}actions/workflows/codeql.yml/badge.svg?branch=main" alt="CodeQL status"></p><p><img src="{GITHUB}actions/workflows/quality.yml/badge.svg?branch=main" alt="Quality reports status"> <img src="{GITHUB}actions/workflows/live-smoke.yml/badge.svg?branch=main" alt="Live website smoke check status"></p><p class="hint">Badges reflect the latest GitHub workflow results, not continuous uptime or a guarantee of security. Open the corresponding run for details. Functional checks use fictional data.</p></section>'
    status += f'<section class="card"><h2>Benchmark reports</h2><p>Excel benchmark measurements with fictional data are available in the quality-report artifacts of the AAIAW quality reports workflow, not the validation workflow. Results depend on browser, machine and workload; they are not performance guarantees.</p><a href="{GITHUB}actions/workflows/quality.yml">Quality and benchmark runs</a></section>'
    urls = [SITE, SITE+"downloads.html", SITE+"tutorials.html", SITE+"status.html"] + [SITE+a["slug"]+"/" for a in apps]
    sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(f"  <url><loc>{xml_escape(url)}</loc></url>\n" for url in urls) + "</urlset>\n"
    return {
        "index.html": replace_region(homepage, "APP_CATALOG", "\n".join(map(card, homepage_apps))),
        "README.md": replace_region(replace_region(replace_region(readme, "APP_CATALOG", table), "APP_DETAILS", details), "APP_SCREENSHOTS", screenshots),
        "downloads.html": page("Downloads", "Download AAIAW standalone HTML tools and learning kits.", "downloads.html", downloads),
        "tutorials.html": page("Tutorials", "Try step-by-step fictional business workflow examples.", "tutorials.html", tutorials),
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
