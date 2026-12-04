// Small SVG chart kit: drawn at real pixel size, redrawn on resize, hover tooltips.
// Charts receive already-computed series; they never compute business numbers.

const NS = 'http://www.w3.org/2000/svg';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function niceTicks(min, max, n = 4) {
  if (min === max) max = min + 1;
  const span = max - min;
  const step0 = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10));
  return out;
}

const shortDate = (d) => {
  const [, m, day] = d.split('-');
  return Number(day) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1];
};

// Mounts a chart into .fig element; draw(W,H) returns svg markup; hover(i) returns tooltip html.
function mount(fig, draw, { n, xAt, hover }) {
  fig.innerHTML = '<svg role="img"></svg><div class="tip" hidden></div>';
  const svg = fig.querySelector('svg');
  const tip = fig.querySelector('.tip');
  let geom = null;
  const render = () => {
    const W = fig.clientWidth;
    const H = fig.clientHeight;
    if (!W || !H) return;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const out = draw(W, H);
    svg.innerHTML = out.svg;
    geom = out;
  };
  const ro = new ResizeObserver(render);
  ro.observe(fig);
  render();
  if (!hover) return;
  const move = (e) => {
    if (!geom) return;
    const r = svg.getBoundingClientRect();
    const x = e.clientX - r.left;
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < n; i++) {
      const dx = Math.abs(geom.xAt(i) - x);
      if (dx < bd) {
        bd = dx;
        best = i;
      }
    }
    const cx = geom.xAt(best);
    let cross = svg.querySelector('.cross');
    if (!cross) {
      cross = document.createElementNS(NS, 'line');
      cross.setAttribute('class', 'cross');
      svg.appendChild(cross);
    }
    cross.setAttribute('x1', cx);
    cross.setAttribute('x2', cx);
    cross.setAttribute('y1', geom.top);
    cross.setAttribute('y2', geom.bottom);
    tip.innerHTML = hover(best);
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(4, cx + 12), r.width - tw - 4) + 'px';
    if (cx + 12 + tw > r.width) tip.style.left = Math.max(4, cx - tw - 12) + 'px';
    tip.style.top = '8px';
  };
  const leave = () => {
    tip.hidden = true;
    svg.querySelector('.cross')?.remove();
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', leave);
}

/**
 * Grouped bars (two money series) + one line on the same € axis.
 * data: [{date, a, b, line}], labels: {a, b, line}, fmt: value formatter
 */
export function barsAndLine(fig, data, { labels, fmt, fmtAxis }) {
  const vals = data.flatMap((d) => [d.a, d.b, d.line]).filter((v) => v != null);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(1, ...vals));
  const n = data.length;
  mount(fig, (W, H) => {
    const narrow = W < 520;
    const L = narrow ? 44 : 60;
    const R = 8;
    const T = 10;
    const B = 26;
    const pw = W - L - R;
    const ph = H - T - B;
    const y0 = ticks[0];
    const y1 = ticks[ticks.length - 1];
    const y = (v) => T + ph - ((v - y0) / (y1 - y0)) * ph;
    const band = pw / n;
    const xAt = (i) => L + band * (i + 0.5);
    const bw = Math.max(1, Math.min(14, (band - 4) / 2 - 1));
    let s = '';
    for (const t of ticks) {
      s += `<line class="grid${t === 0 ? ' zero' : ''}" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/>`;
      s += `<text class="ax" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${esc(fmtAxis(t))}</text>`;
    }
    const every = Math.ceil(n / (narrow ? 4 : 8));
    data.forEach((d, i) => {
      const cx = xAt(i);
      const z = y(0);
      for (const [k, cls, off] of [['a', 's1', -bw / 2 - 1], ['b', 's2', bw / 2 + 1]]) {
        const v = d[k] || 0;
        const top = Math.min(y(v), z);
        const h = Math.max(0.5, Math.abs(y(v) - z));
        s += `<rect class="${cls}" x="${cx + off - bw / 2}" y="${top}" width="${bw}" height="${h}" rx="${Math.min(3, bw / 3)}"/>`;
      }
      if ((i % every === 0 && n - 1 - i >= every / 2) || i === n - 1) s += `<text class="ax" x="${cx}" y="${H - 8}" text-anchor="middle">${shortDate(d.date)}</text>`;
    });
    const pts = data.map((d, i) => `${xAt(i)},${y(d.line ?? 0)}`).join(' ');
    s += `<polyline class="l3" points="${pts}"/>`;
    if (n <= 40) data.forEach((d, i) => (s += `<circle class="d3" cx="${xAt(i)}" cy="${y(d.line ?? 0)}" r="3"/>`));
    return { svg: s, xAt, top: T, bottom: T + ph };
  }, {
    n,
    hover: (i) => {
      const d = data[i];
      return `<b>${shortDate(d.date)}</b><span><i class="k s1"></i>${esc(labels.a)} <em>${esc(fmt(d.a))}</em></span><span><i class="k s2"></i>${esc(labels.b)} <em>${esc(fmt(d.b))}</em></span><span><i class="k l3"></i>${esc(labels.line)} <em>${esc(fmt(d.line))}</em></span>`;
    },
  });
}

