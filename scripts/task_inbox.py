#!/usr/bin/env python3
"""Helper for the Claude scheduled task (see refresh/TASK.md). Needs no passwords.

  python3 scripts/task_inbox.py plan   -> prints what to pull this run (JSON)
  python3 scripts/task_inbox.py pics <slug> -> creative ids of that account that still need a picture
  python3 scripts/task_inbox.py seal   -> checks refresh/raw/*.json, encrypts them into
                                          refresh/inbox/<time>.json, deletes refresh/raw
"""
import datetime as dt
import json
import re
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
IMG = ROOT / "img"
MAX_PICS = 300        # creatives to look up per account per run (the first run backfills older ads)
PIC_TRIES = 3         # stop asking for a creative after this many runs with no usable picture
ID = re.compile(r"^[0-9]{5,25}$")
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


def make_plan(check_key=True):
    """What to pull this run: dates per account, reach windows, breakdown window."""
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
            # ("backfill": N in accounts.json = a new account's first run pulls N days instead)
            since = add(asof, -(int(a.get("backfill") or BACKFILL_DAYS) - 1))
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
    if check_key and not (REF / "inbox_key.pub").exists():
        sys.exit("refresh/inbox_key.pub is missing: run the 'Merge Claude refresh' workflow once first.")
    return {"asof": asof, "reach_windows": reach, "breakdown_window": bk, "metric_order": M, "accounts": accts}


def plan():
    print(json.dumps(make_plan()))


def pics(slug):
    """Creative ids of one account that have no saved picture in img/ yet: the ads in this run's
    refresh/raw/<slug>.json first, then older ads already in data.json (backfill)."""
    a = next((a for a in accounts() if a["slug"] == slug), None)
    if not a:
        sys.exit(f"{slug}: not in accounts.json")
    ids = []
    raw = RAW / f"{slug}.json"
    if raw.exists():
        ids += [v[3] for v in (json.loads(raw.read_text()).get("ads") or {}).values() if len(v) > 3]
    snap_p = ROOT / "data.json"
    if snap_p.exists():
        snap = json.loads(snap_p.read_text())
        if "enc" not in snap:  # an encrypted copy (login on) can't be read here: only this run's ads then
            ad = snap.get(slug + "_ad") or {}
            spend = {}
            for r in ad.get("rows", []):
                spend[r["id"]] = spend.get(r["id"], 0) + (r.get("amount_spent") or 0)
            attrs = ad.get("attrs", {})
            ids += [attrs[i].get("creative_id") for i in sorted(attrs, key=lambda i: -spend.get(i, 0))]  # biggest spend first
    fails = state().get("pic_fail", {})
    out, seen = [], set()
    for cid in ids:
        cid = str(cid or "")
        if not ID.match(cid) or cid in seen or (IMG / f"{cid}.jpg").exists() or fails.get(cid, 0) >= PIC_TRIES:
            continue
        seen.add(cid)
        out.append(cid)
    print(json.dumps({"slug": slug, "id": a["id"], "creative_ids": out[:MAX_PICS]}))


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
        p = d.get("pics")
        if p is not None:
            if not isinstance(p, dict):
                sys.exit(f"{f.name} pics: should be {{creative id: picture link or null}}")
            for cid, url in p.items():
                if not ID.match(str(cid)) or not (url is None or (isinstance(url, str) and url.startswith("https://"))):
                    sys.exit(f"{f.name} pics: bad entry {cid!r}: {url!r:.120}")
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
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "pics" and len(sys.argv) > 2:
        pics(sys.argv[2])
    else:
        {"plan": plan, "seal": seal}.get(cmd, lambda: sys.exit(__doc__))()
