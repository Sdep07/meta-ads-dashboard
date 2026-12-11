// Default period = today (India time). The date bar below changes it.
(function () {
  const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const y = add(dash.snap().meta.asof, -1);
  dash.setParams({ since: y, until: y, psince: add(y, -1), puntil: add(y, -1), tsince: add(y, -13) });
})();

// Meta Ads returns {ad_entities: "<JSON list>"}; amounts come as {value, unit} and CTR as "5.37%".
const metaRows = ({ answer }) => {
  if (answer && answer.error) throw new Error(typeof answer.error === 'string' ? answer.error : (answer.error.message || 'Meta Ads error'));
  const raw = answer && answer.ad_entities;
  if (raw == null) throw new Error('Meta Ads sent no ad_entities in its answer');
  const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const TEXT = new Set(['id', 'name', 'campaign_name', 'adset_name', 'effective_status', 'region', 'publisher_platform', 'platform_position', 'age', 'gender', 'date_start', 'date_stop']);
  const rows = list.map((r) => {
    const o = {};
    for (const [k, v] of Object.entries(r)) {
      if (TEXT.has(k)) { o[k] = v == null ? null : String(v); continue; }
      let x = v;
      if (x && typeof x === 'object' && 'value' in x) x = x.value;
      if (x == null || x === '') { o[k] = null; continue; }
      const n = parseFloat(String(x).replace('%', '').replace(/,/g, ''));
      o[k] = Number.isFinite(n) ? n : String(x);
    }
    return o;
  });
  const more = !!(answer.pagination && answer.pagination.next_cursor);
  return { data: rows, truncated: more };
};
['acct', 'acct_prev', 'daily', 'campaigns', 'ads', 'placements', 'agegender', 'regions'].forEach((id) =>
  dash.loader(id, { description: 'Reads Meta Ads’ list and turns amounts like {value, unit} and “5.37%” into plain numbers.', fn: metaRows })
);

dash.calc('kpi', {
  inputs: ['acct', 'acct_prev'],
  title: 'Headline numbers vs previous period',
  description: 'Selected dates vs the same number of days just before them. Link CTR = link clicks ÷ impressions.',
  fn: (acct, acctPrev) => {
    const v = (r, k) => Number(r[k]) || 0;
    const div = (x, y) => (y ? x / y : null);
    const calc = (r) => {
      const spend = v(r, 'amount_spent'), revenue = v(r, 'omni_purchase_values'), purchases = v(r, 'omni_purchase');
      const impressions = v(r, 'impressions'), link_clicks = v(r, 'link_click'), lpv = v(r, 'omni_landing_page_view');
      const atc = v(r, 'omni_add_to_cart'), checkouts = v(r, 'omni_initiated_checkout');
      return {
        spend, revenue, roas: div(revenue, spend), purchases, cpp: div(spend, purchases), aov: div(revenue, purchases),
        impressions, reach: v(r, 'reach'), link_clicks, ctr: div(link_clicks * 100, impressions), cpc: div(spend, link_clicks),
        cpm: div(spend * 1000, impressions), frequency: v(r, 'frequency') || null, lpv, atc, checkouts,
        lpv_rate: div(lpv * 100, link_clicks), atc_rate: div(atc * 100, lpv), cvr: div(purchases * 100, lpv)
      };
    };
    const dp = { spend: 0, revenue: 0, roas: 2, purchases: 0, cpp: 0, aov: 0, impressions: 0, reach: 0, link_clicks: 0, ctr: 2, cpc: 2, cpm: 0, frequency: 2, lpv: 0, atc: 0, checkouts: 0, lpv_rate: 1, atc_rate: 1, cvr: 2 };
    const cur = calc(acct[0] || {}), prev = calc(acctPrev[0] || {});
    const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
    return Object.keys(dp).map((k) => ({
      metric: k,
      value: round(cur[k], dp[k]),
      prev: round(prev[k], dp[k]),
      change_pct: cur[k] != null && prev[k] ? round(((cur[k] - prev[k]) / prev[k]) * 100, 1) : null
    }));
  }
});

dash.calc('funnel', {
  inputs: ['acct'],
  title: 'Shopping funnel',
  description: 'How many people moved from seeing an ad to buying, and what share of the step before each stage kept.',
  fn: (acct) => {
    const r = acct[0] || {};
    const steps = [['Saw the ad', 'impressions'], ['Clicked', 'link_click'], ['Reached website', 'omni_landing_page_view'], ['Added to cart', 'omni_add_to_cart'], ['Started checkout', 'omni_initiated_checkout'], ['Bought', 'omni_purchase']];
    let before = null;
    return steps.map(([stage, k]) => {
      const count = Number(r[k]) || 0;
      const step_rate = before ? +((count / before) * 100).toFixed(1) : null;
      before = count;
      return { stage, count, step_rate };
    });
  }
});

