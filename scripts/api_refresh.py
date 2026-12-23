#!/usr/bin/env python3
"""Daily refresh straight from the Meta Graph API, run by GitHub Actions (.github/workflows/refresh.yml).
Uses no Claude credits. Produces the same per-account data as the Claude task (refresh/TASK.md) and
merges it with the same code (scripts/merge_inbox.py), so data.json keeps its exact format.

Rules:
  * Only accounts in accounts.json that are ALSO on the hard allowlist (fetch_meta.ALLOWED). Any other
    account stops the run before a single call. A new account in both lists is picked up automatically.
  * GET requests only. Nothing in Meta Ads is changed.
  * Pictures: the top PIC_TOP ads by spend per account (last 7 days and the whole kept history) plus
    new ads made in the last 7 days, and only ones not already saved in img/. Saved pictures are reused, so most days fetch none.

Env:
  META_ACCESS_TOKEN   required (system-user token with ads_read on the accounts)
  META_API_VERSION    optional, default v26.0
  ONLY                optional, comma-separated account IDs to refresh this run
  PIC_TOP             optional, default 20
  FROM_DATE           optional, YYYY-MM-DD: also re-pull every day from this date
  PUBLIC_DATA         "1" = save data.json unencrypted (the current setting); otherwise DASH_USER /
                      DASH_PASSWORD encrypt it
"""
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

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fetch_meta as fm  # noqa: E402  ALLOWED, metrics() mapping
import merge_inbox as mi  # noqa: E402
from task_inbox import BK_DAYS, ID, IMG, M, PIC_TRIES, add, make_plan, state  # noqa: E402

ROOT = fm.ROOT
API = "https://graph.facebook.com/" + os.environ.get("META_API_VERSION", "v26.0")
TOKEN = os.environ.get("META_ACCESS_TOKEN", "").strip()
ONLY = set(filter(None, os.environ.get("ONLY", "").replace(" ", "").split(",")))
PIC_TOP = int(os.environ.get("PIC_TOP", "20"))
PIC_NEW = int(os.environ.get("PIC_NEW", "100"))  # new ads (made in the last 7 days) per account
# Currencies Meta stores without cents (budgets come back in these units as is). Everything else: /100.
NO_CENTS = {"CLP", "COP", "CRC", "HUF", "ISK", "IDR", "JPY", "KRW", "PYG", "TWD", "VND"}
BASE = fm.BASE_FIELDS


def check(acct):
    if str(acct) not in fm.ALLOWED:
        sys.exit(f"Refusing account {acct}: not on the Per4mance Guru allowlist.")


def _open(url):
    last = "rate limit / server errors"
    for attempt in range(6):
        try:
            with urllib.request.urlopen(url, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            try:
                err = json.loads(body).get("error", {})
            except ValueError:
                err = {}
            if e.code in (429, 500, 502, 503, 504) or err.get("code") in (1, 2, 4, 17, 32, 613, 80000, 80004):
                last = f"{e.code} code={err.get('code')} {err.get('message', '')[:120]}"
                time.sleep(min(240, 15 * 2 ** attempt))
                continue
            raise RuntimeError(f"Meta API {e.code}: {err.get('message') or body[:300]}") from None
        except (urllib.error.URLError, TimeoutError) as e:
            last = e
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"Meta API kept failing ({url.split('?')[0].rsplit('/', 1)[-1]}): {last}")


def get(path, params):
    q = {k: (json.dumps(v) if isinstance(v, (list, dict)) else v) for k, v in params.items()}
    q["access_token"] = TOKEN
    return _open(f"{API}/{path}?{urllib.parse.urlencode(q)}")


def get_all(path, params):
    out, page = [], get(path, params)
    while True:
        out.extend(page.get("data", []))
        nxt = page.get("paging", {}).get("next")
        if not nxt:
            return out
        page = _open(nxt)


def in_account(acct, edge, ids, fields):
    """Look up campaigns or ads of one account by id ("ids=" lookups are gone from the API since v26)."""
    check(acct)
    out, ids = {}, [str(i) for i in dict.fromkeys(ids) if i and ID.match(str(i))]
    for i in range(0, len(ids), 100):
        for x in get_all(f"act_{acct}/{edge}", {"fields": "id," + fields, "limit": 500,
                                                 "filtering": [{"field": "id", "operator": "IN", "value": ids[i:i + 100]}]}):
            out[x["id"]] = x
    return out


def one_by_one(ids, fields, extra=None):
    """Single-object lookups (creatives, videos). Used only for the few new pictures per run."""
    out = {}
    for i in dict.fromkeys(ids):
        if i and ID.match(str(i)):
            try:
                out[str(i)] = get(str(i), dict(extra or {}, fields=fields))
            except RuntimeError as e:
                print(f"  {i}: {e}")
    return out


