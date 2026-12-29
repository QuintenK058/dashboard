// Demo data: deterministic, realistic WoodWhisk data in the same normalised shape the
// live connectors produce. Every day is seeded from its date, so numbers stay stable.

import { CATALOG, addDays, addBusinessDays, eachDay, daysBetween, localDate, localHour } from './engine.js';

function rng(seedStr) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, items) => {
  const tot = items.reduce((a, x) => a + x[1], 0);
  let u = r() * tot;
  for (const [v, w] of items) if ((u -= w) <= 0) return v;
  return items[items.length - 1][0];
};
const poisson = (r, l) => {
  if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * (r() + r() + r() - 1.5) * 2));
  const L = Math.exp(-l);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= r();
  } while (p > L);
  return k - 1;
};

const MIX = [
  ['v-ut7', 30], ['v-ut10', 17], ['v-ut4', 14], ['v-bs', 8], ['v-cb3', 6], ['v-gls', 5], ['v-cop', 4], ['v-lbl', 4],
  ['v-lbs', 3], ['v-bo', 3], ['v-b142', 1.5], ['v-b141', 1], ['v-b144', 0.6], ['v-srv1', 1], ['v-srv2', 1], ['v-srv3', 0.6], ['v-hld', 0.6],
];
const UPSELLS = [['v-srv1', 26.95, 4], ['v-b141', 24.95, 3], ['v-lbs', 44.95, 1]];

// Campaign → ad set → ads, named [PRODUCT]_[ANGLE]_[HOOKTYPE]_[FORMAT]_[vN]
const STRUCTURE = [
  { id: 'c1', name: 'WW | PROSP | Utensil sets', sets: [
    { id: 's1', name: 'Broad AU 25-65+', ads: ['UT7_NONTOXIC_PROBLEM_UGC_v1', 'UT7_NONTOXIC_PROBLEM_UGC_v2', 'UT10_GIFT_DEMO_VIDEO_v1', 'UT7_PANSAFE_TESTIMONIAL_STATIC_v1'] },
    { id: 's2', name: 'Advantage+ shopping', ads: ['UT7_NONTOXIC_PROBLEM_UGC_v2', 'UT10_UPGRADE_ASMR_VIDEO_v1', 'UT4_STARTER_PRICE_STATIC_v1'] },
    { id: 's3', name: 'Interest: home cooking', ads: ['UT7_PLASTICFREE_QUESTION_CAROUSEL_v1', 'UT4_STARTER_PRICE_STATIC_v2'] },
  ] },
  { id: 'c2', name: 'WW | PROSP | Serving & boards', sets: [
    { id: 's4', name: 'Broad AU 30-65+', ads: ['CB3_HOSTING_DEMO_VIDEO_v1', 'BS_SUMMER_LIFESTYLE_STATIC_v1', 'CB3_HOSTING_DEMO_VIDEO_v2'] },
    { id: 's5', name: 'Interest: entertaining', ads: ['BS_SUMMER_LIFESTYLE_UGC_v1', 'GLS_MEALPREP_PROBLEM_UGC_v1'] },
  ] },
  { id: 'c3', name: 'WW | TEST | New angles', sets: [
    { id: 's6', name: 'Test: copper bottle', ads: ['COP_HEALTH_CLAIM_STATIC_v1', 'COP_HEALTH_QUESTION_UGC_v1'] },
    { id: 's7', name: 'Test: lunch boxes', ads: ['LBL_BACKTOSCHOOL_DEMO_VIDEO_v1'] },
    { id: 's8', name: 'Test: gifting', ads: ['UT10_GIFT_DEMO_VIDEO_v2', 'UT10_GIFT_UNBOXING_UGC_v1'] },
  ] },
];

// [flow, recipients(signups, orders), open rate, click rate, conversion per recipient, AOV A$]
const KFLOWS = [
  ['WW | 01 Welcome', (s) => s * 3.2, 0.52, 0.06, 0.012, 112],
  ['WW | 02 Abandoned checkout', (s, o) => o * 1.6 + 4, 0.48, 0.09, 0.035, 128],
  ['WW | 03 Browse abandonment', (s, o) => o * 2.2 + 6, 0.42, 0.05, 0.008, 104],
  ['WW | 04 Post-purchase', (s, o) => o * 2.8, 0.58, 0.04, 0.006, 46],
  ['WW | 05 Sunset', (s) => s * 0.9, 0.18, 0.01, 0.002, 98],
];

const FIRST = ['Olivia', 'Jack', 'Charlotte', 'Noah', 'Amelia', 'William', 'Isla', 'Oliver', 'Mia', 'Henry', 'Grace', 'Lucas', 'Chloe', 'Leo', 'Zoe'];
const LAST = ['Smith', 'Nguyen', 'Brown', 'Wilson', 'Taylor', 'Johnson', 'White', 'Martin', 'Anderson', 'Thompson', 'Walker', 'Harris', 'Lee', 'Ryan'];

