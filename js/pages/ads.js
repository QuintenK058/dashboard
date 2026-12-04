// Ads: campaign → ad set → ad tree with verdicts against the kill and test lines,
// fatigue flags, naming-convention breakdowns, Meta vs Shopify.
import { adTree, adBreakdown, metaVsShopify } from '../metrics.js';
import { fmt, div } from '../engine.js';
import { esc, tag, exportButtons, exportTable } from '../ui.js';

const collapsed = new Set();

export function renderAds(ctx) {
  const { state, model, view } = ctx;
  const tree = adTree(model, ctx.range, state.mode);
  const st = tree.store;
  const mvs = metaVsShopify(model, ctx.range);
  const e = (v) => fmt(v, 'money');
  const counts = { KILL: 0, WAIT: 0, OPTIMIZE: 0, SCALE: 0 };
  for (const a of tree.ads) counts[a.verdict]++;

  const meter = (x) => {
    const max = Math.max(x.testLine * 1.25, x.spend);
    const p = (v) => Math.min(100, (v / max) * 100);
    return `<div class="meter" title="Spend ${esc(e(x.spend))} · kill line ${esc(e(x.killLine))} · test budget ${esc(e(x.testLine))}"><i style="width:${p(x.spend)}%"></i><b style="left:${p(x.killLine)}%"></b><b class="t" style="left:${p(x.testLine)}%"></b></div>`;
  };
  const cols = (x, lvl) => `<td>${tag(x.verdict)}</td><td class="n">${esc(e(x.spend))}</td><td>${meter(x)}</td><td class="n">${x.purchases}</td><td class="n">${esc(e(x.cpa))}</td><td class="n">${esc(fmt(x.roas, 'x'))}</td><td class="n">${lvl === 3 ? esc(fmt(x.ber, 'x')) + (x.beSource !== 'store' ? ' <span class="sub" style="font-size:11px">' + esc(x.beSource) + '</span>' : '') : esc(fmt(st.ber, 'x'))}</td><td class="n">${esc(fmt(x.ctr, 'pct', { digits: 2 }))}</td><td class="n">${esc(e(x.cpm))}</td><td class="n">${esc(e(x.cpc))}</td><td class="n">${esc(fmt(x.frequency, 'num', { digits: 2 }))}</td><td class="n">${esc(fmt(x.hook, 'pct'))}</td><td class="n">${esc(fmt(x.hold, 'pct'))}</td><td class="n">${esc(e(x.costAtc))}</td><td class="n">${esc(e(x.costIc))}</td>`;

  let rowsHtml = '';
  for (const c of tree.campaigns) {
    const cOpen = !collapsed.has(c.id);
    rowsHtml += `<tr class="lvl1"><td><button class="tog" data-t="${esc(c.id)}" aria-expanded="${cOpen}" aria-label="Show or hide ${esc(c.name)}">${cOpen ? '▾' : '▸'}</button>${esc(c.name)}</td>${cols(c, 1)}<td></td></tr>`;
    if (!cOpen) continue;
    for (const s of c.children) {
      const sOpen = !collapsed.has(s.id);
      rowsHtml += `<tr class="lvl2"><td><button class="tog" data-t="${esc(s.id)}" aria-expanded="${sOpen}" aria-label="Show or hide ${esc(s.name)}">${sOpen ? '▾' : '▸'}</button>${esc(s.name)}</td>${cols(s, 2)}<td></td></tr>`;
      if (!sOpen) continue;
      for (const a of s.children) rowsHtml += `<tr class="lvl3"><td class="ad" title="${esc(a.reason)}">${esc(a.ad)}</td>${cols(a, 3)}<td>${a.flags.map((fl) => `<span class="flag">${esc(fl)}</span>`).join(' ')}</td></tr>`;
    }
  }

  const bd = (dim, title) => {
    const rows = adBreakdown(tree.ads, dim);
    return `<div class="card"><h4>${esc(title)}</h4><div class="scroll"><table class="stack"><thead><tr><th>${esc(title.replace('By ', ''))}</th><th class="n">Ads</th><th class="n">Spend</th><th class="n">ROAS</th><th class="n">CPA</th><th class="n">CTR</th><th class="n">Hook</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${esc(r.key)}</td><td class="n">${r.ads}</td><td class="n">${esc(e(r.spend))}</td><td class="n">${esc(fmt(r.roas, 'x'))}</td><td class="n">${esc(e(r.cpa))}</td><td class="n">${esc(fmt(r.ctr, 'pct', { digits: 2 }))}</td><td class="n">${esc(fmt(r.hook, 'pct'))}</td></tr>`).join('')}</tbody></table></div></div>`;
  };

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Ads, ${esc(ctx.rangeLabel)}</h3>
    <p class="sub">Meta spend in EUR (ad account currency) · verdicts use each ad’s own product break-even from its name, ad sets and campaigns use the store break-even · ${state.mode === 'real' ? 'Real' : 'Pure'}.</p>
    <div class="kpis">
      ${kpi('Spend', e(mvs.spend))}${kpi('ROAS (Meta)', fmt(div(mvs.metaValue, mvs.spend), 'x'))}${kpi('MER (Shopify)', fmt(st.mer, 'x'))}${kpi('CPA (Meta)', e(div(mvs.spend, mvs.metaPurchases)))}
      ${kpi('BE CPA (store)', e(st.beCpa))}${kpi('BER (store)', fmt(st.ber, 'x'))}${kpi('Scale ROAS (store)', fmt(st.scaleRoas, 'x'))}
      ${kpi('Verdicts', `<span class="up">${counts.SCALE} scale</span> · <span style="color:var(--warn)">${counts.OPTIMIZE} opt</span> · <span class="dn">${counts.KILL} kill</span> · ${counts.WAIT} wait`, true)}
    </div>
  </section>
  <section>
    <div class="bar-row"><button class="btn" id="expand">Expand all</button><button class="btn" id="collapse">Collapse to campaigns</button>${exportButtons('ads')}</div>
    <div class="tall"><table>
      <thead><tr><th>Campaign › ad set › ad</th><th>Verdict</th><th class="n">Spend</th><th>vs kill │ test</th><th class="n">Purch.</th><th class="n">CPA</th><th class="n">ROAS</th><th class="n">BER</th><th class="n">CTR</th><th class="n">CPM</th><th class="n">CPC</th><th class="n">Freq.</th><th class="n">Hook</th><th class="n">Hold</th><th class="n">Cost/ATC</th><th class="n">Cost/IC</th><th>Flags</th></tr></thead>
      <tbody id="tree">${rowsHtml || '<tr><td colspan="17">No ad spend in this range</td></tr>'}</tbody>
    </table></div>
    <p class="sub" style="margin-top:8px">Rules: KILL when spend ≥ ${model.s.killMult}× BE CPA with 0 purchases (red line), or ROAS &lt; BER at the ${model.s.testMult}× test budget (amber line). Between BER and Scale ROAS → OPTIMIZE, at or above Scale ROAS → SCALE, below the test budget → WAIT. Fatigue: frequency &gt; ${model.s.alerts.fatigueFrequency} or CTR down &gt; ${Math.round(model.s.alerts.fatigueCtrDrop * 100)}% vs the ad’s first 3 days.</p>
  </section>
  <section>
    <h3 class="page-h">Performance by creative element</h3>
    <p class="sub">Parsed from ad names [PRODUCT]_[ANGLE]_[HOOKTYPE]_[FORMAT]_[vN]</p>
    <div class="grid2">${bd('product', 'By product')}${bd('angle', 'By angle')}${bd('hook', 'By hook type')}${bd('format', 'By format')}</div>
  </section>
  <section>
    <h3 class="page-h">Meta-reported vs Shopify</h3>
    <p class="sub">Shopify is the source of truth. Over-attribution = Meta purchases vs Shopify orders that came from Meta (UTM / referrer).</p>
    <div class="card"><div class="scroll"><table class="stack"><thead><tr><th>Measure</th><th class="n">Meta</th><th class="n">Shopify</th><th class="n">Difference</th></tr></thead><tbody>
      <tr><td>Purchases from Meta</td><td class="n">${mvs.metaPurchases}</td><td class="n">${mvs.shopMetaOrders}</td><td class="n">${esc(fmt(mvs.overAttribution, 'pct'))}</td></tr>
      <tr><td>Revenue from Meta</td><td class="n">${esc(e(mvs.metaValue))}</td><td class="n">${esc(e(mvs.shopMetaRevenue))}</td><td class="n">${esc(fmt(div(mvs.metaValue - mvs.shopMetaRevenue, mvs.shopMetaRevenue), 'pct'))}</td></tr>
      <tr><td>All orders / net sales (MER base)</td><td class="n">–</td><td class="n">${mvs.shopOrders} · ${esc(e(mvs.shopNetSales))}</td><td class="n">–</td></tr>
      <tr><td>Return on spend</td><td class="n">${esc(fmt(div(mvs.metaValue, mvs.spend), 'x'))} ROAS</td><td class="n">${esc(fmt(div(mvs.shopNetSales, mvs.spend), 'x'))} MER</td><td class="n">–</td></tr>
    </tbody></table></div></div>
  </section></main>`;

  view.querySelector('#tree').addEventListener('click', (ev) => {
    const b = ev.target.closest('.tog');
    if (!b) return;
    const id = b.dataset.t;
    if (collapsed.has(id)) collapsed.delete(id);
    else collapsed.add(id);
    renderAds(ctx);
  });
  view.querySelector('#expand').addEventListener('click', () => {
    collapsed.clear();
    renderAds(ctx);
  });
  view.querySelector('#collapse').addEventListener('click', () => {
    for (const c of tree.campaigns) collapsed.add(c.id);
    renderAds(ctx);
  });
  view.querySelectorAll('[data-export=ads]').forEach((b) => b.addEventListener('click', () => exportTable('woodwhisk-ads-' + ctx.range.from + '-' + ctx.range.to,
    ['Campaign', 'Ad set', 'Ad', 'Verdict', 'Reason', 'Spend EUR', 'Purchases', 'Purchase value EUR', 'CPA', 'ROAS', 'BE CPA', 'BER', 'Scale ROAS', 'Impressions', 'Reach', 'Frequency', 'Clicks', 'CTR', 'CPM', 'CPC', 'LPV', 'ATC', 'Checkouts', 'Hook rate', 'Hold rate', 'Product', 'Angle', 'Hook', 'Format', 'Version', 'Flags'],
    tree.ads.map((a) => [a.campaign, a.adset, a.ad, a.verdict, a.reason, a.spend, a.purchases, a.purchaseValue, a.cpa, a.roas, a.beCpa, a.ber, a.scaleRoas, a.impressions, a.reach, a.frequency, a.clicks, a.ctr, a.cpm, a.cpc, a.lpv, a.atc, a.ic, a.hook, a.hold, a.parsed?.product, a.parsed?.angle, a.parsed?.hook, a.parsed?.format, a.parsed?.version, a.flags.join('; ')]), b.dataset.format)));
}

function kpi(label, value, html = false) {
  return `<article class="kpi"><div class="lbl"><span>${esc(label)}</span></div><div class="val" style="${html ? 'font-size:15px;white-space:normal' : ''}">${html ? value : esc(value)}</div></article>`;
}