def nums(r):
    """One Meta insights row -> the 13 numbers in M order (same names the dashboard uses)."""
    o = fm.metrics(r)
    return [o.get(k) for k in M]


def insights(acct, level, fields, since=None, until=None, daily=True, **extra):
    """Daily pulls over long ranges are split into chunks (ads: 3 days, else 7) so Meta doesn't time out."""
    if since and daily and since < until:
        step = 3 if level == "ad" else 7
        out, a = [], since
        while a <= until:
            b = min(until, add(a, step - 1))
            out += _insights(acct, level, fields, a, b, daily, **extra)
            a = add(b, 1)
        return out
    return _insights(acct, level, fields, since, until, daily, **extra)


def _insights(acct, level, fields, since, until, daily, **extra):
    p = {"level": level, "fields": fields, "limit": 200 if level == "ad" else 500, **extra}
    if since:
        p["time_range"] = {"since": since, "until": until}
    if daily:
        p["time_increment"] = 1
    return get_all(f"act_{acct}/insights", p)


def _first_num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def results_row(r):
    """Meta's 'results' on a campaign row -> (indicator, number, value indicator, value)."""
    res = r.get("results")
    if isinstance(res, list):
        res = res[0] if res else None
    if not isinstance(res, dict) or not res.get("indicator"):
        return None, None, None, None
    ind = res["indicator"]
    vals = res.get("values") or []
    n = _first_num(vals[0].get("value")) if vals and isinstance(vals[0], dict) else None
    vind, val = None, None
    kind, _, atype = ind.partition(":")
    src = {"conversions": "conversion_values", "actions": "action_values"}.get(kind)
    if src:
        vind = f"{src}:{atype}"
        val = next((_first_num(x.get("value")) for x in (r.get(src) or []) if x.get("action_type") == atype), None)
    return ind, n, vind, val


def cv_rows(date, cid, r):
    out = []
    for x in r.get("conversions") or []:
        t = x.get("action_type") or ""
        if t.startswith("offsite_conversion.fb_pixel_custom."):
            n = _first_num(x.get("value"))
            if n:
                out.append([date, cid, t.split("offsite_conversion.fb_pixel_custom.", 1)[1], n])
    return out


def first_plan(plan):
    """A new account's first pull gets every reach window and the age / placement / region tables, even when
    today's refresh already ran for the other accounts (same windows as theirs)."""
    asof, y = plan["asof"], add(plan["asof"], -1)
    return dict(plan, reach_windows=[[asof, asof], [y, y], [add(y, -6), y], [add(y, -13), y], [y[:8] + "01", y]],
                breakdown_window=[add(y, -(BK_DAYS - 1)), y])