/**
 * ROAS lines against the break-even band: below BER shaded "losing", BER→Scale "optimize".
 * data: [{date, mer, roas}], ber, scale constants for the period.
 */
export function roasBand(fig, data, { ber, scale, fmt }) {
  const vals = data.flatMap((d) => [d.mer, d.roas]).filter((v) => v != null);
  const hi = Math.max(3, ...(vals.length ? vals : [0]), (scale || 0) * 1.15);
  const ticks = niceTicks(0, Math.min(hi, 8));
  const n = data.length;
  mount(fig, (W, H) => {
    const narrow = W < 520;
    const L = 40;
    const R = narrow ? 8 : 92;
    const T = 10;
    const B = 26;
    const pw = W - L - R;
    const ph = H - T - B;
    const top = ticks[ticks.length - 1];
    const y = (v) => T + ph - (Math.min(v, top) / top) * ph;
    const xAt = (i) => L + (n === 1 ? pw / 2 : (pw * i) / (n - 1));
    let s = '';
    if (ber) s += `<rect class="zone-lose" x="${L}" y="${y(ber)}" width="${pw}" height="${T + ph - y(ber)}"/>`;
    if (ber && scale) s += `<rect class="zone-opt" x="${L}" y="${y(scale)}" width="${pw}" height="${y(ber) - y(scale)}"/>`;
    if (scale) s += `<rect class="zone-scale" x="${L}" y="${T}" width="${pw}" height="${y(scale) - T}"/>`;
    for (const t of ticks) {
      s += `<line class="grid" x1="${L}" x2="${L + pw}" y1="${y(t)}" y2="${y(t)}"/>`;
      s += `<text class="ax" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${t}x</text>`;
    }
    if (ber) s += `<line class="ref" x1="${L}" x2="${L + pw}" y1="${y(ber)}" y2="${y(ber)}"/>`;
    if (scale) s += `<line class="ref ref2" x1="${L}" x2="${L + pw}" y1="${y(scale)}" y2="${y(scale)}"/>`;
    if (!narrow) {
      if (ber) s += `<text class="lab" x="${L + pw + 6}" y="${y(ber) + 4}">BER ${ber.toFixed(2)}x</text>`;
      if (scale) s += `<text class="lab" x="${L + pw + 6}" y="${y(scale) + 4}">Scale ${scale.toFixed(2)}x</text>`;
    }
    const line = (k, cls) => {
      const pts = data.map((d, i) => (d[k] == null ? null : `${xAt(i)},${y(d[k])}`)).filter(Boolean).join(' ');
      return `<polyline class="${cls}" points="${pts}"/>`;
    };
    s += line('roas', 'l2');
    s += line('mer', 'l1');
    const every = Math.ceil(n / (narrow ? 4 : 8));
    data.forEach((d, i) => {
      if ((i % every === 0 && n - 1 - i >= every / 2) || i === n - 1) s += `<text class="ax" x="${xAt(i)}" y="${H - 8}" text-anchor="${i === n - 1 && n > 1 ? 'end' : 'middle'}">${shortDate(d.date)}</text>`;
    });
    const last = data[n - 1];
    if (!narrow && last?.mer != null) s += `<circle class="d1" cx="${xAt(n - 1)}" cy="${y(last.mer)}" r="4"/>`;
    return { svg: s, xAt, top: T, bottom: T + ph };
  }, {
    n,
    hover: (i) => {
      const d = data[i];
      return `<b>${shortDate(d.date)}</b><span><i class="k s1"></i>MER <em>${esc(fmt(d.mer))}</em></span><span><i class="k s2"></i>ROAS (Meta) <em>${esc(fmt(d.roas))}</em></span><span>BER <em>${esc(fmt(ber))}</em> · Scale <em>${esc(fmt(scale))}</em></span>`;
    },
  });
}

