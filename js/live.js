// Live data through the viewer's Claude connectors (no keys in the page).
// Shopify = orders (source of truth), Revio = checkout funnel, Meta (ads launcher connector) = ad spend. Shapes below were checked
// against real responses on 2026-12-04; Whop, Klaviyo and Google Drive on 2026-12-29.
import { CATALOG, localDate, addDays } from './engine.js';

export const SHOPIFY = 'Shopify';
export const REVIO = 'Revio';
export const REVIO_STORE = 'qk-handelsonderneming';
export const META = 'Meta-ads-launcher MCP';
export const WHOP = 'Whop';
export const KLAVIYO = 'Klaviyo';
export const DRIVE = 'Google Drive';
export const WHOP_STORE = 'biz_EIFPfY6SCmtFSr'; // WoodWhisk (AUD checkout)
export const WHOP_ACCOUNTS = [['biz_EIFPfY6SCmtFSr', 'WoodWhisk'], ['biz_nQpbhZge6oZRY1', 'WoodWhisk (old CAD/EUR)']];
export const SHIPBEE = 'Shipbee';
export const SHIPBEE_STORE = 'WoodWhisk';
export const GMAIL = 'Gmail';
export const SHOP_EMAIL = 'info@woodwhisk.com';
// WoodWhisk mail inside the connected (personal) Gmail: forwarded mail labelled WoodWhisk, or anything to/from info@.
export const INBOX_Q = '(label:WoodWhisk OR to:info@woodwhisk.com OR deliveredto:info@woodwhisk.com OR from:info@woodwhisk.com) newer_than:30d -in:sent';
export const DRIVE_FOLDER = '1JMDECE2yfFsdaTBtxX21TQcaCrUs5poD'; // My Drive › WoodWhisk

const ORDERS_Q = `query($first:Int,$after:String,$q:String){ orders(first:$first, after:$after, sortKey:CREATED_AT, query:$q){
  pageInfo{hasNextPage endCursor}
  nodes{ id name createdAt cancelledAt displayFinancialStatus customer{ id numberOfOrders }
    totalDiscountsSet{shopMoney{amount currencyCode}} totalShippingPriceSet{shopMoney{amount}} discountCodes
    customerJourneySummary{ lastVisit{ source landingPage utmParameters{source medium campaign content} } }
    lineItems(first:30){nodes{ title quantity variant{id title} originalUnitPriceSet{shopMoney{amount}} }}
    refunds{ createdAt totalRefundedSet{shopMoney{amount}} note }
    fulfillments{ createdAt displayStatus deliveredAt trackingInfo{number company url} }
  } } }`;

// Shopify product + variant title -> catalogue variant (supplier key × pieces).
export function mapVariant(productTitle = '', variantTitle = '') {
  const p = productTitle.toLowerCase();
  const v = variantTitle.toLowerCase();
  const n = Number((v.match(/(\d+)/) || [])[1]);
  const id = (() => {
    if (p.includes('utensil set')) return v.includes('10') ? 'v-ut10' : v.includes('7') ? 'v-ut7' : v.includes('4') ? 'v-ut4' : null;
    if (p.includes('utensil holder')) return 'v-hld';
    if (p.includes('salad bowl')) return v.includes('servers only') ? 'v-srv1' : v.includes('bowl only') ? 'v-bo' : 'v-bs';
    if (p.includes('salad servers')) return n >= 1 && n <= 4 ? 'v-srv' + n : null;
    if (p.includes('bowl (14')) return n >= 1 && n <= 4 ? 'v-b14' + n : null;
    if (p.includes('cutting board')) return 'v-cb3';
    if (p.includes('glass food')) return 'v-gls';
    if (p.includes('lunch box')) return v.includes('1400') ? 'v-lbl' : v.includes('850') ? 'v-lbs' : null;
    if (p.includes('copper')) return 'v-cop';
    return null;
  })();
  return id && CATALOG.find((c) => c.id === id) ? id : null;
}

const num = (x) => (x == null ? 0 : Number(x) || 0);

