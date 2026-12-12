// ===== Split view: one account, three campaign groups (Product / Service / Grow) =====
// Used for accounts listed in SPLIT_ACCTS (draw.js). A campaign belongs to a group when one of the
// "|"-separated parts of its name is Product(s), Service or Grow, e.g. "PG | Products | ASC | ...",
// "PG_TOF | Service | HT | ...", "PG | Grow | TOF_BAU | ...". Other campaigns count only in the total.
//
// Each campaign-day row may carry Meta's "results" as [indicator, number] (saved by the daily refresh):
//   Product -> conversions:offsite_conversion.fb_pixel_custom.ConfmPageView (+ its value = sales)
//   Service -> qualified leads = the CRM's PROSPECT stage, sent back to Meta as a custom conversion
//              (saved per campaign-day as row.cv = {"PROSPECT": 4, "APPOINTMENT_SCHEDULED": 1, ...})
//   Grow    -> conversions:offsite_conversion.fb_pixel_custom.ai_ha_goal_submit = AI hair analyses
(function () {
  const MSG = 'actions:onsite_conversion.messaging_conversation_started_7d';
  const group = (name) => {
    const parts = String(name || '').toLowerCase().split('|').map((s) => s.trim());
    if (parts.some((p) => p === 'product' || p === 'products')) return 'product';
    if (parts.includes('service')) return 'service';
    if (parts.includes('grow')) return 'grow';
    return null;
  };
  const svcType = (name) => (/ctwa/i.test(name) ? 'ctwa' : /capi/i.test(name) ? 'capi' : 'form');
  const TYPE_NAME = { ctwa: 'WhatsApp (CTWA)', capi: 'Lead form (CAPI)', form: 'Lead form' };
  const isOrder = (ind) => /ConfmPageView|purchase/i.test(ind || '');
  const QL_STAGE = 'PROSPECT';
  const isAI = (ind) => /ai_ha_goal_submit/i.test(ind || '');

  const S = () => dash.snap();
  const key = () => dash.params().ec + '_cd';
  const nameOf = (id) => { const c = S()[key()]; return (c && c.attrs[id] && c.attrs[id].name) || ''; };
  const rowsIn = (a, b) => { const c = S()[key()]; return c ? c.rows.filter((r) => r.date_start >= a && r.date_start <= b) : []; };

  // add up rows into one bag of numbers
  const bag = () => ({ spend: 0, imp: 0, clicks: 0, lpv: 0, leads: 0, chats: 0, orders: 0, rev: 0, ql: 0, ai: 0, cv: {}, has_cv: false,
    ctwa_spend: 0, ctwa_chats: 0, form_spend: 0, form_leads: 0, has_res: false });
  const addRow = (o, r, name) => {
    const n = (k) => Number(r[k]) || 0;
    const spend = n('amount_spent');
    o.spend += spend; o.imp += n('impressions'); o.clicks += n('link_click'); o.lpv += n('omni_landing_page_view');
    o.leads += n('lead'); o.chats += n(MSG);
    const res = r.results, rv = r.result_values;
    if (res) {
      o.has_res = true;
      const v = Number(res[1]) || 0;
      if (isOrder(res[0])) o.orders += v;
      if (isAI(res[0])) o.ai += v;
    }
    if (rv && isOrder(rv[0])) o.rev += Number(rv[1]) || 0;
    if (r.cv) {
      o.has_cv = true;
      for (const [k, v] of Object.entries(r.cv)) o.cv[k] = (o.cv[k] || 0) + (Number(v) || 0);
      o.ql += Number(r.cv[QL_STAGE]) || 0;
    }
    const t = svcType(name);
    if (t === 'ctwa') { o.ctwa_spend += spend; o.ctwa_chats += n(MSG); } else { o.form_spend += spend; o.form_leads += n('lead'); }
  };
  const totals = (a, b) => {
    const g = { all: bag(), product: bag(), service: bag(), grow: bag() };
    rowsIn(a, b).forEach((r) => { const nm = nameOf(r.id), k = group(nm); addRow(g.all, r, nm); if (k) addRow(g[k], r, nm); });
    return g;
  };
  const div = (x, y) => (y ? x / y : null);
  const metrics = (g) => {
    const p = g.product, s = g.service, w = g.grow;
    return {
      all_spend: g.all.spend,
      p_spend: p.spend, p_orders: p.has_res ? p.orders : null, p_rev: p.has_res ? p.rev : null, p_roas: p.has_res ? div(p.rev, p.spend) : null,
      p_cpo: div(p.spend, p.orders), p_aov: div(p.rev, p.orders), p_lpv: p.lpv, p_cvr: p.has_res ? div(p.orders * 100, p.lpv) : null, p_ctr: div(p.clicks * 100, p.imp),
      s_spend: s.spend, s_contacts: s.leads + s.ctwa_chats, s_cpcontact: div(s.spend, s.leads + s.ctwa_chats), s_leads: s.leads, s_chats: s.ctwa_chats,
      s_cpl: div(s.form_spend, s.form_leads), s_cpchat: div(s.ctwa_spend, s.ctwa_chats),
      s_ql: s.has_cv ? s.ql : null, s_cpql: div(s.form_spend, s.ql), s_qlrate: s.has_cv ? div(s.ql * 100, s.form_leads) : null, s_ctr: div(s.clicks * 100, s.imp),
      g_spend: w.spend, g_submits: w.has_res ? w.ai : null, g_cps: div(w.spend, w.ai), g_ctr: div(w.clicks * 100, w.imp), g_lpview: w.lpv,
      g_rate: w.has_res ? div(w.ai * 100, w.lpv) : null
    };
  };
  const DP = { p_roas: 2, p_cvr: 2, p_ctr: 2, s_ctr: 2, g_ctr: 2, s_qlrate: 1, g_rate: 1 };
  const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));

  dash.calc('b_kpi', {
    inputs: [],
    title: 'Product / Service / Grow headline numbers vs previous period',
    description: 'Campaigns grouped by the Product, Service or Grow part of their name.',
    fn: () => {
      const P = dash.params();
      const cur = metrics(totals(P.since, P.until)), prev = metrics(totals(P.psince, P.puntil));
      return Object.keys(cur).map((m) => {
        const d = DP[m] == null ? 0 : DP[m], v = round(cur[m], d), pv = round(prev[m], d);
        return { metric: m, value: v, prev: pv, change_pct: v != null && pv ? round(((v - pv) / pv) * 100, 1) : null };
      });
    }
  });

  // per-campaign rows for the tables
  const camps = (g) => {
    const P = dash.params(), by = {};
    rowsIn(P.since, P.until).forEach((r) => {
      const nm = nameOf(r.id);
      if (group(nm) !== g) return;
      addRow(by[r.id] || (by[r.id] = bag()), r, nm);
    });
    const c = S()[key()] || { attrs: {} };
    return Object.entries(by).filter(([, o]) => o.spend > 0).sort((x, y) => y[1].spend - x[1].spend).map(([id, o]) => {
      const a = c.attrs[id] || {}, t = svcType(a.name);
      const main = g === 'product' ? o.orders : g === 'grow' ? o.ai : t === 'ctwa' ? o.chats : o.leads;
      return {
        id, name: a.name, status: a.effective_status, type: TYPE_NAME[t], spend: round(o.spend, 0),
        orders: o.has_res ? o.orders : null, revenue: o.has_res ? round(o.rev, 0) : null, roas: o.has_res ? round(div(o.rev, o.spend), 2) : null,
        cpo: round(div(o.spend, o.orders), 0), leads: o.leads, chats: o.chats, ql: o.has_cv ? o.ql : null, cpql: round(div(o.spend, o.ql), 0),
        submits: o.has_res ? o.ai : null, lpv: o.lpv, cpr: round(div(o.spend, main), 0),
        ctr: round(div(o.clicks * 100, o.imp), 2), cpm: round(div(o.spend * 1000, o.imp), 0)
      };
    });
  };
  ['product', 'service', 'grow'].forEach((g) => dash.calc('b_camp_' + g, { inputs: [], title: g + ' campaigns', description: 'Campaigns in the ' + g + ' group, biggest spend first.', fn: () => camps(g) }));

  // last 14 days, per group per day (for the small trend charts)
  dash.calc('b_daily', {
    inputs: [],
    title: 'Daily spend and results by group',
    description: 'Spend per day with the group’s main result: sales (Product), leads + messages (Service), AI hair analyses (Grow).',
    fn: () => {
      const P = dash.params(), days = {};
      rowsIn(P.tsince, P.until).forEach((r) => {
        const nm = nameOf(r.id), k = group(nm);
        if (!k) return;
        const d = days[r.date_start] || (days[r.date_start] = { product: bag(), service: bag(), grow: bag() });
        addRow(d[k], r, nm);
      });
      return Object.keys(days).sort().map((day) => {
        const d = days[day];
        return { day, p_spend: d.product.spend, p_rev: d.product.rev, s_spend: d.service.spend, s_res: d.service.leads + d.service.ctwa_chats, g_spend: d.grow.spend, g_res: d.grow.ai };
      });
    }
  });

  // CRM stages of Service leads (custom conversions the CRM sends back to Meta)
  const STAGE_NAME = (k) => k.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase()) + (k === QL_STAGE ? ' (qualified)' : '');
  dash.calc('b_stages', {
    inputs: [],
    title: 'Service leads by CRM stage',
    description: 'Custom conversions from the CRM on Service campaigns, most first. PROSPECT counts as a qualified lead.',
    fn: () => {
      const P = dash.params(), o = bag();
      rowsIn(P.since, P.until).forEach((r) => { const nm = nameOf(r.id); if (group(nm) === 'service') addRow(o, r, nm); });
      const total = Object.values(o.cv).reduce((t, v) => t + v, 0);
      return Object.entries(o.cv).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({
        stage: STAGE_NAME(k), count: v, share: total ? round((v / total) * 100, 1) : null, cost: round(div(o.form_spend, v), 0)
      }));
    }
  });

  // ---------- drawings ----------
  const C = Z;
  const COLS = {
    product: [
      { f: 'name', wide: true, wrap: true }, { f: 'status', fmt: (v) => C.status(v), cls: (v) => C.stCls(v) },
      { f: 'spend', num: true, fmt: (v) => C.inr(v) }, { f: 'orders', num: true, fmt: (v) => C.num(v) },
      { f: 'revenue', num: true, fmt: (v) => C.inr(v) }, { f: 'roas', num: true, pill: true, fmt: C.x }, { f: 'cpo', num: true, fmt: (v) => C.inr(v) }
    ],
    service: [
      { f: 'name', wide: true, wrap: true }, { f: 'type' }, { f: 'spend', num: true, fmt: (v) => C.inr(v) },
      { f: 'leads', num: true, fmt: (v) => C.num(v) }, { f: 'chats', num: true, fmt: (v) => C.num(v) }, { f: 'ql', num: true, fmt: (v) => C.num(v) },
      { f: 'cpr', num: true, fmt: (v) => C.inr(v) }, { f: 'cpql', num: true, fmt: (v) => C.inr(v) }
    ],
    grow: [
      { f: 'name', wide: true, wrap: true }, { f: 'status', fmt: (v) => C.status(v), cls: (v) => C.stCls(v) },
      { f: 'spend', num: true, fmt: (v) => C.inr(v) }, { f: 'submits', num: true, fmt: (v) => C.num(v) }, { f: 'cpr', num: true, fmt: (v) => C.inr(v) },
      { f: 'lpv', num: true, fmt: (v) => C.num(v) }, { f: 'ctr', num: true, fmt: (v) => C.pct(v, 2) }
    ]
  };
  const MKT = [{ f: 'ctr', num: true, fmt: (v) => C.pct(v, 2) }, { f: 'cpm', num: true, fmt: (v) => C.inr(v) }];
  dash.draw('b_tbl', (tb) => {
    const g = tb.dataset.group, cols = COLS[g].concat(tb.dataset.mode === 'mkt' && g !== 'grow' ? MKT : tb.dataset.mode === 'mkt' ? [MKT[1]] : []);
    C.table(tb, 'b_camp_' + g, cols, 'id');
  });

  dash.draw('b_stages', (tb) => C.table(tb, 'b_stages', [
    { f: 'stage', wide: true }, { f: 'count', num: true, fmt: (v) => C.num(v) }, { f: 'share', num: true, fmt: (v) => C.pct(v), bar: '#0866ff' },
    { f: 'cost', num: true, fmt: (v) => C.inr(v) }
  ], 'stage'));

  // note shown until the refresh has saved Meta "results" for these dates
  dash.draw('b_resnote', (el) => {
    const P = dash.params(), rows = rowsIn(P.since, P.until);
    const missing = rows.length && !rows.some((r) => r.results);
    el.hidden = !missing;
  });

  // small trend: spend bars + result line (own axis on the right)
  dash.draw('b_trend', (el) => {
    const d = dash.data('b_daily'), g = el.dataset.group;
    if (d.status !== 'ok') return;
    const pk = { product: ['p_spend', 'p_rev', 'Sales'], service: ['s_spend', 's_res', 'Leads + messages'], grow: ['g_spend', 'g_res', 'AI analyses'] }[g];
    const rows = (d.data || []).map((r) => ({ day: r.day, spend: r[pk[0]], res: r[pk[1]] })).filter((r) => r.spend > 0 || r.res > 0);
    if (!rows.length) { const p = document.createElement('p'); p.className = 'z-empty'; p.textContent = 'Nothing spent in these dates.'; el.replaceChildren(p); return; }
    const W = Math.max(240, (el.clientWidth || 360) - 20), H = 150, L = 8, R = 8;
    const money = g === 'product';
    const ys = d3.scaleLinear().domain([0, (d3.max(rows, (r) => (money ? Math.max(r.spend, r.res) : r.spend)) || 1) * 1.1]).range([H - 22, 8]);
    const yr = money ? ys : d3.scaleLinear().domain([0, (d3.max(rows, (r) => r.res) || 1) * 1.15]).range([H - 22, 8]);
    const x = d3.scaleBand().domain(rows.map((r) => r.day)).range([L, W - R]).padding(0.3);
    const cx = (r) => x(r.day) + x.bandwidth() / 2;
    const svg = d3.create('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Daily spend as bars and ' + pk[2].toLowerCase() + ' as a line');
    svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (r) => x(r.day)).attr('width', x.bandwidth())
      .attr('y', (r) => ys(r.spend)).attr('height', (r) => Math.max(0, ys(0) - ys(r.spend))).attr('rx', 3).attr('fill', '#9ec5ff');
    if (rows.length > 1) svg.append('path').datum(rows).attr('fill', 'none').style('stroke', '#0866ff').attr('stroke-width', 2).attr('d', d3.line().x(cx).y((r) => yr(r.res)));
    svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', cx).attr('cy', (r) => yr(r.res)).attr('r', 3.5).style('fill', '#0866ff');
    const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(W / 56))));
    svg.append('g').selectAll('text').data(rows.filter((r, i) => i % every === 0)).join('text').attr('class', 'z-axis')
      .attr('x', cx).attr('y', H - 6).attr('text-anchor', 'middle').text((r) => d3.utcFormat('%-d %b')(new Date(r.day + 'T00:00:00Z')));
    const legend = document.createElement('div'); legend.className = 'z-legend';
    [['Spend', '#9ec5ff'], [pk[2], '#0866ff']].forEach(([label, c]) => { const s = document.createElement('span'), i = document.createElement('i'); i.style.background = c; s.append(i, document.createTextNode(label)); legend.append(s); });
    const box = document.createElement('div'); box.className = 'z-chartbox'; box.append(svg.node());
    const tip = document.createElement('div'); tip.className = 'z-tip'; tip.hidden = true; box.append(tip);
    svg.append('rect').attr('width', W).attr('height', H).attr('fill', 'transparent')
      .on('mousemove', (ev) => {
        const [mx] = d3.pointer(ev); let best = rows[0];
        rows.forEach((r) => { if (Math.abs(cx(r) - mx) < Math.abs(cx(best) - mx)) best = r; });
        tip.replaceChildren();
        const b = document.createElement('b'); b.textContent = C.day(best.day); tip.append(b);
        ['Spend: ' + C.inr(best.spend), pk[2] + ': ' + (money ? C.inr(best.res) : C.num(best.res))].forEach((t) => { const dv = document.createElement('div'); dv.textContent = t; tip.append(dv); });
        tip.hidden = false; tip.style.left = Math.min(Math.max(0, cx(best) + 12), W - 150) + 'px'; tip.style.top = '10px';
      })
      .on('mouseleave', () => { tip.hidden = true; });
    el.replaceChildren(legend, box);
  });
})();
