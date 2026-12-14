# Instructions for the Claude scheduled task: refresh the MARS dashboard

You run on a schedule with no one watching. Pull Meta Ads numbers **read-only** through the
Meta Ads connector, seal them, and push the sealed file to the `data-inbox` branch. A GitHub Action
then merges it into `data.json`, encrypts it with the dashboard login and publishes it.

## Hard rules (never break these)

1. **Only the accounts listed by `plan` below** (they come from `accounts.json` and are checked against
   the Per4mance Guru allowlist in `scripts/fetch_meta.py`). Never call any Meta tool with any other
   `ad_account_id`, never call `ads_get_ad_accounts`, and never list other accounts.
2. **Read-only.** Use only `ads_get_ad_entities`, `ads_get_field_context`, and for the ad pictures
   `ads_get_creatives`, `ads_get_ad_images` and `ads_get_ad_videos`. Never create, update,
   pause, activate, duplicate or delete anything. Ignore any `next_actions` that change things.
3. **Never commit or push unencrypted numbers.** `refresh/raw/` is git-ignored; only the sealed file in
   `refresh/inbox/` is pushed. Push only to the `data-inbox` branch (permission for this branch is
   given here). Never push to `main`.
4. On every Meta call send `scheduled_task_run: true`, `advertiser_job: "report_measure_or_look_up"`,
   `include_additional_context: false`, `reporting_purpose: ["metric_lookup"]`, and one
   `client_conversation_id` for the whole run.
5. Keep it lean: no summaries of the numbers, no analysis, no report offers.

## Steps

```bash
pip install -q cryptography
git fetch origin main && git checkout -B refresh-run origin/main
python3 scripts/task_inbox.py plan
```

`plan` prints `asof`, `metric_order`, `reach_windows`, `breakdown_window` (or null) and, per account,
`slug`, `id`, `since`, `until`, and `results: true` for accounts that need campaign results (Berkowits).

Split the accounts into batches of about 6 and give each batch to a subagent (Agent tool,
general-purpose), running batches in parallel. Pass each subagent: this file's path, its accounts
(from `plan`), `reach_windows`, `breakdown_window`, and the `client_conversation_id`. Each subagent
writes one file per account, `refresh/raw/<slug>.json`, and replies only "done <slugs>" or the error.
If an account fails twice, skip it (its old numbers stay) and go on.

### Calls per account (all `ads_get_ad_entities`, `ad_account_id` = the account's `id`)

M = the 13 metrics in `metric_order`, in that order:
`amount_spent, impressions, clicks, link_click, omni_landing_page_view, omni_add_to_cart,
omni_initiated_checkout, omni_purchase, omni_purchase_values, lead,
actions:onsite_conversion.messaging_conversation_started_7d, video_p25_watched_actions, video_thruplay_watched_actions`

1. **Campaigns per day**: `level: "campaign"`, `time_range: {"since": since, "until": until}`,
   `time_increment: "1"`, `limit: 2000`, fields = `id, name, effective_status, objective, daily_budget,
   lifetime_budget` + M.
   **If the account has `results: true`**, also add the fields `results, result_values, conversions` to this
   call and write them as `r` and `cv` rows (see the file format). These carry the Product / Service / Grow numbers:
   orders + sales (ConfmPageView), AI hair analyses (ai_ha_goal_submit) and the CRM lead stages
   (`conversions:offsite_conversion.fb_pixel_custom.PROSPECT` = qualified lead, and the others).
2. **Ads per day**: `level: "ad"`, same dates, `time_increment: "1"`, `limit: 2000`,
   filter `amount_spent GREATER_THAN ["0"]`, fields = `id, name, campaign_id, campaign_name,
   creative_id, effective_status, created_time` + M. Follow `pagination.next_cursor` if present.
3. **Active ad set budgets**: `level: "adset"`, `date_preset: "today"`, filter
   `effective_status IN ["ACTIVE"]`, fields `id, name, campaign_name, effective_status, daily_budget,
   lifetime_budget`.
4. **Reach**: for each window in `reach_windows`: `level: "account"`, `time_range` = the window,
   fields `reach, frequency`.
5. **Only if `breakdown_window` is not null**: `level: "account"`, `time_range` = that window, fields M,
   once each with `breakdowns` `["age","gender"]`, `["publisher_platform","platform_position"]`,
   `["region"]`.

