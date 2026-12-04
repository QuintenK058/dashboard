# WoodWhisk Command Center — Build Plan (v1, for approval)

> **Update after review:** no hosting. The dashboard runs as a **Claude artifact app** (open on claude.ai on phone or desktop, installable as a desktop app). Live data comes through your Claude connectors (Shopify, Whop, Klaviyo, Revio, Meta via Adspirer) with your own logins, so no API keys or database are needed. Settings (COGS table, fixed costs, targets) are stored in the artifact's private storage. The Next.js / Supabase / Vercel parts below are dropped; the metric engine, data model, pages and rules stay as planned.
>
> Answers: shipping protection A$4.95 counts as revenue · Revio upsells are on the same order · Whop fee schedule confirmed (AU card 2.7% + 1.5% cross-border + 1% FX + US$0.30, dispute US$15) · fixed costs: later (demo values) · holder cost €0 for now · repo: QuintenK058/dashboard.


> Status: **plan only — no code written yet.** No existing `FOUNDER/OS` project was found in this workspace (it is empty), so this is a new project: `woodwhisk-command-center/`.

---

## 0. Acceptance test, checked by hand first

I worked the 7-piece example through the formulas before planning, because it pins down two definitions:

| | Pure | Real (Whop + WELCOME10) |
|---|---|---|
| Price | A$119.95 × 0.602 = **€72.21** | €72.21 × 0.90 = **€64.99** paid |
| COGS (UT7 × 1) | €19.28 | €19.28 |
| Whop fee | – | 5.2% × 64.99 + US$0.30 → **€3.64** (needs USD→EUR ≈ **0.86**) |
| BE CPA | 72.21 − 19.28 = **€52.93** | 64.99 − 19.28 − 3.64 = **€42.07** |
| BER | 72.21 ÷ 52.93 = **1.36x** | 64.99 ÷ 42.07 = **1.54x** |
| Scale ROAS (20%) | 1 ÷ (73.3% − 20%) = **1.88x** | 1 ÷ (64.7% − 20%) = **2.24x** |

What this pins down:
1. **The BER numerator is net revenue (after discount), not gross.** With gross revenue in the numerator, the Real BER would come out at 1.72x, not 1.54x. That fits how Meta works: Meta's purchase value is what the customer paid, so ROAS and BER have to use the same base. Engine definition: `BER = netRevenue ÷ CM1`, where `CM1 = netRevenue − COGS − fees (− GST)`. The "− discounts" in your formula is already inside netRevenue.
2. **The test needs a fixed USD→EUR rate.** €3.64 only comes out if US$0.30 ≈ €0.26 (rate 0.86). The unit test fixes AUD→EUR = 0.602 and USD→EUR = 0.86.
3. Whop's % fee is charged on the **amount paid** (after discount).

---

## 1. Architecture

```
┌────────────── Next.js 15 (App Router, TS) on Vercel ──────────────┐
│  app/(dash)/*  pages  ──►  server components / route handlers     │
│                              │                                    │
│                       lib/metrics/  (ONE module, pure functions)  │
│                              │                                    │
│                       lib/data/  repository (Drizzle)             │
│                              │                                    │
│     Postgres (Supabase)  ◄── or ──►  PGlite (in-process, demo)    │
│        ▲                                                          │
│  lib/sync/<source>.ts  ◄── /api/cron/sync (Vercel Cron, hourly)   │
│        ▲                                                          │
│  Shopify · Meta · Whop · Klaviyo · Revio · Zobi · ParcelPanel · FX │
└───────────────────────────────────────────────────────────────────┘
```

**Stack:** Next.js 15 + TypeScript · Tailwind + shadcn/ui · Recharts · **Drizzle ORM** (I picked it over Prisma because it stays close to SQL and handles the materialised aggregate tables and raw SQL views cleanly) · Supabase Postgres · Vercel Cron · Vitest for tests · Zod for validating every API payload · SheetJS for XLSX export.

