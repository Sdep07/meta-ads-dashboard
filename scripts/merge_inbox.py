#!/usr/bin/env python3
"""Runs in the GitHub Action. Opens the sealed files the Claude task pushed to the data-inbox
branch, merges them into data.json (encrypted with the dashboard login unless PUBLIC_DATA=1), and
publishes the inbox public key + refresh/STATE.json.

Env: DASH_USER, DASH_PASSWORD (required), INBOX_DIR (folder with the sealed files, optional),
     DAYS (history kept, default 45)
"""
import datetime as dt
import json
import os
import io
import pathlib
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fetch_meta as fm  # noqa: E402  encrypt/decrypt + ALLOWED
import inbox_crypto  # noqa: E402
from task_inbox import ID, IMG, M, PIC_TRIES, add, ist_now  # noqa: E402

ROOT = fm.ROOT
REF = ROOT / "refresh"
DAYS = int(os.environ.get("DAYS", "45"))
# PUBLIC_DATA=1: save data.json unencrypted (no login page). The owner chose this on 2026-12-12.
# DASH_USER / DASH_PASSWORD are still needed: they derive the key that opens Claude's sealed files.
PUBLIC = os.environ.get("PUBLIC_DATA") == "1"


# ---------- creative pictures ----------
# Meta's picture links expire after a few days, so each picture is downloaded once, shrunk and kept
# in img/<creative id>.jpg (served by GitHub Pages next to the dashboard). Pictures of ads that left
# the kept history are deleted again.
PIC_SHORT, PIC_LONG, PIC_MAX_BYTES = 480, 960, 20 * 1024 * 1024


def _pic_host_ok(url):
    try:
        u = urllib.parse.urlparse(url)
    except ValueError:
        return False
    h = (u.hostname or "").lower()
    return u.scheme == "https" and (h.endswith(".fbcdn.net") or h == "fbcdn.net")


def _download_pic(cid, url):
    from PIL import Image  # installed by the workflow
    if not _pic_host_ok(url):
        return False
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (dashboard thumbnail fetch)"})
        with urllib.request.urlopen(req, timeout=40) as r:
            data = r.read(PIC_MAX_BYTES + 1)
        if len(data) > PIC_MAX_BYTES:
            return False
        im = Image.open(io.BytesIO(data))
        im.load()
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA")
            bg = Image.new("RGB", im.size, (255, 255, 255))
            bg.paste(im, mask=im.split()[-1])
            im = bg
        else:
            im = im.convert("RGB")
        w, h = im.size
        k = min(1.0, PIC_SHORT / min(w, h), PIC_LONG / max(w, h))
        if k < 1:
            im = im.resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
        IMG.mkdir(exist_ok=True)
        tmp = IMG / f".{cid}.tmp"
        im.save(tmp, "JPEG", quality=80, optimize=True, progressive=True)
        tmp.replace(IMG / f"{cid}.jpg")
        return True
    except Exception as e:  # expired link, not an image, network: try again next run with a fresh link
        print(f"picture {cid}: {type(e).__name__}")
        return False


def fetch_pics(pics, st):
    """pics: {creative id: link or None}. Saves the new ones; counts failures in STATE pic_fail."""
    fails = st.setdefault("pic_fail", {})
    todo = {c: u for c, u in pics.items() if ID.match(c) and not (IMG / f"{c}.jpg").exists()}
    got = {}
    want = {c: u for c, u in todo.items() if u}
    if want:
        with ThreadPoolExecutor(8) as ex:
            for c, ok in zip(want, ex.map(lambda kv: _download_pic(*kv), want.items())):
                got[c] = ok
    for c in todo:
        if got.get(c):
            fails.pop(c, None)
        else:
            fails[c] = min(PIC_TRIES, fails.get(c, 0) + 1)
    n = sum(got.values())
    if todo:
        print(f"Pictures: saved {n} new, {len(todo) - n} without a usable picture this run")


def sync_thumbs(snap, st):
    """thumbs = every creative still in the history that has a saved picture; delete the rest."""
    used = set()
    for k, v in snap.items():
        if k.endswith("_ad") and isinstance(v, dict):
            used.update(str(a.get("creative_id")) for a in v.get("attrs", {}).values() if a.get("creative_id"))
    if IMG.is_dir():
        for f in IMG.glob("*.jpg"):
            if re.fullmatch(r"[0-9]{5,25}", f.stem) and f.stem not in used:
                f.unlink()
    snap["thumbs"] = [{"creative_id": c, "url": f"img/{c}.jpg"} for c in sorted(used) if (IMG / f"{c}.jpg").exists()]
    st["pic_fail"] = {c: n for c, n in st.get("pic_fail", {}).items() if c in used}


def save(snap):
    fm.OUT.write_text(json.dumps(snap, separators=(",", ":")) if PUBLIC else fm.encrypt(snap))


def metrics(vals):
    o = {}
    for k, v in zip(M, vals):
        v = float(v or 0)
        if k == "amount_spent":
            o[k] = round(v, 2)
        elif v:
            o[k] = round(v, 2) if k.endswith("_values") else v
    return o