dash.calc('camp', {
  inputs: ['campaigns'],
  title: 'Campaigns that spent',
  description: 'Each campaign’s spend share, purchases, revenue and efficiency. Link CTR = link clicks ÷ impressions.',
  fn: (campaigns) => {
    const total = campaigns.reduce((t, r) => t + (Number(r.amount_spent) || 0), 0);
    const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
    return campaigns.map((r) => {
      const spend = Number(r.amount_spent) || 0, rev = Number(r.omni_purchase_values) || 0, pur = Number(r.omni_purchase) || 0;
      const imp = Number(r.impressions) || 0, clk = Number(r.link_click) || 0;
      return {
        id: r.id, name: r.name, status: r.effective_status, daily_budget: r.daily_budget == null ? null : round(Number(r.daily_budget), 0),
        spend: round(spend, 0), share: total ? round((spend / total) * 100, 1) : null, purchases: pur, revenue: round(rev, 0),
        roas: spend ? round(rev / spend, 2) : null, cpp: pur ? round(spend / pur, 0) : null,
        ctr: imp ? round((clk / imp) * 100, 2) : null, cpm: imp ? round((spend * 1000) / imp, 0) : null,
        frequency: r.frequency == null ? null : round(Number(r.frequency), 2)
      };
    });
  }
});

dash.calc('creative', {
  inputs: ['ads'],
  title: 'Creative check: stop, click, buy',
  description: 'Each ad against the average of all ads that spent. Stop = ThruPlays ÷ impressions (videos only), Click = link CTR, Buy = purchases ÷ landing page views. “Yes” = at least 80% of the average.',
  fn: (ads) => {
    const sum = (rows, k) => rows.reduce((t, r) => t + (Number(r[k]) || 0), 0);
    const vids = ads.filter((r) => Number(r.video_thruplay_watched_actions) > 0);
    const avgHold = sum(vids, 'impressions') ? (sum(vids, 'video_thruplay_watched_actions') / sum(vids, 'impressions')) * 100 : null;
    const avgCtr = sum(ads, 'impressions') ? (sum(ads, 'link_click') / sum(ads, 'impressions')) * 100 : null;
    const avgCvr = sum(ads, 'omni_landing_page_view') ? (sum(ads, 'omni_purchase') / sum(ads, 'omni_landing_page_view')) * 100 : null;
    const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
    const judge = (val, avg, enough) => (!enough || val == null || avg == null ? '—' : val >= avg * 0.8 ? 'Yes' : 'No');
    return ads.map((r) => {
      const imp = Number(r.impressions) || 0, clk = Number(r.link_click) || 0, lpv = Number(r.omni_landing_page_view) || 0;
      const pur = Number(r.omni_purchase) || 0, rev = Number(r.omni_purchase_values) || 0, spend = Number(r.amount_spent) || 0;
      const tp = Number(r.video_thruplay_watched_actions) || 0;
      const hold = tp && imp ? (tp / imp) * 100 : null, ctr = imp ? (clk / imp) * 100 : null, cvr = lpv ? (pur / lpv) * 100 : null;
      const stop = judge(hold, avgHold, imp >= 1000), click = judge(ctr, avgCtr, imp >= 1000), buy = judge(cvr, avgCvr, lpv >= 50);
      const action = imp < 1000 ? 'Too little data yet'
        : stop === 'No' ? 'Weak hook: change the first 3 seconds'
        : click === 'No' ? 'People watch but don’t click: change copy, offer or CTA'
        : buy === 'No' ? 'Clicks but few buys: check landing page, price, offer'
        : pur > 0 ? 'Working: keep, scale slowly' : 'Watch';
      return {
        id: r.id, name: r.name, campaign: r.campaign_name, status: r.effective_status, spend: round(spend, 0), impressions: imp,
        hold_rate: round(hold, 1), ctr: round(ctr, 2), cvr: round(cvr, 2), purchases: pur, roas: spend ? round(rev / spend, 2) : null,
        frequency: r.frequency == null ? null : round(Number(r.frequency), 2), stop, click, buy, action
      };
    });
  }
});

