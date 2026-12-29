import test from 'node:test';
import assert from 'node:assert/strict';
import { mapVariant, normalizeOrder, loadLive, metaDailyRows, normalizePayment, normalizePayout, obj, loadWhop, shipbeeKey, shipbeeZones, loadShipbee } from '../js/live.js';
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

test('obj: parses JSON with a trailing text note', () => {
  assert.deepEqual(obj('{"data":[1]}67 fields omitted (a, b). Pass verbose: true'), { data: [1] });
  assert.deepEqual(obj({ a: 1 }), { a: 1 });
});

test('Whop payment and payout normalisation (real shapes)', () => {
  const p = normalizePayment({ status: 'paid', currency: 'aud', total: { currency: 'aud', amount: '349.90' }, amount_after_fees: { currency: 'aud', amount: '335.29' }, refunded_amount: { amount: '0.00' }, paid_at: '2026-12-27T22:06:10.600Z' }, 'Australia/Sydney');
  assert.deepEqual({ date: p.date, gross: p.gross, net: p.net, currency: p.currency }, { date: '2026-12-28', gross: 349.9, net: 335.29, currency: 'AUD' });
  assert.equal(normalizePayment({ status: 'open', total: { amount: '29.95' } }, 'Australia/Sydney'), null);
  const o = normalizePayout({ amount: '82.42', currency: 'cad', destination_currency: 'eur', destination_amount: '52.42', status: 'processing', status_detail: 'in_transit', created_at: '2026-12-26T11:43:35+02:00', payout_method: { nickname: 'Revolut' } }, 'Australia/Sydney', 'X');
  assert.deepEqual({ date: o.date, amount: o.amount, currency: o.currency, eur: o.eur, status: o.status }, { date: '2026-12-26', amount: 82.42, currency: 'CAD', eur: 52.42, status: 'in transit' });
});

test('loadWhop: payments, AUD ledger and payouts from both accounts', async () => {
  const calls = [];
  const mcp = { callTool: async (server, tool, input) => {
    calls.push([server, tool, input.name || '']);
    if (tool === 'list_payments') return { payload: JSON.stringify({ data: [{ status: 'paid', total: { currency: 'aud', amount: '100' }, amount_after_fees: { amount: '95' }, paid_at: '2026-12-27T01:00:00Z' }], page_info: { has_next_page: false } }) + '12 fields omitted' };
    if (input.name === 'get_ledger_account') return { payload: { balances: [{ currency: 'aud', balance: 0, pending_balance: 560.45, reserve_balance: 0 }], payments_approval_status: 'pending', payout_account_details: { latest_verification: { status: 'approved' } } } };
    if (input.name === 'list_payouts') return { payload: { data: input.arguments.account_id === 'biz_nQpbhZge6oZRY1' ? [{ amount: '12.08', currency: 'eur', destination_currency: 'eur', destination_amount: '11.08', created_at: '2026-12-28T14:36:04+02:00', status: 'processing' }] : [] } };
    throw { code: 'not_in_manifest' };
  } };
  const w = await loadWhop(mcp, { tz: 'Australia/Sydney', since: '2026-11-26' });
  assert.equal(w.currency, 'AUD');
  assert.equal(w.pending, 560.45);
  assert.equal(w.payments.length, 1);
  assert.equal(w.payouts.length, 1);
  assert.equal(w.payouts[0].eur, 11.08);
  assert.deepEqual(w.requiredActions, ['Payments approval: pending']);
  assert.ok(calls.every(([s]) => s === 'Whop'));
});

test('ShipBee: titles map to supplier keys, zones parse (real 区 suffixes)', () => {
  assert.equal(shipbeeKey('Small Leaf Acacia Wood Utensil Set', '10-Piece Set'), 'UT10');
  assert.equal(shipbeeKey('Small Leaf Acacia Wood Utensil Set - 7-Piece Set', '7-Piece Set'), 'UT7');
  assert.equal(shipbeeKey('Wooden Utensil Holder', null), 'HLD');
  assert.equal(shipbeeKey('Acacia Wood Salad Bowl (24 cm)', 'Bowl + Servers'), 'BS');
  assert.equal(shipbeeKey('Acacia Wood Salad Servers', '1 Set'), 'SRV');
  assert.equal(shipbeeKey('Stainless Steel Lunch Box – Plastic-Free', '1400 mL'), 'LBL');
  assert.equal(shipbeeKey('Arabella | Crew-Neck Jumper', 'Teal Blue / XL'), null);
  const z = shipbeeZones({ CA: { eur: { 1: 1 } }, 'AU1区': { eur: { 1: 23.19, 2: 45.73, 3: 64.78, 4: 85.54 } }, 'AU2区': { eur: { 1: 26.89, 2: 51.63, 3: 73.43, 4: 97.78 } } });
  assert.deepEqual(z, { AU1: [23.19, 45.73, 64.78, 85.54], AU2: [26.89, 51.63, 73.43, 97.78] });
});

