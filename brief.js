// ===== Brief: the numbers above in 4–5 plain sentences, per client =====
(function () {
  const rowOf = (src, where) => {
    const d = dash.data(src);
    if (d.status !== 'ok' || !Array.isArray(d.data)) return null;
    const [k, val] = where.split('=');
    return d.data.find((r) => String(r[k]) === val) || null;
  };
  // a marked number: value of `metric` in a KPI-style dataset
  const num = (src, metric, field) => {
    const r = rowOf(src, 'metric=' + metric);
    const b = document.createElement('b');
    b.dataset.source = src; b.dataset.field = field || 'value'; b.dataset.where = 'metric=' + metric;
    const meta = Z.KPI[metric];
    b.textContent = r && meta ? meta.f(r[field || 'value']) : '—';
    return b;
  };
  // "up 12%" / "down 5%" coloured by whether that is good
  const chg = (src, metric) => {
    const r = rowOf(src, 'metric=' + metric), meta = Z.KPI[metric];
    const s = document.createElement('span');
    s.dataset.source = src; s.dataset.field = 'change_pct'; s.dataset.where = 'metric=' + metric;
    if (!r || r.change_pct == null) { s.textContent = 'no comparison'; return s; }
    const c = r.change_pct;
    s.textContent = c === 0 ? 'flat' : (c > 0 ? 'up ' : 'down ') + Z.num(Math.abs(c), 1) + '%';
    const good = (meta ? meta.g : 0) * c;
    if (good > 0) s.className = 'z-good'; else if (good < 0) s.className = 'z-bad';
    return s;
  };
  // a marked cell from any dataset row
  const cell = (src, where, field, fmt) => {
    const r = rowOf(src, where);
    const b = document.createElement('b');
    b.dataset.source = src; b.dataset.field = field; b.dataset.where = where;
    b.textContent = r ? fmt(r[field]) : '—';
    return b;
  };
  const li = (...parts) => { const l = document.createElement('li'); parts.forEach((p) => l.append(typeof p === 'string' ? document.createTextNode(p) : p)); return l; };
  const val = (src, metric) => { const r = rowOf(src, 'metric=' + metric); return r ? r.value : null; };
  const aed0 = (x) => (x == null ? '—' : 'AED ' + Z.num(x, 0));
  const aed2 = (x) => (x == null ? '—' : 'AED ' + Z.num(x, 2));

  const BUILD = {
    zayma: () => {
      const K = 'kpi';
      const out = [
        li('We spent ', num(K, 'spend'), ' on Meta ads (', chg(K, 'spend'), ' vs the previous period).'),
        li('Ads brought ', num(K, 'purchases'), ' orders worth ', num(K, 'revenue'), ', so every ' + dash.cur().trim() + ' 1 spent returned ', num(K, 'roas'), ' (ROAS ', chg(K, 'roas'), ').'),
        li('Each order cost ', num(K, 'cpp'), ' (', chg(K, 'cpp'), ') and the average order was ', num(K, 'aov'), '.'),
        li('People clicked the ads ', num(K, 'link_clicks'), ' times (link CTR ', num(K, 'ctr'), '); showing the ads cost ', num(K, 'cpm'), ' per 1,000 views (', chg(K, 'cpm'), ').')
      ];
      const c = dash.data('camp');
      if (c.status === 'ok' && Array.isArray(c.data) && c.data.length) {
        const top = c.data[0], w = 'id=' + top.id;
        out.push(li('Biggest campaign: ', cell('camp', w, 'name', String), ' — ', cell('camp', w, 'spend', (x) => Z.inr(x)), ' spent, ', cell('camp', w, 'purchases', (x) => Z.num(x)), ' orders, ROAS ', cell('camp', w, 'roas', Z.x), '.'));
      }
      return { out, need: ['kpi'] };
    },
    berkowits: () => {
      const K = 'b_kpi';
      const roas = val(K, 'p_roas');
      return {
        need: [K],
        out: [
          li('We spent ', num(K, 'all_spend'), ' in total: ', num(K, 'p_spend'), ' on Product, ', num(K, 's_spend'), ' on Service and ', num(K, 'g_spend'), ' on Grow.'),
          li('Product: ', num(K, 'p_orders'), ' website orders worth ', num(K, 'p_rev'), ' — ROAS ', num(K, 'p_roas'), ', ', roas == null ? 'no sales yet' : roas >= 2 ? 'at or above the 2× target' : 'below the 2× target', ' (', chg(K, 'p_roas'), ').'),
          li('Service: ', num(K, 's_leads'), ' leads + ', num(K, 's_chats'), ' WhatsApp conversations = ', num(K, 's_contacts'), ' enquiries, at ', num(K, 's_cpcontact'), ' each (', chg(K, 's_cpcontact'), ').'),
          li('Lead quality: the CRM marked ', num(K, 's_ql'), ' leads as qualified (Prospect), at ', num(K, 's_cpql'), ' per qualified lead.'),
          li('Grow: ', num(K, 'g_submits'), ' people completed the AI hair analysis, at ', num(K, 'g_cps'), ' each (', chg(K, 'g_cps'), ').')
        ]
      };
    },
    sky: () => {
      const K = 'sky_kpi';
      const a = val(K, 'sa_cpt'), t = val(K, 'st_cpt');
      const out = [
        li('Both accounts together spent ', num(K, 'sx_spend'), ' and brought ', num(K, 'sx_total'), ' enquiries (', num(K, 'sx_leads'), ' leads + ', num(K, 'sx_convs'), ' WhatsApp conversations), at ', num(K, 'sx_cpt'), ' each (', chg(K, 'sx_cpt'), ').'),
        li('Sky Sham: ', num(K, 'sa_spend'), ' spent for ', num(K, 'sa_total'), ' enquiries, ', num(K, 'sa_cpt'), ' each (', chg(K, 'sa_cpt'), ').'),
        li('Sky Tours: ', num(K, 'st_spend'), ' spent for ', num(K, 'st_total'), ' enquiries, ', num(K, 'st_cpt'), ' each (', chg(K, 'st_cpt'), ').'),
        li(a != null && t != null ? (a < t ? 'Sky Sham is getting cheaper enquiries than Sky Tours right now.' : a > t ? 'Sky Tours is getting cheaper enquiries than Sky Sham right now.' : 'Both accounts cost the same per enquiry right now.') : 'One account has no enquiries yet in these dates, so they can’t be compared.')
      ];
      const P = 'sky_pace', p = dash.data(P);
      if (p.status === 'ok' && Array.isArray(p.data) && p.data.length === 2) {
        out.push(li('This month so far: Sky Sham ', cell(P, 'acct=Sky Sham', 'mtd', aed0), ' of ', cell(P, 'acct=Sky Sham', 'budget', aed0), ', Sky Tours ', cell(P, 'acct=Sky Tours', 'mtd', aed0), ' of ', cell(P, 'acct=Sky Tours', 'budget', aed0), '; at this pace they end the month near ', cell(P, 'acct=Sky Sham', 'projected', aed0), ' and ', cell(P, 'acct=Sky Tours', 'projected', aed0), '.'));
      }
      return { out, need: [K] };
    }
  };

  dash.draw('brief', (el) => {
    const make = BUILD[el.dataset.kind];
    if (!make) return;
    const statuses = (el.dataset.source || '').split(' ').filter(Boolean).map((s) => dash.data(s).status);
    const loading = statuses.some((s) => s === 'loading');
    Z.loadState(el, loading ? 'loading' : 'ok');
    if (loading) { el.replaceChildren(); return; }
    if (statuses.some((s) => s === 'error')) { const l = document.createElement('li'); l.className = 'z-empty'; l.textContent = 'The brief could not be written because some numbers did not load.'; el.replaceChildren(l); return; }
    const { out } = make();
    el.replaceChildren(...out);
  });
})();
