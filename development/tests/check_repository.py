"""Dependency-free repository checks. Run from any working directory."""
import csv
import json
import re
import sys
import zipfile
from collections import Counter
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
PAGES = "brbgn.github.io"
REPO = "github.com"
PREFIX = "/AAIAW-Tools/"
ERRORS = []
LINKS = 0


class LinkParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        self.links.extend(value for key, value in attrs if key in ("href", "src") and value)


def check_link(source, link):
    global LINKS
    link = link.strip()
    if not link or link.startswith("#"):
        return
    url = urlsplit(link)
    path = unquote(url.path)
    if url.netloc.lower() == PAGES and path.startswith(PREFIX):
        target = ROOT / path[len(PREFIX):]
        if target.is_dir():
            target /= "index.html"
    elif url.netloc.lower() == REPO:
        match = re.match(r"^/Brbgn/AAIAW-Tools/(?:blob|tree)/main/(.*)$", path, re.I)
        if not match:
            return
        target = ROOT / match.group(1)
    elif url.scheme or url.netloc:
        return
    else:
        target = source.parent / path if not path.startswith("/") else ROOT / path.lstrip("/")
        if source.suffix == ".html" and target.is_dir():
            target /= "index.html"
    LINKS += 1
    if not target.resolve().is_relative_to(ROOT) or not target.exists():
        ERRORS.append(f"{source.relative_to(ROOT)}: missing or invalid link {link}")


def check_links():
    for path in ROOT.rglob("*"):
        if not path.is_file() or any(p in (".git", "node_modules", "test-results", "playwright-report") for p in path.relative_to(ROOT).parts):
            continue
        if path.suffix == ".html":
            parser = LinkParser()
            parser.feed(path.read_text(encoding="utf-8"))
            for link in parser.links:
                check_link(path, link)
        elif path.suffix == ".md":
            for link in re.findall(r"\]\(([^)\s]+)\)", path.read_text(encoding="utf-8")):
                check_link(path, link)


def check_office_files():
    apps = json.loads((ROOT / "development/config/apps.json").read_text(encoding="utf-8"))
    files = sorted({p for a in apps for pattern in ("*.xlsx", "*.docx") for p in (ROOT / a["slug"]).rglob(pattern)})
    for path in files:
        with zipfile.ZipFile(path) as archive:
            assert archive.testzip() is None, f"Corrupted ZIP: {path.name}"
            assert "[Content_Types].xml" in archive.namelist()
            for name in archive.namelist():
                if name.endswith((".xml", ".rels")):
                    ET.fromstring(archive.read(name))
            assert ("word/document.xml" if path.suffix == ".docx" else "xl/workbook.xml") in archive.namelist()
    assert len(files) >= 7, "Existing learning resources are missing"
    print(f"Office package integrity: {len(files)} documents and workbooks")


def xlsx_records(path):
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(path) as z:
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        sheet = next(s for s in wb.findall(".//s:sheet", ns) if s.attrib["name"] == "Projects")
        rid = sheet.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        target = next(r.attrib["Target"] for r in rels if r.attrib["Id"] == rid)
        target = target.lstrip("/") if target.startswith("/") else "xl/" + target
        shared = []
        if "xl/sharedStrings.xml" in z.namelist():
            for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("s:si", ns):
                shared.append("".join(t.text or "" for t in si.findall(".//s:t", ns)))
        rows = []
        for row in ET.fromstring(z.read(target)).findall(".//s:sheetData/s:row", ns):
            cells = {}
            for cell in row.findall("s:c", ns):
                key = re.match(r"[A-Z]+", cell.attrib["r"]).group()
                value = cell.findtext("s:v", default="", namespaces=ns)
                kind = cell.get("t", "n")
                if kind == "inlineStr":
                    value = "".join(t.text or "" for t in cell.findall(".//s:t", ns))
                elif kind == "s":
                    value = shared[int(value)]
                elif kind == "n" and value:
                    value = Decimal(value)
                cells[key] = value
            if cells:
                rows.append(cells)
    assert rows[0]["A"] == "Record ID"
    records = {row["A"]: row for row in rows[1:]}
    assert len(records) == len(rows) - 1
    return records


def check_excel_sample():
    folder = ROOT / "03-Excel-Difference-Detective"
    old = xlsx_records(folder / "Sample_Original.xlsx")
    new = xlsx_records(folder / "Sample_Updated.xlsx")
    changed = {key: sum(old[key].get(c, "") != new[key].get(c, "") for c in set(old[key]) | set(new[key])) for key in old.keys() & new.keys()}
    counts = (len(old), len(new), len(new.keys() - old.keys()), len(old.keys() - new.keys()), sum(v > 0 for v in changed.values()), sum(changed.values()), sum(v == 0 for v in changed.values()))
    assert counts == (75, 77, 6, 4, 8, 11, 63), counts
    with (folder / "Sample_Difference_Report.csv").open(encoding="utf-8-sig", newline="") as f:
        report = list(csv.DictReader(f))
    assert Counter(row["Type"] for row in report) == {"added": 6, "removed": 4, "changed": 11}
    assert {row["Record ID"] for row in report if row["Type"] == "changed"} == {k for k, v in changed.items() if v}
    print("Excel workbook and CSV sample totals agree")


def check_meeting_samples():
    folder = ROOT / "05-Meeting-Intelligence-Tracker" / "examples"
    items = []
    for i, date in enumerate(("2026-11-27", "2026-12-04", "2026-12-07"), 1):
        notes = (folder / f"{i:02}-meeting-transcript.txt").read_text(encoding="utf-8").strip()
        response = json.loads((folder / f"{i:02}-ai-response.json").read_text(encoding="utf-8"))
        records = [{key: item[key] for key in ("id", "title", "kind", "owner", "due", "status", "updated")} for item in items]
        encoded = json.dumps([date, notes, records], ensure_ascii=False, separators=(",", ":")).encode("utf-16-le")
        value = 2166136261
        for offset in range(0, len(encoded), 2):
            unit = int.from_bytes(encoded[offset:offset+2], "little")
            value = ((value ^ unit) * 16777619) & 0xFFFFFFFF
        assert response["context"] == f"v1-{value:08x}", i
        for proposal in response["proposals"]:
            assert proposal["evidence"] in notes
            record = {key: proposal[key] for key in ("id", "title", "kind", "owner", "due", "status", "evidence")}
            record["updated"] = date
            if proposal["op"] == "new":
                record["id"] = f"A-{len(items)+1:03}"
                items.append(record)
            else:
                index = next(j for j, item in enumerate(items) if item["id"] == record["id"])
                items[index] = record
    assert Counter(item["status"] for item in items) == {"Completed": 2, "Unconfirmed": 1, "Open": 1}
    print("All three meeting contexts and evidence quotations match")


def main():
    check_links()
    if ERRORS:
        raise AssertionError("\n".join(ERRORS))
    print(f"Internal link references checked: {LINKS}")
    check_office_files()
    check_excel_sample()
    check_meeting_samples()
    print("Repository validation passed.")


if __name__ == "__main__":
    main()
