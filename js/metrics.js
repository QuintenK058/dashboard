// Metric dictionary + aggregation. Single source of truth for every number shown.
// raw data (Shopify/Meta/Whop/... normalised) -> daily facts (additive, EUR & AUD)
// -> totals for any range -> metrics (ratios computed only here, never stored).

import {
  CATALOG, DEFAULT_SETTINGS, SUPPLIER_PRICES, makeFx, orderCogs, paymentFeeEur, gstIncluded,
  daysInMonth, eachDay, div, zone, adVerdict, parseAdName, businessDaysBetween, addDays, sum,
  feePct, productVerdict, unitEconomics, localDate,
} from './engine.js';

const MONEY = [
  'gross', 'protection', 'discount', 'refunds', 'refundsByOrder', 'gst', 'cogs', 'fees', 'disputeFees',
  'adSpend', 'metaValue', 'newRevenue', 'returningRevenue', 'upsellRevenue', 'upsellRevio', 'upsellZobi', 'fixed', 'listGross',
];
const COUNTS = [
  'orders', 'units', 'newCustomers', 'discountedOrders', 'multiUnitOrders', 'upsellOrders', 'metaPurchases',
  'impressions', 'reach', 'clicks', 'lpv', 'atc', 'ic', 'v3s', 'thru', 'sessions', 'sessAtc', 'sessCheckout',
  'refundCount', 'disputes', 'payments',
];

const emptyFacts = () => Object.fromEntries([...MONEY, ...COUNTS].map((k) => [k, 0]));

/* ------------------------------------------------------------------ */
/* Order economics + daily facts                                       */
/* ------------------------------------------------------------------ */

export function buildModel(raw, settings = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...settings, fees: { ...DEFAULT_SETTINGS.fees, ...(settings.fees || {}) } };
  const fx = makeFx(raw.fx, s.fxOverrides || {});
  const table = s.supplierPrices || SUPPLIER_PRICES;
  const catalog = s.catalog || CATALOG;
  const tz = s.timezone;
  const dayOf = (o) => o.date || localDate(o.createdAt, tz);
  const days = new Map();
  const F = (d) => {
    if (!days.has(d)) days.set(d, emptyFacts());
    return days.get(d);
  };
  const productDays = new Map(); // date -> product -> facts
  const PF = (d, p) => {
    if (!productDays.has(d)) productDays.set(d, new Map());
    const m = productDays.get(d);
    if (!m.has(p)) m.set(p, { units: 0, orders: 0, revenue: 0, list: 0, cogs: 0, fees: 0, refunds: 0, multi: 0 });
    return m.get(p);
  };

  const orders = [];
  for (const o of raw.orders || []) {
    const d = dayOf(o);
    const r = fx.audEur(d);
    const listAud = sum(o.lines, (l) => l.qty * l.unitPrice);
    const paidAud = listAud + (o.shippingAud || 0) - (o.discountAud || 0);
    const c = orderCogs(o.lines, d, { table, catalog, holderCostEur: s.holderCostEur });
    const fee = paymentFeeEur(paidAud, d, fx, s.fees, o.feeUsd);
    const units = sum(o.lines, (l) => l.qty);
    const econ = {
      id: o.id, name: o.name, date: d, paidAud, listEur: listAud * r,
      revenueEur: paidAud * r, discountEur: (o.discountAud || 0) * r, protectionEur: (o.shippingAud || 0) * r,
      cogsEur: o.cancelled ? 0 : o.cogsOverrideEur ?? c.total, cogsSource: o.cogsOverrideEur != null ? 'shipbee' : 'table', feeEur: fee, units, missing: c.missing,
      gstEur: gstIncluded(paidAud, s.gstRegistered) * r,
    };
    econ.cm1 = econ.revenueEur - econ.gstEur - econ.cogsEur - econ.feeEur;
    orders.push({ ...o, date: d, econ });

    const f = F(d);
    f.orders++;
    f.payments++;
    f.units += units;
    f.gross += listAud * r;
    f.listGross += listAud * r;
    f.protection += (o.shippingAud || 0) * r;
    f.discount += (o.discountAud || 0) * r;
    f.gst += econ.gstEur;
    f.cogs += econ.cogsEur;
    f.fees += fee;
    if (o.discountAud > 0) f.discountedOrders++;
    if (units > 1) f.multiUnitOrders++;
    if (o.newCustomer) {
      f.newCustomers++;
      f.newRevenue += paidAud * r;
    } else f.returningRevenue += paidAud * r;
    const up = o.lines.filter((l) => l.upsell);
    if (up.length) {
      f.upsellOrders++;
      for (const l of up) {
        const v = l.qty * l.unitPrice * r;
        f.upsellRevenue += v;
        if (l.upsell === 'zobi') f.upsellZobi += v;
        else f.upsellRevio += v;
      }
    }

    // refunds land on their refund date (cash view) and on the order date (cohort view)
    for (const rf of o.refunds || []) {
      const rd = rf.date;
      const rr = fx.audEur(rd);
      const ff = F(rd);
      ff.refunds += rf.amountAud * rr;
      ff.refundCount++;
      ff.gst -= gstIncluded(rf.amountAud, s.gstRegistered) * rr;
      f.refundsByOrder += rf.amountAud * r;
    }
    for (const dp of o.disputes || []) {
      const fd = F(dp.date);
      fd.disputes++;
      fd.disputeFees += s.fees.disputeUsd * fx.usdEur(dp.date);
    }

    // product allocation: discount pro-rata by list value, COGS by supplier key pieces, fees pro-rata
    const byKeyPieces = {};
    for (const l of o.lines) {
      const v = catalog.find((x) => x.id === l.variantId);
      if (v) byKeyPieces[v.key] = (byKeyPieces[v.key] || 0) + l.qty * v.pieces;
    }
    for (const l of o.lines) {
      const v = catalog.find((x) => x.id === l.variantId);
      if (!v) continue;
      const lineList = l.qty * l.unitPrice;
      const share = listAud ? lineList / listAud : 0;
      const p = PF(d, v.product);
      const keyCost = c.byKey[v.key]?.cost || 0;
      const myPieces = l.qty * v.pieces;
      p.units += l.qty;
      p.orders += 1;
      p.list += lineList * r;
      p.revenue += (lineList - (o.discountAud || 0) * share) * r;
      p.cogs += o.cancelled ? 0 : keyCost * (myPieces / byKeyPieces[v.key]) + (v.holder ? l.qty * s.holderCostEur : 0);
      p.fees += fee * share;
      if (l.qty > 1 || v.pieces > 1) p.multi += 1;
      for (const rf of o.refunds || []) p.refunds += rf.amountAud * share * r;
    }
  }

  // Meta insights (EUR, ad account currency)
  const adRows = [];
  for (const a of raw.adInsights || []) {
    const f = F(a.date);
    f.adSpend += a.spend;
    f.metaValue += a.purchaseValue;
    f.metaPurchases += a.purchases;
    f.impressions += a.impressions;
    f.reach += a.reach || 0;
    f.clicks += a.clicks;
    f.lpv += a.lpv;
    f.atc += a.atc;
    f.ic += a.ic;
    f.v3s += a.v3s || 0;
    f.thru += a.thru || 0;
    adRows.push(a);
  }

  for (const x of raw.sessions || []) {
    const f = F(x.date);
    f.sessions += x.sessions;
    f.sessAtc += x.atc;
    f.sessCheckout += x.checkout;
  }

  // Fixed costs, pro-rated per day in EUR at the day's FX
  const allDays = [...days.keys(), ...(raw.since ? [raw.since] : []), ...(raw.mode === 'live' && raw.today ? [raw.today] : [])].sort();
  if (allDays.length) {
    for (const d of eachDay(allDays[0], allDays[allDays.length - 1])) {
      const f = F(d);
      for (const fc of s.fixedCosts || raw.fixedCosts || []) {
        if (fc.from > d || (fc.to && fc.to < d)) continue;
        const perDay = fc.period === 'year' ? fc.amount / 365 : fc.amount / daysInMonth(d);
        f.fixed += fx.convert(perDay, fc.currency, 'EUR', d);
      }
    }
  }

  return { s, fx, days, productDays, orders, adRows, raw };
}

