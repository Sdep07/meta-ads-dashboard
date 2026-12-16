// ===== MARS share view: runs the dashboard's own scripts on a saved copy of the Meta data =====
// data.json holds one row per campaign / ad set / ad per day. For the dates picked on the page,
// this file adds those days up and hands each script the same answer shape Meta Ads gives.
window.dash = (() => {
  let S = null, params = {}, ver = 0, timer = null;
  const loaders = {}, calcs = {}, draws = {}, onDataFns = [], memo = new Map();
  const FIXED = new Set(['daily_budget', 'lifetime_budget', 'frequency', 'reach', 'ctr', 'cpm', 'purchase_roas', 'cost_per_omni_purchase']);

  // ---------- reading the saved rows ----------
  const inRange = (key, a, b) => (S[key] ? S[key].rows.filter((r) => r.date_start >= a && r.date_start <= b) : []);
  const attrs = (key, id) => (S[key] && S[key].attrs[id]) || {};
  const resObj = (pair) => (!pair ? null : pair[1] == null ? { indicator: pair[0], value: 'Not available' } : { indicator: pair[0], values: [{ value: String(pair[1]) }] });
  const expand = (key, r) => {
    const o = Object.assign({}, attrs(key, r.id), r);
    if (r.results) o.results = resObj(r.results);
    if (r.result_values) o.result_values = resObj(r.result_values);
    return o;
  };
  // add up rows of one entity (or all rows when byId is false)
  const sumRows = (key, rows, since) => {
    const out = { date_start: since };
    const res = {}, rv = {};
    let last = '';
    rows.forEach((r) => {
      for (const [k, v] of Object.entries(r)) {
        if (k === 'id' || k === 'date_start') continue;
        if (k === 'results' || k === 'result_values') {
          if (!v) continue;
          const bag = k === 'results' ? res : rv, ind = v[0] || '';
          const b = bag[ind] || (bag[ind] = { n: 0, has: false, last: '' });
          if (v[1] != null) { b.n += v[1]; b.has = true; }
          if (r.date_start >= b.last) b.last = r.date_start;
          continue;
        }
        if (typeof v !== 'number') continue;
        if (FIXED.has(k)) { if (r.date_start >= last) out[k] = v; continue; }
        out[k] = (out[k] || 0) + v;
      }
      if (r.date_start >= last) last = r.date_start;
    });
    const pick = (bag) => {
      const keys = Object.keys(bag);
      if (!keys.length) return null;
      keys.sort((a, b) => (bag[b].last > bag[a].last ? 1 : bag[b].last < bag[a].last ? -1 : bag[b].n - bag[a].n));
      const k = keys[0];
      return resObj([k || null, bag[k].has ? +bag[k].n.toFixed(4) : null]);
    };
    const r1 = pick(res), r2 = pick(rv);
    if (r1) out.results = r1;
    if (r2) out.result_values = r2;
    return out;
  };
  const byEntity = (key, a, b, limit) => {
    const g = {};
    inRange(key, a, b).forEach((r) => { (g[r.id] || (g[r.id] = [])).push(r); });
    let rows = Object.entries(g).map(([id, list]) => Object.assign({ id }, attrs(key, id), sumRows(key, list, a)));
    rows = rows.filter((r) => (r.amount_spent || 0) > 0).sort((x, y) => (y.amount_spent || 0) - (x.amount_spent || 0));
    return limit ? rows.slice(0, limit) : rows;
  };
  const perDay = (key, a, b) => inRange(key, a, b).map((r) => expand(key, r));
  const whole = (key, a, b) => [sumRows(key, inRange(key, a, b), a)];
  const monthToDate = (key) => { const m = S.meta.asof.slice(0, 8) + '01'; return [{ amount_spent: inRange(key, m, S.meta.asof).reduce((t, r) => t + (r.amount_spent || 0), 0) }]; };
  const ans = (list) => ({ ad_entities: list });
  const partsOf = (key) => { for (const g of (S && S.meta && S.meta.groups) || []) for (const a of g.accounts || []) if (a.key === key) return a.parts || []; return []; };
  const P = () => params;
  // e-commerce brands share one layout: z = Zayma, h = Hokipo, w = Whimsy Beauty, m = Maayam (picked by the client menu)
  const EC = () => (params.ec && S[params.ec + '_cd'] ? params.ec : '_none');

  // dataset id -> answer for the dates on screen
  const SRC = {
    acct: () => ans(whole(EC() + '_cd', P().since, P().until)),
    acct_prev: () => ans(whole(EC() + '_cd', P().psince, P().puntil)),
    campaigns: () => ans(byEntity(EC() + '_cd', P().since, P().until, 50)),
    daily: () => {
      const g = {};
      inRange(EC() + '_cd', P().tsince, P().until).forEach((r) => { (g[r.date_start] || (g[r.date_start] = [])).push(r); });
      return ans(Object.entries(g).map(([d, list]) => sumRows(EC() + '_cd', list, d)));
    },
    // Accounts with category filters on Creative winners (creative.js CATS) get every ad that spent, so a
    // category is not cut short by the top-50 limit; 'All' still shows the top 50 by spend.
    z_ads: () => ans(byEntity(EC() + '_ad', P().since, P().until, EC() === 'hokipo' ? 0 : 50)),
    z_budg_c: () => ans(S[EC() + '_bc'] || []), z_budg_a: () => ans(S[EC() + '_ba'] || []),
    b_adsets: () => ans(byEntity('b_sd', P().since, P().until)),
    b_adsets_prev: () => ans(byEntity('b_sd', P().psince, P().puntil)),
    b_camp: () => ans(byEntity('b_cd', P().since, P().until)),
    b_daily: () => ans(perDay('b_cd', P().tsince, P().until)),
    b_ads: () => ans(byEntity(EC() + '_ad', P().since, P().until, 50)),
    b_budg_c: () => ans(S[EC() + '_bc'] || []), b_budg_a: () => ans(S[EC() + '_ba'] || []),
    sa_camp: () => ans(byEntity('sa_cd', P().since, P().until)),
    st_camp: () => ans(byEntity('st_cd', P().since, P().until)),
    sa_camp_prev: () => ans(byEntity('sa_cd', P().psince, P().puntil)),
    st_camp_prev: () => ans(byEntity('st_cd', P().psince, P().puntil)),
    sa_daily: () => ans(perDay('sa_cd', P().tsince, P().until)),
    st_daily: () => ans(perDay('st_cd', P().tsince, P().until)),
    sa_mtd: () => ans(monthToDate('sa_cd')), st_mtd: () => ans(monthToDate('st_cd')),
    sa_ads: () => ans(byEntity('sa_ad', P().since, P().until, 50)),
    st_ads: () => ans(byEntity('st_ad', P().since, P().until, 50)),
    sa_budg_c: () => ans(S.sa_bc), sa_budg_a: () => ans(S.sa_ba),
    st_budg_c: () => ans(S.st_bc), st_budg_a: () => ans(S.st_ba)
  };
  ['z', 'b', 'sa', 'st'].forEach((p) => { SRC[p + '_cr'] = () => ({ ad_creatives: [] }); SRC[p + '_vid'] = () => ({ ad_videos: [] }); });
  // Marketer view: ads for the creative table; age/placement/region tables cover a fixed saved window (S.bk_range)
  SRC.ads = () => ans(byEntity(EC() + '_ad', P().since, P().until, 50));
  // Warning: control leakage always looks at the last 7 full days (ending yesterday)
  const last7 = () => { const y = new Date(Date.parse(S.meta.asof + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10); return [new Date(Date.parse(y + 'T00:00:00Z') - 6 * 864e5).toISOString().slice(0, 10), y]; };
  SRC.ads7 = () => { const [a, b] = last7(); return ans(byEntity(EC() + '_ad', a, b)); };
  SRC.acct7 = () => { const [a, b] = last7(); return ans(whole(EC() + '_cd', a, b)); };
  const bk = (k) => () => ans(((S.bk && S.bk[k]) || []).map((r) => {
    const o = Object.assign({}, r);
    if (r.results) o.results = resObj(r.results);
    if (r.result_values) o.result_values = resObj(r.result_values);
    return o;
  }));
  Object.assign(SRC, {
    agegender: () => bk(EC() + '_ag')(), placements: () => bk(EC() + '_place')(), regions: () => bk(EC() + '_geo')(),
    b_agegender: bk('b_ag'), b_placements: bk('b_place'), b_regions: bk('b_geo'),
    sa_ag: bk('sa_ag'), st_ag: bk('st_ag'), sa_place: bk('sa_place'), st_place: bk('st_place'), sa_geo: bk('sa_geo'), st_geo: bk('st_geo')
  });
  // Zayma reach and frequency are saved only for the preset date ranges (they cannot be added up day by day)
  const withReach = (a, b) => { const r = whole(EC() + '_cd', a, b); const R = S[EC() + '_reach']; const m = R && R[a + '|' + b]; if (m) { r[0].reach = m[0]; r[0].frequency = m[1]; } return ans(r); };
  SRC.acct = () => withReach(P().since, P().until);
  SRC.acct_prev = () => withReach(P().psince, P().puntil);

  const ok = (data) => ({ status: 'ok', data, message: null, refreshing: false, truncated: false, meta: null, columns: Array.isArray(data) && data[0] && typeof data[0] === 'object' ? Object.keys(data[0]) : [] });
  const data = (id) => {
    if (!S) return { status: 'loading', data: calcs[id] ? null : [], columns: [] };
    const k = ver + '|' + id;
    if (memo.has(k)) return memo.get(k);
    let out;
    try {
      if (calcs[id]) {
        const ins = calcs[id].inputs.map((i) => data(i));
        const bad = ins.find((d) => d.status !== 'ok');
        out = bad ? { status: bad.status, data: null, message: bad.message, columns: [] } : ok(calcs[id].fn(...ins.map((d) => d.data)));
      } else if (id === 'thumbs') out = ok(S.thumbs || []);
      else if (SRC[id]) {
        const answer = SRC[id]();
        if (loaders[id]) { const r = loaders[id].fn({ answer }); out = ok(r && 'data' in r ? r.data : r); }
        else out = ok(answer.ad_entities || []);
      } else out = ok([]);
    } catch (e) {
      console.error('dataset ' + id, e);
      out = { status: 'error', data: calcs[id] ? null : [], message: String(e && e.message), columns: [] };
    }
    memo.set(k, out);
    return out;
  };

  // ---------- drawing ----------
  const runDraw = (name) => {
    const fn = draws[name];
    if (!fn) return;
    document.querySelectorAll('[data-draw="' + name + '"]').forEach((el) => { try { fn(el); } catch (e) { console.error('draw ' + name, e); } });
  };
  const render = () => {
    timer = null;
    if (!S) return;
    Object.keys(draws).forEach(runDraw);
    onDataFns.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
  };
  const later = () => { if (!timer) timer = setTimeout(render, 0); };
  let lastW = 0;
  window.addEventListener('resize', () => { const w = window.innerWidth; if (Math.abs(w - lastW) > 30) { lastW = w; clearTimeout(window.__rz); window.__rz = setTimeout(render, 150); } });

  return {
    load(snap) { S = snap; memo.clear(); ver++; later(); },
    snap: () => S,
    // a client with several ad accounts (menu entry with parts, e.g. Sky Sham) uses its first account's currency
    cur() { const c = S && S.meta && S.meta.cur && (S.meta.cur[EC()] || S.meta.cur[partsOf(params.ec)[0]]); const m = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', LKR: 'Rs ', SAR: 'SAR ' }; return c ? (m[c] || c + ' ') : '₹'; },
    data,
    // a dataset added after the first drawing: forget saved answers so it is worked out
    calc(id, spec) { calcs[id] = spec; ver++; memo.clear(); later(); },
    loader(id, spec) { loaders[id] = spec; ver++; memo.clear(); later(); },
    draw(name, fn) { if (fn) { draws[name] = fn; later(); } else runDraw(name); },
    onData(fn) { onDataFns.push(fn); later(); },
    params: () => Object.assign({}, params),
    setParams(obj) {
      let changed = false;
      for (const [k, v] of Object.entries(obj)) if (JSON.stringify(params[k]) !== JSON.stringify(v)) { params[k] = v; changed = true; }
      if (changed) { ver++; memo.clear(); later(); }
    },
    resetParams() {},
    refresh() {},
    setLink(name) { try { history.replaceState(null, '', '#' + name); } catch (e) { /* not allowed here */ } },
    colors: ['#0866ff', '#0a3d91', '#5b9bff', '#9ec5ff', '#1c2b33', '#31a24c', '#e41e3f']
  };
})();
