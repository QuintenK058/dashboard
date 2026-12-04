// Funnel & CRO: sessions → add to cart → checkout (Revio) → purchase, by device and landing page.
import { funnel } from '../views.js';
import { fmt } from '../engine.js';
import { esc, exportButtons, exportTable } from '../ui.js';
import { lines } from '../charts.js';
import { kpi, table, legend } from './common.js';

const LANDING = { '/': 'Home', '/products': 'Product page', '/pages/ac1': 'Advertorial ac1', '/pages/ac2': 'Advertorial ac2', '/pages/ac3': 'Advertorial ac3' };

export function renderFunnel(ctx) {
  const { view, model } = ctx;
  const fu = funnel(model, ctx.range);
  const p = (v, d = 1) => fmt(v, 'pct', { digits: d });
  const worst = fu.steps.slice(1).reduce((a, s) => (a == null || (s.ofPrev ?? 1) < (a.ofPrev ?? 1) ? s : a), null);
  const segCols = (label) => [
    { h: label, f: (r) => LANDING[r.key] || r.key },
    { h: 'Sessions', n: 1, f: (r) => fmt(r.sessions, 'count') },
    { h: 'ATC rate', n: 1, f: (r) => p(r.atcRate) },
    { h: 'Checkout rate', n: 1, f: (r) => p(r.checkoutRate) },
    { h: 'Checkout → paid', n: 1, f: (r) => p(r.completion) },
    { h: 'Conv. rate', n: 1, f: (r) => p(r.cvr, 2) },
    { h: 'Orders', n: 1, f: (r) => fmt(r.orders, 'count') },
    { h: 'Rev / session', n: 1, f: (r) => ctx.f(r.rps, 'money') },
  ];
  const maxV = fu.steps[0].value || 1;

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Funnel &amp; CRO, ${esc(ctx.rangeLabel)}</h3>
    <p class="sub">Today’s partial day is left out of the daily chart. Sessions, add-to-cart and checkout from Shopify analytics, checkout steps from Revio, purchases from Shopify orders. Revenue in EUR.</p>
    <div class="kpis">
      ${kpi('Sessions', fmt(fu.all.sessions, 'count'))}${kpi('Add-to-cart rate', p(fu.steps[1].ofTop))}${kpi('Checkout rate', p(fu.steps[2].ofTop))}
      ${kpi('Checkout completion', p(fu.steps[3].ofPrev), { sub: 'Revio checkout → paid' })}${kpi('Conversion rate', p(fu.steps[3].ofTop, 2))}
      ${kpi('Biggest drop', worst ? p(1 - worst.ofPrev) : '–', { sub: worst ? 'lost before “' + worst.label + '”' : '', status: 'warn' })}
    </div>
  </section>
  <section>
    <div class="card"><h4>Funnel</h4>
      <div class="funnel">${fu.steps.map((s, i) => `<div class="fstep"><span class="fl">${esc(s.label)}</span><span class="ft"><i style="width:${Math.max(0.5, (s.value / maxV) * 100)}%"></i></span><span class="fv">${esc(fmt(s.value, 'count'))}<small>${i ? esc(p(s.ofPrev)) + ' of previous' : '100%'}</small></span></div>`).join('')}</div>
    </div>
  </section>
  <section>
    <div class="card"><h4>Rates by day</h4>${legend([['s1', 'Add-to-cart rate'], ['s2', 'Checkout rate'], ['s3', 'Conversion rate']])}<div class="fig" id="chFun"></div></div>
  </section>
  <section>
    <div class="bar-row"><h3 class="page-h" style="margin:0;flex:1">By device</h3>${exportButtons('funnel')}</div>
    <div class="card">${table(segCols('Device'), fu.byDevice)}</div>
    <h3 class="page-h" style="margin-top:22px">By landing page</h3>
    <p class="sub">Advertorials /pages/ac1–ac3 vs the product page and home.</p>
    <div class="card">${table(segCols('Landing page'), fu.byLanding)}</div>
  </section></main>`;

  lines(view.querySelector('#chFun'), fu.trend, {
    series: [{ key: 'atcRate', label: 'Add-to-cart', cls: 'l1' }, { key: 'checkoutRate', label: 'Checkout', cls: 'l2' }, { key: 'cvr', label: 'Conversion', cls: 'l3' }],
    fmt: (v) => p(v), fmtAxis: (v) => Math.round(v * 1000) / 10 + '%',
  });
  view.querySelectorAll('[data-export=funnel]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-funnel-' + ctx.range.from + '-' + ctx.range.to,
    ['Segment', 'Value', 'Sessions', 'ATC', 'Checkouts', 'Orders', 'Revenue EUR', 'Conv. rate'],
    [...fu.byDevice.map((r) => ['device', r.key, r.sessions, r.atc, r.checkout, r.orders, r.revenue, r.cvr]), ...fu.byLanding.map((r) => ['landing', r.key, r.sessions, r.atc, r.checkout, r.orders, r.revenue, r.cvr])], b.dataset.format)));
}
