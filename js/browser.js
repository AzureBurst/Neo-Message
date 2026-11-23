// =====================================================================
//  Browser — opens the in-world web pages the GM builds in the page
//  editor (webedit.html). Addresses look like juniversity.edu/admissions
//  and can be shared anywhere as neo://juniversity.edu/admissions.
// =====================================================================

import { supa, requireProfile, ungate, mountCarrier, setClockSource, esc, toast, $, $$ } from './supa.js';
import { loadClock, storyNow } from './clock.js';
import { mountPage, cleanAddress, isAddress, isWebUrl } from './webpage.js';

const me = await requireProfile();
if (!me) throw new Error('redirecting');
await loadClock();
setClockSource(storyNow);
ungate();
mountCarrier($('#carrier'));
try { sessionStorage.setItem('neo.deep', '1'); sessionStorage.setItem('neo.lastApp', 'browser'); } catch {}

const body = $('#brBody'), addrIn = $('#brAddr');
let mounted = null, current = '', currentRow = null;

/* ------------------------------------------------------------------ */
/*  history (our own list, so back/forward buttons know what's there)   */
/* ------------------------------------------------------------------ */

const HK = 'neo.br.hist';
let H = (() => { try { return JSON.parse(sessionStorage.getItem(HK)) || { list: [], i: -1 }; } catch { return { list: [], i: -1 }; } })();
const saveH = () => { try { sessionStorage.setItem(HK, JSON.stringify(H)); } catch {} };
const urlFor = a => a ? `?u=${encodeURIComponent(a)}` : location.pathname;

function go(target, { replace = false } = {}) {
  const raw = String(target ?? '').trim();
  // Links to the phone's own apps (mail.html, instagrat.html?post=…).
  if (/^(app|home|instagrat|calendar|mail|flight|queree|journal|mytime)\.html(\?.*)?$/i.test(raw)) { location.href = raw; return; }
  if (isWebUrl(raw)) { window.open(raw, '_blank', 'noopener'); return; }
  const a = raw ? cleanAddress(raw) : '';
  if (a && !isAddress(a)) return render('', { search: raw });
  if (replace || H.list[H.i] === a) { H.list[H.i < 0 ? 0 : H.i] = a; if (H.i < 0) H.i = 0; history.replaceState({ i: H.i }, '', urlFor(a)); }
  else {
    H.list = H.list.slice(0, H.i + 1); H.list.push(a); H.i = H.list.length - 1;
    history.pushState({ i: H.i }, '', urlFor(a));
  }
  saveH(); render(a);
}

window.addEventListener('popstate', ev => {
  const i = ev.state?.i;
  if (typeof i === 'number' && H.list[i] !== undefined) H.i = i;
  else { const a = cleanAddress(new URLSearchParams(location.search).get('u') || ''); H.i = Math.max(0, H.list.lastIndexOf(a)); }
  saveH(); render(H.list[H.i] || '');
});

$('#brBack').addEventListener('click', () => history.back());
$('#brFwd').addEventListener('click', () => history.forward());
$('#brForm').addEventListener('submit', ev => { ev.preventDefault(); addrIn.blur(); go(addrIn.value); });
addrIn.addEventListener('focus', () => addrIn.select());

function paintNav() {
  $('#brBack').disabled = H.i <= 0;
  $('#brFwd').disabled = H.i >= H.list.length - 1;
  addrIn.value = current;
  const bm = bookmarks().some(b => b.a === current);
  $('#brStar').textContent = bm ? '★' : '☆';
  $('#brStar').classList.toggle('is-on', bm);
  $('#brStar').disabled = !current || !currentRow;
}

/* ------------------------------------------------------------------ */
/*  bookmarks (this device)                                            */
/* ------------------------------------------------------------------ */

const BK = `neo.bm.${me.id}`;
const bookmarks = () => { try { return JSON.parse(localStorage.getItem(BK)) || []; } catch { return []; } };
const setBookmarks = l => { try { localStorage.setItem(BK, JSON.stringify(l)); } catch {} };

