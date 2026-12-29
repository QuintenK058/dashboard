// Cash & payments: Whop balance and payouts, refunds, disputes, supplier payable, 30-day forecast, FX, GST threshold.
import { cash, weekly } from '../views.js';
import { fmt, div } from '../engine.js';
import { esc, exportButtons, exportTable } from '../ui.js';
import { lines } from '../charts.js';
import { kpi, table } from './common.js';

export function renderCash(ctx) {
  const { view, model, today } = ctx;
  const c = cash(model, today, ctx.range);
  const wk = weekly(model, today, { weeks: 8 });
  const e = (v) => fmt(v, 'money');
  const a = (v) => fmt(v, 'money', { currency: 'AUD', digits: 0 });
  const gstPct = div(c.gstTurnover, c.gstThreshold);
  const gstStatus = gstPct >= 1 ? 'bad' : gstPct >= model.s.gstAlertPct ? 'warn' : 'good';
  const own = (v, cur = c.currency) => (v == null ? '–' : ['EUR', 'AUD', 'USD'].includes(cur) ? fmt(v, 'money', { currency: cur }) : cur + ' ' + fmt(v, 'num', { digits: 2 }));
  const dm = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const wkRows = [...wk.rows].reverse();
  const tot = wk.rows.reduce((a, r) => ({ salesIn: a.salesIn + r.salesIn, payouts: a.payouts + r.payouts, ads: a.ads + r.ads, fulfil: a.fulfil + r.fulfil, net: a.net + r.net, orders: a.orders + r.orders }), { salesIn: 0, payouts: 0, ads: 0, fulfil: 0, net: 0, orders: 0 });
  const head = wk.headroomPerDay;

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Cash &amp; payments</h3>
    <p class="sub">Whop (biz_EIFPfY6SCmtFSr) holds ${esc(c.currency)}; shown in EUR at today’s rate. Fees: 5.2% + US$0.30 per payment, US$15 per dispute.</p>
    ${c.requiredActions.length ? `<div class="kpi bad" style="margin-bottom:12px"><b>Whop needs attention:</b> ${esc(c.requiredActions.join(' · '))}</div>` : ''}
    <div class="kpis">
      ${kpi('Whop balance', e(c.balance))}${kpi('Pending', e(c.pending))}${kpi('Reserve', e(c.reserve))}
      ${kpi('Next payout', c.nextPayout ? e(c.nextPayout.eur) : '–', { sub: c.nextPayout ? c.nextPayout.date + ' · ' + own(c.nextPayout.amount) : '' })}
      ${kpi('Supplier payable', e(c.payable), { sub: c.unfulfilledCount + ' unfulfilled orders × COGS' })}
      ${kpi('Payment fees (range)', e(c.fees), { sub: 'dispute fees ' + e(c.disputeFees) })}
      ${kpi('Cash in 30 days', e(c.end), { status: c.end < 0 ? 'bad' : c.end < c.start ? 'warn' : 'good', sub: 'from ' + e(c.start) + ' today' })}
    </div>
  </section>
  <section>
    <div class="bar-row"><h3 class="page-h" style="margin:0;flex:1">Cash flow per week</h3>${exportButtons('weekly')}</div>
    <p class="sub">Money in = Whop ${wk.fromWhop ? 'payments after Whop fees and refunds' : 'net sales after fees (demo)'}. Payouts = Whop → bank. ShipBee = ${wk.shipbeeLive ? 'the actual ShipBee charge per order (live), estimated from the zone table for orders ShipBee has not charged yet' : model.s.fulfilPerOrderEur > 0 ? esc(e(model.s.fulfilPerOrderEur)) + ' per order (Settings)' : 'supplier price per order until ShipBee is connected'}. Weeks run Monday–Sunday.</p>
    <div class="kpis">
      ${kpi('Spendable now', e(wk.spendable), { status: wk.spendable < 0 ? 'bad' : 'good', sub: 'bank ' + e(wk.bank) + ' + Whop ' + e(wk.whopEur) + ' − ShipBee still to pay ' + e(wk.payable) + (wk.shipbeeLive ? ' (after ShipBee balance ' + e(wk.shipbeeBalanceEur) + ')' : '') })}
      ${kpi('Ad spend / day now', e(wk.adsPerDay), { sub: 'last 14 days' })}
      ${kpi('Max ad spend / day', e(wk.maxAdsPerDay), { status: head < 0 ? 'bad' : head < wk.adsPerDay * 0.25 ? 'warn' : 'good', sub: 'before cash runs out during the ' + wk.lag + '-day payout wait' })}
      ${kpi('Room to scale', (head >= 0 ? '+' : '') + e(head) + '/day', { status: head < 0 ? 'bad' : 'good', sub: head < 0 ? 'cut spend or add cash' : 'extra ad spend you can carry' })}
      ${kpi('Back per €1 of ads', wk.returnPerAd == null ? '–' : '€' + fmt(wk.returnPerAd, 'num', { digits: 2 }), { status: wk.profitable == null ? '' : wk.profitable ? 'good' : 'bad', sub: 'needs > €' + fmt(1 + wk.fulfilPerAd, 'num', { digits: 2 }) + ' to fund itself (ads + ShipBee)' })}
    </div>
    <div class="card" style="margin-top:12px">${table([
      { h: 'Week', f: (r) => r.label || dm(r.from) + ' – ' + dm(r.to) + (r.partial ? ' (so far)' : '') },
      { h: 'Orders', n: 1, f: (r) => fmt(r.orders, 'count') },
      { h: 'Money in (Whop)', n: 1, f: (r) => e(r.salesIn) },
      { h: 'Ad spend', n: 1, f: (r) => e(r.ads) },
      { h: 'ShipBee', n: 1, f: (r) => e(r.fulfil) },
      { h: 'Net', n: 1, raw: 1, f: (r) => `<span class="${r.net < 0 ? 'negv' : ''}">${esc(e(r.net))}</span>` },
      { h: 'Running total', n: 1, f: (r) => e(r.cum) },
      { h: 'Paid out to bank', n: 1, f: (r) => e(r.payouts) },
    ], wkRows, { empty: 'No activity yet', foot: { label: '8 weeks', ...tot, cum: wk.rows[wk.rows.length - 1].cum } })}</div>
    <p class="sub" style="margin-top:8px">Max ad spend per day = spendable now ÷ (${wk.lag} days × (1 + ShipBee € per ad €, now ${esc(fmt(wk.fulfilPerAd, 'num', { digits: 2 }))})). Set your bank balance and payout wait in Settings.</p>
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
      { h: 'Date', f: (r) => r.date }, { h: 'Amount', n: 1, f: (r) => own(r.amount, r.currency) }, { h: 'In EUR', n: 1, f: (r) => e(r.eur) }, { h: 'Status', f: (r) => r.status }, { h: 'Method', f: (r) => r.method + (r.account ? ' · ' + r.account : '') },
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
  view.querySelectorAll('[data-export=weekly]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-weekly-cash-' + today,
    ['Week from', 'Week to', 'Orders', 'Money in EUR', 'Ad spend EUR', 'ShipBee EUR', 'Net EUR', 'Running total EUR', 'Paid out EUR'],
    wk.rows.map((r) => [r.from, r.to, r.orders, r.salesIn, r.ads, r.fulfil, r.net, r.cum, r.payouts]), b.dataset.format)));
  view.querySelectorAll('[data-export=cash]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-cash-forecast-' + today,
    ['Date', 'Projected cash EUR'], c.forecast.map((r) => [r.date, r.balance]), b.dataset.format)));
}
