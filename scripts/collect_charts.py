#!/usr/bin/env python3
import json
import sys
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
DATA_DIR = SCRIPTS_DIR.parent / "data"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import collect_eua

def main() -> int:
    out_path = DATA_DIR / "charts.json"
    prev = {}
    if out_path.exists():
        try:
            prev = json.loads(out_path.read_text(encoding="utf-8"))
        except Exception:
            prev = {}
    data = collect_eua.collect_cme_6l_bars(prev if isinstance(prev, dict) else {})
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"charts.json atualizado: 6L1![5]={len(data.get('5') or [])} EWZ[5]={len((data.get('ewz') or {}).get('5') or [])}")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
