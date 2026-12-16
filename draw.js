window.Z = (() => {
  const num = (v, d = 0) => (v == null ? '—' : new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }).format(v));
  const inr = (v, d = 0) => (v == null ? '—' : dash.cur() + num(v, d));
  const pct = (v, d = 1) => (v == null ? '—' : num(v, d) + '%');
  const x = (v) => (v == null ? '—' : num(v, 2) + '×');
  const status = (s) => ({ ACTIVE: 'Active', PAUSED: 'Paused', ADSET_PAUSED: 'Ad set paused', CAMPAIGN_PAUSED: 'Campaign paused', WITH_ISSUES: 'Issues', ARCHIVED: 'Archived', DELETED: 'Deleted', IN_PROCESS: 'In process' })[s] || s || '—';
  const KPI = {
    spend: { f: (v) => inr(v), g: 0 }, revenue: { f: (v) => inr(v), g: 1 }, roas: { f: x, g: 1 }, purchases: { f: (v) => num(v), g: 1 },
    cpp: { f: (v) => inr(v), g: -1 }, aov: { f: (v) => inr(v), g: 1 }, impressions: { f: (v) => num(v), g: 1 }, reach: { f: (v) => num(v), g: 1 },
    link_clicks: { f: (v) => num(v), g: 1 }, ctr: { f: (v) => pct(v, 2), g: 1 }, cpc: { f: (v) => inr(v, 2), g: -1 }, cpm: { f: (v) => inr(v), g: -1 },
    frequency: { f: (v) => num(v, 2), g: -1 }, lpv: { f: (v) => num(v), g: 1 }, atc: { f: (v) => num(v), g: 1 }, checkouts: { f: (v) => num(v), g: 1 },
    lpv_rate: { f: (v) => pct(v, 1), g: 1 }, atc_rate: { f: (v) => pct(v, 1), g: 1 }, cvr: { f: (v) => pct(v, 2), g: 1 },
    all_spend: { f: (v) => inr(v), g: 0 }, p_spend: { f: (v) => inr(v), g: 0 }, p_orders: { f: (v) => num(v), g: 1 }, p_rev: { f: (v) => inr(v), g: 1 },
    p_roas: { f: x, g: 1 }, p_cpo: { f: (v) => inr(v), g: -1 }, p_aov: { f: (v) => inr(v), g: 1 }, p_lpv: { f: (v) => num(v), g: 1 },
    p_cvr: { f: (v) => pct(v, 2), g: 1 }, p_ctr: { f: (v) => pct(v, 2), g: 1 },
    s_spend: { f: (v) => inr(v), g: 0 }, s_leads: { f: (v) => num(v), g: 1 }, s_cpl: { f: (v) => inr(v), g: -1 }, s_chats: { f: (v) => num(v), g: 1 },
    s_cpchat: { f: (v) => inr(v), g: -1 }, s_contacts: { f: (v) => num(v), g: 1 }, s_cpcontact: { f: (v) => inr(v), g: -1 }, s_ctr: { f: (v) => pct(v, 2), g: 1 },
    s_ql: { f: (v) => num(v), g: 1 }, s_cpql: { f: (v) => inr(v), g: -1 }, s_qlrate: { f: (v) => pct(v, 1), g: 1 }, s_appt: { f: (v) => num(v), g: 1 },
    s_visit: { f: (v) => num(v), g: 1 }, s_won: { f: (v) => num(v), g: 1 },
    g_spend: { f: (v) => inr(v), g: 0 }, g_submits: { f: (v) => num(v), g: 1 }, g_cps: { f: (v) => inr(v), g: -1 }, g_ctr: { f: (v) => pct(v, 2), g: 1 },
    g_lpview: { f: (v) => num(v), g: 1 }, g_kit: { f: (v) => num(v), g: 1 }, g_rate: { f: (v) => pct(v, 1), g: 1 }
  };
  const ymd = (s) => new Date(s + 'T00:00:00Z');
  const day = (s) => d3.utcFormat('%-d %b %Y')(ymd(s));
  const range = (a, b) => (a === b ? day(a) : d3.utcFormat('%-d %b')(ymd(a)) + ' – ' + day(b));
  const msgRow = (n, text) => {
    const tr = document.createElement('tr'), td = document.createElement('td');
    td.colSpan = n; td.className = 'z-empty'; td.textContent = text; tr.append(td); return tr;
  };
  const loadState = (el, st) => { el.classList.toggle('dash-skeleton', st === 'loading'); };
  const PAL = ['#0866ff', '#0a3d91', '#5b9bff', '#9ec5ff', '#1c2b33', '#31a24c', '#e41e3f'];
  const roasCls = (v) => (v == null ? '' : v < 1 ? 'z-roas-bad' : v >= 3 ? 'z-roas-good' : 'z-roas-mid');
  const stCls = (s) => (s === 'ACTIVE' ? 'z-st z-st-on' : 'z-st z-st-off');
  const table = (tbody, src, cols, key, limit) => {
    const d = dash.data(src);
    if (d.status !== 'ok') {
      tbody.replaceChildren(msgRow(cols.length, d.status === 'loading' ? 'Loading…' : d.status === 'error' ? 'This table did not load.' : '—'));
      return;
    }
    const rows = (d.data || []).slice(0, limit || 1000);
    if (!rows.length) { tbody.replaceChildren(msgRow(cols.length, 'Nothing spent in these dates.')); return; }
    tbody.replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      tr.dataset.key = r[key];
      cols.forEach((c) => {
        const td = document.createElement('td');
        const val = r[c.f];
        const text = c.fmt ? c.fmt(val, r) : val == null ? '—' : String(val);
        if (c.pill) { const sp = document.createElement('span'); sp.className = 'z-roas ' + roasCls(val); sp.textContent = text; td.append(sp); }
        else td.textContent = text;
        if (c.num) td.classList.add('z-num');
        if (c.wide) td.classList.add('z-name');
        if (c.wrap) td.classList.add('z-wrapcell');
        const k = c.cls && c.cls(val, r);
        if (k) td.classList.add(...k.split(' ').filter(Boolean));
        if (c.bar && val != null) {
          const pct = Math.max(0, Math.min(100, Number(val)));
          const hx = c.bar.replace('#', ''), rgb = [0, 2, 4].map((i) => parseInt(hx.slice(i, i + 2), 16)).join(',');
          td.style.background = 'linear-gradient(90deg, rgba(' + rgb + ',0.16) ' + pct + '%, transparent ' + pct + '%)';
        }
        tr.append(td);
      });
      return tr;
    }));
  };
  return { num, inr, pct, x, status, KPI, day, range, loadState, table, roasCls, stCls, PAL };
})();

