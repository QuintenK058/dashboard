import test from 'node:test';
import assert from 'node:assert/strict';
import { mapVariant, normalizeOrder, loadLive, metaDailyRows } from '../js/live.js';
import { buildModel } from '../js/metrics.js';
import { DEFAULT_SETTINGS } from '../js/engine.js';
import { funnel, customers, owned, cash, ops, goals } from '../js/views.js';

// Shapes copied from real Shopify / Revio responses (2026-12-04), values made up.
export const node = (o = {}) => ({
  id: 'gid://shopify/Order/1', name: '#1013', createdAt: '2026-12-03T23:30:00Z', cancelledAt: null, displayFinancialStatus: 'PAID',
  customer: { id: 'gid://shopify/Customer/9', numberOfOrders: '1' },
  totalDiscountsSet: { shopMoney: { amount: '12.0', currencyCode: 'AUD' } }, totalShippingPriceSet: { shopMoney: { amount: '4.95' } }, discountCodes: ['WELCOME10'],
  customerJourneySummary: { lastVisit: { source: 'facebook', landingPage: 'https://woodwhisk.com/pages/ac2?fbclid=x', utmParameters: { source: 'facebook', medium: 'paid', campaign: 'c', content: 'a' } } },
  lineItems: { nodes: [{ title: 'Small Leaf Acacia Wood Utensil Set', quantity: 1, variant: { id: 'v', title: '7-Piece Set' }, originalUnitPriceSet: { shopMoney: { amount: '119.95' } } }] },
  refunds: [], fulfillments: [{ createdAt: '2026-12-04T09:00:00Z', displayStatus: 'IN_TRANSIT', deliveredAt: null, trackingInfo: [{ number: 'AP1', company: 'Australia Post', url: 'https://x' }] }],
  ...o,
});

test('variant mapping covers the live catalogue titles', () => {
  const cases = [
    ['Small Leaf Acacia Wood Utensil Set', '4-Piece Set', 'v-ut4'], ['Small Leaf Acacia Wood Utensil Set', '10-Piece Set', 'v-ut10'],
    ['Acacia Wood Bowl (14 cm)', '3 Bowls', 'v-b143'], ['Acacia Wood Salad Servers', '2 Sets', 'v-srv2'],
    ['Acacia Wood Salad Bowl (24 cm)', 'Bowl + Servers', 'v-bs'], ['Acacia Wood Salad Bowl (24 cm)', 'Bowl Only', 'v-bo'], ['Acacia Wood Salad Bowl (24 cm)', 'Servers Only', 'v-srv1'],
    ['Wooden Utensil Holder', 'Default Title', 'v-hld'], ['Copper Water Bottle – Plastic-Free', 'Default Title', 'v-cop'],
    ['Glass Food Storage Containers with Bamboo Lids (3 Sizes)', 'Default Title', 'v-gls'], ['Acacia Wood Cutting Board Set (3-Piece)', 'Default Title', 'v-cb3'],
    ['Stainless Steel Lunch Box – Plastic-Free', '1400 mL', 'v-lbl'], ['Stainless Steel Lunch Box – Plastic-Free', '850 mL', 'v-lbs'],
    ['North | Lightweight Puffer Vest', 'Pink / 3XL', null],
  ];
  for (const [p, v, want] of cases) assert.equal(mapVariant(p, v), want, p + ' / ' + v);
});

test('normalizeOrder: AUD acacia order, Sydney date, meta channel, advertorial landing', () => {
  const { order } = normalizeOrder(node(), 'Australia/Sydney');
  assert.equal(order.date, '2026-12-04');
  assert.equal(order.lines[0].variantId, 'v-ut7');
  assert.equal(order.channel, 'meta');
  assert.equal(order.landing, '/pages/ac2');
  assert.equal(order.shippingAud, 4.95);
  assert.equal(order.fulfilledAt, '2026-12-04');
});

test('normalizeOrder skips the old CAD apparel orders', () => {
  const r = normalizeOrder(node({ totalDiscountsSet: { shopMoney: { amount: '0', currencyCode: 'CAD' } } }), 'Australia/Sydney');
  assert.ok(r.skip);
});

const fakeMcp = (nodes) => ({
  async callTool(server, tool) {
    if (server === 'Shopify') return { payload: { data: { orders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } };
    if (tool === 'get_overview') return { payload: { days: 90, checkouts_started: 5, orders_paid: 0, by_day: [{ day: '2026-12-01', started: 2, paid: 0 }] } };
    if (tool === 'get_funnel') return { payload: {} };
    throw { code: 'not_in_manifest' };
  },
});

test('loadLive + every view work with zero orders (today’s real state)', async () => {
  const raw = await loadLive(fakeMcp([]), { tz: 'Australia/Sydney', since: '2026-11-26' });
  assert.equal(raw.orders.length, 0);
  assert.equal(raw.sources.find((s) => s.name === 'Shopify').status, 'ok');
  const model = buildModel(raw, DEFAULT_SETTINGS);
  const range = { from: '2026-11-26', to: raw.today };
  funnel(model, range); customers(model, raw.today); owned(model, range); cash(model, raw.today, range); ops(model, raw.today, range); goals(model, raw.today, {});
});

test('loadLive with one order, and a failing Shopify call is reported not thrown', async () => {
  const raw = await loadLive(fakeMcp([node()]), { tz: 'Australia/Sydney', since: '2026-11-26' });
  assert.equal(raw.orders.length, 1);
  const model = buildModel(raw, DEFAULT_SETTINGS);
  assert.ok(model.orders[0].econ.cogsEur > 0);
  const bad = await loadLive({ callTool: async () => { throw { code: 'needs_reauth', message: 'x' }; } }, { tz: 'UTC', since: '2026-11-26' });
  assert.equal(bad.sources.find((s) => s.name === 'Shopify').status, 'error');
});

test('metaDailyRows: daily spend from cumulative windows', () => {
  const c = (spend) => [{ id: '1', name: 'C', spend, cpm: 9, cpc: 0.09, revenue: 0, purchases: 0 }];
  const rows = metaDailyRows([
    { since: '2026-12-08', campaigns: c(0.18) },
    { since: '2026-12-07', campaigns: c(4.76) },
    { since: '2026-12-06', campaigns: c(6.12) },
    { since: '2026-12-05', campaigns: c(6.12) },
  ]);
  const byDate = Object.fromEntries(rows.map((r) => [r.date, +r.spend.toFixed(2)]));
  assert.deepEqual(byDate, { '2026-12-08': 0.18, '2026-12-07': 4.58, '2026-12-06': 1.36 });
  assert.equal(+rows.reduce((s, r) => s + r.spend, 0).toFixed(2), 6.12);
});