$('#brStar').addEventListener('click', () => {
  if (!current || !currentRow) return;
  const l = bookmarks();
  const i = l.findIndex(b => b.a === current);
  if (i >= 0) { l.splice(i, 1); toast('Bookmark removed.', 'info'); }
  else { l.unshift({ a: current, t: currentRow.title || current }); toast('Bookmarked.', 'ok'); }
  setBookmarks(l.slice(0, 24)); paintNav();
});

/* ------------------------------------------------------------------ */
/*  menu                                                               */
/* ------------------------------------------------------------------ */

$('#brMore').addEventListener('click', ev => {
  ev.stopPropagation();
  const old = $('.br-menu'); if (old) { old.remove(); return; }
  const m = document.createElement('div');
  m.className = 'br-menu';
  m.innerHTML = [
    current && currentRow ? '<button data-m="copy">🔗 Copy link to share</button>' : '',
    current ? '<button data-m="reload">↻ Reload</button>' : '',
    '<button data-m="start">◎ Start page</button>',
    me.is_admin && current && currentRow ? '<button data-m="edit">✎ Edit this page</button>' : '',
    me.is_admin ? '<button data-m="new">＋ New page</button>' : '',
    me.is_admin ? '<button data-m="editor">▦ Page editor</button>' : '',
  ].join('');
  document.body.appendChild(m);
  const close = () => { m.remove(); document.removeEventListener('click', close); };
  setTimeout(() => document.addEventListener('click', close), 0);
  m.addEventListener('click', async e => {
    const k = e.target.closest('[data-m]')?.dataset.m;
    if (k === 'copy') {
      const link = `neo://${current}`;
      try { await navigator.clipboard.writeText(link); toast(`Copied ${link} — paste it in a chat or email.`, 'ok'); }
      catch { prompt('Copy this link:', link); }
    }
    if (k === 'reload') render(current);
    if (k === 'start') go('');
    if (k === 'edit') location.href = `webedit.html?page=${encodeURIComponent(current)}`;
    if (k === 'new') location.href = 'webedit.html?new=';
    if (k === 'editor') location.href = 'webedit.html';
    close();
  });
});

/* ------------------------------------------------------------------ */
/*  rendering                                                          */
/* ------------------------------------------------------------------ */

