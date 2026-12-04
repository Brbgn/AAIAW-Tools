"""Compile the offline preview and check the public HTML against its source."""
import argparse
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from development.scripts.appearance import decorate

parser = argparse.ArgumentParser()
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
subprocess.run(["node", str(ROOT / "node_modules/typescript/bin/tsc"), "-p", str(HERE / "tsconfig.json")], check=True)
template = (HERE / "src/template.html").read_text(encoding="utf-8")
script = (HERE / ".build/app.js").read_text(encoding="utf-8").replace("</script", r"<\/script")
output = decorate(template.replace("{{APP_SCRIPT}}", script))
target = HERE / "index.html"
if args.check:
    if target.read_text(encoding="utf-8") != output:
        raise SystemExit("Episode 08 public HTML is stale. Run python3 08-How-Long-Until-We-Catch-Up/build.py")
else:
    target.write_text(output, encoding="utf-8")
