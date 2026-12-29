// WoodWhisk metric engine: pure functions, no DOM, no I/O.
// Every money rule of the business lives here (COGS, FX, fees, GST, unit
// economics, decision rules, periods, formatting). The UI never does arithmetic.

/* ------------------------------------------------------------------ */
/* Reference data (seed; editable in Settings, effective-dated)        */
/* ------------------------------------------------------------------ */

// Supplier COGS in EUR, landed in Australia, per ORDER of n pieces of one item.
// prices[0] = 1 pc … prices[3] = 4 pcs. null = unknown (falls back to setting).
export const SUPPLIER_ITEMS = {
  UT4: 'Acacia utensil set 4-piece',
  UT7: 'Acacia utensil set 7-piece',
  UT10: 'Acacia utensil set 10-piece',
  COP: 'Copper water bottle',
  LBL: 'Lunch box large (1400 mL)',
  LBS: 'Lunch box small (850 mL)',
  GLS: 'Glass containers, bamboo lids (3)',
  CB3: 'Acacia cutting board set (3)',
  B14: 'Acacia bowl 14 cm',
  BS: 'Salad bowl 24 cm + servers',
  BO: 'Salad bowl 24 cm only',
  SRV: 'Salad servers',
  HLD: 'Wooden utensil holder',
};

export const SUPPLIER_PRICES = [
  { key: 'UT4', from: '2026-01-01', prices: [11.58, 19.75, 30.37, 39.06] },
  { key: 'UT7', from: '2026-01-01', prices: [19.28, 38.14, 55.05, 74.12] },
  { key: 'UT10', from: '2026-01-01', prices: [23.19, 46.5, 67.6, 90.85] },
  { key: 'COP', from: '2026-01-01', prices: [12.55, 21.54, 32.88, 42.2] },
  { key: 'LBL', from: '2026-01-01', prices: [10.75, 17.33, 28.11, 35.41] },
  { key: 'LBS', from: '2026-01-01', prices: [9.5, 14.8, 23.3, 29.57] },
  { key: 'GLS', from: '2026-01-01', prices: [24.72, 46.75, 65.69, 84.62] },
  { key: 'CB3', from: '2026-01-01', prices: [33.76, 63.99, 91.54, 119.08] },
  { key: 'B14', from: '2026-01-01', prices: [11.11, 18.65, 28.55, 35.99] },
  { key: 'BS', from: '2026-01-01', prices: [23.36, 46.42, 66.3, 88.44] },
  { key: 'BO', from: '2026-01-01', prices: [20.25, 39.63, 56.12, 74.86] },
  { key: 'SRV', from: '2026-01-01', prices: [8.4, 13.87, 19.12, 26.51] },
  { key: 'HLD', from: '2026-01-01', prices: [null, null, null, null] },
];

