import openpyxl
import json
import csv
import os
import re
import glob
from datetime import datetime, timedelta
from allocation_call_gate import evaluate_call_gate

print("=========================================================================")
print(" 51Talk Big Team 01 — Uncovered Leads Data Engine v3.0")
print(" Full Operational Intelligence: Points, Attendance History & Call Logs")
print("=========================================================================")

dash_dir = r"D:\Lens\Dashboard"
leads_dir = os.path.join(dash_dir, "leads")
uncovered_sub_dir = os.path.join(leads_dir, "uncovered_leads")
os.makedirs(uncovered_sub_dir, exist_ok=True)

# 18 Active Reps Mapping (December 2026)
active_reps_map = {
    # December 2026 roster (18 reps)
    "egss-ashraqatal": "ME-EGSS01",
    "egss-abdelrahmannasef": "ME-EGSS01",
    "egss-titooooo": "ME-EGSS01",
    "egss-juliamonir01": "ME-EGSS05",
    "egss-samira01": "ME-EGSS05",
    "egss-ibrahimismaiel": "ME-EGSS05",
    "egss-omarmoneb": "ME-EGSS05",
    "egss-mahmoudkhamis": "ME-EGSS05",
    "egss-ehabzaky01": "ME-EGSS10",
    "egss-abdelrhmanshehata": "ME-EGSS10",
    "egss-amrsafwat": "ME-EGSS10",
    "egss-nohayoussry": "ME-EGSS13",
    "egss-alihesham01": "ME-EGSS13",
    "egss-hayamhassan": "ME-EGSS13",
    "egss-marwaahmed": "ME-EGSS13",
    "egss-mohamedha": "ME-EGSS13",
    "egss-mahmoud04": "ME-EGSS30",
    "egss-ahmedshoukry": "ME-EGSS30"
}

# -------------------------------------------------------------------------
# STEP 0: Load Rich Lead Attributes from Allocation Rules Dataset
# -------------------------------------------------------------------------
alloc_map = {}
alloc_path = os.path.join(dash_dir, "allocation_rules_data.js")
if os.path.exists(alloc_path):
    try:
        with open(alloc_path, 'r', encoding='utf-8') as f:
            alloc_raw = f.read()
        alloc_raw = re.sub(r'^window\.ALLOCATION_RULES_DATA\s*=\s*', '', alloc_raw).rstrip(';\n ')
        alloc_json = json.loads(alloc_raw)
        for d in alloc_json.get('defense_uncovered', []):
            sid = str(d.get('student_id', '')).strip()
            if sid:
                alloc_map[sid] = d
        print(f"[STEP 0] Loaded {len(alloc_map)} lead records from allocation_rules_data.js")
    except Exception as e:
        print("  Notice loading allocation_rules_data.js:", e)

# -------------------------------------------------------------------------
# STEP 1: Harvest ALL Current-Month Call Connections across all sources
# -------------------------------------------------------------------------
now_dt = datetime.now()
cur_ym_compact = now_dt.strftime("%Y%m")
cur_ym_dash = now_dt.strftime("%Y-%m")
cur_ym_slash = now_dt.strftime("%Y/%m")
cur_month_label = now_dt.strftime("%b %Y")
cur_month_call_connected_students = {}