const COLORS = ['#E5512A', '#1F2A6B', '#2BC3B0', '#FF3B6B', '#8E5CF5', '#F08A24', '#1A1816', '#9A6B44'];
const hue = s => COLORS[[...String(s)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORS.length];
const ic = (a, t) => `<i style="background:${hue(a)}">${esc((t || a).trim().charAt(0).toUpperCase() || '◎')}</i>`;

function progress(on) {
  const p = $('#brProg');
  if (!p) return;
  p.style.width = on ? '70%' : '100%';
  if (!on) setTimeout(() => { p.style.transition = 'none'; p.style.width = '0'; requestAnimationFrame(() => { p.style.transition = ''; }); }, 250);
}

async function render(a, { search = '' } = {}) {
  mounted?.destroy(); mounted = null;
  current = a; currentRow = null;
  paintNav();
  body.scrollTop = 0;
  const prog = '<div class="br-progress" id="brProg"></div>';
  if (!a) {
    document.title = 'Browser';
    body.innerHTML = prog + await startPage(search);
    wireStart(search);
    return;
  }
  progress(true);
  const { data, error } = await supa.from('web_pages').select('*').eq('address', a).maybeSingle();
  if (current !== a) return;                 // they've moved on
  progress(false);
  if (error && /web_pages/.test(error.message)) {
    body.innerHTML = prog + lostPage(a, 'The Browser isn’t set up yet. The GM needs to run <b>sql/city-web.sql</b>.');
    return;
  }
  if (!data) { document.title = 'Page not found'; body.innerHTML = prog + lostPage(a); wireLost(a); return; }
  currentRow = data;
  document.title = data.title || a;
  paintNav();
  body.innerHTML = prog + '<div id="brPage"></div>';
  if (me.is_admin) {
    body.insertAdjacentHTML('afterbegin', `<div class="br-gm">${data.status !== 'live' ? '<span class="nn-tag draft">Draft — only you can see this</span>' : ''}
      <a class="btn btn-sm btn-ghost" href="webedit.html?page=${encodeURIComponent(a)}">✎ Edit page</a></div>`);
  }
  mounted = mountPage($('#brPage'), data.doc || {}, { onLink: go });
}

function lostPage(a, why = '') {
  return `<div class="nn"><section class="nn-card"><div class="nn-lost">
    <span class="nn-sticker">Signal lost</span>
    <h2>404</h2>
    <p>${why || `Nothing lives at <code>${esc(a)}</code>. Check the address, or the page may have been taken down.`}</p>
    <p class="nn-gm" style="justify-content:center">
      <button class="btn btn-sm btn-primary" data-go="">Back to start</button>
      ${me.is_admin && !why ? `<a class="btn btn-sm btn-ghost" href="webedit.html?new=${encodeURIComponent(a)}">＋ Make this page</a>` : ''}
    </p></div></section></div>`;
}
function wireLost() { $$('[data-go]', body).forEach(b => b.addEventListener('click', () => go(b.dataset.go))); }

async function startPage(search) {
  const { data, error } = await supa.from('web_pages').select('address, title, status, listed, updated_at').order('title');
  const all = (data || []).filter(p => me.is_admin || (p.status === 'live' && p.listed));
  const q = search.trim().toLowerCase();
  const hits = q ? all.filter(p => (p.title + ' ' + p.address).toLowerCase().includes(q)) : all;
  const bms = bookmarks();
  const row = p => `<button class="nn-row" data-go="${esc(p.address)}">${ic(p.address, p.title)}
      <span><b>${esc(p.title || p.address)}</b><small>${esc(p.address)}</small></span>
      ${p.status !== 'live' ? '<span class="nn-tag draft">Draft</span>' : p.listed ? '' : '<span class="nn-tag">Unlisted</span>'}</button>`;
  return `<div class="nn">
    <section class="nn-card">
      <div class="nn-brand"><h1>Neo<span>Net</span></h1><small>The city’s web</small></div>
      <form class="nn-search" id="nnSearch"><input id="nnQ" value="${esc(search)}" placeholder="Search pages, or type an address" autocomplete="off">
        <button class="btn btn-primary">Go</button></form>
    </section>
    ${bms.length && !q ? `<section class="nn-card"><div class="nn-strip">Bookmarks</div>
      <div class="nn-grid">${bms.map(b => `<button class="nn-bm" data-go="${esc(b.a)}">${ic(b.a, b.t)}<span>${esc(b.t)}</span></button>`).join('')}</div></section>` : ''}
    <section class="nn-card"><div class="nn-strip">${q ? `Results for “${esc(search)}”` : 'Directory'}</div>
      ${me.is_admin ? `<div class="nn-gm" style="margin-bottom:10px"><a class="btn btn-sm btn-primary" href="webedit.html?new=">＋ New page</a>
        <a class="btn btn-sm btn-ghost" href="webedit.html">▦ Page editor</a></div>` : ''}
      ${error ? '<p class="nn-empty">The Browser isn’t set up yet (sql/city-web.sql).</p>'
        : hits.length ? `<div class="nn-list">${hits.map(row).join('')}</div>`
        : `<p class="nn-empty">${q ? 'No pages match that. If you know the exact address, type it in the bar above.' : 'No pages yet.'}</p>`}
    </section>
  </div>`;
}

function wireStart() {
  $$('[data-go]', body).forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
  $('#nnSearch')?.addEventListener('submit', ev => { ev.preventDefault(); go($('#nnQ').value); });
}

/* ------------------------------------------------------------------ */

const first = cleanAddress(new URLSearchParams(location.search).get('u') || '');
if (H.list[H.i] === first) { history.replaceState({ i: H.i }, '', urlFor(first)); render(first); }
else go(first);