**Demo mode with no setup:** `DATA_MODE=demo` runs the **same Drizzle schema and the same SQL** on **PGlite** (Postgres compiled to WASM, running in-process), seeded with about 180 days of realistic data. You can open every page with no database and no API keys, and demo numbers go through exactly the code path that real numbers will. `DATA_MODE=live` uses Supabase.

**Auth (single user):** one password stored as a bcrypt hash in `ADMIN_PASSWORD_HASH`, an iron-session signed cookie, and middleware that guards every route except `/login` and the cron endpoint. The cron endpoint is protected by `CRON_SECRET` instead.

**Layering rule (enforced by lint and code review):** components only format and render. Every number comes from `lib/metrics` through `lib/data/queries`. No arithmetic in `.tsx` files.

---

## 2. Data model (Postgres, all money stored in native currency as `numeric(14,4)`)

**Reference / settings (effective-dated)**
- `settings` — key/value JSON with `effective_from` (GST registered, holder cost, targets, thresholds, timezone, number format, base FX rate…)
- `supplier_items` — key (UT4, UT7…), name
- `supplier_prices` — item_key, qty (1–4), price_eur, **effective_from**, effective_to. Historical orders look up the price that was in effect on their order date.
- `variant_map` — shopify_variant_id → item_key, pieces_per_unit (e.g. "Servers · 3 sets" → SRV × 3), includes_holder (bool)
- `fixed_costs` — name, category, amount, currency, period (monthly/yearly/one-off), effective_from/to
- `targets` — month, revenue, orders, net_profit, roas, mer
- `fx_rates` — date, base, quote, rate, source (`ecb` | `manual`). A manual entry overrides ECB for that date.

**Raw synced data (one table per entity, keyed by source id, upserted)**
- `orders`, `order_lines`, `order_discounts`, `refunds`, `refund_lines`, `customers`, `fulfillments` (Shopify)
- `shop_sessions_daily` — date × device × landing_page: sessions, ATC, checkout, conversions (ShopifyQL)
- `meta_campaigns`, `meta_adsets`, `meta_ads`, `meta_insights_daily` (ad × date; all metrics, spend in EUR)
- `whop_payments` (with actual fee), `whop_refunds`, `whop_disputes`, `whop_payouts`, `whop_balance_snapshots`
- `klaviyo_flows`, `klaviyo_campaigns`, `klaviyo_daily` (flow/campaign × date: recipients, opens, clicks, conversions, revenue), `klaviyo_list_growth`
- `upsells` (source = revio | zobi, order_id, offered, accepted, revenue)
- `shipments` (tracking, carrier, status, shipped_at, delivered_at, exception)
- `sync_runs` — source, started/finished, status, rows, cursor, error

**Derived (precomputed for page loads under 1 s)**
- `order_economics` — one row per order: net revenue (AUD and EUR), GST, COGS EUR (holder included), fee EUR (actual or estimated, with a flag), discount, refund, CM1. Rebuilt for the affected orders after each sync, or after a COGS/settings change.
- `daily_facts` — date (in the reporting timezone) × dimension (store | product | campaign | adset | ad): every additive base measure (sums and counts only).
- Ratios (ROAS, BER, margin %, …) are **never stored**. They are always computed from summed base measures by `lib/metrics`, so day, week, month and custom ranges always agree with each other.

---

## 3. Metric engine (`lib/metrics/`)

