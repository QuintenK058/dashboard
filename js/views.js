// Computed views for Funnel, Customers, Email/SMS/upsells, Cash, Operations and Goals.
// Pure functions over the model: pages only render what these return.
import { addDays, eachDay, div, sum, daysBetween, daysInMonth, businessDaysBetween, round2 } from './engine.js';
import { totals, computeMetrics } from './metrics.js';

/* ---------------- Funnel & CRO ---------------- */

export function funnel(model, range) {
  const inRange = (d) => d >= range.from && d <= range.to;
  const sess = (model.raw.sessions || []).filter((x) => inRange(x.date));
  const orders = model.orders.filter((o) => inRange(o.date));
  const by = (key) => {
    const g = new Map();
    for (const x of sess) {
      const k = x[key] || 'all';
      if (!g.has(k)) g.set(k, { key: k, sessions: 0, atc: 0, checkout: 0, orders: 0, revenue: 0 });
      const a = g.get(k);
      a.sessions += x.sessions;
      a.atc += x.atc;
      a.checkout += x.checkout;
    }
    for (const o of orders) {
      const k = o[key] || 'all';
      if (!g.has(k)) g.set(k, { key: k, sessions: 0, atc: 0, checkout: 0, orders: 0, revenue: 0 });
      g.get(k).orders++;
      g.get(k).revenue += o.econ.revenueEur;
    }
    return [...g.values()].map((a) => ({ ...a, atcRate: div(a.atc, a.sessions), checkoutRate: div(a.checkout, a.sessions), completion: div(a.orders, a.checkout), cvr: div(a.orders, a.sessions), rps: div(a.revenue, a.sessions) })).sort((a, b) => b.sessions - a.sessions);
  };
  const all = { sessions: sum(sess, (x) => x.sessions), atc: sum(sess, (x) => x.atc), checkout: sum(sess, (x) => x.checkout), orders: orders.length };
  const steps = [
    { label: 'Sessions', value: all.sessions },
    { label: 'Added to cart', value: all.atc },
    { label: 'Reached checkout (Revio)', value: all.checkout },
    { label: 'Purchased', value: all.orders },
  ].map((s, i, arr) => ({ ...s, ofTop: div(s.value, arr[0].value), ofPrev: i ? div(s.value, arr[i - 1].value) : null }));
  const trend = eachDay(range.from, range.to).filter((d, i, a) => a.length === 1 || d !== model.raw.today).map((d) => {
    const ds = sess.filter((x) => x.date === d);
    const s = sum(ds, (x) => x.sessions);
    const n = orders.filter((o) => o.date === d).length;
    return { date: d, cvr: div(n, s), atcRate: div(sum(ds, (x) => x.atc), s), checkoutRate: div(sum(ds, (x) => x.checkout), s) };
  });
  return { steps, byDevice: by('device'), byLanding: by('landing'), trend, all };
}

/* ---------------- Customers & LTV ---------------- */

export function customers(model, today) {
  const byCust = new Map();
  for (const o of [...model.orders].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    if (!o.customerId) continue;
    if (!byCust.has(o.customerId)) byCust.set(o.customerId, { id: o.customerId, name: o.customer, orders: [] });
    byCust.get(o.customerId).orders.push(o);
  }
  const custs = [...byCust.values()].map((c) => ({ ...c, first: c.orders[0].date, revenue: sum(c.orders, (o) => o.econ.revenueEur), cm: sum(c.orders, (o) => o.econ.cm1) }));

  // repeat purchase rate within N days, among customers whose first order is at least N days old
  const repeat = [30, 60, 90, 180].map((n) => {
    const eligible = custs.filter((c) => daysBetween(c.first, today) >= n);
    const rep = eligible.filter((c) => c.orders.length > 1 && daysBetween(c.first, c.orders[1].date) <= n);
    return { days: n, eligible: eligible.length, rate: div(rep.length, eligible.length) };
  });

  // monthly cohorts: cumulative revenue and CM1 per customer by month offset
  const months = [...new Set(custs.map((c) => c.first.slice(0, 7)))].sort();
  const monthIdx = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
  const nowIdx = monthIdx(today.slice(0, 7));
  const cohorts = months.map((m) => {
    const members = custs.filter((c) => c.first.startsWith(m));
    const maxOff = nowIdx - monthIdx(m);
    const rev = Array(maxOff + 1).fill(0);
    const cm = Array(maxOff + 1).fill(0);
    for (const c of members) for (const o of c.orders) {
      const off = monthIdx(o.date.slice(0, 7)) - monthIdx(m);
      rev[off] += o.econ.revenueEur;
      cm[off] += o.econ.cm1;
    }
    let cr = 0;
    let cc = 0;
    const from = m + '-01';
    const to = addDays(monthIdx(m) === nowIdx ? today : m + '-' + daysInMonth(from), 0);
    const spend = totals(model, { from, to }).adSpend;
    const cac = div(spend, members.length);
    return {
      month: m, customers: members.length, cac,
      revCum: rev.map((v) => (cr += v) / members.length),
      cmCum: cm.map((v) => (cc += v) / members.length),
    };
  });
  for (const c of cohorts) {
    const ltv = c.cmCum[c.cmCum.length - 1];
    c.ltvCm = ltv;
    c.ltvRev = c.revCum[c.revCum.length - 1];
    c.ltvCac = div(ltv, c.cac);
    const k = c.cmCum.findIndex((v) => c.cac != null && v >= c.cac);
    c.paybackMonths = k < 0 ? null : k;
  }
  const top = [...custs].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  return { custs, repeat, cohorts, top, count: custs.length, repeaters: custs.filter((c) => c.orders.length > 1).length };
}