// ---------- Client picker and Client / Marketer view ----------
(function () {
  // Every account uses the e-commerce layout with its own numbers (menu value = data prefix),
  // except SPLIT_ACCTS: those show the Product / Service / Grow split (berkowits.js),
  // and SKY_ACCTS: one client with two ad accounts, Sky Sham + Sky Tours (sky.js)
  const SPLIT_ACCTS = new Set(['berkowits']);
  const SKY_ACCTS = new Set(['sky']);
  const ACCTS = Array.from(document.querySelectorAll('#z-acct option')).map((o) => o.value);
  const VIEWS = Array.from(new Set(Array.from(document.querySelectorAll('.z-section')).map((s) => s.dataset.view)));
  const wrap = document.querySelector('.z-wrap');
  const charts = ['trend', 'funnel', 'agchart', 'b_trend', 'b_splitbar', 'b_roasbar', 'sky_trend', 'cr_grid'];
  let acct = '', view = VIEWS.includes('client') ? 'client' : VIEWS[0];
  const show = () => {
    document.querySelectorAll('#z-acct').forEach((sel) => { sel.value = acct; });
    const ec = acct, sec = SPLIT_ACCTS.has(acct) ? 'split' : SKY_ACCTS.has(acct) ? 'sky' : 'zayma';
    dash.setParams({ ec });
    if (wrap) { wrap.classList.toggle('z-view-marketer', view === 'marketer'); wrap.dataset.ec = ec; }
    document.querySelectorAll('.z-tab[data-view]').forEach((t) => { const on = t.dataset.view === view; t.classList.toggle('is-on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
    document.querySelectorAll('.z-section').forEach((s) => { s.hidden = s.dataset.acct !== sec || s.dataset.view !== view; });
    charts.forEach((n) => { try { dash.draw(n); } catch (e) { /* not registered yet */ } });
  };
  const link = () => dash.setLink(VIEWS.length > 1 && view !== 'client' ? acct + '-' + view : acct);
  document.querySelectorAll('#z-acct').forEach((sel) => sel.addEventListener('change', () => { acct = sel.value; show(); link(); }));
  document.querySelectorAll('.z-tab[data-view]').forEach((t) => t.addEventListener('click', () => { if (VIEWS.includes(t.dataset.view)) { view = t.dataset.view; show(); link(); } }));
  const fromHash = () => {
    const parts = (location.hash || '').replace('#', '').split('-');
    acct = ACCTS.includes(parts[0]) ? parts[0] : ACCTS[0];
    if (parts[1] && VIEWS.includes(parts[1])) view = parts[1];
    show();
  };
  window.addEventListener('hashchange', fromHash);
  fromHash();
})();

// ---------- Date range (inside the saved days) ----------
(function () {
  const M = dash.snap().meta;
  const add = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const last = add(M.asof, -1); // last full day in the saved copy
  const setPeriod = (since, until) => {
    const len = Math.round((Date.parse(until) - Date.parse(since)) / 864e5) + 1;
    const t14 = add(until, -13);
    dash.setParams({ since, until, psince: add(since, -len), puntil: add(since, -1), tsince: since < t14 ? since : t14 });
  };
  const presets = {
    today: () => [M.asof, M.asof],
    yesterday: () => [last, last],
    last_7d: () => [add(last, -6), last],
    last_14d: () => [add(last, -13), last],
    this_month: () => [last.slice(0, 8) + '01', last]
  };
  const sel = document.querySelectorAll('#z-preset');
  const since = document.querySelectorAll('#z-since'), until = document.querySelectorAll('#z-until');
  const custom = document.querySelectorAll('.z-custom');
  [...since, ...until].forEach((el) => { el.min = M.since; el.max = M.asof; });
  const whole = (el) => el && el.value && el.validity.valid && /^\d{4}-\d{2}-\d{2}$/.test(el.value);
  const fill = () => {
    const p = dash.params();
    since.forEach((el) => { if (document.activeElement !== el) el.value = p.since || ''; });
    until.forEach((el) => { if (document.activeElement !== el) el.value = p.until || ''; });
  };
  fill();
  sel.forEach((s) => s.addEventListener('change', () => {
    const isCustom = s.value === 'custom';
    custom.forEach((c) => { c.hidden = !isCustom; });
    if (!isCustom && presets[s.value]) { const [a, b] = presets[s.value](); setPeriod(a, b); fill(); }
  }));
  const tryCustom = () => {
    const a = since[0], b = until[0];
    if (!whole(a) || !whole(b)) return;
    let s = a.value < M.since ? M.since : a.value, u = b.value > M.asof ? M.asof : b.value;
    if (s > u) return;
    setPeriod(s, u);
  };
  [...since, ...until].forEach((el) => { el.addEventListener('change', tryCustom); el.addEventListener('blur', fill); });
})();

// ---------- Window of the age / placement / region tables ----------
dash.draw('bkrange', (el) => {
  const r = (dash.snap().bk_range || '').split('|');
  el.textContent = r.length === 2 ? 'Age, placement and region tables below cover ' + Z.range(r[0], r[1]) + ' (fixed), not the dates picked above.' : '';
});

// ---------- Last update stamp ----------
// "Updated" badge: click (or hover) shows when the numbers were last saved
dash.draw('asof', (el) => {
  const g = new Date(dash.snap().meta.generated);
  const when = 'Last updated ' + g.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' IST';
  let tip = el.querySelector('.z-asof-tip');
  if (!tip) {
    el.textContent = 'Updated';
    tip = document.createElement('span'); tip.className = 'z-asof-tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
    el.append(tip);
    el.addEventListener('click', (e) => { e.stopPropagation(); tip.hidden = !tip.hidden; el.setAttribute('aria-expanded', tip.hidden ? 'false' : 'true'); });
    document.addEventListener('click', () => { tip.hidden = true; el.setAttribute('aria-expanded', 'false'); });
  }
  tip.textContent = when;
  el.title = when;
});

// ---------- Drawings ----------
dash.draw('period', (el) => {
  const p = dash.params();
  el.textContent = p.since ? Z.range(p.since, p.until) + ' · compared with ' + Z.range(p.psince, p.puntil) : '—';
});

dash.draw('kv', (el) => {
  const d = dash.data(el.dataset.source || 'kpi');
  const m = (el.dataset.where || '').split('=')[1], col = el.dataset.field || 'value';
  Z.loadState(el, d.status);
  el.classList.remove('z-good', 'z-bad', 'z-up', 'z-down');
  if (d.status !== 'ok' || !Array.isArray(d.data)) { el.textContent = '—'; return; }
  const r = d.data.find((x) => x.metric === m), meta = Z.KPI[m];
  if (!r || !meta) { el.textContent = '—'; return; }
  if (col === 'change_pct') {
    const c = r.change_pct;
    if (c == null) { el.textContent = 'no comparison'; return; }
    el.textContent = (c > 0 ? '+' : '') + Z.num(c, 1) + '%';
    if (c > 0) el.classList.add('z-up'); else if (c < 0) el.classList.add('z-down');
    const good = meta.g * c;
    if (good > 0) el.classList.add('z-good');
    else if (good < 0) el.classList.add('z-bad');
    return;
  }
  el.textContent = meta.f(r[col]);
});



dash.draw('lvl', (el) => {
  const d = dash.data(el.dataset.source || 'alert_levels');
  Z.loadState(el, d.status);
  if (d.status !== 'ok' || !Array.isArray(d.data)) { el.textContent = '—'; return; }
  const lv = (el.dataset.where || '').split('=')[1];
  const r = d.data.find((x) => x.level === lv);
  el.textContent = r ? String(r.count) : '—';
});

// KPI strip / tile grid built from data-items="metric|Label[|n];..." (n = no comparison)
const zFill = (el, d, m, col) => {
  el.classList.remove('z-good', 'z-bad', 'z-up', 'z-down');
  if (d.status !== 'ok' || !Array.isArray(d.data)) { el.textContent = '—'; return; }
  const r = d.data.find((x) => x.metric === m), meta = Z.KPI[m];
  if (!r || !meta) { el.textContent = '—'; return; }
  if (col === 'change_pct') {
    const c = r.change_pct;
    if (c == null) { el.textContent = 'no comparison'; return; }
    el.textContent = (c > 0 ? '+' : '') + Z.num(c, 1) + '%';
    if (c > 0) el.classList.add('z-up'); else if (c < 0) el.classList.add('z-down');
    const good = meta.g * c;
    if (good > 0) el.classList.add('z-good'); else if (good < 0) el.classList.add('z-bad');
    return;
  }
  el.textContent = meta.f(r[col]);
};
const zMark = (tag, cls, src, m, col) => {
  const e = document.createElement(tag); if (cls) e.className = cls;
  e.dataset.source = src; e.dataset.field = col; e.dataset.where = 'metric=' + m; return e;
};
const zItems = (el) => (el.dataset.items || '').split(';').filter(Boolean).map((s) => s.split('|'));

dash.draw('kpis', (el) => {
  const src = el.dataset.source, d = dash.data(src), tile = el.dataset.tile || 'z-kpi';
  Z.loadState(el, d.status);
  el.replaceChildren(...zItems(el).map(([m, label, nc]) => {
    const t = document.createElement('div'); t.className = tile;
    const l = document.createElement('span'); l.className = 'z-lbl'; l.textContent = label;
    const v = zMark('span', 'z-big', src, m, 'value'); zFill(v, d, m, 'value');
    let c;
    if (nc) { c = document.createElement('span'); c.className = 'z-chg'; c.textContent = nc === 'n' ? 'no comparison' : nc; }
    else { c = zMark('span', 'z-chg', src, m, 'change_pct'); zFill(c, d, m, 'change_pct'); }
    t.append(l, v, c);
    return t;
  }));
});

dash.draw('eff', (tb) => {
  const src = tb.dataset.source, d = dash.data(src);
  Z.loadState(tb, d.status);
  tb.replaceChildren(...zItems(tb).map(([m, label]) => {
    const tr = document.createElement('tr');
    const td0 = document.createElement('td'); td0.textContent = label; tr.append(td0);
    ['value', 'prev', 'change_pct'].forEach((col) => {
      const td = document.createElement('td'); td.className = 'z-num';
      const s = zMark('span', '', src, m, col); zFill(s, d, m, col); td.append(s); tr.append(td);
    });
    return tr;
  }));
});

const zTip = (box) => { const t = document.createElement('div'); t.className = 'z-tip'; t.hidden = true; box.append(t); return t; };
const zTipShow = (tip, W, px, title, lines) => {
  tip.replaceChildren();
  const b = document.createElement('b'); b.textContent = title; tip.append(b);
  lines.forEach((l) => { const dv = document.createElement('div'); dv.textContent = l; tip.append(dv); });
  tip.hidden = false;
  tip.style.left = Math.min(Math.max(0, px + 12), W - 160) + 'px';
  tip.style.top = '20px';
};
const zMsg = (el, text) => { const p = document.createElement('p'); p.className = 'z-empty'; p.textContent = text; el.replaceChildren(p); };

dash.draw('trend', (el) => {
  const d = dash.data('daily');
  Z.loadState(el, d.status);
  if (d.status !== 'ok') {
    if (d.status === 'error') zMsg(el, 'The daily trend did not load.');
    else if (d.status !== 'loading') el.replaceChildren();
    return;
  }
  const rows = (d.data || []).map((r) => ({ day: r.date_start, spend: Number(r.amount_spent) || 0, revenue: Number(r.omni_purchase_values) || 0, purchases: Number(r.omni_purchase) || 0 }))
    .sort((a, b) => (a.day < b.day ? -1 : 1));
  if (!rows.length) { zMsg(el, 'Nothing spent in these dates.'); return; }
  const SPEND = '#9ec5ff', REV = '#0866ff';
  const W = Math.max(280, (el.clientWidth || 620) - 20), H = 220;
  const maxY = d3.max(rows, (r) => Math.max(r.spend, r.revenue)) || 1;
  const y = d3.scaleLinear().domain([0, maxY * 1.1]).nice().range([H - 28, 10]);
  const ticks = y.ticks(5);
  const fmtTick = (v) => { const c = dash.cur(); return v >= 100000 && c === '₹' ? c + (v / 100000).toFixed(1) + 'L' : v >= 1000 ? c + (v / 1000).toFixed(0) + 'k' : c + v; };
  const left = 10 + d3.max(ticks, (t) => fmtTick(t).length) * 7;
  const x = d3.scaleBand().domain(rows.map((r) => r.day)).range([left + 4, W - 8]).padding(rows.length === 1 ? 0.6 : 0.3);
  const cx = (r) => x(r.day) + x.bandwidth() / 2;
  const svg = d3.create('svg').attr('width', W).attr('height', H).attr('role', 'img')
    .attr('aria-label', 'Daily ad spend as bars and sales as a line for the selected dates');
  const defs = svg.append('defs');
  const g = defs.append('linearGradient').attr('id', 'zSpendGrad').attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
  g.append('stop').attr('offset', '0%').attr('stop-color', '#c2daff');
  g.append('stop').attr('offset', '100%').attr('stop-color', SPEND);
  const a = defs.append('linearGradient').attr('id', 'zRevArea').attr('x1', 0).attr('x2', 0).attr('y1', 0).attr('y2', 1);
  a.append('stop').attr('offset', '0%').attr('stop-color', REV).attr('stop-opacity', 0.28);
  a.append('stop').attr('offset', '100%').attr('stop-color', REV).attr('stop-opacity', 0);
  svg.append('g').selectAll('line').data(ticks).join('line')
    .attr('x1', left).attr('x2', W - 8).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(ticks).join('text').attr('class', 'z-axis')
    .attr('x', left - 6).attr('y', (t) => y(t) + 4).attr('text-anchor', 'end').text(fmtTick);
  const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor((W - left) / 64))));
  svg.append('g').selectAll('text').data(rows.filter((r, i) => i % every === 0)).join('text').attr('class', 'z-axis')
    .attr('x', cx).attr('y', H - 8).attr('text-anchor', 'middle').text((r) => d3.utcFormat('%-d %b')(new Date(r.day + 'T00:00:00Z')));
  const sel = rows.filter((r) => { const p = dash.params(); return p.since && r.day >= p.since && r.day <= p.until; });
  if (sel.length && sel.length < rows.length) svg.append('rect').attr('x', x(sel[0].day) - x.step() * x.paddingInner() / 2).attr('width', x(sel[sel.length - 1].day) - x(sel[0].day) + x.step()).attr('y', 6).attr('height', H - 34).attr('fill', '#e7f0ff');
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (r) => x(r.day)).attr('width', x.bandwidth()).attr('y', (r) => y(r.spend)).attr('height', (r) => Math.max(0, y(0) - y(r.spend)))
    .attr('rx', Math.min(6, x.bandwidth() / 3)).attr('fill', 'url(#zSpendGrad)');
  if (rows.length > 1) {
    svg.append('path').datum(rows).attr('fill', 'url(#zRevArea)')
      .attr('d', d3.area().x(cx).y0(y(0)).y1((r) => y(r.revenue)));
    svg.append('path').datum(rows).attr('fill', 'none').style('stroke', REV).attr('stroke-width', 2.5)
      .attr('d', d3.line().x(cx).y((r) => y(r.revenue)));
  }
  svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', cx).attr('cy', (r) => y(r.revenue))
    .attr('r', rows.length > 20 ? 3 : 5).style('fill', REV).style('stroke', 'var(--color-panel)').attr('stroke-width', 2);
  const legend = document.createElement('div'); legend.className = 'z-legend';
  [['Spend', SPEND], ['Sales', REV]].forEach(([label, c]) => {
    const s = document.createElement('span'), dot = document.createElement('i');
    dot.style.background = c; s.append(dot, document.createTextNode(label)); legend.append(s);
  });
  const box = document.createElement('div'); box.className = 'z-chartbox'; box.append(svg.node());
  const tip = zTip(box);
  svg.append('rect').attr('x', left).attr('y', 0).attr('width', W - left).attr('height', H).attr('fill', 'transparent')
    .on('mousemove', (ev) => {
      const [mx] = d3.pointer(ev);
      let best = rows[0];
      rows.forEach((r) => { if (Math.abs(cx(r) - mx) < Math.abs(cx(best) - mx)) best = r; });
      zTipShow(tip, W, cx(best), Z.day(best.day), ['Spend: ' + Z.inr(best.spend), 'Sales: ' + Z.inr(best.revenue), 'ROAS: ' + (best.spend ? Z.x(best.revenue / best.spend) : '—'), 'Orders: ' + Z.num(best.purchases)]);
    })
    .on('mouseleave', () => { tip.hidden = true; });
  const parts = [legend, box];
  const p = dash.params();
  if (p.since && rows[0].day < p.since) { const n = document.createElement('p'); n.className = 'z-note'; n.textContent = 'Showing the last 14 days so the trend is visible; the numbers above are for ' + Z.range(p.since, p.until) + ' (shaded).'; parts.push(n); }
  el.replaceChildren(...parts);
});