test('loadShipbee: WoodWhisk orders only, zones from products, balance', async () => {
  const mcp = { callTool: async (server, tool, input) => {
    assert.equal(server, 'Shipbee');
    if (tool === 'shipbee_list_orders') return { payload: { orders: [
      { order_number: '1015', created_at: '2026-12-27T22:21:00+00:00', store_display_name: 'WoodWhisk', fulfillment_amount: 60.24, fulfillment_currency: 'EUR', status: 'logistics-transit', items: [{ name: 'Wooden Utensil Holder', quantity: 1 }] },
      { order_number: '2001', created_at: '2026-12-27T10:00:00+00:00', store_display_name: 'Alira Boutique', fulfillment_amount: 9, fulfillment_currency: 'EUR' }], has_more: false } };
    if (tool === 'shipbee_list_products') return { payload: { products: input.search === 'Acacia' ? [{ title: 'Small Leaf Acacia Wood Utensil Set', store: { display_name: 'WoodWhisk' }, variants: [{ title: '10-Piece Set', countries_price: { 'AU2区': { eur: { 1: 26.89, 2: 51.63, 3: 73.43, 4: 97.78 } } } }] }] : [] } };
    if (tool === 'shipbee_account_overview') return { payload: { balance: 3.44 } };
    throw { code: 'not_in_manifest' };
  } };
  const sb = await loadShipbee(mcp, { tz: 'Australia/Sydney', since: '2026-11-26', today: '2026-12-29' });
  assert.equal(sb.orders.length, 1);
  assert.deepEqual({ n: sb.orders[0].number, d: sb.orders[0].date, c: sb.orders[0].costEur }, { n: '1015', d: '2026-12-28', c: 60.24 });
  assert.deepEqual(sb.zones.UT10.AU2, [26.89, 51.63, 73.43, 97.78]);
  assert.equal(sb.balance, 3.44);
});

test('Gmail: threads normalise, kinds, entity decoding', async () => {
  const { normalizeThread, loadInbox } = await import('../js/live.js');
  const t = normalizeThread({ id: 'a', messageCount: 2, viewUrl: 'https://mail.google.com/x', messages: [{ sender: 'jane@example.com', addressDisplayNames: [{ emailAddress: 'jane@example.com', displayName: 'Jane' }], subject: 'Where&#39;s my order?', snippet: 'Hi ͏ ͏ there', date: '2026-12-28T10:00:00Z', labelIds: ['UNREAD'] }] });
  assert.deepEqual({ k: t.kind, s: t.subject, n: t.fromName, u: t.unread, sn: t.snippet }, { k: 'customer', s: "Where's my order?", n: 'Jane', u: true, sn: 'Hi there' });
  const mcp = { callTool: async (server, tool, input) => { assert.equal(server, 'Gmail'); assert.equal(tool, 'search_threads'); assert.match(input.query, /info@woodwhisk\.com/); return { payload: { threads: [{ id: 'o', messages: [{ sender: 'info@woodwhisk.com', subject: '[WoodWhisk] Order #1015 placed by A', date: '2026-12-27T22:21:02Z' }] }, { id: 'w', messages: [{ sender: 'no-reply@businesses.whop.com', subject: 'x', date: '2026-12-28T14:13:59Z' }] }] } }; } };
  const r = await loadInbox(mcp);
  assert.deepEqual(r.map((x) => [x.id, x.kind]), [['w', 'system'], ['o', 'order']]);
});

test('inboxStats: waiting > 24 h counts customer threads only', async () => {
  const { inboxStats } = await import('../js/pages/inbox.js');
  const now = Date.parse('2026-12-29T12:00:00Z');
  const s = inboxStats([{ kind: 'customer', from: 'a@x.com', date: '2026-12-27T12:00:00Z', unread: true }, { kind: 'customer', from: 'b@x.com', date: '2026-12-29T10:00:00Z' }, { kind: 'order', from: 'info@woodwhisk.com', date: '2026-12-20T00:00:00Z' }], now);
  assert.deepEqual(s, { customer: 2, unread: 1, waiting24: 1, orders: 1, system: 0 });
});
