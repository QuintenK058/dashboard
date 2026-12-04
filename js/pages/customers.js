// Customers & LTV: monthly cohorts, repeat rates, LTV:CAC, payback.
import { customers } from '../views.js';
import { fmt, div } from '../engine.js';
import { esc, exportButtons, exportTable } from '../ui.js';
import { kpi, table } from './common.js';

let metric = 'cm';

export function renderCustomers(ctx) {
  const { view, model, today } = ctx;
  const c = customers(model, today);
  const e = (v) => fmt(v, 'money', { digits: 0 });
  const cohorts = c.cohorts.slice(-9);
  const maxOff = Math.max(0, ...cohorts.map((x) => x.revCum.length - 1));
  const key = metric === 'cm' ? 'cmCum' : 'revCum';
  const all = cohorts.flatMap((x) => x[key]);
  const hi = Math.max(1, ...all);
  const blend = (() => {
    const w = c.cohorts.filter((x) => x.customers);
    const n = w.reduce((a, x) => a + x.customers, 0);
    const ltv = w.reduce((a, x) => a + x.ltvCm * x.customers, 0) / (n || 1);
    const cac = w.reduce((a, x) => a + (x.cac || 0) * x.customers, 0) / (n || 1);
    return { ltv, cac, ratio: div(ltv, cac) };
  })();
  const cell = (v) => {
    if (v == null) return '<td></td>';
    const a = Math.max(0, v / hi);
    return `<td class="n hm" style="background:rgba(26,169,214,${(0.08 + a * 0.7).toFixed(2)})">${esc(e(v))}</td>`;
  };

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Customers &amp; LTV</h3>
    <p class="sub">All history (not the date filter): ${esc(String(c.count))} customers since the first order. LTV = cumulative CM1 per customer (after COGS, GST and fees, before ads). CAC = that month’s ad spend ÷ new customers.</p>
    <div class="kpis">
      ${kpi('Customers', fmt(c.count, 'count'), { sub: fmt(c.repeaters, 'count') + ' bought again' })}
      ${c.repeat.map((r) => kpi('Repeat within ' + r.days + ' d', fmt(r.rate, 'pct'), { sub: r.eligible + ' customers old enough' })).join('')}
      ${kpi('LTV (CM1, to date)', e(blend.ltv))}${kpi('CAC (blended)', e(blend.cac))}
      ${kpi('LTV : CAC', fmt(blend.ratio, 'x'), { status: blend.ratio == null ? '' : blend.ratio >= 1 ? 'good' : 'bad', sub: blend.ratio >= 1 ? 'first-order contribution covers acquisition' : 'acquisition not yet paid back' })}
    </div>
  </section>
  <section>
    <div class="bar-row"><h3 class="page-h" style="margin:0;flex:1">Cohorts: cumulative ${metric === 'cm' ? 'contribution' : 'revenue'} per customer</h3>
      <div class="seg" id="cm" role="group" aria-label="Cohort measure"><button data-v="cm" aria-pressed="${metric === 'cm'}">Contribution</button><button data-v="rev" aria-pressed="${metric === 'rev'}">Revenue</button></div>${exportButtons('coh')}</div>
    <p class="sub">Rows: month of first order. Columns: months since then. Payback = first month where cumulative CM1 ≥ CAC.</p>
    <div class="tall"><table><thead><tr><th>Cohort</th><th class="n">Customers</th><th class="n">CAC</th>${Array.from({ length: maxOff + 1 }, (_, i) => `<th class="n">M${i}</th>`).join('')}<th class="n">LTV:CAC</th><th class="n">Payback</th></tr></thead>
    <tbody>${cohorts.map((x) => `<tr><td>${esc(x.month)}</td><td class="n">${x.customers}</td><td class="n">${esc(e(x.cac))}</td>${Array.from({ length: maxOff + 1 }, (_, i) => cell(x[key][i])).join('')}<td class="n">${esc(fmt(x.ltvCac, 'x'))}</td><td class="n">${x.paybackMonths == null ? 'not yet' : 'M' + x.paybackMonths}</td></tr>`).join('')}</tbody></table></div>
  </section>
  <section>
    <h3 class="page-h">Top customers</h3>
    <div class="card">${table([
      { h: 'Customer', f: (r) => r.name },
      { h: 'First order', f: (r) => r.first },
      { h: 'Orders', n: 1, f: (r) => String(r.orders.length) },
      { h: 'Revenue', n: 1, f: (r) => fmt(r.revenue, 'money') },
      { h: 'CM1', n: 1, f: (r) => fmt(r.cm, 'money') },
    ], c.top)}</div>
  </section></main>`;

  view.querySelector('#cm').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (b) {
      metric = b.dataset.v;
      renderCustomers(ctx);
    }
  });
  view.querySelectorAll('[data-export=coh]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-cohorts',
    ['Cohort', 'Customers', 'CAC EUR', 'LTV CM1 EUR', 'LTV revenue EUR', 'LTV:CAC', 'Payback months', ...Array.from({ length: maxOff + 1 }, (_, i) => 'M' + i + ' cum. ' + metric)],
    c.cohorts.map((x) => [x.month, x.customers, x.cac, x.ltvCm, x.ltvRev, x.ltvCac, x.paybackMonths, ...x[key]]), b.dataset.format)));
}