def pull(a, plan):
    """One account -> the raw dict described in refresh/TASK.md."""
    acct, since, until = a["id"], a["since"], a["until"]
    check(acct)
    days, d = [], since
    while d <= until:
        days.append(d)
        d = add(d, 1)
    out = {"slug": a["slug"], "id": acct, "days": days}
    info = get(f"act_{acct}", {"fields": "currency"})
    cur = info.get("currency")
    div = 1 if cur in NO_CENTS else 100

    def money(v):
        return None if v in (None, "", "0") else int(v) / div

    # 1. campaigns per day (+ results for accounts that need them)
    extra = ",results,conversions,conversion_values" if a.get("results") else ""
    crows = insights(acct, "campaign", BASE + ",campaign_id,date_start" + extra, since, until)
    camp_info = in_account(acct, "campaigns", {r["campaign_id"] for r in crows}, "name,effective_status,objective,daily_budget,lifetime_budget")
    out["camps"] = {cid: [c.get("name", ""), c.get("effective_status"), c.get("objective"),
                          money(c.get("daily_budget")), money(c.get("lifetime_budget"))] for cid, c in camp_info.items()}
    out["c"] = [[r["date_start"], r["campaign_id"], *nums(r)] for r in crows]
    if a.get("results"):
        out["r"], out["cv"] = [], []
        for r in crows:
            out["r"].append([r["date_start"], r["campaign_id"], *results_row(r)])
            out["cv"] += cv_rows(r["date_start"], r["campaign_id"], r)

    # 2. ads per day (only ads with spend)
    arows = insights(acct, "ad", BASE + ",ad_id,ad_name,campaign_id,campaign_name,date_start" + extra, since, until,
                     filtering=[{"field": "spend", "operator": "GREATER_THAN", "value": 0}])
    ad_info = in_account(acct, "ads", {r["ad_id"] for r in arows}, "effective_status,created_time,creative{id}")
    ads = {}
    for r in arows:
        i = ad_info.get(r["ad_id"], {})
        ads[r["ad_id"]] = [r.get("ad_name", ""), r.get("campaign_id"), r.get("campaign_name", ""),
                           (i.get("creative") or {}).get("id"), i.get("effective_status"), i.get("created_time")]
    out["ads"] = ads
    out["a"] = [[r["date_start"], r["ad_id"], *nums(r)] for r in arows]
    if a.get("results"):  # per-ad results, for the split view's Creative winners cards (orders, AI analyses)
        out["ar"] = [[r["date_start"], r["ad_id"], *results_row(r)] for r in arows]

    # 3. active ad set budgets
    sets = get_all(f"act_{acct}/adsets", {"fields": "id,name,campaign{name},effective_status,daily_budget,lifetime_budget",
                                         "effective_status": ["ACTIVE"], "limit": 500})
    out["adsets"] = [[s["id"], s.get("name", ""), (s.get("campaign") or {}).get("name", ""), s.get("effective_status"),
                      money(s.get("daily_budget")), money(s.get("lifetime_budget"))] for s in sets]

    # 4. reach and frequency per window (can't be added up day by day)
    out["reach"] = {}
    for w0, w1 in {tuple(w) for w in plan["reach_windows"]}:
        rows = insights(acct, "account", "reach,frequency", w0, w1, daily=False)
        if rows and rows[0].get("reach"):
            out["reach"][f"{w0}|{w1}"] = [int(rows[0]["reach"]), _first_num(rows[0].get("frequency")) or 0]

    # 5. age / placement / region tables, when due
    if plan["breakdown_window"]:
        b0, b1 = plan["breakdown_window"]
        out["bk_range"] = f"{b0}|{b1}"
        out["bk"] = {}
        for key, br, keep in (("ag", ["age", "gender"], ("age", "gender")),
                              ("place", ["publisher_platform", "platform_position"], ("publisher_platform", "platform_position")),
                              ("geo", ["region"], ("region",))):
            rows = insights(acct, "account", BASE, b0, b1, daily=False, breakdowns=br)
            out["bk"][key] = [[r.get(k) for k in keep] + nums(r) for r in rows]
    if cur and (out["c"] or out["a"]):
        out["currency"] = cur
    return out


def top_creatives(snap, d):
    """Creative ids for one account: the top PIC_TOP ads by spend (last 7 days, and whole kept history),
    plus every new ad (made in the last 7 days, up to PIC_NEW) that spent in this run."""
    slug = d["slug"]
    attrs = dict((snap.get(slug + "_ad") or {}).get("attrs", {}))
    rows = list((snap.get(slug + "_ad") or {}).get("rows", []))
    days = set(d["days"])
    rows = [r for r in rows if r["date_start"] not in days]
    rows += [{"date_start": r[0], "id": r[1], "amount_spent": r[2] or 0} for r in d["a"]]
    new = []  # ads made in the last 7 days that spent in this run: always get a picture (new creatives)
    week = add(d["days"][-1], -7)
    for aid, v in d["ads"].items():
        attrs[aid] = {"creative_id": v[3]}
        if (v[5] or "")[:10] >= week:
            new.append(aid)
    last7 = add(d["days"][-1], -6)
    tot, recent = {}, {}
    for r in rows:
        s = r.get("amount_spent") or 0
        tot[r["id"]] = tot.get(r["id"], 0) + s
        if r["date_start"] >= last7:
            recent[r["id"]] = recent.get(r["id"], 0) + s
    pick = (sorted(recent, key=lambda i: -recent[i])[:PIC_TOP] + sorted(tot, key=lambda i: -tot[i])[:PIC_TOP]
            + sorted(new, key=lambda i: -recent.get(i, 0))[:PIC_NEW])
    return [str(attrs[i]["creative_id"]) for i in dict.fromkeys(pick) if (attrs.get(i) or {}).get("creative_id")]


