#!/usr/bin/env python3
"""Orquestrador de coleta horária para o GitHub Actions (Macro Brasil + Macro EUA)."""

from __future__ import annotations

import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import collect_br  # noqa: E402
import collect_eua  # noqa: E402


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    rc_br = collect_br.main()
    rc_eua = collect_eua.main()
    return 0 if (rc_br == 0 or rc_eua == 0) else 1


if __name__ == "__main__":
    raise SystemExit(main())