dash.draw('funnel', (el) => {
  const src = el.dataset.source || 'funnel';
  const d = dash.data(src);
  Z.loadState(el, d.status);
  if (d.status !== 'ok' || !Array.isArray(d.data)) {
    if (d.status === 'error') zMsg(el, 'The funnel did not load.');
    return;
  }
  const cols = ['#0a3d91', '#0b4fc0', '#0866ff', '#3d8bff', '#73abff', '#a8ccff'];
  const max = d3.max(d.data, (r) => r.count) || 1;
  el.replaceChildren(...d.data.map((r, i) => {
    const c = cols[i % cols.length];
    const row = document.createElement('div'); row.className = 'z-frow';
    const lab = document.createElement('div'); lab.className = 'z-flab';
    const dot = document.createElement('span'); dot.className = 'z-fdot'; dot.style.background = c;
    lab.append(dot, document.createTextNode(r.stage));
    const barWrap = document.createElement('div'); barWrap.className = 'z-fbarwrap';
    const bar = document.createElement('div'); bar.className = 'z-fbar';
    bar.style.width = Math.max(2, Math.sqrt(r.count / max) * 100) + '%';
    bar.style.background = c;
    barWrap.append(bar);
    const val = document.createElement('div'); val.className = 'z-fval';
    const n = document.createElement('span'); n.textContent = Z.num(r.count);
    n.dataset.source = src; n.dataset.field = 'count'; n.dataset.row = String(i);
    val.append(n);
    if (r.step_rate != null) {
      const s = document.createElement('span'); s.className = 'z-fstep'; s.textContent = Z.pct(r.step_rate);
      s.dataset.source = src; s.dataset.field = 'step_rate'; s.dataset.row = String(i);
      val.append(s);
    }
    row.append(lab, barWrap, val);
    return row;
  }));
});