function channelOf(o) {
  const lv = o.customerJourneySummary?.lastVisit;
  const s = `${lv?.utmParameters?.source || ''} ${lv?.utmParameters?.medium || ''} ${lv?.source || ''}`.toLowerCase();
  if (/facebook|instagram|meta|\bfb\b|\big\b/.test(s)) return 'meta';
  if (/klaviyo|email/.test(s)) return 'email';
  if (/sms|zobi/.test(s)) return 'sms';
  return 'organic';
}

function landingOf(o) {
  const u = o.customerJourneySummary?.lastVisit?.landingPage;
  if (!u) return '/';
  try {
    const p = new URL(u).pathname;
    const m = p.match(/^\/pages\/(ac\d)/);
    if (m) return '/pages/' + m[1];
    return p.startsWith('/products') ? '/products' : '/';
  } catch {
    return '/';
  }
}

// One Shopify order node -> the engine's order shape. Returns {order} or {skip: reason}.
export function normalizeOrder(n, tz, shopCurrency = 'AUD') {
  const cur = n.totalDiscountsSet?.shopMoney?.currencyCode || shopCurrency;
  if (cur !== 'AUD') return { skip: 'currency ' + cur };
  const lines = [];
  const unmapped = [];
  for (const li of n.lineItems?.nodes || []) {
    const vid = mapVariant(li.title, li.variant?.title);
    const unit = num(li.originalUnitPriceSet?.shopMoney?.amount);
    if (!vid) unmapped.push(li.title + (li.variant?.title ? ' / ' + li.variant.title : ''));
    lines.push({ variantId: vid || 'unmapped', qty: li.quantity, unitPrice: unit, title: li.title + (li.variant?.title && li.variant.title !== 'Default Title' ? ' – ' + li.variant.title : '') });
  }
  if (!lines.length || unmapped.length === lines.length) return { skip: 'no WoodWhisk products', unmapped };
  const f = (n.fulfillments || [])[0];
  const tr = f?.trackingInfo?.[0];
  const order = {
    id: n.id, name: n.name, createdAt: n.createdAt, date: localDate(n.createdAt, tz),
    customerId: n.customer?.id || null, customer: 'Customer ' + String(n.customer?.id || '').slice(-4),
    newCustomer: num(n.customer?.numberOfOrders) <= 1,
    lines, discountAud: num(n.totalDiscountsSet?.shopMoney?.amount), discountCode: (n.discountCodes || [])[0] || '',
    shippingAud: num(n.totalShippingPriceSet?.shopMoney?.amount),
    cancelled: !!n.cancelledAt,
    refunds: (n.refunds || []).map((r) => ({ date: localDate(r.createdAt, tz), amountAud: num(r.totalRefundedSet?.shopMoney?.amount), reason: r.note || '' })).filter((r) => r.amountAud > 0),
    disputes: [],
    device: 'unknown', landing: landingOf(n), channel: channelOf(n),
    fulfilledAt: f ? localDate(f.createdAt, tz) : null,
    deliveredAt: f?.deliveredAt ? localDate(f.deliveredAt, tz) : null,
    tracking: tr ? { number: tr.number, carrier: tr.company, url: tr.url } : null,
  };
  if (order.tracking && f?.displayStatus && /FAILURE|ATTEMPTED|NOT_DELIVERED/.test(f.displayStatus)) order.tracking.exception = f.displayStatus.toLowerCase().replace(/_/g, ' ');
  return { order, unmapped };
}

