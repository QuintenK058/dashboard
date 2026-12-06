import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  unitEconomics, cogsForQty, orderCogs, makeFx, paymentFeeEur, gstIncluded, feePct, DEFAULT_SETTINGS,
  SUPPLIER_PRICES, round2, localDate, rangeFor, prevRange, bucketKey, adVerdict, zone, productVerdict,
  parseAdName, fmt, addBusinessDays, businessDaysBetween,
} from '../js/engine.js';
import { buildModel, totals, computeMetrics } from '../js/metrics.js';

const AUDEUR = 0.602;
const USDEUR = 0.86;
const fees = DEFAULT_SETTINGS.fees;

/* ---------------- Acceptance test (from the brief) ---------------- */

test('acceptance: 7-piece set, Pure', () => {
  const price = 119.95 * AUDEUR;
  assert.equal(round2(price), 72.21);
  const u = unitEconomics({ priceEur: price, cogsEur: 19.28, mode: 'pure' });
  assert.equal(round2(u.beCpa), 52.93);
  assert.equal(round2(u.ber), 1.36);
  assert.equal(round2(u.scaleRoas), 1.88);
});

test('acceptance: 7-piece set, Real with Whop + 10% discount', () => {
  const price = 119.95 * AUDEUR;
  const u = unitEconomics({
    priceEur: price, cogsEur: 19.28, mode: 'real', discountPct: 0.1,
    feePctTotal: feePct(fees), feeFixedEur: fees.fixedUsd * USDEUR,
  });
  assert.equal(round2(u.revenue), 64.99);
  assert.equal(round2(u.fee), 3.64);
  assert.equal(round2(u.beCpa), 42.07);
  assert.equal(round2(u.ber), 1.54);
  assert.equal(round2(u.scaleRoas), 2.24);
});

test('Whop fee is 5.2% + US$0.30 (matches the account fee schedule)', () => {
  assert.equal(round2(feePct(fees) * 100), 5.2);
  const fx = makeFx({ '2026-12-01': { AUDEUR, USDEUR } });
  const f = paymentFeeEur(119.95 * 0.9, '2026-12-01', fx, fees);
  assert.equal(round2(f), 3.64);
  // actual fee from Whop wins
  assert.equal(round2(paymentFeeEur(100, '2026-12-01', fx, fees, 5)), round2(5 * USDEUR));
});

test('GST registered: 1/11 out of revenue, BER rises', () => {
  const base = { priceEur: 72.21, cogsEur: 19.28, mode: 'real', feePctTotal: 0.052, feeFixedEur: 0.258 };
  const off = unitEconomics(base);
  const on = unitEconomics({ ...base, gstRegistered: true });
  assert.equal(round2(on.gst), round2(72.21 / 11));
  assert.ok(on.ber > off.ber);
  assert.equal(gstIncluded(110, false), 0);
  assert.equal(gstIncluded(110, true), 10);
});

/* ---------------- COGS quantity pricing ---------------- */

test('COGS: every table cell is returned as-is for 1–4 pcs', () => {
  for (const row of SUPPLIER_PRICES) {
    if (row.prices[0] == null) continue;
    for (let q = 1; q <= 4; q++) assert.equal(cogsForQty(row.prices, q), row.prices[q - 1]);
  }
});

test('COGS: above 4 pcs extrapolates with the 3→4 increment', () => {
  const srv = SUPPLIER_PRICES.find((r) => r.key === 'SRV').prices; // 19.12 -> 26.51 (+7.39)
  assert.equal(round2(cogsForQty(srv, 5)), 33.9);
  assert.equal(round2(cogsForQty(srv, 6)), 41.29);
  assert.equal(cogsForQty(srv, 0), 0);
});

test('COGS: quantity is summed per item across lines (Servers · 3 sets + 1 set = SRV × 4)', () => {
  const c = orderCogs([{ variantId: 'v-srv3', qty: 1 }, { variantId: 'v-srv1', qty: 1 }], '2026-12-01');
  assert.equal(c.byKey.SRV.pieces, 4);
  assert.equal(c.total, 26.51);
});

test('COGS: free holder added per 7/10-piece set', () => {
  const c = orderCogs([{ variantId: 'v-ut7', qty: 1 }, { variantId: 'v-ut10', qty: 2 }], '2026-12-01', { holderCostEur: 4 });
  assert.equal(round2(c.total), round2(19.28 + 46.5 + 3 * 4));
  const zero = orderCogs([{ variantId: 'v-ut7', qty: 1 }], '2026-12-01');
  assert.equal(zero.total, 19.28);
});

test('COGS: effective-dated price history (old orders keep old cost)', () => {
  const table = [
    { key: 'UT4', from: '2026-01-01', prices: [11.58, 19.75, 30.37, 39.06] },
    { key: 'UT4', from: '2026-11-01', prices: [12.5, 21, 32, 41] },
  ];
  assert.equal(orderCogs([{ variantId: 'v-ut4', qty: 1 }], '2026-10-31', { table }).total, 11.58);
  assert.equal(orderCogs([{ variantId: 'v-ut4', qty: 1 }], '2026-11-01', { table }).total, 12.5);
});

