// Inbox: WoodWhisk mail (info@woodwhisk.com, forwarded into the connected Gmail). Read threads and write replies,
// which are saved as Gmail DRAFTS only. Sending happens in Gmail, where the sender address can be checked.
import { esc, toast, openDrawer } from '../ui.js';
import { kpi } from './common.js';
import { GMAIL, SHOP_EMAIL, obj, decodeEntities } from '../live.js';

const KIND = { customer: ['Customer', 'GO'], order: ['Order', 'OPTIMIZE'], shop: ['WoodWhisk', 'OPTIMIZE'], system: ['Service', 'WAIT'] };
const safeUrl = (u) => (typeof u === 'string' && u.startsWith('https://mail.google.com/') ? u : null);
const hoursAgo = (d, now) => (now - new Date(d).getTime()) / 36e5;
const when = (d) => { const t = new Date(d); return isNaN(t) ? '' : t.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

let filter = 'customer';

export function inboxStats(threads, now = Date.now()) {
  const cust = threads.filter((t) => t.kind === 'customer');
  return {
    customer: cust.length,
    unread: cust.filter((t) => t.unread).length,
    waiting24: cust.filter((t) => t.from.toLowerCase() !== SHOP_EMAIL && hoursAgo(t.date, now) > 24).length,
    orders: threads.filter((t) => t.kind === 'order').length,
    system: threads.filter((t) => t.kind === 'system').length,
  };
}

export function renderInbox(ctx) {
  const { view, raw } = ctx;
  const live = raw.mode === 'live';
  const threads = raw.inbox || [];
  const src = (raw.sources || []).find((s) => s.name === 'Gmail');
  const st = inboxStats(threads);
  const shown = filter === 'all' ? threads : threads.filter((t) => t.kind === filter);
  const now = Date.now();

  view.innerHTML = `<main class="wrap">
  <section>
    <h3 class="page-h">Inbox · ${esc(SHOP_EMAIL)}</h3>
    <p class="sub">WoodWhisk mail from the last 30 days, read through your Gmail connector. Replies are saved as <b>drafts</b> in Gmail; you check the sender (${esc(SHOP_EMAIL)}) and press Send there. Nothing is ever sent from this dashboard.
    ${!live ? '<br><b>Demo mode:</b> switch to Live to load your mail.' : src?.status === 'error' ? `<br><b>Gmail error:</b> ${esc(src.note)}` : ''}</p>
    <div class="kpis">
      ${kpi('Customer threads', String(st.customer), { sub: st.unread + ' unread' })}
      ${kpi('Waiting > 24 h', String(st.waiting24), { status: st.waiting24 ? 'warn' : 'good', sub: 'customer wrote last' })}
      ${kpi('Order notifications', String(st.orders), { sub: 'Shopify, via info@' })}
      ${kpi('From services', String(st.system), { sub: 'Whop, ShipBee, Meta, Google…' })}
    </div>
  </section>
  <section>
    <div class="bar-row" role="tablist">${[['customer', 'Customers'], ['order', 'Orders'], ['system', 'Services'], ['all', 'All']].map(([k, l]) => `<button class="btn${filter === k ? ' on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div class="tall"><table class="stack"><thead><tr><th>From</th><th>Subject</th><th>Received</th><th>Type</th><th></th></tr></thead><tbody>
    ${shown.length ? shown.map((t) => { const [lbl, cls] = KIND[t.kind] || KIND.system; const late = t.kind === 'customer' && hoursAgo(t.date, now) > 24; return `<tr data-id="${esc(t.id)}" class="${t.unread ? 'unread' : ''}"><td>${t.unread ? '<b>' : ''}${esc(t.fromName)}${t.unread ? '</b>' : ''}<div class="ctx">${esc(t.from)}</div></td><td>${esc(t.subject || '(no subject)')}${t.count > 1 ? ` <span class="flag">${t.count}</span>` : ''}<div class="ctx">${esc(t.snippet.slice(0, 140))}</div></td><td>${esc(when(t.date))}${late ? ' <span class="flag">&gt; 24 h</span>' : ''}</td><td><span class="tag ${cls}">${lbl}</span></td><td><button class="btn" data-open="${esc(t.id)}">Open</button></td></tr>`; }).join('') : `<tr><td colspan="5">${live ? 'No mail here. Is info@woodwhisk.com forwarding to this Gmail, with the WoodWhisk label?' : 'No mail in demo mode.'}</td></tr>`}
    </tbody></table></div>
  </section>
  <section>
    <h3 class="page-h">Setup</h3>
    <p class="sub">1. In <b>${esc(SHOP_EMAIL)}</b>: Settings → Forwarding and POP/IMAP → forward all mail to the Gmail you connected in Claude.<br>
    2. In that Gmail: a filter <i>To: ${esc(SHOP_EMAIL)}</i> → apply label <b>WoodWhisk</b>.<br>
    3. Settings → Accounts → <i>Send mail as</i> → add ${esc(SHOP_EMAIL)}, so you can pick it as the sender of a draft.</p>
  </section></main>`;

  view.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.f; renderInbox(ctx); }));
  view.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => openThread(ctx, threads.find((t) => t.id === b.dataset.open))));
}

async function mcpOf(ctx) {
  if (ctx.mcp) return ctx.mcp;
  return window.claude?.use ? window.claude.use('mcp') : null;
}

async function openThread(ctx, t) {
  if (!t) return;
  openDrawer(t.subject || '(no subject)', '<p class="sub">Loading thread…</p>');
  let full;
  try {
    const mcp = await mcpOf(ctx);
    full = obj((await mcp.callTool(GMAIL, 'get_thread', { threadId: t.id, messageFormat: 'PLAIN_TEXT' })).payload);
  } catch (e) {
    openDrawer(t.subject, `<p class="sub">Could not load this thread: ${esc(e?.message || e?.code || 'error')}</p>`);
    return;
  }
  const msgs = full?.messages || [];
  const last = msgs[msgs.length - 1] || {};
  // Reply to the last message not written by us; its sender comes from the full thread, never from the search preview.
  const theirs = [...msgs].reverse().find((m) => (m.sender || '').toLowerCase() !== SHOP_EMAIL) || last;
  const to = EMAIL.test(theirs.sender || '') ? theirs.sender : '';
  const canReply = t.kind === 'customer' && to;
  const subject = decodeEntities(theirs.subject || t.subject || '');
  const url = safeUrl(full?.viewUrl || t.url);
  openDrawer(subject || '(no subject)', `
    ${msgs.map((m) => `<article class="mail"><div class="ctx"><b>${esc(m.sender)}</b> · ${esc(when(m.date))}</div><pre class="mailbody">${esc((m.plaintextBody || decodeEntities(m.snippet || '')).slice(0, 6000))}</pre></article>`).join('')}
    ${url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener">Open in Gmail ↗</a></p>` : ''}
    ${canReply ? `<h4>Reply to ${esc(to)}</h4>
    <textarea id="replyBody" rows="8" style="width:100%" placeholder="Write your reply…"></textarea>
    <p class="sub">Saved as a draft in Gmail. Open it, check that the sender is ${esc(SHOP_EMAIL)}, then press Send.</p>
    <button class="btn on" id="saveDraft">Save as draft</button> <span id="draftOut"></span>`
    : '<p class="sub">No reply here: this is not a customer thread.</p>'}`);
  const btn = document.getElementById('saveDraft');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const body = document.getElementById('replyBody').value.trim();
    if (!body) return toast('Write a reply first');
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const mcp = await mcpOf(ctx);
      const d = obj((await mcp.callTool(GMAIL, 'create_draft', { to: [to], subject: /^re:/i.test(subject) ? subject : 'Re: ' + subject, body, replyToMessageId: theirs.id })).payload);
      const link = safeUrl(d?.viewUrl);
      document.getElementById('draftOut').innerHTML = link ? `Draft saved. <a href="${esc(link)}" target="_blank" rel="noopener">Open in Gmail and send ↗</a>` : 'Draft saved in Gmail (Drafts).';
      btn.textContent = 'Saved';
      toast('Draft saved in Gmail');
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Save as draft';
      document.getElementById('draftOut').textContent = 'Could not save: ' + (e?.message || e?.code || 'error');
    }
  });
}