dash.draw('agchart', (el) => {
  const d = dash.data(el.dataset.source || 'ag');
  Z.loadState(el, d.status);
  if (d.status !== 'ok' || !Array.isArray(d.data)) {
    if (d.status === 'error') zMsg(el, 'This chart did not load.');
    return;
  }
  const rows = d.data.filter((r) => r.gender === 'Women' || r.gender === 'Men');
  if (!rows.length) { zMsg(el, 'Nothing spent in these dates.'); return; }
  const ages = [...new Set(rows.map((r) => r.age))].sort();
  const genders = ['Women', 'Men'];
  const GC = { Women: '#0866ff', Men: '#9ec5ff' };
  const W = Math.max(280, (el.clientWidth || 520) - 20), H = 220;
  const maxY = d3.max(rows, (r) => r.spend) || 1;
  const y = d3.scaleLinear().domain([0, maxY * 1.1]).nice().range([H - 28, 10]);
  const ticks = y.ticks(4);
  const cur = el.dataset.cur;
  const fmtTick = (v) => (cur ? cur + ' ' + (v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + 'k' : v) : v >= 100000 && dash.cur() === '₹' ? '₹' + (v / 100000).toFixed(1) + 'L' : v >= 1000 ? dash.cur() + (v / 1000).toFixed(0) + 'k' : dash.cur() + v);
  const left = 10 + d3.max(ticks, (t) => fmtTick(t).length) * 7;
  const x0 = d3.scaleBand().domain(ages).range([left + 4, W - 8]).padding(0.25);
  const x1 = d3.scaleBand().domain(genders).range([0, x0.bandwidth()]).padding(0.12);
  const svg = d3.create('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Ad spend by age group, women and men side by side');
  svg.append('g').selectAll('line').data(ticks).join('line').attr('x1', left).attr('x2', W - 8).attr('y1', y).attr('y2', y).style('stroke', 'var(--cds-chart-grid)');
  svg.append('g').selectAll('text').data(ticks).join('text').attr('class', 'z-axis').attr('x', left - 6).attr('y', (t) => y(t) + 4).attr('text-anchor', 'end').text(fmtTick);
  svg.append('g').selectAll('text').data(ages).join('text').attr('class', 'z-axis').attr('x', (a) => x0(a) + x0.bandwidth() / 2).attr('y', H - 8).attr('text-anchor', 'middle').text((a) => a);
  const box = document.createElement('div'); box.className = 'z-chartbox'; box.append(svg.node());
  const tip = zTip(box);
  svg.append('g').selectAll('rect').data(rows).join('rect')
    .attr('x', (r) => x0(r.age) + x1(r.gender)).attr('width', x1.bandwidth())
    .attr('y', (r) => y(r.spend)).attr('height', (r) => Math.max(0, y(0) - y(r.spend)))
    .attr('rx', Math.min(5, x1.bandwidth() / 3)).style('fill', (r) => GC[r.gender])
    .on('mousemove', (ev, r) => zTipShow(tip, W, x0(r.age) + x1(r.gender), r.segment, (cur ? ['Spend: ' + cur + ' ' + Z.num(r.spend), 'Leads: ' + Z.num(r.leads), 'WhatsApp conversations: ' + Z.num(r.convs), 'Cost per enquiry: ' + (r.cpt != null ? cur + ' ' + Z.num(r.cpt, 2) : '—')] : r.total != null ? ['Spend: ' + Z.inr(r.spend), 'Leads + messages: ' + Z.num(r.total), 'Product orders: ' + Z.num(r.orders), 'Product ROAS: ' + Z.x(r.roas)] : ['Spend: ' + Z.inr(r.spend), 'Orders: ' + Z.num(r.purchases), 'ROAS: ' + Z.x(r.roas)])))
    .on('mouseleave', () => { tip.hidden = true; });
  const legend = document.createElement('div'); legend.className = 'z-legend';
  genders.forEach((gname) => { const s = document.createElement('span'), dot = document.createElement('i'); dot.style.background = GC[gname]; s.append(dot, document.createTextNode(gname)); legend.append(s); });
  el.replaceChildren(legend, box);
});

