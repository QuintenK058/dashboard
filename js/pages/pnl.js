// P&L: day / week / month table with every revenue, cost and profit column; drill-down; export.
import { METRIC, PNL_COLUMNS, pnlRows, ordersBetween } from '../metrics.js';
import { fmt, sum } from '../engine.js';
import { esc, exportButtons, exportTable, openDrawer } from '../ui.js';

export function renderPnl(ctx) {
  const { state, model, view } = ctx;
  const gran = state.gran || 'day';
  const basis = state.refundBasis || 'refund';
  const { rows, total } = pnlRows(model, ctx.range, gran, state.currency, state.mode, basis);
  const cols = PNL_COLUMNS;
  const cell = (id, v) => {
    const u = METRIC[id].unit;
    const neg = typeof v === 'number' && v < 0 && u === 'money' ? ' negv' : '';
    return `<td class="n${neg}">${esc(ctx.fm(id, v))}</td>`;
  };
  const label = (r) => (gran === 'month' ? r.key : gran === 'week' ? 'Week of ' + r.from : r.key);

  view.innerHTML = `<main class="wrap"><section>
    <h3 class="page-h">P&amp;L, ${esc(ctx.rangeLabel)}</h3>
    <p class="sub">${esc(ctx.range.from)} to ${esc(ctx.range.to)} · ${state.currency} · ${state.mode === 'real' ? 'Real' : 'Pure'} · refunds by ${basis === 'refund' ? 'refund date (cash view)' : 'order date (cohort view)'}. Tap a period for its orders and ads.</p>
    <div class="bar-row">
      <div class="seg" id="gran" role="group" aria-label="Granularity">${['day', 'week', 'month'].map((g) => `<button data-v="${g}" aria-pressed="${g === gran}">${g[0].toUpperCase() + g.slice(1)}</button>`).join('')}</div>
      <div class="seg" id="basis" role="group" aria-label="Refund basis"><button data-v="refund" aria-pressed="${basis === 'refund'}">Refund date</button><button data-v="order" aria-pressed="${basis === 'order'}">Order date</button></div>
      ${exportButtons('pnl')}
    </div>
    <div class="tall"><table>
      <thead><tr><th>Period</th>${cols.map((c) => `<th class="n" title="${esc(METRIC[c].formula)}">${esc(METRIC[c].label)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r, i) => `<tr><td><button class="linkbtn" data-i="${i}">${esc(label(r))}</button></td>${cols.map((c) => cell(c, r.m[c])).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr class="tot"><td>Total</td>${cols.map((c) => cell(c, total[c])).join('')}</tr></tfoot>
    </table></div>
    <p class="sub" style="margin-top:10px">Hover a column header for its formula. Fixed costs are spread evenly over the days of each month.</p>
  </section></main>`;

  view.querySelector('#gran').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) ctx.set({ gran: b.dataset.v });
  });
  view.querySelector('#basis').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) ctx.set({ refundBasis: b.dataset.v });
  });
  view.querySelectorAll('[data-export=pnl]').forEach((b) =>
    b.addEventListener('click', () =>
      exportTable('woodwhisk-pnl-' + gran + '-' + ctx.range.from + '-' + ctx.range.to, ['Period', ...cols.map((c) => METRIC[c].label + (METRIC[c].unit === 'money' ? ' (' + state.currency + ')' : ''))],
        [...rows.map((r) => [label(r), ...cols.map((c) => r.m[c])]), ['Total', ...cols.map((c) => total[c])]], b.dataset.format)));
  view.querySelector('tbody').addEventListener('click', (e) => {
    const b = e.target.closest('.linkbtn');
    if (b) drill(ctx, rows[Number(b.dataset.i)], label(rows[Number(b.dataset.i)]));
  });
}

function drill(ctx, r, title) {
  const { model } = ctx;
  const orders = ordersBetween(model, r.from, r.to);
  const ads = new Map();
  for (const a of model.adRows) {
    if (a.date < r.from || a.date > r.to) continue;
    if (!ads.has(a.adId)) ads.set(a.adId, { ad: a.ad, adset: a.adset, spend: 0, purchases: 0, value: 0 });
    const x = ads.get(a.adId);
    x.spend += a.spend;
    x.purchases += a.purchases;
    x.value += a.purchaseValue;
  }
  const adList = [...ads.values()].sort((a, b) => b.spend - a.spend);
  const eur = (v) => fmt(v, 'money');
  const status = (o) => (o.cancelled ? 'Cancelled' : o.refunds.length ? 'Refunded' : o.deliveredAt ? 'Delivered' : o.fulfilledAt ? 'In transit' : 'Unfulfilled');
  const shown = orders.slice(0, 300);
  openDrawer(title + ' · ' + orders.length + ' orders · ' + adList.length + ' ads', `
    <p class="sub">${esc(r.from)} to ${esc(r.to)} · amounts in EUR at each day's rate · CM1 = revenue − GST − COGS − fees</p>
    <h4>Orders</h4>
    <div class="scroll"><table class="stack"><thead><tr><th>Order</th><th>Date</th><th>Items</th><th>Code</th><th class="n">Paid</th><th class="n">COGS</th><th class="n">Fee</th><th class="n">CM1</th><th>Status</th></tr></thead><tbody>
    ${shown.map((o) => `<tr><td>${esc(o.name)}</td><td>${esc(o.date)}</td><td>${esc(o.lines.map((l) => l.qty + '× ' + (l.title || l.variantId)).join(', '))}${o.shippingAud ? ' <span class="flag">protected</span>' : ''}</td><td>${esc(o.discountCode || '')}</td><td class="n">${esc(eur(o.econ.revenueEur))}</td><td class="n">${esc(eur(o.econ.cogsEur))}</td><td class="n">${esc(eur(o.econ.feeEur))}</td><td class="n${o.econ.cm1 < 0 ? ' negv' : ''}">${esc(eur(o.econ.cm1))}</td><td>${esc(status(o))}</td></tr>`).join('') || '<tr><td colspan="9">No orders</td></tr>'}
    </tbody></table></div>
    ${orders.length > shown.length ? `<p class="sub">Showing the latest 300 of ${orders.length} orders; use a shorter period for all.</p>` : ''}
    <p class="sub">Total CM1 ${esc(eur(sum(orders, (o) => o.econ.cm1)))} before ads and fixed costs.</p>
    <h4 style="margin-top:16px">Ads</h4>
    <div class="scroll"><table class="stack"><thead><tr><th>Ad</th><th>Ad set</th><th class="n">Spend</th><th class="n">Purchases</th><th class="n">ROAS</th></tr></thead><tbody>
    ${adList.map((a) => `<tr><td class="ad">${esc(a.ad)}</td><td>${esc(a.adset)}</td><td class="n">${esc(eur(a.spend))}</td><td class="n">${a.purchases}</td><td class="n">${esc(fmt(a.spend ? a.value / a.spend : null, 'x'))}</td></tr>`).join('') || '<tr><td colspan="5">No ad spend</td></tr>'}
    </tbody></table></div>`);
}
