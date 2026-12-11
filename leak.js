// ===== Warning: control leakage (Marketer view, e-commerce brands) =====
// Looks at the last 7 full days (ending yesterday), whatever dates are picked above:
//  1. active ads that spent but brought no purchase
//  2. active ads with purchases whose ROAS is below the account's average ROAS for those 7 days
(function () {
  const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const win = () => { const y = add(dash.snap().meta.asof, -1); return [add(y, -6), y]; };

  dash.calc('leak', {
    inputs: ['ads7', 'acct7'],
    title: 'Warning: control leakage',
    description: 'Active ads in the last 7 days that spent with no purchase, or whose ROAS is below the account average for the same 7 days.',
    fn: (ads, acct) => {
      const v = (r, k) => Number(r && r[k]) || 0;
      const a = acct[0] || {};
      const avg = v(a, 'amount_spent') ? v(a, 'omni_purchase_values') / v(a, 'amount_spent') : null;
      const round = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
      const out = [];
      ads.forEach((r) => {
        const spend = v(r, 'amount_spent');
        if (r.effective_status !== 'ACTIVE' || spend <= 0) return;
        const pur = v(r, 'omni_purchase'), rev = v(r, 'omni_purchase_values'), roas = rev / spend;
        let problem = null, order = 0;
        if (pur === 0) { problem = 'Spending, no purchase'; order = 0; }
        else if (avg != null && roas < avg) { problem = 'ROAS below account average'; order = 1; }
        if (!problem) return;
        out.push({
          id: r.id, name: r.name, campaign: r.campaign_name, problem, order,
          spend: round(spend, 0), purchases: pur, roas: round(roas, 2), avg_roas: round(avg, 2),
          lost: order === 1 && avg ? round(spend - rev / avg, 0) : round(spend, 0)
        });
      });
      return out.sort((x, y) => x.order - y.order || y.spend - x.spend);
    }
  });

  dash.calc('leak_sum', {
    inputs: ['leak', 'acct7'],
    title: 'Leakage summary',
    description: 'How many ads and how much spend fall in each warning.',
    fn: (leak, acct) => {
      const a = acct[0] || {};
      const sp = Number(a.amount_spent) || 0;
      const no = leak.filter((r) => r.order === 0), lo = leak.filter((r) => r.order === 1);
      const sum = (rows) => rows.reduce((t, r) => t + (r.spend || 0), 0);
      return { spend: sp, avg: sp ? (Number(a.omni_purchase_values) || 0) / sp : null, no_n: no.length, no_spend: sum(no), lo_n: lo.length, lo_spend: sum(lo) };
    }
  });

  dash.draw('leakwin', (el) => { const [a, b] = win(); el.textContent = 'Last 7 days · ' + Z.range(a, b) + ' · active ads only'; });

  dash.draw('leaksum', (el) => {
    const d = dash.data('leak_sum');
    if (d.status !== 'ok' || !d.data) { el.textContent = d.status === 'loading' ? 'Checking…' : '—'; return; }
    const s = d.data, share = (x) => (s.spend ? ' (' + Math.round((x / s.spend) * 100) + '% of spend)' : '');
    el.replaceChildren();
    const b = (t) => { const e = document.createElement('b'); e.textContent = t; return e; };
    if (!s.no_n && !s.lo_n) { el.append('No leakage: every active ad that spent brought purchases at or above the account average ROAS.'); return; }
    el.append(b(String(s.no_n)), ' ads spent ', b(Z.inr(s.no_spend)), share(s.no_spend) + ' with no purchase. ',
      b(String(s.lo_n)), ' ads spent ', b(Z.inr(s.lo_spend)), share(s.lo_spend) + ' below the account average ROAS of ', b(Z.x(s.avg)), '.');
  });

  dash.draw('leak', (tb) => {
    const d = dash.data('leak');
    if (d.status === 'ok' && Array.isArray(d.data) && !d.data.length) {
      const tr = document.createElement('tr'), td = document.createElement('td');
      td.colSpan = 7; td.className = 'z-empty'; td.textContent = 'No ads to flag in the last 7 days.';
      tr.append(td); tb.replaceChildren(tr); return;
    }
    Z.table(tb, 'leak', [
      { f: 'name', wide: true }, { f: 'campaign', wide: true },
      { f: 'problem', cls: (v, r) => (r.order === 0 ? 'z-leak-bad' : 'z-leak-warn') },
      { f: 'spend', num: true, fmt: (v) => Z.inr(v) }, { f: 'purchases', num: true, fmt: (v) => Z.num(v) },
      { f: 'roas', num: true, fmt: Z.x, pill: true }, { f: 'avg_roas', num: true, fmt: Z.x }
    ], 'id');
  });
})();