dash.calc('place', {
  inputs: ['placements'],
  title: 'Placements',
  description: 'Spend and results by app and placement, biggest spend first.',
  fn: (placements) => {
    const names = { feed: 'Feed', instagram_reels: 'Reels', facebook_reels: 'Reels', instagram_stories: 'Stories', facebook_stories: 'Stories', instagram_explore_grid_home: 'Explore', instagram_search: 'Search', status: 'Status', threads_feed: 'Feed', an_classic: 'Classic', rewarded_video: 'Rewarded video', instream_video: 'In-stream video', marketplace: 'Marketplace', right_hand_column: 'Right column', search: 'Search', facebook_notification: 'Notification', facebook_profile_feed: 'Profile feed', facebook_reels_overlay: 'Reels overlay' };
    const apps = { instagram: 'Instagram', facebook: 'Facebook', audience_network: 'Audience Network', whatsapp: 'WhatsApp', threads: 'Threads', messenger: 'Messenger' };
    const total = placements.reduce((t, r) => t + (Number(r.amount_spent) || 0), 0);
    const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
    return placements
      .map((r) => {
        const spend = Number(r.amount_spent) || 0, imp = Number(r.impressions) || 0, clk = Number(r.link_click) || 0;
        const pur = Number(r.omni_purchase) || 0, rev = Number(r.omni_purchase_values) || 0;
        return {
          placement: (apps[r.publisher_platform] || r.publisher_platform) + ' · ' + (names[r.platform_position] || r.platform_position),
          spend: round(spend, 0), share: total ? round((spend / total) * 100, 1) : null, ctr: imp ? round((clk / imp) * 100, 2) : null,
          cpm: imp ? round((spend * 1000) / imp, 0) : null, purchases: pur, roas: spend ? round(rev / spend, 2) : null, cpp: pur ? round(spend / pur, 0) : null
        };
      })
      .filter((r) => r.spend >= 1)
      .sort((a, b) => b.spend - a.spend);
  }
});

dash.calc('ag', {
  inputs: ['agegender'],
  title: 'Age and gender',
  description: 'Spend and results by age group and gender (unknown gender left out).',
  fn: (agegender) => {
    const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
    const total = agegender.reduce((t, r) => t + (Number(r.amount_spent) || 0), 0);
    return agegender
      .filter((r) => r.gender !== 'unknown' && r.age !== 'Unknown')
      .map((r) => {
        const spend = Number(r.amount_spent) || 0, imp = Number(r.impressions) || 0, clk = Number(r.link_click) || 0;
        const pur = Number(r.omni_purchase) || 0, rev = Number(r.omni_purchase_values) || 0;
        return {
          segment: (r.gender === 'female' ? 'Women' : 'Men') + ' ' + r.age, age: r.age, gender: r.gender === 'female' ? 'Women' : 'Men',
          spend: round(spend, 0), share: total ? round((spend / total) * 100, 1) : null, ctr: imp ? round((clk / imp) * 100, 2) : null,
          purchases: pur, roas: spend ? round(rev / spend, 2) : null, cpp: pur ? round(spend / pur, 0) : null
        };
      })
      .filter((r) => r.spend >= 1)
      .sort((a, b) => b.spend - a.spend);
  }
});

dash.calc('geo', {
  inputs: ['regions'],
  title: 'States',
  description: 'Spend, clicks and costs by state. Meta does not report purchases by state.',
  fn: (regions) => {
    const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
    const total = regions.reduce((t, r) => t + (Number(r.amount_spent) || 0), 0);
    return regions
      .map((r) => {
        const spend = Number(r.amount_spent) || 0, imp = Number(r.impressions) || 0, clk = Number(r.link_click) || 0;
        return {
          region: r.region, spend: round(spend, 0), share: total ? round((spend / total) * 100, 1) : null, link_clicks: clk,
          ctr: imp ? round((clk / imp) * 100, 2) : null, cpc: clk ? round(spend / clk, 2) : null, cpm: imp ? round((spend * 1000) / imp, 0) : null
        };
      })
      .filter((r) => r.spend >= 1)
      .sort((a, b) => b.spend - a.spend);
  }
});