// Meta: the connector only returns totals for "the last N days" (ending on the ad account's today),
// so day d = totals(window starting d) − totals(window starting d+1). Checked against real responses 2026-12-07.
const METRIC_KEYS = ['spend', 'revenue', 'purchases', 'add_to_cart', 'checkouts'];
function derived(x) {
  const spend = num(x?.spend);
  const impressions = x?.cpm ? (spend / x.cpm) * 1000 : 0;
  const clicks = x?.cpc ? spend / x.cpc : x?.ctr ? (impressions * x.ctr) / 100 : 0;
  return { spend, purchaseValue: num(x?.revenue), purchases: num(x?.purchases), atc: num(x?.add_to_cart), ic: num(x?.checkouts), impressions, clicks };
}
export function metaDailyRows(windows) {
  // windows: [{since, campaigns:[...]}] for N = 1..k, any order
  const byStart = [...windows].sort((a, b) => (a.since < b.since ? 1 : -1)); // newest start first
  const rows = [];
  let prev = new Map();
  for (const w of byStart) {
    const cur = new Map((w.campaigns || []).map((c) => [c.id, { c, v: derived(c) }]));
    for (const [id, { c, v }] of cur) {
      const pv = prev.get(id)?.v || {};
      const d = Object.fromEntries(Object.keys(v).map((k) => [k, Math.max(0, v[k] - (pv[k] || 0))]));
      if (d.spend > 0.004 || d.purchases > 0) {
        rows.push({ date: w.since, campaignId: id, campaign: c.name, adsetId: id, adset: c.name, adId: id, ad: c.name, ...d, impressions: Math.round(d.impressions), clicks: Math.round(d.clicks), reach: 0, lpv: 0, v3s: 0, thru: 0 });
      }
    }
    prev = cur;
  }
  return rows;
}

// Some connectors append a text note after the JSON; take the JSON part.
export function obj(payload) {
  if (payload == null || typeof payload === 'object') return payload;
  const t = String(payload);
  try { return JSON.parse(t); } catch {}
  const end = t.lastIndexOf('}');
  for (let i = end; i > 0; i = t.lastIndexOf('}', i - 1)) {
    try { return JSON.parse(t.slice(0, i + 1)); } catch {}
  }
  return null;
}
const amt = (m) => (m == null ? 0 : typeof m === 'object' ? +m.amount || 0 : +m || 0);
const uuid = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : '7c1e2a90-4b3d-4f8e-9a11-' + Date.now().toString(16).padStart(12, '0').slice(-12));

// Whop payment -> {date, gross, net, refunded, currency}
export function normalizePayment(p, tz) {
  if (p.status !== 'paid') return null;
  return {
    date: localDate(p.paid_at || p.created_at, tz), id: p.id, currency: (p.total?.currency || p.currency || 'aud').toUpperCase(),
    gross: amt(p.total), net: p.amount_after_fees ? amt(p.amount_after_fees) : amt(p.total), refunded: amt(p.refunded_amount),
  };
}
// Whop payout -> {date, amount, currency, eur, status, method, account}
export function normalizePayout(p, tz, account) {
  const dest = (p.destination_currency || '').toUpperCase();
  return {
    date: localDate(p.created_at, tz), id: p.id, amount: +p.amount || 0, currency: (p.currency || '').toUpperCase(),
    eur: dest === 'EUR' ? +p.destination_amount || null : null, fee: +p.fee_amount || 0,
    status: (p.status_detail || p.status || '').replace(/_/g, ' '), method: p.payout_method?.nickname || '', account,
  };
}

export async function loadWhop(mcp, { tz, since }) {
  const intent = 'WoodWhisk dashboard: weekly cash flow (Whop payments, balance and payouts)';
  const intent_id = uuid();
  const read = async (name, args) => obj((await mcp.callTool(WHOP, 'call_read_operation', { name, arguments: args, intent, intent_id })).payload);
  const payments = [];
  let after = null;
  for (let page = 0; page < 20; page++) {
    const r = obj((await mcp.callTool(WHOP, 'list_payments', {
      intent, intent_id, account_id: WHOP_STORE, created_after: since + 'T00:00:00Z', first: 100, ...(after ? { after } : {}),
      fields: ['created_at', 'paid_at', 'status', 'substatus', 'total', 'amount_after_fees', 'refunded_amount', 'currency'],
    })).payload);
    if (!r?.data) throw { code: 'tool_error', message: 'unexpected list_payments response' };
    for (const p of r.data) { const x = normalizePayment(p, tz); if (x) payments.push(x); }
    after = r.page_info?.has_next_page ? r.page_info.end_cursor : null;
    if (!after) break;
  }
  const ledger = await read('get_ledger_account', { id: WHOP_STORE });
  const bal = (ledger?.balances || []).find((b) => b.currency === 'aud') || ledger?.balances?.[0] || {};
  const payouts = [];
  for (const [id, label] of WHOP_ACCOUNTS) {
    const r = await read('list_payouts', { account_id: id, first: 50, created_after: since + 'T00:00:00Z' });
    for (const p of r?.data || []) payouts.push(normalizePayout(p, tz, label));
  }
  payouts.sort((a, b) => (a.date < b.date ? 1 : -1));
  const ver = ledger?.payout_account_details?.latest_verification?.status;
  const requiredActions = [];
  if (ver && ver !== 'approved') requiredActions.push('Identity verification: ' + ver);
  if (ledger?.payments_approval_status && ledger.payments_approval_status !== 'approved') requiredActions.push('Payments approval: ' + ledger.payments_approval_status);
  return {
    currency: (bal.currency || 'aud').toUpperCase(), balance: +bal.balance || 0, pending: +bal.pending_balance || 0, reserve: +bal.reserve_balance || 0,
    settlementAt: ledger?.settlement_time_at || null, nextPayout: null, payouts, payments, requiredActions,
    blocking: false,
  };
}