/* ------------------------------------------------------------------ */
/* Totals for a range in the report currency                           */
/* ------------------------------------------------------------------ */

export function totals(model, { from, to }, currency = 'EUR', refundBasis = 'refund') {
  const t = emptyFacts();
  t.days = 0;
  for (const d of eachDay(from, to)) {
    t.days++;
    const f = model.days.get(d);
    if (!f) continue;
    const k = currency === 'AUD' ? 1 / model.fx.audEur(d) : 1;
    for (const m of MONEY) t[m] += f[m] * k;
    for (const c of COUNTS) t[c] += f[c];
  }
  if (refundBasis === 'order') t.refunds = t.refundsByOrder; // cohort view: refunds on the order's date
  return t;
}

/* ------------------------------------------------------------------ */
/* The metric dictionary                                               */
/* Each: id, label, unit, better ('up'|'down'|null), group, formula,   */
/* sources, f(t, ctx). Real/Pure handled through ctx.mode.             */
/* ------------------------------------------------------------------ */

const SHOP = 'Shopify orders';
const META = 'Meta Ads insights';
const COGS_SRC = 'Supplier COGS table (Settings)';
const WHOP = 'Whop payments (actual fee, else 5.2% + US$0.30)';

export const METRICS = [
  // Revenue & orders
  { id: 'grossSales', label: 'Gross sales', unit: 'money', better: 'up', group: 'Revenue', formula: 'Σ line price × quantity (excl. shipping protection)', sources: [SHOP], f: (t) => t.gross },
  { id: 'protection', label: 'Shipping protection', unit: 'money', better: 'up', group: 'Revenue', formula: 'Σ protected-shipping charges (A$4.95)', sources: [SHOP], f: (t) => t.protection },
  { id: 'discounts', label: 'Discounts', unit: 'money', better: 'down', group: 'Revenue', formula: 'Σ discount codes (e.g. WELCOME10)', sources: [SHOP], f: (t) => t.discount },
  { id: 'refunds', label: 'Refunds', unit: 'money', better: 'down', group: 'Revenue', formula: 'Σ refunds by refund date', sources: [SHOP], f: (t) => t.refunds },
  { id: 'netSales', label: 'Net sales', unit: 'money', better: 'up', group: 'Revenue', formula: 'Gross sales + shipping protection − discounts − refunds', sources: [SHOP], f: (t) => t.gross + t.protection - t.discount - t.refunds },
  { id: 'gst', label: 'GST', unit: 'money', better: null, group: 'Revenue', formula: '1/11 of AUD net sales, only if GST registered', sources: [SHOP, 'Settings'], f: (t) => t.gst },
  { id: 'netRevenue', label: 'Net revenue', unit: 'money', better: 'up', group: 'Revenue', formula: 'Net sales − GST', sources: [SHOP], f: (t, c) => c.v('netSales') - t.gst },
  { id: 'orders', label: 'Orders', unit: 'count', better: 'up', group: 'Revenue', formula: 'Count of paid Shopify orders', sources: [SHOP], f: (t) => t.orders },
  { id: 'units', label: 'Units', unit: 'count', better: 'up', group: 'Revenue', formula: 'Σ line quantities', sources: [SHOP], f: (t) => t.units },
  { id: 'upo', label: 'Units per order', unit: 'num', better: 'up', group: 'Revenue', formula: 'Units ÷ orders', sources: [SHOP], f: (t) => div(t.units, t.orders) },
  { id: 'aov', label: 'AOV', unit: 'money', better: 'up', group: 'Revenue', formula: '(Gross sales + protection − discounts) ÷ orders', sources: [SHOP], f: (t) => div(t.gross + t.protection - t.discount, t.orders) },
  { id: 'aovGross', label: 'AOV (gross)', unit: 'money', better: 'up', group: 'Revenue', formula: 'Gross sales ÷ orders', sources: [SHOP], f: (t) => div(t.gross, t.orders) },
  { id: 'discountRate', label: '% orders with discount', unit: 'pct', better: null, group: 'Revenue', formula: 'Orders with a code ÷ orders', sources: [SHOP], f: (t) => div(t.discountedOrders, t.orders) },
  { id: 'multiRate', label: '% multi-unit orders', unit: 'pct', better: 'up', group: 'Revenue', formula: 'Orders with > 1 unit ÷ orders', sources: [SHOP], f: (t) => div(t.multiUnitOrders, t.orders) },
  { id: 'upsellRevenue', label: 'Upsell revenue', unit: 'money', better: 'up', group: 'Revenue', formula: 'Revio post-purchase + Zobi SMS upsell lines', sources: [SHOP, 'Revio', 'Zobi'], f: (t) => t.upsellRevenue },
  { id: 'upsellTake', label: 'Upsell take rate', unit: 'pct', better: 'up', group: 'Revenue', formula: 'Orders with an accepted upsell ÷ orders', sources: [SHOP, 'Revio'], f: (t) => div(t.upsellOrders, t.orders) },

  // Costs
  { id: 'cogs', label: 'COGS', unit: 'money', better: 'down', group: 'Costs', formula: 'Supplier price for the total quantity per item per order (+ free holder per 7/10-pc set), price in effect on the order date', sources: [COGS_SRC, SHOP], f: (t) => t.cogs },
  { id: 'cogsPct', label: 'COGS % of revenue', unit: 'pct', better: 'down', group: 'Costs', formula: 'COGS ÷ net revenue', sources: [COGS_SRC], f: (t, c) => div(t.cogs, c.v('netRevenue')) },
  { id: 'fees', label: 'Payment fees', unit: 'money', better: 'down', group: 'Costs', formula: 'Actual Whop fee per payment; else (2.7% + 1.5% + 1%) × paid + US$0.30', sources: [WHOP], f: (t) => t.fees },
  { id: 'feesPct', label: 'Fees %', unit: 'pct', better: 'down', group: 'Costs', formula: 'Payment fees ÷ net sales', sources: [WHOP], f: (t, c) => div(t.fees, c.v('netSales')) },
  { id: 'disputeFees', label: 'Dispute fees', unit: 'money', better: 'down', group: 'Costs', formula: 'US$15 per dispute', sources: ['Whop disputes'], f: (t) => t.disputeFees },
  { id: 'adSpend', label: 'Ad spend', unit: 'money', better: null, group: 'Costs', formula: 'Σ Meta spend (account billed in EUR)', sources: [META], f: (t) => t.adSpend },
  { id: 'fixed', label: 'Fixed costs', unit: 'money', better: 'down', group: 'Costs', formula: 'Monthly fixed costs ÷ days in month, per day', sources: ['Settings → fixed costs'], f: (t) => t.fixed },
  { id: 'totalCosts', label: 'Total costs', unit: 'money', better: 'down', group: 'Costs', formula: 'COGS + fees + dispute fees + ad spend + fixed', sources: ['all'], f: (t) => t.cogs + t.fees + t.disputeFees + t.adSpend + t.fixed },

  // Profit
  { id: 'grossProfit', label: 'Gross profit', unit: 'money', better: 'up', group: 'Profit', formula: 'Net revenue − COGS', sources: [SHOP, COGS_SRC], f: (t, c) => c.v('netRevenue') - t.cogs },
  { id: 'grossMargin', label: 'Gross margin', unit: 'pct', better: 'up', group: 'Profit', formula: 'Gross profit ÷ net revenue', sources: [SHOP, COGS_SRC], f: (t, c) => div(c.v('grossProfit'), c.v('netRevenue')) },
  { id: 'cm1', label: 'Contribution (CM1)', unit: 'money', better: 'up', group: 'Profit', formula: 'Net revenue − COGS − payment fees − dispute fees', sources: [SHOP, COGS_SRC, WHOP], f: (t, c) => c.v('netRevenue') - t.cogs - t.fees - t.disputeFees },
  { id: 'cm2', label: 'CM2 (after ads)', unit: 'money', better: 'up', group: 'Profit', formula: 'CM1 − ad spend', sources: [SHOP, META], f: (t, c) => c.v('cm1') - t.adSpend },
  { id: 'cm2Pct', label: 'CM2 %', unit: 'pct', better: 'up', group: 'Profit', formula: 'CM2 ÷ net revenue', sources: [SHOP, META], f: (t, c) => div(c.v('cm2'), c.v('netRevenue')) },
  { id: 'netProfit', label: 'Net profit', unit: 'money', better: 'up', group: 'Profit', formula: 'CM2 − fixed costs', sources: ['all'], f: (t, c) => c.v('cm2') - t.fixed },
  { id: 'netMargin', label: 'Net margin', unit: 'pct', better: 'up', group: 'Profit', formula: 'Net profit ÷ net revenue', sources: ['all'], f: (t, c) => div(c.v('netProfit'), c.v('netRevenue')) },
  { id: 'profitPerOrder', label: 'Profit per order', unit: 'money', better: 'up', group: 'Profit', formula: 'Net profit ÷ orders', sources: ['all'], f: (t, c) => div(c.v('netProfit'), t.orders) },
  { id: 'beOrdersDay', label: 'Break-even orders / day', unit: 'num', better: 'down', group: 'Profit', formula: 'Fixed costs per day ÷ (CM1 per order − blended CPA)', sources: ['all'], f: (t, c) => { const m = div(c.v('cm1'), t.orders) - (c.v('blendedCpa') || 0); return m > 0 ? div(t.fixed / t.days, m) : null; } },

  // Marketing efficiency
  { id: 'roas', label: 'ROAS (Meta)', unit: 'x', better: 'up', group: 'Marketing', formula: 'Meta purchase value ÷ Meta spend', sources: [META], f: (t) => div(t.metaValue, t.adSpend) },
  { id: 'mer', label: 'MER (blended ROAS)', unit: 'x', better: 'up', group: 'Marketing', formula: 'Shopify net sales ÷ total ad spend', sources: [SHOP, META], f: (t, c) => div(c.v('netSales'), t.adSpend) },
  { id: 'ber', label: 'BER', unit: 'x', better: 'down', group: 'Marketing', formula: 'Real: net sales ÷ CM1 · Pure: list price ÷ (list price − COGS)', sources: [SHOP, COGS_SRC, WHOP], f: (t, c) => { const r = c.base(); return r.cm > 0 ? r.rev / r.cm : null; } },
  { id: 'scaleRoas', label: 'Scale ROAS', unit: 'x', better: 'down', group: 'Marketing', formula: '1 ÷ (CM1% − target net margin 20%)', sources: [SHOP, COGS_SRC, WHOP, 'Settings'], f: (t, c) => { const r = c.base(); const m = div(r.cm, r.rev); return m != null && m > c.s.targetMargin ? 1 / (m - c.s.targetMargin) : null; } },
  { id: 'cpa', label: 'CPA (Meta)', unit: 'money', better: 'down', group: 'Marketing', formula: 'Meta spend ÷ Meta purchases', sources: [META], f: (t) => div(t.adSpend, t.metaPurchases) },
  { id: 'blendedCpa', label: 'Blended CPA', unit: 'money', better: 'down', group: 'Marketing', formula: 'Ad spend ÷ Shopify orders', sources: [SHOP, META], f: (t) => div(t.adSpend, t.orders) },
  { id: 'ncac', label: 'nCAC', unit: 'money', better: 'down', group: 'Marketing', formula: 'Ad spend ÷ new customers', sources: [SHOP, META], f: (t) => div(t.adSpend, t.newCustomers) },
  { id: 'beCpa', label: 'Break-even CPA', unit: 'money', better: 'up', group: 'Marketing', formula: 'CM1 per order (Real) · (list − COGS) per order (Pure)', sources: [SHOP, COGS_SRC, WHOP], f: (t, c) => div(c.base().cm, t.orders) },
  { id: 'scaleCpa', label: 'Scale CPA', unit: 'money', better: 'up', group: 'Marketing', formula: 'BE CPA − 20% × revenue per order', sources: [SHOP, COGS_SRC, WHOP], f: (t, c) => { const r = c.base(); return div(r.cm - c.s.targetMargin * r.rev, t.orders); } },
  { id: 'aovCac', label: 'AOV : CAC', unit: 'x', better: 'up', group: 'Marketing', formula: 'AOV ÷ blended CPA', sources: [SHOP, META], f: (t, c) => div(c.v('aov'), c.v('blendedCpa')) },
  { id: 'cpm', label: 'CPM', unit: 'money', better: 'down', group: 'Marketing', formula: 'Spend ÷ impressions × 1000', sources: [META], f: (t) => div(t.adSpend * 1000, t.impressions) },
  { id: 'cpc', label: 'CPC (link)', unit: 'money', better: 'down', group: 'Marketing', formula: 'Spend ÷ link clicks', sources: [META], f: (t) => div(t.adSpend, t.clicks) },
  { id: 'ctr', label: 'CTR (link)', unit: 'pct', better: 'up', group: 'Marketing', formula: 'Link clicks ÷ impressions', sources: [META], f: (t) => div(t.clicks, t.impressions) },
  { id: 'frequency', label: 'Frequency', unit: 'num', better: 'down', group: 'Marketing', formula: 'Impressions ÷ reach', sources: [META], f: (t) => div(t.impressions, t.reach) },
  { id: 'hookRate', label: 'Hook rate', unit: 'pct', better: 'up', group: 'Marketing', formula: '3-second views ÷ impressions', sources: [META], f: (t) => div(t.v3s, t.impressions) },
  { id: 'holdRate', label: 'Hold rate', unit: 'pct', better: 'up', group: 'Marketing', formula: 'ThruPlays ÷ 3-second views', sources: [META], f: (t) => div(t.thru, t.v3s) },
  { id: 'costPerAtc', label: 'Cost per ATC', unit: 'money', better: 'down', group: 'Marketing', formula: 'Spend ÷ Meta add-to-carts', sources: [META], f: (t) => div(t.adSpend, t.atc) },
  { id: 'costPerIc', label: 'Cost per checkout', unit: 'money', better: 'down', group: 'Marketing', formula: 'Spend ÷ Meta initiated checkouts', sources: [META], f: (t) => div(t.adSpend, t.ic) },
  { id: 'adSpendPct', label: 'Ad spend % of revenue', unit: 'pct', better: 'down', group: 'Marketing', formula: 'Ad spend ÷ net sales', sources: [SHOP, META], f: (t, c) => div(t.adSpend, c.v('netSales')) },
  { id: 'headroom', label: 'Headroom', unit: 'pct', better: 'up', group: 'Marketing', formula: 'MER ÷ BER − 1 (how far above break-even)', sources: [SHOP, META], f: (t, c) => { const b = c.v('ber'); const m = c.v('mer'); return b && m != null ? m / b - 1 : null; } },

  // Funnel
  { id: 'sessions', label: 'Sessions', unit: 'count', better: 'up', group: 'Funnel', formula: 'Shopify online-store sessions', sources: ['ShopifyQL sessions'], f: (t) => t.sessions },
  { id: 'atcRate', label: 'Add-to-cart rate', unit: 'pct', better: 'up', group: 'Funnel', formula: 'Sessions with add to cart ÷ sessions', sources: ['ShopifyQL sessions'], f: (t) => div(t.sessAtc, t.sessions) },
  { id: 'checkoutRate', label: 'Checkout start rate', unit: 'pct', better: 'up', group: 'Funnel', formula: 'Sessions reaching checkout ÷ sessions', sources: ['ShopifyQL sessions'], f: (t) => div(t.sessCheckout, t.sessions) },
  { id: 'checkoutCompletion', label: 'Checkout completion', unit: 'pct', better: 'up', group: 'Funnel', formula: 'Orders ÷ sessions reaching checkout', sources: ['Revio', SHOP], f: (t) => div(t.orders, t.sessCheckout) },
  { id: 'cvr', label: 'Conversion rate', unit: 'pct', better: 'up', group: 'Funnel', formula: 'Orders ÷ sessions', sources: [SHOP, 'ShopifyQL sessions'], f: (t) => div(t.orders, t.sessions) },
  { id: 'rps', label: 'Revenue per session', unit: 'money', better: 'up', group: 'Funnel', formula: 'Net sales ÷ sessions', sources: [SHOP], f: (t, c) => div(c.v('netSales'), t.sessions) },

  // Customers & risk
  { id: 'newCustomers', label: 'New customers', unit: 'count', better: 'up', group: 'Customers', formula: 'Orders from first-time customers', sources: [SHOP], f: (t) => t.newCustomers },
  { id: 'returningShare', label: 'Returning revenue %', unit: 'pct', better: 'up', group: 'Customers', formula: 'Revenue from returning customers ÷ revenue', sources: [SHOP], f: (t) => div(t.returningRevenue, t.newRevenue + t.returningRevenue) },
  { id: 'refundRate', label: 'Refund rate', unit: 'pct', better: 'down', group: 'Risk', formula: 'Refunds ÷ (gross sales + protection − discounts), same period', sources: [SHOP], f: (t) => div(t.refunds, t.gross + t.protection - t.discount) },
  { id: 'chargebackRate', label: 'Chargeback rate', unit: 'pct', better: 'down', group: 'Risk', formula: 'Disputes ÷ payments (count)', sources: ['Whop disputes'], f: (t) => div(t.disputes, t.payments) },
];

