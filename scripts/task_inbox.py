#!/usr/bin/env python3
"""Helper for the Claude scheduled task (see refresh/TASK.md). Needs no passwords.

  python3 scripts/task_inbox.py plan   -> prints what to pull this run (JSON)
  python3 scripts/task_inbox.py seal   -> checks refresh/raw/*.json, encrypts them into
                                          refresh/inbox/<time>.json, deletes refresh/raw
"""
import datetime as dt
import json
import pathlib
import shutil
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fetch_meta import ALLOWED  # noqa: E402  hard allowlist, owner rule
import inbox_crypto  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
REF = ROOT / "refresh"
RAW = REF / "raw"
INBOX = REF / "inbox"
BACKFILL_DAYS = 7     # first run for an account pulls this many days
MAX_CATCHUP = 7       # after missed runs, pull at most this many days
BK_DAYS = 14
M = ["amount_spent", "impressions", "clicks", "link_click", "omni_landing_page_view", "omni_add_to_cart",
     "omni_initiated_checkout", "omni_purchase", "omni_purchase_values", "lead",
     "actions:onsite_conversion.messaging_conversation_started_7d",
     "video_p25_watched_actions", "video_thruplay_watched_actions"]


def add(d, n):
    return (dt.date.fromisoformat(d) + dt.timedelta(days=n)).isoformat()


def ist_now():
    return dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30)))


def accounts():
    cfg = json.loads((ROOT / "accounts.json").read_text())["accounts"]
    for a in cfg:
        if a["id"] not in ALLOWED:
            sys.exit(f"Refusing account {a['id']}: not on the Per4mance Guru allowlist.")
    return cfg


def state():
    p = REF / "STATE.json"
    return json.loads(p.read_text()) if p.exists() else {}


def plan():
    st = state()
    asof = ist_now().date().isoformat()
    y = add(asof, -1)
    hist = st.get("history", {})
    accts = []
    for a in accounts():
        last = hist.get(a["slug"])
        res = bool(a.get("results"))
        if not last or (res and a["slug"] not in st.get("results_ok", [])):
            # first run, or the first run that saves campaign results: pull the backfill window
            since = add(asof, -(BACKFILL_DAYS - 1))
        else:
            since = max(min(last, y), add(asof, -(MAX_CATCHUP - 1)))
        e = {"slug": a["slug"], "id": a["id"], "name": a["name"], "since": since, "until": asof}
        if res:
            e["results"] = True
        accts.append(e)
    if st.get("reach_asof") == asof:
        reach = [[asof, asof]]
    else:
        reach = [[asof, asof], [y, y], [add(y, -6), y], [add(y, -13), y], [y[:8] + "01", y]]
    bk = None if (st.get("bk_range") or "").endswith("|" + y) else [add(y, -(BK_DAYS - 1)), y]
    if not (REF / "inbox_key.pub").exists():
        sys.exit("refresh/inbox_key.pub is missing: run the 'Merge Claude refresh' workflow once first.")
    print(json.dumps({"asof": asof, "reach_windows": reach, "breakdown_window": bk,
                      "metric_order": M, "accounts": accts}))


def _num_row(r, lead, where):
    if not isinstance(r, list) or len(r) != lead + len(M):
        sys.exit(f"{where}: row should have {lead} labels + {len(M)} numbers, got {r!r:.200}")
    for x in r[lead:]:
        if x is not None and not isinstance(x, (int, float)):
            sys.exit(f"{where}: numbers must be numbers or null, got {x!r} in {r!r:.200}")


def seal():
    st = state()
    pub = (REF / "inbox_key.pub").read_text().strip() if (REF / "inbox_key.pub").exists() else ""
    if not pub:
        sys.exit("refresh/inbox_key.pub is missing.")
    by_slug = {a["slug"]: a for a in accounts()}
    out = []
    for f in sorted(RAW.glob("*.json")):
        d = json.loads(f.read_text())
        a = by_slug.get(d.get("slug"))
        if not a or a["id"] != str(d.get("id")):
            sys.exit(f"{f.name}: slug/id not in accounts.json")
        if str(d["id"]) not in ALLOWED:
            sys.exit(f"{f.name}: account {d['id']} is not allowed")
        days = d.get("days") or []
        for r in d.get("c", []):
            _num_row(r, 2, f.name + " c")
            if r[0] not in days:
                sys.exit(f"{f.name}: campaign row date {r[0]} not in days")
        for r in d.get("a", []):
            _num_row(r, 2, f.name + " a")
            if r[0] not in days:
                sys.exit(f"{f.name}: ad row date {r[0]} not in days")
        for r in d.get("r", []):
            ok = (isinstance(r, list) and len(r) == 6 and r[0] in days and isinstance(r[1], str)
                  and all(x is None or isinstance(x, str) for x in (r[2], r[4]))
                  and all(x is None or isinstance(x, (int, float)) for x in (r[3], r[5])))
            if not ok:
                sys.exit(f"{f.name} r: row should be [date, campaign id, indicator, number, value indicator, value], got {r!r:.200}")
        for r in d.get("cv", []):
            if not (isinstance(r, list) and len(r) == 4 and r[0] in days and isinstance(r[1], str)
                    and isinstance(r[2], str) and isinstance(r[3], (int, float))):
                sys.exit(f"{f.name} cv: row should be [date, campaign id, stage, number], got {r!r:.200}")
        for k, lead in (("ag", 2), ("place", 2), ("geo", 1)):
            for r in (d.get("bk") or {}).get(k, []):
                _num_row(r, lead, f"{f.name} bk.{k}")
        out.append(d)
    if not out:
        sys.exit("Nothing in refresh/raw to seal.")
    now = dt.datetime.now(dt.timezone.utc)
    bundle = {"made": now.isoformat(timespec="seconds"), "asof": ist_now().date().isoformat(), "accounts": out}
    INBOX.mkdir(parents=True, exist_ok=True)
    name = now.strftime("%Y%m%dT%H%M%SZ") + ".json"
    (INBOX / name).write_text(json.dumps(inbox_crypto.seal(bundle, pub)))
    shutil.rmtree(RAW)
    print(f"Sealed {len(out)} accounts into refresh/inbox/{name}")


if __name__ == "__main__":
    {"plan": plan, "seal": seal}.get(sys.argv[1] if len(sys.argv) > 1 else "", lambda: sys.exit(__doc__))()