const yn = (v) => (v === 'Yes' ? 'z-yes' : v === 'No' ? 'z-no' : '');
dash.draw('camp_client', (tb) => Z.table(tb, 'camp', [
  { f: 'name', wide: true }, { f: 'status', fmt: Z.status, cls: (v) => Z.stCls(v) },
  { f: 'spend', num: true, fmt: (v) => Z.inr(v) }, { f: 'purchases', num: true, fmt: (v) => Z.num(v) },
  { f: 'revenue', num: true, fmt: (v) => Z.inr(v) }, { f: 'roas', num: true, fmt: Z.x, pill: true },
  { f: 'cpp', num: true, fmt: (v) => Z.inr(v) }
], 'id'));

dash.draw('camp_mkt', (tb) => Z.table(tb, 'camp', [
  { f: 'name', wide: true }, { f: 'status', fmt: Z.status, cls: (v) => Z.stCls(v) },
  { f: 'daily_budget', num: true, fmt: (v) => (v == null ? 'Ad set level' : Z.inr(v)) },
  { f: 'spend', num: true, fmt: (v) => Z.inr(v) }, { f: 'share', num: true, fmt: (v) => Z.pct(v), bar: '#0866ff' },
  { f: 'purchases', num: true, fmt: (v) => Z.num(v) }, { f: 'cpp', num: true, fmt: (v) => Z.inr(v) },
  { f: 'roas', num: true, fmt: Z.x, pill: true }, { f: 'ctr', num: true, fmt: (v) => Z.pct(v, 2) },
  { f: 'cpm', num: true, fmt: (v) => Z.inr(v) }, { f: 'frequency', num: true, fmt: (v) => Z.num(v, 2), cls: (v) => (v > 3 ? 'z-warncell' : '') }
], 'id'));

