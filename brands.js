// ===== Brand split: one ad account, several brands told apart by campaign name =====
// For the accounts in BRANDS, the normal e-commerce page also gets a "Brand split" block: a side-by-side
// table and one card per brand (spend, sales, ROAS, orders, AOV, cost per order, conversion rate, plus
// that brand's campaigns). A campaign belongs to a brand when its name contains the brand word, the same
// as typing the word in the campaign filter in Ads Manager (case does not matter). Campaigns that match
// no brand show as "Other" in the side-by-side table only. Uses the campaign-day rows the daily refresh
// already saves (<slug>_cd), so the refresh needs no change.
(function () {
  const BRANDS = {
    macklysrilanka: [
      { name: 'Mackly', re: /mackly/i },
      { name: 'Baby Clan', re: /baby\s*-?\s*clan/i },
      { name: 'Seda', re: /seda/i }
    ]
  };
  const MAX = Math.max(...Object.values(BRANDS).map((b) => b.length));
  const list = () => BRANDS[dash.params().ec] || null;
  const S = () => dash.snap();
  const cd = () => S()[dash.params().ec + '_cd'] || { attrs: {}, rows: [] };
  const nameOf = (id) => (cd().attrs[id] && cd().attrs[id].name) || '';
  // index of the first brand whose word is in the campaign name, or -1 (Other)
  const brandOf = (name) => { const b = list() || []; for (let i = 0; i < b.length; i++) if (b[i].re.test(name)) return i; return -1; };
  const rowsIn = (a, b) => cd().rows.filter((r) => r.date_start >= a && r.date_start <= b);

  const bag = () => ({ spend: 0, revenue: 0, purchases: 0, lpv: 0, clicks: 0, imp: 0 });
  const add = (o, r) => {
    const n = (k) => Number(r[k]) || 0;
    o.spend += n('amount_spent'); o.revenue += n('omni_purchase_values'); o.purchases += n('omni_purchase');
    o.lpv += n('omni_landing_page_view'); o.clicks += n('link_click'); o.imp += n('impressions');
  };
  const div = (x, y) => (y ? x / y : null);
  const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
  const DP = { roas: 2, cvr: 2, ctr: 2 };
  const metrics = (o) => ({
    spend: o.spend, revenue: o.revenue, roas: div(o.revenue, o.spend), purchases: o.purchases,
    aov: div(o.revenue, o.purchases), cpp: div(o.spend, o.purchases), cvr: div(o.purchases * 100, o.lpv),
    lpv: o.lpv, ctr: div(o.clicks * 100, o.imp)
  });
  const groups = (a, b) => {
    const n = (list() || []).length, g = Array.from({ length: n }, bag), other = bag(), all = bag();
    rowsIn(a, b).forEach((r) => { const i = brandOf(nameOf(r.id)); add(all, r); add(i < 0 ? other : g[i], r); });
    return { g, other, all };
  };

  // headline numbers for brand i vs the previous period (same shape as the "kpi" dataset)
  for (let i = 0; i < MAX; i++) {
    dash.calc('br_kpi_' + i, {
      inputs: [],
      title: 'Brand ' + (i + 1) + ' headline numbers vs previous period',
      description: 'Campaigns whose name contains the brand word.',
      fn: () => {
        const b = list(); if (!b || !b[i]) return [];
        const P = dash.params(), cur = metrics(groups(P.since, P.until).g[i]), prev = metrics(groups(P.psince, P.puntil).g[i]);
        return Object.keys(cur).map((m) => {
          const d = DP[m] == null ? 0 : DP[m], v = round(cur[m], d), pv = round(prev[m], d);
          return { metric: m, value: v, prev: pv, change_pct: v != null && pv ? round(((v - pv) / pv) * 100, 1) : null };
        });
      }
    });
    dash.calc('br_camp_' + i, {
      inputs: [],
      title: 'Brand ' + (i + 1) + ' campaigns',
      description: 'Campaigns of this brand that spent in these dates, biggest spend first.',
      fn: () => {
        const b = list(); if (!b || !b[i]) return [];
        const P = dash.params(), by = {};
        rowsIn(P.since, P.until).forEach((r) => { if (brandOf(nameOf(r.id)) === i) add(by[r.id] || (by[r.id] = bag()), r); });
        return Object.entries(by).filter(([, o]) => o.spend > 0).sort((x, y) => y[1].spend - x[1].spend).map(([id, o]) => {
          const a = cd().attrs[id] || {}, m = metrics(o);
          return { id, name: a.name, status: a.effective_status, spend: round(m.spend, 0), purchases: m.purchases, revenue: round(m.revenue, 0),
            roas: round(m.roas, 2), aov: round(m.aov, 0), cpp: round(m.cpp, 0), cvr: round(m.cvr, 2), ctr: round(m.ctr, 2) };
        });
      }
    });
  }

  // side-by-side: one row per brand, then Other and the account total
  dash.calc('br_sum', {
    inputs: [],
    title: 'Brands side by side',
    description: 'Spend, sales, ROAS, orders, AOV, cost per order and conversion rate per brand. Other = campaigns that match no brand.',
    fn: () => {
      const b = list(); if (!b) return [];
      const P = dash.params(), G = groups(P.since, P.until);
      const row = (key, name, o) => {
        const m = metrics(o);
        return { key, name, spend: round(m.spend, 0), share: G.all.spend ? round((o.spend / G.all.spend) * 100, 1) : null, revenue: round(m.revenue, 0),
          roas: round(m.roas, 2), purchases: m.purchases, aov: round(m.aov, 0), cpp: round(m.cpp, 0), cvr: round(m.cvr, 2) };
      };
      const out = b.map((x, i) => row('b' + i, x.name, G.g[i]));
      if (G.other.spend > 0 || G.other.purchases > 0) out.push(row('other', 'Other (no brand in name)', G.other));
      out.push(row('total', 'Total account', G.all));
      return out;
    }
  });

  // ---------- drawings ----------
  const C = Z;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const thead = (cols) => { const h = el('thead'), tr = el('tr'); cols.forEach(([t, num]) => tr.append(el('th', num ? 'z-num' : '', t))); h.append(tr); return h; };
  const SUM_COLS = [
    { f: 'name', wide: true }, { f: 'spend', num: true, fmt: (v) => C.inr(v) }, { f: 'share', num: true, fmt: (v) => C.pct(v), bar: '#0866ff' },
    { f: 'revenue', num: true, fmt: (v) => C.inr(v) }, { f: 'roas', num: true, pill: true, fmt: C.x }, { f: 'purchases', num: true, fmt: (v) => C.num(v) },
    { f: 'aov', num: true, fmt: (v) => C.inr(v) }, { f: 'cpp', num: true, fmt: (v) => C.inr(v) }, { f: 'cvr', num: true, fmt: (v) => C.pct(v, 2) }
  ];
  const SUM_HEAD = [['Brand'], ['Spend', 1], ['Share of spend', 1], ['Sales', 1], ['ROAS', 1], ['Orders', 1], ['Avg order value', 1], ['Cost / order', 1], ['Conversion rate', 1]];
  const CAMP_COLS = (mkt) => [
    { f: 'name', wide: true, wrap: true }, { f: 'status', fmt: (v) => C.status(v), cls: (v) => C.stCls(v) },
    { f: 'spend', num: true, fmt: (v) => C.inr(v) }, { f: 'revenue', num: true, fmt: (v) => C.inr(v) }, { f: 'roas', num: true, pill: true, fmt: C.x },
    { f: 'purchases', num: true, fmt: (v) => C.num(v) }, { f: 'aov', num: true, fmt: (v) => C.inr(v) }, { f: 'cpp', num: true, fmt: (v) => C.inr(v) },
    { f: 'cvr', num: true, fmt: (v) => C.pct(v, 2) }
  ].concat(mkt ? [{ f: 'ctr', num: true, fmt: (v) => C.pct(v, 2) }] : []);
  const CAMP_HEAD = (mkt) => [['Campaign'], ['Status'], ['Spend', 1], ['Sales', 1], ['ROAS', 1], ['Orders', 1], ['Avg order value', 1], ['Cost / order', 1], ['Conversion rate', 1]]
    .concat(mkt ? [['Link CTR', 1]] : []);
  const TILES = 'spend|Spend;revenue|Sales;roas|ROAS;purchases|Orders;aov|Avg order value;cpp|Cost per order;cvr|Conversion rate';
  const table = (src, cols, head, key) => {
    const w = el('div', 'z-tblwrap'), t = el('table', 'z-tbl'), tb = el('tbody');
    t.append(thead(head), tb); w.append(t); C.table(tb, src, cols, key); return w;
  };

  dash.draw('brands', (box) => {
    const b = list();
    box.hidden = !b;
    if (!b) { box.replaceChildren(); return; }
    const mkt = box.dataset.mode === 'mkt';
    const sum = el('div', 'z-card');
    const h = el('h3', 'z-ch', 'Brand split '); h.append(el('small', '', 'Campaigns grouped by brand name, like the campaign filter in Ads Manager · ' + b.map((x) => x.name).join(', ')));
    sum.append(h, table('br_sum', SUM_COLS, SUM_HEAD, 'key'));
    const cards = b.map((x, i) => {
      const card = el('div', 'z-card br-card'), src = 'br_kpi_' + i, d = dash.data(src);
      const hh = el('h3', 'z-ch', x.name + ' '); hh.append(el('span', 'b-tag', 'Campaign name has “' + x.name + '”'));
      const tiles = el('div', 'z-kpis');
      tiles.append(...zItems({ dataset: { items: TILES } }).map(([m, label]) => {
        const t = el('div', 'z-kpi'), v = el('span', 'z-big'), c = el('span', 'z-chg');
        zFill(v, d, m, 'value'); zFill(c, d, m, 'change_pct'); t.append(el('span', 'z-lbl', label), v, c); return t;
      }));
      const ch = el('h4', 'br-sub', x.name + ' campaigns '); ch.append(el('small', '', 'Biggest spend first'));
      card.append(hh, tiles, ch, table('br_camp_' + i, CAMP_COLS(mkt), CAMP_HEAD(mkt), 'id'));
      return card;
    });
    box.replaceChildren(sum, ...cards);
  });
})();