// Shopify variants -> supplier key × pieces per unit. Prices AUD incl. GST (seed only;
// live prices always come from Shopify). holder: a free holder ships with each unit.
export const CATALOG = [
  { id: 'v-ut4', product: 'Utensil set 4-piece', variant: 'Default', key: 'UT4', pieces: 1, price: 99.95 },
  { id: 'v-ut7', product: 'Utensil set 7-piece', variant: 'Default', key: 'UT7', pieces: 1, price: 149.95, holder: true },
  { id: 'v-ut10', product: 'Utensil set 10-piece', variant: 'Default', key: 'UT10', pieces: 1, price: 199.95, holder: true },
  { id: 'v-bs', product: 'Salad bowl + servers', variant: 'Default', key: 'BS', pieces: 1, price: 84.95 },
  { id: 'v-bo', product: 'Salad bowl only', variant: 'Default', key: 'BO', pieces: 1, price: 74.95 },
  { id: 'v-srv1', product: 'Salad servers', variant: '1 set', key: 'SRV', pieces: 1, price: 32.95 },
  { id: 'v-srv2', product: 'Salad servers', variant: '2 sets', key: 'SRV', pieces: 2, price: 59.95 },
  { id: 'v-srv3', product: 'Salad servers', variant: '3 sets', key: 'SRV', pieces: 3, price: 84.95 },
  { id: 'v-srv4', product: 'Salad servers', variant: '4 sets', key: 'SRV', pieces: 4, price: 99.95 },
  { id: 'v-b141', product: 'Acacia bowl 14 cm', variant: '1 bowl', key: 'B14', pieces: 1, price: 29.95 },
  { id: 'v-b142', product: 'Acacia bowl 14 cm', variant: '2 bowls', key: 'B14', pieces: 2, price: 52.95 },
  { id: 'v-b143', product: 'Acacia bowl 14 cm', variant: '3 bowls', key: 'B14', pieces: 3, price: 74.95 },
  { id: 'v-b144', product: 'Acacia bowl 14 cm', variant: '4 bowls', key: 'B14', pieces: 4, price: 89.95 },
  { id: 'v-cb3', product: 'Cutting board set', variant: 'Default', key: 'CB3', pieces: 1, price: 179.95 },
  { id: 'v-gls', product: 'Glass containers', variant: 'Set of 3', key: 'GLS', pieces: 1, price: 109.95 },
  { id: 'v-lbs', product: 'Lunch box', variant: '850 mL', key: 'LBS', pieces: 1, price: 59.95 },
  { id: 'v-lbl', product: 'Lunch box', variant: '1400 mL', key: 'LBL', pieces: 1, price: 64.95 },
  { id: 'v-cop', product: 'Copper water bottle', variant: 'Default', key: 'COP', pieces: 1, price: 59.95 },
  { id: 'v-hld', product: 'Wooden utensil holder', variant: 'Default', key: 'HLD', pieces: 1, price: 59.95 },
];

export const DEFAULT_SETTINGS = {
  reportCurrency: 'EUR', // EUR | AUD
  mode: 'real', // real | pure
  timezone: 'Australia/Sydney',
  numberStyle: 'en', // en = €1,234.56 · eu = €1.234,56
  gstRegistered: false,
  gstThresholdAud: 75000,
  gstAlertPct: 0.8,
  holderCostEur: 0, // cost of the free holder per 7/10-pc set (and standalone holder)
  shippingProtectionAud: 4.95,
  targetMargin: 0.2, // scale target: 20 % net margin after ads
  killMult: 2, // kill: spent 2 × BE CPA with 0 purchases
  testMult: 3, // test budget: 3 × BE CPA
  minGrossMargin: 0.4, // pre-launch kill
  minBeCpaEur: 20, // below this BE CPA a product is "upsell only"
  cashOnHandEur: 0, // bank balance outside Whop, entered by hand
  payoutLagDays: 7, // days from ad spend until the sale's money is paid out by Whop
  fulfilPerOrderEur: 0, // ShipBee cost per order; 0 = use the supplier price table
  fees: {
    // Whop (checked against account biz_EIFPfY6SCmtFSr fee schedule, Dec 2026)
    cardPct: 0.027, // AU card processing
    crossBorderPct: 0.015, // non-US / cross-border card
    fxPct: 0.01, // currency conversion
    fixedUsd: 0.3,
    extraFixedUsd: 0, // optional: 3DS US$0.03 + fraud screening US$0.07 if billed
    disputeUsd: 15,
  },
  alerts: {
    refundRate7d: 0.05,
    chargebackRate: 0.005,
    fxMovePct: 0.03,
    fatigueFrequency: 2.5,
    fatigueCtrDrop: 0.3,
    unfulfilledDays: 2,
    deliveryBusinessDays: 14,
    staleSyncHours: 6,
  },
  fxBase: { AUDEUR: 0.602, USDEUR: 0.86 }, // base for "FX impact"
};

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

export const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (f(x) || 0), 0);
export const div = (a, b) => (b ? a / b : null); // null = not computable ("–")

/* ------------------------------------------------------------------ */
/* Dates (all business dates are 'YYYY-MM-DD' in the reporting tz)     */
/* ------------------------------------------------------------------ */