export function demoData(tz = 'Australia/Sydney', now = new Date()) {
  const today = localDate(now.toISOString(), tz);
  const hourNow = localHour(now.toISOString(), tz) + now.getUTCMinutes() / 60;
  const start = addDays(today, -179);
  const anchor = '2026-01-01';

  // FX: daily random walk from a fixed anchor so history does not shift
  const fx = {};
  {
    const r = rng('fx');
    let a = 0.588;
    let u = 0.872;
    for (const d of eachDay(anchor, today)) {
      a += (r() - 0.485) * 0.0026 + (0.603 - a) * 0.01;
      u += (r() - 0.5) * 0.0035 + (0.86 - u) * 0.02;
      fx[d] = { AUDEUR: +a.toFixed(5), USDEUR: +u.toFixed(5) };
    }
  }

  // ad lifecycles
  const ads = [];
  STRUCTURE.forEach((c, ci) => c.sets.forEach((s, si) => s.ads.forEach((name, ai) => {
    const r = rng('ad' + c.id + s.id + name);
    const life = 180;
    const startDay = c.id === 'c3' ? 120 + Math.floor(r() * 50) : Math.floor(r() * 110) + (ai === 0 ? -110 : 0);
    const quality = c.id === 'c3' ? 0.45 + r() * 0.9 : 0.8 + r() * 0.7;
    const endDay = c.id === 'c3' && quality < 0.7 ? startDay + 6 + Math.floor(r() * 4) : life + 10;
    ads.push({ adId: 'ad_' + c.id + s.id + ai, ad: name, adsetId: s.id, adset: s.name, campaignId: c.id, campaign: c.name, startDay, endDay, quality, weight: 0.6 + r() });
  })));

  const orders = [];
  const klaviyo = { signups: [], flows: [], campaigns: [] };
  const adInsights = [];
  const sessions = [];
  let orderNo = 1001;
  let customerSeq = 0;
  const customers = [];

  eachDay(start, today).forEach((d, i) => {
    const r = rng('day' + d);
    const isToday = d === today;
    const frac = isToday ? Math.max(0.02, hourNow / 24) : 1;
    const dow = new Date(d + 'T00:00:00Z').getUTCDay();
    const dowK = [1.12, 1.05, 0.98, 0.95, 0.92, 0.9, 1.08][dow];

    // store-level spend ramps from ~€80 to ~€450/day
    const spendDay = (80 + 370 * Math.pow(i / 179, 1.25)) * (0.88 + r() * 0.24) * frac;
    const active = ads.filter((a) => i >= a.startDay && i <= a.endDay);
    const wsum = active.reduce((x, a) => x + a.weight, 0) || 1;
    let metaOrders = 0;
    for (const a of active) {
      const ra = rng(d + a.adId);
      const age = i - Math.max(a.startDay, 0);
      const fatigue = age > 25 ? Math.max(0.72, 1 - (age - 25) * 0.004) : 1;
      const spend = (spendDay * a.weight) / wsum;
      const q = a.quality * fatigue * dowK * (0.85 + ra() * 0.3);
      const cpa = 47 / q;
      const purchases = poisson(ra, spend / cpa);
      const cpm = 11 + ra() * 6;
      const impressions = Math.round((spend / cpm) * 1000);
      const freq = 1.2 + Math.min(1.9, age * 0.03) + ra() * 0.3;
      const ctr = 0.011 * q * (0.9 + ra() * 0.2);
      const clicks = Math.round(impressions * ctr);
      const lpv = Math.round(clicks * (0.72 + ra() * 0.1));
      const atc = Math.max(purchases, Math.round(lpv * 0.09 * q));
      const ic = Math.max(purchases, Math.round(atc * 0.55));
      const isVideo = /VIDEO|UGC/.test(a.ad);
      const v3s = isVideo ? Math.round(impressions * (0.24 + ra() * 0.12) * Math.min(1.2, q)) : 0;
      const aov = 128 * 0.6 * (0.9 + ra() * 0.2);
      adInsights.push({
        date: d, campaignId: a.campaignId, campaign: a.campaign, adsetId: a.adsetId, adset: a.adset, adId: a.adId, ad: a.ad,
        spend: +spend.toFixed(2), impressions, reach: Math.round(impressions / freq), clicks, lpv, atc, ic, purchases,
        purchaseValue: +(purchases * aov).toFixed(2), v3s, thru: Math.round(v3s * (0.22 + ra() * 0.1)),
      });
      metaOrders += purchases;
    }

    // Shopify truth: Meta over-attributes ~8%, plus email/organic orders
    const paid = Math.round(metaOrders * 0.92);
    const owned = poisson(r, (2 + i * 0.03) * frac);
    const nOrders = paid + owned;
    for (let k = 0; k < nOrders; k++) {
      const ro = rng(d + '#' + k);
      const hour = Math.min(23.9, Math.max(0, 6 + ro() * 17 + (ro() - 0.5) * 4));
      if (isToday && hour > hourNow) continue;
      const v = pick(ro, MIX);
      const variant = CATALOG.find((c) => c.id === v);
      const qty = ro() < 0.12 && !variant.id.startsWith('v-srv') && !variant.id.startsWith('v-b14') ? 2 : 1;
      const lines = [{ variantId: v, qty, unitPrice: variant.price, title: variant.product + (variant.variant !== 'Default' ? ' · ' + variant.variant : '') }];
      const returning = customers.length > 20 && ro() < 0.11;
      let customerId;
      if (returning) customerId = customers[Math.floor(ro() * customers.length)];
      else {
        customerId = 'cust_' + ++customerSeq;
        customers.push(customerId);
      }
      const code = !returning && ro() < 0.38 ? 'WELCOME10' : null;
      const listAud = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
      const discountAud = code ? +(listAud * 0.1).toFixed(2) : 0;
      if (ro() < 0.15) {
        const [uv, up] = pick(ro, UPSELLS.map((u) => [[u[0], u[1]], u[2]]));
        const uvar = CATALOG.find((c) => c.id === uv);
        lines.push({ variantId: uv, qty: 1, unitPrice: up, title: uvar.product + ' (upsell)', upsell: ro() < 0.8 ? 'revio' : 'zobi' });
      }
      const shippingAud = ro() < 0.56 ? 4.95 : 0;
      const createdAt = new Date(new Date(d + 'T00:00:00Z').getTime() + hour * 3.6e6 - 11 * 3.6e6).toISOString();
      const o = {
        id: 'o' + orderNo, name: '#' + orderNo++, date: d, createdAt, customerId, newCustomer: !returning,
        customer: FIRST[Math.floor(ro() * FIRST.length)] + ' ' + LAST[Math.floor(ro() * LAST.length)][0] + '.',
        lines, discountAud, discountCode: code, shippingAud, refunds: [], disputes: [],
        device: ro() < 0.83 ? 'mobile' : 'desktop',
        landing: pick(ro, [['/products', 45], ['/pages/ac1', 18], ['/pages/ac2', 12], ['/pages/ac3', 7], ['/', 18]]),
        channel: k < paid ? 'meta' : pick(ro, [['email', 5], ['organic', 3], ['sms', 1]]),
      };
      // refunds / cancellations / disputes
      const age = daysBetween(d, today);
      const u = ro();
      if (u < 0.006) {
        o.cancelled = true;
        o.refunds.push({ date: d, amountAud: listAud + shippingAud - discountAud, reason: 'cancelled' });
      } else if (u < 0.035) {
        const rd = addDays(d, 6 + Math.floor(ro() * 18));
        if (rd <= today) o.refunds.push({ date: rd, amountAud: +((listAud - discountAud) * (ro() < 0.6 ? 1 : 0.5)).toFixed(2), reason: pick(ro, [['damaged', 3], ['late delivery', 3], ['changed mind', 2]]) });
      }
      if (ro() < 0.003) {
        const dd = addDays(d, 15 + Math.floor(ro() * 25));
        if (dd <= today) o.disputes.push({ date: dd, status: pick(ro, [['needs_response', 2], ['won', 1], ['lost', 1]]) });
      }
      // fulfilment & delivery
      if (!o.cancelled) {
        const fd = addBusinessDays(d, ro() < 0.7 ? 1 : 2);
        const stuck = age < 6 && ro() < 0.05;
        if (fd <= today && !stuck) {
          o.fulfilledAt = fd;
          o.tracking = { number: 'AP' + (100000000 + Math.floor(ro() * 9e8)), carrier: 'Australia Post' };
          const bd = ro() < 0.07 ? 15 + Math.floor(ro() * 6) : 7 + Math.floor(ro() * 8);
          const dl = addBusinessDays(fd, bd);
          if (dl <= today) o.deliveredAt = dl;
          if (ro() < 0.01) o.tracking.exception = 'Address issue';
        }
      }
      orders.push(o);
    }

    // sessions (ShopifyQL shape) by device
    const cr = 0.021 + r() * 0.006;
    const totalSessions = Math.round(nOrders / cr) || Math.round(40 * frac);
    for (const [device, share, q] of [['mobile', 0.8, 0.92], ['desktop', 0.2, 1.3]]) {
      for (const [landing, ls, lq] of [['/products', 0.42, 1.1], ['/pages/ac1', 0.2, 1.15], ['/pages/ac2', 0.14, 0.95], ['/pages/ac3', 0.09, 0.8], ['/', 0.15, 0.85]]) {
        const s = Math.round(totalSessions * share * ls);
        const k2 = q * lq;
        sessions.push({ date: d, device, landing, sessions: s, atc: Math.round(s * (0.075 + r() * 0.02) * k2), checkout: Math.round(s * (0.04 + r() * 0.01) * k2) });
      }
    }

    // Klaviyo: pop-up signups, flows, campaigns (attributed revenue in AUD, Klaviyo's own attribution)
    const signups = poisson(r, (18 + i * 0.35) * frac);
    klaviyo.signups.push({ date: d, signups, unsubscribes: poisson(r, 1 + i * 0.02) });
    for (const [flow, rec, or, cr2, conv, aov2] of KFLOWS) {
      const recipients = Math.round(rec(signups, nOrders) * (0.9 + r() * 0.2));
      const opens = Math.round(recipients * or * (0.9 + r() * 0.2));
      const clicks = Math.round(recipients * cr2 * (0.85 + r() * 0.3));
      const conversions = poisson(r, recipients * conv);
      klaviyo.flows.push({ date: d, flow, recipients, opens, clicks, conversions, revenueAud: +(conversions * aov2 * (0.9 + r() * 0.2)).toFixed(2) });
    }
    if (dow === 2 || dow === 5) {
      const recipients = Math.round(1200 + i * 40);
      const conversions = poisson(r, recipients * 0.0016);
      klaviyo.campaigns.push({ date: d, name: (dow === 2 ? 'Tue | ' : 'Fri | ') + ['Care tips', 'New: 10-piece set', 'Gift guide', 'Back in stock', 'Kitchen hacks', 'Weekend offer'][i % 6], recipients, opens: Math.round(recipients * (0.38 + r() * 0.1)), clicks: Math.round(recipients * (0.018 + r() * 0.01)), conversions, revenueAud: +(conversions * 118).toFixed(2) });
    }
  });

  // Whop payouts: weekly on Mondays, 7-day pending hold (USD)
  const payouts = [];
  for (const d of eachDay(start, today)) {
    if (new Date(d + 'T00:00:00Z').getUTCDay() !== 1 || d === start) continue;
    const wkFrom = addDays(d, -14);
    const wkTo = addDays(d, -8);
    let usd = 0;
    for (const o of orders) if (o.date >= wkFrom && o.date <= wkTo) usd += (o.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0) + o.shippingAud - o.discountAud) * (fx[o.date].AUDEUR / fx[o.date].USDEUR) * 0.948 - 0.3;
    if (usd > 0) payouts.push({ date: d, amount: +usd.toFixed(2), currency: 'USD', eur: null, status: d > addDays(today, -2) ? 'in transit' : 'paid', method: 'Bank (next day)' });
  }

  const fixedCosts = [
    { name: 'Shopify Basic', category: 'Software', amount: 39, currency: 'USD', period: 'month', from: '2026-01-01' },
    { name: 'Klaviyo', category: 'Software', amount: 45, currency: 'USD', period: 'month', from: '2026-01-01' },
    { name: 'Revio checkout', category: 'Software', amount: 99, currency: 'USD', period: 'month', from: '2026-01-01' },
    { name: 'Zobi SMS', category: 'Software', amount: 29, currency: 'USD', period: 'month', from: '2026-01-01' },
    { name: 'Shopify apps (Parcel Panel, reviews)', category: 'Software', amount: 40, currency: 'USD', period: 'month', from: '2026-01-01' },
    { name: 'Google Workspace', category: 'Software', amount: 7, currency: 'EUR', period: 'month', from: '2026-01-01' },
    { name: 'Domain', category: 'Software', amount: 18, currency: 'EUR', period: 'year', from: '2026-01-01' },
    { name: 'Creatives / UGC', category: 'Marketing', amount: 450, currency: 'EUR', period: 'month', from: '2026-01-01' },
  ];

  const sources = [
    ['Shopify', 'demo'], ['Meta Ads', 'demo'], ['Whop', 'demo'], ['Klaviyo', 'demo'], ['Revio', 'demo'], ['Zobi', 'demo'], ['Parcel Panel', 'demo'], ['FX (ECB)', 'demo'],
  ].map(([name, status]) => ({ name, status, lastSync: now.toISOString() }));

  return {
    mode: 'demo', today, generatedAt: now.toISOString(), fx, orders, adInsights, sessions, fixedCosts, sources,
    klaviyo,
    whop: { currency: 'USD', balance: 4210.55, pending: 6890.2, reserve: 1200, nextPayout: { date: addDays(today, 3), amount: 3980 }, payouts: payouts.reverse(), requiredActions: [] },
    targets: { [today.slice(0, 7)]: { netSales: 36000, orders: 480, netProfit: 7500, mer: 2.6, roas: 1.9 } },
  };
}