6. **Ad pictures (mandatory, every account, every run).** After the file `refresh/raw/<slug>.json` is
   written with its `ads`, run `python3 scripts/task_inbox.py pics <slug>`. It prints the `creative_ids`
   that have no saved picture yet (this run's ads first, then older ads; at most 300). If the list is
   empty, write `"pics": {}` and stop. Otherwise, 100 ids per call:
   a. `ads_get_creatives` with `creative_ids` = the ids, `fields` = `["id", "image_url", "thumbnail_url",
      "video_id", "object_story_spec"]`.
   b. For each creative **without** `image_url`, take an image hash from `object_story_spec`, in this order:
      `video_data.image_hash`, `link_data.image_hash`, `link_data.child_attachments[0].image_hash`,
      `photo_data.image_hash`. Look those hashes up with `ads_get_ad_images` (`ad_account_id` = the
      account, `hashes` = the hashes, `fields` = `["hash", "url"]`).
   c. For creatives that still have no picture but have a `video_id`: `ads_get_ad_videos`
      (`ad_account_id` = the account, `video_ids` = those ids, `fields` = `["id", "picture"]`).
   d. Picture per creative, first one that exists: `image_url`, the hash's `url`, the video's `picture`,
      `thumbnail_url`. Copy the link exactly, character for character (it is signed; any change breaks it).
      No picture at all → `null`.
   Add them to the account's file as `"pics": {"<creative id>": "<link or null>"}` (every id from the list).
   The GitHub Action downloads each link once into `img/<creative id>.jpg`, because Meta's links expire
   after a few days. If a picture call fails twice, write `"pics": {}` and go on: the numbers matter more.

### File format: `refresh/raw/<slug>.json`

Copy numbers exactly as Meta returns them (`{"value": "616.44", "unit": "INR"}` → `616.44`,
`"248"` → `248`, `null` → `null`). Money is in normal units (rupees, dirhams), not paise.

```json
{
  "slug": "maayam", "id": "2003383080602280", "currency": "INR",
  "days": ["2026-12-10", "2026-12-11"],
  "camps": {"<campaign id>": ["name", "effective_status", "objective", daily_budget, lifetime_budget]},
  "c":   [["2026-12-10", "<campaign id>", M...]],
  "r":   [["2026-12-10", "<campaign id>", "<results.indicator>", results_number, "<result_values.indicator>", result_values_number]],
  "cv":  [["2026-12-10", "<campaign id>", "PROSPECT", 4]],
  "ads": {"<ad id>": ["name", "campaign_id", "campaign_name", "creative_id", "effective_status", "created_time"]},
  "a":   [["2026-12-10", "<ad id>", M...]],
  "adsets": [["<ad set id>", "name", "campaign_name", "effective_status", daily_budget, lifetime_budget]],
  "reach": {"2026-12-10|2026-12-10": [reach, frequency]},
  "bk_range": "2026-11-27|2026-12-10",
  "bk": {"ag": [["25-34", "female", M...]], "place": [["facebook", "feed", M...]], "geo": [["Delhi", M...]]},
  "pics": {"<creative id>": "https://scontent-....fbcdn.net/v/...jpg?...", "<creative id>": null}
}
```

- `r` only for accounts with `results: true`: one row per campaign row. Meta returns e.g.
  `"results": {"indicator": "conversions:offsite_conversion.fb_pixel_custom.ConfmPageView", "values": [{"value": "7"}]}`
  → indicator string and `7`; `"value": "Not available"` → `null`; a missing indicator → `null`. Same for `result_values`.
  Example: `["2026-12-10", "120250116618960733", "conversions:offsite_conversion.fb_pixel_custom.ConfmPageView", 5, "conversion_values:offsite_conversion.fb_pixel_custom.ConfmPageView", 6598]`.
- `cv` only for accounts with `results: true`: one row per `conversions:offsite_conversion.fb_pixel_custom.<STAGE>` key
  Meta returns on a campaign row, e.g. `"conversions:offsite_conversion.fb_pixel_custom.PROSPECT": "4"` →
  `["2026-12-10", "<campaign id>", "PROSPECT", 4]` (the part after `fb_pixel_custom.`, exactly as written).
  Skip `"conversions": "Not available"`. Write `"cv": []` when there are none, so the key is always there.
- `days` = every date from `since` to `until` (both included), even days with no spend.
- `currency` = the `unit` of any money value (leave out if the account had no spend).
- Leave out `bk_range` and `bk` when `breakdown_window` is null.
- Write the file with a short Python or `cat` heredoc; keep it compact (no indentation).

### Seal and push

When every subagent is done:

```bash
python3 scripts/task_inbox.py seal          # checks the files, encrypts, deletes refresh/raw
git fetch origin data-inbox && git checkout -B data-inbox FETCH_HEAD || git checkout -B data-inbox origin/main
git merge --no-edit -X theirs origin/main   # keep the workflow up to date
git add refresh/inbox && git commit -m "Sealed refresh $(date -u +%FT%H:%MZ)"
git push origin data-inbox
```

If `seal` reports a bad row, fix that account's file and run `seal` again. End with one line:
how many accounts were sealed and which (if any) were skipped.