const DTF = new Map();
export function localDate(iso, tz) {
  if (!DTF.has(tz)) {
    DTF.set(tz, new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }));
  }
  return DTF.get(tz).format(new Date(iso));
}
export function localHour(iso, tz) {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  return Number(h);
}
const toUTC = (d) => new Date(d + 'T00:00:00Z');
const fromUTC = (dt) => dt.toISOString().slice(0, 10);
export const addDays = (d, n) => {
  const x = toUTC(d);
  x.setUTCDate(x.getUTCDate() + n);
  return fromUTC(x);
};
export const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / 86400000);
export const weekday = (d) => toUTC(d).getUTCDay(); // 0 = Sunday
export const daysInMonth = (d) => {
  const [y, m] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
export function eachDay(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
export function addBusinessDays(d, n) {
  let x = d;
  let left = n;
  while (left > 0) {
    x = addDays(x, 1);
    const w = weekday(x);
    if (w !== 0 && w !== 6) left--;
  }
  return x;
}
export function businessDaysBetween(a, b) {
  let n = 0;
  for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) {
    const w = weekday(d);
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}

export const PRESETS = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['last7', 'Last 7 days'],
  ['last30', 'Last 30 days'],
  ['mtd', 'Month to date'],
  ['lastmonth', 'Last month'],
  ['ytd', 'Year to date'],
];

export function rangeFor(preset, today, custom) {
  const first = today.slice(0, 8) + '01';
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday':
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case 'last7':
      return { from: addDays(today, -6), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'mtd':
      return { from: first, to: today };
    case 'lastmonth': {
      const end = addDays(first, -1);
      return { from: end.slice(0, 8) + '01', to: end };
    }
    case 'ytd':
      return { from: today.slice(0, 4) + '-01-01', to: today };
    default:
      return custom || { from: addDays(today, -6), to: today };
  }
}

// Previous period = the same number of days immediately before.
export function prevRange({ from, to }) {
  const n = daysBetween(from, to) + 1;
  return { from: addDays(from, -n), to: addDays(from, -1) };
}

export function bucketKey(d, gran) {
  if (gran === 'month') return d.slice(0, 7);
  if (gran === 'week') {
    const w = weekday(d);
    return addDays(d, -((w + 6) % 7)); // Monday
  }
  return d;
}

/* ------------------------------------------------------------------ */
/* FX: rate of the day, manual override first, then source, then the   */
/* last known earlier rate (flagged).                                  */
/* ------------------------------------------------------------------ */

// rates: { 'YYYY-MM-DD': { AUDEUR, USDEUR } }, overrides: same shape
export function makeFx(rates = {}, overrides = {}) {
  const days = Object.keys(rates).sort();
  const cache = new Map();
  function lookup(pair, d) {
    const k = pair + d;
    if (cache.has(k)) return cache.get(k);
    let res;
    if (overrides[d]?.[pair] != null) res = { rate: overrides[d][pair], source: 'manual' };
    else if (rates[d]?.[pair] != null) res = { rate: rates[d][pair], source: 'ecb' };
    else {
      // binary search last day <= d
      let lo = 0;
      let hi = days.length - 1;
      let found = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (days[mid] <= d) {
          found = mid;
          lo = mid + 1;
        } else hi = mid - 1;
      }
      for (let i = found; i >= 0; i--) {
        if (rates[days[i]]?.[pair] != null) {
          res = { rate: rates[days[i]][pair], source: 'fallback', from: days[i] };
          break;
        }
      }
      if (!res) res = { rate: DEFAULT_SETTINGS.fxBase[pair], source: 'default' };
    }
    cache.set(k, res);
    return res;
  }
  return {
    audEur: (d) => lookup('AUDEUR', d).rate,
    usdEur: (d) => lookup('USDEUR', d).rate,
    info: lookup,
    convert(amount, from, to, d) {
      if (from === to) return amount;
      const toEur = { EUR: 1, AUD: lookup('AUDEUR', d).rate, USD: lookup('USDEUR', d).rate };
      return (amount * toEur[from]) / toEur[to];
    },
  };
}

/* ------------------------------------------------------------------ */
/* COGS                                                                */
/* ------------------------------------------------------------------ */

// Price row in effect on a date (history kept, so old orders keep old cost).
export function priceRowFor(table, key, date) {
  let best = null;
  for (const r of table) {
    if (r.key === key && r.from <= date && (!r.to || r.to >= date) && (!best || r.from > best.from)) best = r;
  }
  return best;
}