def money(v):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v or None


def merge_account(snap, d):
    P = d["slug"]
    days = set(d["days"])
    camps = d.get("camps", {})
    cd = snap.setdefault(P + "_cd", {"attrs": {}, "rows": []})
    for cid, (name, status, objective, *_b) in camps.items():
        cd["attrs"][cid] = {"name": name, "effective_status": status, "objective": objective}
    rows = [r for r in cd["rows"] if r["date_start"] not in days]
    # Meta "results" per campaign-day (accounts with results: true): [date, cid, ind, n, value ind, value]
    res = {(r[0], r[1]): r for r in d.get("r", [])}
    # CRM stages sent back to Meta as custom conversions: [date, cid, stage, count]
    cv = {}
    for date, cid, stage, n in d.get("cv", []):
        if n:
            cv.setdefault((date, cid), {})[stage] = n
    for date, cid, *vals in d.get("c", []):
        row = {"date_start": date, "id": cid, **metrics(vals)}
        x = res.get((date, cid))
        if x and x[2]:
            row["results"] = [x[2], x[3]]
            if x[4]:
                row["result_values"] = [x[4], x[5]]
        if "cv" in d:
            row["cv"] = cv.get((date, cid), {})
        b = camps.get(cid, [None] * 5)
        if money(b[3]):
            row["daily_budget"] = money(b[3])
        rows.append(row)
    cd["rows"] = rows
    snap[P + "_bc"] = [{"id": cid, "name": c[0], "effective_status": c[1], "daily_budget": money(c[3]), "lifetime_budget": money(c[4])}
                       for cid, c in camps.items() if c[1] == "ACTIVE" and (money(c[3]) or money(c[4]))]
    if "adsets" in d:
        snap[P + "_ba"] = [{"id": a[0], "name": a[1], "campaign_name": a[2], "effective_status": a[3],
                            "daily_budget": money(a[4]), "lifetime_budget": money(a[5])}
                           for a in d["adsets"] if money(a[4]) or money(a[5])]
    ad = snap.setdefault(P + "_ad", {"attrs": {}, "rows": []})
    for aid, (name, cid, cname, crid, status, created) in d.get("ads", {}).items():
        ad["attrs"][aid] = {**ad["attrs"].get(aid, {}), "name": name, "campaign_id": cid, "campaign_name": cname,
                            "creative_id": crid, "effective_status": status, "created_time": created}
    rows = [r for r in ad["rows"] if r["date_start"] not in days]
    ares = {(r[0], r[1]): r for r in d.get("ar", [])}  # per-ad results (token refresh, results accounts)
    for date, aid, *vals in d.get("a", []):
        row = {"date_start": date, "id": aid, **metrics(vals)}
        x = ares.get((date, aid))
        if x and x[2]:
            row["results"] = [x[2], x[3]]
            if x[4]:
                row["result_values"] = [x[4], x[5]]
        rows.append(row)
    ad["rows"] = rows
    reach = snap.setdefault(P + "_reach", {})
    for k, v in (d.get("reach") or {}).items():
        if v and v[0]:
            reach[k] = [int(v[0]), round(float(v[1] or 0), 6)]
    bk = d.get("bk") or {}
    for key, lead, names in (("ag", 2, ("age", "gender")), ("place", 2, ("publisher_platform", "platform_position")), ("geo", 1, ("region",))):
        if key in bk:
            snap["bk"][f"{P}_{key}"] = [{**dict(zip(names, r[:lead])), **metrics(r[lead:])} for r in bk[key] if float(r[lead] or 0) > 0]
    if d.get("currency"):
        snap["meta"]["cur"][P] = d["currency"]


def trim(snap, since):
    for k, v in snap.items():
        if isinstance(v, dict) and "rows" in v:
            v["rows"] = [r for r in v["rows"] if r["date_start"] >= since]
            used = {r["id"] for r in v["rows"]}
            v["attrs"] = {i: a for i, a in v["attrs"].items() if i in used}
        elif k.endswith("_reach") and isinstance(v, dict):
            for w in [w for w in v if w.split("|")[0] < since]:
                del v[w]


