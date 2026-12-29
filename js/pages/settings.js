// Settings: everything the numbers depend on. Saved to the artifact's private db doc `config/settings`
// (owner-only read and write). Nothing here is a secret: credentials live in Claude connectors, never in the page.
import { DEFAULT_SETTINGS, SUPPLIER_PRICES, SUPPLIER_ITEMS, CATALOG, fmt } from '../engine.js';
import { esc, toast } from '../ui.js';
import { table } from './common.js';

let draft = null;
let dirty = false;

const clone = (o) => JSON.parse(JSON.stringify(o));
const get = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
const put = (o, p, v) => {
  const ks = p.split('.');
  let a = o;
  for (const k of ks.slice(0, -1)) a = a[k] ??= {};
  a[ks[ks.length - 1]] = v;
};

// The stored document: only what differs from the code defaults, plus the user's lists.
export function storedFrom(d) {
  return {
    rules: { targetMargin: d.targetMargin, killMult: d.killMult, testMult: d.testMult, minGrossMargin: d.minGrossMargin, minBeCpaEur: d.minBeCpaEur, holderCostEur: d.holderCostEur, gstRegistered: d.gstRegistered, gstThresholdAud: d.gstThresholdAud, gstAlertPct: d.gstAlertPct, cashOnHandEur: d.cashOnHandEur, payoutLagDays: d.payoutLagDays, fulfilPerOrderEur: d.fulfilPerOrderEur, timezone: d.timezone, numberStyle: d.numberStyle },
    fees: d.fees, alerts: d.alerts, fxBase: d.fxBase, fxOverrides: d.fxOverrides || {},
    supplierExtra: d.supplierExtra || [], fixedCosts: d.fixedCosts || [], targets: d.targets || {},
    updatedAt: new Date().toISOString(),
  };
}