# 1A. Telephony Call Report files
cr_files = glob.glob(r"D:\Lens\**\*Call Report*.xlsx", recursive=True)
for crf in cr_files:
    if "Archived" in crf or "node_modules" in crf: continue
    try:
        wb_cr = openpyxl.load_workbook(crf, read_only=True)
        for sname in wb_cr.sheetnames:
            if "总表" in sname or "明细" in sname:
                ws_cr = wb_cr[sname]
                for i, row in enumerate(ws_cr.iter_rows(values_only=True)):
                    if i == 0 or len(row) < 10: continue
                    sid = str(row[2]).strip() if row[2] else ""
                    status = str(row[5]) if row[5] else ""
                    add_t = str(row[7]) if row[7] else ""
                    dur = row[9] if row[9] else 0
                    try: dur_val = float(dur)
                    except: dur_val = 0
                    if add_t.startswith(cur_ym_compact) or add_t.startswith(cur_ym_dash) or add_t.startswith(cur_ym_slash):
                        if dur_val > 0 or status == "双方接听" or "接听" in status:
                            if "未接通" not in status and "取消" not in status:
                                if sid and sid not in cur_month_call_connected_students:
                                    cur_month_call_connected_students[sid] = {
                                        'source': 'Telephony Call Report (Connected)',
                                        'time': add_t
                                    }
    except Exception as e:
        print("  Notice reading call report:", e)

# 1B. CRM Latest Calls JSON
crm_json_path = os.path.join(leads_dir, "crm_latest_calls.json")
crm_calls_map = {}
crm_calls = {}
if os.path.exists(crm_json_path):
    try:
        with open(crm_json_path, 'r', encoding='utf-8') as f:
            crm_calls = json.load(f)
        for sid, d in crm_calls.items():
            if not isinstance(d, dict): continue
            sid_str = str(sid).strip()
            calls = d.get('all_calls', [])
            if calls:
                crm_calls_map[sid_str] = calls[0].get('time', '')
            for c in calls:
                t = (c.get('time') or '')
                dur = (c.get('duration') or '')
                if t.startswith(cur_ym_slash) or t.startswith(cur_ym_dash) or t.startswith(cur_ym_compact):
                    parts = dur.split('/')
                    connected = True
                    if len(parts) == 2 and parts[1].strip() in ["00:00", "0:00"]:
                        connected = False
                    if connected:
                        if sid_str not in cur_month_call_connected_students:
                            cur_month_call_connected_students[sid_str] = {
                                'source': 'CRM Live Calls (Connected)',
                                'time': t
                            }
    except Exception as e:
        print("  Notice reading CRM calls JSON:", e)

# 1C. SOP Completed Touchpoints in Current Month (Recent files only)
recent_data_center_dirs = [
    os.path.join(dash_dir, "Data Center", f"{(now_dt - timedelta(days=d)).day}{(now_dt - timedelta(days=d)).strftime('%b')}")
    for d in range(14)
]
recent_sop_dirs = [os.path.join(dash_dir, "Dashboard_Input_Files")] + recent_data_center_dirs + [
    os.path.join(dash_dir, "Data Center")
]
seen_sop_files = set()
for sdir in recent_sop_dirs:
    if not os.path.exists(sdir): continue
    for pattern in ["*SOP*.xlsx", "*NEW_SOP*.xlsx", "*Lens*.xlsx"]:
        for sf in glob.glob(os.path.join(sdir, pattern)):
            if sf in seen_sop_files or "Archived" in sf: continue
            seen_sop_files.add(sf)
            try:
                wb_s = openpyxl.load_workbook(sf, read_only=True)
                for sname in ["明细表", "Unnamed_7uwaifkp"]:
                    if sname in wb_s.sheetnames:
                        ws_s = wb_s[sname]
                        for i, row in enumerate(ws_s.iter_rows(values_only=True)):
                            if i == 0 or len(row) < 9: continue
                            sid = str(row[2]).strip() if row[2] else ""
                            status = str(row[5]) if row[5] else ""
                            done_t = str(row[8]) if row[8] else ""
                            if "完成" in status or "completed" in status.lower():
                                if done_t.startswith(cur_ym_compact) or done_t.startswith(cur_ym_dash) or done_t.startswith(cur_ym_slash):
                                    if sid and sid not in cur_month_call_connected_students:
                                        cur_month_call_connected_students[sid] = {
                                            'source': 'SOP Touchpoint Completed',
                                            'time': done_t
                                        }
            except Exception:
                pass

print(f"[STEP 1] Harvested {len(cur_month_call_connected_students)} students with verified {cur_month_label} call connections / completed touches.")

