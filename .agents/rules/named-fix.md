---
trigger: model_decision
description: "Use for one dashboard symptom: a column, label, header, formula, or a named hang."
---

# One fix

1. Name the surface and the wrong value before editing.
2. Search, then read the matching lines. Never read `dashboard.js` or any file over 100KB from start to end.
3. Do not open lead dumps, `allocation_rules_data.js`, `Data Center/`, `Hot_Top_Deposits/`, `scratch/`, images, or PDFs.
4. Do not change the loader, anti-debug, or an integrity guard unless that exact hang is the request.
5. Branch from latest `master`. Commit. Merge after the check passes.
6. Stop. Do not open a follow-up subsystem in the same thread.