/* ---------------- Email, SMS & upsells ---------------- */

export function owned(model, range) {
  const k = model.raw.klaviyo || { flows: [], campaigns: [], signups: [] };
  const inR = (x) => x.date >= range.from && x.date <= range.to;
  const fx = (x) => x.revenueAud * model.fx.audEur(x.date);
  const agg = (rows, key) => {
    const g = new Map();
    for (const x of rows.filter(inR)) {
      const kk = x[key];
      if (!g.has(kk)) g.set(kk, { name: kk, recipients: 0, opens: 0, clicks: 0, conversions: 0, revenue: 0, sends: 0, date: x.date });
      const a = g.get(kk);
      a.recipients += x.recipients;
      a.opens += x.opens;
      a.clicks += x.clicks;
      a.conversions += x.conversions;
      a.revenue += fx(x);
      a.sends++;
    }
    return [...g.values()].map((a) => ({ ...a, openRate: div(a.opens, a.recipients), clickRate: div(a.clicks, a.recipients), convRate: div(a.conversions, a.recipients), rpr: div(a.revenue, a.recipients) }));
  };
  const flows = agg(k.flows, 'flow').sort((a, b) => (a.name < b.name ? -1 : 1));
  const campaigns = agg(k.campaigns.map((c) => ({ ...c, key: c.date + ' ' + c.name })), 'key').sort((a, b) => (a.date < b.date ? 1 : -1));
  const sign = k.signups.filter(inR);
  const signups = sum(sign, (x) => x.signups);
  const welcomeConv = sum(flows.filter((f) => /Welcome/.test(f.name)), (f) => f.conversions);
  const t = totals(model, range);
  const orders = model.orders.filter((o) => inR(o));
  const ownedOrders = orders.filter((o) => o.channel === 'email' || o.channel === 'sms');
  const ownedRev = sum(ownedOrders, (o) => o.econ.revenueEur);
  const allRev = sum(orders, (o) => o.econ.revenueEur);
  return {
    flows, campaigns, signupsDaily: sign, signups, unsubscribes: sum(sign, (x) => x.unsubscribes), signupToPurchase: div(welcomeConv, signups),
    klaviyoRevenue: sum(flows, (f) => f.revenue) + sum(campaigns, (c) => c.revenue),
    upsellRevio: t.upsellRevio, upsellZobi: t.upsellZobi, upsellOrders: t.upsellOrders, orders: t.orders, takeRate: div(t.upsellOrders, t.orders),
    ownedRev, ownedShare: div(ownedRev, allRev), ownedOrders: ownedOrders.length,
  };
}

/* ---------------- Cash & payments ---------------- */

