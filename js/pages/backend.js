// Back-end: every connection in one place, Klaviyo email flows and the WoodWhisk Google Drive folder.
import { esc } from '../ui.js';
import { kpi, table } from './common.js';

const TAG = { ok: 'GO', error: 'KILL', waiting: 'WAIT', live: 'GO', draft: 'WAIT', manual: 'OPTIMIZE' };
const tag = (st, label = st) => `<span class="tag ${TAG[st] || 'WAIT'}">${esc(label)}</span>`;
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : null);
const link = (u, text) => (safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
const KIND = (m = '') => (m.includes('folder') ? 'Folder' : m.includes('document') ? 'Doc' : m.includes('spreadsheet') || m.includes('sheet') ? 'Sheet' : m.includes('presentation') ? 'Slides' : m.includes('pdf') ? 'PDF' : m.startsWith('image/') ? 'Image' : m.startsWith('video/') ? 'Video' : m.includes('markdown') || m.startsWith('text/') ? 'Text' : 'File');

// Folder path for each Drive item, from the folders in the same listing.
export function driveTree(files, rootId) {
  const folders = new Map(files.filter((f) => (f.mime || '').includes('folder')).map((f) => [f.id, f]));
  const path = (id) => {
    const out = [];
    for (let i = 0; id && id !== rootId && i < 10; i++) { const f = folders.get(id); if (!f) break; out.unshift(f.title); id = f.parent; }
    return out.join(' › ') || 'WoodWhisk';
  };
  return files.filter((f) => !(f.mime || '').includes('folder')).map((f) => ({ ...f, kind: KIND(f.mime), path: path(f.parent) }));
}

export function renderBackend(ctx) {
  const { view, raw } = ctx;
  const live = raw.mode === 'live';
  const sources = raw.sources || [];
  const flows = raw.klaviyo?.flowList || [];
  const files = driveTree(raw.drive || [], '1JMDECE2yfFsdaTBtxX21TQcaCrUs5poD');
  const folders = [...new Set(files.map((f) => f.path))];
  const ok = sources.filter((s) => s.status === 'ok').length;

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Back-end</h3>
    <p class="sub">Everything WoodWhisk runs on, read live through your Claude connectors each refresh. ${live ? '' : '<b>Demo mode:</b> switch to Live to load your real connections.'}</p>
    <div class="kpis">
      ${kpi('Connections working', ok + ' of ' + sources.length, { status: ok === sources.length ? 'good' : 'warn' })}
      ${kpi('Email flows live', flows.filter((f) => f.status === 'live').length + ' of ' + flows.length, { sub: 'Klaviyo' })}
      ${kpi('Drive files', String(files.length), { sub: folders.length + ' folders in WoodWhisk' })}
    </div>
  </section>
  <section><div class="card"><h4>Connections</h4>${table([
    { h: 'Source', f: (s) => s.name },
    { h: 'Status', raw: 1, f: (s) => tag(s.status, s.status === 'ok' ? 'connected' : s.status === 'waiting' ? 'not connected' : s.status) },
    { h: 'What it gives the dashboard', f: (s) => s.note || '' },
  ], sources, { empty: 'Switch to Live to see your connections' })}</div></section>
  <section><div class="card"><h4>Email flows (Klaviyo)</h4>${table([
    { h: 'Flow', raw: 1, f: (f) => link('https://www.klaviyo.com/flow/' + encodeURIComponent(f.id) + '/edit', f.name) },
    { h: 'Status', raw: 1, f: (f) => tag(f.status) },
    { h: 'Trigger', f: (f) => f.trigger },
    { h: 'Last changed', f: (f) => f.updated },
  ], [...flows].sort((a, b) => (a.status === b.status ? (a.name < b.name ? -1 : 1) : a.status === 'live' ? -1 : 1)), { empty: live ? 'No flows returned by Klaviyo' : 'Live mode only' })}</div></section>
  <section><div class="card"><h4>Google Drive › WoodWhisk</h4><p class="sub">Newest first. Open a file in Drive from its name.</p>${table([
    { h: 'File', raw: 1, f: (f) => link(f.url, f.title) },
    { h: 'Folder', f: (f) => f.path },
    { h: 'Type', f: (f) => f.kind },
    { h: 'Changed', f: (f) => f.modified },
  ], files.slice(0, 200), { empty: live ? 'No files found in the WoodWhisk folder' : 'Live mode only' })}</div></section>
  </main>`;
}
