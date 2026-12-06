"""Apply official MENA M2 Base counts into live CRM JS/JSON + audit log."""
from __future__ import annotations

import json
import math
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MAP_PATH = ROOT / "leads" / "upgrade_base" / "official_upgrade_base_map.json"
LIVE_JS = ROOT / "live_crm_data.js"
LIVE_SNAP = ROOT / "live_crm_snapshot.json"
AUDIT = ROOT / "leads" / "upgrade_m2_audit_log.json"


def load_counts() -> dict[str, int]:
    raw = json.loads(MAP_PATH.read_text(encoding="utf-8"))
    counts = raw.get("counts") or raw
    return {str(k).lower(): int(v) for k, v in counts.items() if str(k).lower().startswith("egss-")}


def patch_reps(reps: list, cmap: dict[str, int]) -> list[tuple]:
    updated = []
    for r in reps:
        key = str(r.get("name") or "").lower()
        if key not in cmap:
            continue
        base = cmap[key]
        old = r.get("upgradeBase")
        r["upgradeBase"] = base
        r["upgradeGoal20"] = math.ceil(base * 0.20)
        r["upgradeGoal18"] = math.ceil(base * 0.18)
        m2 = int(r.get("upgradeM2") or 0)
        conv = round(m2 / base * 100, 2) if base else 0.0
        updated.append((r["name"], old, base, m2, conv, r["upgradeGoal20"]))
    return updated


def main() -> None:
    cmap = load_counts()
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    source = "MENA M2 Base 0612.xlsx"

    s = LIVE_JS.read_text(encoding="utf-8")
    m = re.search(r"(window\.__LIVE_CRM_DATA__\s*=\s*)(\{.*\})\s*;?\s*$", s, re.S)
    if not m:
        raise SystemExit("live_crm_data.js parse failed")
    d = json.loads(m.group(2))
    updated = patch_reps(d.get("reps") or [], cmap)
    meta = d.setdefault("meta", {})
    meta["upgradeBaseSource"] = source
    meta["upgradeBaseUpdatedAt"] = now
    meta["upgradeBaseSumActive"] = sum(cmap.values())
    LIVE_JS.write_text(
        m.group(1) + json.dumps(d, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    print(f"patched {LIVE_JS}")

    if LIVE_SNAP.exists():
        sd = json.loads(LIVE_SNAP.read_text(encoding="utf-8"))
        patch_reps(sd.get("reps") or [], cmap)
        sm = sd.setdefault("meta", {})
        sm["upgradeBaseSource"] = source
        sm["upgradeBaseUpdatedAt"] = now
        sm["upgradeBaseSumActive"] = sum(cmap.values())
        LIVE_SNAP.write_text(json.dumps(sd, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"patched {LIVE_SNAP}")

    total_base = sum(cmap.values())
    total_m2 = sum(int(r.get("upgradeM2") or 0) for r in (d.get("reps") or []))
    conv = round(total_m2 / total_base * 100, 2) if total_base else 0.0
    audit = {
        "updatedAt": now,
        "source": source,
        "totalUpgradeBase": total_base,
        "totalUpgradeM2": total_m2,
        "conversionPct": conv,
        "targetPct": 20,
        "perRep": [
            {
                "name": name,
                "upgradeBase": base,
                "upgradeM2": m2,
                "conversionPct": c,
                "upgradeGoal20": g20,
            }
            for name, _old, base, m2, c, g20 in updated
        ],
    }
    AUDIT.parent.mkdir(parents=True, exist_ok=True)
    AUDIT.write_text(json.dumps(audit, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"wrote {AUDIT}")
    print(f"TOTAL base={total_base} m2={total_m2} conversion={conv}%")
    for name, old, base, m2, c, g20 in updated:
        print(f"  {name}: base {old}->{base} m2={m2} conv={c}% goal20={g20}")


if __name__ == "__main__":
    main()