// Cost of an ORDER of qty pieces of one item. Above 4: extrapolate with the 3→4 step.
export function cogsForQty(prices, qty) {
  if (!qty || qty <= 0) return 0;
  if (!prices || prices.some((p) => p == null)) return null;
  if (qty <= 4) return prices[qty - 1];
  const step = prices[3] - prices[2];
  return prices[3] + (qty - 4) * step;
}

// lines: [{ variantId, qty }]; returns { total, byKey: {key: {pieces, cost}}, missing: [] }
export function orderCogs(lines, date, { table = SUPPLIER_PRICES, catalog = CATALOG, holderCostEur = 0 } = {}) {
  const pieces = {};
  let holders = 0;
  const missing = [];
  for (const l of lines) {
    const v = catalog.find((c) => c.id === l.variantId);
    if (!v) {
      missing.push(l.variantId);
      continue;
    }
    pieces[v.key] = (pieces[v.key] || 0) + l.qty * v.pieces;
    if (v.holder) holders += l.qty;
  }
  const byKey = {};
  let total = 0;
  for (const [key, n] of Object.entries(pieces)) {
    const row = priceRowFor(table, key, date);
    let cost = row ? cogsForQty(row.prices, n) : null;
    if (cost == null) {
      if (key === 'HLD') cost = n * holderCostEur; // holder price unknown -> setting
      else {
        missing.push(key);
        cost = 0;
      }
    }
    byKey[key] = { pieces: n, cost };
    total += cost;
  }
  const holderCost = holders * holderCostEur;
  if (holderCost) byKey.HOLDER_FREE = { pieces: holders, cost: holderCost };
  total += holderCost;
  return { total, byKey, missing };
}

/* ------------------------------------------------------------------ */
/* Payment fees (Whop) and GST                                         */
/* ------------------------------------------------------------------ */

export const feePct = (f) => f.cardPct + f.crossBorderPct + f.fxPct;

// Estimated Whop fee in EUR for a payment of amountAud, using that day's FX.
// If the actual fee (USD) is known from the Whop API, that wins.
export function paymentFeeEur(amountAud, date, fx, fees, actualFeeUsd) {
  if (actualFeeUsd != null) return actualFeeUsd * fx.usdEur(date);
  if (!amountAud) return 0;
  return amountAud * fx.audEur(date) * feePct(fees) + (fees.fixedUsd + (fees.extraFixedUsd || 0)) * fx.usdEur(date);
}

// GST included in an AUD amount (1/11 of the GST-inclusive price) if registered.
export const gstIncluded = (amount, registered) => (registered ? amount / 11 : 0);

/* ------------------------------------------------------------------ */
/* Unit economics (Pure vs Real)                                       */
/* ------------------------------------------------------------------ */

/**
 * Per order / per unit economics, all EUR.
 * Pure = list price − COGS only. Real = after discount, Whop fees (and GST if registered).
 * BER = revenue ÷ contribution, where revenue is what the customer paid (what Meta
 * reports as purchase value), so ROAS and BER share a base.
 */
export function unitEconomics({
  priceEur,
  cogsEur,
  mode = 'real',
  discountPct = 0,
  feePctTotal = 0,
  feeFixedEur = 0,
  gstRegistered = false,
  targetMargin = 0.2,
  killMult = 2,
  testMult = 3,
}) {
  const real = mode === 'real';
  const revenue = real ? priceEur * (1 - discountPct) : priceEur;
  const discount = real ? priceEur - revenue : 0;
  const fee = real && revenue > 0 ? revenue * feePctTotal + feeFixedEur : 0;
  const gst = real ? gstIncluded(revenue, gstRegistered) : 0;
  const contribution = revenue - cogsEur - fee - gst; // = break-even CPA
  const cmPct = div(contribution, revenue);
  const grossMarginPct = div(revenue - gst - cogsEur, revenue - gst);
  const ber = contribution > 0 ? revenue / contribution : null;
  const scaleRoas = cmPct != null && cmPct > targetMargin ? 1 / (cmPct - targetMargin) : null;
  const scaleCpa = contribution - targetMargin * revenue;
  return {
    revenue,
    discount,
    fee,
    gst,
    cogs: cogsEur,
    contribution,
    beCpa: contribution,
    cmPct,
    grossMarginPct,
    ber,
    scaleRoas,
    scaleCpa,
    killLine: killMult * contribution,
    testLine: testMult * contribution,
  };
}

