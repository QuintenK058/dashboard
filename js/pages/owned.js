// Email, SMS & upsells: Klaviyo flows and campaigns, signups, Revio and Zobi upsells, owned share.
import { owned } from '../views.js';
import { fmt } from '../engine.js';
import { esc, exportButtons, exportTable } from '../ui.js';
import { lines } from '../charts.js';
import { kpi, table } from './common.js';

export function renderOwned(ctx) {
  const { view, model } = ctx;
  const o = owned(model, ctx.range);
  const p = (v, d = 1) => fmt(v, 'pct', { digits: d });
  const e = (v) => fmt(v, 'money');
  const cols = (first) => [
    { h: first, f: (r) => r.name },
    { h: 'Recipients', n: 1, f: (r) => fmt(r.recipients, 'count') },
    { h: 'Open rate', n: 1, f: (r) => p(r.openRate) },
    { h: 'Click rate', n: 1, f: (r) => p(r.clickRate, 2) },
    { h: 'Conv. rate', n: 1, f: (r) => p(r.convRate, 2) },
    { h: 'Conversions', n: 1, f: (r) => fmt(r.conversions, 'count') },
    { h: 'Revenue', n: 1, f: (r) => e(r.revenue) },
    { h: 'Rev / recipient', n: 1, f: (r) => fmt(r.rpr, 'money', { digits: 2 }) },
  ];
  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Email, SMS &amp; upsells, ${esc(ctx.rangeLabel)}</h3>
    <p class="sub">Klaviyo (account V7pmEn, flows prefixed “WW |”), Zobi SMS, Revio post-purchase upsells. Klaviyo revenue is Klaviyo-attributed and overlaps Shopify revenue; it is never added to the P&amp;L.</p>
    <div class="kpis">
      ${kpi('Owned-channel revenue', e(o.ownedRev), { sub: p(o.ownedShare) + ' of Shopify revenue · ' + o.ownedOrders + ' orders' })}
      ${kpi('Klaviyo-attributed', e(o.klaviyoRevenue))}
      ${kpi('Pop-up signups', fmt(o.signups, 'count'), { sub: fmt(o.unsubscribes, 'count') + ' unsubscribes' })}
      ${kpi('Signup → purchase', p(o.signupToPurchase), { sub: 'Welcome-flow conversions ÷ signups' })}
      ${kpi('Upsell take rate', p(o.takeRate), { sub: o.upsellOrders + ' of ' + o.orders + ' orders' })}
      ${kpi('Revio upsells', e(o.upsellRevio))}${kpi('Zobi SMS upsells', e(o.upsellZobi))}
    </div>
  </section>
  <section>
    <div class="bar-row"><h3 class="page-h" style="margin:0;flex:1">Flows</h3>${exportButtons('owned')}</div>
    <div class="card">${table(cols('Flow'), o.flows)}</div>
  </section>
  <section>
    <div class="grid2">
      <div class="card"><h4>Signups per day</h4><div class="fig" id="chSign" style="min-height:220px"></div></div>
      <div class="card"><h4>Campaigns</h4>${table(cols('Campaign'), o.campaigns.map((c) => ({ ...c, name: c.name.slice(11) + ' (' + c.date + ')' })))}</div>
    </div>
  </section></main>`;
  lines(view.querySelector('#chSign'), o.signupsDaily, { series: [{ key: 'signups', label: 'Signups', cls: 'l1' }], fmt: (v) => fmt(v, 'count') });
  view.querySelectorAll('[data-export=owned]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-email-sms-' + ctx.range.from + '-' + ctx.range.to,
    ['Type', 'Name', 'Recipients', 'Opens', 'Clicks', 'Conversions', 'Revenue EUR'],
    [...o.flows.map((r) => ['flow', r.name, r.recipients, r.opens, r.clicks, r.conversions, r.revenue]), ...o.campaigns.map((r) => ['campaign', r.name, r.recipients, r.opens, r.clicks, r.conversions, r.revenue])], b.dataset.format)));
}