export const METRIC = Object.fromEntries(METRICS.map((m) => [m.id, m]));

// Compute all (or some) metrics from totals. ctx.mode = 'real' | 'pure'.
export function computeMetrics(t, s, mode = 'real') {
  const memo = {};
  const ctx = {
    s,
    mode,
    v: (id) => (id in memo ? memo[id] : (memo[id] = METRIC[id].f(t, ctx))),
    base: () => {
      if (mode === 'pure') return { rev: t.listGross, cm: t.listGross - t.cogs };
      const netSales = ctx.v('netSales');
      return { rev: netSales, cm: ctx.v('cm1') };
    },
  };
  for (const m of METRICS) ctx.v(m.id);
  return memo;
}

/* ------------------------------------------------------------------ */
/* Views used by pages                                                 */
/* ------------------------------------------------------------------ */

export function series(model, range, currency, mode, ids) {
  return eachDay(range.from, range.to).map((d) => {
    const m = computeMetrics(totals(model, { from: d, to: d }, currency), model.s, mode);
    return { date: d, ...Object.fromEntries(ids.map((i) => [i, m[i]])) };
  });
}

export function waterfall(t, m) {
  return [
    { label: 'Gross sales', value: t.gross + t.protection, kind: 'total' },
    { label: 'Discounts', value: -t.discount },
    { label: 'Refunds', value: -t.refunds },
    { label: 'GST', value: -t.gst },
    { label: 'COGS', value: -t.cogs },
    { label: 'Fees', value: -(t.fees + t.disputeFees) },
    { label: 'Ads', value: -t.adSpend },
    { label: 'Fixed', value: -t.fixed },
    { label: 'Net profit', value: m.netProfit, kind: 'total' },
  ];
}