# -------------------------------------------------------------------------
# STEP 2: Find and Read the Effective Coverage Sheet (Sheet 19)
# -------------------------------------------------------------------------
candidate_files = []
search_dirs = [os.path.join(dash_dir, "Dashboard_Input_Files")] + recent_data_center_dirs + [
    os.path.join(dash_dir, "Data Center"),
    dash_dir,
    r"D:\Lens"
]

for sdir in search_dirs:
    if not os.path.exists(sdir): continue
    for pat in ["*SS Lens Dashboard*.xlsx", "*Student-Detail*.xlsx", "*Student_Detail*.xlsx"]:
        for f in glob.glob(os.path.join(sdir, pat)):
            if os.path.isfile(f) and f not in candidate_files and "Archived" not in f and "backup" not in f:
                candidate_files.append(f)

candidate_files.sort(key=lambda x: os.path.getmtime(x), reverse=True)

target_wb = None
target_ws = None
target_file_path = None
target_sheet_name = None

for cf in candidate_files:
    try:
        wb = openpyxl.load_workbook(cf, read_only=True)
        candidate_sheets = []
        if 'Student_Detail19' in wb.sheetnames:
            candidate_sheets.append('Student_Detail19')
        if 'Student_Detail' in wb.sheetnames:
            candidate_sheets.append('Student_Detail')
        for sn in wb.sheetnames:
            if 'student_detail' in sn.lower() and sn not in candidate_sheets:
                candidate_sheets.append(sn)

        for sn in candidate_sheets:
            ws = wb[sn]
            first_rows = list(ws.iter_rows(values_only=True, max_row=2))
            if not first_rows: continue
            header = [str(col).lower() for col in first_rows[0] if col is not None]
            header_str = " ".join(header)
            if ('covered' in header_str or 'pool' in header_str) and len(first_rows[0]) >= 14:
                target_wb = wb
                target_ws = ws
                target_file_path = cf
                target_sheet_name = sn
                break
        if target_ws is not None:
            break
    except Exception:
        continue

if target_ws is None:
    print("FATAL: Could not find valid 14-column Effective Coverage (Student_Detail) sheet!")
    exit(1)

print(f"[STEP 2] Using: {target_file_path} -> Sheet: [{target_sheet_name}]")

uncovered_leads = []
purged_count = 0
total_lens_uncovered = 0

