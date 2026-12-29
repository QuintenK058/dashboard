// Products & unit economics: performance per product, unit economics per variant with a
// live scenario panel, and what the 2nd / 3rd / 4th unit adds.
import { productTable, unitTable, multiUnitTable, scenarioDefaults, zoneUnitTable, ZONES } from '../metrics.js';
import { fmt, div, CATALOG } from '../engine.js';
import { esc, tag, exportButtons, exportTable } from '../ui.js';

let scen = null; // scenario survives tab switches within the session

export function renderProducts(ctx) {
  const { state, model, view, today } = ctx;
  if (!scen) scen = scenarioDefaults(model, today);
  const base = scenarioDefaults(model, today);
  const prods = productTable(model, ctx.range, state.currency, state.mode);
  const totalRev = prods.reduce((a, p) => a + p.rev, 0);
  const f = ctx.f;

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Products, ${esc(ctx.rangeLabel)}</h3>
    <p class="sub">Actual sales in this range · ${state.mode === 'real' ? 'Real: after discounts and Whop fees' : 'Pure: list price − COGS'} · ${state.currency}. BE CPA = contribution per order containing the product.</p>
    <div class="bar-row">${exportButtons('prod')}</div>
    <div class="tall"><table>
      <thead><tr><th>Product</th><th class="n">Units</th><th class="n">Orders</th><th class="n">Revenue</th><th class="n">Share</th><th class="n">COGS</th><th class="n">Gross margin</th><th class="n">CM</th><th class="n">CM %</th><th class="n">BE CPA</th><th class="n">BER</th><th class="n">Scale ROAS</th><th class="n">Multi-unit</th><th class="n">Refund rate</th><th>Verdict</th></tr></thead>
      <tbody>${prods.map((p) => `<tr><td>${esc(p.product)}</td><td class="n">${p.units}</td><td class="n">${p.orders}</td><td class="n">${esc(f(p.rev, 'money'))}</td><td class="n">${esc(fmt(div(p.rev, totalRev), 'pct'))}</td><td class="n">${esc(f(p.cogs, 'money'))}</td><td class="n">${esc(fmt(p.grossMarginPct, 'pct'))}</td><td class="n${p.cm < 0 ? ' negv' : ''}">${esc(f(p.cm, 'money'))}</td><td class="n">${esc(fmt(p.cmPct, 'pct'))}</td><td class="n">${esc(f(p.beCpa, 'money'))}</td><td class="n">${esc(fmt(p.ber, 'x'))}</td><td class="n">${esc(fmt(p.scaleRoas, 'x'))}</td><td class="n">${esc(fmt(div(p.multi, p.orders), 'pct'))}</td><td class="n">${esc(fmt(div(p.refunds, p.list), 'pct'))}</td><td>${tag(p.verdict)}</td></tr>`).join('') || '<tr><td colspan="15">No orders in this range</td></tr>'}</tbody>
    </table></div>
    <p class="sub" style="margin-top:8px">Verdict: gross margin under ${Math.round(model.s.minGrossMargin * 100)}% → DON’T ADVERTISE · BE CPA under €${model.s.minBeCpaEur} → UPSELL ONLY · otherwise GO.</p>
  </section>

  <section>
    <h3 class="page-h">Unit economics per variant</h3>
    <p class="sub">One order of one unit, in EUR. Move the sliders to test a scenario; the tables recalculate at once. Pure = price − COGS · Real = after discount, Whop fees${scen.gstRegistered ? ' and GST' : ''}.</p>
    <div class="card">
      <div class="scen" id="scen">
        ${slider('audEur', 'AUD → EUR rate', 0.5, 0.7, 0.001, scen.audEur, (v) => v.toFixed(3))}
        ${slider('discountPct', 'Discount (Real)', 0, 0.3, 0.01, scen.discountPct, (v) => Math.round(v * 100) + '%')}
        ${slider('feePctTotal', 'Whop fee %', 0.02, 0.08, 0.001, scen.feePctTotal, (v) => (v * 100).toFixed(1) + '% + US$' + scen.fixedUsd.toFixed(2))}
        ${slider('holderCostEur', 'Holder cost per set (€)', 0, 10, 0.25, scen.holderCostEur, (v) => '€' + v.toFixed(2))}
        ${slider('targetMargin', 'Target net margin', 0.05, 0.35, 0.01, scen.targetMargin, (v) => Math.round(v * 100) + '%')}
        <label class="chk"><input type="checkbox" id="gst" ${scen.gstRegistered ? 'checked' : ''}> GST registered (1/11 out)</label>
        <label>Price test<select id="pv">${CATALOG.map((v) => `<option value="${v.id}">${esc(v.product + (v.variant !== 'Default' ? ' · ' + v.variant : ''))}</option>`).join('')}</select></label>
        <label>New price (A$)<input type="number" id="pp" step="0.05" min="0" inputmode="decimal"></label>
      </div>
      <div class="bar-row"><button class="btn" id="reset">Reset to current settings</button>${exportButtons('unit')}<span class="sub" id="scenNote" style="margin:0"></span></div>
      <div class="tall" id="unitWrap"></div>
    </div>
  </section>

  <section>
    <h3 class="page-h">What the 2nd, 3rd and 4th unit add</h3>
    <p class="sub">Real contribution per order by quantity of the same item (bundle price where a bundle variant exists, otherwise n × the single price). Same scenario as above.</p>
    <div class="tall" id="multiWrap"></div>
  </section>
  <section>
    <div class="bar-row"><h3 class="page-h" style="margin:0;flex:1">Unit economics per ShipBee zone</h3>${exportButtons('zone')}</div>
    <p class="sub">ShipBee’s price per delivery zone in Australia (AU1–AU4, EUR, incl. shipping), with the free holder added for the 7- and 10-piece sets. Real BE CPA and BER per zone, same scenario as above.${ctx.raw.shipbee ? '' : ' <b>Live mode only</b>: ShipBee zone prices load from the ShipBee connector.'}</p>
    <div class="tall" id="zoneWrap"></div>
  </section></main>`;

  const draw = () => {
    const rows = unitTable(scen, model.s);
    const changed = Object.entries(scen.prices).map(([id, p]) => {
      const v = CATALOG.find((c) => c.id === id);
      return v.product + (v.variant !== 'Default' ? ' · ' + v.variant : '') + ' A$' + p;
    });
    view.querySelector('#scenNote').textContent = changed.length ? 'Price tests: ' + changed.join(', ') : '';
    const e = (v) => fmt(v, 'money');
    view.querySelector('#unitWrap').innerHTML = `<table><thead><tr><th>Variant</th><th class="n">Price A$</th><th class="n">Price €</th><th class="n">COGS</th><th class="n">Gross margin</th><th class="n">Pure BE CPA</th><th class="n">Pure BER</th><th class="n">Pure Scale</th><th class="n">Real paid</th><th class="n">Fee</th><th class="n">Real BE CPA</th><th class="n">Real BER</th><th class="n">Real Scale</th><th class="n">Scale CPA</th><th class="n">Kill line</th><th class="n">Test budget</th><th>Verdict</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.product + (r.variant !== 'Default' ? ' · ' + r.variant : ''))}${r.holder ? ' <span class="flag">+ free holder</span>' : ''}${scen.prices[r.id] != null ? ' <span class="flag">test price</span>' : ''}</td><td class="n">${esc(fmt(r.priceAud, 'money', { currency: 'AUD' }))}</td><td class="n">${esc(e(r.priceEur))}</td><td class="n">${r.key === 'HLD' && !r.cogs ? '<span class="flag">price missing</span>' : esc(e(r.cogs))}</td><td class="n">${esc(fmt(r.grossMarginPct, 'pct'))}</td><td class="n">${esc(e(r.pure.beCpa))}</td><td class="n">${esc(fmt(r.pure.ber, 'x'))}</td><td class="n">${esc(fmt(r.pure.scaleRoas, 'x'))}</td><td class="n">${esc(e(r.real.revenue))}</td><td class="n">${esc(e(r.real.fee))}</td><td class="n">${esc(e(r.real.beCpa))}</td><td class="n">${esc(fmt(r.real.ber, 'x'))}</td><td class="n">${esc(fmt(r.real.scaleRoas, 'x'))}</td><td class="n${r.real.scaleCpa < 0 ? ' negv' : ''}">${esc(e(r.real.scaleCpa))}</td><td class="n">${esc(e(r.real.killLine))}</td><td class="n">${esc(e(r.real.testLine))}</td><td>${tag(r.verdict)}</td></tr>`).join('')}</tbody></table>`;
    const multi = multiUnitTable(scen, model.s);
    view.querySelector('#multiWrap').innerHTML = `<table><thead><tr><th>Item</th><th class="n">1 pc CM</th><th class="n">1 pc BER</th><th class="n">+2nd unit</th><th class="n">+3rd unit</th><th class="n">+4th unit</th><th class="n">4 pcs CM</th><th class="n">4 pcs BER</th></tr></thead><tbody>
      ${multi.map((m) => { const [a, b, c, d] = m.tiers; const add = (t) => `<td class="n${t.addCm < 0 ? ' negv' : ''}" title="+${esc(e(t.addRev))} revenue, +${esc(e(t.addCogs))} COGS">${esc(e(t.addCm))}${t.bundle ? '' : ' <span class="flag">n× price</span>'}</td>`; return `<tr><td>${esc(m.key + ' · ' + m.name)}</td><td class="n">${esc(e(a.cm))}</td><td class="n">${esc(fmt(a.ber, 'x'))}</td>${add(b)}${add(c)}${add(d)}<td class="n">${esc(e(d.cm))}</td><td class="n">${esc(fmt(d.ber, 'x'))}</td></tr>`; }).join('')}</tbody></table>`;
    ctx.lastUnit = rows;
    const zt = zoneUnitTable(scen, ctx.raw.shipbee?.zones, model.s).filter((r) => ZONES.some((z) => r.byZone[z]));
    ctx.lastZone = zt;
    const zc = (x) => (x ? `<td class="n">${esc(e(x.cogs))}</td><td class="n${x.beCpa < 0 ? ' negv' : ''}">${esc(e(x.beCpa))}</td><td class="n">${esc(fmt(x.ber, 'x'))}</td>` : '<td class="n">–</td><td class="n">–</td><td class="n">–</td>');
    view.querySelector('#zoneWrap').innerHTML = zt.length ? `<table><thead><tr><th rowspan="2">Variant</th><th class="n" rowspan="2">Price €</th>${ZONES.map((z) => `<th class="n" colspan="3">${z}</th>`).join('')}<th class="n" rowspan="2">AU1→AU4 cost gap</th></tr><tr>${ZONES.map(() => '<th class="n">ShipBee</th><th class="n">BE CPA</th><th class="n">BER</th>').join('')}</tr></thead><tbody>
      ${zt.map((r) => `<tr><td>${esc(r.product + (r.variant !== 'Default' ? ' · ' + r.variant : ''))}${r.holder ? ' <span class="flag">+ holder</span>' : ''}</td><td class="n">${esc(e(r.priceEur))}</td>${ZONES.map((z) => zc(r.byZone[z])).join('')}<td class="n">${esc(e(r.spread))}</td></tr>`).join('')}</tbody></table>` : '<p class="sub">No zone prices yet.</p>';
  };
  draw();

  view.querySelector('#scen').addEventListener('input', (e) => {
    const el = e.target;
    if (el.type === 'range') {
      scen[el.id] = Number(el.value);
      el.closest('label').querySelector('output').textContent = FMT[el.id](scen[el.id]);
    } else if (el.id === 'gst') scen.gstRegistered = el.checked;
    else if (el.id === 'pp') {
      const v = Number(el.value);
      const id = view.querySelector('#pv').value;
      if (el.value === '' || !(v > 0)) delete scen.prices[id];
      else scen.prices[id] = v;
    } else if (el.id === 'pv') view.querySelector('#pp').value = scen.prices[el.value] ?? '';
    draw();
  });
  view.querySelector('#pv').addEventListener('change', (e) => (view.querySelector('#pp').value = scen.prices[e.target.value] ?? ''));
  view.querySelector('#reset').addEventListener('click', () => {
    scen = { ...base, prices: {} };
    renderProducts(ctx);
  });
  view.querySelectorAll('[data-export=prod]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-products-' + ctx.range.from + '-' + ctx.range.to,
    ['Product', 'Units', 'Orders', 'Revenue', 'COGS', 'Gross margin', 'CM', 'CM %', 'BE CPA', 'BER', 'Scale ROAS', 'Multi-unit rate', 'Refund rate', 'Verdict'],
    prods.map((p) => [p.product, p.units, p.orders, p.rev, p.cogs, p.grossMarginPct, p.cm, p.cmPct, p.beCpa, p.ber, p.scaleRoas, div(p.multi, p.orders), div(p.refunds, p.list), p.verdict]), b.dataset.format)));
  view.querySelectorAll('[data-export=zone]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-unit-economics-per-zone',
    ['Variant', 'Price EUR', ...ZONES.flatMap((z) => [z + ' ShipBee EUR', z + ' BE CPA', z + ' BER'])],
    (ctx.lastZone || []).map((r) => [r.product + ' · ' + r.variant, r.priceEur, ...ZONES.flatMap((z) => (r.byZone[z] ? [r.byZone[z].cogs, r.byZone[z].beCpa, r.byZone[z].ber] : ['', '', '']))]), b.dataset.format)));
  view.querySelectorAll('[data-export=unit]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-unit-economics',
    ['Variant', 'Supplier key', 'Price AUD', 'Price EUR', 'COGS EUR', 'Pure BE CPA', 'Pure BER', 'Pure Scale ROAS', 'Real revenue', 'Fee', 'Real BE CPA', 'Real BER', 'Real Scale ROAS', 'Scale CPA', 'Verdict'],
    ctx.lastUnit.map((r) => [r.product + ' · ' + r.variant, r.key, r.priceAud, r.priceEur, r.cogs, r.pure.beCpa, r.pure.ber, r.pure.scaleRoas, r.real.revenue, r.real.fee, r.real.beCpa, r.real.ber, r.real.scaleRoas, r.real.scaleCpa, r.verdict]), b.dataset.format)));
}

const FMT = {
  audEur: (v) => v.toFixed(3),
  discountPct: (v) => Math.round(v * 100) + '%',
  feePctTotal: (v) => (v * 100).toFixed(1) + '% + US$' + scen.fixedUsd.toFixed(2),
  holderCostEur: (v) => '€' + v.toFixed(2),
  targetMargin: (v) => Math.round(v * 100) + '%',
};

function slider(id, label, min, max, step, value, f) {
  return `<label>${esc(label)} <output>${esc(f(value))}</output><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
}
