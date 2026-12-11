# MARS for Per4mance Guru: Meta Ads dashboard

The MARS dashboard (client view and marketer view, creative winners, health checks, control leakage,
budgets, age / placement / region tables) for every ad account in the **Per4mance Guru** Business Manager.

Pick an account from the menu at the top. Every account uses the e-commerce layout with its own
numbers and its own currency.

## How the numbers get here

`.github/workflows/refresh.yml` runs every morning at 8:45 IST (and on demand from the Actions tab).
It runs `scripts/fetch_meta.py`, which reads Meta Ads **read-only** and writes `data.json` and `img/`.

**Account rule:** only the accounts in `accounts.json` are read, and the script also checks each one
against a hard-coded allowlist (`ALLOWED` in `scripts/fetch_meta.py`). Any other account stops the run.

## One-time setup

1. **Meta token.** In Meta Business Settings for Per4mance Guru → Users → System users, add a system user
   (Employee is enough), assign it the ad accounts above with *View performance*, then *Generate new token*
   for your app with the `ads_read` permission (choose “Never” expiry).
2. **Add it to this repo.** Settings → Secrets and variables → Actions → New repository secret,
   name `META_ACCESS_TOKEN`, value = the token.
3. **First run.** Actions → *Refresh Meta Ads data* → Run workflow. When it finishes, `data.json` holds the numbers.
4. **Publish.** Settings → Pages → Source: *Deploy from a branch*, branch `main`, folder `/ (root)`.
   On a free GitHub plan the repo has to be public for Pages; on GitHub Pro it can stay private
   (the site itself is still open to anyone with the link).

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