test('COGS: unknown holder price falls back to the holder-cost setting', () => {
  assert.equal(orderCogs([{ variantId: 'v-hld', qty: 2 }], '2026-12-01', { holderCostEur: 0 }).total, 0);
  assert.equal(orderCogs([{ variantId: 'v-hld', qty: 2 }], '2026-12-01', { holderCostEur: 5 }).total, 10);
});

/* ---------------- FX ---------------- */

test('FX: rate of the day, manual override, fallback to last known', () => {
  const fx = makeFx({ '2026-12-01': { AUDEUR: 0.6, USDEUR: 0.86 }, '2026-12-03': { AUDEUR: 0.61, USDEUR: 0.85 } }, { '2026-12-03': { AUDEUR: 0.62 } });
  assert.equal(fx.audEur('2026-12-01'), 0.6);
  assert.equal(fx.audEur('2026-12-02'), 0.6); // weekend / missing -> last known
  assert.equal(fx.info('AUDEUR', '2026-12-02').source, 'fallback');
  assert.equal(fx.audEur('2026-12-03'), 0.62); // override
  assert.equal(fx.usdEur('2026-12-03'), 0.85);
  assert.equal(round2(fx.convert(100, 'AUD', 'EUR', '2026-12-01')), 60);
  assert.equal(round2(fx.convert(60, 'EUR', 'AUD', '2026-12-01')), 100);
});

/* ---------------- Periods & time zones ---------------- */

test('Timezone: an order at 14:30 UTC on 4 Dec is 5 Dec in Sydney (DST, UTC+11)', () => {
  assert.equal(localDate('2026-12-04T14:30:00Z', 'Australia/Sydney'), '2026-12-05');
  assert.equal(localDate('2026-12-04T12:59:00Z', 'Australia/Sydney'), '2026-12-04');
  assert.equal(localDate('2026-06-04T14:30:00Z', 'Australia/Sydney'), '2026-06-05'); // UTC+10 in winter
  assert.equal(localDate('2026-06-04T13:59:00Z', 'Australia/Sydney'), '2026-06-04');
});

