#!/usr/bin/env python3
"""Daily read-only snapshot of Meta Ads numbers for the MARS dashboard (data.json).

Reads ONLY the ad accounts in ALLOWED below (the Per4mance Guru Business Manager
allowlist). If accounts.json lists any other account, the run stops before any call.
Only GET requests are made; nothing in Meta Ads is changed.

Env:
  META_ACCESS_TOKEN   required. A system-user token with ads_read on these accounts.
  META_API_VERSION    optional, default v23.0
  DAYS                optional, days of daily history to keep (default 45)
  BK_DAYS             optional, days for the age / placement / region tables (default 14)
  ONLY                optional, comma-separated account IDs to refresh; others keep their old data
  DASH_USER, DASH_PASSWORD  optional. If DASH_PASSWORD is set, data.json is encrypted (AES-GCM,
                      key from "user:password") and the page shows a login.
"""
import base64
import datetime as dt
import json
import os
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

# Hard allowlist. Owner rule: never read any other ad account.
ALLOWED = {
    "1160642124343881", "1154935821936481", "675477810231935", "1374272159661910",
    "1188994755012558", "551822707438656", "1465377494262817", "966183964841020",
    "431283433341975", "1462276507781219",
    "2003383080602280", "10201164623511130", "349581285788045", "2481299142216539",
    "10158465412440641", "1599852424863966", "574504960814809", "1117155942126321",
    "1144256087593830", "250386897119465", "1151572416206749", "198147135387697",
    "2999205000182683", "1094411512028869", "1470242826914728", "473695534935031",
    "1297856987484951", "855510214019759", "1830924158078124", "915106375841231",
    # Sky Sham + Sky Tours (one client, two accounts shared into Per4mance Guru; owner confirmed 2026-12-16)
    "573233711824133", "1171144215047315",
    # Zayma Ads 01 (shared into the Per4mance Guru Business Manager; owner confirmed 2026-12-23)
    "1807439850365319",
}

ROOT = pathlib.Path(__file__).resolve().parent.parent
IMG = ROOT / "img"
OUT = ROOT / "data.json"
API = "https://graph.facebook.com/" + os.environ.get("META_API_VERSION", "v23.0")
TOKEN = os.environ.get("META_ACCESS_TOKEN", "")
DAYS = int(os.environ.get("DAYS", "45"))
BK_DAYS = int(os.environ.get("BK_DAYS", "14"))
PASSWORD = os.environ.get("DASH_PASSWORD", "")
USER = os.environ.get("DASH_USER", "").strip().lower()
ONLY = set(filter(None, os.environ.get("ONLY", "").replace(" ", "").split(",")))

