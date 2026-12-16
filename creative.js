// ===== Creative winners (bottom of each Client dashboard) =====
// Every ad that spent in the selected dates (top 50 by spend), as thumbnail cards: best results first,
// with a status (Winner / Steady / Watch / Testing / Pause) and a next step worked out from the numbers.
(function () {
  // ---------- loaders ----------
  const num = (x) => { if (x && typeof x === 'object' && 'value' in x) x = x.value; const f = parseFloat(x); return Number.isFinite(f) ? f : null; };
  const metaErr = (answer) => { if (answer && answer.error) throw new Error(typeof answer.error === 'string' ? answer.error : (answer.error.message || 'Meta Ads error')); };
  const adRows = ({ answer }) => {
    metaErr(answer);
    const raw = answer && answer.ad_entities;
    if (raw == null) throw new Error('Meta Ads sent no ad_entities in its answer');
    const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const first = (o) => {
      if (o == null) return null;
      if (Array.isArray(o.values) && o.values.length) return parseFloat(o.values[0].value);
      if ('value' in o) return parseFloat(o.value);
      return null;
    };
    return {
      data: list.map((r) => {
        const rc = first(r.results), rv = first(r.result_values);
        return {
          id: String(r.id), name: r.name == null ? '' : String(r.name), creative_id: r.creative_id == null ? null : String(r.creative_id),
          campaign_name: r.campaign_name == null ? '' : String(r.campaign_name), campaign_id: r.campaign_id == null ? null : String(r.campaign_id), status: r.effective_status == null ? null : String(r.effective_status),
          created: r.created_time == null ? null : String(r.created_time),
          spend: num(r.amount_spent), impressions: num(r.impressions), link_click: num(r.link_click), lead: num(r.lead),
          chats: num(r['actions:onsite_conversion.messaging_conversation_started_7d']),
          v2s: num(r.video_p25_watched_actions),
          result_count: Number.isFinite(rc) ? rc : null, result_value: Number.isFinite(rv) ? rv : null,
          result_ind: r.results && r.results.indicator ? String(r.results.indicator) : null,
          purchases: num(r.omni_purchase), purchase_value: num(r.omni_purchase_values)
        };
      }),
      truncated: false
    };
  };
  const crRows = ({ answer }) => {
    metaErr(answer);
    const list = (answer && (answer.ad_creatives || answer.creatives)) || [];
    return {
      truncated: false,
      data: list.map((c) => {
        const afs = c.asset_feed_spec && Array.isArray(c.asset_feed_spec.videos) ? c.asset_feed_spec.videos : [];
        const vid = c.video_id || (afs[0] && afs[0].video_id) || null;
        return {
          id: String(c.id), object_type: c.object_type || null,
          image: c.image_url || null, thumb: c.thumbnail_url || null, video_id: vid ? String(vid) : null,
          catalog: !!c.product_set_id, story: c.effective_object_story_id || null
        };
      })
    };
  };
  const vidRows = ({ answer }) => {
    metaErr(answer);
    const list = (answer && (answer.ad_videos || answer.videos)) || [];
    return { data: list.map((v) => ({ id: String(v.id), picture: v.picture || null })), truncated: false };
  };
  const ACCTS = ['z', 'b', 'sa', 'st'];
  ACCTS.forEach((p) => {
    dash.loader(p + '_ads', { description: 'Reads Meta Ads’ ad list: spend, clicks, 25% video views, leads, WhatsApp conversations, purchases, the result and when the ad was made, as plain numbers.', fn: adRows });
    dash.loader(p + '_cr', { description: 'Reads the creatives: image link, small thumbnail, the video (or the first video of a placement-asset ad), format and the post it runs as.', fn: crRows });
    dash.loader(p + '_vid', { description: 'Reads each video’s cover picture.', fn: vidRows });
  });

  // ---------- chain: ads → their creatives → their videos, for the client on screen ----------
  const SECTION = { z: 'zayma-client', b: 'berkowits-client', sa: 'sky-client', st: 'sky-client' };
  const ID = /^[0-9]{5,25}$/;
  dash.onData(() => {
    const set = {}, p0 = dash.params();
    ACCTS.forEach((p) => {
      const sec = document.getElementById(SECTION[p]);
      if (!sec || sec.hidden) return;
      const a = dash.data(p + '_ads');
      if (a.status === 'ok' && Array.isArray(a.data)) {
        const ids = [...new Set(a.data.map((r) => r.creative_id).filter((x) => x && ID.test(x)))].slice(0, 50);
        if (ids.length && String(ids) !== String(p0[p + '_cids'] || '')) set[p + '_cids'] = ids;
      }
      const c = dash.data(p + '_cr');
      if (c.status === 'ok' && Array.isArray(c.data) && !set[p + '_cids']) {
        const v = [...new Set(c.data.filter((r) => !r.image).map((r) => r.video_id).filter((x) => x && ID.test(x)))].slice(0, 50);
        if (v.length && String(v) !== String(p0[p + '_vids'] || '')) set[p + '_vids'] = v;
      }
    });
    if (Object.keys(set).length) dash.setParams(set);
  });

  // ---------- join, judge, rank ----------
  const CATALOG_PIC = 'img/catalog.jpg'; // picture chosen for catalogue ads
  const rd = (x, d) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
  const daysLive = (t) => { const ms = Date.parse(t || ''); return Number.isFinite(ms) ? Math.max(0, Math.floor((Date.now() - ms) / 864e5)) : null; };
  const maps = (cr, vid, th) => { const c = {}, v = {}, t = {}; (cr || []).forEach((r) => { c[r.id] = r; }); (vid || []).forEach((r) => { v[r.id] = r; }); (th || []).forEach((r) => { if (r && r.creative_id != null && /^img\/[0-9]+\.jpg$/.test(r.url || '')) t[String(r.creative_id)] = r.url; }); return { c, v, t }; };
  const base = (a, m, acct) => {
    const c = m.c[a.creative_id], v = c && c.video_id ? m.v[c.video_id] : null;
    const isVid = !!(c && c.video_id) || (a.v2s || 0) > 0;
    const isCat = c ? c.catalog : /catalog/i.test(a.campaign_name || '');
    const format = isCat ? 'Catalogue' : isVid ? 'Video' : 'Image';
    const pic = m.t[a.creative_id] || (isCat ? CATALOG_PIC : null) || (c && c.image) || (v && v.picture) || (c && c.thumb) || null;
    const story = c && c.story && /^[0-9_]+$/.test(c.story) ? c.story : null;
    return {
      id: a.id, acct: acct || null, name: a.name, campaign: a.campaign_name, status: a.status, format,
      thumb: pic && /^(https:\/\/|img\/)/.test(pic) ? pic : null, link: story ? 'https://www.facebook.com/' + story : null,
      days: daysLive(a.created), spend: rd(a.spend, 0),
      ctr: a.impressions ? rd(((a.link_click || 0) / a.impressions) * 100, 1) : null,
      hook: isVid && a.impressions && a.v2s != null ? rd((a.v2s / a.impressions) * 100, 1) : null
    };
  };
  // Status vs the average cost per result of the same kind of ad in this list.
  const judge = (rows, unit, money) => {
    const total = rows.reduce((t, r) => t + (r.spend || 0), 0);
    const grp = {};
    rows.forEach((r) => { const g = (grp[r.group] = grp[r.group] || { s: 0, n: 0 }); g.s += r.spend || 0; g.n += r.res || 0; });
    return rows.map((r) => {
      const g = grp[r.group], avg = g.n ? g.s / g.n : null, share = total ? (r.spend / total) * 100 : 0, d = r.days, u = r.unit || unit;
      let st, note;
      const dTxt = d == null ? '' : d + (d === 1 ? ' day' : ' days') + ' live';
      if (!r.res && avg && r.spend >= 2 * avg && (d == null || d >= 3)) {
        st = 'Pause'; note = 'Spent ' + money(r.spend) + ', over 2× the average cost per ' + u + ', with no ' + u + ' yet. Pause it or swap the creative.';
      } else if (share < 5 || (d != null && d < 3)) {
        st = 'Testing'; note = (share < 5 ? 'Under 5% of spend' + (dTxt ? ', ' + dTxt : '') : 'Only ' + dTxt) + '. Let it reach signal before judging.';
      } else if (!r.res) {
        st = 'Watch'; note = 'No ' + u + ' yet on ' + money(r.spend) + '. Give it 3 more days at current budget, then pause if it has not moved.';
      } else if (avg && r.cpr <= avg * 0.8) {
        st = 'Winner'; note = Math.round((1 - r.cpr / avg) * 100) + '% cheaper than the average cost per ' + u + '. Raise its budget 20% and make 2 new versions of it.';
      } else if (avg && r.cpr >= avg * 1.2) {
        st = 'Watch'; note = 'Costing ' + Math.round((r.cpr / avg - 1) * 100) + '% more than the average per ' + u + '. Give it 3 more days at current budget, then cut 30% if it has not moved.';
      } else {
        st = 'Steady'; note = 'Within 20% of the average cost per ' + u + '. Keep it running as it is.';
      }
      return { ...r, share: rd(share, 1), avg_cpr: rd(avg, 0), verdict: st, note, is_new: d != null && d <= 7 ? 'yes' : 'no' };
    });
  };
  const rank = (rows) => rows.sort((x, y) => (y.res || 0) - (x.res || 0) || (x.cpr == null ? 1e12 : x.cpr) - (y.cpr == null ? 1e12 : y.cpr) || (y.spend || 0) - (x.spend || 0)).map((r, i) => ({ ...r, rank: i + 1 }));
  // ---------- product categories (Hokipo 2 only) ----------
  // Worked out from the ad name (then the campaign name) each time the page draws, so it needs nothing
  // extra in data.json and keeps working whichever way the daily refresh saves the numbers.
  // First match wins: 'sofa mat' and 'recliner' come before the general 'sofa' rule.
  const CATS = {
    hokipo: [
      ['Sofa mat', /sofa\s*mat|tassel\s*mat|bell?e\s*lace/i],
      ['Recliner cover', /recliner/i],
      ['Sofa throw', /throw|simran/i],
      ['Sofa cover', /sofa|quilted|polka/i],
      ['Table mat', /table\s*mat/i],
      ['Table cloth', /table\s*cloth/i],
      ['AC blanket', /a\.?\s*c\.?\s*blanket/i],
      ['Bedsheet', /bed\s*sheet/i],
      ['Pegboard', /peg\s*board/i],
      ['Trivets', /trivet/i],
      ['Sensor dustbin', /dustbin/i],
      ['Cushion cover', /cushion/i],
      ['Homepage', /home\s*page/i],
      ['All-product catalogue', /catalog/i],
      ['Meme', /meme/i]
    ]
  };
  const catOf = (rules, a) => {
    for (const txt of [a.name || '', a.campaign_name || '']) for (const [label, re] of rules) if (re.test(txt)) return label;
    return 'Other';
  };
  const TOP = 50;
  const inr = (x) => dash.cur() + Math.round(x).toLocaleString('en-IN');
  const aed = (x) => 'AED ' + Math.round(x).toLocaleString('en-US');

  dash.calc('z_wins', {
    inputs: ['z_ads', 'z_cr', 'z_vid', 'thumbs'], title: 'Zayma: creative winners',
    description: 'Top 50 ads by spend in the dates, with their creative. Per ad: purchases, cost per purchase, ROAS, link CTR, hook (25% video views ÷ impressions, videos). Status against the average cost per purchase of these ads: Pause = 2× that spent with no purchase; Testing = under 5% of spend or under 3 days live; Winner = 20%+ cheaper; Watch = 20%+ dearer or no purchase yet; else Steady. Most purchases first.',
    fn: (ads, cr, vid, thumbs) => {
      const m = maps(cr, vid, thumbs), rules = CATS[dash.params().ec];
      // ads arrive biggest spend first: top = in the top 50 by spend (what 'All' shows)
      const rows = ads.map((a, i) => {
        const r = base(a, m), res = a.purchases || 0, rev = a.purchase_value || 0;
        return { ...r, group: 'all', ctwa: 'no', res, top: i < TOP, cat: rules ? catOf(rules, a) : null, cpr: res ? rd(a.spend / res, 0) : null, cpr_label: 'CPP', roas: a.spend ? rd(rev / a.spend, 2) : null,
          r3a_label: 'Purchases', r3a: res, r3b_label: 'ROAS', r3b: a.spend ? rd(rev / a.spend, 2) : null, r3b_kind: 'x' };
      });
      return rank(judge(rows, 'purchase', inr));
    }
  });

  dash.calc('b_wins', {
    inputs: ['b_ads', 'b_cr', 'b_vid', 'thumbs'], title: 'Berkowits: creative winners',
    description: 'Top 50 ads by spend in the dates, with their creative. Result per ad: Product = ConfmPageView orders; Service lead forms = Meta leads; Service CTWA = leads + WhatsApp conversations; Grow = AI hair analyses. Hook = 25% video views ÷ impressions (videos). Status against the average cost per result of the same kind of ad (Product, Service form, Service CTWA, Grow): Pause = 2× that spent with no result; Testing = under 5% of spend or under 3 days live; Winner = 20%+ cheaper; Watch = 20%+ dearer or no result yet; else Steady. Qualified leads come only per campaign from the CRM, so they are not on the cards.',
    fn: (ads, cr, vid, thumbs) => {
      const m = maps(cr, vid, thumbs);
      const rows = ads.map((a) => {
        const r = base(a, m), n = a.campaign_name || '';
        if (/service/i.test(n)) {
          const ctwa = /ctwa/i.test(n), leads = a.lead || 0, chats = ctwa ? a.chats || 0 : 0, res = leads + chats, cpr = res ? rd(a.spend / res, 0) : null;
          return ctwa
            ? { ...r, group: 'S-ctwa', ctwa: 'yes', unit: 'conversation', res, cpr, cpr_label: 'CPL', r3a_label: 'Conversations', r3a: chats, r3b_label: 'Cost / convo', r3b: chats ? rd(a.spend / chats, 0) : null, r3b_kind: 'money' }
            : { ...r, group: 'S-form', ctwa: 'no', unit: 'lead', res, cpr, cpr_label: 'CPL', r3a_label: 'Leads', r3a: leads, r3b_label: 'Cost / lead', r3b: cpr, r3b_kind: 'money' };
        }
        if (/product/i.test(n)) {
          const ok = /ConfmPageView/.test(a.result_ind || ''), res = ok ? a.result_count || 0 : 0, rev = ok ? a.result_value || 0 : 0;
          return { ...r, group: 'P', ctwa: 'no', unit: 'order', res, cpr: res ? rd(a.spend / res, 0) : null, cpr_label: 'CPO',
            r3a_label: 'Orders', r3a: res, r3b_label: 'ROAS', r3b: a.spend ? rd(rev / a.spend, 2) : null, r3b_kind: 'x' };
        }
        const grow = /grow/i.test(n), res = grow ? (/ai_ha_goal_submit/.test(a.result_ind || '') ? a.result_count || 0 : 0) : a.result_count || 0;
        return { ...r, group: grow ? 'G' : 'O', ctwa: 'no', unit: grow ? 'analysis' : 'result', res, cpr: res ? rd(a.spend / res, 0) : null, cpr_label: grow ? 'CPA' : 'CPR',
          r3a_label: grow ? 'AI analyses' : 'Results', r3a: res, r3b_label: 'Link clicks', r3b: a.link_click, r3b_kind: 'num' };
      });
      return rank(judge(rows, 'result', inr));
    }
  });

  // Sky Sham: one client, two ad accounts (sa = Sky Sham, st = Sky Tours). The kind of ad comes from its
  // campaign (sky.js SKY.typeOf): lead form (Leads objective), WhatsApp (sales / engagement / messages) or other.
  const aedc = (x) => 'AED ' + Z.num(x, x < 100 ? 2 : 0);
  dash.calc('sky_wins', {
    inputs: ['sa_ads', 'sa_cr', 'sa_vid', 'st_ads', 'st_cr', 'st_vid', 'thumbs'], title: 'Sky Sham: creative winners',
    description: 'Top 50 ads by spend in each account (Sky Sham and Sky Tours), with their creative. Enquiries per ad = Meta leads + WhatsApp conversations started. Hook = 25% video views ÷ impressions (videos). Status against the average cost per enquiry of the same kind of ad (WhatsApp, lead form or other) across both accounts: Pause = 2× that spent with none; Testing = under 5% of spend or under 3 days live; Winner = 20%+ cheaper; Watch = 20%+ dearer or none yet; else Steady. Most enquiries first.',
    fn: (sa, saCr, saVid, st, stCr, stVid, thumbs) => {
      const c2 = (x) => rd(x, x < 100 ? 2 : 0);
      const one = (ads, cr, vid, p, acct) => { const m = maps(cr, vid, thumbs); return ads.map((a) => {
        const r = base(a, m, acct), t = window.SKY ? SKY.typeOf(p, a.campaign_id) : 'wa';
        const leads = a.lead || 0, chats = a.chats || 0, res = leads + chats, cpr = res ? c2(a.spend / res) : null;
        const common = { ...r, group: t, unit: 'enquiry', res, cpr, cpr_label: 'Cost / enquiry' };
        return t === 'form'
          ? { ...common, ctwa: 'no', r3a_label: 'Leads', r3a: leads, r3b_label: 'Cost / lead', r3b: leads ? c2(a.spend / leads) : null, r3b_kind: 'money' }
          : { ...common, ctwa: t === 'wa' ? 'yes' : 'no', r3a_label: 'WhatsApp chats', r3a: chats, r3b_label: 'Cost / chat', r3b: chats ? c2(a.spend / chats) : null, r3b_kind: 'money' };
      }); };
      // awareness / traffic ads are not meant to bring enquiries: no Pause / Watch verdict for them
      return rank(judge(one(sa, saCr, saVid, 'sa', 'Sky Sham').concat(one(st, stCr, stVid, 'st', 'Sky Tours')), 'enquiry', aedc).map((r) => (r.group !== 'other' ? r
        : { ...r, verdict: 'Steady', note: 'Awareness / traffic ad: judged on reach and clicks, not enquiries (link CTR ' + Z.pct(r.ctr, 1) + ').' })));
    }
  });

  // ---------- drawing: cards ----------
  const CUR = { z_wins: (x) => Z.inr(x), b_wins: (x) => Z.inr(x), sky_wins: (x) => (x == null ? '—' : 'AED ' + Z.num(x, Number.isInteger(x) ? 0 : 2)) };
  const SVG = 'http://www.w3.org/2000/svg';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const icon = (d, cls) => { const s = document.createElementNS(SVG, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', cls); const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p); return s; };
  const WA = 'M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.8 0-1.3.7-2 1-2.3.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.1 1.3z';
  const SHARE = 'M18 16a3 3 0 0 0-2.4 1.2l-6.7-3.4a3 3 0 0 0 0-1.6l6.7-3.4A3 3 0 1 0 15 7l-6.7 3.4a3 3 0 1 0 0 3.2L15 17a3 3 0 1 0 3-1z';
  const mark = (e, src, field, id) => { e.dataset.source = src; e.dataset.field = field; e.dataset.where = 'id=' + id; return e; };

  const catPick = {}; // chosen category per account, kept while the page is open
  dash.draw('cr_grid', (box) => {
    const src = box.dataset.source;
    const d = dash.data(src);
    Z.loadState(box, d.status);
    if (d.status === 'loading') { box.replaceChildren(); return; }
    if (d.status !== 'ok' || !Array.isArray(d.data)) { box.replaceChildren(el('p', 'z-empty', d.status === 'error' ? 'The creatives did not load.' : '—')); return; }
    if (!d.data.length) { box.replaceChildren(el('p', 'z-empty', 'No ads spent in these dates.')); return; }
    const money = CUR[src] || ((x) => Z.num(x));
    const fmt3 = (kind, x) => (x == null ? '—' : kind === 'x' ? Z.x(x) : kind === 'money' ? money(x) : Z.num(x));
    // category chips (only when the rows carry a category, i.e. Hokipo 2)
    const hasCat = d.data.some((r) => r.cat);
    const key = src + '|' + (dash.params().ec || '');
    let rows = d.data.filter((r) => r.top !== false);
    let bar = null;
    if (hasCat) {
      const tot = {};
      d.data.forEach((r) => { const t = (tot[r.cat] = tot[r.cat] || { n: 0, s: 0 }); t.n++; t.s += r.spend || 0; });
      const cats = Object.keys(tot).sort((a, b) => (a === 'Other') - (b === 'Other') || tot[b].s - tot[a].s);
      let pick = catPick[key];
      if (pick && !tot[pick]) pick = null;
      if (pick) rows = d.data.filter((r) => r.cat === pick);
      bar = el('div', 'zc-cats');
      bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Filter by product category');
      const chip = (label, val, n) => {
        const b = el('button', 'zc-chip' + ((pick || null) === val ? ' is-on' : ''));
        b.type = 'button'; b.setAttribute('aria-pressed', (pick || null) === val ? 'true' : 'false');
        b.append(document.createTextNode(label), el('span', 'zc-chip-n', String(n)));
        b.addEventListener('click', () => { catPick[key] = val; dash.draw('cr_grid'); });
        return b;
      };
      bar.append(chip('All', null, d.data.filter((r) => r.top !== false).length), ...cats.map((c) => chip(c, c, tot[c].n)));
    }
    const cards = rows.slice(0, 50).map((r) => {
      const card = el('article', 'zc-cr zc-' + r.verdict.toLowerCase());
      // thumbnail
      const th = el('div', 'zc-th');
      th.append(el('div', 'zc-ph', r.format.toUpperCase()));
      if (r.thumb) {
        const img = document.createElement('img');
        img.alt = r.name; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => { img.hidden = true; });
        img.src = r.thumb;
        th.append(img);
      }
      const tl = el('div', 'zc-tl');
      if (r.ctwa === 'yes') { const p = el('span', 'zc-pill zc-ctwa'); p.append(icon(WA, 'zc-ic'), document.createTextNode('CTWA')); tl.append(p); }
      if (r.is_new === 'yes') tl.append(el('span', 'zc-pill zc-new', 'New'));
      th.append(tl, mark(el('span', 'zc-pill zc-st', r.verdict), src, 'verdict', r.id), el('span', 'zc-pill zc-fmt', r.format));
      card.append(th);
      // body
      const body = el('div', 'zc-bd');
      const nm = mark(el('div', 'zc-name', r.name), src, 'name', r.id); nm.title = r.name;
      const cp = el('div', 'zc-camp', (r.acct ? r.acct + ' · ' : '') + r.campaign); cp.title = r.campaign;
      body.append(nm, cp);
      const mx = el('div', 'zc-mx');
      const m = (label, field, text, pill) => { const c = el('div', 'zc-m'); const v = mark(el('b', pill ? 'zc-cpl' : null, text), src, field, r.id); c.append(el('span', 'zc-ml', label), v); mx.append(c); };
      m('Spend', 'spend', money(r.spend));
      m(r.cpr_label, 'cpr', r.cpr == null ? '—' : money(r.cpr), true);
      m('CTR', 'ctr', Z.pct(r.ctr, 1));
      m('Hook', 'hook', Z.pct(r.hook, 1));
      m(r.r3a_label, 'r3a', fmt3('num', r.r3a));
      m(r.r3b_label, 'r3b', fmt3(r.r3b_kind, r.r3b));
      body.append(mx, mark(el('p', 'zc-note', r.note), src, 'note', r.id));
      const ft = el('div', 'zc-ft');
      if (r.link) {
        const b = el('button', 'zc-share'); b.type = 'button'; b.dataset.url = r.link; b.dataset.title = r.name;
        b.setAttribute('aria-label', 'Share ' + r.name);
        b.append(icon(SHARE, 'zc-ic'), el('span', 'zc-share-t', 'Share'), el('span', 'zc-share-ok', 'Link copied'));
        ft.append(b);
      }
      body.append(ft);
      card.append(body);
      return card;
    });
    box.replaceChildren(...(bar ? [bar] : []), ...cards);
  });

  // Share: the phone's share sheet, else copy the ad's link, else open the ad.
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('.zc-share') : null;
    if (!b) return;
    const url = b.dataset.url, title = b.dataset.title || 'Ad';
    if (!/^https:\/\//.test(url || '')) return;
    const copied = () => { b.classList.add('is-copied'); setTimeout(() => b.classList.remove('is-copied'), 1800); };
    const open = () => { try { window.open(url, '_blank', 'noopener'); } catch (err) { /* nothing more to try */ } };
    const copy = () => (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url).then(copied, open) : open());
    if (navigator.share) navigator.share({ title, url }).catch((err) => { if (!err || err.name !== 'AbortError') copy(); });
    else copy();
  });
})();
