"""Embed the shared masthead and theme with no runtime asset dependencies."""
import argparse
from base64 import b64encode
from hashlib import sha256
from html import escape
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
PAGES_HOME = "https://brbgn.github.io/AAIAW-Tools/"
THEME = ROOT / "development/theme"
HEADER = re.compile(r'\n?<!-- BEGIN AAIAW APPEARANCE -->[\s\S]*?<!-- END AAIAW APPEARANCE -->\n?')
MASTHEAD = re.compile(r'\n?<!-- BEGIN AAIAW MASTHEAD -->[\s\S]*?<!-- END AAIAW MASTHEAD -->\n?')
HASH = re.compile(r"\s+'sha256-[^']+'")


def digest(value):
    return "'sha256-" + b64encode(sha256(value.encode("utf-8")).digest()).decode() + "'"


def add_theme_hashes(document):
    """Update inline hashes, without relaxing existing directives to unsafe-inline."""
    def policy(match):
        rules = [r.strip() for r in match[2].split(";") if r.strip()]
        for tag in ("script", "style"):
            content = re.findall(rf'<{tag}(?:\s[^>]*)?>([\s\S]*?)</{tag}>', document)
            i = next((i for i, r in enumerate(rules) if r.startswith(tag + "-src ")), None)
            old = rules[i] if i is not None else tag + "-src"
            if "'unsafe-inline'" in old:
                continue
            if tag == "script" and len(content) > 1 and i is None:
                raise ValueError("Unexpected additional inline script without existing script-src")
            new = HASH.sub("", old) + " " + " ".join(dict.fromkeys(digest(c) for c in content))
            if i is None:
                rules.append(new)
            else:
                rules[i] = new
        return match[1] + "; ".join(rules) + match[3]
    pattern = r'(<meta http-equiv="Content-Security-Policy" content=")(?!\{\{CSP\}\})([^"]+)(")'
    return re.sub(pattern, policy, document)


def decorate(document, home=PAGES_HOME):
    document = MASTHEAD.sub("", HEADER.sub("", document))
    css = (THEME / "appearance.css").read_text(encoding="utf-8")
    js = (THEME / "appearance.js").read_text(encoding="utf-8")
    logo = (ROOT / "assets/branding/logo.svg").read_text(encoding="utf-8").strip()
    logo = logo.replace('role="img" aria-label="AAIAW logo"', 'width="30" height="30" aria-hidden="true" focusable="false"')
    intro = ('\n<!-- BEGIN AAIAW APPEARANCE -->\n'
             f'<style id="aaiaw-appearance-style">{css}</style>\n'
             f'<script id="aaiaw-appearance-script">{js}</script>\n'
             '<!-- END AAIAW APPEARANCE -->\n')
    skip = re.search(r'<a class="skip-link"[^>]*>[^<]*</a>', document)
    marker = ('\n<!-- BEGIN AAIAW MASTHEAD -->\n'
              '<div class="aa-masthead"><div class="aa-masthead-inner">'
              f'<a class="aa-brand" href="{escape(home, quote=True)}">{logo}<span>Actual AI at Work</span></a>'
              '<button class="aa-theme" id="aaiaw-theme" type="button" hidden>Switch theme</button></div></div>\n'
              '<!-- END AAIAW MASTHEAD -->\n')
    document, titles = re.subn(r'</title>', lambda m: m[0] + intro, document, count=1)
    if titles != 1:
        raise ValueError("Expected a document title")
    if skip:
        document, bodies = re.subn(r'<a class="skip-link"[^>]*>[^<]*</a>', lambda m: m[0] + marker, document, count=1)
    else:
        document, bodies = re.subn(r'<body\b[^>]*>', lambda m: m[0] + marker, document, count=1)
    if bodies != 1:
        raise ValueError("Expected a document body")
    return add_theme_hashes(document)


def source_pages():
    for path in sorted(ROOT.glob("0*/index.html")):
        if path.parent.name.startswith("06-"):
            continue  # Generated from the Core template.
        yield path, "../index.html" if path.parent.name.startswith("04-") else PAGES_HOME
    kit = ROOT / "04-SOP-Knowledge-Kit"
    for path in sorted(kit.glob("SOPs/*.html")):
        yield path, "../index.html"
    yield kit / "Source_Pack/index.html", "../index.html"
    yield ROOT / "aaiaw-core/demo/template.html", PAGES_HOME
    yield ROOT / "development/templates/application-starter/index.html", PAGES_HOME


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    stale = []
    for path, home in source_pages():
        old = path.read_text(encoding="utf-8")
        new = decorate(old, home)
        if old != new:
            stale.append(str(path.relative_to(ROOT)))
            if not args.check:
                path.write_text(new, encoding="utf-8")
    if stale and args.check:
        raise SystemExit("Appearance markup is out of sync: " + ", ".join(stale))
    print("Appearance markup synchronized" if not stale else "Updated: " + ", ".join(stale))
