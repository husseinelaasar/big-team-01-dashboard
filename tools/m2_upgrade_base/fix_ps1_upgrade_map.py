"""Patch only $officialUpgradeBaseMap block in update_dashboard.ps1."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PS1 = ROOT / "update_dashboard.ps1"
MAP = ROOT / "leads" / "upgrade_base" / "official_upgrade_base_map.json"


def main() -> None:
    raw = json.loads(MAP.read_text(encoding="utf-8"))
    counts = {str(k).lower(): int(v) for k, v in (raw.get("counts") or {}).items()}
    text = PS1.read_text(encoding="utf-8", errors="replace")

    m = re.search(
        r'(\$officialUpgradeBaseMap\s*=\s*@\{)(.*?)(\n\s*\})',
        text,
        flags=re.S | re.I,
    )
    if not m:
        raise SystemExit("officialUpgradeBaseMap block not found")

    block = m.group(2)
    changed = 0
    for key, val in counts.items():
        pat = re.compile(rf'(?i)("{re.escape(key)}"\s*=\s*)\d+')
        block2, n = pat.subn(rf"\g<1>{val}", block, count=1)
        if n:
            block = block2
            changed += 1
            print(f"OK {key} -> {val}")
        else:
            print(f"MISS {key}")

    text = text[: m.start(2)] + block + text[m.end(2) :]
    text = re.sub(
        r"Enforce official[^\r\n]*Upgrade Base Allocation[^\r\n]*",
        f"Enforce official Upgrade Base Allocation ({sum(counts.values())} Leads from MENA M2 Base file)",
        text,
        count=1,
    )
    text = re.sub(
        r"(\$sectorUpgradeBase = if \(\$calcBase -gt 0\) \{ \$calcBase \} else \{ )\d+(\s*\})",
        rf"\g<1>{sum(counts.values())}\2",
        text,
        count=1,
    )
    PS1.write_text(text, encoding="utf-8")
    print(f"changed={changed}/{len(counts)} sum={sum(counts.values())}")


if __name__ == "__main__":
    main()