export function cash(model, today, range) {
  const s = model.s;
  const w = model.raw.whop || {};
  const wc = w.currency || 'USD';
  const toEur = (v, cur = wc, d = today) => (v == null ? null : model.fx.convert(v, cur, 'EUR', d));
  const unfulfilled = model.orders.filter((o) => !o.cancelled && !o.fulfilledAt && o.econ.cogsSource !== 'shipbee');
  const payable = sum(unfulfilled, (o) => o.econ.cogsEur);
  const t = totals(model, range);
  const refunds = model.orders.flatMap((o) => (o.refunds || []).map((r) => ({ ...r, order: o.name, eur: r.amountAud * model.fx.audEur(r.date) }))).filter((r) => r.date >= range.from && r.date <= range.to).sort((a, b) => (a.date < b.date ? 1 : -1));
  const disputes = model.orders.flatMap((o) => (o.disputes || []).map((d) => ({ ...d, order: o.name, eur: o.econ.revenueEur }))).sort((a, b) => (a.date < b.date ? 1 : -1));
  const decided = disputes.filter((d) => d.status === 'won' || d.status === 'lost');

  // 30-day forecast from the last 14 complete days
  const r14 = { from: addDays(today, -14), to: addDays(today, -1) };
  const m14 = computeMetrics(totals(model, r14), s, 'real');
  const t14 = totals(model, r14);
  const perDay = {
    inflow: (m14.netSales - t14.fees) / 14,
    supplier: t14.cogs / 14,
    ads: t14.adSpend / 14,
    fixed: t14.fixed / 14,
  };
  const start = (toEur(w.balance) || 0) + (toEur(w.pending) || 0) - payable;
  let bal = start;
  const forecast = [];
  for (let i = 1; i <= 30; i++) {
    bal += perDay.inflow - perDay.supplier - perDay.ads - perDay.fixed;
    forecast.push({ date: addDays(today, i), balance: bal });
  }

  // FX: impact vs base rate, and exposure to a 5 % AUD move
  const audSales = totals(model, range, 'AUD');
  const audNet = audSales.gross + audSales.protection - audSales.discount - audSales.refunds;
  const eurNet = t.gross + t.protection - t.discount - t.refunds;
  const fxImpact = eurNet - audNet * s.fxBase.AUDEUR;
  const g12 = totals(model, { from: addDays(today, -364), to: today }, 'AUD');
  const gstTurnover = g12.gross + g12.protection - g12.discount - g12.refunds;
  const payouts = (w.payouts || []).map((p) => ({ ...p, eur: p.eur ?? toEur(p.amount, p.currency, p.date) }));
  // order → payout: weekly payout of orders 8–14 days old
  return {
    currency: wc, balance: toEur(w.balance), pending: toEur(w.pending), reserve: toEur(w.reserve), nextPayout: w.nextPayout && { ...w.nextPayout, eur: toEur(w.nextPayout.amount) },
    payouts, requiredActions: w.requiredActions || [], fees: t.fees, disputeFees: t.disputeFees, refunds, disputes,
    disputeWinRate: div(decided.filter((d) => d.status === 'won').length, decided.length),
    payable, unfulfilledCount: unfulfilled.length, forecast, perDay, start, end: bal,
    cashConversionDays: payouts.length ? 11 : null,
    fxImpact, fxExposure5: audNet * model.fx.audEur(today) * 0.05, audNet,
    gstTurnover, gstThreshold: s.gstThresholdAud,
  };
}

/* ---------------- Operations ---------------- */

export function ops(model, today, range) {
  const s = model.s;
  const inR = model.orders.filter((o) => o.date >= range.from && o.date <= range.to && !o.cancelled);
  const fulfilled = inR.filter((o) => o.fulfilledAt);
  const delivered = model.orders.filter((o) => o.deliveredAt && o.deliveredAt >= range.from && o.deliveredAt <= range.to);
  const avg = (arr, f) => (arr.length ? sum(arr, f) / arr.length : null);
  const within = delivered.filter((o) => businessDaysBetween(o.fulfilledAt, o.deliveredAt) <= s.alerts.deliveryBusinessDays);
  const inTransit = model.orders.filter((o) => o.fulfilledAt && !o.deliveredAt && !o.cancelled);
  const delayed = inTransit.filter((o) => businessDaysBetween(o.fulfilledAt, today) > s.alerts.deliveryBusinessDays).map((o) => ({ ...o, bd: businessDaysBetween(o.fulfilledAt, today) }));
  const unfulfilled = model.orders.filter((o) => !o.cancelled && !o.fulfilledAt).map((o) => ({ ...o, bd: businessDaysBetween(o.date, today) }));
  const exceptions = model.orders.filter((o) => o.tracking?.exception && !o.deliveredAt);
  // delivery time distribution (business days dispatch → delivered)
  const dist = new Map();
  for (const o of delivered) {
    const b = businessDaysBetween(o.fulfilledAt, o.deliveredAt);
    dist.set(b, (dist.get(b) || 0) + 1);
  }
  return {
    timeToFulfil: avg(fulfilled, (o) => businessDaysBetween(o.date, o.fulfilledAt)),
    timeToDeliver: avg(delivered, (o) => businessDaysBetween(o.fulfilledAt, o.deliveredAt)),
    withinPct: div(within.length, delivered.length), delivered: delivered.length,
    inTransit: inTransit.length, delayed: delayed.sort((a, b) => b.bd - a.bd), unfulfilled: unfulfilled.sort((a, b) => b.bd - a.bd),
    late: unfulfilled.filter((o) => o.bd > s.alerts.unfulfilledDays), exceptions,
    dist: [...dist.entries()].sort((a, b) => a[0] - b[0]),
  };
}