def find_pics(acct, cids):
    """{creative id: picture link or None}, same order of preference as the Claude task."""
    check(acct)
    cr = one_by_one(cids, "id,image_url,thumbnail_url,video_id,object_story_spec",
                {"thumbnail_width": 480, "thumbnail_height": 480})
    pics, hashes, vids = {}, {}, {}
    for cid in cids:
        c = cr.get(cid) or {}
        if c.get("image_url"):
            pics[cid] = c["image_url"]
            continue
        s = c.get("object_story_spec") or {}
        ld = s.get("link_data") or {}
        h = ((s.get("video_data") or {}).get("image_hash") or ld.get("image_hash")
             or ((ld.get("child_attachments") or [{}])[0] or {}).get("image_hash") or (s.get("photo_data") or {}).get("image_hash"))
        if h:
            hashes[cid] = h
        if c.get("video_id"):
            vids[cid] = c["video_id"]
    if hashes:
        found = {x.get("hash"): x.get("url") for x in get_all(f"act_{acct}/adimages", {"hashes": sorted(set(hashes.values())), "fields": "hash,url"})}
        for cid, h in hashes.items():
            if found.get(h):
                pics[cid] = found[h]
    left = {cid: v for cid, v in vids.items() if cid not in pics}
    if left:
        vinfo = one_by_one(left.values(), "picture")
        for cid, v in left.items():
            if (vinfo.get(v) or {}).get("picture"):
                pics[cid] = vinfo[v]["picture"]
    for cid in cids:
        if cid not in pics:
            pics[cid] = (cr.get(cid) or {}).get("thumbnail_url")
    return pics


def linked_pics(snap, pics):
    """Picture links added by hand in refresh/pics.json ({creative id: link}), for ads in accounts the token
    can't read. Only ads that are in the history and have no saved picture and no link from Meta this run.
    Links expire after some days; the saved picture stays, so old lines can be removed."""
    f = ROOT / "refresh" / "pics.json"
    links = json.loads(f.read_text()) if f.exists() else {}
    used = {str(a.get("creative_id")) for k, v in snap.items() if k.endswith("_ad") and isinstance(v, dict)
            for a in v.get("attrs", {}).values()}
    return {c: u for c, u in links.items() if c in used and not pics.get(c) and not (IMG / f"{c}.jpg").exists()}


def main():
    if not TOKEN:
        sys.exit("META_ACCESS_TOKEN is not set.")
    if os.environ.get("PUBLIC_DATA") != "1" and not (fm.USER and fm.PASSWORD):
        sys.exit("Set PUBLIC_DATA=1, or the DASH_USER / DASH_PASSWORD secrets to encrypt data.json.")
    cfg = json.loads((ROOT / "accounts.json").read_text())["accounts"]
    for a in cfg:
        check(a["id"])  # stop before any call if the list was edited
        if not re.fullmatch(r"[a-z0-9]+", a.get("slug", "")):
            sys.exit(f"Bad slug for {a['name']}: use lowercase letters and digits only.")
    for x in ONLY:
        check(x)
    plan = make_plan(check_key=False)
    if os.environ.get("FROM_DATE"):  # re-pull from this date (test runs, or to repair a few days)
        for a in plan["accounts"]:
            a["since"] = min(a["since"], os.environ["FROM_DATE"])
    slugs = {a["slug"]: a for a in cfg}
    st = state()
    # accounts with results: the first run that saves per-ad results re-pulls the whole kept history once
    for a in plan["accounts"]:
        if a.get("results") and a["slug"] not in st.get("ad_results_ok", []):
            a["since"] = min(a["since"], add(plan["asof"], -(mi.DAYS - 1)))
    hist = st.get("history", {})
    snap = mi.open_snap()
    fails = st.get("pic_fail", {})
    pics, ok, bad = {}, 0, []
    for a in plan["accounts"]:
        if ONLY and a["id"] not in ONLY:
            continue
        t0 = time.time()
        try:
            d = pull(a, plan if a["slug"] in hist else first_plan(plan))
        except Exception as e:  # one bad account should not stop the rest; its old numbers stay
            print(f"::warning title=refresh::{a['name']} ({a['id']}) skipped, old numbers kept: {e}", flush=True)
            bad.append(a["name"])
            continue
        want = [c for c in top_creatives(snap, d)
                if ID.match(c) and not (IMG / f"{c}.jpg").exists() and fails.get(c, 0) < PIC_TRIES]
        if want:
            try:
                d["pics"] = find_pics(a["id"], want)
            except Exception as e:
                print(f"  pictures failed: {e}")
        if mi.apply_account(snap, st, hist, pics, d, slugs, "api") and "ar" in d and d["slug"] not in st.setdefault("ad_results_ok", []):
            st["ad_results_ok"].append(d["slug"])
        ok += 1
        print(f"{a['name']}: {len(d['c'])} campaign rows, {len(d['a'])} ad rows, {len(want)} new pictures to fetch "
              f"({time.time() - t0:.0f}s)", flush=True)
    if not ok:
        sys.exit("No account could be read. Check the token and its access.")
    if not ONLY:
        st["reach_asof"] = plan["asof"]
    pics.update(linked_pics(snap, pics))
    mi.finish(snap, st, hist, pics, cfg)
    if bad:
        print(f"Skipped (old numbers kept): {', '.join(bad)}")


if __name__ == "__main__":
    main()
