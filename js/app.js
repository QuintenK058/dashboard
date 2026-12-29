// App shell: global controls, routing, Overview page. Renders numbers; never computes them.
import { DEFAULT_SETTINGS, SUPPLIER_PRICES, PRESETS, rangeFor, prevRange, daysBetween, addDays, fmt, delta, zone } from './engine.js';
import { buildModel, totals, computeMetrics, METRIC, series, waterfall, productTable, adTable, alerts } from './metrics.js';
import { demoData } from './demo.js';
import { loadLive } from './live.js';
import { barsAndLine, roasBand, waterfallRows, esc } from './charts.js';
import { renderPnl } from './pages/pnl.js';
import { renderProducts } from './pages/products.js';
import { renderAds } from './pages/ads.js';
import { renderFunnel } from './pages/funnel.js';
import { renderCustomers } from './pages/customers.js';
import { renderOwned } from './pages/owned.js';
import { renderCash } from './pages/cash.js';
import { renderOps } from './pages/ops.js';
import { renderGoals } from './pages/goals.js';
import { renderSettings } from './pages/settings.js';
import { renderBackend } from './pages/backend.js';
import { renderInbox } from './pages/inbox.js';

{
  const TABS = [
    ['overview', 'Overview'], ['pnl', 'P&L'], ['products', 'Products'], ['ads', 'Ads'], ['funnel', 'Funnel & CRO'],
    ['customers', 'Customers & LTV'], ['owned', 'Email, SMS & upsells'], ['cash', 'Cash & payments'], ['ops', 'Operations'],
    ['goals', 'Goals & forecast'], ['inbox', 'Inbox'], ['backend', 'Back-end'], ['config', 'Settings'],
  ];
  const SOON = {
    pnl: ['Day / week / month table with every revenue, cost and profit column', 'Totals row, sticky header', 'CSV / XLSX export', 'Drill-down from a day to its orders and ads', 'Refunds by refund date or by order date'],
    products: ['Per SKU: units, revenue, COGS, gross margin, CM, BE CPA, BER (Pure/Real), Scale ROAS', 'Verdict: GO / UPSELL ONLY / DON’T ADVERTISE', 'Multi-unit table: what the 2nd–4th unit adds', 'Scenario sliders: FX, GST, discount, Whop fee, holder cost, price'],
    ads: ['Campaign → ad set → ad tree with all Meta metrics', 'Kill line (2× BE CPA) and test line (3×), verdict KILL / OPTIMIZE / SCALE / WAIT', 'Creative fatigue flags (frequency > 2.5, CTR −30% vs first 3 days)', 'Performance by product, angle, hook type and format from ad names', 'Meta-reported vs Shopify-attributed'],
    funnel: ['Sessions → ATC → checkout → purchase', 'By device and landing page (home, product, /pages/ac1–ac3)', 'Revio checkout drop-off', 'Trend lines'],
    customers: ['Cohort heatmap (revenue and contribution)', 'Repeat rate 30/60/90/180 d', 'LTV:CAC, CAC payback', 'New vs returning'],
    owned: ['Klaviyo flows WW | 01 Welcome … 05 Sunset', 'Campaigns, pop-up signups and signup → purchase', 'Revio post-purchase and Zobi SMS upsells', 'Owned-channel share of revenue'],
    cash: ['Whop balance, pending, payouts timeline, reserves', 'Disputes, refunds, supplier payables', '30-day cash forecast', 'FX exposure, GST threshold gauge'],
    ops: ['Fulfilment and delivery times', 'Delayed orders with tracking links', 'Tracking exceptions, unfulfilled > 2 days'],
    goals: ['Monthly targets and pacing', 'Run-rate to month end', 'What-if CPA / AOV', 'Break-even orders per day'],
    config: ['COGS table editor with effective dates', 'Variant → supplier key mapping, holder cost', 'Fixed costs, targets, fee settings, GST toggle, FX override', 'Reporting timezone, number format', 'Connections and sync logs, alert thresholds'],
  };

  // ---------- state (one viewer's conveniences only) ----------
  const LS = 'ww.cc.state';
  let state = { preset: 'last7', compare: true, currency: 'EUR', mode: 'real', custom: null, source: 'live' };
  try {
    Object.assign(state, JSON.parse(localStorage.getItem(LS) || '{}'));
  } catch {}
  const save = () => {
    try {
      localStorage.setItem(LS, JSON.stringify(state));
    } catch {}
  };

  // ---------- data ----------
  // Settings = code defaults, overlaid by the owner's saved doc (db `config/settings`) once it loads.
  let stored = null;
  const live = { raw: null, status: '', busy: false, mcp: undefined };
  const demoFixed = demoData('UTC').fixedCosts;
  let settings;
  let raw;
  let model;
  let today;
  let targets;
  const store = { status: 'Loading saved settings…', canWrite: false, ref: null };
  function rebuild() {
    const r = stored?.rules || {};
    settings = {
      ...DEFAULT_SETTINGS, ...r,
      fees: { ...DEFAULT_SETTINGS.fees, ...(stored?.fees || {}) },
      alerts: { ...DEFAULT_SETTINGS.alerts, ...(stored?.alerts || {}) },
      fxBase: { ...DEFAULT_SETTINGS.fxBase, ...(stored?.fxBase || {}) },
      fxOverrides: stored?.fxOverrides || {},
      supplierExtra: stored?.supplierExtra || [],
    };
    settings.supplierPrices = [...SUPPLIER_PRICES, ...settings.supplierExtra];
    settings.liveSince ||= '2026-11-26';
    if (state.source === 'live' && live.raw) raw = live.raw;
    else if (!raw || raw.mode !== 'demo' || raw.tz !== settings.timezone) {
      raw = demoData(settings.timezone);
      raw.tz = settings.timezone;
    }
    raw.defaultFixedCosts = demoFixed;
    settings.fixedCosts = stored?.fixedCosts || (raw.mode === 'live' ? [] : raw.defaultFixedCosts);
    targets = stored?.targets && Object.keys(stored.targets).length ? stored.targets : raw.targets;
    model = buildModel(raw, settings);
    today = raw.today;
  }
  rebuild();

  // ---------- live data through the viewer's connectors ----------
  async function loadLiveData() {
    if (live.busy) return;
    live.busy = true;
    live.status = 'Connecting…';
    render();
    if (live.mcp === undefined) live.mcp = window.claude?.use ? await window.claude.use('mcp').catch(() => null) : null;
    if (!live.mcp) {
      live.status = 'Live data needs the artifact open in Claude while signed in, with your Shopify and Revio connectors. Showing demo data.';
      live.busy = false;
      state.source = 'demo';
      rebuild();
      render();
      return;
    }
    live.raw = await loadLive(live.mcp, { tz: settings.timezone, since: settings.liveSince, onProgress: (t) => { live.status = t; renderLiveBar(); } });
    live.busy = false;
    const bad = live.raw.sources.filter((x) => x.status === 'error');
    live.updatedAt = Date.now();
    const at = new Date(live.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    live.status = (bad.length ? bad.map((x) => x.name + ': ' + x.note).join(' · ') + ' · ' : '') + 'Updated ' + at;
    rebuild();
    render();
  }

  async function connectStore() {
    const db = window.claude?.use ? await window.claude.use('db').catch(() => null) : null;
    if (!db) {
      store.status = 'Saving is unavailable here (open the artifact in Claude while signed in). Using defaults.';
      if ((location.hash || '').slice(1) === 'config') render();
      return;
    }
    store.ref = db.doc('config/settings');
    store.canWrite = true;
    const timer = setTimeout(() => {
      store.status = 'Saved settings can’t be reached yet; showing defaults.';
      if ((location.hash || '').slice(1) === 'config') render();
    }, 10000);
    store.ref.onSnapshot((snap) => {
      if (!snap.metadata.fromCache) clearTimeout(timer);
      const d = snap.exists ? snap.data() : null;
      const changed = JSON.stringify(d) !== JSON.stringify(stored);
      stored = d ? JSON.parse(JSON.stringify(d)) : null;
      store.status = d ? 'Saved ' + String(d.updatedAt || '').slice(0, 16).replace('T', ' ') + ' UTC' : 'Using defaults (nothing saved yet)';
      if (changed) rebuild();
      render();
    }, (e) => {
      clearTimeout(timer);
      store.status = 'Saved settings unavailable (' + e.code + '); using defaults.';
      if (e.code === 'revoked') store.canWrite = false;
      render();
    });
  }
  async function saveSettings(doc) {
    if (!store.ref) return false;
    try {
      await store.ref.set(doc);
      return true;
    } catch (e) {
      if (e?.code === 'invalid_argument') {
        store.canWrite = false;
        store.status = 'Only the owner can change settings.';
      } else store.status = 'Not saved (' + (e?.code || 'error') + '). Try again.';
      render();
      return false;
    }
  }
  connectStore();
  if (state.source === 'live') setTimeout(loadLiveData, 0);

  const f = (v, unit, o = {}) => fmt(v, unit, { currency: state.currency, style: settings.numberStyle, ...o });
  const fm = (id, v) => f(v, METRIC[id]?.unit || 'num');
  const ICON_I = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7v4.5M8 4.6v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

  // ---------- controls ----------
  const $ = (id) => document.getElementById(id);
  $('presets').innerHTML = PRESETS.map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('') + '<button data-v="custom">Custom</button>';
  $('tabs').innerHTML = TABS.map(([k, l]) => `<a href="#${k}" data-k="${k}">${l}</a>`).join('');

  function syncControls() {
    for (const b of $('presets').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === state.preset));
    $('cmp').firstElementChild.setAttribute('aria-pressed', String(state.compare));
    for (const b of $('cur').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === state.currency));
    for (const b of $('mode').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === state.mode));
    for (const b of $('src').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.v === state.source));
    renderLiveBar();
    $('custom').classList.toggle('on', state.preset === 'custom');
    const r = currentRange();
    $('cFrom').value = r.from;
    $('cTo').value = r.to;
    $('cFrom').max = $('cTo').max = today;
  }
  $('presets').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.v === 'custom' && !state.custom) state.custom = rangeFor('last30', today);
    state.preset = b.dataset.v;
    save();
    render();
  });
  $('cmp').addEventListener('click', () => {
    state.compare = !state.compare;
    save();
    render();
  });
  $('src').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || live.busy) return;
    state.source = b.dataset.v;
    save();
    if (state.source === 'live') loadLiveData();
    else {
      rebuild();
      render();
    }
  });
  // Refresh: drop cached connector results so every source is fetched fresh.
  function refreshNow() {
    if (live.busy) return;
    try { live.mcp?.invalidate?.(); } catch {}
    state.source = 'live';
    loadLiveData();
  }
  $('refreshBtn').addEventListener('click', refreshNow);
  const AUTO_MS = 10 * 60 * 1000;
  const autoRefresh = () => { if (state.source === 'live' && !live.busy && document.visibilityState === 'visible' && Date.now() - (live.updatedAt || 0) >= AUTO_MS) refreshNow(); };
  setInterval(autoRefresh, 60 * 1000);
  document.addEventListener('visibilitychange', autoRefresh);
  function renderLiveBar() {
    const rb = $('refreshBtn');
    rb.hidden = false;
    rb.disabled = !!live.busy;
    rb.classList.toggle('busy', !!live.busy);
    rb.querySelector('.rt').textContent = live.busy ? 'Updating…' : 'Refresh';
    const pill = $('dataPill');
    const isLive = state.source === 'live' && raw.mode === 'live';
    pill.textContent = live.busy ? 'Loading live…' : isLive ? 'Live data' : 'Demo data';
    pill.className = 'pill' + (isLive ? (raw.sources.some((x) => x.status === 'error') ? ' err' : ' live') : '');
    let bar = $('livebar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'livebar';
      bar.className = 'livebar';
      $('view').before(bar);
    }
    const show = state.source === 'live' || live.status;
    bar.hidden = !show;
    if (!show) return;
    const txt = isLive ? `<b>Live</b> since ${esc(raw.since)} · ${esc(raw.orders.length)} WoodWhisk orders · ${esc(live.status)}` : esc(live.status);
    bar.innerHTML = `<div class="wrap">${txt}</div>`;
  }
  for (const [id, key] of [['cur', 'currency'], ['mode', 'mode']]) {
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      state[key] = b.dataset.v;
      save();
      render();
    });
  }
  for (const id of ['cFrom', 'cTo']) {
    $(id).addEventListener('change', () => {
      let from = $('cFrom').value;
      let to = $('cTo').value;
      if (!from || !to) return;
      if (from > to) [from, to] = [to, from];
      state.custom = { from, to };
      save();
      render();
    });
  }

  function currentRange() {
    return rangeFor(state.preset, today, state.custom);
  }
  const rangeLabel = () => {
    const p = PRESETS.find(([k]) => k === state.preset);
    if (p) return p[1].toLowerCase();
    const r = currentRange();
    return r.from + ' to ' + r.to;
  };

  // ---------- overview ----------
  function kpiCard(id, m, pm, opts = {}) {
    const def = METRIC[id];
    const v = opts.value ?? m[id];
    const label = opts.label || def?.label || id;
    let cmp = '';
    if (state.compare && pm && !opts.noCompare) {
      const pv = pm[id];
      const d = delta(v, pv);
      const better = def?.better;
      const cls = d.pct == null || !better || Math.abs(d.pct) < 0.005 ? 'neu' : (d.pct > 0) === (better === 'up') ? 'up' : 'dn';
      const arrow = d.pct == null ? '' : d.pct > 0 ? '▲' : d.pct < 0 ? '▼' : '';
      cmp = `<div class="cmp"><span class="${cls}">${arrow} ${d.pct == null ? '–' : esc(fmt(Math.abs(d.pct), 'pct'))}</span><span>prev ${esc(fm(id, pv))}</span></div>`;
    }
    const ctx = opts.ctx ? `<div class="ctx">${opts.ctx}</div>` : '';
    const formula = opts.formula || def?.formula || '';
    const sources = (opts.sources || def?.sources || []).join(', ');
    const neg = typeof v === 'number' && v < 0 && (def?.unit === 'money' || opts.unit === 'money') ? ' negv' : '';
    return `<article class="kpi ${opts.status || ''}">
      <div class="lbl"><span>${esc(label)}</span><button class="info" aria-expanded="false" aria-label="How ${esc(label)} is calculated">${ICON_I}</button></div>
      <div class="val${neg}">${esc(opts.display ?? fm(id, v))}</div>${cmp}${ctx}
      <div class="def" hidden><b>Formula:</b> ${esc(formula)}<br><b>Source:</b> ${esc(sources)}</div></article>`;
  }

  const ZONE_TXT = { LOSING: 'LOSING zone', OPTIMIZE: 'OPTIMIZE zone', SCALE: 'SCALE zone', 'NO DATA': 'no data yet' };

  function nextAction(z, m, al) {
    const kills = al.filter((a) => a.title.startsWith('KILL')).map((a) => a.title.replace('KILL ad set: ', ''));
    const scales = al.filter((a) => a.title.startsWith('SCALE')).map((a) => a.title.replace('SCALE ad set: ', ''));
    if (z === 'LOSING') return `<b>Next:</b> blended return is under break-even. Cut spend first on ${kills.length ? esc(kills.join(', ')) : 'the weakest ad sets'}; protect only ad sets above BER ${esc(f(m.ber, 'x'))}.`;
    if (z === 'OPTIMIZE') return `<b>Next:</b> profitable but below the 20% target. Hold total budget${kills.length ? ', kill ' + esc(kills.join(', ')) : ''}${scales.length ? ', and move budget to ' + esc(scales.join(', ')) : ''}. Target MER ≥ ${esc(f(m.scaleRoas, 'x'))}.`;
    if (z === 'SCALE') return `<b>Next:</b> above Scale ROAS ${esc(f(m.scaleRoas, 'x'))}: raise budgets ~20% every 48 h on ${scales.length ? esc(scales.join(', ')) : 'the winning ad sets'} while MER holds.`;
    return '<b>Next:</b> not enough data in this range yet.';
  }

  function ruler(m) {
    const max = Math.max(4, (m.scaleRoas || 0) * 1.35, (m.mer || 0) * 1.12, (m.roas || 0) * 1.12);
    const p = (v) => Math.max(0, Math.min(100, (v / max) * 100));
    const ber = m.ber ?? max;
    const sc = m.scaleRoas ?? max;
    const nums = [];
    for (let i = 0; i <= Math.floor(max); i++) nums.push(`<span class="scale-n" style="left:${p(i)}%">${i}x</span>`);
    const mark = (cls, v, txt) => (v == null ? '' : `<div class="mark ${cls}" style="left:${p(v)}%"><i></i><span style="${p(v) > 85 ? 'transform:translateX(-100%)' : p(v) < 12 ? 'transform:none' : ''}">${esc(txt)}</span></div>`);
    return `<div class="ruler" role="img" aria-label="MER ${esc(f(m.mer, 'x'))} against break-even ${esc(f(m.ber, 'x'))} and scale ${esc(f(m.scaleRoas, 'x'))}">
      <div class="bar"><div class="z lose" style="width:${p(ber)}%"><span class="zl">${p(ber) > 18 ? 'Losing' : ''}</span></div><div class="z opt" style="width:${p(sc) - p(ber)}%"><span class="zl">${p(sc) - p(ber) > 16 ? 'Optimise' : ''}</span></div><div class="z scl" style="width:${100 - p(sc)}%"><span class="zl">Scale</span></div><div class="ticks"></div></div>
      ${nums.join('')}
      ${mark('mer', m.mer, 'MER ' + f(m.mer, 'x'))}${mark('meta', m.roas, 'Meta ROAS ' + f(m.roas, 'x'))}
    </div>`;
  }

  function overview() {
    const r = currentRange();
    const pr = prevRange(r);
    const t = totals(model, r, state.currency);
    const m = computeMetrics(t, settings, state.mode);
    const pm = computeMetrics(totals(model, pr, state.currency), settings, state.mode);
    const tt = computeMetrics(totals(model, { from: today, to: today }, state.currency), settings, state.mode);
    const al = alerts(model, today, state.mode);
    const z = zone(m.mer, m.ber, m.scaleRoas);
    const zColor = { LOSING: '#ff6b7f', OPTIMIZE: '#ffc35a', SCALE: '#34e3a0' }[z] || '#e8efff';
    const profit = m.netProfit || 0;

    const cashEur = raw.whop ? model.fx.convert(raw.whop.balance, raw.whop.currency || 'USD', state.currency, today) : null;
    const cpaStatus = m.blendedCpa == null ? '' : m.blendedCpa <= m.scaleCpa ? 'good' : m.blendedCpa <= m.beCpa ? 'warn' : 'bad';
    const zs = (v) => ({ LOSING: 'bad', OPTIMIZE: 'warn', SCALE: 'good' })[zone(v, m.ber, m.scaleRoas)] || '';
    const cards = [
      kpiCard('netRevenue', m, pm),
      kpiCard('orders', m, pm),
      kpiCard('aov', m, pm),
      kpiCard('adSpend', m, pm),
      kpiCard('roas', m, pm, { status: zs(m.roas), ctx: 'vs BER ' + esc(f(m.ber, 'x')) }),
      kpiCard('mer', m, pm, { status: zs(m.mer), ctx: 'Shopify truth · vs BER ' + esc(f(m.ber, 'x')) }),
      kpiCard('ber', m, pm, { ctx: state.mode === 'real' ? 'Real: after fees & discounts' : 'Pure: price − COGS only' }),
      kpiCard('scaleRoas', m, pm, { ctx: 'for ' + Math.round(settings.targetMargin * 100) + '% net margin after ads' }),
      kpiCard('blendedCpa', m, pm, { label: 'CPA vs break-even', status: cpaStatus, ctx: 'BE ' + esc(f(m.beCpa, 'money')) + ' · scale ' + esc(f(m.scaleCpa, 'money')) }),
      kpiCard('cogs', m, pm, { ctx: esc(f(m.cogsPct, 'pct')) + ' of net revenue' }),
      kpiCard('fees', m, pm, { ctx: esc(f(m.feesPct, 'pct')) + ' of net sales' }),
      kpiCard('grossProfit', m, pm, { ctx: esc(f(m.grossMargin, 'pct')) + ' gross margin' }),
      kpiCard('cm2', m, pm, { status: m.cm2 >= 0 ? 'good' : 'bad', ctx: esc(f(m.cm2Pct, 'pct')) + ' of net revenue' }),
      kpiCard('netProfit', m, pm, { status: m.netProfit >= 0 ? 'good' : 'bad', ctx: 'after ' + esc(f(m.fixed, 'money')) + ' fixed costs' }),
      kpiCard('netMargin', m, pm, { status: m.netMargin == null ? '' : m.netMargin >= settings.targetMargin ? 'good' : m.netMargin >= 0 ? 'warn' : 'bad', ctx: 'target ' + Math.round(settings.targetMargin * 100) + '%' }),
      kpiCard('refundRate', m, pm, { status: m.refundRate > settings.alerts.refundRate7d ? 'bad' : '', ctx: 'alert above ' + settings.alerts.refundRate7d * 100 + '%' }),
      kpiCard('cash', m, null, { label: 'Cash available', value: cashEur, unit: 'money', display: f(cashEur, 'money'), noCompare: true, formula: 'Whop available balance (pending and reserve excluded), converted at today’s rate', sources: ['Whop balance'], ctx: 'pending ' + esc(f(model.fx.convert(raw.whop.pending, raw.whop.currency || 'USD', state.currency, today), 'money')) + (raw.whop.nextPayout ? ' · next payout ' + esc(raw.whop.nextPayout.date) : '') }),
    ];

    // charts cover at least 14 days so a single day still has context
    const days = daysBetween(r.from, r.to) + 1;
    const cr = days >= 14 ? r : { from: addDays(r.to, -13), to: r.to };
    const ser = series(model, cr, state.currency, state.mode, ['netSales', 'adSpend', 'netProfit', 'mer', 'roas']);
    const prods = productTable(model, r, state.currency, state.mode).slice(0, 5);
    const adsTop = adTable(model, r, computeMetrics(totals(model, r), settings, state.mode)).slice(0, 5);
    const verdictTag = (v) => `<span class="tag ${v.startsWith('DON') ? 'DONT' : v.split(' ')[0]}">${esc(v)}</span>`;

    $('view').innerHTML = `
    <div class="verdict"><div class="wrap">
      <div>
        <h2>${profit >= 0 ? 'Profitable' : 'Losing money'} ${esc(rangeLabel())}: <span class="num" style="--vc:${zColor}">${profit >= 0 ? '+' : '−'}${esc(f(Math.abs(profit), 'money', { digits: 0 }))}</span></h2>
        <p class="h2b">MER ${esc(f(m.mer, 'x'))} vs BER ${esc(f(m.ber, 'x'))} → <span class="num" style="--vc:${zColor}">${ZONE_TXT[z]}</span></p>
        <p>Today so far: net sales ${esc(f(tt.netSales, 'money'))} · ${tt.orders || 0} orders · ad spend ${esc(f(tt.adSpend, 'money'))} · net profit <span class="${tt.netProfit < 0 ? 'negv' : ''}" >${esc(f(tt.netProfit, 'money'))}</span></p>
        <div class="next">${nextAction(z, m, al)}</div>
      </div>
      ${ruler(m)}
    </div></div>
    <main class="wrap">
      <section><h3>Key numbers, ${esc(rangeLabel())}</h3><p class="sub">${esc(r.from)} to ${esc(r.to)}${state.compare ? ' · compared with ' + esc(pr.from) + ' to ' + esc(pr.to) : ''} · ${state.mode === 'real' ? 'Real' : 'Pure'} unit economics · ${state.currency}. Tap ⓘ for the formula.</p>
        <div class="kpis">${cards.join('')}</div></section>
      <section class="grid2">
        <div class="card"><h4>Net sales, ad spend and net profit per day</h4>
          <div class="legend"><span><i class="k s1"></i>Net sales</span><span><i class="k s2"></i>Ad spend</span><span><i class="k l3"></i>Net profit</span></div>
          <div class="fig" id="chDaily"></div></div>
        <div class="card"><h4>MER against break-even and scale</h4>
          <div class="legend"><span><i class="k s1"></i>MER (Shopify)</span><span><i class="k s2"></i>ROAS (Meta)</span><span><i class="k band-l"></i>below BER ${esc(f(m.ber, 'x'))}</span><span><i class="k band-o"></i>to Scale ${esc(f(m.scaleRoas, 'x'))}</span></div>
          <div class="fig" id="chRoas"></div></div>
      </section>
      ${days < 14 ? '<p class="sub">Charts show the last 14 days up to ' + esc(r.to) + ' so a short range still has context.</p>' : ''}
      <p class="sub">Today is a partial day: it shows in the bars, but not on the MER line.</p>
      <section class="grid2">
        <div class="card"><h4>Where the money went, ${esc(rangeLabel())}</h4><p class="sub">Gross sales (incl. shipping protection) down to net profit</p><div id="wf"></div></div>
        <div class="card"><h4>Alerts</h4><p class="sub">Checked against your rules in Settings</p>
          <ul class="alerts">${al.length ? al.map((a) => `<li><span class="lv ${a.level}">${a.level === 'good' ? 'Opportunity' : a.level[0].toUpperCase() + a.level.slice(1)}</span><span>${esc(a.title)}</span><small>${esc(a.detail || '')}</small></li>`).join('') : '<li><span class="lv good">Clear</span><span>No alerts</span></li>'}</ul></div>
      </section>
      <section class="grid2">
        <div class="card"><h4>Top 5 products</h4><p class="sub">By revenue · CM after COGS and fees</p><div class="scroll"><table class="stack">
          <thead><tr><th>Product</th><th class="n">Units</th><th class="n">Revenue</th><th class="n">CM</th><th class="n">BER</th><th>Verdict</th></tr></thead>
          <tbody>${prods.map((p) => `<tr><td>${esc(p.product)}</td><td class="n">${p.units}</td><td class="n">${esc(f(p.rev, 'money'))}</td><td class="n">${esc(f(p.cm, 'money'))}</td><td class="n">${esc(f(p.ber, 'x'))}</td><td>${verdictTag(p.verdict)}</td></tr>`).join('') || '<tr><td colspan="6">No orders in this range</td></tr>'}</tbody></table></div></div>
        <div class="card"><h4>Top 5 ads</h4><p class="sub">By spend · verdict against BE CPA ${esc(f(m.beCpa, 'money'))} and BER</p><div class="scroll"><table class="stack">
          <thead><tr><th>Ad</th><th class="n">Spend</th><th class="n">ROAS</th><th class="n">CPA</th><th>Verdict</th></tr></thead>
          <tbody>${adsTop.map((a) => `<tr><td class="ad" title="${esc(a.campaign + ' › ' + a.adset)}">${esc(a.ad)}</td><td class="n">${esc(fmt(a.spend, 'money'))}</td><td class="n">${esc(fmt(a.roas, 'x'))}</td><td class="n">${esc(fmt(a.cpa, 'money'))}</td><td>${verdictTag(a.verdict)}</td></tr>`).join('') || '<tr><td colspan="5">No ad spend in this range</td></tr>'}</tbody></table></div>
          <p class="sub" style="margin-top:8px">Meta reports ad spend in EUR, so this table stays in EUR.</p></div>
      </section>
      <details class="foot"><summary>Data sources and definitions</summary>
        ${raw.mode === 'live' ? `<p><b>Live data</b> from your connectors: Shopify orders since ${esc(raw.since)} (earlier orders belong to the previous store and are left out) and Revio checkouts.` : '<p>This preview runs on <b>demo data</b>: about 2,000 made-up orders over 180 days, shaped like your real Shopify, Meta and Whop data. Switch to <b>Live</b> at the top for your own.'} COGS uses your supplier table; Whop fees use your account’s rates (2.7% + 1.5% cross-border + 1% FX + US$0.30).</p>
        <div class="src">${raw.sources.map((s) => `<span>${esc(s.name)} · ${esc(s.status)}</span>`).join('')}</div>
        <p>FX today: 1 AUD = €${model.fx.audEur(today).toFixed(4)} · 1 USD = €${model.fx.usdEur(today).toFixed(4)}. Reporting day: ${esc(settings.timezone)}.</p>
      </details>
    </main>`;

    barsAndLine($('chDaily'), ser.map((d) => ({ date: d.date, a: d.netSales, b: d.adSpend, line: d.netProfit })), {
      labels: { a: 'Net sales', b: 'Ad spend', line: 'Net profit' },
      fmt: (v) => f(v, 'money', { digits: 0 }),
      fmtAxis: (v) => (state.currency === 'EUR' ? '€' : 'A$') + (Math.abs(v) >= 1000 ? (v / 1000).toFixed(1).replace('.0', '') + 'k' : v),
    });
    roasBand($('chRoas'), ser.map((d) => (d.date === today ? { ...d, mer: null, roas: null } : d)), { ber: m.ber, scale: m.scaleRoas, fmt: (v) => f(v, 'x') });
    waterfallRows($('wf'), waterfall(t, m), (v) => f(v, 'money', { digits: 0 }));
  }

  function soon(key) {
    const name = TABS.find(([k]) => k === key)[1];
    $('view').innerHTML = `<main class="wrap soon"><h3>${esc(name)}</h3><p class="sub">Built in the next phase, on the same metric engine as the Overview. It will contain:</p><ul>${SOON[key].map((x) => `<li>${esc(x)}</li>`).join('')}</ul></main>`;
  }

  $('view').addEventListener('click', (e) => {
    const b = e.target.closest('.info');
    if (!b) return;
    const d = b.closest('.kpi').querySelector('.def');
    d.hidden = !d.hidden;
    b.setAttribute('aria-expanded', String(!d.hidden));
  });

  function render() {
    syncControls();
    const key = (location.hash || '#overview').slice(1);
    const tab = TABS.some(([k]) => k === key) ? key : 'overview';
    for (const a of $('tabs').querySelectorAll('a')) {
      if (a.dataset.k === tab) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    const r = currentRange();
    const view = $('view');
    const ctx = {
      model, raw, state, today, view, range: r, rangeLabel: rangeLabel(), f, fm, settings, targets, store, saveSettings,
      set: (patch) => { Object.assign(state, patch); save(); render(); },
    };
    if (tab === 'overview') overview();
    else if (tab === 'pnl') renderPnl(ctx);
    else if (tab === 'products') renderProducts(ctx);
    else if (tab === 'ads') renderAds(ctx);
    else if (tab === 'funnel') renderFunnel(ctx);
    else if (tab === 'customers') renderCustomers(ctx);
    else if (tab === 'owned') renderOwned(ctx);
    else if (tab === 'cash') renderCash(ctx);
    else if (tab === 'ops') renderOps(ctx);
    else if (tab === 'goals') renderGoals(ctx);
    else if (tab === 'inbox') renderInbox({ ...ctx, mcp: live.mcp });
    else if (tab === 'backend') renderBackend(ctx);
    else if (tab === 'config') renderSettings(ctx);
    else soon(tab);
  }
  window.addEventListener('hashchange', () => {
    render();
    window.scrollTo(0, 0);
  });
  render();
}