export function renderSettings(ctx) {
  const { view } = ctx;
  if (!draft || !dirty) draft = clone({ ...ctx.settings, supplierExtra: ctx.settings.supplierExtra || [], fixedCosts: ctx.settings.fixedCosts || [], targets: ctx.targets || {}, fxOverrides: ctx.settings.fxOverrides || {} });
  const st = ctx.store;
  const field = (p, label, t = 'num', hint = '') => {
    const v = get(draft, p);
    const shown = t === 'pct' ? +(v * 100).toFixed(4) : v;
    if (t === 'bool') return `<label class="chk"><input type="checkbox" data-p="${p}" data-t="bool" ${v ? 'checked' : ''}> ${esc(label)}</label>`;
    return `<label><span>${esc(label)}${t === 'pct' ? ' (%)' : ''}</span><input type="number" step="any" inputmode="decimal" data-p="${p}" data-t="${t}" value="${esc(shown)}">${hint ? `<small class="sub">${esc(hint)}</small>` : ''}</label>`;
  };
  const allPrices = [...SUPPLIER_PRICES.map((r) => ({ ...r, base: true })), ...draft.supplierExtra.map((r, i) => ({ ...r, i }))].sort((a, b) => (a.key + a.from < b.key + b.from ? -1 : 1));
  const months = Object.keys(draft.targets).sort();
  const thisMonth = ctx.today.slice(0, 7);
  if (!months.includes(thisMonth)) months.push(thisMonth);

  view.innerHTML = `<main class="wrap settings">
  <section>
    <h3 class="page-h">Settings</h3>
    <p class="sub">Saved privately to this artifact for you only (owner read and write). API keys never go here: live data comes through your Claude connectors.</p>
    <div class="bar-row savebar"><span class="sub" id="sstat" style="margin:0;flex:1">${esc(st.status)}</span>
      <button class="btn" id="discard" ${dirty ? '' : 'disabled'}>Discard changes</button><button class="btn primary" id="save" ${dirty && st.canWrite ? '' : 'disabled'}>Save</button></div>
  </section>
  <section><div class="card"><h4>Decision rules</h4><div class="scen">
    ${field('targetMargin', 'Target net margin', 'pct', 'Scale ROAS is set where this margin is reached')}${field('killMult', 'Kill at × BE CPA with 0 purchases')}${field('testMult', 'Test budget × BE CPA')}
    ${field('minGrossMargin', 'Pre-launch kill below gross margin', 'pct')}${field('minBeCpaEur', 'Upsell-only below BE CPA (€)')}${field('holderCostEur', 'Holder cost (€) per 7/10-piece set', 'num', 'Free holder; 0 until the supplier confirms')}
  </div></div></section>
  <section><div class="card"><h4>Cash flow &amp; scaling</h4><p class="sub">Used for the weekly cash flow and scale headroom on Cash &amp; payments.</p><div class="scen">
    ${field('cashOnHandEur', 'Bank balance outside Whop (€)', 'num', 'Money you can spend on ads today')}${field('payoutLagDays', 'Days until sales money is paid out', 'num', 'Whop settlement + bank transfer')}${field('fulfilPerOrderEur', 'ShipBee cost per order (€)', 'num', '0 = supplier price table, until ShipBee is connected')}
  </div></div></section>
  <section><div class="card"><h4>GST</h4><div class="scen">
    ${field('gstRegistered', 'Registered for GST (deduct 1/11 of sales)', 'bool')}${field('gstThresholdAud', 'Registration threshold (A$)')}${field('gstAlertPct', 'Alert at share of threshold', 'pct')}
  </div></div></section>
  <section><div class="card"><h4>Whop fees</h4><p class="sub">From the account fee schedule. Extra fixed covers 3DS (US$0.03) and fraud screening (US$0.07) if they get billed.</p><div class="scen">
    ${field('fees.cardPct', 'Card processing', 'pct')}${field('fees.crossBorderPct', 'Cross-border', 'pct')}${field('fees.fxPct', 'Currency conversion', 'pct')}
    ${field('fees.fixedUsd', 'Fixed per payment (US$)')}${field('fees.extraFixedUsd', 'Extra fixed (US$)')}${field('fees.disputeUsd', 'Dispute fee (US$)')}
  </div></div></section>
  <section><div class="card"><h4>Reporting</h4><div class="scen">
    <label><span>Timezone</span><select data-p="timezone" data-t="text">${['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Perth', 'Europe/Amsterdam', 'UTC'].map((z) => `<option ${z === draft.timezone ? 'selected' : ''}>${z}</option>`).join('')}</select></label>
    <label><span>Number format</span><select data-p="numberStyle" data-t="text"><option value="en" ${draft.numberStyle === 'en' ? 'selected' : ''}>€1,234.56</option><option value="eu" ${draft.numberStyle === 'eu' ? 'selected' : ''}>€1.234,56</option></select></label>
    ${field('fxBase.AUDEUR', 'FX base AUD→EUR (for FX impact)')}${field('fxBase.USDEUR', 'FX base USD→EUR')}
  </div></div></section>
  <section><div class="card"><h4>FX overrides</h4><p class="sub">A manual rate for a day beats the ECB rate. Use it when the bank’s actual rate differs.</p>
    ${table([{ h: 'Date', f: (r) => r.d }, { h: 'Pair', f: (r) => r.pair }, { h: 'Rate', n: 1, f: (r) => String(r.v) }, { h: '', raw: 1, f: (r) => `<button class="btn sm" data-delfx="${esc(r.d + '|' + r.pair)}">Remove</button>` }],
      Object.entries(draft.fxOverrides).flatMap(([d, o]) => Object.entries(o).map(([pair, v]) => ({ d, pair, v }))), { empty: 'No overrides' })}
    <div class="scen addrow"><label><span>Date</span><input type="date" id="fxD" max="${ctx.today}"></label><label><span>Pair</span><select id="fxP"><option>AUDEUR</option><option>USDEUR</option></select></label><label><span>Rate</span><input type="number" step="any" id="fxV"></label><button class="btn" id="fxAdd">Add override</button></div>
  </div></section>
  <section><div class="card"><h4>Supplier COGS (EUR, price for an order of n pieces)</h4>
    <p class="sub">Effective-dated: each order uses the newest row whose “from” date is on or before the order date. Built-in rows can’t be deleted; add a newer row to change a price. Above 4 pieces the step from 3→4 is repeated.</p>
    ${table([
      { h: 'Item', f: (r) => r.key + ' · ' + (SUPPLIER_ITEMS[r.key]?.name || SUPPLIER_ITEMS[r.key] || '') }, { h: 'From', f: (r) => r.from },
      ...[0, 1, 2, 3].map((i) => ({ h: i + 1 + ' pc', n: 1, f: (r) => (r.prices[i] == null ? 'not set' : fmt(r.prices[i], 'money')) })),
      { h: '', raw: 1, f: (r) => (r.base ? '<span class="sub">built in</span>' : `<button class="btn sm" data-delcogs="${r.i}">Remove</button>`) },
    ], allPrices, { cls: '' })}
    <div class="scen addrow"><label><span>Item</span><select id="cK">${Object.keys(SUPPLIER_ITEMS).map((k) => `<option>${k}</option>`).join('')}</select></label><label><span>From</span><input type="date" id="cF" value="${ctx.today}"></label>
      ${[1, 2, 3, 4].map((n) => `<label><span>${n} pc (€)</span><input type="number" step="any" id="cP${n}"></label>`).join('')}<button class="btn" id="cAdd">Add price row</button></div>
  </div></section>
  <section><div class="card"><h4>Variant → supplier mapping</h4><p class="sub">From the Shopify catalogue. Pieces = supplier pieces per unit sold.</p>
    ${table([{ h: 'Product', f: (r) => r.product }, { h: 'Variant', f: (r) => r.variant }, { h: 'Supplier key', f: (r) => r.key }, { h: 'Pieces', n: 1, f: (r) => String(r.pieces) }, { h: 'Free holder', f: (r) => (r.holder ? 'yes' : '') }, { h: 'Price', n: 1, f: (r) => fmt(r.price, 'money', { currency: 'AUD' }) }], CATALOG)}
  </div></section>
  <section><div class="card"><h4>Fixed costs</h4><p class="sub">Spread evenly over the days of each month (yearly costs ÷ 12).</p>
    ${table([{ h: 'Name', f: (r) => r.name }, { h: 'Category', f: (r) => r.category || '' }, { h: 'Amount', n: 1, f: (r) => fmt(r.amount, 'money', { currency: r.currency }) }, { h: 'Per', f: (r) => r.period }, { h: 'From', f: (r) => r.from || '' }, { h: 'Until', f: (r) => r.to || '' }, { h: '', raw: 1, f: (r) => `<button class="btn sm" data-delfc="${r.i}">Remove</button>` }],
      draft.fixedCosts.map((r, i) => ({ ...r, i })), { empty: 'No fixed costs yet' })}
    <div class="scen addrow"><label><span>Name</span><input type="text" id="fN"></label><label><span>Category</span><input type="text" id="fC" value="Software"></label><label><span>Amount</span><input type="number" step="any" id="fA"></label>
      <label><span>Currency</span><select id="fCur"><option>EUR</option><option>USD</option><option>AUD</option></select></label><label><span>Per</span><select id="fP"><option>month</option><option>year</option></select></label><label><span>From</span><input type="date" id="fF" value="${ctx.today.slice(0, 8)}01"></label><button class="btn" id="fAdd">Add cost</button></div>
  </div></section>
  <section><div class="card"><h4>Monthly targets</h4>
    ${table([{ h: 'Month', f: (r) => r }, ...[['netSales', 'Net sales €'], ['orders', 'Orders'], ['netProfit', 'Net profit €'], ['mer', 'MER'], ['roas', 'ROAS']].map(([k, h]) => ({ h, raw: 1, f: (m) => `<input type="number" step="any" class="tin" data-tm="${esc(m)}" data-tk="${k}" value="${esc(draft.targets[m]?.[k] ?? '')}" aria-label="${esc(h + ' ' + m)}">` }))], months)}
    <div class="scen addrow"><label><span>Add month</span><input type="month" id="tM"></label><button class="btn" id="tAdd">Add</button></div>
  </div></section>
  <section><div class="card"><h4>Alert thresholds</h4><div class="scen">
    ${field('alerts.refundRate7d', 'Refund rate (7 days)', 'pct')}${field('alerts.chargebackRate', 'Chargeback rate', 'pct')}${field('alerts.fxMovePct', 'FX move vs base', 'pct')}
    ${field('alerts.fatigueFrequency', 'Fatigue: frequency above')}${field('alerts.fatigueCtrDrop', 'Fatigue: CTR drop vs first 3 days', 'pct')}${field('alerts.unfulfilledDays', 'Unfulfilled after (business days)')}
    ${field('alerts.deliveryBusinessDays', 'Delivery promise (business days)')}${field('alerts.staleSyncHours', 'Stale sync after (hours)')}
  </div></div></section>
  <section><div class="card"><h4>Connections</h4><p class="sub">Demo data until the connectors are switched on. Each source syncs through your Claude connector; no keys are stored in the page.</p>
    ${table([{ h: 'Source', f: (r) => r.name }, { h: 'Status', raw: 1, f: (r) => `<span class="tag ${r.status === 'ok' ? 'GO' : 'WAIT'}">${esc(r.status)}</span>` }, { h: 'Last sync', f: (r) => r.lastSync.slice(0, 16).replace('T', ' ') + ' UTC' }], ctx.raw.sources || [])}
  </div></section>
  <section><button class="btn" id="reset">Reset everything to defaults</button></section>
  </main>`;

  const mark = () => {
    dirty = true;
    view.querySelector('#save').disabled = !st.canWrite;
    view.querySelector('#discard').disabled = false;
    view.querySelector('#sstat').textContent = 'Unsaved changes';
  };
  const rerender = () => {
    dirty = true;
    renderSettings(ctx);
  };
  view.querySelectorAll('[data-p]').forEach((i) => i.addEventListener('change', () => {
    const t = i.dataset.t;
    let v = t === 'bool' ? i.checked : t === 'text' ? i.value : Number(i.value);
    if (t === 'pct') v /= 100;
    if ((t === 'num' || t === 'pct') && !isFinite(v)) return toast('Enter a number');
    put(draft, i.dataset.p, v);
    mark();
  }));
  view.querySelectorAll('.tin').forEach((i) => i.addEventListener('change', () => {
    const m = i.dataset.tm;
    draft.targets[m] ??= {};
    if (i.value === '') delete draft.targets[m][i.dataset.tk];
    else draft.targets[m][i.dataset.tk] = Number(i.value);
    mark();
  }));
  const on = (sel, fn) => view.querySelector(sel)?.addEventListener('click', fn);
  on('#fxAdd', () => {
    const d = view.querySelector('#fxD').value;
    const v = Number(view.querySelector('#fxV').value);
    if (!d || !(v > 0)) return toast('Pick a date and a rate above 0');
    (draft.fxOverrides[d] ??= {})[view.querySelector('#fxP').value] = v;
    rerender();
  });
  view.querySelectorAll('[data-delfx]').forEach((b) => b.addEventListener('click', () => {
    const [d, pair] = b.dataset.delfx.split('|');
    delete draft.fxOverrides[d][pair];
    if (!Object.keys(draft.fxOverrides[d]).length) delete draft.fxOverrides[d];
    rerender();
  }));
  on('#cAdd', () => {
    const prices = [1, 2, 3, 4].map((n) => {
      const v = view.querySelector('#cP' + n).value;
      return v === '' ? null : Number(v);
    });
    const from = view.querySelector('#cF').value;
    if (!from || prices[0] == null) return toast('Give at least a date and the 1-piece price');
    draft.supplierExtra.push({ key: view.querySelector('#cK').value, from, prices });
    rerender();
  });
  view.querySelectorAll('[data-delcogs]').forEach((b) => b.addEventListener('click', () => {
    draft.supplierExtra.splice(Number(b.dataset.delcogs), 1);
    rerender();
  }));
  on('#fAdd', () => {
    const name = view.querySelector('#fN').value.trim();
    const amount = Number(view.querySelector('#fA').value);
    if (!name || !(amount > 0)) return toast('Give a name and an amount');
    draft.fixedCosts.push({ name, category: view.querySelector('#fC').value.trim(), amount, currency: view.querySelector('#fCur').value, period: view.querySelector('#fP').value, from: view.querySelector('#fF').value || undefined });
    rerender();
  });
  view.querySelectorAll('[data-delfc]').forEach((b) => b.addEventListener('click', () => {
    draft.fixedCosts.splice(Number(b.dataset.delfc), 1);
    rerender();
  }));
  on('#tAdd', () => {
    const m = view.querySelector('#tM').value;
    if (!m) return;
    draft.targets[m] ??= {};
    rerender();
  });
  on('#discard', () => {
    dirty = false;
    renderSettings(ctx);
  });
  on('#save', async () => {
    const b = view.querySelector('#save');
    b.disabled = true;
    b.textContent = 'Saving…';
    const ok = await ctx.saveSettings(storedFrom(draft));
    if (ok) {
      dirty = false;
      toast('Settings saved');
    } else {
      b.disabled = false;
      b.textContent = 'Save';
    }
  });
  on('#reset', async () => {
    const b = view.querySelector('#reset');
    if (b.dataset.armed !== '1') {
      b.dataset.armed = '1';
      b.textContent = 'Tap again to reset all settings';
      return;
    }
    draft = clone({ ...DEFAULT_SETTINGS, supplierExtra: [], fixedCosts: ctx.raw.defaultFixedCosts || [], targets: {}, fxOverrides: {} });
    dirty = true;
    renderSettings(ctx);
  });
}