- `definitions.ts` — registry: `{ id, label, formula (human-readable), sources[], unit, direction (higher-is-better?), compute(base) }`. UI tooltips read the formula and sources straight from here.
- `unitEconomics.ts` — per-unit/per-order Pure and Real: BE CPA, BER, Scale ROAS, Scale CPA, verdicts.
- `cogs.ts` — quantity pricing: price for the total qty of that item in the order. Above 4 pieces: `p4 + (q−4)·(p4−p3)`. Adds holder cost per 7-pc/10-pc set.
- `fees.ts` — actual Whop fee if available, otherwise `amount·(2.7%+1.5%+1%) + US$0.30·fx(USD→EUR, day)`; dispute fee US$15.
- `fx.ts` — `convert(amount, from, to, date)` using that day's rate (manual override first, then ECB, then the last known rate, flagged).
- `gst.ts` — `gst = audRevenue/11` if registered; rolling-12-month A$ turnover vs A$75k.
- `period.ts` — ranges, previous-period comparison (Δ abs, Δ %), day/week/month bucketing in the reporting timezone (weeks start Monday).
- `decisions.ts` — KILL / WAIT / OPTIMIZE / SCALE, product verdict (GO / UPSELL ONLY / DON'T ADVERTISE), fatigue flags.

### Core formulas (Real mode; Pure mode leaves out fees and discounts and uses list price)

| Metric | Definition |
|---|---|
| Gross sales | Σ line price × qty (AUD, converted at order-day FX) |
| Net sales | Gross − discounts − refunds |
| Net revenue | Net sales − GST (if registered) |
| COGS | Σ per order/item: supplier price(total qty, effective on order date) + holder × sets |
| CM1 | Net revenue − COGS − payment fees |
| CM2 | CM1 − ad spend |
| Net profit | CM2 − fixed costs (pro-rated per day: monthly ÷ days in month) |
| ROAS (Meta) | Meta purchase value ÷ spend |
| MER / blended ROAS | Shopify net sales ÷ total ad spend |
| **BER** | Net revenue ÷ CM1 (= 1 ÷ CM1%) |
| **Scale ROAS** | 1 ÷ (CM1% − target margin 20%) |
| BE CPA | CM1 per order (period average AOV) |
| Scale CPA | CM1 per order − 20% × net revenue per order |
| Blended CPA / nCAC | Spend ÷ Shopify orders / spend ÷ first-time customers |
| Headroom | ROAS ÷ BER − 1 |
| Kill line / test line | 2 × BE CPA / 3 × BE CPA |
| Hook / hold rate | 3 s views ÷ impressions / ThruPlays ÷ 3 s views |
| Break-even orders/day | Daily fixed costs ÷ (CM1 per order − CPA) |
| Refund rate | Refunds (by order date) ÷ net sales for the same orders |
| Chargeback rate | Disputes ÷ payments (count), alert > 0.5% |
| CAC payback | Days until cohort cumulative CM1 ≥ CAC |

The complete dictionary (all ~90 metrics from your brief) is written out in `docs/METRICS.md` and generated from `definitions.ts`, so the docs can't drift from the code.

### Unit tests (Vitest)
- 7-piece acceptance test, both Pure and Real (values in §0)
- COGS: every table cell, the >4 extrapolation, mixed orders, holder add-on, effective-date switch
- FX: day lookup, manual override, missing-day fallback
- GST: on/off, 1/11 extraction, rolling threshold, 80% alert
- Period: timezone day boundaries (Sydney DST), previous period, week/month bucketing
- Decision rules: every KILL/WAIT/OPTIMIZE/SCALE branch

---

## 4. Pages

`/` Overview · `/pnl` · `/products` · `/ads` · `/funnel` · `/customers` · `/retention-channels` (email, SMS & upsells) · `/cash` · `/ops` · `/goals` · `/settings`

- **Global bar:** date range (presets + custom) · compare toggle · EUR/AUD · Pure/Real · search (⌘K: order #, product, campaign, ad) · dark/light. State lives in the URL (so links are shareable) and in a cookie (so it persists across tabs).
- **Mobile-first:** KPI cards in 2 columns on phone; tables become cards, or scroll horizontally with a sticky first column; bottom tab bar for the five main pages.
- **Number formatting:** `€1,234.56` or `€1.234,56` (setting); negatives red with parentheses; zero shown as "–".
- Every chart and table has CSV/XLSX export. Every number has an ⓘ tooltip with its formula and source.

Page contents follow your brief §4 one-to-one. Overview leads with the status line:
`Profitable today: +€412 · ROAS 2.4x vs BER 1.54x → SCALE zone`.

---

## 5. Sync layer

- One module per source implementing `{ backfill(from), incremental(cursor), healthcheck() }`.
- Shared: retries with exponential backoff and jitter (honours 429 `Retry-After`), Zod validation, upserts, a `sync_runs` log, and a per-source lock.
- Schedules: Shopify and Meta hourly (Meta re-pulls the last 3 days, because attribution keeps updating), Whop hourly, Klaviyo/ParcelPanel every 3 h, FX daily at 17:00 CET (after the ECB publishes).
- If a source isn't connected, its cards show "Not connected → Settings" and every other page keeps working.
- Revio/Zobi: use an API if one exists, otherwise derive from Shopify order tags/line items plus a CSV importer.
- Meta timezone: read the ad account's `timezone_name`. If it differs from the reporting timezone, show a banner (Meta only reports daily in account time, so day-level alignment can't be exact).

---

## 6. Phases (I stop for your review after phase 4)

1. ✅ Plan (this doc)
2. Scaffold, schema, metric engine and unit tests (acceptance test green)
3. Demo seed (180 days: ~2–4k orders, 3 campaigns / 9 ad sets / 30 ads using your naming convention, Whop payouts, Klaviyo flows WW | 01–05, shipments with delays)
4. **Overview page → I send you a deployed preview or screenshots (phone + desktop) and wait for your go-ahead**
5. P&L → Products and scenario panel → Ads
6. Funnel, Customers/LTV, Email/SMS/Upsells, Cash, Ops, Goals, Settings
7. Alerts plus daily digest (email via Resend, or Telegram)
8. Real API connectors, one at a time, checked against the source dashboards
9. Deploy to Vercel + Supabase, README

---

## 7. Credentials I will need (later — kept in `.env.local`, with names listed in `.env.example`)

| Source | What | Notes |
|---|---|---|
| Supabase | `DATABASE_URL` (pooled), `DIRECT_URL` | New project in an EU or Sydney region |
| Shopify | Custom-app Admin API token for `c5w1wa-tz` | Scopes: `read_orders, read_all_orders, read_products, read_customers, read_discounts, read_fulfillments, read_reports, read_analytics` |
| Meta | System-user token (long-lived) + `act_…` ad account ID | `ads_read` permission |
| Whop | Company API key for `biz_EIFPfY6SCmtFSr` | Payments, payouts, disputes, balance (read) |
| Klaviyo | Private API key, read-only | Account `V7pmEn` |
| Revio | API key, if Revio offers one | Otherwise CSV/tags |
| Zobi | API key, if available | Otherwise CSV |
| Parcel Panel | API key | Otherwise Shopify fulfilments only |
| App | `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `CRON_SECRET` | I generate these |
| Optional | Resend API key / Telegram bot token + chat ID | Daily digest |
| FX | none | Frankfurter (ECB) is free and needs no key |

Never paste secrets into chat. I'll give you the exact `.env.local` template to fill in.

---

## 8. Open questions (defaults in **bold**; I'll use them if you don't answer)

1. **Shipping:** do customers pay shipping? (**assume free shipping; any shipping charged counts as revenue**)
2. **Revio upsells:** do accepted upsells show up in Shopify as extra line items on the same order, or as a separate order? Any tag? (**I'll detect both: tag `revio-upsell` or a line-item property**)
3. **Whop fee currency:** are customers charged in AUD through Whop, so the conversion fee always applies? (**yes, 5.2% + US$0.30 on every payment**)
4. **Fixed costs:** send me the list with amounts and currency. (**demo values until then**)
5. **Hosting:** Vercel **Pro** is needed for hourly cron (Hobby allows only daily). On Hobby I'd use a free GitHub Actions schedule to call the sync endpoint instead. Which plan are you on? (**GitHub Actions fallback**)
6. **Git:** this workspace isn't a git repo. Should I create a GitHub repo for it (name?), or keep it local for now? (**local git repo; push once you give me a remote**)
7. **Holder (HLD) supplier price:** unknown, so **€0** until you fill it in.
8. **Refund attribution in the P&L:** the default view is **by refund date** (cash view), with a toggle for by order date (cohort view).