/* ------------------------------------------------------------------ */
/* Decision rules                                                      */
/* ------------------------------------------------------------------ */

// Where a ROAS sits against the bands.
export function zone(roas, ber, scaleRoas) {
  if (roas == null || ber == null) return 'NO DATA';
  if (roas < ber) return 'LOSING';
  if (scaleRoas == null || roas < scaleRoas) return 'OPTIMIZE';
  return 'SCALE';
}

// Ad set / ad verdict: KILL / WAIT / OPTIMIZE / SCALE
export function adVerdict({ spend, purchases, roas, beCpa, ber, scaleRoas, killMult = 2, testMult = 3 }) {
  if (!beCpa || beCpa <= 0) return { verdict: 'KILL', reason: 'No positive break-even CPA' };
  if (!purchases && spend >= killMult * beCpa)
    return { verdict: 'KILL', reason: `Spent ${killMult}× BE CPA with 0 purchases` };
  if (spend < testMult * beCpa) return { verdict: 'WAIT', reason: `Below test budget (${testMult}× BE CPA)` };
  if (roas == null || roas < ber) return { verdict: 'KILL', reason: 'ROAS below BER at test budget' };
  if (scaleRoas == null || roas < scaleRoas) return { verdict: 'OPTIMIZE', reason: 'Between BER and Scale ROAS' };
  return { verdict: 'SCALE', reason: 'At or above Scale ROAS' };
}

// Product verdict for advertising.
export function productVerdict({ grossMarginPct, beCpa }, s = DEFAULT_SETTINGS) {
  if (grossMarginPct == null || grossMarginPct < s.minGrossMargin) return 'DON’T ADVERTISE';
  if (beCpa < s.minBeCpaEur) return 'UPSELL ONLY';
  return 'GO';
}

// Ad naming convention: [PRODUCT]_[ANGLE]_[HOOKTYPE]_[FORMAT]_[vN]
export function parseAdName(name) {
  const p = String(name || '').split('_');
  if (p.length < 5 || !/^v\d+$/i.test(p[p.length - 1])) return null;
  return { product: p[0], angle: p[1], hook: p[2], format: p[3], version: p[p.length - 1] };
}

/* ------------------------------------------------------------------ */
/* Formatting: €1,234.56 or €1.234,56, negatives in parentheses, 0 = – */
/* ------------------------------------------------------------------ */

const SYM = { EUR: '€', AUD: 'A$', USD: 'US$' };
const NF = new Map();
function nf(style, digits) {
  const k = style + digits;
  if (!NF.has(k))
    NF.set(k, new Intl.NumberFormat(style === 'eu' ? 'de-DE' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  return NF.get(k);
}

export function fmt(v, unit, { currency = 'EUR', style = 'en', digits } = {}) {
  if (v == null || Number.isNaN(v) || !Number.isFinite(v)) return '–';
  const neg = v < 0;
  const a = Math.abs(v);
  let s;
  switch (unit) {
    case 'money': {
      const d = digits ?? (a >= 10000 ? 0 : 2);
      if (round2(a) === 0) return '–';
      s = SYM[currency] + nf(style, d).format(a);
      break;
    }
    case 'pct':
      if (Math.abs(a) < 0.00005) return '–';
      s = nf(style, digits ?? 1).format(a * 100) + '%';
      break;
    case 'x':
      s = nf(style, digits ?? 2).format(a) + 'x';
      break;
    case 'days':
      s = nf(style, digits ?? 1).format(a) + ' d';
      break;
    default:
      if (a === 0) return '–';
      s = nf(style, digits ?? (Number.isInteger(a) ? 0 : 1)).format(a);
  }
  return neg ? '(' + s + ')' : s;
}

// Change vs previous period.
export function delta(cur, prev) {
  if (cur == null || prev == null) return { abs: null, pct: null };
  return { abs: cur - prev, pct: prev ? (cur - prev) / Math.abs(prev) : null };
}
