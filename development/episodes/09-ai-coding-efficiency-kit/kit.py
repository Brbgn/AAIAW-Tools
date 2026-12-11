#!/usr/bin/env python3
"""Project-scoped entrypoint for the AAIAW Simple implementation preview."""

import sys
from pathlib import Path

if sys.version_info < (3, 11):
    raise SystemExit("AAIAW Simple requires Python 3.11 or later.")

sys.path.insert(0, str(Path(__file__).resolve().parent / "runtime"))
from aaiaw_kit.cli import main

if __name__ == "__main__":
    raise SystemExit(main())