dash.draw('creative', (tb) => Z.table(tb, 'creative', [
  { f: 'name', wide: true }, { f: 'status', fmt: Z.status, cls: (v) => Z.stCls(v) }, { f: 'spend', num: true, fmt: (v) => Z.inr(v) },
  { f: 'hold_rate', num: true, fmt: (v) => Z.pct(v) }, { f: 'ctr', num: true, fmt: (v) => Z.pct(v, 2) },
  { f: 'cvr', num: true, fmt: (v) => Z.pct(v, 2) }, { f: 'purchases', num: true, fmt: (v) => Z.num(v) },
  { f: 'roas', num: true, fmt: Z.x, pill: true },
  { f: 'stop', cls: yn }, { f: 'click', cls: yn }, { f: 'buy', cls: yn }, { f: 'action', wrap: true }
], 'id'));

dash.draw('place', (tb) => Z.table(tb, 'place', [
  { f: 'placement', wide: true }, { f: 'spend', num: true, fmt: (v) => Z.inr(v) }, { f: 'share', num: true, fmt: (v) => Z.pct(v), bar: '#0866ff' },
  { f: 'ctr', num: true, fmt: (v) => Z.pct(v, 2) }, { f: 'cpm', num: true, fmt: (v) => Z.inr(v) },
  { f: 'purchases', num: true, fmt: (v) => Z.num(v) }, { f: 'roas', num: true, fmt: Z.x, pill: true }
], 'placement'));

