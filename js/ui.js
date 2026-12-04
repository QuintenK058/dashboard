// Shared UI helpers: escaping, tags, export (CSV / XLSX via the downloads capability), drawer, toast.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const tag = (v) => `<span class="tag ${v.startsWith('DON') ? 'DONT' : v.split(' ')[0]}">${esc(v)}</span>`;

export function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

let dlPromise = null;
const downloads = () => {
  if (!dlPromise) dlPromise = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
  return dlPromise;
};

const csvCell = (v) => {
  if (v == null) return '';
  const s = typeof v === 'number' ? String(Math.round(v * 10000) / 10000) : String(v);
  return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

let xlsxLoading = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxLoading)
    xlsxLoading = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
      sc.onload = () => res(window.XLSX);
      sc.onerror = () => rej(new Error('Could not load the XLSX library'));
      document.head.appendChild(sc);
    });
  return xlsxLoading;
}

// header: [labels], rows: [[raw values]] (numbers stay numbers so spreadsheets can sum them)
export async function exportTable(filename, header, rows, format = 'csv') {
  const dl = await downloads();
  try {
    let data;
    if (format === 'xlsx') {
      const X = await loadXlsx();
      const ws = X.utils.aoa_to_sheet([header, ...rows]);
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, ws, 'Data');
      data = new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })]);
    } else {
      data = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    }
    if (!dl) {
      if (format === 'csv' && navigator.clipboard) {
        await navigator.clipboard.writeText(data);
        toast('Downloads are not available here: CSV copied to the clipboard');
      } else toast('Downloads are not available in this view');
      return;
    }
    await dl.save({ filename: filename + '.' + format, data });
    toast('Saved ' + filename + '.' + format);
  } catch (e) {
    if (e?.code === 'declined') return;
    toast('Export failed: ' + (e?.message || e?.code || 'unknown error'));
  }
}

export function exportButtons(id) {
  return `<button class="btn" data-export="${id}" data-format="csv">CSV</button><button class="btn" data-export="${id}" data-format="xlsx">XLSX</button>`;
}

export function openDrawer(title, html) {
  const d = document.getElementById('drawer');
  document.getElementById('drawerTitle').textContent = title;
  document.getElementById('drawerBody').innerHTML = html;
  if (!d.open) d.showModal();
}
globalThis.document?.getElementById('drawerClose')?.addEventListener('click', () => document.getElementById('drawer').close());
globalThis.document?.getElementById('drawer')?.addEventListener('click', (e) => {
  if (e.target.id === 'drawer') e.target.close();
});

export const infoIcon = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 7v4.5M8 4.6v.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
