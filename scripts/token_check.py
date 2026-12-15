#!/usr/bin/env python3
"""Read-only check of the Meta token secret (run by .github/workflows/token-check.yml).
Prints results as GitHub annotations. Never prints a secret value."""
import json
import os
import pathlib
import sys
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fetch_meta import ALLOWED  # noqa: E402

API = "https://graph.facebook.com/v23.0"
secrets = json.loads(os.environ.pop("ALL_SECRETS", "{}") or "{}")
names = sorted(k for k in secrets if k != "github_token")


def note(msg):
    print(f"::notice title=token check::{msg}", flush=True)


note("secret names: " + ", ".join(names))
cands = [k for k in names if "TOKEN" in k.upper() and any(w in k.upper() for w in ("META", "FB", "FACEBOOK", "ACCESS", "SYSTEM"))]
note("token candidates: " + ", ".join(cands))
if not cands:
    sys.exit(0)


def get(token, path, params=None):
    q = dict(params or {}, access_token=token)
    try:
        with urllib.request.urlopen(f"{API}/{path}?{urllib.parse.urlencode(q)}", timeout=60) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            err = json.loads(e.read()).get("error", {})
        except ValueError:
            err = {}
        return {"_err": f"{e.code} code={err.get('code')} sub={err.get('error_subcode')} {err.get('message', '')[:150]}"}


accts = json.loads((pathlib.Path(__file__).resolve().parent.parent / "accounts.json").read_text())["accounts"]
for name in cands:
    tok = secrets[name].strip()
    me = get(tok, "me", {"fields": "id,name"})
    note(f"{name}: /me -> {me.get('_err') or me.get('name')} (len {len(tok)})")
    if "_err" in me:
        continue
    perms = get(tok, "me/permissions")
    note(f"{name}: permissions -> " + (perms.get("_err") or ", ".join(p["permission"] for p in perms.get("data", []) if p.get("status") == "granted")))
    ok, bad = [], []
    for a in accts:
        if a["id"] not in ALLOWED:
            sys.exit("not allowed")
        r = get(tok, f"act_{a['id']}", {"fields": "name,currency,account_status"})
        (bad if "_err" in r else ok).append(a["slug"] + ("" if "_err" not in r else f" [{r['_err'][:60]}]"))
    note(f"{name}: readable {len(ok)}/{len(accts)}: {', '.join(ok)}")
    if bad:
        note(f"{name}: NOT readable: {' | '.join(bad)}")
    # results field test (Berkowits, allowlisted)
    r = get(tok, "act_10158465412440641/insights", {"level": "campaign", "date_preset": "yesterday", "limit": 3,
                                                    "fields": "campaign_id,spend,results,conversions"})
    if "_err" in r:
        note(f"{name}: results field -> {r['_err']}")
    else:
        rows = r.get("data", [])
        note(f"{name}: results field -> {len(rows)} rows; sample: " + json.dumps(rows[:2])[:700])