dash.draw('ag', (tb) => Z.table(tb, 'ag', [
  { f: 'segment' }, { f: 'spend', num: true, fmt: (v) => Z.inr(v) }, { f: 'share', num: true, fmt: (v) => Z.pct(v), bar: '#0866ff' },
  { f: 'purchases', num: true, fmt: (v) => Z.num(v) }, { f: 'cpp', num: true, fmt: (v) => Z.inr(v) }, { f: 'roas', num: true, fmt: Z.x, pill: true }
], 'segment'));

dash.draw('geo', (tb) => Z.table(tb, 'geo', [
  { f: 'region' }, { f: 'spend', num: true, fmt: (v) => Z.inr(v) }, { f: 'share', num: true, fmt: (v) => Z.pct(v), bar: '#0866ff' },
  { f: 'link_clicks', num: true, fmt: (v) => Z.num(v) }, { f: 'ctr', num: true, fmt: (v) => Z.pct(v, 2) },
  { f: 'cpc', num: true, fmt: (v) => Z.inr(v, 2) }
], 'region', 15));

dash.draw('alerts', (ul) => {
  const src = ul.dataset.source || 'alerts';
  const d = dash.data(src);
  if (d.status !== 'ok' || !Array.isArray(d.data)) {
    const li = document.createElement('li'); li.className = 'z-empty';
    li.textContent = d.status === 'loading' ? 'Checking…' : d.status === 'error' ? 'The checks did not load.' : '—';
    ul.replaceChildren(li); return;
  }
  const label = { bad: 'Act now', warn: 'Watch', good: 'Good' };
  ul.replaceChildren(...d.data.map((a, i) => {
    const li = document.createElement('li'); li.className = 'z-alert z-alert-' + a.level;
    const tag = document.createElement('span'); tag.className = 'z-tag'; tag.textContent = label[a.level] || a.level;
    const body = document.createElement('div');
    const w = document.createElement('div'); w.className = 'z-where'; w.textContent = (a.area ? a.area + ' · ' : '') + a.where;
    const f = document.createElement('div'); f.textContent = a.finding;
    f.dataset.source = src; f.dataset.field = 'finding'; f.dataset.row = String(i);
    const act = document.createElement('div'); act.className = 'z-act'; act.textContent = '→ ' + a.action;
    body.append(w, f, act);
    li.append(tag, body);
    return li;
  }));
});