export function productTable(model, range, currency, mode) {
  const acc = new Map();
  for (const d of eachDay(range.from, range.to)) {
    const pm = model.productDays.get(d);
    if (!pm) continue;
    const k = currency === 'AUD' ? 1 / model.fx.audEur(d) : 1;
    for (const [p, f] of pm) {
      if (!acc.has(p)) acc.set(p, { product: p, units: 0, orders: 0, revenue: 0, list: 0, cogs: 0, fees: 0, refunds: 0, multi: 0 });
      const a = acc.get(p);
      for (const key of Object.keys(f)) a[key] += ['units', 'orders', 'multi'].includes(key) ? f[key] : f[key] * k;
    }
  }
  const s = model.s;
  return [...acc.values()].map((a) => {
    const rev = mode === 'pure' ? a.list : a.revenue;
    const gst = mode === 'pure' ? 0 : gstIncluded(rev, s.gstRegistered);
    const cm = rev - gst - a.cogs - (mode === 'pure' ? 0 : a.fees);
    const cmPct = div(cm, rev);
    const grossMarginPct = div(rev - gst - a.cogs, rev - gst);
    const beCpa = div(cm, a.orders);
    return {
      ...a, rev, cm, cmPct, grossMarginPct, beCpa,
      ber: cm > 0 ? rev / cm : null,
      scaleRoas: cmPct > s.targetMargin ? 1 / (cmPct - s.targetMargin) : null,
      verdict: productVerdict({ grossMarginPct, beCpa: beCpa ?? 0 }, s),
    };
  }).sort((x, y) => y.rev - x.rev);
}