/** Horizontal waterfall drawn as HTML rows (responsive by construction). */
export function waterfallRows(el, steps, fmt) {
  let run = 0;
  const rows = steps.map((st) => {
    let a;
    let b;
    if (st.kind === 'total') {
      a = 0;
      b = st.value;
      run = st.value;
    } else {
      a = run;
      b = run + st.value;
      run = b;
    }
    return { ...st, a, b };
  });
  const lo = Math.min(0, ...rows.flatMap((r) => [r.a, r.b]));
  const hi = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  const pct = (v) => ((v - lo) / (hi - lo)) * 100;
  el.innerHTML = rows.map((r) => {
    const left = pct(Math.min(r.a, r.b));
    const width = Math.max(0.4, Math.abs(pct(r.b) - pct(r.a)));
    const cls = r.kind === 'total' ? (r.value >= 0 ? 'tot' : 'neg') : r.value < 0 ? 'out' : 'in';
    return `<div class="wf-row"><span class="wf-l">${esc(r.label)}</span><span class="wf-t"><i class="wf-zero" style="left:${pct(0)}%"></i><i class="wf-b ${cls}" style="left:${left}%;width:${width}%"></i></span><span class="wf-v ${r.value < 0 ? 'negv' : ''}">${esc(fmt(r.value))}</span></div>`;
  }).join('');
}


/**
 * Up to 3 lines on one axis. series: [{key, label, cls:'l1'|'l2'|'l3'}]; data: [{date, [key]: v}]
 * refs: [{value, label}] horizontal reference lines. xLabel(d) for non-date x values.
 */
export function lines(fig, data, { series, fmt, fmtAxis = fmt, refs = [], xLabel = (d) => shortDate(d.date), min0 = true }) {
  const vals = data.flatMap((d) => series.map((s) => d[s.key])).concat(refs.map((r) => r.value)).filter((v) => v != null && isFinite(v));
  const ticks = niceTicks(min0 ? Math.min(0, ...vals) : Math.min(...vals), Math.max(...(vals.length ? vals : [1])));
  const n = data.length;
  mount(fig, (W, H) => {
    const narrow = W < 520;
    const L = 52;
    const R = 12;
    const T = 10;
    const B = 26;
    const pw = W - L - R;
    const ph = H - T - B;
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const y = (v) => T + ph - ((v - lo) / (hi - lo || 1)) * ph;
    const xAt = (i) => L + (n === 1 ? pw / 2 : (pw * i) / (n - 1));
    let s = '';
    for (const t of ticks) {
      s += `<line class="grid${t === 0 ? ' zero' : ''}" x1="${L}" x2="${L + pw}" y1="${y(t)}" y2="${y(t)}"/>`;
      s += `<text class="ax" x="${L - 6}" y="${y(t) + 4}" text-anchor="end">${esc(fmtAxis(t))}</text>`;
    }
    for (const r of refs) {
      s += `<line class="ref" x1="${L}" x2="${L + pw}" y1="${y(r.value)}" y2="${y(r.value)}"/>`;
      s += `<text class="lab" x="${L + 4}" y="${y(r.value) - 5}">${esc(r.label)}</text>`;
    }
    for (const se of series) {
      const segs = [[]];
      data.forEach((d, i) => {
        if (d[se.key] == null) segs.push([]);
        else segs[segs.length - 1].push(`${xAt(i)},${y(d[se.key])}`);
      });
      for (const g of segs) if (g.length) s += `<polyline class="${se.cls}" points="${g.join(' ')}"/>`;
    }
    const every = Math.ceil(n / (narrow ? 4 : 8));
    data.forEach((d, i) => {
      const show = (i % every === 0 && (i === n - 1 || n - 1 - i >= every / 2)) || i === n - 1;
      if (show) s += `<text class="ax" x="${xAt(i)}" y="${H - 8}" text-anchor="${i === n - 1 && n > 1 ? 'end' : i === 0 ? 'start' : 'middle'}">${esc(xLabel(d))}</text>`;
    });
    return { svg: s, xAt, top: T, bottom: T + ph };
  }, {
    n,
    hover: (i) => {
      const d = data[i];
      return `<b>${esc(xLabel(d))}</b>` + series.map((se) => `<span><i class="k ${se.cls.replace('l', 's')}"></i>${esc(se.label)} <em>${esc(fmt(d[se.key]))}</em></span>`).join('');
    },
  });
}

export { esc, shortDate };