// ShipBee product + variant title -> supplier key used by the catalogue
export function shipbeeKey(title = '', variant = '') {
  const t = (title + ' ' + (variant || '')).toLowerCase();
  if (t.includes('utensil set')) return /10-piece/.test(t) ? 'UT10' : /7-piece/.test(t) ? 'UT7' : /4-piece/.test(t) ? 'UT4' : null;
  if (t.includes('utensil holder')) return 'HLD';
  if (t.includes('salad bowl')) return /servers only/.test(t) ? 'SRV' : /bowl only/.test(t) ? 'BO' : /bowl \+ servers/.test(t) ? 'BS' : null;
  if (t.includes('salad servers')) return 'SRV';
  if (t.includes('bowl (14')) return 'B14';
  if (t.includes('cutting board')) return 'CB3';
  if (t.includes('glass food')) return 'GLS';
  if (t.includes('lunch box')) return /1400/.test(t) ? 'LBL' : /850/.test(t) ? 'LBS' : null;
  if (t.includes('copper')) return 'COP';
  return null;
}
// countries_price -> { AU1: [1 unit, 2, 3, 4], … } in EUR (ShipBee writes zones as AU1, AU2区, …)
export function shipbeeZones(cp = {}) {
  const out = {};
  for (const [k, v] of Object.entries(cp)) {
    const z = k.replace(/[^A-Z0-9]/g, '');
    if (!/^AU[1-4]$/.test(z) || !v?.eur || out[z]) continue;
    out[z] = [1, 2, 3, 4].map((n) => (v.eur[n] ?? v.eur[String(n)] ?? null));
  }
  return out;
}