// Ads aggregated by ad, with verdict against the period's break-even (store-level, Real/Pure).
export function adTable(model, range, m) {
  const acc = new Map();
  for (const a of model.adRows) {
    if (a.date < range.from || a.date > range.to) continue;
    if (!acc.has(a.adId)) acc.set(a.adId, { adId: a.adId, ad: a.ad, adset: a.adset, campaign: a.campaign, spend: 0, purchases: 0, value: 0, impressions: 0, clicks: 0, reach: 0 });
    const x = acc.get(a.adId);
    x.spend += a.spend;
    x.purchases += a.purchases;
    x.value += a.purchaseValue;
    x.impressions += a.impressions;
    x.clicks += a.clicks;
    x.reach += a.reach || 0;
  }
  return [...acc.values()].map((x) => {
    const roas = div(x.value, x.spend);
    return {
      ...x, roas, cpa: div(x.spend, x.purchases), ctr: div(x.clicks, x.impressions), parsed: parseAdName(x.ad),
      ...adVerdict({ spend: x.spend, purchases: x.purchases, roas, beCpa: m.beCpa, ber: m.ber, scaleRoas: m.scaleRoas, killMult: model.s.killMult, testMult: model.s.testMult }),
    };
  }).sort((a, b) => b.spend - a.spend);
}

export function statusLine(m) {
  const z = zone(m.mer, m.ber, m.scaleRoas);
  return { zone: z, profitable: (m.netProfit || 0) >= 0 };
}

/* ------------------------------------------------------------------ */
/* Alerts                                                              */
/* ------------------------------------------------------------------ */

