"""Synchronize legacy public file paths without breaking raw HTML downloads."""
import argparse
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CANONICAL = ROOT / "03-Excel-Difference-Detective"
LEGACY = ROOT / "01-Excel-Difference-Detective"
MIRRORS = ("index.html", "Codex_Build_Prompt.txt", "Sample_Difference_Report.csv",
           "Sample_Original.xlsx", "Sample_Updated.xlsx")

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    stale = []
    for name in MIRRORS:
        source, target = CANONICAL / name, LEGACY / name
        if not target.is_file() or source.read_bytes() != target.read_bytes():
            stale.append(name)
            if not args.check:
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, target)
    if stale and args.check:
        raise SystemExit("Legacy Excel mirror is stale: " + ", ".join(stale))
    print("Legacy Excel paths synchronized")

if __name__ == "__main__":
    main()