test('Ranges, previous period and buckets', () => {
  assert.deepEqual(rangeFor('last7', '2026-12-04'), { from: '2026-11-28', to: '2026-12-04' });
  assert.deepEqual(rangeFor('mtd', '2026-12-04'), { from: '2026-12-01', to: '2026-12-04' });
  assert.deepEqual(rangeFor('lastmonth', '2026-12-04'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(prevRange({ from: '2026-11-28', to: '2026-12-04' }), { from: '2026-11-21', to: '2026-11-27' });
  assert.equal(bucketKey('2026-12-04', 'week'), '2026-11-30'); // Friday -> Monday
  assert.equal(bucketKey('2026-12-04', 'month'), '2026-12');
  assert.equal(addBusinessDays('2026-12-04', 2), '2026-12-08');
  assert.equal(businessDaysBetween('2026-12-04', '2026-12-11'), 5);
});

/* ---------------- Decision rules ---------------- */

test('Ad verdicts: KILL / WAIT / OPTIMIZE / SCALE', () => {
  const b = { beCpa: 42.07, ber: 1.54, scaleRoas: 2.24 };
  assert.equal(adVerdict({ ...b, spend: 90, purchases: 0 }).verdict, 'KILL'); // ≥ 2× with 0 purchases
  assert.equal(adVerdict({ ...b, spend: 80, purchases: 0 }).verdict, 'WAIT');
  assert.equal(adVerdict({ ...b, spend: 100, purchases: 1, roas: 1.0 }).verdict, 'WAIT');
  assert.equal(adVerdict({ ...b, spend: 130, purchases: 2, roas: 1.4 }).verdict, 'KILL');
  assert.equal(adVerdict({ ...b, spend: 130, purchases: 3, roas: 1.9 }).verdict, 'OPTIMIZE');
  assert.equal(adVerdict({ ...b, spend: 130, purchases: 5, roas: 2.5 }).verdict, 'SCALE');
  assert.equal(zone(1.4, 1.54, 2.24), 'LOSING');
  assert.equal(zone(2.4, 1.54, 2.24), 'SCALE');
});

test('Product verdicts and ad name parsing', () => {
  assert.equal(productVerdict({ grossMarginPct: 0.35, beCpa: 50 }), 'DON’T ADVERTISE');
  assert.equal(productVerdict({ grossMarginPct: 0.6, beCpa: 10 }), 'UPSELL ONLY');
  assert.equal(productVerdict({ grossMarginPct: 0.7, beCpa: 42 }), 'GO');
  assert.deepEqual(parseAdName('UT7_NONTOXIC_PROBLEM_UGC_v2'), { product: 'UT7', angle: 'NONTOXIC', hook: 'PROBLEM', format: 'UGC', version: 'v2' });
  assert.equal(parseAdName('Ad 12 copy'), null);
});

/* ---------------- Formatting ---------------- */

test('Formatting: €1,234.56 / €1.234,56, negatives in parentheses, zero as –', () => {
  assert.equal(fmt(1234.56, 'money'), '€1,234.56');
  assert.equal(fmt(1234.56, 'money', { style: 'eu' }), '€1.234,56');
  assert.equal(fmt(-50, 'money'), '(€50.00)');
  assert.equal(fmt(0, 'money'), '–');
  assert.equal(fmt(null, 'x'), '–');
  assert.equal(fmt(1.544, 'x'), '1.54x');
  assert.equal(fmt(12.5, 'money', { currency: 'AUD' }), 'A$12.50');
});

/* ---------------- Aggregation end-to-end ---------------- */

test('Model: one WELCOME10 7-piece order reproduces the acceptance numbers', () => {
  const raw = {
    fx: { '2026-12-01': { AUDEUR, USDEUR } },
    orders: [{ id: '1', name: '#1001', date: '2026-12-01', newCustomer: true, lines: [{ variantId: 'v-ut7', qty: 1, unitPrice: 119.95 }], discountAud: 11.995, shippingAud: 0, refunds: [] }],
    adInsights: [{ date: '2026-12-01', adId: 'a', adsetId: 's', spend: 30, purchases: 1, purchaseValue: 64.99, impressions: 1000, clicks: 20, lpv: 15, atc: 3, ic: 2 }],
  };
  const model = buildModel(raw, { fixedCosts: [] });
  const t = totals(model, { from: '2026-12-01', to: '2026-12-01' });
  const m = computeMetrics(t, model.s, 'real');
  assert.equal(round2(m.netSales), 64.99);
  assert.equal(round2(m.fees), 3.64);
  assert.equal(round2(m.beCpa), 42.07);
  assert.equal(round2(m.ber), 1.54);
  assert.equal(round2(m.scaleRoas), 2.24);
  assert.equal(round2(m.cm2), round2(42.07 - 30));
  const p = computeMetrics(t, model.s, 'pure');
  assert.equal(round2(p.ber), 1.36);
  assert.equal(round2(p.scaleRoas), 1.88);
  // AUD view
  const ta = totals(model, { from: '2026-12-01', to: '2026-12-01' }, 'AUD');
  assert.equal(round2(computeMetrics(ta, model.s).netSales), round2(119.95 * 0.9));
});

/* ---------------- Products & ads views ---------------- */
import { unitTable, multiUnitTable, adTree } from '../js/metrics.js';

test('unitTable reproduces the acceptance numbers for the 7-piece variant (at the original A$119.95)', () => {
  const rows = unitTable({ audEur: AUDEUR, usdEur: USDEUR, gstRegistered: false, discountPct: 0.1, feePctTotal: 0.052, fixedUsd: 0.3, holderCostEur: 0, targetMargin: 0.2, prices: { 'v-ut7': 119.95 }, date: '2026-12-01' });
  const ut7 = rows.find((r) => r.id === 'v-ut7');
  assert.equal(round2(ut7.pure.ber), 1.36);
  assert.equal(round2(ut7.real.beCpa), 42.07);
  assert.equal(round2(ut7.real.ber), 1.54);
  assert.equal(round2(ut7.real.scaleRoas), 2.24);
  assert.equal(ut7.verdict, 'GO');
});

test('multiUnitTable: 2nd unit adds price minus the supplier step', () => {
  const p = { audEur: AUDEUR, usdEur: USDEUR, gstRegistered: false, discountPct: 0, feePctTotal: 0, fixedUsd: 0, holderCostEur: 0, prices: {}, date: '2026-12-01' };
  const srv = multiUnitTable(p).find((m) => m.key === 'SRV');
  // 2 sets A$59.95 vs 1 set A$32.95 -> +A$27.00 revenue; COGS 13.87 - 8.40 = +5.47
  assert.equal(round2(srv.tiers[1].addRev), round2(27 * AUDEUR));
  assert.equal(round2(srv.tiers[1].addCogs), 5.47);
  assert.ok(srv.tiers[1].bundle);
});

test('adTree judges an ad against its own product break-even', () => {
  const raw = {
    fx: { '2026-12-01': { AUDEUR, USDEUR } },
    orders: [{ id: '1', name: '#1', date: '2026-12-01', lines: [{ variantId: 'v-ut7', qty: 1, unitPrice: 119.95 }], discountAud: 0, refunds: [] }],
    adInsights: [{ date: '2026-12-01', campaignId: 'c', campaign: 'C', adsetId: 's', adset: 'S', adId: 'a', ad: 'SRV_X_Y_STATIC_v1', spend: 40, purchases: 0, purchaseValue: 0, impressions: 1000, clicks: 10, lpv: 5, atc: 1, ic: 0 }],
  };
  const model = buildModel(raw, { fixedCosts: [] });
  const t = adTree(model, { from: '2026-12-01', to: '2026-12-01' }, 'real');
  const ad = t.ads[0];
  assert.equal(ad.beSource, 'SRV'); // servers BE CPA ~€11 -> €40 spent with 0 purchases is a kill
  assert.equal(ad.verdict, 'KILL');
});
