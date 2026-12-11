# MARS for Per4mance Guru: Meta Ads dashboard

The MARS dashboard (client view and marketer view, creative winners, health checks, control leakage,
budgets, age / placement / region tables) for every ad account in the **Per4mance Guru** Business Manager.

Pick an account from the menu at the top. Every account uses the e-commerce layout with its own
numbers and its own currency.

## How the numbers get here

A **Claude scheduled task** pulls the numbers through the Meta Ads connector (read-only), every day at
8:45 AM India time. It follows [`refresh/TASK.md`](refresh/TASK.md):

1. `scripts/task_inbox.py plan` says which dates to pull (yesterday and today; the first run for an
   account pulls 7 days, and history builds up to 45 days from there).
2. Claude pulls campaigns, ads, budgets, reach and the age / placement / region tables for each account in
   `accounts.json` only, and writes them to `refresh/raw/` (never committed).
3. `scripts/task_inbox.py seal` encrypts them to the public key in `refresh/inbox_key.pub` and pushes the
   sealed file to the `data-inbox` branch. The task never sees the dashboard password.
4. The **Merge Claude refresh** Action (`.github/workflows/ingest.yml`) opens the sealed file with a key
   derived from the `DASH_USER` / `DASH_PASSWORD` secrets, merges it into `data.json`, encrypts it with the
   dashboard login and saves it on `main`. GitHub Pages then shows the new numbers.

**Account rule:** only the accounts in `accounts.json` are read, and both scripts check each one against a
hard-coded allowlist (`ALLOWED` in `scripts/fetch_meta.py`). Any other account stops the run.

**Changing how often it runs:** edit the scheduled task in Claude (for example every 4 hours). Runs on the
same day only re-pull today's numbers and today's reach, so extra runs are lighter than the first one.

**Changing the password** also changes the inbox key. After you change `DASH_PASSWORD`, run
Actions → *Merge Claude refresh* → Run workflow once so the new public key is published.

The older token-based workflow (`refresh.yml`, `scripts/fetch_meta.py`) is kept for manual runs only, if you
ever add a `META_ACCESS_TOKEN` secret.

### Login

The site opens on a sign-in page. The numbers in `data.json` are encrypted (AES-GCM, key derived with
PBKDF2 from `username:password`), so they can only be read with the right login. The username is not
case-sensitive; the password is.

The login comes from two repository secrets: `DASH_USER` and `DASH_PASSWORD`.

**To change the password:** Settings → Secrets and variables → Actions → edit `DASH_PASSWORD`, then
Actions → *Refresh Meta Ads data* → Run workflow. The old password stops working once that run finishes.
People who ticked “Keep me signed in” are signed out automatically and must use the new one.

This is encryption in the browser, not a server login: there is one shared login, no accounts,
no lockout, and no password-reset email. Ad thumbnails in `img/` and the account list in
`accounts.json` are not encrypted.

## Settings

| Env / input | Default | What it does |
|---|---|---|
| `DAYS` | 45 | Days of daily history kept |
| `BK_DAYS` | 14 | Window for age, placement and region tables |
| `META_API_VERSION` | v23.0 | Graph API version |
| `only` (manual run) | blank | Comma-separated account IDs to refresh; the rest keep their saved numbers |