BASE_FIELDS = "spend,impressions,clicks,inline_link_clicks,actions,action_values,video_p25_watched_actions,video_thruplay_watched_actions"
# MARS field name -> Meta action types (first one present wins)
ACTIONS = {
    "omni_purchase": ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"],
    "omni_landing_page_view": ["omni_landing_page_view", "landing_page_view"],
    "omni_add_to_cart": ["omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"],
    "omni_initiated_checkout": ["omni_initiated_checkout", "initiate_checkout", "offsite_conversion.fb_pixel_initiate_checkout"],
    "lead": ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead"],
    "actions:onsite_conversion.messaging_conversation_started_7d": ["onsite_conversion.messaging_conversation_started_7d"],
}
VALUES = {"omni_purchase_values": ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"]}


def menu(cfg, has, clients=None):
    """The client menu (meta.groups). Accounts with "client": "<key>" in accounts.json are one client with
    several ad accounts: they show as a single entry (key, name from "clients") listing its accounts in "parts"."""
    clients = clients or {}
    groups, combo = {}, {}
    for a in cfg:
        c = a.get("client")
        if c:
            if c not in combo:
                combo[c] = {"key": c, "name": clients.get(c, c), "ok": False, "parts": []}
                groups.setdefault(a["group"], []).append(combo[c])
            combo[c]["parts"].append(a["slug"])
            combo[c]["ok"] = combo[c]["ok"] or has(a["slug"])
        else:
            groups.setdefault(a["group"], []).append({"key": a["slug"], "name": a["name"], "ok": has(a["slug"])})
    return [{"label": g, "accounts": v} for g, v in groups.items()]


def check_allowed(acct_id):
    if acct_id not in ALLOWED:
        sys.exit(f"Refusing account {acct_id}: not on the Per4mance Guru allowlist.")


def _open(url):
    for attempt in range(7):
        try:
            with urllib.request.urlopen(url, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            try:
                code = json.loads(body).get("error", {}).get("code")
            except ValueError:
                code = None
            if e.code in (429, 500, 502, 503, 504) or code in (1, 2, 4, 17, 32, 613, 80000, 80004):
                time.sleep(min(300, 15 * 2 ** attempt))
                continue
            raise RuntimeError(f"Meta API {e.code}: {body[:400]}") from None
        except (urllib.error.URLError, TimeoutError):
            time.sleep(10 * (attempt + 1))
    raise RuntimeError("Meta API kept failing")


def get(path, params):
    """GET only."""
    q = dict(params, access_token=TOKEN)
    return _open(f"{API}/{path}?{urllib.parse.urlencode(q)}")


def get_all(path, params):
    out, page = [], get(path, params)
    while True:
        out.extend(page.get("data", []))
        nxt = page.get("paging", {}).get("next")
        if not nxt:
            return out
        page = _open(nxt)


def _pick(lst, names):
    if not lst:
        return 0.0
    d = {a.get("action_type"): a.get("value") for a in lst}
    for n in names:
        if n in d:
            try:
                return float(d[n])
            except (TypeError, ValueError):
                return 0.0
    return 0.0


def metrics(r):
    """Turn one Meta insights row into MARS's flat number fields."""
    o = {"amount_spent": round(float(r.get("spend") or 0), 2)}
    for src, dst in (("impressions", "impressions"), ("inline_link_clicks", "link_click"), ("clicks", "clicks")):
        if r.get(src) not in (None, ""):
            o[dst] = float(r[src])
    for k, names in ACTIONS.items():
        v = _pick(r.get("actions"), names)
        if v:
            o[k] = v
    for k, names in VALUES.items():
        v = _pick(r.get("action_values"), names)
        if v:
            o[k] = round(v, 2)
    for k in ("video_p25_watched_actions", "video_thruplay_watched_actions"):
        v = _pick(r.get(k), ["video_view"])
        if v:
            o[k] = v
    return o


def insights(acct, since, until, level, extra="", daily=True, breakdowns=None):
    p = {
        "level": level,
        "fields": BASE_FIELDS + ("," + extra if extra else ""),
        "time_range": json.dumps({"since": since, "until": until}),
        "limit": 500,
    }
    if daily:
        p["time_increment"] = 1
    if breakdowns:
        p["breakdowns"] = breakdowns
    return get_all(f"act_{acct}/insights", p)


def budget(v):
    return int(v) / 100 if v not in (None, "", "0") else None  # Meta sends minor units


def thumb(cid, url):
    if not url or not cid:
        return None
    IMG.mkdir(exist_ok=True)
    p = IMG / f"{cid}.jpg"
    if not p.exists():
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                p.write_bytes(r.read())
        except Exception:
            return None
    return {"creative_id": cid, "url": f"img/{p.name}"}


def add(d, n):
    return (dt.date.fromisoformat(d) + dt.timedelta(days=n)).isoformat()


def preset_windows(asof):
    """The date windows the page's presets use (and the window just before each), for reach."""
    last = add(asof, -1)
    wins = [(asof, asof), (last, last), (add(last, -6), last), (add(last, -13), last), (last[:8] + "01", last)]
    out = set()
    for a, b in wins:
        n = (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days + 1
        out.add((a, b))
        out.add((add(a, -n), add(a, -1)))
    return sorted(out)


def snapshot(acct, P, since, asof, bk_since, bk_until):
    check_allowed(acct)
    S = {}
    info = get(f"act_{acct}", {"fields": "name,currency,timezone_name"})

    # campaigns: status, objective, budgets
    camps = {c["id"]: c for c in get_all(f"act_{acct}/campaigns", {
        "fields": "id,name,effective_status,objective,daily_budget,lifetime_budget", "limit": 500})}
    cd_attrs, cd_rows = {}, []
    for r in insights(acct, since, asof, "campaign", "campaign_id,campaign_name,date_start"):
        cid = r["campaign_id"]
        c = camps.get(cid, {})
        cd_attrs[cid] = {"name": r.get("campaign_name") or c.get("name", ""), "effective_status": c.get("effective_status"), "objective": c.get("objective")}
        row = {"date_start": r["date_start"], "id": cid, **metrics(r)}
        if budget(c.get("daily_budget")):
            row["daily_budget"] = budget(c["daily_budget"])
        cd_rows.append(row)
    S[P + "_cd"] = {"attrs": cd_attrs, "rows": cd_rows}
    S[P + "_bc"] = [{"id": c["id"], "name": c.get("name"), "effective_status": c.get("effective_status"),
                     "daily_budget": budget(c.get("daily_budget")), "lifetime_budget": budget(c.get("lifetime_budget"))}
                    for c in camps.values() if c.get("effective_status") == "ACTIVE" and (c.get("daily_budget") or c.get("lifetime_budget"))]
    adsets = get_all(f"act_{acct}/adsets", {"fields": "id,name,campaign{name},effective_status,daily_budget,lifetime_budget",
                                            "effective_status": json.dumps(["ACTIVE"]), "limit": 500})
    S[P + "_ba"] = [{"id": a["id"], "name": a.get("name"), "campaign_name": (a.get("campaign") or {}).get("name"),
                     "effective_status": a.get("effective_status"), "daily_budget": budget(a.get("daily_budget")),
                     "lifetime_budget": budget(a.get("lifetime_budget"))}
                    for a in adsets if a.get("daily_budget") or a.get("lifetime_budget")]

    # ads, per day
    ad_attrs, ad_rows = {}, []
    for r in insights(acct, since, asof, "ad", "ad_id,ad_name,campaign_id,campaign_name,date_start"):
        ad_rows.append({"date_start": r["date_start"], "id": r["ad_id"], **metrics(r)})
        ad_attrs.setdefault(r["ad_id"], {"name": r.get("ad_name", ""), "campaign_name": r.get("campaign_name", ""), "campaign_id": r.get("campaign_id")})
    ad_rows = [r for r in ad_rows if r["amount_spent"] > 0 or len(r) > 3]
    thumbs = []
    ids = list(ad_attrs)
    for i in range(0, len(ids), 50):
        chunk = get("", {"ids": ",".join(ids[i:i + 50]),
                         "fields": "effective_status,created_time,creative{id,image_url,thumbnail_url}"})
        for ad_id, a in chunk.items():
            cr = a.get("creative") or {}
            ad_attrs[ad_id].update({"creative_id": cr.get("id"), "effective_status": a.get("effective_status"), "created_time": a.get("created_time")})
            t = thumb(cr.get("id"), cr.get("image_url") or cr.get("thumbnail_url"))
            if t:
                thumbs.append(t)
    S[P + "_ad"] = {"attrs": ad_attrs, "rows": ad_rows}

    # reach and frequency for the preset windows (cannot be added up day by day)
    reach = {}
    for a, b in preset_windows(asof):
        if a < since:
            continue
        rows = get_all(f"act_{acct}/insights", {"fields": "reach,frequency", "time_range": json.dumps({"since": a, "until": b})})
        if rows and rows[0].get("reach"):
            reach[f"{a}|{b}"] = [int(rows[0]["reach"]), round(float(rows[0].get("frequency") or 0), 6)]
    S[P + "_reach"] = reach

    # age & gender, placements, regions over a fixed window
    bk = {}
    for key, br, keep in (("_ag", "age,gender", ("age", "gender")),
                          ("_place", "publisher_platform,platform_position", ("publisher_platform", "platform_position")),
                          ("_geo", "region", ("region",))):
        rows = insights(acct, bk_since, bk_until, "account", daily=False, breakdowns=br)
        bk[P + key] = [{**{k: r.get(k) for k in keep}, **metrics(r)} for r in rows if float(r.get("spend") or 0) > 0]

    return S, bk, thumbs, info.get("currency"), info.get("name")


def _key(salt):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
    return PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=250000).derive(f"{USER}:{PASSWORD}".encode())


def decrypt(box):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    d = base64.b64decode
    return json.loads(AESGCM(_key(d(box["salt"]))).decrypt(d(box["iv"]), d(box["ct"]), None))


def encrypt(obj):
    raw = json.dumps(obj, separators=(",", ":"))
    if not PASSWORD:
        return raw
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    salt, iv = os.urandom(16), os.urandom(12)
    key = _key(salt)
    b = lambda x: base64.b64encode(x).decode()
    return json.dumps({"enc": 1, "salt": b(salt), "iv": b(iv), "ct": b(AESGCM(key).encrypt(iv, raw.encode(), None))})


def main():
    if not TOKEN:
        sys.exit("META_ACCESS_TOKEN is not set.")
    if not (USER and PASSWORD) and os.environ.get("ALLOW_PUBLIC") != "1":
        sys.exit("DASH_USER and DASH_PASSWORD secrets are not set, so the numbers would be saved unencrypted. Add them (or set ALLOW_PUBLIC=1 to publish without a login).")
    full = json.loads((ROOT / "accounts.json").read_text())
    cfg = full["accounts"]
    for a in cfg:
        check_allowed(a["id"])  # stop before any call if the list was edited
        if not re.fullmatch(r"[a-z0-9]+", a.get("slug", "")):
            sys.exit(f"Bad slug for {a['name']}: use lowercase letters and digits only.")
    for a in ONLY:
        check_allowed(a)

    now = dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30)))  # India time
    asof = now.date().isoformat()
    since = add(asof, -(DAYS - 1))
    bk_until = add(asof, -1)
    bk_since = add(bk_until, -(BK_DAYS - 1))

    old = {}
    if ONLY and OUT.exists():
        try:
            old = json.loads(OUT.read_text())
            if "enc" in old:
                old = decrypt(old) if PASSWORD else {}
        except Exception:
            old = {}

    snap = {"meta": {"since": since, "asof": asof, "generated": now.isoformat(timespec="seconds"), "cur": {}, "groups": []},
            "bk": {}, "bk_range": f"{bk_since}|{bk_until}", "thumbs": [], "pdf": {}, "nopic": []}
    groups, thumbs = {}, {}
    for t in old.get("thumbs", []):
        thumbs[t["creative_id"]] = t
    for a in cfg:
        P = a["slug"]
        entry = {"key": P, "name": a["name"], "ok": True}
        if ONLY and a["id"] not in ONLY:
            for k, v in old.items():
                if k.startswith(P + "_"):
                    snap[k] = v
            for k, v in old.get("bk", {}).items():
                if k.startswith(P + "_"):
                    snap["bk"][k] = v
            if P in old.get("meta", {}).get("cur", {}):
                snap["meta"]["cur"][P] = old["meta"]["cur"][P]
            entry["ok"] = P + "_cd" in snap
        else:
            print(f"{a['name']} ({a['id']})", flush=True)
            try:
                S, bk, th, cur, _ = snapshot(a["id"], P, since, asof, bk_since, bk_until)
                snap.update(S)
                snap["bk"].update(bk)
                snap["meta"]["cur"][P] = cur
                for t in th:
                    thumbs[t["creative_id"]] = t
            except Exception as e:  # one bad account should not stop the rest
                print(f"  failed: {e}", file=sys.stderr, flush=True)
                entry["ok"] = False
        groups.setdefault(a["group"], []).append(entry)
    snap["thumbs"] = sorted(thumbs.values(), key=lambda t: t["creative_id"])
    snap["meta"]["groups"] = menu(cfg, lambda slug: slug + "_cd" in snap, full.get("clients"))
    OUT.write_text(encrypt(snap))
    ok = sum(e["ok"] for v in groups.values() for e in v)
    print(f"Saved {ok} of {len(cfg)} accounts to data.json")
    if not ok:
        sys.exit("No account could be read. Check the token and its access.")


if __name__ == "__main__":
    main()
