// Small render helpers shared by the page modules.
import { esc } from '../ui.js';

export function kpi(label, value, { sub = '', status = '', html = false } = {}) {
  return `<article class="kpi ${status}"><div class="lbl"><span>${esc(label)}</span></div><div class="val${typeof value === 'string' && value.startsWith('(') ? ' negv' : ''}">${html ? value : esc(value)}</div>${sub ? `<div class="ctx">${html ? sub : esc(sub)}</div>` : ''}</article>`;
}

// cols: [{h, n?:bool (numeric), f:(row)=>string, raw?:bool (already html)}]
export function table(cols, rows, { empty = 'Nothing in this range', foot = null, cls = 'stack' } = {}) {
  const head = `<thead><tr>${cols.map((c) => `<th${c.n ? ' class="n"' : ''}>${esc(c.h)}</th>`).join('')}</tr></thead>`;
  const cell = (c, r) => {
    const v = c.f(r);
    return `<td${c.n ? ' class="n"' : ''} data-l="${esc(c.h)}">${c.raw ? v : esc(v)}</td>`;
  };
  const body = rows.length ? rows.map((r) => `<tr>${cols.map((c) => cell(c, r)).join('')}</tr>`).join('') : `<tr><td colspan="${cols.length}">${esc(empty)}</td></tr>`;
  const ft = foot ? `<tfoot><tr class="tot">${cols.map((c) => cell(c, foot)).join('')}</tr></tfoot>` : '';
  return `<div class="scroll"><table class="${cls}">${head}<tbody>${body}</tbody>${ft}</table></div>`;
}

export const legend = (items) => `<div class="legend">${items.map(([cls, l]) => `<span><i class="k ${cls}"></i>${esc(l)}</span>`).join('')}</div>`;