def main():
    if not (fm.USER and fm.PASSWORD):
        sys.exit("DASH_USER and DASH_PASSWORD secrets are needed.")
    priv = inbox_crypto.private_key(fm.USER, fm.PASSWORD)
    pub = inbox_crypto.public_b64(priv)
    kid = inbox_crypto.key_id(pub)
    REF.mkdir(exist_ok=True)
    (REF / "inbox_key.pub").write_text(pub + "\n")
    st_path = REF / "STATE.json"
    st = json.loads(st_path.read_text()) if st_path.exists() else {}

    inbox = pathlib.Path(os.environ.get("INBOX_DIR", "")) if os.environ.get("INBOX_DIR") else None
    files = sorted(f for f in inbox.glob("*.json") if f.name > st.get("last_inbox", "")) if inbox and inbox.is_dir() else []
    if not files:
        st["kid"] = kid
        st_path.write_text(json.dumps(st, indent=1, sort_keys=True) + "\n")
        if fm.OUT.exists():
            cur = json.loads(fm.OUT.read_text())
            if PUBLIC == ("enc" in cur):  # stored the other way: convert it
                save(fm.decrypt(cur) if "enc" in cur else cur)
                print("No new inbox files. Re-saved data.json " + ("unencrypted." if PUBLIC else "encrypted."))
                return
        print("No new inbox files. Published the inbox key only.")
        return

    cfg = json.loads((ROOT / "accounts.json").read_text())["accounts"]
    slugs = {a["slug"]: a for a in cfg}
    snap = open_snap()
    hist = st.get("history", {})
    pics = {}
    for f in files:
        box = json.loads(f.read_text())
        if box.get("kid") != kid:
            print(f"{f.name}: sealed with an old key (password changed?). Skipped.")
            st["last_inbox"] = f.name
            continue
        bundle = inbox_crypto.open_box(box, priv)
        for d in bundle["accounts"]:
            apply_account(snap, st, hist, pics, d, slugs, f.name)
        st["reach_asof"] = bundle["asof"]
        st["last_inbox"] = f.name
        print(f"Merged {f.name}: {len(bundle['accounts'])} accounts")
    st["kid"] = kid
    finish(snap, st, hist, pics, cfg)


def open_snap():
    """The saved data.json (opened if encrypted), or an empty one."""
    snap = {}
    if fm.OUT.exists():
        try:
            old = json.loads(fm.OUT.read_text())
            snap = fm.decrypt(old) if "enc" in old else old
        except Exception as e:
            print(f"Could not open the old data.json ({e}); starting fresh.")
    if "meta" not in snap:
        snap = {"meta": {"cur": {}, "groups": []}, "bk": {}, "bk_range": "", "thumbs": [], "pdf": {}, "nopic": []}
    snap.setdefault("bk", {})
    snap["meta"].setdefault("cur", {})
    return snap


def apply_account(snap, st, hist, pics, d, slugs, where=""):
    """Merge one account's raw file (format in refresh/TASK.md) into the snapshot. Allowlist-checked."""
    a = slugs.get(d.get("slug"))
    if not a or a["id"] != str(d.get("id")) or a["id"] not in fm.ALLOWED:
        print(f"{where}: skipped account {d.get('id')} (not on the allowlist)")
        return False
    merge_account(snap, d)
    pics.update({str(c): u for c, u in (d.get("pics") or {}).items()})
    if "r" in d and "cv" in d and d["slug"] not in st.setdefault("results_ok", []):
        st["results_ok"].append(d["slug"])
    hist[d["slug"]] = max([hist.get(d["slug"], "")] + d["days"])
    if d.get("bk_range"):
        st["bk_range"] = snap["bk_range"] = d["bk_range"]
    return True


def drop_removed(snap, st, hist, cfg):
    """Delete the saved numbers of accounts that are no longer in accounts.json (their pictures go in sync_thumbs)."""
    keep = {a["slug"] for a in cfg}

    def gone(key, kinds):  # slugs have no "_", so "<slug>_<kind>" splits safely
        slug, _, kind = key.rpartition("_")
        return kind in kinds and slug not in keep

    for k in [k for k in snap if gone(k, ("cd", "bc", "ba", "ad", "reach"))]:
        del snap[k]
    for k in [k for k in snap["bk"] if gone(k, ("ag", "place", "geo"))]:
        del snap["bk"][k]
    for d in (snap["meta"]["cur"], hist):
        for k in [k for k in d if k not in keep]:
            del d[k]
    for k in ("results_ok", "ad_results_ok"):
        if k in st:
            st[k] = [s for s in st[k] if s in keep]


def finish(snap, st, hist, pics, cfg):
    """Drop removed accounts, trim old days, save new pictures, rebuild the account menu, save data.json and STATE.json."""
    now = ist_now()
    asof = now.date().isoformat()
    since = add(asof, -(DAYS - 1))
    drop_removed(snap, st, hist, cfg)
    trim(snap, since)
    fetch_pics(pics, st)
    sync_thumbs(snap, st)
    snap["meta"].update({"since": since, "asof": asof, "generated": now.isoformat(timespec="seconds")})
    clients = json.loads((ROOT / "accounts.json").read_text()).get("clients")
    snap["meta"]["groups"] = fm.menu(cfg, lambda slug: slug + "_cd" in snap, clients)
    save(snap)
    st.update({"asof": asof, "generated": snap["meta"]["generated"], "history": hist})
    (REF / "STATE.json").write_text(json.dumps(st, indent=1, sort_keys=True) + "\n")
    ok = sum(a["slug"] + "_cd" in snap for a in cfg)
    print(f"Saved data.json ({ok} of {len(cfg)} accounts have numbers)")


if __name__ == "__main__":
    main()
