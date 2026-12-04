import test from 'node:test';
import assert from 'node:assert/strict';
import { buildModel } from '../js/metrics.js';
import { DEFAULT_SETTINGS, SUPPLIER_PRICES } from '../js/engine.js';
import { demoData } from '../js/demo.js';
import { funnel, customers, owned, cash, ops, goals, whatIf } from '../js/views.js';
import { storedFrom } from '../js/pages/settings.js';

const raw = demoData('Australia/Sydney', new Date('2026-12-04T03:00:00Z'));
const model = buildModel(raw, { ...DEFAULT_SETTINGS, fixedCosts: raw.fixedCosts });
const today = raw.today;
const range = { from: '2026-11-01', to: '2026-11-30' };

test('funnel steps are monotonic and orders match the model', () => {
  const f = funnel(model, range);
  const v = f.steps.map((s) => s.value);
  for (let i = 1; i < v.length; i++) assert.ok(v[i] <= v[i - 1], 'step ' + i);
  assert.equal(f.all.orders, model.orders.filter((o) => o.date >= range.from && o.date <= range.to).length);
  assert.equal(f.byDevice.reduce((a, r) => a + r.sessions, 0), f.all.sessions);
});

test('customers: cohort sizes sum to customer count, repeat rates in [0,1]', () => {
  const c = customers(model, today);
  assert.equal(c.cohorts.reduce((a, x) => a + x.customers, 0), c.count);
  for (const r of c.repeat) assert.ok(r.rate == null || (r.rate >= 0 && r.rate <= 1));
  for (const x of c.cohorts) for (let i = 1; i < x.revCum.length; i++) assert.ok(x.revCum[i] >= x.revCum[i - 1] - 1e-9);
});

test('owned: take rate and owned share are fractions', () => {
  const o = owned(model, range);
  assert.ok(o.takeRate >= 0 && o.takeRate <= 1);
  assert.ok(o.ownedShare >= 0 && o.ownedShare <= 1);
  assert.equal(o.flows.length, 5);
});

test('cash: forecast is 30 days and starts from balance + pending − payable', () => {
  const c = cash(model, today, range);
  assert.equal(c.forecast.length, 30);
  const step = c.perDay.inflow - c.perDay.supplier - c.perDay.ads - c.perDay.fixed;
  assert.ok(Math.abs(c.forecast[0].balance - (c.start + step)) < 1e-6);
});

test('ops: delayed parcels are beyond the delivery promise', () => {
  const o = ops(model, today, range);
  for (const d of o.delayed) assert.ok(d.bd > model.s.alerts.deliveryBusinessDays);
  assert.ok(o.withinPct == null || (o.withinPct >= 0 && o.withinPct <= 1));
});

test('goals: projection ≥ month-to-date for additive goals', () => {
  const g = goals(model, today, raw.targets);
  const ns = g.rows.find((r) => r.id === 'orders');
  assert.ok(ns.projected >= ns.actual);
  assert.equal(ns.target, 480);
});

test('whatIf arithmetic', () => {
  const w = whatIf({ cpa: 30, aov: 100, ordersPerDay: 10, cmPct: 0.5, fixedPerMonth: 600 });
  assert.equal(w.profitPerOrder, 20);
  assert.equal(w.monthly, 20 * 10 * 30 - 600);
  assert.equal(w.beOrders, 1);
  assert.equal(w.ber, 2);
});

test('effective-dated COGS row added in settings changes later orders only', () => {
  const extra = [{ key: 'UT7', from: '2026-11-15', prices: [25, 50, 75, 100] }];
  const m2 = buildModel(raw, { ...DEFAULT_SETTINGS, fixedCosts: raw.fixedCosts, supplierPrices: [...SUPPLIER_PRICES, ...extra] });
  const before = model.orders.find((o) => o.date < '2026-11-15' && o.lines.length === 1 && o.lines[0].variantId === 'v-ut7' && o.lines[0].qty === 1 && !o.cancelled);
  const after = model.orders.find((o) => o.date >= '2026-11-15' && o.lines.length === 1 && o.lines[0].variantId === 'v-ut7' && o.lines[0].qty === 1 && !o.cancelled);
  if (before) assert.equal(m2.orders.find((o) => o.id === before.id).econ.cogsEur, before.econ.cogsEur);
  if (after) assert.equal(m2.orders.find((o) => o.id === after.id).econ.cogsEur, 25);
});

test('settings doc round-trips through JSON', () => {
  const d = storedFrom({ ...DEFAULT_SETTINGS, supplierExtra: [], fixedCosts: [], targets: {}, fxOverrides: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(d)).rules.targetMargin, 0.2);
});
