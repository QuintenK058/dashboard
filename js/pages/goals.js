// Goals & forecast: month-to-date vs targets, pacing, run-rate, what-if CPA / AOV, break-even orders per day.
import { goals, whatIf } from '../views.js';
import { fmt, div } from '../engine.js';
import { esc } from '../ui.js';
import { kpi, table } from './common.js';

let wi = null;

export function renderGoals(ctx) {
  const { view, model, today } = ctx;
  const g = goals(model, today, ctx.targets);
  const m = g.r7;
  const fixedPerMonth = g.fixedPerDay * 30;
  const base = { cpa: Math.round(m.blendedCpa || 40), aov: Math.round(m.aov || 90), ordersPerDay: Math.round((m.orders || 7) / 7), cmPct: Math.max(0.05, div(m.cm1, m.netSales) || 0.5) };
  if (!wi) wi = { ...base };
  const val = (r, v) => fmt(r.unit === 'count' && v != null ? Math.round(v) : v, r.unit === 'x' ? 'x' : r.unit === 'count' ? 'count' : 'money', { digits: r.unit === 'money' ? 0 : undefined });
  const pace = (r) => {
    if (r.pacing == null) return '–';
    const cls = r.pacing >= 1 ? 'up' : r.pacing >= 0.9 ? '' : 'dn';
    return `<span class="${cls}">${esc(fmt(r.pacing, 'pct', { digits: 0 }))}</span>`;
  };

  const draw = () => {
    const w = whatIf({ ...wi, fixedPerMonth });
    view.querySelector('#wiOut').innerHTML = `<div class="kpis">
      ${kpi('Profit per order', fmt(w.profitPerOrder, 'money'), { status: w.profitPerOrder > 0 ? 'good' : 'bad' })}
      ${kpi('Profit / 30 days', fmt(w.monthly, 'money', { digits: 0 }), { status: w.monthly > 0 ? 'good' : 'bad', sub: 'after ' + fmt(fixedPerMonth, 'money', { digits: 0 }) + ' fixed' })}
      ${kpi('Ad spend / 30 days', fmt(w.spend, 'money', { digits: 0 }))}
      ${kpi('ROAS at this CPA', fmt(w.roas, 'x'), { sub: 'BER ' + fmt(w.ber, 'x') })}
      ${kpi('Break-even orders / day', w.beOrders == null ? 'never' : fmt(w.beOrders, 'num', { digits: 1 }))}
    </div>`;
    for (const k of Object.keys(wi)) view.querySelector(`[data-o="${k}"]`).textContent = k === 'cmPct' ? fmt(wi[k], 'pct', { digits: 0 }) : k === 'ordersPerDay' ? String(wi[k]) : fmt(wi[k], 'money', { digits: 0 });
  };
  const slider = (k, label, min, max, step) => `<label class="sl"><span>${esc(label)} <b data-o="${k}"></b></span><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${wi[k]}"></label>`;

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Goals &amp; forecast, ${esc(g.month)}</h3>
    <p class="sub">Day ${g.elapsed} of ${g.dim}. Projection = month-to-date + last 7 complete days’ daily average × ${g.dim - g.elapsed} remaining days. Pacing = actual ÷ (target × share of month elapsed). Real mode, EUR. Targets are edited in Settings.</p>
    <div class="card">${table([
      { h: 'Goal', f: (r) => r.label }, { h: 'Target', n: 1, f: (r) => (r.target == null ? 'not set' : val(r, r.target)) }, { h: 'Month to date', n: 1, f: (r) => val(r, r.actual) },
      { h: 'Pacing', n: 1, raw: 1, f: pace }, { h: 'Projected', n: 1, f: (r) => val(r, r.projected) },
      { h: 'Gap', n: 1, raw: 1, f: (r) => (r.gap == null ? '–' : `<span class="${r.gap >= 0 ? 'up' : 'dn'}">${esc(val(r, r.gap))}</span>`) },
    ], g.rows)}</div>
  </section>
  <section>
    <div class="kpis">
      ${kpi('Break-even orders / day (MTD)', fmt(g.beOrdersDay, 'num', { digits: 1 }), { sub: 'to cover fixed costs at current CPA' })}
      ${kpi('Orders / day (last 7)', fmt(m.orders / 7, 'num', { digits: 1 }))}
      ${kpi('Net profit / day (last 7)', fmt(m.netProfit / 7, 'money', { digits: 0 }))}
    </div>
  </section>
  <section>
    <div class="bar-row"><h3 class="page-h" style="margin:0;flex:1">What if</h3><button class="btn" id="wiReset">Reset to last 7 days</button></div>
    <p class="sub">Move CPA, AOV and volume to see 30-day profit. Contribution % = CM1 ÷ net sales (last 7 days: ${esc(fmt(base.cmPct, 'pct', { digits: 0 }))}).</p>
    <div class="card scen">
      ${slider('cpa', 'Blended CPA', 10, 120, 1)}${slider('aov', 'AOV (paid)', 40, 200, 1)}${slider('ordersPerDay', 'Orders / day', 1, 100, 1)}${slider('cmPct', 'Contribution %', 0.2, 0.8, 0.01)}
      <div id="wiOut" style="grid-column:1/-1"></div>
    </div>
  </section></main>`;
  view.querySelectorAll('input[type=range]').forEach((i) => i.addEventListener('input', () => {
    wi[i.dataset.k] = Number(i.value);
    draw();
  }));
  view.querySelector('#wiReset').addEventListener('click', () => {
    wi = null;
    renderGoals(ctx);
  });
  draw();
}
