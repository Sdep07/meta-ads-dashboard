// ===== Sky Sham: one client, two ad accounts (Sky Sham + Sky Tours) on one page =====
// The menu shows one entry, "Sky Sham" (key sky). Its numbers come from both accounts' own saved rows:
// sa_* = Sky Sham ad account (573233711824133), st_* = Sky Tours ad account (1171144215047315).
// Everything is worked out here in the browser, so the daily refresh needs nothing special.
//
// Both accounts sell travel through enquiries, not website orders:
//   enquiries = Meta leads (instant forms) + WhatsApp conversations started
// Campaign kind (for cost per lead / cost per chat and the creative cards), from the campaign objective:
//   Leads objective -> lead form; awareness / traffic -> other; everything else (sales, engagement,
//   messages: click-to-WhatsApp) -> WhatsApp.
// Metric names: sx_ = both accounts together, sa_ = Sky Sham account, st_ = Sky Tours account.
(function () {
  const PARTS = [{ p: 'sa', name: 'Sky Sham' }, { p: 'st', name: 'Sky Tours' }];
  const NAME = { sa: 'Sky Sham', st: 'Sky Tours' };
  const MSG = 'actions:onsite_conversion.messaging_conversation_started_7d';
  const S = () => dash.snap();
  const cd = (p) => S()[p + '_cd'] || { attrs: {}, rows: [] };
  const rowsIn = (p, a, b) => cd(p).rows.filter((r) => r.date_start >= a && r.date_start <= b);
  const kindOf = (obj) => (obj === 'OUTCOME_LEADS' || obj === 'LEAD_GENERATION' ? 'form' : /AWARENESS|TRAFFIC|REACH|BRAND|VIDEO_VIEWS|LINK_CLICKS/.test(obj || '') ? 'other' : 'wa');
  const typeOf = (p, cid) => kindOf(((cd(p).attrs || {})[cid] || {}).objective);
  const TYPE_NAME = { wa: 'WhatsApp (CTWA)', form: 'Lead form', other: 'Awareness / traffic' };
  window.SKY = { typeOf, PARTS };

  const bag = () => ({ spend: 0, imp: 0, clicks: 0, leads: 0, chats: 0, purch: 0, wa_spend: 0, wa_chats: 0, form_spend: 0, form_leads: 0 });
  const addRow = (o, r, t) => {
    const n = (k) => Number(r[k]) || 0;
    const spend = n('amount_spent');
    o.spend += spend; o.imp += n('impressions'); o.clicks += n('link_click');
    o.leads += n('lead'); o.chats += n(MSG); o.purch += n('omni_purchase');
    if (t === 'wa') { o.wa_spend += spend; o.wa_chats += n(MSG); }
    if (t === 'form') { o.form_spend += spend; o.form_leads += n('lead'); }
  };
  const merge = (x, y) => { const o = bag(); for (const k of Object.keys(o)) o[k] = x[k] + y[k]; return o; };
  const totals = (a, b) => {
    const g = {};
    PARTS.forEach(({ p }) => { const o = (g[p] = bag()); rowsIn(p, a, b).forEach((r) => addRow(o, r, typeOf(p, r.id))); });
    g.sx = merge(g.sa, g.st);
    return g;
  };
  // reach is saved per account for the preset date ranges only; both accounts' reach is added up
  // (someone reached by both accounts counts twice), frequency = impressions ÷ that reach
  const reachOf = (p, a, b, o) => { const R = S()[p + '_reach'], m = R && R[a + '|' + b]; return m ? m[0] : o.spend ? null : 0; };
  const div = (x, y) => (y ? x / y : null);
  const metrics = (o, reach, all) => ({
    spend: o.spend, share: all ? div(o.spend * 100, all) : null, total: o.leads + o.chats, cpt: div(o.spend, o.leads + o.chats),
    leads: o.leads, convs: o.chats, cpl: div(o.form_spend, o.form_leads), cpchat: div(o.wa_spend, o.wa_chats),
    clicks: o.clicks, imp: o.imp, ctr: div(o.clicks * 100, o.imp), cpc: div(o.spend, o.clicks), cpm: div(o.spend * 1000, o.imp),
    purch: o.purch, reach, freq: reach ? div(o.imp, reach) : null
  });
  const all = (a, b) => {
    const g = totals(a, b), out = {};
    const r = { sa: reachOf('sa', a, b, g.sa), st: reachOf('st', a, b, g.st) };
    r.sx = r.sa == null || r.st == null ? null : r.sa + r.st || null;
    ['sx', 'sa', 'st'].forEach((k) => { out[k] = metrics(g[k], r[k], k === 'sx' ? null : g.sx.spend); });
    return out;
  };
  const DP = { cpt: 2, cpl: 2, cpchat: 2, ctr: 2, cpc: 2, cpm: 2, freq: 2, share: 1 };
  const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
  const chgPct = (v, pv) => (v != null && pv ? round(((v - pv) / pv) * 100, 1) : null);

  // ---------- number formats for the tiles, banner and brief ----------
  const money2 = (v) => Z.inr(v, v != null && Math.abs(v) < 100 ? 2 : 0);
  const KP = {
    spend: [(v) => Z.inr(v), 0], share: [(v) => Z.pct(v, 1), 0], total: [(v) => Z.num(v), 1], cpt: [money2, -1],
    leads: [(v) => Z.num(v), 1], convs: [(v) => Z.num(v), 1], cpl: [money2, -1], cpchat: [money2, -1],
    clicks: [(v) => Z.num(v), 1], imp: [(v) => Z.num(v), 1], ctr: [(v) => Z.pct(v, 2), 1], cpc: [(v) => Z.inr(v, 2), -1],
    cpm: [(v) => Z.inr(v, 2), -1], purch: [(v) => Z.num(v), 1], reach: [(v) => Z.num(v), 1], freq: [(v) => Z.num(v, 2), -1]
  };
  ['sx', 'sa', 'st'].forEach((k) => Object.entries(KP).forEach(([m, [f, g]]) => { Z.KPI[k + '_' + m] = { f, g }; }));
  Object.assign(Z.KPI, { bud_sa: { f: (v) => Z.inr(v), g: 0 }, bud_st: { f: (v) => Z.inr(v), g: 0 } });

  // ---------- datasets ----------
  dash.calc('sky_kpi', {
    inputs: [],
    title: 'Sky Sham: headline numbers vs previous period, both accounts and each account',
    description: 'sx = Sky Sham + Sky Tours together, sa = Sky Sham account, st = Sky Tours account. Enquiries = leads + WhatsApp conversations started.',
    fn: () => {
      const P = dash.params(), cur = all(P.since, P.until), prev = all(P.psince, P.puntil), out = [];
      ['sx', 'sa', 'st'].forEach((k) => Object.keys(cur[k]).forEach((m) => {
        const d = DP[m] == null ? 0 : DP[m], v = round(cur[k][m], d), pv = round(prev[k][m], d);
        out.push({ metric: k + '_' + m, value: v, prev: pv, change_pct: chgPct(v, pv) });
      }));
      return out;
    }
  });

  // one row per account plus the total, for the side-by-side table
  dash.calc('sky_acct', {
    inputs: [],
    title: 'Sky Sham vs Sky Tours side by side',
    description: 'Each ad account on its own, then both together. Change = cost per enquiry vs the previous period.',
    fn: () => {
      const P = dash.params(), cur = all(P.since, P.until), prev = all(P.psince, P.puntil);
      return ['sa', 'st', 'sx'].map((k) => {
        const m = cur[k];
        return {
          id: k, acct: k === 'sx' ? 'Both accounts' : NAME[k], spend: round(m.spend, 0), share: k === 'sx' ? 100 : round(m.share, 1),
          total: m.total, cpt: round(m.cpt, 2), leads: m.leads, cpl: round(m.cpl, 2), convs: m.convs, cpchat: round(m.cpchat, 2),
          clicks: m.clicks, ctr: round(m.ctr, 2), cpc: round(m.cpc, 2), cpm: round(m.cpm, 2),
          cpt_chg: chgPct(round(m.cpt, 2), round(prev[k].cpt, 2))
        };
      });
    }
  });

  // every campaign of both accounts that spent, biggest spend first
  dash.calc('sky_camp', {
    inputs: [],
    title: 'Sky Sham: campaigns of both accounts',
    description: 'Campaigns that spent in these dates, from both ad accounts, with the account they run in. Enquiries = leads + WhatsApp conversations.',
    fn: () => {
      const P = dash.params(), list = [];
      let total = 0;
      PARTS.forEach(({ p, name }) => {
        const by = {}, budget = {};
        rowsIn(p, P.since, P.until).forEach((r) => { addRow(by[r.id] || (by[r.id] = bag()), r, typeOf(p, r.id)); });
        cd(p).rows.forEach((r) => { if (r.daily_budget != null && (!budget[r.id] || r.date_start >= budget[r.id][0])) budget[r.id] = [r.date_start, r.daily_budget]; });
        Object.entries(by).forEach(([id, o]) => {
          if (o.spend <= 0) return;
          total += o.spend;
          const a = cd(p).attrs[id] || {}, t = typeOf(p, id), res = o.leads + o.chats;
          list.push({
            id: p + ':' + id, acct: name, name: a.name, status: a.effective_status, type: TYPE_NAME[t], spend: round(o.spend, 0), raw: o.spend,
            leads: o.leads, chats: o.chats, total: res, cpt: round(div(o.spend, res), 2), ctr: round(div(o.clicks * 100, o.imp), 2),
            cpm: round(div(o.spend * 1000, o.imp), 2), daily_budget: a.effective_status === 'ACTIVE' && budget[id] ? budget[id][1] : null
          });
        });
      });
      return list.sort((x, y) => y.raw - x.raw).map((r) => ({ ...r, share: total ? round((r.raw / total) * 100, 1) : null }));
    }
  });

  // last 14 days, per account per day (small trend charts)
  dash.calc('sky_daily', {
    inputs: [],
    title: 'Sky Sham: daily spend and enquiries per account',
    description: 'Spend and enquiries (leads + WhatsApp conversations) per day, for each ad account and both together.',
    fn: () => {
      const P = dash.params(), days = {};
      PARTS.forEach(({ p }) => rowsIn(p, P.tsince, P.until).forEach((r) => {
        const d = days[r.date_start] || (days[r.date_start] = { sa: bag(), st: bag() });
        addRow(d[p], r, typeOf(p, r.id));
      }));
      return Object.keys(days).sort().map((day) => {
        const d = days[day];
        return { day, sa_spend: d.sa.spend, sa_res: d.sa.leads + d.sa.chats, st_spend: d.st.spend, st_res: d.st.leads + d.st.chats,
          sx_spend: d.sa.spend + d.st.spend, sx_res: d.sa.leads + d.sa.chats + d.st.leads + d.st.chats };
      });
    }
  });

  // current budgets of both accounts (live settings, not tied to the dates)
  dash.calc('sky_budget', {
    inputs: [],
    title: 'Sky Sham: current budgets of both accounts',
    description: 'Every active campaign budget and ad set budget in Sky Sham and Sky Tours, largest daily budget first; share = part of the two accounts’ total daily budget.',
    fn: () => {
      const rows = [];
      PARTS.forEach(({ p, name }) => budgList(S()[p + '_bc'] || [], S()[p + '_ba'] || [], false).forEach((r) => rows.push({ ...r, id: p + ':' + r.id, acct: name })));
      const total = rows.reduce((t, r) => t + (r.daily_budget || 0), 0);
      rows.forEach((r) => { r.share = total && r.daily_budget != null ? Math.round((r.daily_budget / total) * 1000) / 10 : null; });
      return rows.sort((a, b) => (b.daily_budget || 0) - (a.daily_budget || 0));
    }
  });
  dash.calc('sky_budget_sum', {
    inputs: ['sky_budget'],
    title: 'Sky Sham: total daily budget',
    description: 'Sum of active daily budgets of both accounts, and per account.',
    fn: (rows) => {
      const out = budgSum(rows, false);
      const m = (metric, value) => ({ metric, value, prev: null, change_pct: null });
      PARTS.forEach(({ p, name }) => out.push(m('bud_' + p, rows.filter((r) => r.acct === name).reduce((t, r) => t + (r.daily_budget || 0), 0))));
      return out;
    }
  });

  // this month so far, per account, vs today's daily budget × days in the month (for the brief)
  const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  dash.calc('sky_pace', {
    inputs: ['sky_budget_sum'],
    title: 'Sky Sham: month-to-date spend and pace',
    description: 'Spend from the 1st of the month to the last full day, the month’s budget at today’s daily budget, and where the month ends at the current pace.',
    fn: (sum) => {
      const last = add(S().meta.asof, -1), first = last.slice(0, 8) + '01';
      const dim = new Date(Date.UTC(+last.slice(0, 4), +last.slice(5, 7), 0)).getUTCDate(), done = +last.slice(8, 10);
      return PARTS.map(({ p, name }) => {
        const mtd = rowsIn(p, first, last).reduce((t, r) => t + (Number(r.amount_spent) || 0), 0);
        const daily = (sum.find((r) => r.metric === 'bud_' + p) || {}).value || 0;
        return { acct: name, mtd: round(mtd, 0), budget: daily ? round(daily * dim, 0) : null, projected: round((mtd / done) * dim, 0) };
      });
    }
  });

  // age & gender, placements and regions: both accounts added up (fixed saved window, like the other clients)
  const bkRows = (key, keys) => {
    const g = {};
    PARTS.forEach(({ p }) => ((S().bk || {})[p + '_' + key] || []).forEach((r) => {
      const id = keys.map((k) => r[k]).join('|');
      const o = g[id] || (g[id] = { ...Object.fromEntries(keys.map((k) => [k, r[k]])), spend: 0, imp: 0, clicks: 0, leads: 0, chats: 0 });
      o.spend += Number(r.amount_spent) || 0; o.imp += Number(r.impressions) || 0; o.clicks += Number(r.link_click) || 0;
      o.leads += Number(r.lead) || 0; o.chats += Number(r[MSG]) || 0;
    }));
    const list = Object.values(g), total = list.reduce((t, r) => t + r.spend, 0);
    return list.filter((r) => r.spend >= 1).sort((a, b) => b.spend - a.spend).map((r) => {
      const res = r.leads + r.chats;
      return { ...r, spend: round(r.spend, 0), share: total ? round((r.spend / total) * 100, 1) : null, total: res,
        cpt: round(div(r.spend, res), 2), ctr: round(div(r.clicks * 100, r.imp), 2), cpm: round(div(r.spend * 1000, r.imp), 2) };
    });
  };
  const PLACE = { feed: 'Feed', instagram_reels: 'Reels', facebook_reels: 'Reels', instagram_stories: 'Stories', facebook_stories: 'Stories', instagram_explore: 'Explore', instagram_explore_grid_home: 'Explore', instagram_search: 'Search', status: 'Status', an_classic: 'Classic', marketplace: 'Marketplace', search: 'Search', facebook_profile_feed: 'Profile feed', facebook_reels_overlay: 'Reels overlay', video_feeds: 'Video feeds', instream_video: 'In-stream video', rewarded_video: 'Rewarded video', threads_feed: 'Feed', messenger_inbox: 'Inbox' };
  const APPS = { instagram: 'Instagram', facebook: 'Facebook', audience_network: 'Audience Network', whatsapp: 'WhatsApp', threads: 'Threads', messenger: 'Messenger' };
  dash.calc('sky_ag', { inputs: [], title: 'Sky Sham: age and gender (both accounts)', description: 'Spend and enquiries by age group and gender, both accounts added up; unknown gender left out.',
    fn: () => bkRows('ag', ['age', 'gender']).filter((r) => r.gender !== 'unknown' && r.age !== 'Unknown').map((r) => ({ ...r, segment: (r.gender === 'female' ? 'Women' : 'Men') + ' ' + r.age })) });
  dash.calc('sky_place', { inputs: [], title: 'Sky Sham: placements (both accounts)', description: 'Spend and enquiries by app and placement, both accounts added up.',
    fn: () => bkRows('place', ['publisher_platform', 'platform_position']).map((r) => ({ ...r, placement: (APPS[r.publisher_platform] || r.publisher_platform) + ' · ' + (PLACE[r.platform_position] || r.platform_position) })) });
  dash.calc('sky_geo', { inputs: [], title: 'Sky Sham: regions (both accounts)', description: 'Spend and enquiries by region, both accounts added up.',
    fn: () => bkRows('geo', ['region']) });

  // health check: rule-based, per account and for both together
  dash.calc('sky_alerts', {
    inputs: ['sky_kpi', 'sky_camp', 'sa_ads', 'st_ads'],
    title: 'Sky Sham: anomalies and next actions',
    description: 'Cost per enquiry +25% (or −20%), link CTR −20%, CPM +25% vs previous, per account; campaigns with 10%+ of spend at 1.5× (or 0.75×) the average cost per enquiry; campaigns and ads that spent 3× the average cost per enquiry (AED 50+) with none.',
    fn: (kpi, camps, saAds, stAds) => {
      const K = {}; kpi.forEach((r) => { K[r.metric] = r; });
      const out = [], add = (level, area, where, finding, action) => out.push({ level, area, where, finding, action });
      const aed = (x) => money2(x);
      const avg = K.sx_cpt && K.sx_cpt.value;
      ['sa', 'st'].forEach((k) => {
        const n = NAME[k], sp = K[k + '_spend'] || {}, cpt = K[k + '_cpt'] || {}, ctr = K[k + '_ctr'] || {}, cpm = K[k + '_cpm'] || {};
        if (!sp.value && sp.prev) add('bad', n, 'Account', 'No spend in this period, but there was ' + aed(sp.prev) + ' before.', 'Check billing, payment limit and campaign status in Ads Manager.');
        if (sp.value && !(K[k + '_total'] || {}).value && sp.value >= 50) add('bad', n, 'Account', 'Spent ' + aed(sp.value) + ' with no leads or WhatsApp conversations.', 'Check the lead form and WhatsApp number, and the campaign set-up.');
        if (cpt.change_pct != null && cpt.change_pct >= 25) add('warn', n, 'Account', 'Cost per enquiry up ' + Z.num(cpt.change_pct, 0) + '% (' + aed(cpt.prev) + ' → ' + aed(cpt.value) + ').', 'Find the campaign that got dearer and move budget to the cheapest one.');
        if (cpt.change_pct != null && cpt.change_pct <= -20) add('good', n, 'Account', 'Cost per enquiry down ' + Z.num(-cpt.change_pct, 0) + '% (' + aed(cpt.prev) + ' → ' + aed(cpt.value) + ').', 'Note what changed and keep it running.');
        if (ctr.change_pct != null && ctr.change_pct <= -20) add('warn', n, 'Account', 'Link CTR down ' + Z.num(-ctr.change_pct, 0) + '%.', 'Ads are tiring: launch new hooks and offers.');
        if (cpm.change_pct != null && cpm.change_pct >= 25) add('warn', n, 'Account', 'CPM up ' + Z.num(cpm.change_pct, 0) + '% (' + aed(cpm.prev) + ' → ' + aed(cpm.value) + ').', 'Auction got costlier: refresh creatives or widen the audience.');
      });
      const a = (K.sa_cpt || {}).value, b = (K.st_cpt || {}).value;
      if (a && b && Math.max(a, b) >= Math.min(a, b) * 1.5) {
        const dear = a > b ? 'sa' : 'st', cheap = a > b ? 'st' : 'sa';
        add('warn', 'Both accounts', 'Accounts', NAME[dear] + ' pays ' + aed(Math.max(a, b)) + ' per enquiry, ' + NAME[cheap] + ' ' + aed(Math.min(a, b)) + '.', 'Look at what works in ' + NAME[cheap] + ' (offer, audience, creative) and try it in ' + NAME[dear] + '.');
      }
      const spend = (K.sx_spend || {}).value || 0;
      camps.forEach((c) => {
        if (c.type === TYPE_NAME.other) return;
        const share = spend ? c.raw / spend : 0;
        if (!c.total && avg && c.raw >= Math.max(3 * avg, 50)) add('bad', c.acct, c.name, 'Spent ' + aed(c.raw) + ' with no enquiry.', 'Pause it or change the offer and creative.');
        else if (avg && share >= 0.1 && c.cpt >= avg * 1.5) add('warn', c.acct, c.name, 'Cost per enquiry ' + aed(c.cpt) + ', ' + Z.num((c.cpt / avg - 1) * 100, 0) + '% above the average ' + aed(avg) + ', on ' + Z.num(share * 100, 0) + '% of spend.', 'Cut its budget 20–30% or refresh its ads.');
        else if (avg && share >= 0.1 && c.cpt && c.cpt <= avg * 0.75) add('good', c.acct, c.name, 'Cost per enquiry ' + aed(c.cpt) + ', ' + Z.num((1 - c.cpt / avg) * 100, 0) + '% below the average ' + aed(avg) + '.', 'Scale candidate: raise its budget 15–20%.');
      });
      [[saAds, 'sa'], [stAds, 'st']].forEach(([ads, k]) => (ads || []).forEach((ad) => {
        if (window.SKY && typeOf(k, ad.campaign_id) === 'other') return;
        if (!((ad.lead || 0) + (ad.chats || 0)) && avg && (ad.spend || 0) >= Math.max(3 * avg, 50)) add('bad', NAME[k], ad.name, 'Ad spent ' + aed(ad.spend) + ' with no enquiry.', 'Pause this ad and replace the creative.');
      }));
      if (!out.some((x) => x.level !== 'good')) add('good', 'Both accounts', 'Account', 'No anomalies found by the checks.', 'Keep the daily routine going.');
      const order = { bad: 0, warn: 1, good: 2 };
      return out.sort((x, y) => order[x.level] - order[y.level]).map((x, i) => ({ id: 'a' + (i + 1), ...x }));
    }
  });
  dash.calc('sky_alert_levels', {
    inputs: ['sky_alerts'], title: 'Sky Sham: checks by colour', description: 'How many checks came out red (act now), amber (watch) and green (good).',
    fn: (alerts) => ['bad', 'warn', 'good'].map((level) => ({ level, count: (alerts || []).filter((x) => x.level === level).length }))
  });

  // ---------- drawings ----------
  const C = Z;
  const st = { f: 'status', fmt: (v) => C.status(v), cls: (v) => C.stCls(v) };
  const acctCol = { f: 'acct', cls: (v) => 'sky-acct sky-' + (v === 'Sky Tours' ? 'st' : 'sa') };
  dash.draw('sky_camp_tbl', (tb) => {
    const mkt = tb.dataset.mode === 'mkt';
    C.table(tb, 'sky_camp', [acctCol, { f: 'name', wide: true, wrap: true }, { f: 'type' }, st,
      ...(mkt ? [{ f: 'daily_budget', num: true, fmt: (v) => (v == null ? '—' : C.inr(v)) }] : []),
      { f: 'spend', num: true, fmt: (v) => C.inr(v) }, ...(mkt ? [{ f: 'share', num: true, fmt: (v) => C.pct(v), bar: '#0866ff' }] : []),
      { f: 'leads', num: true, fmt: (v) => C.num(v) }, { f: 'chats', num: true, fmt: (v) => C.num(v) }, { f: 'total', num: true, fmt: (v) => C.num(v) },
      { f: 'cpt', num: true, fmt: (v) => money2(v) },
      ...(mkt ? [{ f: 'ctr', num: true, fmt: (v) => C.pct(v, 2) }, { f: 'cpm', num: true, fmt: (v) => C.inr(v, 2) }] : [])
    ], 'id');
  });
  dash.draw('sky_acct_tbl', (tb) => {
    const mkt = tb.dataset.mode === 'mkt';
    const chg = { f: 'cpt_chg', num: true, fmt: (v) => (v == null ? '—' : (v > 0 ? '+' : '') + C.num(v, 1) + '%'), cls: (v) => (v == null ? '' : v > 0 ? 'z-bad' : v < 0 ? 'z-good' : '') };
    C.table(tb, 'sky_acct', [{ f: 'acct', wide: true, cls: (v, r) => (r.id === 'sx' ? 'sky-total' : 'sky-acct sky-' + r.id) },
      { f: 'spend', num: true, fmt: (v) => C.inr(v) }, { f: 'share', num: true, fmt: (v) => C.pct(v), bar: '#0866ff' },
      { f: 'total', num: true, fmt: (v) => C.num(v) }, { f: 'cpt', num: true, fmt: (v) => money2(v) },
      { f: 'leads', num: true, fmt: (v) => C.num(v) }, ...(mkt ? [{ f: 'cpl', num: true, fmt: (v) => money2(v) }] : []),
      { f: 'convs', num: true, fmt: (v) => C.num(v) }, ...(mkt ? [{ f: 'cpchat', num: true, fmt: (v) => money2(v) }, { f: 'ctr', num: true, fmt: (v) => C.pct(v, 2) },
        { f: 'cpc', num: true, fmt: (v) => C.inr(v, 2) }, { f: 'cpm', num: true, fmt: (v) => C.inr(v, 2) }, chg] : [])
    ], 'id');
  });
  dash.draw('sky_budget_tbl', (tb) => C.table(tb, 'sky_budget', [acctCol, { f: 'name', wide: true }, { f: 'level' },
    { f: 'daily_budget', num: true, fmt: (v) => (v == null ? '—' : C.inr(v)) }, { f: 'share', num: true, fmt: (v) => C.pct(v), bar: '#0866ff' },
    { f: 'lifetime_budget', num: true, fmt: (v) => (v == null ? '—' : C.inr(v)) }], 'id'));
  const bkCols = (first) => [{ f: first, wide: true }, { f: 'spend', num: true, fmt: (v) => C.inr(v) }, { f: 'share', num: true, fmt: (v) => C.pct(v), bar: '#0866ff' },
    { f: 'total', num: true, fmt: (v) => C.num(v) }, { f: 'cpt', num: true, fmt: (v) => money2(v) }, { f: 'ctr', num: true, fmt: (v) => C.pct(v, 2) }];
  dash.draw('sky_ag_tbl', (tb) => C.table(tb, 'sky_ag', bkCols('segment'), 'segment'));
  dash.draw('sky_place_tbl', (tb) => C.table(tb, 'sky_place', bkCols('placement'), 'placement'));
  dash.draw('sky_geo_tbl', (tb) => C.table(tb, 'sky_geo', bkCols('region'), 'region', 15));

  // small trend: spend bars + enquiries line (own axis), for one account (data-part sa / st) or both (sx)
  dash.draw('sky_trend', (el) => {
    const d = dash.data('sky_daily'), k = el.dataset.part || 'sx';
    Z.loadState(el, d.status);
    if (d.status !== 'ok') return;
    const rows = (d.data || []).map((r) => ({ day: r.day, spend: r[k + '_spend'], res: r[k + '_res'] })).filter((r) => r.spend > 0 || r.res > 0);
    if (!rows.length) { const p = document.createElement('p'); p.className = 'z-empty'; p.textContent = 'Nothing spent in these dates.'; el.replaceChildren(p); return; }
    const big = el.dataset.size === 'big';
    const W = Math.max(240, (el.clientWidth || 360) - 20), H = big ? 220 : 150, L = 8, R = 8;
    const ys = d3.scaleLinear().domain([0, (d3.max(rows, (r) => r.spend) || 1) * 1.1]).range([H - 22, 8]);
    const yr = d3.scaleLinear().domain([0, (d3.max(rows, (r) => r.res) || 1) * 1.15]).range([H - 22, 8]);
    const x = d3.scaleBand().domain(rows.map((r) => r.day)).range([L, W - R]).padding(0.3);
    const cx = (r) => x(r.day) + x.bandwidth() / 2;
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Daily spend as bars and enquiries as a line');
    svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (r) => x(r.day)).attr('width', x.bandwidth())
      .attr('y', (r) => ys(r.spend)).attr('height', (r) => Math.max(0, ys(0) - ys(r.spend))).attr('rx', 3).attr('fill', '#9ec5ff');
    if (rows.length > 1) svg.append('path').datum(rows).attr('fill', 'none').style('stroke', '#0866ff').attr('stroke-width', 2).attr('d', d3.line().x(cx).y((r) => yr(r.res)));
    svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', cx).attr('cy', (r) => yr(r.res)).attr('r', 3.5).style('fill', '#0866ff');
    const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(W / 56))));
    svg.append('g').selectAll('text').data(rows.filter((r, i) => i % every === 0)).join('text').attr('class', 'z-axis')
      .attr('x', cx).attr('y', H - 6).attr('text-anchor', 'middle').text((r) => d3.utcFormat('%-d %b')(new Date(r.day + 'T00:00:00Z')));
    const legend = document.createElement('div'); legend.className = 'z-legend';
    [['Spend', '#9ec5ff'], ['Enquiries (leads + WhatsApp)', '#0866ff']].forEach(([label, c]) => { const s = document.createElement('span'), i = document.createElement('i'); i.style.background = c; s.append(i, document.createTextNode(label)); legend.append(s); });
    const box = document.createElement('div'); box.className = 'z-chartbox'; box.append(svg.node());
    const tip = document.createElement('div'); tip.className = 'z-tip'; tip.hidden = true; box.append(tip);
    svg.append('rect').attr('width', W).attr('height', H).attr('fill', 'transparent')
      .on('mousemove', (ev) => {
        const [mx] = d3.pointer(ev); let best = rows[0];
        rows.forEach((r) => { if (Math.abs(cx(r) - mx) < Math.abs(cx(best) - mx)) best = r; });
        tip.replaceChildren();
        const b = document.createElement('b'); b.textContent = C.day(best.day); tip.append(b);
        ['Spend: ' + C.inr(best.spend), 'Enquiries: ' + C.num(best.res), 'Cost per enquiry: ' + (best.res ? money2(best.spend / best.res) : '—')].forEach((t) => { const dv = document.createElement('div'); dv.textContent = t; tip.append(dv); });
        tip.hidden = false; tip.style.left = Math.min(Math.max(0, cx(best) + 12), W - 170) + 'px'; tip.style.top = '10px';
      })
      .on('mouseleave', () => { tip.hidden = true; });
    el.replaceChildren(legend, box);
  });
})();