for i, row in enumerate(target_ws.iter_rows(values_only=True)):
    if i == 0 or row[0] == 'Total' or len(row) < 14: continue
    
    agent_raw = str(row[2]).strip() if row[2] else ""
    rep_key = agent_raw.lower()
    if rep_key not in active_reps_map:
        continue
        
    cov = str(row[8]).strip() if row[8] is not None else ""
    if cov != '0':
        continue # already covered in Lens
        
    sid = str(row[3]).strip() if row[3] else ""
    if not sid:
        continue
        
    total_lens_uncovered += 1
    
    # Check if student had a verified call connection / completed touch in current month
    if sid in cur_month_call_connected_students:
        purged_count += 1
        continue
        
    team_name = active_reps_map[rep_key]
    pool_name = str(row[4]).strip() if row[4] else "Unknown"
    pool_detail = str(row[5]).strip() if row[5] else "Unknown"
    first_pay = str(row[6]).strip() if row[6] else "-"
    
    # Attendance & Points from Lens Sheet 19 (fallback to alloc_map if None)
    alloc_item = alloc_map.get(sid, {})
    
    try:
        cur_pts = float(row[11]) if row[11] is not None else float(alloc_item.get('current_points', 0.0))
    except:
        cur_pts = 0.0

    try:
        last_cls = float(row[12]) if row[12] is not None else float(alloc_item.get('last_month_consumption', 0.0))
    except:
        last_cls = 0.0

    try:
        this_cls = float(row[13]) if row[13] is not None else float(alloc_item.get('this_month_consumption', 0.0))
    except:
        this_cls = 0.0

    attended_classes = max(last_cls, this_cls)
    
    # Last Call Date & Connection Source
    last_call_time = alloc_item.get('last_connection', '') or crm_calls_map.get(sid, '')
    days_inactive = alloc_item.get('days_inactive', 999)
    risk_tier = alloc_item.get('risk_tier', 'Uncontacted')
    
    call_snapshot = crm_calls.get(sid) if isinstance(crm_calls, dict) else None
    call_verdict = evaluate_call_gate(agent_raw, [call_snapshot] if call_snapshot else [], datetime.now().date())
    if call_verdict["verdict"] == "protected":
        purged_count += 1
        continue

    if last_call_time and last_call_time != "1970-01-01 00:00:00":
        conn_display = last_call_time[:16]
        conn_source = "CRM History"
    else:
        conn_display = "Call log not verified"
        conn_source = "Unverified phone log — empty scrape is not proof of no call"
        last_call_time = "1970-01-01 00:00:00"
        risk_tier = "Call log unverified"

    tier = "0 Classes (Dormant)"
    if attended_classes >= 15: tier = ">=15 Classes (VIP)"
    elif attended_classes >= 12: tier = ">=12 Classes (High)"
    elif attended_classes >= 8: tier = ">=8 Classes (Medium-High)"
    elif attended_classes >= 4: tier = ">=4 Classes (Medium)"
    elif attended_classes > 0: tier = "1-3 Classes (Low)"
    
    action = "REACTIVATION - Dormant Student Win-Back"
    if attended_classes >= 12: action = "URGENT VIP - High Consumer Uncontacted"
    elif attended_classes >= 8: action = "HIGH PRIORITY - Serious Student Retention"
    elif attended_classes >= 4: action = "PRIORITY - Active Student Upgrade Pitch"
    elif attended_classes > 0: action = "STANDARD - Re-engagement & Habit Building"
    
    uncovered_leads.append({
        'StudentId': sid,
        'Rep': agent_raw,
        'Team': team_name,
        'BigTeam': "MEKSA-EGSS01",
        'Pool': pool_name,
        'PoolDetail': pool_detail,
        'AttendedClasses': attended_classes,
        'LastMonthClasses': last_cls,
        'ThisMonthClasses': this_cls,
        'CurrentPoints': cur_pts,
        'BookedUnattended': 0.0,
        'AttendanceTier': tier,
        'LastConnectionTime': last_call_time,
        'DaysInactive': days_inactive,
        'RiskTier': risk_tier,
        'ConnectionDisplay': conn_display,
        'ConnectionSource': conn_source,
        'LastPaidDate': first_pay,
        'RecommendedAction': action,
        'IsCovered': 0
    })

print(f"[STEP 2 DONE] Total Lens Uncovered: {total_lens_uncovered}")
print(f"  Purged due to having a verified {cur_month_label} call connection: {purged_count}")
print(f"  FINAL TRUE UNCOVERED LEADS: {len(uncovered_leads)}")

# -------------------------------------------------------------------------
# STEP 3: Priority Ranking and Sorting
# -------------------------------------------------------------------------
uncovered_leads.sort(key=lambda x: (-x['AttendedClasses'], -x['CurrentPoints'], x['StudentId']))

for idx, item in enumerate(uncovered_leads):
    item['PriorityRank'] = idx + 1

# -------------------------------------------------------------------------
# STEP 4: Export CSVs (Master, 5 Teams, 18 Reps)
# -------------------------------------------------------------------------
fieldnames = [
    "PriorityRank", "StudentId", "Rep", "Team", "BigTeam", "Pool", "PoolDetail",
    "CurrentPoints", "LastMonthClasses", "ThisMonthClasses", "AttendedClasses",
    "AttendanceTier", "LastConnectionTime", "DaysInactive", "RiskTier",
    "ConnectionDisplay", "ConnectionSource", "LastPaidDate", "RecommendedAction", "IsCovered"
]

