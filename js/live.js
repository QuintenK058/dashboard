// Live data through the viewer's Claude connectors (no keys in the page).
// Shopify = orders (source of truth), Revio = checkout funnel, Meta (ads launcher connector) = ad spend. Shapes below were checked
// against real responses on 2026-12-04. Meta, Klaviyo and Whop are reported as status only
// until they have activity whose response shape can be checked.
import { CATALOG, localDate, addDays } from './engine.js';

export const SHOPIFY = 'Shopify';
export const REVIO = 'Revio';
export const REVIO_STORE = 'qk-handelsonderneming';
export const META = 'Meta-ads-launcher MCP';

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

  for (const [name, note] of [
    ['Whop', 'No payments yet. Payouts are blocked until identity verification and 2FA are done in Whop.'],
    ['Klaviyo', 'All 10 “WW |” flows are still drafts; flow reporting starts once they are live.'],
    ['Zobi', 'No connector; SMS upsells show through Shopify order lines.'],
    ['Parcel Panel', 'Tracking comes through Shopify fulfilments.'],
    ['FX (ECB)', 'No rate feed in the page yet: base rates from Settings, overridable per day.'],
  ]) sources.push({ name, status: 'waiting', lastSync: now.toISOString(), note });

  return {
    mode: 'live', today, generatedAt: now.toISOString(), since, fx: {}, orders, adInsights, sessions, fixedCosts: [], sources,
    klaviyo: { flows: [], campaigns: [], signups: [] },
    whop: { balanceUsd: null, pendingUsd: null, reserveUsd: null, nextPayout: null, payouts: [], requiredActions: ['Verify identity', 'Enable two-factor authentication'] },
    targets: {}, revio, unmapped: [...unmapped], skipped,
  };
}

export const LAUNCH_DATE = '2026-11-26'; // acacia catalogue went live; earlier orders belong to a previous store
export { addDays };