export async function loadShipbee(mcp, { tz, since, today }) {
  const orders = [];
  for (let page = 1; page <= 10; page++) {
    const r = obj((await mcp.callTool(SHIPBEE, 'shipbee_list_orders', { from: since, to: today, tz, limit: 200, held: 'all', page })).payload);
    if (!r?.orders) throw { code: 'tool_error', message: 'unexpected shipbee_list_orders response' };
    for (const o of r.orders) {
      if ((o.store_display_name || o.store?.name) !== SHIPBEE_STORE) continue;
      orders.push({
        number: String(o.order_number), date: localDate(o.created_at, tz), costEur: (o.fulfillment_currency || 'EUR') === 'EUR' ? +o.fulfillment_amount || 0 : null,
        currency: o.fulfillment_currency || 'EUR', status: o.status || '', held: !!o.is_held, carrier: o.carrier || '', tracking: o.tracking_number || '',
        items: (o.items || []).map((i) => ({ name: i.name, qty: i.quantity, key: shipbeeKey(i.name, i.variant_title) })),
      });
    }
    if (!r.has_more) break;
  }
  const zones = {};
  for (const q of ['Acacia', 'Utensil Holder', 'Lunch Box', 'Glass Food', 'Copper']) {
    const r = obj((await mcp.callTool(SHIPBEE, 'shipbee_list_products', { search: q, limit: 50 })).payload);
    for (const p of r?.products || []) {
      if (p.store?.display_name !== SHIPBEE_STORE) continue;
      for (const v of p.variants || []) {
        const key = shipbeeKey(p.title, v.title);
        const z = shipbeeZones(v.countries_price);
        if (key && Object.keys(z).length && !zones[key]) zones[key] = z;
      }
    }
  }
  const acct = obj((await mcp.callTool(SHIPBEE, 'shipbee_account_overview', {})).payload);
  return { orders, zones, balance: acct?.balance ?? null, balanceCurrency: 'USD' };
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodeEntities = (t = '') => String(t).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(parseInt(e.slice(e[1] === 'x' || e[1] === 'X' ? 2 : 1), e[1] === 'x' || e[1] === 'X' ? 16 : 10) || 32) : ENT[e.toLowerCase()] ?? m)).replace(/[\u034f\u200c\u200b]+/g, '').replace(/\s+/g, ' ').trim();
const SYSTEM = /no-?reply|noreply|notification|mailer|bounce|shopify|whop|shipbee|facebook|meta|klaviyo|google|revio|stripe|paypal|slack/i;
export function mailKind(from = '', subject = '') {
  if (from.toLowerCase() === SHOP_EMAIL && /order #?\d+/i.test(subject)) return 'order';
  if (from.toLowerCase() === SHOP_EMAIL) return 'shop';
  return SYSTEM.test(from) ? 'system' : 'customer';
}
export function normalizeThread(t) {
  const last = (t.messages || [])[t.messages.length - 1] || {};
  const from = last.sender || '';
  const name = (last.addressDisplayNames || []).find((a) => a.emailAddress === from)?.displayName || from;
  const subject = decodeEntities(last.subject || '');
  return {
    id: t.id, subject, snippet: decodeEntities(last.snippet || ''), from, fromName: decodeEntities(name), date: last.date || '',
    unread: (last.labelIds || []).includes('UNREAD'), count: t.messageCount || (t.messages || []).length, url: t.viewUrl || last.viewUrl || '',
    kind: mailKind(from, subject),
  };
}
export async function loadInbox(mcp) {
  const r = obj((await mcp.callTool(GMAIL, 'search_threads', { query: INBOX_Q, pageSize: 50, view: 'THREAD_VIEW_SUMMARY' })).payload);
  if (!r) throw { code: 'tool_error', message: 'unexpected search_threads response' };
  return (r.threads || []).map(normalizeThread).sort((a, b) => (a.date < b.date ? 1 : -1));
}

export async function loadKlaviyo(mcp) {
  const r = obj((await mcp.callTool(KLAVIYO, 'get_flows', { fields_flow: ['name', 'status', 'trigger_type', 'updated'], page_size: 50, prompt_intent: 'Show email flow status on the store dashboard' })).payload);
  if (!r?.data) throw { code: 'tool_error', message: 'unexpected get_flows response' };
  return r.data.map((f) => ({ id: f.id, name: f.attributes?.name || f.id, status: f.attributes?.status || '', trigger: f.attributes?.trigger_type || '', updated: (f.attributes?.updated || '').slice(0, 10) }));
}

export async function loadDrive(mcp) {
  const files = [];
  let pageToken = null;
  for (let page = 0; page < 4; page++) {
    const r = obj((await mcp.callTool(DRIVE, 'search_files', { query: `'${DRIVE_FOLDER}' in ancestors and trashed = false`, pageSize: 100, excludeContentSnippets: true, orderBy: 'modifiedTime desc', ...(pageToken ? { pageToken } : {}) })).payload);
    if (!r) throw { code: 'tool_error', message: 'unexpected search_files response' };
    for (const f of r.files || []) files.push({ id: f.id, title: f.title, mime: f.mimeType, modified: (f.modifiedTime || '').slice(0, 10), url: f.viewUrl, parent: f.parentId });
    pageToken = r.nextPageToken || null;
    if (!pageToken) break;
  }
  return files;
}

const errText = (e) => (e?.code ? e.code + (e.message ? ': ' + e.message : '') : String(e));

// Loads everything; never throws. onProgress(text) for the status line.
export async function loadLive(mcp, { tz, since, onProgress = () => {} }) {
  const now = new Date();
  const today = localDate(now.toISOString(), tz);
  const sources = [];
  const orders = [];
  const skipped = { other: 0, currency: 0 };
  const unmapped = new Set();

  // Shopify orders since launch, paged
  try {
    let after = null;
    let page = 0;
    do {
      onProgress('Loading Shopify orders' + (page ? ' (page ' + (page + 1) + ')' : '') + '…');
      const res = await mcp.callTool(SHOPIFY, 'graphql_query', { query: ORDERS_Q, first: 100, ...(after ? { after } : {}), variables: { q: 'created_at:>=' + since } });
      const data = res.payload?.data?.orders;
      if (!data) throw { code: 'tool_error', message: 'unexpected response' };
      for (const n of data.nodes) {
        const r = normalizeOrder(n, tz);
        if (r.order) orders.push(r.order);
        else if (r.skip?.startsWith('currency')) skipped.currency++;
        else skipped.other++;
        for (const u of r.unmapped || []) if (r.order) unmapped.add(u);
      }
      after = data.pageInfo?.hasNextPage ? data.pageInfo.endCursor : null;
      page++;
    } while (after && page < 50);
    sources.push({ name: 'Shopify', status: 'ok', lastSync: now.toISOString(), note: `${orders.length} orders since ${since}` + (skipped.currency + skipped.other ? ` · ${skipped.currency + skipped.other} older non-WoodWhisk orders ignored` : '') });
  } catch (e) {
    sources.push({ name: 'Shopify', status: 'error', lastSync: now.toISOString(), note: errText(e), code: e?.code });
  }

  // Revio checkout overview (per day) -> sessions rows carry checkouts; sessions/ATC unknown here
  const sessions = [];
  let revio = null;
  try {
    onProgress('Loading Revio checkout data…');
    const ov = (await mcp.callTool(REVIO, 'get_overview', { store: REVIO_STORE, days: 90, timezone: tz })).payload;
    const fu = (await mcp.callTool(REVIO, 'get_funnel', { store: REVIO_STORE, days: 30 })).payload;
    revio = { overview: ov, funnel: fu };
    for (const d of ov?.by_day || []) sessions.push({ date: d.day, device: 'all', landing: 'all', sessions: 0, atc: 0, checkout: d.started || 0 });
    sources.push({ name: 'Revio', status: 'ok', lastSync: now.toISOString(), note: `${ov?.checkouts_started ?? 0} checkouts, ${ov?.orders_paid ?? 0} paid (90 days)` });
  } catch (e) {
    sources.push({ name: 'Revio', status: 'error', lastSync: now.toISOString(), note: errText(e), code: e?.code });
  }

  // Meta ad spend
  let adInsights = [];
  try {
    const span = Math.min(90, Math.max(1, Math.round((Date.parse(today) - Date.parse(since)) / 86400000) + 2));
    const windows = [];
    for (let k = 1; k <= span; k++) {
      onProgress('Loading Meta ad spend (' + k + '/' + span + ')…');
      const r = (await mcp.callTool(META, 'get_performance', { days: k }, { cache: { staleTime: 600000, gcTime: 3600000 } })).payload;
      if (!r?.period) throw { code: 'tool_error', message: 'unexpected response' };
      windows.push({ since: r.period.since, campaigns: r.campaigns || [] });
      if (r.period.since < since) break;
    }
    adInsights = metaDailyRows(windows).filter((x) => x.date >= since);
    const total = adInsights.reduce((a, x) => a + x.spend, 0);
    sources.push({ name: 'Meta Ads', status: 'ok', lastSync: now.toISOString(), note: `€${total.toFixed(2)} spend since ${since} (campaign level, EUR)` });
  } catch (e) {
    sources.push({ name: 'Meta Ads', status: 'error', lastSync: now.toISOString(), note: errText(e), code: e?.code });
  }

  // Whop: payments in, balance, payouts out
  let whop = { currency: 'AUD', balance: null, pending: null, reserve: null, nextPayout: null, payouts: [], payments: [], requiredActions: [] };
  try {
    onProgress('Loading Whop payments and payouts…');
    whop = await loadWhop(mcp, { tz, since });
    const net = whop.payments.reduce((a, p) => a + p.net, 0);
    sources.push({ name: 'Whop', status: 'ok', lastSync: now.toISOString(), note: `${whop.payments.length} paid payments (A$${net.toFixed(2)} after fees) · pending A$${(whop.pending || 0).toFixed(2)} · ${whop.payouts.length} payouts since ${since}` });
  } catch (e) {
    sources.push({ name: 'Whop', status: 'error', lastSync: now.toISOString(), note: errText(e), code: e?.code });
  }

  // Klaviyo flows (status), Google Drive back-end files
  let flows = [];
  try {
    onProgress('Loading Klaviyo flows…');
    flows = await loadKlaviyo(mcp);
    sources.push({ name: 'Klaviyo', status: 'ok', lastSync: now.toISOString(), note: `${flows.filter((f) => f.status === 'live').length} of ${flows.length} flows live` });
  } catch (e) {
    sources.push({ name: 'Klaviyo', status: 'error', lastSync: now.toISOString(), note: errText(e), code: e?.code });
  }
  let drive = [];
  try {
    onProgress('Loading Google Drive files…');
    drive = await loadDrive(mcp);
    sources.push({ name: 'Google Drive', status: 'ok', lastSync: now.toISOString(), note: `${drive.length} items in WoodWhisk folder` });
  } catch (e) {
    sources.push({ name: 'Google Drive', status: 'error', lastSync: now.toISOString(), note: errText(e), code: e?.code });
  }

  // ShipBee: actual fulfilment charge per order, zone prices per product, balance
  let shipbee = null;
  try {
    onProgress('Loading ShipBee costs and zone prices…');
    shipbee = await loadShipbee(mcp, { tz, since, today });
    const byNum = new Map(shipbee.orders.map((o) => [o.number, o]));
    for (const o of orders) {
      const sb = byNum.get(String(o.name).replace('#', ''));
      if (sb && sb.costEur != null) o.cogsOverrideEur = sb.costEur;
    }
    const cost = shipbee.orders.reduce((a, o) => a + (o.costEur || 0), 0);
    sources.push({ name: 'ShipBee', status: 'ok', lastSync: now.toISOString(), note: `${shipbee.orders.length} WoodWhisk orders, €${cost.toFixed(2)} fulfilment since ${since} · zone prices for ${Object.keys(shipbee.zones).length} items · balance US$${(shipbee.balance ?? 0).toFixed(2)}` });
  } catch (e) {
    sources.push({ name: 'ShipBee', status: 'error', lastSync: now.toISOString(), note: errText(e), code: e?.code });
  }

  // Gmail: WoodWhisk mail (read + drafts only; sending happens in Gmail)
  let inbox = [];
  try {
    onProgress('Loading WoodWhisk mail…');
    inbox = await loadInbox(mcp);
    const open = inbox.filter((m) => m.kind === 'customer' && m.from.toLowerCase() !== SHOP_EMAIL).length;
    sources.push({ name: 'Gmail', status: 'ok', lastSync: now.toISOString(), note: `${inbox.length} WoodWhisk threads (30 days) · ${open} from customers · replies are saved as drafts` });
  } catch (e) {
    sources.push({ name: 'Gmail', status: 'error', lastSync: now.toISOString(), note: errText(e), code: e?.code });
  }

  for (const [name, note] of [
    ['FX (ECB)', 'No rate feed in the page yet: base rates from Settings, overridable per day.'],
  ]) sources.push({ name, status: 'waiting', lastSync: now.toISOString(), note });

  return {
    mode: 'live', today, generatedAt: now.toISOString(), since, fx: {}, orders, adInsights, sessions, fixedCosts: [], sources,
    klaviyo: { flows: [], campaigns: [], signups: [], flowList: flows },
    whop, drive, shipbee, inbox,
    targets: {}, revio, unmapped: [...unmapped], skipped,
  };
}

export const LAUNCH_DATE = '2026-11-26'; // acacia catalogue went live; earlier orders belong to a previous store
export { addDays };
