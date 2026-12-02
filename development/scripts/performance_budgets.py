"""Guard coarse application growth and measured benchmark regressions."""
import argparse
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def positive_number(value):
    return type(value) in (int, float) and math.isfinite(value) and value > 0


def budget_results(observed, limits):
    if set(observed) != set(limits):
        raise ValueError(f"Budget keys differ: observed {sorted(observed)}, expected {sorted(limits)}")
    rows = []
    for key, limit in sorted(limits.items()):
        actual = observed[key]
        if not positive_number(limit) or type(actual) not in (int, float) or not math.isfinite(actual) or actual < 0:
            raise ValueError(f"Invalid measurement or limit: {key}")
        rows.append({"measurement": key, "actual": actual, "limit": limit, "passed": actual <= limit})
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--benchmarks", action="store_true")
    args = parser.parse_args()
    budgets = json.loads((ROOT / "development/config/performance-budgets.json").read_text())
    registry = json.loads((ROOT / "development/config/apps.json").read_text())
    paths = ["index.html"] + [app["slug"] + "/index.html" for app in registry]
    observed = {path: (ROOT / path).stat().st_size for path in paths}
    results = {"htmlBytes": budget_results(observed, budgets["maxHtmlBytes"])}
    if args.benchmarks:
        if sum(app.get("benchmark") == "excel-csv" for app in registry) != 1:
            raise ValueError("Exactly one registered Excel CSV benchmark is required")
        records = json.loads((ROOT / "quality-reports/benchmarks.json").read_text())["benchmarks"]
        measured = {str(record["rows"]): record["medianMs"] for record in records}
        if len(measured) != len(records):
            raise ValueError("Duplicate benchmark sizes")
        results["excelMedianMs"] = budget_results(measured, budgets["maxExcelMedianMs"])
        (ROOT / "quality-reports/performance-budgets.json").write_text(json.dumps(results, indent=2) + "\n")
    print(json.dumps(results, indent=2))
    failures = [row["measurement"] for group in results.values() for row in group if not row["passed"]]
    if failures:
        raise SystemExit("Performance budget exceeded: " + ", ".join(failures))


if __name__ == "__main__":
    main()