def write_csv(filepath, rows):
    with open(filepath, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, quoting=csv.QUOTE_ALL)
        writer.writeheader()
        for r in rows:
            clean_r = {k: r.get(k, '') for k in fieldnames}
            writer.writerow(clean_r)

# Master CSV
write_csv(os.path.join(leads_dir, "Master_Uncovered_Leads.csv"), uncovered_leads)
write_csv(os.path.join(uncovered_sub_dir, "Master_Uncovered_Leads.csv"), uncovered_leads)

# Team CSVs
team_groups = {}
for l in uncovered_leads:
    team_groups.setdefault(l['Team'], []).append(l)

for team_name, rows in team_groups.items():
    write_csv(os.path.join(leads_dir, f"{team_name}_Uncovered_Leads.csv"), rows)
    write_csv(os.path.join(uncovered_sub_dir, f"{team_name}_Uncovered_Leads.csv"), rows)

# Rep CSVs
rep_groups = {}
for l in uncovered_leads:
    rep_groups.setdefault(l['Rep'], []).append(l)

for rep_name, rows in rep_groups.items():
    write_csv(os.path.join(leads_dir, f"{rep_name}_Uncovered_Leads.csv"), rows)
    write_csv(os.path.join(uncovered_sub_dir, f"{rep_name}_Uncovered_Leads.csv"), rows)

# -------------------------------------------------------------------------
# STEP 5: Generate Web JSON & JS Datasets with Full Group Details
# -------------------------------------------------------------------------
high_tier = len([l for l in uncovered_leads if l['AttendedClasses'] >= 8])
med_tier = len([l for l in uncovered_leads if 4 <= l['AttendedClasses'] < 8])
low_tier = len([l for l in uncovered_leads if 0 < l['AttendedClasses'] < 4])
dormant = len([l for l in uncovered_leads if l['AttendedClasses'] == 0])

# Team Leaders Configuration
team_leaders = {
    "ME-EGSS01": {"leader": "Ashraqatal", "color": "#6366f1", "reps": ["egss-ashraqatal", "egss-abdelrahmannasef", "egss-titooooo"]},
    "ME-EGSS05": {"leader": "Ibrahim Abd El Shakour", "color": "#06b6d4", "reps": ["egss-juliamonir01", "egss-samira01", "egss-ibrahimismaiel", "egss-omarmoneb", "egss-mahmoudkhamis"]},
    "ME-EGSS10": {"leader": "Abdelrhman Shehata", "color": "#10b981", "reps": ["egss-ehabzaky01", "egss-abdelrhmanshehata", "egss-amrsafwat"]},
    "ME-EGSS13": {"leader": "Mohamedha", "color": "#f59e0b", "reps": ["egss-nohayoussry", "egss-alihesham01", "egss-hayamhassan", "egss-marwaahmed", "egss-mohamedha"]},
    "ME-EGSS30": {"leader": "Hussein El A'sar", "color": "#ff3b57", "reps": ["egss-mahmoud04", "egss-ahmedshoukry"]}
}

team_breakdown = {}
for team_code, tinfo in team_leaders.items():
    rows = team_groups.get(team_code, [])
    # Pool breakdown for this team
    pools_count = {}
    for r in rows:
        p = r.get('PoolDetail') or r.get('Pool') or 'Unknown'
        pools_count[p] = pools_count.get(p, 0) + 1
        
    team_breakdown[team_code] = {
        "team": team_code,
        "leader": tinfo["leader"],
        "color": tinfo["color"],
        "total": len(rows),
        "high": len([r for r in rows if r['AttendedClasses'] >= 8]),
        "med": len([r for r in rows if 4 <= r['AttendedClasses'] < 8]),
        "low": len([r for r in rows if 0 < r['AttendedClasses'] < 4]),
        "dormant": len([r for r in rows if r['AttendedClasses'] == 0]),
        "uncontacted": len(rows),
        "pools": pools_count,
        "reps": []
    }
    
    # Specialists in this team
    for rname in tinfo["reps"]:
        rep_rows = [r for r in rows if r['Rep'].lower() == rname.lower()]
        rep_pools = {}
        for r in rep_rows:
            p = r.get('PoolDetail') or r.get('Pool') or 'Unknown'
            rep_pools[p] = rep_pools.get(p, 0) + 1
            
        team_breakdown[team_code]["reps"].append({
            "name": rname,
            "total": len(rep_rows),
            "high": len([r for r in rep_rows if r['AttendedClasses'] >= 8]),
            "med": len([r for r in rep_rows if 4 <= r['AttendedClasses'] < 8]),
            "pools": rep_pools
        })

