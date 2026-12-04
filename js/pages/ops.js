// Operations: fulfilment and delivery times, delayed orders with tracking links, exceptions.
import { ops, trackUrl } from '../views.js';
import { fmt } from '../engine.js';
import { esc, exportButtons, exportTable } from '../ui.js';
import { kpi, table } from './common.js';

export function renderOps(ctx) {
  const { view, model, today } = ctx;
  const o = ops(model, today, ctx.range);
  const s = model.s.alerts;
  const track = (r) => (r.tracking?.number ? `<a href="${esc(trackUrl(r.tracking.number))}" target="_blank" rel="noopener">${esc(r.tracking.number)}</a>` : '–');
  const maxD = Math.max(1, ...o.dist.map((d) => d[1]));
  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Operations, ${esc(ctx.rangeLabel)}</h3>
    <p class="sub">Shopify fulfilments and Parcel Panel tracking (Australia Post). Days are business days (Mon–Fri).</p>
    <div class="kpis">
      ${kpi('Time to fulfil', fmt(o.timeToFulfil, 'num', { digits: 1 }) + ' d')}${kpi('Time to deliver', fmt(o.timeToDeliver, 'num', { digits: 1 }) + ' d', { sub: 'dispatch → delivered' })}
      ${kpi('Delivered within ' + s.deliveryBusinessDays + ' d', fmt(o.withinPct, 'pct'), { status: o.withinPct == null ? '' : o.withinPct >= 0.9 ? 'good' : 'warn', sub: o.delivered + ' delivered in range' })}
      ${kpi('In transit', fmt(o.inTransit, 'count'))}
      ${kpi('Delayed', fmt(o.delayed.length, 'count'), { status: o.delayed.length ? 'warn' : 'good', sub: '> ' + s.deliveryBusinessDays + ' business days in transit' })}
      ${kpi('Unfulfilled > ' + s.unfulfilledDays + ' d', fmt(o.late.length, 'count'), { status: o.late.length ? 'bad' : 'good' })}
      ${kpi('Tracking exceptions', fmt(o.exceptions.length, 'count'), { status: o.exceptions.length ? 'bad' : 'good' })}
    </div>
  </section>
  <section>
    <div class="card"><h4>Delivery time (business days, dispatch → delivered)</h4>
      <div class="hist">${o.dist.map(([d, n]) => `<div class="hb${d > s.deliveryBusinessDays ? ' late' : ''}" title="${n} orders in ${d} days"><i style="height:${(n / maxD) * 100}%"></i><span>${d}</span></div>`).join('') || '<p class="sub">No deliveries in range</p>'}</div>
    </div>
  </section>
  <section>
    <div class="bar-row"><h3 class="page-h" style="margin:0;flex:1">Delayed in transit</h3>${exportButtons('ops')}</div>
    <div class="card">${table([
      { h: 'Order', f: (r) => r.name }, { h: 'Customer', f: (r) => r.customer }, { h: 'Shipped', f: (r) => r.fulfilledAt }, { h: 'Business days', n: 1, f: (r) => String(r.bd) },
      { h: 'Tracking', raw: 1, f: track }, { h: 'Status', f: (r) => r.tracking?.exception || 'In transit' },
    ], o.delayed, { empty: 'No delayed parcels' })}</div>
  </section>
  <section>
    <div class="grid2">
      <div class="card"><h4>Unfulfilled orders</h4>${table([
        { h: 'Order', f: (r) => r.name }, { h: 'Placed', f: (r) => r.date }, { h: 'Waiting', n: 1, f: (r) => r.bd + ' d' },
        { h: 'Items', f: (r) => r.lines.map((l) => l.qty + '× ' + (l.title || l.variantId)).join(', ') },
      ], o.unfulfilled, { empty: 'Everything is fulfilled' })}</div>
      <div class="card"><h4>Tracking exceptions</h4>${table([
        { h: 'Order', f: (r) => r.name }, { h: 'Shipped', f: (r) => r.fulfilledAt }, { h: 'Exception', f: (r) => r.tracking.exception }, { h: 'Tracking', raw: 1, f: track },
      ], o.exceptions, { empty: 'No exceptions' })}</div>
    </div>
  </section></main>`;
  view.querySelectorAll('[data-export=ops]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-ops-' + today,
    ['Order', 'Type', 'Date', 'Business days', 'Tracking', 'Exception'],
    [...o.delayed.map((r) => [r.name, 'delayed', r.fulfilledAt, r.bd, r.tracking?.number, r.tracking?.exception || '']), ...o.unfulfilled.map((r) => [r.name, 'unfulfilled', r.date, r.bd, '', '']), ...o.exceptions.map((r) => [r.name, 'exception', r.fulfilledAt, '', r.tracking?.number, r.tracking.exception])], b.dataset.format)));
}
