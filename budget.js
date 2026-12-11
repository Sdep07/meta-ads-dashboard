// ===== Current daily budget (live settings, not tied to the selected dates) =====
// Campaign budget (CBO) sits on the campaign; ad set budget (ABO) on each ad set. Active ones only.
const budgRows = ({ answer }) => {
  if (answer && answer.error) throw new Error(typeof answer.error === 'string' ? answer.error : (answer.error.message || 'Meta Ads error'));
  const raw = answer && answer.ad_entities;
  if (raw == null) throw new Error('Meta Ads sent no ad_entities in its answer');
  const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const amt = (v) => { if (v && typeof v === 'object' && 'value' in v) v = v.value; const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : null; };
  const rows = list.map((r) => ({
    id: String(r.id), name: r.name == null ? '' : String(r.name),
    campaign_name: r.campaign_name == null ? null : String(r.campaign_name),
    status: r.effective_status == null ? null : String(r.effective_status),
    daily_budget: amt(r.daily_budget), lifetime_budget: amt(r.lifetime_budget)
  }));
  return { data: rows, truncated: !!(answer.pagination && answer.pagination.next_cursor) };
};
['z_budg_c', 'z_budg_a', 'b_budg_c', 'b_budg_a'].forEach((id) =>
  dash.loader(id, { description: 'Reads the active campaigns’ or ad sets’ daily and lifetime budgets from Meta Ads as plain rupee numbers.', fn: budgRows })
);

const bType = (name) => (/service/i.test(name) ? 'Service' : /product/i.test(name) ? 'Product' : /grow/i.test(name) ? 'Grow' : 'Other');
const budgList = (camps, sets, typed) => {
  const out = [];
  camps.forEach((c) => {
    if (c.daily_budget != null || c.lifetime_budget != null) out.push({ id: c.id, name: c.name, level: 'Campaign budget', campaign: c.name, daily_budget: c.daily_budget, lifetime_budget: c.lifetime_budget });
  });
  if (typed) {
    // Berkowits: ad set budgets added up per campaign (campaign-level view)
    const g = {};
    sets.forEach((s) => {
      if (s.daily_budget == null && s.lifetime_budget == null) return;
      const k = s.campaign_name || s.name;
      const o = g[k] || (g[k] = { id: 'c:' + k, name: k, n: 0, campaign: k, daily_budget: null, lifetime_budget: null });
      o.n += 1;
      if (s.daily_budget != null) o.daily_budget = (o.daily_budget || 0) + s.daily_budget;
      if (s.lifetime_budget != null) o.lifetime_budget = (o.lifetime_budget || 0) + s.lifetime_budget;
    });
    Object.values(g).forEach((o) => out.push({ id: o.id, name: o.name, level: 'Ad set budget', sets: o.n, campaign: o.campaign, daily_budget: o.daily_budget, lifetime_budget: o.lifetime_budget }));
  } else sets.forEach((s) => {
    if (s.daily_budget != null || s.lifetime_budget != null) out.push({ id: s.id, name: s.name, level: 'Ad set budget', campaign: s.campaign_name, daily_budget: s.daily_budget, lifetime_budget: s.lifetime_budget });
  });
  const total = out.reduce((t, r) => t + (r.daily_budget || 0), 0);
  out.forEach((r) => {
    if (typed) r.type = bType(r.campaign || r.name);
    r.share = total && r.daily_budget != null ? Math.round((r.daily_budget / total) * 1000) / 10 : null;
  });
  return out.sort((a, b) => (b.daily_budget || 0) - (a.daily_budget || 0));
};
const budgSum = (rows, typed) => {
  const sum = (f) => rows.filter(f).reduce((t, r) => t + (r.daily_budget || 0), 0);
  const m = (metric, value) => ({ metric, value, prev: null, change_pct: null });
  const out = [
    m('bud_total', sum(() => true)),
    m('bud_cbo', sum((r) => r.level === 'Campaign budget')),
    m('bud_abo', sum((r) => r.level === 'Ad set budget')),
    m('bud_n', rows.filter((r) => r.daily_budget != null).length),
    m('bud_life', rows.filter((r) => r.lifetime_budget != null).length)
  ];
  if (typed) out.push(m('bud_p', sum((r) => r.type === 'Product')), m('bud_s', sum((r) => r.type === 'Service')), m('bud_g', sum((r) => r.type === 'Grow')));
  return out;
};

dash.calc('z_budget', {
  inputs: ['z_budg_c', 'z_budg_a'], title: 'Zayma: current budgets',
  description: 'Every active campaign budget and ad set budget, largest daily budget first; share = part of the total daily budget.',
  fn: (c, a) => budgList(c, a, false)
});
dash.calc('z_budget_sum', {
  inputs: ['z_budget'], title: 'Zayma: total daily budget',
  description: 'Sum of active daily budgets, split into campaign budgets and ad set budgets; also how many budgets and how many lifetime budgets.',
  fn: (rows) => budgSum(rows, false)
});
dash.calc('b_budget', {
  inputs: ['b_budg_c', 'b_budg_a'], title: 'Berkowits: current budgets',
  description: 'Every active campaign budget and ad set budget, typed Product / Service / Grow from the campaign name.',
  fn: (c, a) => budgList(c, a, true)
});
dash.calc('b_budget_sum', {
  inputs: ['b_budget'], title: 'Berkowits: total daily budget',
  description: 'Sum of active daily budgets, in total, by campaign vs ad set budget, and by Product / Service / Grow.',
  fn: (rows) => budgSum(rows, true)
});

Object.assign(Z.KPI, {
  bud_total: { f: (v) => Z.inr(v), g: 0 }, bud_cbo: { f: (v) => Z.inr(v), g: 0 }, bud_abo: { f: (v) => Z.inr(v), g: 0 },
  bud_n: { f: (v) => Z.num(v), g: 0 }, bud_life: { f: (v) => Z.num(v), g: 0 },
  bud_p: { f: (v) => Z.inr(v), g: 0 }, bud_s: { f: (v) => Z.inr(v), g: 0 }, bud_g: { f: (v) => Z.inr(v), g: 0 }
});

const budCols = (typed) => [
  { f: 'name', wide: true }, { f: 'level', fmt: (v, r) => (r.sets ? 'Ad set budgets (' + r.sets + ' ad sets)' : v) }, ...(typed ? [{ f: 'type' }] : []),
  { f: 'daily_budget', num: true, fmt: (v) => (v == null ? '—' : Z.inr(v)) },
  { f: 'share', num: true, fmt: (v) => Z.pct(v), bar: '#0866ff' },
  { f: 'lifetime_budget', num: true, fmt: (v) => (v == null ? '—' : Z.inr(v)) }
];
dash.draw('z_budget_tbl', (tb) => Z.table(tb, 'z_budget', budCols(false), 'id'));
dash.draw('b_budget_tbl', (tb) => Z.table(tb, 'b_budget', budCols(true), 'id'));
