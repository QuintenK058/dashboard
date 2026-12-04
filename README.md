# WoodWhisk Command Center

Finance & growth dashboard for WoodWhisk (woodwhisk.com). Runs as a **Claude artifact app**:
no hosting, no server, no API keys in code. Open it on claude.ai (phone or desktop), or install it
as a desktop app from the Claude desktop app.

Live preview: https://claude.ai/artifact/CkjLKdfwVsf324gvNxsnHg (private to the owner)

## Status
- [x] Metric engine + unit tests (incl. the 7-piece acceptance test)
- [x] Demo data (180 days, deterministic)
- [x] Overview page
- [x] P&L, Products, Ads (dark-blue theme)
- [x] Funnel, Customers & LTV, Email/SMS/upsells, Cash, Operations, Goals, Settings (saved privately per artifact)
- [x] Live mode: Shopify orders (since the acacia launch, 2026-11-26) + Revio checkouts through your Claude connectors
- [ ] Live Meta ads, Klaviyo flows, Whop payments (wired once each has real activity to check the data format against)

## Layout
| Path | What |
|---|---|
| `js/engine.js` | Pure business rules: COGS quantity pricing, FX, Whop fees, GST, unit economics (Pure/Real), decision rules, dates, formatting |
| `js/metrics.js` | Metric dictionary (formula + source per metric), daily facts, aggregation, alerts |
| `js/demo.js` | Demo data in the same shape the live connectors will produce |
| `js/charts.js` | SVG charts (render only, no business math) |
| `js/app.js` | Page shell and Overview |
| `js/pages/*.js` | P&L, Products, Ads pages |
| `js/ui.js` | Escaping, export (CSV/XLSX), drawer |
| `test/engine.test.js` | Unit tests (`npm test`, Node 20+, no dependencies) |
| `docs/PLAN.md` | Build plan |

## Run locally
```bash
npm test
```
```bash
python3 -m http.server 8080
```
Then open http://localhost:8080.

## Key definitions
- **Net sales** = gross sales + shipping protection − discounts − refunds (by refund date)
- **CM1** = net revenue (ex GST) − COGS − Whop fees − dispute fees
- **BER** (Real) = net sales ÷ CM1 · (Pure) = list price ÷ (list price − COGS)
- **Scale ROAS** = 1 ÷ (CM1% − 20%)
- **Break-even CPA** = CM1 per order · **Scale CPA** = BE CPA − 20% × revenue per order
- **MER** = Shopify net sales ÷ Meta spend (Shopify is the source of truth)
- Whop fee = 2.7% + 1.5% cross-border + 1% FX + US$0.30 (checked against the Whop account fee schedule)

Every metric's formula and source is in `METRICS` in `js/metrics.js` and shows in the UI behind ⓘ.

## Adding a new supplier price
Add a row to `SUPPLIER_PRICES` in `js/engine.js` with a new `from` date (it will move to Settings).
Older orders keep the price that was in effect on their order date.