export const trackUrl = (n) => 'https://auspost.com.au/mypost/track/details/' + encodeURIComponent(n);

/* ---------------- Goals & forecast ---------------- */

export function goals(model, today, targets) {
  const month = today.slice(0, 7);
  const from = month + '-01';
  const dim = daysInMonth(today);
  const elapsed = daysBetween(from, today) + 1;
  const t = totals(model, { from, to: today });
  const m = computeMetrics(t, model.s, 'real');
  // run-rate: last 7 complete days per day × remaining days, plus MTD
  const r7 = computeMetrics(totals(model, { from: addDays(today, -7), to: addDays(today, -1) }), model.s, 'real');
  const remaining = dim - elapsed;
  const proj = {
    netSales: m.netSales + (r7.netSales / 7) * remaining,
    orders: m.orders + (r7.orders / 7) * remaining,
    netProfit: m.netProfit + (r7.netProfit / 7) * remaining,
    mer: r7.mer, roas: r7.roas,
  };
  const tg = targets?.[month] || {};
  const rows = [
    ['netSales', 'Net sales', 'money'], ['orders', 'Orders', 'count'], ['netProfit', 'Net profit', 'money'], ['mer', 'MER', 'x'], ['roas', 'ROAS (Meta)', 'x'],
  ].map(([id, label, unit]) => {
    const target = tg[id];
    const actual = m[id];
    const ratio = unit === 'x' ? div(actual, target) : div(actual, target * (elapsed / dim));
    return { id, label, unit, target, actual, projected: proj[id], pacing: ratio, gap: target != null ? proj[id] - target : null };
  });
  const fixedPerDay = t.fixed / elapsed;
  return { month, elapsed, dim, rows, m, r7, fixedPerDay, beOrdersDay: m.beOrdersDay };
}

// What-if: monthly profit for a given CPA, AOV (EUR, what the customer pays) and orders/day.
export function whatIf({ cpa, aov, ordersPerDay, cmPct, fixedPerMonth, days = 30 }) {
  const cmPerOrder = aov * cmPct;
  const profitPerOrder = cmPerOrder - cpa;
  const monthly = profitPerOrder * ordersPerDay * days - fixedPerMonth;
  const beOrders = profitPerOrder > 0 ? fixedPerMonth / days / profitPerOrder : null;
  return { cmPerOrder, profitPerOrder, monthly, margin: div(monthly, aov * ordersPerDay * days), beOrders, roas: div(aov, cpa), ber: cmPct > 0 ? 1 / cmPct : null, spend: cpa * ordersPerDay * days };
}

export { round2 };

/* ---------------- Weekly cash flow & scale headroom ---------------- */

// Monday of the ISO week containing date d (YYYY-MM-DD)
export function weekStart(d) {
  const wd = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
  return addDays(d, -wd);
}

