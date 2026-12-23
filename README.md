# MARS for Per4mance Guru: Meta Ads dashboard

The MARS dashboard (client view and marketer view, creative winners, health checks, control leakage,
budgets, age / placement / region tables) for the clients the owner keeps on it: **Berkowits Product Ad**,
**Sky Sham** (ad accounts Sky Sham and Sky Tours) and **Zayma Ads 01**. All other accounts were removed on 2026-12-23.
To remove one, delete its line in `accounts.json`: the next refresh stops reading it and deletes its saved numbers and
pictures. To bring one back, add its line again with `"backfill": 45`.

Pick an account from the menu at the top. Every account uses the e-commerce layout with its own
numbers and its own currency, except **Berkowits Product Ad**, which shows a Product / Service / Grow split
(`berkowits.js`): campaigns are grouped by the `Product(s)`, `Service` or `Grow` part of their name.
Product = orders and sales from the ConfmPageView pixel event (ROAS), Service = Meta leads, CTWA WhatsApp
conversations and CRM qualified leads (CAPI campaigns), Grow = AI hair analyses (ai_ha_goal_submit).
**Mackly Sri Lanka** (not on the dashboard now), when added, also shows a **Brand split** (`brands.js`, set in `BRANDS`): Mackly, Baby Clan and Seda, each with its own
spend, sales, ROAS, orders, average order value, cost per order and conversion rate (orders ÷ landing page views), plus its campaigns.
A campaign belongs to a brand when its name contains the brand word, like the campaign filter in Ads Manager; the rest show as Other.
**Sky Sham** is one client with two ad accounts, Sky Sham (573233711824133) and Sky Tours (1171144215047315), on one page (`sky.js`).
In `accounts.json` both carry `"client": "sky"`, so the menu shows a single **Sky Sham** entry. Its Client and Marketer dashboards
show both accounts together (spend, enquiries = leads + WhatsApp conversations, cost per enquiry, budgets, brief, campaigns,
creative winners) and each account on its own (a card per account, a side-by-side table, an Account column in every table),
plus a health check and age / placement / region tables for the Marketer view. Their first refresh pulls 45 days (`"backfill": 45`).
Accounts marked `"results": true` in `accounts.json` also save Meta's per-campaign results in the daily pull.

## How the numbers get here

**Daily refresh without Claude (main route):** the **Daily Meta Ads refresh** Action
(`.github/workflows/refresh.yml`, `scripts/api_refresh.py`) runs twice a day, started at about 8:15 AM and 3:45 PM India time by two Claude scheduled tasks (numbers ready by about 8:30 AM and 4:00 PM),
with the `META_ACCESS_TOKEN` secret. It calls the Meta Graph API directly (GET only), pulls the same
numbers the Claude task pulls, and merges them with the same code, so `data.json` looks exactly the same.
It uses no Claude credits. Pictures: the top 20 ads by spend per account (last 7 days and the whole
history) plus every new ad made in the last 7 days, and only ones not already saved in `img/`, so most days it downloads a handful at most.
New accounts added to `accounts.json` and to `ALLOWED` in `scripts/fetch_meta.py` are picked up on the next run.
Run it by hand from Actions → *Daily Meta Ads refresh* → Run workflow (optionally for a few account IDs).
A push to a `claude/...` branch that changes the script runs a test that re-pulls the last 3 days and
compares them with the saved numbers, without saving anything. **Check Meta token** (Actions) tests the token read-only and lists which accounts it can read.

**Claude scheduled task (older route, can be turned off):** a Claude scheduled task pulls the numbers through the Meta Ads connector (read-only), every day at
8:45 AM India time. It follows [`refresh/TASK.md`](refresh/TASK.md):

1. `scripts/task_inbox.py plan` says which dates to pull (yesterday and today; the first run for an
   account pulls 7 days, and history builds up to 45 days from there).
2. Claude pulls campaigns, ads, budgets, reach and the age / placement / region tables for each account in
   `accounts.json` only, and writes them to `refresh/raw/` (never committed).
3. `scripts/task_inbox.py seal` encrypts them to the public key in `refresh/inbox_key.pub` and pushes the
   sealed file to the `data-inbox` branch. The task never sees the dashboard password.
4. The **Merge Claude refresh** Action (`.github/workflows/ingest.yml`) opens the sealed file with a key
   derived from the `DASH_USER` / `DASH_PASSWORD` secrets, merges it into `data.json` and saves it on `main`. GitHub Pages then shows the new numbers.

**Ad pictures (Creative winners cards):** in the same run, for every account, Claude looks up the picture
of each ad that has none saved yet (`scripts/task_inbox.py pics <slug>`; new ads first, then older ones,
up to 300 per account per run) and seals the links with the numbers. Meta's picture links expire after a
few days, so the Action downloads each one once, shrinks it and saves it as `img/<creative id>.jpg`.
Pictures of ads that drop out of the 45-day history are deleted. A new account added to `accounts.json`
gets its pictures on its first run with no extra setup. A picture that can't be found is retried on the
next 2 runs. Note: these pictures are public on the site, even if the login is brought back.

**Account rule:** only the accounts in `accounts.json` are read, and both scripts check each one against a
hard-coded allowlist (`ALLOWED` in `scripts/fetch_meta.py`). Any other account stops the run.

**Changing how often it runs:** edit the scheduled task in Claude (for example every 4 hours). Runs on the
same day only re-pull today's numbers and today's reach, so extra runs are lighter than the first one.

**Changing `DASH_PASSWORD`** changes the inbox key. After you change it, run
Actions → *Merge Claude refresh* → Run workflow once so the new public key is published.


### No login

The site opens straight to the dashboard: `data.json` is saved unencrypted (the owner removed the login
page on 2026-12-12), so anyone with the link can read every account's numbers. The `DASH_USER` /
`DASH_PASSWORD` secrets are still needed, because the key that opens Claude's sealed files is derived from them.

To bring the login back: remove the `PUBLIC_DATA` line in `.github/workflows/ingest.yml` and restore
`unlock.js` and the sign-in code in `index.html` from git history.

## Settings

| Env / input | Default | What it does |
|---|---|---|
| `DAYS` | 45 | Days of daily history kept |
| `BK_DAYS` | 14 | Window for age, placement and region tables |
| `META_API_VERSION` | v26.0 | Graph API version |
| `only` (manual run) | blank | Comma-separated account IDs to refresh; the rest keep their saved numbers |
