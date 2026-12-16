#!/usr/bin/env python3
"""Prints, per account, spend / impressions / purchases / leads for the last full day in two data.json
files (before and after a refresh), as GitHub annotations. Used by the test run of refresh.yml."""
import json
import sys

old, new = (json.load(open(p)) for p in sys.argv[1:3])
day = sorted({r["date_start"] for k, v in old.items() if k.endswith("_cd") for r in v["rows"]})[-2]
keys = ("amount_spent", "impressions", "omni_purchase", "lead")
lines = []
# a client with several ad accounts (menu entry with "parts") is compared account by account
for key in [p for g in new["meta"]["groups"] for a in g["accounts"] for p in (a.get("parts") or [a["key"]])]:
    tot = []
    for s in (old, new):
        rows = [r for r in (s.get(key + "_cd") or {}).get("rows", []) if r["date_start"] == day]
        tot.append([round(sum(r.get(k) or 0 for r in rows), 2) for k in keys])
    ads = [len((s.get(key + "_ad") or {}).get("attrs", {})) for s in (old, new)]
    lines.append(f"{key}: before {tot[0]} after {tot[1]} ads {ads[0]}->{ads[1]}" + ("" if tot[0] == tot[1] else "  <-- differs"))
print(f"::notice title=compare {day} (spend, impressions, purchases, leads)::" + " %0A".join(lines))
print("\n".join(lines))
print(f"pictures: {len(old.get('thumbs', []))} -> {len(new.get('thumbs', []))}; bk_range {old.get('bk_range')} -> {new.get('bk_range')}")
print(f"::notice title=pictures::{len(old.get('thumbs', []))} -> {len(new.get('thumbs', []))}")
today = new["meta"]["asof"]
rows_today = sum(1 for k, v in new.items() if k.endswith("_cd") for r in v["rows"] if r["date_start"] == today)
print(f"::notice title=new data::generated {new['meta'].get('generated')} (was {old['meta'].get('generated')}); campaign rows for {today}: {rows_today}")
for k, v in new.items():
    if k.endswith("_ad") and isinstance(v, dict):
        n = [r for r in v["rows"] if r.get("results")]
        if n:
            orders = sum(r["results"][1] or 0 for r in n if "ConfmPageView" in (r["results"][0] or ""))
            ai = sum(r["results"][1] or 0 for r in n if "ai_ha_goal_submit" in (r["results"][0] or ""))
            print(f"::notice title=ad results {k}::{len(n)} of {len(v['rows'])} ad rows have results; orders {orders}, AI analyses {ai}")