// Per week (Mon–Sun): money in from Whop, payouts to the bank, Meta ad spend, ShipBee/fulfilment cost.
// Scale headroom: how much ad spend per day the cash on hand can carry while sales money is still on its way.
export function weekly(model, today, { weeks = 8 } = {}) {
  const s = model.s;
  const raw = model.raw;
  const w = raw.whop || {};
  const eur = (v, cur, d) => (v == null ? 0 : model.fx.convert(v, cur, 'EUR', d) || 0);
  const first = weekStart(addDays(today, -7 * (weeks - 1)));
  const rows = [];
  for (let i = 0; i < weeks; i++) {
    const from = addDays(first, 7 * i);
    rows.push({ from, to: addDays(from, 6), salesIn: 0, salesGross: 0, payouts: 0, ads: 0, fulfil: 0, orders: 0 });
  }
  const at = (d) => rows.find((r) => d >= r.from && d <= r.to);
  const fromWhop = Array.isArray(w.payments);
  if (fromWhop) {
    for (const p of w.payments) {
      const r = at(p.date);
      if (!r) continue;
      r.salesIn += eur(p.net - (p.refunded || 0), p.currency, p.date);
      r.salesGross += eur(p.gross, p.currency, p.date);
    }
  }
  for (const o of model.orders) {
    if (o.cancelled) continue;
    const r = at(o.date);
    if (!r) continue;
    r.orders++;
    r.fulfil += o.econ.cogsSource === 'shipbee' || !(s.fulfilPerOrderEur > 0) ? o.econ.cogsEur : s.fulfilPerOrderEur;
    if (o.econ.cogsSource === 'shipbee') r.actual = (r.actual || 0) + 1;
    if (!fromWhop) { r.salesIn += o.econ.revenueEur - o.econ.feeEur; r.salesGross += o.econ.revenueEur; }
  }
  for (const a of raw.adInsights || []) { const r = at(a.date); if (r) r.ads += a.spend || 0; }
  for (const p of w.payouts || []) {
    const r = at(p.date);
    if (r) r.payouts += p.eur ?? eur(p.amount, p.currency, p.date);
  }
  let cum = 0;
  for (const r of rows) {
    r.net = r.salesIn - r.ads - r.fulfil;
    cum += r.net;
    r.cum = cum;
    r.partial = r.to > today;
  }

  // Headroom from the last 14 complete days
  const from14 = addDays(today, -14), to14 = addDays(today, -1);
  const inR = (d) => d >= from14 && d <= to14;
  const ads14 = sum((raw.adInsights || []).filter((a) => inR(a.date)), (a) => a.spend || 0);
  const ord14 = model.orders.filter((o) => !o.cancelled && inR(o.date));
  const fulfil14 = sum(ord14, (o) => (o.econ.cogsSource === 'shipbee' || !(s.fulfilPerOrderEur > 0) ? o.econ.cogsEur : s.fulfilPerOrderEur));
  const in14 = fromWhop ? sum(w.payments.filter((p) => inR(p.date)), (p) => eur(p.net - (p.refunded || 0), p.currency, p.date)) : sum(ord14, (o) => o.econ.revenueEur - o.econ.feeEur);
  const whopEur = eur(w.balance, w.currency || 'USD', today) + eur(w.pending, w.currency || 'USD', today);
  // Still to pay ShipBee: orders it has not charged yet (no actual ShipBee cost), minus the ShipBee top-up balance.
  const unfulfilled = model.orders.filter((o) => !o.cancelled && !o.fulfilledAt && o.econ.cogsSource !== 'shipbee');
  const sbBal = raw.shipbee ? eur(raw.shipbee.balance, raw.shipbee.balanceCurrency || 'USD', today) : 0;
  const payable = Math.max(0, sum(unfulfilled, (o) => (s.fulfilPerOrderEur > 0 ? s.fulfilPerOrderEur : o.econ.cogsEur)) - sbBal);
  const bank = +s.cashOnHandEur || 0;
  const lag = Math.max(1, +s.payoutLagDays || 7);
  const fulfilPerAd = ads14 > 0 ? fulfil14 / ads14 : 0; // ShipBee € per € of ad spend
  const returnPerAd = ads14 > 0 ? in14 / ads14 : null; // money back per € of ad spend (after Whop fees)
  // Spendable now: bank + Whop pending/balance (arrives within the lag) − what ShipBee is still owed.
  const spendable = bank + whopEur - payable;
  // Each € of ads also needs fulfilment cash before its own sales pay out, for `lag` days.
  const maxAdsPerDay = Math.max(0, spendable / (lag * (1 + fulfilPerAd)));
  const adsPerDay = ads14 / 14;
  return {
    rows, fromWhop, lag, bank, whopEur, payable, spendable, shipbeeLive: !!raw.shipbee, shipbeeBalanceEur: sbBal, fulfilPerAd, returnPerAd,
    adsPerDay, maxAdsPerDay, headroomPerDay: maxAdsPerDay - adsPerDay,
    profitable: returnPerAd != null ? returnPerAd > 1 + fulfilPerAd : null,
    daysOfCash: adsPerDay + fulfil14 / 14 - in14 / 14 > 0 ? spendable / (adsPerDay + fulfil14 / 14 - in14 / 14) : null,
  };
}