_now = datetime.now()
_freshness_max_hours = 2
summary_stats = {
    "generatedAt": _now.strftime("%Y-%m-%d %H:%M:%S"),
    "generatedAtUtc": _now.astimezone().isoformat(timespec="seconds"),
    "auditDate": _now.strftime("%Y-%m-%d"),
    "freshness": "fresh",
    "freshnessMaxAgeHours": _freshness_max_hours,
    "staleWarning": None,
    "pagesConsistency": "pending_publish",
    "pagesMismatchWarning": None,
    "source": {
        "engine": "generate_uncovered_leads.py",
        "definition": "Lens Student_Detail Col H == 0 (uncovered), purged if verified current-month CRM/SOP call connection",
        "lensUncoveredBeforePurge": total_lens_uncovered,
        "purgedVerifiedConnections": purged_count,
        "note1834Placeholder": "index.html uncovCardUncontacted default 1834 is a static HTML placeholder, not a CRM count"
    },
    "totalUncovered": len(uncovered_leads),
    "highTierCount": high_tier,
    "mediumTierCount": med_tier,
    "lowTierCount": low_tier,
    "dormantCount": dormant,
    "uncontactedCount": len(uncovered_leads),
    "teamBreakdown": team_breakdown,
    "repBreakdown": {rname: {"team": rows[0]['Team'], "total": len(rows), "high": len([r for r in rows if r['AttendedClasses'] >= 8]), "med": len([r for r in rows if 4 <= r['AttendedClasses'] < 8])} for rname, rows in rep_groups.items()}
}

web_payload = {
    "meta": summary_stats,
    "leads": uncovered_leads
}

# Export JSON
json_path = os.path.join(leads_dir, "uncovered_leads_data.json")
with open(json_path, 'w', encoding='utf-8') as f:
    json.dump(web_payload, f, ensure_ascii=False, indent=2)

# Export JS — double-underscore global matches __LIVE_CRM_DATA__ pattern so
# obfuscated dashboard.js can read the same property the generator writes.
js_path = os.path.join(leads_dir, "uncovered_leads_data.js")
with open(js_path, 'w', encoding='utf-8') as f:
    f.write("window.__UNCOVERED_LEADS_DATA__ = ")
    json.dump(web_payload, f, ensure_ascii=False)
    f.write(";\nwindow.UNCOVERED_LEADS_DATA = window.__UNCOVERED_LEADS_DATA__;\n")

# Keep index.html cache-buster in sync so Pages/browsers do not serve stale JS.
bust = datetime.now().strftime("%Y%m%d_%H%M%S")
index_path = os.path.join(dash_dir, "index.html")
if os.path.isfile(index_path):
    with open(index_path, "r", encoding="utf-8") as f:
        html = f.read()
    html2, n = re.subn(
        r'uncovered_leads_data\.js\?v=[^"\']+',
        f'uncovered_leads_data.js?v={bust}',
        html,
        count=2,
    )
    if n:
        with open(index_path, "w", encoding="utf-8") as f:
            f.write(html2)
        print(f"[CACHE] index.html uncovered_leads_data.js?v={bust} ({n} replacement(s))")

print(f"[STEP 5 DONE] Finished! Total Uncovered Leads: {len(uncovered_leads)}")
