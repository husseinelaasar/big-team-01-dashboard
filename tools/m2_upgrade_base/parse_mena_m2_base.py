#!/usr/bin/env python3
"""Parse MENA M2 Base xlsx -> per-rep upgradeBase counts for Big Team 01."""
from __future__ import annotations

import collections
import csv
import json
import pathlib
import re
import sys

try:
    import openpyxl
except ImportError:
    import subprocess

    subprocess.check_call([sys.executable, "-m", "pip", "install", "openpyxl", "-q"])
    import openpyxl

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_XLSX = ROOT / "scratch" / "m2_base_inbox" / "MENA M2 Base 0612.xlsx"

ACTIVE_REPS = {
    "egss-ashraqatal": "EGSS01",
    "egss-abdelrahmannasef": "EGSS01",
    "egss-titooooo": "EGSS01",
    "egss-ibrahimismaiel": "EGSS05",
    "egss-samira01": "EGSS05",
    "egss-omarmoneb": "EGSS05",
    "egss-juliamonir01": "EGSS05",
    "egss-mahmoudkhamis": "EGSS05",
    "egss-abdelrhmanshehata": "EGSS10",
    "egss-ehabzaky01": "EGSS10",
    "egss-amrsafwat": "EGSS10",
    "egss-mohamedha": "EGSS13",
    "egss-marwaahmed": "EGSS13",
    "egss-nohayoussry": "EGSS13",
    "egss-hayamhassan": "EGSS13",
    "egss-alihesham01": "EGSS13",
    "egss-ahmedshoukry": "EGSS30",
    "egss-mahmoud04": "EGSS30",
}


def find_col(hmap: dict[str, int], *cands: str) -> int | None:
    for c in cands:
        for k, i in hmap.items():
            if c in k:
                return i
    return None


def parse_xlsx(path: pathlib.Path) -> dict:
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = ws.iter_rows(values_only=True)
    header = next(rows)
    hmap = {str(h).strip().lower() if h is not None else f"col{i}": i for i, h in enumerate(header)}
    i_sid = find_col(hmap, "student id", "studentid", "学员id", "学员")
    i_ea = find_col(hmap, "last ea name", "ea name", "ss name", "representative", "销售")
    i_team = find_col(hmap, "last ea team", "ea team", "team", "小组")
    if i_ea is None:
        raise SystemExit(f"Cannot find EA name column in {header}")

    counts: collections.Counter[str] = collections.Counter()
    teams: dict[str, str] = {}
    detail_rows: list[dict] = []
    total = 0
    egss_total = 0
    other_egss: collections.Counter[str] = collections.Counter()

    for r in rows:
        total += 1
        ea = r[i_ea] if i_ea is not None else None
        if ea is None or str(ea).strip() == "":
            continue
        ea_s = str(ea).strip()
        key = ea_s.lower()
        team = str(r[i_team] or "").strip() if i_team is not None else ""
        sid = r[i_sid] if i_sid is not None else ""
        if key.startswith("egss-"):
            egss_total += 1
        if key in ACTIVE_REPS:
            counts[key] += 1
            teams[key] = team
            detail_rows.append(
                {
                    "StudentID": sid,
                    "Representative": ea_s if ea_s.startswith("EGSS-") else f"EGSS-{ea_s.split('-', 1)[-1]}",
                    "TeamCode": f"ME-{ACTIVE_REPS[key]}",
                    "TeamName": team,
                    "UpgradeM2": 0,
                    "Status": "Active Base",
                }
            )
        elif key.startswith("egss-"):
            other_egss[key] += 1

    payload = {
        "sourceFile": str(path),
        "header": [str(h) if h is not None else "" for h in header],
        "columns": {"studentId": i_sid, "eaName": i_ea, "eaTeam": i_team},
        "rowCount": total,
        "egssRowCount": egss_total,
        "activeMatched": int(sum(counts.values())),
        "counts": {k: int(counts.get(k, 0)) for k in sorted(ACTIVE_REPS)},
        "teams": teams,
        "otherEgssTop": other_egss.most_common(20),
        "sumActive": int(sum(counts.values())),
        "detailRows": detail_rows,
    }
    return payload


def write_outputs(payload: dict) -> None:
    counts_path = ROOT / "scratch" / "m2_base_counts.json"
    slim = {k: v for k, v in payload.items() if k != "detailRows"}
    counts_path.write_text(json.dumps(slim, indent=2, ensure_ascii=False), encoding="utf-8")

    csv_path = ROOT / "leads" / "M1_M2_Upgrade_Base_Master.csv"
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(
            f,
            fieldnames=["StudentID", "Representative", "TeamCode", "TeamName", "UpgradeM2", "Status"],
        )
        w.writeheader()
        for row in payload["detailRows"]:
            w.writerow(row)

    # Mirror into upgrade_base folder used by some pipelines
    mirror = ROOT / "leads" / "upgrade_base" / "M1_M2_Upgrade_Base_Master.csv"
    mirror.parent.mkdir(parents=True, exist_ok=True)
    mirror.write_bytes(csv_path.read_bytes())

    # Stable JSON map for orchestrator / Antigravity
    map_path = ROOT / "leads" / "upgrade_base" / "official_upgrade_base_map.json"
    map_path.write_text(
        json.dumps(
            {
                "generatedFrom": payload["sourceFile"],
                "sumActive": payload["sumActive"],
                "counts": payload["counts"],
                "formula": "conversionRate = upgradeM2 / upgradeBase * 100",
                "targetPct": 20,
            },
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    print(f"wrote {counts_path}")
    print(f"wrote {csv_path} rows={len(payload['detailRows'])}")
    print(f"wrote {map_path}")


def patch_update_dashboard_ps1(counts: dict[str, int]) -> None:
    ps1 = ROOT / "update_dashboard.ps1"
    if not ps1.exists():
        print("update_dashboard.ps1 missing; skip map patch")
        return
    text = ps1.read_text(encoding="utf-8", errors="replace")
    # Scope replacements to $officialUpgradeBaseMap only (do NOT touch cash targets).
    m = re.search(
        r"(\$officialUpgradeBaseMap\s*=\s*@\{)(.*?)(\n\s*\})",
        text,
        flags=re.S | re.I,
    )
    if not m:
        print("WARN: officialUpgradeBaseMap block not found; skip ps1 patch")
        return
    block = m.group(2)
    for key, val in counts.items():
        pat = re.compile(rf'(?i)("{re.escape(key)}"\s*=\s*)\d+')
        block2, n = pat.subn(rf"\g<1>{int(val)}", block, count=1)
        if n == 0:
            print(f"WARN: key not found in upgrade map block: {key}")
        else:
            block = block2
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
    ps1.write_text(text, encoding="utf-8")
    print(f"patched {ps1} officialUpgradeBaseMap")


def main() -> None:
    xlsx = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
    if not xlsx.exists():
        raise SystemExit(f"Missing xlsx: {xlsx}")
    payload = parse_xlsx(xlsx)
    print("SUM_ACTIVE", payload["sumActive"])
    for k, v in payload["counts"].items():
        print(f"{k}\t{v}")
    write_outputs(payload)
    patch_update_dashboard_ps1(payload["counts"])


if __name__ == "__main__":
    main()