export function alerts(model, today, mode = 'real') {
  const s = model.s;
  const out = [];
  const day = (d) => computeMetrics(totals(model, { from: d, to: d }), s, mode);

  // ROAS (MER) < BER 3 days running (completed days)
  const last3 = [1, 2, 3].map((i) => day(addDays(today, -i)));
  if (last3.every((m) => m.mer != null && m.ber != null && m.mer < m.ber))
    out.push({ level: 'critical', title: 'MER below BER 3 days running', detail: last3.map((m) => m.mer.toFixed(2) + 'x').reverse().join(' → ') + ' vs BER ' + last3[0].ber.toFixed(2) + 'x' });

  // Ad set kill / scale (last 7 days, by ad set)
  const r7 = { from: addDays(today, -6), to: today };
  const m7 = computeMetrics(totals(model, r7), s, mode);
  const sets = new Map();
  for (const a of model.adRows) {
    if (a.date < r7.from || a.date > r7.to) continue;
    if (!sets.has(a.adsetId)) sets.set(a.adsetId, { name: a.adset, spend: 0, purchases: 0, value: 0 });
    const x = sets.get(a.adsetId);
    x.spend += a.spend;
    x.purchases += a.purchases;
    x.value += a.purchaseValue;
  }
  for (const x of sets.values()) {
    const v = adVerdict({ spend: x.spend, purchases: x.purchases, roas: div(x.value, x.spend), beCpa: m7.beCpa, ber: m7.ber, scaleRoas: m7.scaleRoas, killMult: s.killMult, testMult: s.testMult });
    if (v.verdict === 'KILL') out.push({ level: 'serious', title: 'KILL ad set: ' + x.name, detail: v.reason + ' (7 days, €' + x.spend.toFixed(0) + ' spent)' });
    if (v.verdict === 'SCALE') out.push({ level: 'good', title: 'SCALE ad set: ' + x.name, detail: 'ROAS ' + div(x.value, x.spend).toFixed(2) + 'x ≥ Scale ROAS ' + (m7.scaleRoas || 0).toFixed(2) + 'x at ≥ ' + s.testMult + '× BE CPA spend' });
  }

  // Refund rate 7d, chargebacks
  if (m7.refundRate > s.alerts.refundRate7d) out.push({ level: 'warning', title: 'Refund rate above ' + s.alerts.refundRate7d * 100 + '% (7 days)', detail: (m7.refundRate * 100).toFixed(1) + '%' });
  const m30 = computeMetrics(totals(model, { from: addDays(today, -29), to: today }), s, mode);
  if (m30.chargebackRate > s.alerts.chargebackRate) out.push({ level: 'critical', title: 'Chargeback rate above 0.5% (30 days)', detail: (m30.chargebackRate * 100).toFixed(2) + '%' });
  const recentDisputes = model.orders.flatMap((o) => (o.disputes || []).map((d) => ({ ...d, name: o.name }))).filter((d) => d.date >= addDays(today, -2));
  for (const d of recentDisputes) out.push({ level: 'serious', title: 'New dispute on order ' + d.name, detail: 'Opened ' + d.date + ' · respond in Whop' });

  // FX move vs 30-day average
  const fxNow = model.fx.audEur(today);
  let fxSum = 0;
  for (let i = 1; i <= 30; i++) fxSum += model.fx.audEur(addDays(today, -i));
  const fxAvg = fxSum / 30;
  if (Math.abs(fxNow / fxAvg - 1) > s.alerts.fxMovePct) out.push({ level: 'warning', title: 'AUD→EUR moved ' + ((fxNow / fxAvg - 1) * 100).toFixed(1) + '% vs 30-day average', detail: fxNow.toFixed(4) + ' vs ' + fxAvg.toFixed(4) });

  // GST threshold (rolling 12 months, AUD)
  const g = totals(model, { from: addDays(today, -364), to: today }, 'AUD');
  const turnover = g.gross + g.protection - g.discount - g.refunds;
  if (!s.gstRegistered && turnover >= s.gstThresholdAud * s.gstAlertPct)
    out.push({ level: turnover >= s.gstThresholdAud ? 'critical' : 'warning', title: 'GST threshold: A$' + Math.round(turnover).toLocaleString('en-AU') + ' of A$75,000 (rolling 12 months)', detail: turnover >= s.gstThresholdAud ? 'Over the threshold: register for GST within 21 days and switch the GST toggle on' : 'Above 80% of the registration threshold' });

  // Ops: unfulfilled > 2 days, not delivered after 14 business days
  const unf = model.orders.filter((o) => !o.cancelled && !o.fulfilledAt && businessDaysBetween(o.date, today) > s.alerts.unfulfilledDays);
  if (unf.length) out.push({ level: 'warning', title: unf.length + ' orders unfulfilled > ' + s.alerts.unfulfilledDays + ' business days', detail: unf.slice(0, 5).map((o) => o.name).join(', ') + (unf.length > 5 ? '…' : '') });
  const late = model.orders.filter((o) => o.fulfilledAt && !o.deliveredAt && businessDaysBetween(o.fulfilledAt, today) > s.alerts.deliveryBusinessDays);
  if (late.length) out.push({ level: 'warning', title: late.length + ' orders not delivered after ' + s.alerts.deliveryBusinessDays + ' business days', detail: late.slice(0, 5).map((o) => o.name).join(', ') + (late.length > 5 ? '…' : '') });

  // Whop account / payouts
  const w = model.raw.whop;
  if (w?.requiredActions?.length) out.push({ level: 'critical', title: 'Whop: payouts blocked until verification', detail: w.requiredActions.join(' · ') });

  // Stale sources
  for (const src of model.raw.sources || []) {
    if (src.status === 'connected' && src.lastSync && (Date.now() - new Date(src.lastSync)) / 3.6e6 > s.alerts.staleSyncHours)
      out.push({ level: 'warning', title: src.name + ' not synced for > ' + s.alerts.staleSyncHours + ' h', detail: 'Last sync ' + src.lastSync });
  }

  const rank = { critical: 0, serious: 1, warning: 2, good: 3 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

export { unitEconomics, feePct };

/* ------------------------------------------------------------------ */
/* P&L by day / week / month                                           */
/* ------------------------------------------------------------------ */

import { bucketKey, cogsForQty, priceRowFor, SUPPLIER_ITEMS, round2 } from './engine.js';

export const PNL_COLUMNS = [
  'orders', 'units', 'grossSales', 'protection', 'discounts', 'refunds', 'netSales', 'gst', 'netRevenue', 'cogs', 'fees',
  'disputeFees', 'grossProfit', 'grossMargin', 'cm1', 'adSpend', 'cm2', 'cm2Pct', 'fixed', 'netProfit', 'netMargin',
  'aov', 'roas', 'mer', 'ber', 'blendedCpa', 'beCpa',
];

export function pnlRows(model, range, gran, currency, mode, refundBasis = 'refund') {
  const buckets = new Map();
  for (const d of eachDay(range.from, range.to)) {
    const k = bucketKey(d, gran);
    if (!buckets.has(k)) buckets.set(k, { key: k, from: d, to: d });
    buckets.get(k).to = d;
  }
  const rows = [...buckets.values()].map((b) => ({ ...b, m: computeMetrics(totals(model, b, currency, refundBasis), model.s, mode) }));
  const total = computeMetrics(totals(model, range, currency, refundBasis), model.s, mode);
  return { rows: rows.reverse(), total };
}

export function ordersBetween(model, from, to) {
  return model.orders.filter((o) => o.date >= from && o.date <= to).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/* ------------------------------------------------------------------ */
/* Unit economics per variant (scenario-driven)                        */
/* ------------------------------------------------------------------ */

// p: { audEur, usdEur, gstRegistered, discountPct, feePctTotal, fixedUsd, holderCostEur, prices:{variantId:aud}, date, targetMargin }
export function unitTable(p, s = DEFAULT_SETTINGS) {
  const table = s.supplierPrices || SUPPLIER_PRICES;
  const catalog = s.catalog || CATALOG;
  return catalog.map((v) => {
    const priceAud = p.prices?.[v.id] ?? v.price;
    const priceEur = priceAud * p.audEur;
    const c = orderCogs([{ variantId: v.id, qty: 1 }], p.date, { table, catalog, holderCostEur: p.holderCostEur });
    const common = { priceEur, cogsEur: c.total, targetMargin: p.targetMargin ?? s.targetMargin, killMult: s.killMult, testMult: s.testMult };
    const pure = unitEconomics({ ...common, mode: 'pure' });
    const real = unitEconomics({ ...common, mode: 'real', discountPct: p.discountPct, feePctTotal: p.feePctTotal, feeFixedEur: p.fixedUsd * p.usdEur, gstRegistered: p.gstRegistered });
    const gm = div(priceEur / (p.gstRegistered ? 1.1 : 1) - c.total, priceEur / (p.gstRegistered ? 1.1 : 1));
    return { ...v, priceAud, priceEur, cogs: c.total, missing: c.missing, pure, real, grossMarginPct: gm, verdict: productVerdict({ grossMarginPct: gm, beCpa: real.beCpa }, s) };
  });
}

// What the 2nd / 3rd / 4th unit adds, per supplier item.
export function multiUnitTable(p, s = DEFAULT_SETTINGS) {
  const table = s.supplierPrices || SUPPLIER_PRICES;
  const catalog = s.catalog || CATALOG;
  const keys = [...new Set(catalog.map((v) => v.key))];
  const out = [];
  for (const key of keys) {
    const row = priceRowFor(table, key, p.date);
    const single = catalog.find((v) => v.key === key && v.pieces === 1);
    if (!single) continue;
    let prev = null;
    const tiers = [];
    for (let n = 1; n <= 4; n++) {
      const tierVariant = catalog.find((v) => v.key === key && v.pieces === n);
      const priceAud = tierVariant ? (p.prices?.[tierVariant.id] ?? tierVariant.price) : n * (p.prices?.[single.id] ?? single.price);
      const rev = priceAud * p.audEur * (1 - p.discountPct);
      let cogs = row ? cogsForQty(row.prices, n) : null;
      if (cogs == null) cogs = key === 'HLD' ? n * p.holderCostEur : 0;
      if (single.holder) cogs += n * p.holderCostEur;
      const fee = rev * p.feePctTotal + p.fixedUsd * p.usdEur;
      const gst = p.gstRegistered ? rev / 11 : 0;
      const cm = rev - gst - cogs - fee;
      const t = { n, priceAud, rev, cogs, cm, cmPct: div(cm, rev), ber: cm > 0 ? rev / cm : null, bundle: !!tierVariant && n > 1 };
      t.addRev = prev ? rev - prev.rev : null;
      t.addCogs = prev ? cogs - prev.cogs : null;
      t.addCm = prev ? cm - prev.cm : null;
      tiers.push(t);
      prev = t;
    }
    out.push({ key, name: SUPPLIER_ITEMS[key], tiers });
  }
  return out;
}

export function scenarioDefaults(model, today) {
  const s = model.s;
  return {
    audEur: round2(model.fx.audEur(today) * 10000) / 10000,
    usdEur: model.fx.usdEur(today),
    gstRegistered: s.gstRegistered,
    discountPct: 0.1,
    feePctTotal: feePct(s.fees),
    fixedUsd: s.fees.fixedUsd + (s.fees.extraFixedUsd || 0),
    holderCostEur: s.holderCostEur,
    targetMargin: s.targetMargin,
    prices: {},
    date: today,
  };
}

/* ------------------------------------------------------------------ */
/* Ads: tree, product-level break-even, fatigue, naming breakdowns     */
/* ------------------------------------------------------------------ */

// Break-even for the product an ad sells (from its name), at the range's real discount rate.
function keyBreakEven(model, key, t, mode, date) {
  const s = model.s;
  const v = (s.catalog || CATALOG).find((c) => c.key === key && c.pieces === 1);
  if (!v) return null;
  const discountPct = mode === 'real' ? div(t.discount, t.gross) || 0 : 0;
  const c = orderCogs([{ variantId: v.id, qty: 1 }], date, { table: s.supplierPrices || SUPPLIER_PRICES, catalog: s.catalog || CATALOG, holderCostEur: s.holderCostEur });
  return unitEconomics({
    priceEur: v.price * model.fx.audEur(date), cogsEur: c.total, mode, discountPct, feePctTotal: feePct(s.fees),
    feeFixedEur: (s.fees.fixedUsd + (s.fees.extraFixedUsd || 0)) * model.fx.usdEur(date), gstRegistered: s.gstRegistered, targetMargin: s.targetMargin,
  });
}

const AD_SUMS = ['spend', 'impressions', 'reach', 'clicks', 'lpv', 'atc', 'ic', 'purchases', 'purchaseValue', 'v3s', 'thru'];
function adMetrics(x) {
  return {
    roas: div(x.purchaseValue, x.spend), cpa: div(x.spend, x.purchases), cpm: div(x.spend * 1000, x.impressions), cpc: div(x.spend, x.clicks),
    ctr: div(x.clicks, x.impressions), frequency: div(x.impressions, x.reach), hook: div(x.v3s, x.impressions), hold: div(x.thru, x.v3s),
    costAtc: div(x.spend, x.atc), costIc: div(x.spend, x.ic),
  };
}

export function adTree(model, range, mode) {
  const s = model.s;
  const t = totals(model, range);
  const store = computeMetrics(t, s, mode);
  const firstSeen = new Map();
  for (const a of model.adRows) if (!firstSeen.has(a.adId) || a.date < firstSeen.get(a.adId)) firstSeen.set(a.adId, a.date);
  const ads = new Map();
  for (const a of model.adRows) {
    if (a.date < range.from || a.date > range.to) continue;
    if (!ads.has(a.adId)) ads.set(a.adId, { adId: a.adId, ad: a.ad, adsetId: a.adsetId, adset: a.adset, campaignId: a.campaignId, campaign: a.campaign, days: [], ...Object.fromEntries(AD_SUMS.map((k) => [k, 0])) });
    const x = ads.get(a.adId);
    for (const k of AD_SUMS) x[k] += a[k] || 0;
    x.days.push(a);
  }
  const allByAd = new Map();
  for (const a of model.adRows) {
    if (!allByAd.has(a.adId)) allByAd.set(a.adId, []);
    allByAd.get(a.adId).push(a);
  }
  const ctrOf = (rows) => div(sum(rows, (r) => r.clicks), sum(rows, (r) => r.impressions));
  const beCache = new Map();
  const be = (key) => {
    if (!beCache.has(key)) beCache.set(key, keyBreakEven(model, key, t, mode, range.to));
    return beCache.get(key);
  };
  const judge = (x, beCpa, ber, scaleRoas) => adVerdict({ spend: x.spend, purchases: x.purchases, roas: div(x.purchaseValue, x.spend), beCpa, ber, scaleRoas, killMult: s.killMult, testMult: s.testMult });

  const adList = [...ads.values()].map((x) => {
    const parsed = parseAdName(x.ad);
    const u = parsed && be(parsed.product);
    const beCpa = u?.beCpa ?? store.beCpa;
    const ber = u?.ber ?? store.ber;
    const scaleRoas = u?.scaleRoas ?? store.scaleRoas;
    const life = allByAd.get(x.adId).sort((a, b) => (a.date < b.date ? -1 : 1));
    const first3 = ctrOf(life.slice(0, 3));
    const last3 = ctrOf(x.days.sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-3));
    const m = adMetrics(x);
    const flags = [];
    if (m.frequency > s.alerts.fatigueFrequency) flags.push('Frequency ' + m.frequency.toFixed(1));
    if (first3 && last3 != null && life.length > 6 && last3 < first3 * (1 - s.alerts.fatigueCtrDrop)) flags.push('CTR −' + Math.round((1 - last3 / first3) * 100) + '% vs first 3 days');
    return { ...x, ...m, parsed, beCpa, ber, scaleRoas, beSource: u ? parsed.product : 'store', killLine: s.killMult * beCpa, testLine: s.testMult * beCpa, flags, ...judge(x, beCpa, ber, scaleRoas), firstSeen: firstSeen.get(x.adId) };
  });

  const group = (items, idKey, nameKey) => {
    const g = new Map();
    for (const a of items) {
      if (!g.has(a[idKey])) g.set(a[idKey], { id: a[idKey], name: a[nameKey], children: [], ...Object.fromEntries(AD_SUMS.map((k) => [k, 0])) });
      const x = g.get(a[idKey]);
      for (const k of AD_SUMS) x[k] += a[k];
      x.children.push(a);
    }
    return [...g.values()].map((x) => ({ ...x, ...adMetrics(x), ...judge(x, store.beCpa, store.ber, store.scaleRoas), killLine: s.killMult * store.beCpa, testLine: s.testMult * store.beCpa, children: x.children.sort((a, b) => b.spend - a.spend) })).sort((a, b) => b.spend - a.spend);
  };
  const sets = group(adList, 'adsetId', 'adset').map((st) => ({ ...st, campaignId: st.children[0].campaignId, campaign: st.children[0].campaign }));
  const campaigns = group(sets.map((st) => ({ ...st, adsetId: st.id })), 'campaignId', 'campaign');
  return { campaigns, ads: adList, store };
}

export function adBreakdown(ads, dim) {
  const g = new Map();
  for (const a of ads) {
    const k = a.parsed ? a.parsed[dim] : '(unparsed name)';
    if (!g.has(k)) g.set(k, { key: k, ads: 0, ...Object.fromEntries(AD_SUMS.map((x) => [x, 0])) });
    const x = g.get(k);
    x.ads++;
    for (const s2 of AD_SUMS) x[s2] += a[s2];
  }
  return [...g.values()].map((x) => ({ ...x, ...adMetrics(x) })).sort((a, b) => b.spend - a.spend);
}

// Meta-reported vs Shopify (truth) for the range.
export function metaVsShopify(model, range) {
  const t = totals(model, range);
  const metaOrders = model.orders.filter((o) => o.date >= range.from && o.date <= range.to && o.channel === 'meta');
  const shopRev = sum(metaOrders, (o) => o.econ.revenueEur);
  return {
    metaPurchases: t.metaPurchases, metaValue: t.metaValue, spend: t.adSpend,
    shopOrders: t.orders, shopMetaOrders: metaOrders.length, shopNetSales: t.gross + t.protection - t.discount - t.refunds, shopMetaRevenue: shopRev,
    overAttribution: div(t.metaPurchases - metaOrders.length, metaOrders.length),
  };
}

/* ------------------------------------------------------------------ */
/* Unit economics per ShipBee delivery zone (AU1–AU4)                  */
/* ------------------------------------------------------------------ */

export const ZONES = ['AU1', 'AU2', 'AU3', 'AU4'];

// zones: { key: { AU1: [1 unit, 2, 3, 4], … } } in EUR (from ShipBee). A 7/10-piece set ships with the free holder,
// which ShipBee charges as its own line at the 1-unit price.
export function zoneUnitTable(p, zones, s = DEFAULT_SETTINGS) {
  const catalog = s.catalog || CATALOG;
  const cost = (key, z, n) => zones?.[key]?.[z]?.[n - 1] ?? null;
  return catalog.map((v) => {
    const priceAud = p.prices?.[v.id] ?? v.price;
    const priceEur = priceAud * p.audEur;
    const byZone = {};
    for (const z of ZONES) {
      let c = cost(v.key, z, v.pieces);
      if (c != null && v.holder) { const h = cost('HLD', z, 1); c = h == null ? null : c + h; }
      byZone[z] = c == null ? null : { cogs: c, ...unitEconomics({ priceEur, cogsEur: c, mode: 'real', discountPct: p.discountPct, feePctTotal: p.feePctTotal, feeFixedEur: p.fixedUsd * p.usdEur, gstRegistered: p.gstRegistered, targetMargin: p.targetMargin ?? s.targetMargin, killMult: s.killMult, testMult: s.testMult }) };
    }
    const known = ZONES.map((z) => byZone[z]).filter(Boolean);
    const worst = known.length ? known.reduce((a, b) => (b.beCpa < a.beCpa ? b : a)) : null;
    return { ...v, priceAud, priceEur, byZone, spread: known.length > 1 ? Math.max(...known.map((x) => x.cogs)) - Math.min(...known.map((x) => x.cogs)) : null, worst };
  });
}
