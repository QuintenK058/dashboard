// Cash & payments: Whop balance and payouts, refunds, disputes, supplier payable, 30-day forecast, FX, GST threshold.
import { cash } from '../views.js';
import { fmt, div } from '../engine.js';
import { esc, exportButtons, exportTable } from '../ui.js';
import { lines } from '../charts.js';
import { kpi, table } from './common.js';

export function renderCash(ctx) {
  const { view, model, today } = ctx;
  const c = cash(model, today, ctx.range);
  const e = (v) => fmt(v, 'money');
  const a = (v) => fmt(v, 'money', { currency: 'AUD', digits: 0 });
  const gstPct = div(c.gstTurnover, c.gstThreshold);
  const gstStatus = gstPct >= 1 ? 'bad' : gstPct >= model.s.gstAlertPct ? 'warn' : 'good';
  const usd = (v) => fmt(v, 'money', { currency: 'USD' });

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Cash &amp; payments</h3>
    <p class="sub">Whop (biz_EIFPfY6SCmtFSr) holds USD; shown in EUR at today’s rate. Fees: 5.2% + US$0.30 per payment, US$15 per dispute.</p>
    ${c.requiredActions.length ? `<div class="kpi bad" style="margin-bottom:12px"><b>Whop payouts blocked:</b> ${esc(c.requiredActions.join(' · '))}</div>` : ''}
    <div class="kpis">
      ${kpi('Whop balance', e(c.balance))}${kpi('Pending', e(c.pending))}${kpi('Reserve', e(c.reserve))}
      ${kpi('Next payout', c.nextPayout ? e(c.nextPayout.eur) : '–', { sub: c.nextPayout ? c.nextPayout.date + ' · ' + usd(c.nextPayout.amountUsd) : '' })}
      ${kpi('Supplier payable', e(c.payable), { sub: c.unfulfilledCount + ' unfulfilled orders × COGS' })}
      ${kpi('Payment fees (range)', e(c.fees), { sub: 'dispute fees ' + e(c.disputeFees) })}
      ${kpi('Cash in 30 days', e(c.end), { status: c.end < 0 ? 'bad' : c.end < c.start ? 'warn' : 'good', sub: 'from ' + e(c.start) + ' today' })}
    </div>
  </section>
  <section>
    <div class="card"><h4>30-day cash forecast</h4>
      <p class="sub">Start: Whop balance + pending − supplier payable. Then each day: net sales − fees − COGS − ad spend − fixed costs, at the last 14 days’ average (${esc(e(c.perDay.inflow))} in, ${esc(e(c.perDay.supplier + c.perDay.ads + c.perDay.fixed))} out per day).</p>
      <div class="fig" id="chCash" style="min-height:240px"></div></div>
  </section>
  <section>
    <div class="grid2">
      <div class="card"><h4>FX</h4>
        <p class="sub">Sales are in AUD, costs mostly EUR/USD.</p>
        ${table([{ h: 'Measure', f: (r) => r[0] }, { h: 'Value', n: 1, f: (r) => r[1] }], [
          ['AUD net sales in range', a(c.audNet)],
          ['FX impact vs base rate ' + model.s.fxBase.AUDEUR, e(c.fxImpact)],
          ['Exposure to a 5% AUD move', e(c.fxExposure5)],
          ['AUD → EUR today', fmt(model.fx.audEur(today), 'num', { digits: 4 })],
          ['USD → EUR today', fmt(model.fx.usdEur(today), 'num', { digits: 4 })],
        ])}</div>
      <div class="card"><h4>GST registration threshold</h4>
        <p class="sub">Rolling 12-month AUD turnover vs A$${esc(fmt(c.gstThreshold, 'count'))}. Alert at ${Math.round(model.s.gstAlertPct * 100)}%. ${model.s.gstRegistered ? 'Registered: GST is deducted.' : 'Not registered: no GST deducted.'}</p>
        <div class="gauge ${gstStatus}"><i style="width:${Math.min(100, (gstPct || 0) * 100)}%"></i><b style="left:${model.s.gstAlertPct * 100}%"></b></div>
        <p style="margin:8px 0 0"><b>${esc(a(c.gstTurnover))}</b> <span class="sub">(${esc(fmt(gstPct, 'pct'))} of threshold)</span></p>
      </div>
    </div>
  </section>
  <section>
    <div class="bar-row"><h3 class="page-h" style="margin:0;flex:1">Payouts</h3>${exportButtons('cash')}</div>
    <div class="card">${table([
      { h: 'Date', f: (r) => r.date }, { h: 'Amount', n: 1, f: (r) => usd(r.amountUsd) }, { h: 'In EUR', n: 1, f: (r) => e(r.eur) }, { h: 'Status', f: (r) => r.status }, { h: 'Method', f: (r) => r.method },
    ], c.payouts.slice(0, 12), { empty: 'No payouts yet' })}</div>
  </section>
  <section>
    <div class="grid2">
      <div class="card"><h4>Disputes</h4><p class="sub">Win rate ${esc(fmt(c.disputeWinRate, 'pct'))} of decided.</p>${table([
        { h: 'Date', f: (r) => r.date }, { h: 'Order', f: (r) => r.order }, { h: 'Amount', n: 1, f: (r) => e(r.eur) },
        { h: 'Status', raw: 1, f: (r) => `<span class="tag ${r.status === 'won' ? 'GO' : r.status === 'lost' ? 'KILL' : 'OPTIMIZE'}">${esc(r.status.replace('_', ' '))}</span>` },
      ], c.disputes, { empty: 'No disputes' })}</div>
      <div class="card"><h4>Refunds in range</h4>${table([
        { h: 'Date', f: (r) => r.date }, { h: 'Order', f: (r) => r.order }, { h: 'Amount', n: 1, f: (r) => e(r.eur) }, { h: 'Reason', f: (r) => r.reason || '' },
      ], c.refunds.slice(0, 30), { empty: 'No refunds' })}</div>
    </div>
  </section></main>`;

  lines(view.querySelector('#chCash'), c.forecast, { series: [{ key: 'balance', label: 'Projected cash', cls: 'l1' }], fmt: e, fmtAxis: (v) => '€' + (Math.abs(v) >= 1000 ? (v / 1000).toFixed(1).replace('.0', '') + 'k' : v), refs: [{ value: 0, label: '' }], min0: false });
  view.querySelectorAll('[data-export=cash]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-cash-forecast-' + today,
    ['Date', 'Projected cash EUR'], c.forecast.map((r) => [r.date, r.balance]), b.dataset.format)));
}
