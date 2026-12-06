import os
import glob
import json
import math
from datetime import datetime
from collections import defaultdict
import openpyxl

DATA_CENTER_DIR = r"D:\Lens\Dashboard\Data Center"
OUT_JSON = r"D:\Lens\Dashboard\scratch\latest_excel_parsed.json"

# December 2026 roster (18 reps) - EGSS-khaledgonam removed
ROSTER_TEAMS = {
    "EGSS-ashraqatal": "ME-EGSS01",
    "EGSS-abdelrahmannasef": "ME-EGSS01",
    "EGSS-titooooo": "ME-EGSS01",
    "EGSS-juliamonir01": "ME-EGSS05",
    "EGSS-samira01": "ME-EGSS05",
    "EGSS-ibrahimismaiel": "ME-EGSS05",
    "EGSS-omarmoneb": "ME-EGSS05",
    "EGSS-mahmoudkhamis": "ME-EGSS05",
    "EGSS-ehabzaky01": "ME-EGSS10",
    "EGSS-abdelrhmanshehata": "ME-EGSS10",
    "EGSS-amrsafwat": "ME-EGSS10",
    "EGSS-nohayoussry": "ME-EGSS13",
    "EGSS-alihesham01": "ME-EGSS13",
    "EGSS-hayamhassan": "ME-EGSS13",
    "EGSS-marwaahmed": "ME-EGSS13",
    "EGSS-mohamedha": "ME-EGSS13",
    "EGSS-mahmoud04": "ME-EGSS30",
    "EGSS-ahmedshoukry": "ME-EGSS30",
}

CANONICAL_NAMES = {k.lower(): k for k in ROSTER_TEAMS}

def canon_rep(name):
    if not name:
        return ""
    s = str(name).strip()
    return CANONICAL_NAMES.get(s.lower(), s)

def canon_team(team_str, rep_name=""):
    if rep_name and rep_name.lower() in ROSTER_TEAMS:
        return ROSTER_TEAMS[rep_name.lower()]
    if not team_str:
        return ""
    s = str(team_str).replace("小组", "").strip()
    for code in ["ME-EGSS01", "ME-EGSS05", "ME-EGSS10", "ME-EGSS13", "ME-EGSS30"]:
        if code in s.upper():
            return code
    return s

def num(v, default=0.0):
    if v is None or v == "-" or v == "":
        return default
    try:
        return float(v)
    except Exception:
        return default

def find_newest_file(patterns):
    candidates = []
    for pat in patterns:
        for p in glob.glob(os.path.join(DATA_CENTER_DIR, "**", pat), recursive=True):
            if os.path.isfile(p) and not os.path.basename(p).startswith("~$"):
                if "Student-Detail" in p or "Area" in p:
                    continue
                candidates.append(p)
    if not candidates:
        return None
    candidates.sort(key=lambda x: os.path.getmtime(x), reverse=True)
    return candidates[0]

def find_newest_exact(patterns):
    candidates = []
    for pat in patterns:
        for p in glob.glob(os.path.join(DATA_CENTER_DIR, "**", pat), recursive=True):
            if os.path.isfile(p) and not os.path.basename(p).startswith("~$"):
                candidates.append(p)
    if not candidates:
        return None
    candidates.sort(key=lambda x: os.path.getmtime(x), reverse=True)
    return candidates[0]

