#!/usr/bin/env python3
"""Parse ME Lens Area/Big Team/Small Team/SS Excel export into SS cash rows JSON.

Usage:
  python parse_lens_area_export.py <xlsx_path>
Stdout: JSON { ok, headerCash?, rows:[{name,revenueCash,contracts,teamCode}], sumCash, sumContracts, issues }
"""
from __future__ import annotations

import json
import re
import sys

# Windows cp1252 consoles choke on non-ASCII; keep stdout ASCII JSON only.
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

try:
    import openpyxl
except ImportError:
    print(json.dumps({"ok": False, "error": "openpyxl missing"}, ensure_ascii=True))
    sys.exit(2)


def norm(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "usage: parse_lens_area_export.py <xlsx>"}, ensure_ascii=True))
        sys.exit(1)
    path = sys.argv[1]
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb.active
    rows_iter = ws.iter_rows(values_only=True)
    try:
        header = [norm(c) for c in next(rows_iter)]
    except StopIteration:
        print(json.dumps({"ok": False, "error": "empty sheet"}, ensure_ascii=True))
        sys.exit(1)

    upper = [h.upper() for h in header]
    # Reject Fixed Teachers export
    joined = " | ".join(upper)
    if "TEACHER" in joined and "REVENUE" not in joined and "CASH" not in joined:
        print(json.dumps({"ok": False, "error": "teachers_table_not_sales"}, ensure_ascii=True))
        sys.exit(3)

    def find_col(*needles):
        for i, h in enumerate(upper):
            for n in needles:
                if n.upper() in h:
                    return i
        return None

    idx_ss = find_col("SS NAME", "SS", "SPECIALIST", "员工", "销售")
    idx_cash = find_col("REVENUE CASH", "REVENUE", "现金收入", "CASH")
    idx_contracts = find_col("CONTRACTS", "CONTRACT", "订单")
    idx_team = find_col("SMALL TEAM", "TEAM", "小组")

    # Fallback: scan first row cells for EGSS later; still need cash column
    if idx_cash is None:
        # Prefer first numeric-looking header after dimension cols
        for i, h in enumerate(upper):
            if "REVENUE" in h or h.endswith("CASH") or "CASH" == h:
                idx_cash = i
                break

    out_rows = []
    issues = []
    seen = set()
    for raw in rows_iter:
        cells = [norm(c) for c in raw]
        if not any(cells):
            continue
        line = " ".join(cells)
        m = re.search(r"\bEGSS-([A-Za-z0-9_]+)\b", line, re.I)
        if not m:
            continue
        name = "EGSS-" + m.group(1)
        key = name.lower()
        if key in seen:
            continue

        cash = None
        contracts = 0
        team_code = "UNKNOWN"

        if idx_ss is not None and idx_ss < len(cells) and re.search(r"EGSS-", cells[idx_ss], re.I):
            name = cells[idx_ss] if cells[idx_ss].upper().startswith("EGSS-") else name

        if idx_cash is not None and idx_cash < len(cells):
            try:
                cash = float(str(cells[idx_cash]).replace(",", ""))
            except ValueError:
                cash = None
        if cash is None:
            # take largest number >= 100 on the row after the name
            nums = []
            for c in cells:
                try:
                    nums.append(float(str(c).replace(",", "")))
                except ValueError:
                    pass
            big = [n for n in nums if n >= 100]
            if big:
                cash = max(big)

        if idx_contracts is not None and idx_contracts < len(cells):
            try:
                contracts = int(float(str(cells[idx_contracts]).replace(",", "")))
            except ValueError:
                contracts = 0

        if idx_team is not None and idx_team < len(cells):
            tm = re.search(r"EGSS\d+", cells[idx_team], re.I)
            if tm:
                team_code = tm.group(0).upper()

        if cash is None:
            issues.append(f"no_cash_for_{name}")
            continue

        seen.add(key)
        out_rows.append(
            {
                "name": name,
                "revenueCash": int(round(cash)) if abs(cash - round(cash)) < 1e-6 else cash,
                "contracts": contracts,
                "teamCode": team_code,
            }
        )

    sum_cash = sum(r["revenueCash"] for r in out_rows)
    sum_contracts = sum(r["contracts"] for r in out_rows)
    print(
        json.dumps(
            {
                "ok": len(out_rows) > 0,
                "rows": out_rows,
                "sumCash": sum_cash,
                "sumContracts": sum_contracts,
                "ssCount": len(out_rows),
                "headers": header[:20],
                "issues": issues[:20],
            },
            ensure_ascii=True,
        )
    )


if __name__ == "__main__":
    main()