dash.calc('alerts', {
  inputs: ['acct', 'acct_prev', 'campaigns', 'ads'],
  title: 'Anomalies and next actions',
  description: 'Rule-based checks: ROAS −20%, CPM +25%, link CTR −20% vs previous period; campaigns with ROAS under 1 or well above average; ads that spent 2× the cost per purchase with no sale; frequency over 3; weak site conversion.',
  fn: (acct, acctPrev, campaigns, ads) => {
    const v = (r, k) => Number(r && r[k]) || 0;
    const inr = (x) => dash.cur() + Math.round(x).toLocaleString('en-IN');
    const a = acct[0] || {}, p = acctPrev[0] || {};
    const spend = v(a, 'amount_spent'), rev = v(a, 'omni_purchase_values'), pur = v(a, 'omni_purchase');
    const roas = spend ? rev / spend : 0, pSpend = v(p, 'amount_spent'), pRoas = pSpend ? v(p, 'omni_purchase_values') / pSpend : 0;
    const cpm = v(a, 'impressions') ? (spend * 1000) / v(a, 'impressions') : 0, pCpm = v(p, 'impressions') ? (pSpend * 1000) / v(p, 'impressions') : 0;
    const ctr = v(a, 'impressions') ? v(a, 'link_click') / v(a, 'impressions') : 0, pCtr = v(p, 'impressions') ? v(p, 'link_click') / v(p, 'impressions') : 0;
    const lpv = v(a, 'omni_landing_page_view'), atc = v(a, 'omni_add_to_cart'), cpp = pur ? spend / pur : 0;
    const out = [];
    const add = (level, where, finding, action) => out.push({ level, where, finding, action });
    const chg = (x, y) => (y ? ((x - y) / y) * 100 : 0);

    if (spend === 0 && pSpend > 0) add('bad', 'Account', 'No spend in this period, but there was ' + inr(pSpend) + ' before.', 'Check billing, payment limit and campaign status in Ads Manager.');
    if (pRoas && chg(roas, pRoas) <= -20) add('warn', 'Account', 'ROAS fell ' + Math.abs(chg(roas, pRoas)).toFixed(0) + '% (' + pRoas.toFixed(2) + '× → ' + roas.toFixed(2) + '×).', 'Find which campaign dropped below and move budget to the best one.');
    if (pRoas && chg(roas, pRoas) >= 20) add('good', 'Account', 'ROAS rose ' + chg(roas, pRoas).toFixed(0) + '% (' + pRoas.toFixed(2) + '× → ' + roas.toFixed(2) + '×).', 'Note what changed and keep it running.');
    if (pCpm && chg(cpm, pCpm) >= 25) add('warn', 'Account', 'CPM up ' + chg(cpm, pCpm).toFixed(0) + '% (' + inr(pCpm) + ' → ' + inr(cpm) + ').', 'Auction got costlier: check frequency, refresh creatives, widen the audience.');
    if (pCtr && chg(ctr, pCtr) <= -20) add('warn', 'Account', 'Link CTR down ' + Math.abs(chg(ctr, pCtr)).toFixed(0) + '%.', 'Ads are tiring: launch new hooks and angles.');
    if (lpv >= 100 && pur / lpv < 0.01) add('bad', 'Website', 'Only ' + ((pur / lpv) * 100).toFixed(2) + '% of website visitors bought.', 'CRO: check page speed, price, offer, COD and checkout.');
    if (atc >= 20 && pur / atc < 0.1) add('warn', 'Website', 'Only ' + ((pur / atc) * 100).toFixed(0) + '% of add-to-carts became purchases.', 'Retarget cart users; check shipping cost, COD and checkout steps.');

    campaigns.forEach((c) => {
      const s = v(c, 'amount_spent'), r = s ? v(c, 'omni_purchase_values') / s : 0, f = v(c, 'frequency');
      if (spend && s / spend >= 0.05 && s >= 500 && r < 1) add('bad', c.name, 'ROAS ' + r.toFixed(2) + '× on ' + inr(s) + ' spend: losing money.', 'Cut budget or pause; move spend to the best campaign.');
      else if (spend && s / spend >= 0.1 && roas && r >= roas * 1.25 && r >= 2) add('good', c.name, 'ROAS ' + r.toFixed(2) + '×, well above the account’s ' + roas.toFixed(2) + '×.', 'Scale candidate: raise budget 15–20%.');
      if (f > 3) add('warn', c.name, 'Frequency ' + f.toFixed(1) + ': same people seeing ads too often.', 'Add fresh creatives or widen the audience.');
    });
    ads.forEach((ad) => {
      const s = v(ad, 'amount_spent');
      if (v(ad, 'omni_purchase') === 0 && s >= Math.max(2 * cpp, 500) && cpp) add('bad', ad.name, 'Spent ' + inr(s) + ' with no purchase.', 'Pause this ad and replace the creative.');
    });
    if (!out.some((x) => x.level !== 'good')) add('good', 'Account', 'No anomalies found by the checks.', 'Keep the daily routine going.');
    const order = { bad: 0, warn: 1, good: 2 };
    return out.sort((x, y) => order[x.level] - order[y.level]).map((x, i) => ({ id: 'a' + (i + 1), ...x }));
  }
});

dash.calc('alert_count', {
  inputs: ['alerts'],
  title: 'Things needing action',
  description: 'How many checks came out red or amber.',
  fn: (alerts) => (alerts || []).filter((x) => x.level !== 'good').length
});

dash.calc('alert_levels', {
  inputs: ['alerts'],
  title: 'Checks by colour',
  description: 'How many checks came out red (act now), amber (watch) and green (good).',
  fn: (alerts) => ['bad', 'warn', 'good'].map((level) => ({ level, count: (alerts || []).filter((x) => x.level === level).length }))
});