def main():
    lens_path = find_newest_file(["SS Lens Dashboard_*.xlsx"])
    ec_path = find_newest_exact(["*English Club*.xlsx"])
    sop_path = find_newest_exact(["*NEW_SOP*.xlsx", "*SOP*.xlsx"])

    result = {
        "extractedAt": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "files": {
            "lens": {"path": lens_path, "name": os.path.basename(lens_path) if lens_path else None, "mtime": datetime.fromtimestamp(os.path.getmtime(lens_path)).strftime("%Y-%m-%d %H:%M:%S") if lens_path else None},
            "englishClub": {"path": ec_path, "name": os.path.basename(ec_path) if ec_path else None, "mtime": datetime.fromtimestamp(os.path.getmtime(ec_path)).strftime("%Y-%m-%d %H:%M:%S") if ec_path else None},
            "sop": {"path": sop_path, "name": os.path.basename(sop_path) if sop_path else None, "mtime": datetime.fromtimestamp(os.path.getmtime(sop_path)).strftime("%Y-%m-%d %H:%M:%S") if sop_path else None},
        },
        "lensSummary": {},
        "repTargetsFromLens": {},
        "consumption": [],
        "unfixed": [],
        "englishClub": [],
        "englishClubOverview": {},
        "sop": [],
        "sopOverview": {},
        "sopTeamMatrix": {},
        "sopPendingDetails": [],
        "upgrade": [],
        "upgradeStudents": [],
        "pool22Coverage": {},
        "uncoveredStats": {"total": 0, "byTeam": {}, "byRep": {}},
        "fixedTeacherLifecycle": [],
        "poolConversionOverview": []
    }

    if lens_path and os.path.exists(lens_path):
        wb = openpyxl.load_workbook(lens_path, read_only=True, data_only=True)

        if "指标看板" in wb.sheetnames:
            ws = wb["指标看板"]
            hdr = None
            for r in ws.iter_rows(values_only=True):
                if not hdr and r and r[0] == "REVENUE CASH":
                    hdr = list(r)
                elif hdr and r and any(x is not None for x in r):
                    d = dict(zip(hdr, r))
                    result["lensSummary"] = {
                        "revenueCash": num(d.get("REVENUE CASH"), None),
                        "refund": num(d.get("Refund"), 0),
                        "netCash": num(d.get("Cash-Refund"), None),
                        "contracts": int(num(d.get("CONTRACTS"), 0)) if d.get("CONTRACTS") not in (None, "-") else None,
                        "basicCashTarget": num(d.get("Basic Cash Target"), 173541),
                        "basicEnrollmentTarget": round(num(d.get("Basic Enrollment Target"), 204))
                    }
                    break

        if "Area_Big_Team_Small_Team_SS3" in wb.sheetnames:
            ws = wb["Area_Big_Team_Small_Team_SS3"]
            hdr = None
            for r in ws.iter_rows(values_only=True):
                if not hdr and r and r[0] == "Area":
                    hdr = list(r)
                elif hdr and r and len(r) > 9:
                    ss = canon_rep(r[3])
                    if ss and ss.lower() in CANONICAL_NAMES:
                        result["repTargetsFromLens"][ss] = {
                            "cashTarget": num(r[9], 0),
                            "contractsTarget": int(round(num(r[10], 0))),
                            "lensNetCash": num(r[6], 0),
                            "lensContracts": int(num(r[7], 0))
                        }

        if "Pool_Overview__Students__Con" in wb.sheetnames:
            ws = wb["Pool_Overview__Students__Con"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r or not r[0]:
                    continue
                result["poolConversionOverview"].append({
                    "paddock": str(r[0]).strip(),
                    "totalPool": int(num(r[1], 0)),
                    "converted": int(num(r[2], 0))
                })

        if "指标看板_lens_paddock_conversion34" in wb.sheetnames:
            ws = wb["指标看板_lens_paddock_conversion34"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r or not r[0]:
                    continue
                result["fixedTeacherLifecycle"].append({
                    "lifecycle": str(r[0]).strip(),
                    "stuNum": int(num(r[1], 0)),
                    "participatingPct": round(num(r[2], 0) * 100, 1),
                    "gt3TeachersPct": round(num(r[3], 0) * 100, 1),
                    "bindingTeacherAmt": int(num(r[4], 0))
                })

        upg_by_rep = defaultdict(lambda: {"base": 0, "upgraded": 0})
        if "Student_detail" in wb.sheetnames:
            ws = wb["Student_detail"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r:
                    continue
                sid = str(r[0] or "").strip()
                if not sid or sid.lower() == "total":
                    continue
                ss = canon_rep(r[6])
                if not ss or ss.lower() not in CANONICAL_NAMES:
                    continue
                tm = canon_team(r[5], ss)
                first_p = int(num(r[7], 1))
                upg_cnt = int(num(r[8], 0))
                upg_by_rep[ss]["base"] += first_p
                upg_by_rep[ss]["upgraded"] += upg_cnt
                result["upgradeStudents"].append({
                    "StudentID": sid,
                    "Representative": ss,
                    "TeamCode": tm,
                    "TeamName": f"{tm}小组",
                    "FirstPurchaseDay": str(r[1] or ""),
                    "UpgradeDay": str(r[2] or "-"),
                    "UpgradeM2": 1 if upg_cnt > 0 else 0,
                    "Status": "Upgraded" if upg_cnt > 0 else "Pending Target"
                })

        cov_by_rep = defaultdict(lambda: {"tot": 0, "cov": 0, "upgTot": 0, "upgCov": 0, "poolUpgRenew": 0, "poolNormRenew": 0})
        uncov_by_team = defaultdict(int)
        uncov_by_rep = defaultdict(int)
        if "Student_Detail19" in wb.sheetnames:
            ws = wb["Student_Detail19"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r:
                    continue
                bt = str(r[0] or "").strip()
                if bt.lower() == "total" or not r[3]:
                    continue
                ss = canon_rep(r[2])
                if not ss or ss.lower() not in CANONICAL_NAMES:
                    continue
                tm = canon_team(r[1], ss)
                pool_detail = str(r[5] or "").strip()
                is_cov = int(num(r[8], 0))
                is_ren = int(num(r[10], 0))

                cov_by_rep[ss]["tot"] += 1
                if is_cov == 1:
                    cov_by_rep[ss]["cov"] += 1
                else:
                    uncov_by_team[tm] += 1
                    uncov_by_rep[ss] += 1

                if pool_detail.lower() == "upgrade m2":
                    cov_by_rep[ss]["upgTot"] += 1
                    if is_cov == 1:
                        cov_by_rep[ss]["upgCov"] += 1
                    if is_ren >= 1:
                        cov_by_rep[ss]["poolUpgRenew"] += 1
                elif is_ren >= 1:
                    cov_by_rep[ss]["poolNormRenew"] += 1

        for ss in ROSTER_TEAMS:
            c = cov_by_rep[ss]
            pct = round((c["upgCov"] / c["upgTot"]) * 100, 1) if c["upgTot"] > 0 else (round((c["cov"] / c["tot"]) * 100, 1) if c["tot"] > 0 else 0.0)
            result["pool22Coverage"][ss] = pct
            u = upg_by_rep[ss]
            result["upgrade"].append({
                "name": ss,
                "team": ROSTER_TEAMS[ss],
                "upgradeM2": u["upgraded"],
                "upgradeBase": u["base"],
                "poolUpgRenew": c["poolUpgRenew"],
                "poolNormRenew": c["poolNormRenew"],
                "effectiveCoverPct": round((c["cov"] / c["tot"]) * 100, 1) if c["tot"] > 0 else 0.0
            })

        result["uncoveredStats"] = {
            "total": sum(uncov_by_rep.values()),
            "byTeam": dict(uncov_by_team),
            "byRep": dict(uncov_by_rep)
        }

        cc_by_rep = defaultdict(lambda: {"total": 0, "end": 0, "c0": 0, "c1_3": 0, "c4_7": 0, "c8_11": 0, "c12_14": 0, "c15": 0})
        if "Student_Detail32" in wb.sheetnames:
            ws = wb["Student_Detail32"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r:
                    continue
                ss = canon_rep(r[0])
                if not ss or ss.lower() not in CANONICAL_NAMES:
                    continue
                end_cls = int(num(r[5], 0))
                d = cc_by_rep[ss]
                d["total"] += 1
                d["end"] += end_cls
                if end_cls == 0: d["c0"] += 1
                elif end_cls < 4: d["c1_3"] += 1
                elif end_cls < 8: d["c4_7"] += 1
                elif end_cls < 12: d["c8_11"] += 1
                elif end_cls < 15: d["c12_14"] += 1
                else: d["c15"] += 1

        for ss, tm in ROSTER_TEAMS.items():
            d = cc_by_rep[ss]
            tot = d["total"]
            c4p = d["c4_7"] + d["c8_11"] + d["c12_14"] + d["c15"]
            c8p = d["c8_11"] + d["c12_14"] + d["c15"]
            c12p = d["c12_14"] + d["c15"]
            result["consumption"].append({
                "name": ss,
                "team": tm,
                "total": tot,
                "end_classes": d["end"],
                "avg_classes": round(d["end"] / tot, 1) if tot > 0 else 0,
                "c0": d["c0"],
                "c1_3": d["c1_3"],
                "c4_7": d["c4_7"],
                "c8_11": d["c8_11"],
                "c12_14": d["c12_14"],
                "c15": d["c15"],
                "c12": c12p,
                "p0": f"{(d['c0'] / tot * 100):.1f}%" if tot > 0 else "0.0%",
                "p4": f"{(c4p / tot * 100):.1f}%" if tot > 0 else "0.0%",
                "p8": f"{(c8p / tot * 100):.1f}%" if tot > 0 else "0.0%",
                "p12": f"{(c12p / tot * 100):.1f}%" if tot > 0 else "0.0%",
                "p15": f"{(d['c15'] / tot * 100):.1f}%" if tot > 0 else "0.0%"
            })

        ft_by_rep = defaultdict(lambda: {"valid": 0, "fixed": 0, "unfixed": 0, "gt3": 0})
        if "Student_Detail38" in wb.sheetnames:
            ws = wb["Student_Detail38"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r or not r[3]:
                    continue
                ss = canon_rep(r[2])
                if not ss or ss.lower() not in CANONICAL_NAMES:
                    continue
                d = ft_by_rep[ss]
                d["valid"] += int(num(r[4], 1))
                d["fixed"] += int(num(r[7], 0))
                d["unfixed"] += int(num(r[8], 0))
                d["gt3"] += int(num(r[10], 0))

        for ss, tm in ROSTER_TEAMS.items():
            d = ft_by_rep[ss]
            tot = d["valid"]
            pct = f"{(d['fixed'] / tot * 100):.1f}%" if tot > 0 else "0.0%"
            result["unfixed"].append({
                "name": ss,
                "team": tm,
                "valid": tot,
                "fixed": d["fixed"],
                "unfixed": d["unfixed"],
                "gt3": d["gt3"],
                "pct": pct,
                "m0Tot": tot, "m0Fix": d["fixed"], "m0Pct": pct,
                "m1Tot": 0, "m1Fix": 0, "m1Pct": "0.0%",
                "m2Tot": 0, "m2Fix": 0, "m2Pct": "0.0%"
            })

        sop_rep_counts = defaultdict(lambda: {"ec": 0, "r1": 0, "r2": 0, "r3": 0, "r4": 0, "r6d": 0, "r6e": 0, "absence": 0, "total": 0})
        sop_team_rounds = defaultdict(lambda: defaultdict(list))
        if "Unnamed_zd1qadkn" in wb.sheetnames:
            ws = wb["Unnamed_zd1qadkn"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i < 2 or not r or len(r) < 17:
                    continue
                ss = canon_rep(r[2])
                if not ss or ss.lower() not in CANONICAL_NAMES:
                    continue
                tm = ROSTER_TEAMS[ss]
                pairs = [("R1", 3, 4), ("R2", 5, 6), ("R3", 7, 8), ("R4", 9, 10), ("R5", 11, 12), ("EC", 13, 14), ("U1", 15, 16)]
                for key, n_idx, p_idx in pairs:
                    cnt = num(r[n_idx], 0)
                    comp = num(r[p_idx], None)
                    if comp is not None and cnt > 0:
                        sop_team_rounds[tm][key].append((comp * 100.0, cnt))

        sop_done_cnt = 0
        sop_pend_cnt = 0
        if "Unnamed_7uwaifkp" in wb.sheetnames:
            ws = wb["Unnamed_7uwaifkp"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r or len(r) < 6:
                    continue
                ss = canon_rep(r[1])
                status = str(r[5] or "")
                sop_name = str(r[4] or "")
                if "已完成" in status or "completed" in status.lower() or "1 " in status:
                    sop_done_cnt += 1
                elif "待处理" in status or "pending" in status.lower() or "0 " in status:
                    sop_pend_cnt += 1
                    if not ss or ss.lower() not in CANONICAL_NAMES:
                        continue
                    d = sop_rep_counts[ss]
                    d["total"] += 1
                    low = sop_name.lower()
                    if "english club" in low: d["ec"] += 1
                    elif "round 1" in low or "first call" in low: d["r1"] += 1
                    elif "round 2" in low or "first class" in low: d["r2"] += 1
                    elif "round 3" in low or "1st unit" in low: d["r3"] += 1
                    elif "round 4" in low or "2nd unit" in low: d["r4"] += 1
                    elif "absence" in low: d["absence"] += 1
                    elif "round 5" in low or "upgrade" in low: d["r6e"] += 1
                    else: d["r6d"] += 1
                    if len(result["sopPendingDetails"]) < 250:
                        result["sopPendingDetails"].append({
                            "team": ROSTER_TEAMS[ss],
                            "ss": ss,
                            "studentId": str(r[2] or ""),
                            "sopName": sop_name,
                            "status": status,
                            "expireTime": str(r[6] or ""),
                            "addTime": str(r[7] or "")
                        })

        tot_sop = sop_done_cnt + sop_pend_cnt
        result["sopOverview"] = {
            "completed": sop_done_cnt,
            "pending": sop_pend_cnt,
            "total": tot_sop,
            "completionRatePct": round((sop_done_cnt / tot_sop * 100), 1) if tot_sop > 0 else 0
        }

        for ss, tm in ROSTER_TEAMS.items():
            d = sop_rep_counts[ss]
            result["sop"].append({"name": ss, "team": tm, **d})

        for tm in ["ME-EGSS01", "ME-EGSS05", "ME-EGSS10", "ME-EGSS13", "ME-EGSS30"]:
            row_m = {}
            for rk in ["R1", "R2", "R3", "R4", "R5", "R6", "EC", "U1", "U2"]:
                vals = sop_team_rounds[tm].get(rk, [])
                if vals:
                    wsum = sum(v * w for v, w in vals)
                    wtot = sum(w for _, w in vals)
                    row_m[rk] = round(wsum / wtot, 1) if wtot > 0 else 0
                else:
                    row_m[rk] = 0
            if row_m.get("R6", 0) == 0:
                row_m["R6"] = round((row_m["R4"] + row_m["R5"]) / 2, 1) if (row_m["R4"] or row_m["R5"]) else 0
            if row_m.get("U2", 0) == 0:
                row_m["U2"] = row_m["U1"]
            result["sopTeamMatrix"][tm] = row_m

        wb.close()

    if ec_path and os.path.exists(ec_path):
        wb_ec = openpyxl.load_workbook(ec_path, read_only=True, data_only=True)
        ec_bygroup_rep = {}
        if "By_group" in wb_ec.sheetnames:
            ws = wb_ec["By_group"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r or len(r) < 8:
                    continue
                if str(r[0] or "").strip() == "总计":
                    result["englishClubOverview"] = {
                        "totalStudents": int(num(r[4], 0)),
                        "sopBase": int(num(r[5], 0)),
                        "coveragePct": round(num(r[6], 0) * 100, 1),
                        "attendancePct": round(num(r[7], 0) * 100, 1)
                    }
                ss = canon_rep(r[3])
                if ss and ss.lower() in CANONICAL_NAMES:
                    ec_bygroup_rep[ss] = {
                        "totalReq": int(num(r[4], 0)),
                        "sopBase": int(num(r[5], 0)),
                        "coveragePct": round(num(r[6], 0) * 100, 1),
                        "attendancePct": round(num(r[7], 0) * 100, 1)
                    }

        ec_rep = defaultdict(lambda: {"base": 0, "book": 0, "att": 0})
        if "_Details" in wb_ec.sheetnames:
            ws = wb_ec["_Details"]
            for i, r in enumerate(ws.iter_rows(values_only=True)):
                if i == 0 or not r or len(r) < 11:
                    continue
                ss = canon_rep(r[2])
                if not ss or ss.lower() not in CANONICAL_NAMES:
                    continue
                self_b = int(num(r[8], 0))
                asst_b = int(num(r[9], 0))
                comp = int(num(r[10], 0))
                d = ec_rep[ss]
                d["base"] += 1
                if (self_b + asst_b) > 0:
                    d["book"] += 1
                if comp > 0:
                    d["att"] += 1
        for ss, tm in ROSTER_TEAMS.items():
            d = ec_rep[ss]
            bg = ec_bygroup_rep.get(ss, {})
            base = d["base"] or bg.get("totalReq", 0)
            # December 2026 English Club target = 40% attendance of BOOKED students (attended / booked)
            goal = math.ceil(d["book"] * 0.40)
            pct = f"{(d['att'] / d['book'] * 100):.1f}%" if d["book"] > 0 else "0.0%"
            result["englishClub"].append({
                "name": ss,
                "team": tm,
                "base": base,
                "sopBase": bg.get("sopBase", 0),
                "book": d["book"],
                "att": d["att"],
                "pct": pct,
                "coveragePct": bg.get("coveragePct", 0),
                "attendancePct": bg.get("attendancePct", 0),
                "goal": goal,
                "need": max(0, goal - d["att"])
            })
        wb_ec.close()

    # Overlay official MENA M2 Base counts when present (DingTalk Academic Value group file).
    map_path = r"D:\Lens\Dashboard\leads\upgrade_base\official_upgrade_base_map.json"
    if os.path.exists(map_path):
        try:
            raw_map = json.load(open(map_path, encoding="utf-8"))
            counts = raw_map.get("counts") or raw_map
            by_name = {str(u.get("name") or "").lower(): u for u in result.get("upgrade") or []}
            for k, v in counts.items():
                key = str(k).lower()
                if not key.startswith("egss-"):
                    continue
                try:
                    base = int(v)
                except (TypeError, ValueError):
                    continue
                if key in by_name:
                    by_name[key]["upgradeBase"] = base
                else:
                    canon = CANONICAL_NAMES.get(key, k)
                    result.setdefault("upgrade", []).append({
                        "name": canon,
                        "team": ROSTER_TEAMS.get(canon, ""),
                        "upgradeM2": 0,
                        "upgradeBase": base,
                        "poolUpgRenew": 0,
                        "poolNormRenew": 0,
                        "effectiveCoverPct": 0.0,
                    })
            print(f"Overlayed official upgradeBase map ({sum(int(v) for k,v in counts.items() if str(k).lower().startswith('egss-'))} active)")
        except Exception as e:
            print(f"WARN official upgrade base overlay skipped: {e}")

    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    print(f"Parsed Excel OK -> CC:{len(result['consumption'])} FT:{len(result['unfixed'])} EC:{len(result['englishClub'])} UPG:{len(result['upgradeStudents'])} SOP_Pending:{len(result['sopPendingDetails'])} Uncov:{result['uncoveredStats']['total']}")

if __name__ == "__main__":
    main()
