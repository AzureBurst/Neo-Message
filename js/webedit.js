// =====================================================================
//  Page editor (GM only) — a free-form canvas for the Browser's pages.
//
//  Drag boxes anywhere; pull the corner handles to resize and the round
//  handle to rotate. Everything else is in the panel on the right.
//  Pages are saved to web_pages (sql/city-web.sql) as a small JSON doc
//  that js/webpage.js draws.
//
//  Keys: arrows nudge (Shift = 10px) · Delete removes · Ctrl+D duplicates
//  · Ctrl+C / V copy and paste · Ctrl+Z / Ctrl+Shift+Z undo and redo ·
//  Ctrl+S saves · [ and ] move a box back or forward · Esc deselects.
//  Hold Alt while dragging to turn snapping off.
// =====================================================================

import { supa, requireProfile, ungate, esc, toast, $, $$, uploadFile, shrinkImage } from './supa.js';
import {
  PAGE_W, pageHtml, newEl, blankDoc, uid, FONTS, SWATCHES, PATTERNS, FRAMES, SHAPES, SHADOW_NAMES,
  cleanAddress, ADDRESS_RE,
} from './webpage.js';
import TEMPLATES, { strip, framed } from './webtemplates.js';
import { toolbarHtml, wireToolbar } from './richtext.js';

const me = await requireProfile();
if (!me) throw new Error('redirecting');
if (!me.is_admin) { location.replace('browser.html'); throw new Error('not admin'); }
ungate();
try { sessionStorage.setItem('neo.deep', '1'); sessionStorage.setItem('neo.lastApp', 'browser'); } catch {}

const S = {
  pages: [],
  page: null,           // { id, address, title, status, listed, doc }
  sel: null,            // selected box id
  zoom: 1, fitZoom: true,
  snap: true,
  dirty: false,
  hist: [], fut: [],
  clip: null,
  tab: 'add',
};

const doc = () => S.page?.doc;
const selEl = () => doc()?.els.find(e => e.id === S.sel) || null;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = v => Math.round(v * 10) / 10;

/* ------------------------------------------------------------------ */
/*  history                                                            */
/* ------------------------------------------------------------------ */

const snap = () => JSON.stringify({ doc: S.page.doc, row: rowBits() });
const rowBits = () => ({ address: S.page.address, title: S.page.title, status: S.page.status, listed: S.page.listed });
let histTimer = null;
function checkpoint(now = false) {
  if (!S.page) return;
  clearTimeout(histTimer);
  const push = () => {
    const s = snap();
    if (S.hist[S.hist.length - 1] === s) return;
    S.hist.push(s); if (S.hist.length > 120) S.hist.shift();
    S.fut = [];
    paintUndo();
  };
  now ? push() : (histTimer = setTimeout(push, 350));
}
function restore(s) {
  const o = JSON.parse(s);
  S.page.doc = o.doc; Object.assign(S.page, o.row);
  if (!doc().els.some(e => e.id === S.sel)) S.sel = null;
  dirty(); paintAll();
}
function undo() {
  if (S.hist.length < 2) return;
  S.fut.push(S.hist.pop());
  restore(S.hist[S.hist.length - 1]); paintUndo();
}
function redo() {
  const s = S.fut.pop(); if (!s) return;
  S.hist.push(s); restore(s); paintUndo();
}
function paintUndo() {
  $('#weUndo').disabled = S.hist.length < 2;
  $('#weRedo').disabled = !S.fut.length;
}
function dirty(on = true) {
  S.dirty = on;
  $('#weSave').textContent = on ? 'Save •' : 'Saved';
  $('#weSave').classList.toggle('is-dirty', on);
}

/* ------------------------------------------------------------------ */
/*  loading and saving                                                 */
/* ------------------------------------------------------------------ */

async function loadPages() {
  const { data, error } = await supa.from('web_pages')
    .select('id, address, title, status, listed, updated_at').order('address');
  if (error) {
    toast(/web_pages/.test(error.message) ? 'Run sql/city-web.sql in Supabase first.' : error.message, 'error');
    S.pages = [];
  } else S.pages = data || [];
}

async function openPage(address) {
  if (S.dirty && !confirm('You have unsaved changes on this page. Leave without saving?')) return false;
  const { data, error } = await supa.from('web_pages').select('*').eq('address', address).maybeSingle();
  if (error || !data) { toast('Couldn’t open that page.', 'error'); return false; }
  const d = data.doc && data.doc.els ? data.doc : blankDoc();
  S.page = { ...data, doc: d };
  S.sel = null; S.hist = []; S.fut = [];
  checkpoint(true); dirty(false);
  history.replaceState(null, '', `?page=${encodeURIComponent(address)}`);
  paintAll(); fitZoom();
  $('#weStage').scrollTop = 0;
  return true;
}

async function save() {
  if (!S.page) return;
  const address = cleanAddress(S.page.address);
  if (!ADDRESS_RE.test(address)) {
    toast('The address needs a dot, like juniversity.edu or shop.neo/menu (letters, numbers and - only).', 'error');
    return false;
  }
  const row = { address, title: S.page.title || '', status: S.page.status, listed: !!S.page.listed,
                doc: S.page.doc, updated_at: new Date().toISOString() };
  const q = S.page.id
    ? supa.from('web_pages').update(row).eq('id', S.page.id).select().single()
    : supa.from('web_pages').insert(row).select().single();
  const { data, error } = await q;
  if (error) {
    toast(error.code === '23505' ? 'Another page already uses that address.' : error.message, 'error');
    return false;
  }
  S.page.id = data?.id || S.page.id; S.page.address = address;
  dirty(false);
  history.replaceState(null, '', `?page=${encodeURIComponent(address)}`);
  await loadPages(); paintTop(); if (S.tab === 'pages') paintLeft();
  toast(S.page.status === 'live' ? 'Saved. Players can open it now.' : 'Saved as a draft (only you can see it).', 'ok');
  return true;
}

/* ------------------------------------------------------------------ */
/*  painting                                                           */
/* ------------------------------------------------------------------ */

function paintAll() { paintTop(); paintLeft(); paintCanvas(); paintRight(); paintUndo(); }

function paintTop() {
  const p = S.page;
  $('#weTitle').textContent = p ? (p.title || 'Untitled page') : 'No page open';
  $('#weAddr').textContent = p ? p.address : 'Pick or make a page';
  const st = $('#weStatus');
  st.hidden = !p;
  if (p) { st.textContent = p.status === 'live' ? 'Live' : 'Draft'; st.className = `we-status ${p.status}`; }
  $('#weGrid').classList.toggle('is-on', S.snap);
  $('#weZoomVal').textContent = `${Math.round(S.zoom * 100)}%`;
  ['#weSave', '#wePreview', '#weUndo', '#weRedo'].forEach(s => { $(s).disabled = !p; });
  if (p) dirty(S.dirty);
}

function paintCanvas() {
  const c = $('#weCanvas');
  if (!S.page) {
    c.innerHTML = `<div class="we-empty"><h2>Make a web page</h2>
      <p>Pages live in the Browser app at an address like <code>juniversity.edu</code>. Start from a template or a blank page.</p>
      <button class="btn btn-primary" data-act="newpage">＋ New page</button></div>`;
    return;
  }
  const d = doc(), z = S.zoom;
  c.innerHTML = `
    <div class="we-pagewrap" style="width:${PAGE_W * z}px;height:${d.h * z}px;--iz:${1 / z}">
      <div class="we-page" style="transform:scale(${z})">
        ${pageHtml(d, { edit: true })}
        <div class="we-guides"></div>
        <div class="we-sel" hidden>
          ${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(h => `<i class="we-h h-${h}" data-h="${h}"></i>`).join('')}
          <i class="we-h h-rot" data-h="rot" title="Rotate (Shift snaps to 15°)"></i>
          <b class="we-size"></b>
        </div>
      </div>
      <button class="we-hgrip" title="Drag to make the page longer or shorter">⇕ ${d.h}px</button>
    </div>`;
  paintSel();
}

function paintSel() {
  const box = $('.we-sel');
  if (!box) return;
  const e = selEl();
  $$('.wp-el.is-sel').forEach(n => n.classList.remove('is-sel'));
  if (!e) { box.hidden = true; return; }
  box.hidden = false;
  box.classList.toggle('is-locked', !!e.lock);
  Object.assign(box.style, { left: `${e.x}px`, top: `${e.y}px`, width: `${e.w}px`, height: `${e.h}px`,
    transform: e.r ? `rotate(${e.r}deg)` : '' });
  $('.we-size', box).textContent = `${Math.round(e.w)} × ${Math.round(e.h)}${e.r ? ` · ${Math.round(e.r)}°` : ''}${e.lock ? ' · 🔒' : ''}`;
  document.querySelector(`.wp-el[data-id="${CSS.escape(e.id)}"]`)?.classList.add('is-sel');
}

/** Update one box in place while dragging (no full repaint). */
function moveDom(e) {
  const n = document.querySelector(`.wp-el[data-id="${CSS.escape(e.id)}"]`);
  if (!n) return;
  Object.assign(n.style, { left: `${e.x}px`, top: `${e.y}px`, width: `${e.w}px`, height: `${e.h}px`,
    transform: e.r ? `rotate(${e.r}deg)` : '' });
  paintSel();
}

function select(id) {
  if (S.sel === id) return;
  S.sel = id;
  paintSel(); paintRight();
  if (S.tab === 'layers') paintLeft();
}

/* ------------------------------------------------------------------ */
/*  left panel: add / layers / pages                                   */
/* ------------------------------------------------------------------ */

const INK = '#1A1816', CREAM = '#EFE8D8', RED = '#E5512A', LIME = '#CFF23A';
const T = o => newEl('text', o), SH = o => newEl('shape', o), IM = o => newEl('image', o), BT = o => newEl('button', o);

const PRESETS = [
  ['Text', [
    ['Poster title', 'Aa', () => T({ text: 'Big Title', font: 'display', size: 44, h: 58, lh: 1, valign: 'middle' })],
    ['Sticker title', 'Aa', () => T({ text: 'Loud!!', font: 'display', size: 44, h: 60, color: '#FFFFFF', outline: true, lh: 1, valign: 'middle', r: -4 })],
    ['Heading', 'H', () => T({ text: 'Section heading', font: 'cond', size: 26, weight: 800, h: 38, lh: 1.1 })],
    ['Body text', '¶', () => T({ text: 'Write your paragraph here. Use **bold**, *italic*, {{red|colour}}, ==highlights== and [[boxed]] words.', size: 15, lh: 1.5, h: 110 })],
    ['Small print', 'ᵃ', () => T({ text: '* Small print goes here.', size: 11, color: '#6B645A', h: 30 })],
    ['Tag', '▭', () => T({ text: 'New in town', font: 'cond', size: 15, weight: 900, italic: true, upper: true, ls: .08, color: LIME, bg: INK, align: 'center', valign: 'middle', w: 170, h: 30, lh: 1 })],
    ['Dark card', '▣', () => T({ text: 'Something big\nis happening!', font: 'cond', size: 21, weight: 800, lh: 1.1, color: '#F3EEE3', bg: '#2E2B28', pad: 12, rad: 10, sh: 'hard', valign: 'middle', w: 200, h: 88 })],
    ['Note box', '✎', () => T({ text: 'A note with your ==key line== in it.', size: 13.5, lh: 1.45, bg: '#DDD5C5', rad: 10, pad: 11, w: 200, h: 110 })],
    ['“New!!” sticker', '★', () => T({ text: 'New!!', font: 'display', size: 34, color: '#FFFFFF', bg: RED, r: -8, sh: 'hard', align: 'center', valign: 'middle', outline: true, w: 112, h: 52, lh: 1 })],
    ['Quote', '❝', () => T({ text: '“A quote worth repeating.”', font: 'serif', size: 23, weight: 700, italic: true, lh: 1.2, h: 90 })],
  ]],
  ['Blocks', [
    ['Banner strip', '▬', (x, y) => strip(x, y, 310, 'Event')],
    ['Framed panel', '▢', (x, y) => framed(x, y, 342, 300)],
    ['Speech note', '💬', (x, y) => [
      IM({ x, y: y + 6, w: 66, h: 66, rad: 999, bw: 3, bc: INK, bg: '#F08A24' }),
      SH({ x: x + 76, y, w: 230, h: 104, shape: 'bubble', bg: '#9A6B44', rad: 16 }),
      T({ x: x + 90, y: y + 8, w: 208, h: 32, text: 'Hey, listen!', font: 'display', size: 24, italic: true, color: '#FFF6EA', lh: 1 }),
      T({ x: x + 90, y: y + 40, w: 206, h: 56, text: '(A friendly reminder goes here.)', size: 12.5, lh: 1.4, color: '#FFF1E2' }),
    ]],
  ]],
  ['Pictures', [
    ['Picture', '🖼', () => IM({ h: 220 })],
    ['Photo print', '▯', () => IM({ frame: 'polaroid', w: 200, h: 220, r: -2 })],
    ['Pinned photo', '📌', () => IM({ frame: 'pin', bg: '#FBFAF6', pad: 7, sh: 'soft', w: 160, h: 160, r: -3 })],
    ['Taped photo', '▤', () => IM({ frame: 'tape', bw: 3, bc: INK, w: 220, h: 170, r: 1.5 })],
    ['Cut-out sticker', '✂', () => IM({ frame: 'sticker', fit: 'contain', bg: '', w: 180, h: 180 })],
    ['Round avatar', '●', () => IM({ rad: 999, bw: 3, bc: INK, w: 80, h: 80 })],
    ['Screen', '▣', () => IM({ frame: 'screen', w: 200, h: 260 })],
  ]],
  ['Shapes', [
    ['Rectangle', '■', () => SH({ shape: 'rect' })],
    ['Circle', '●', () => SH({ shape: 'ellipse', w: 120, h: 120, bg: LIME })],
    ['Starburst', '✸', () => SH({ shape: 'burst', w: 130, h: 130, bg: '#FF3B6B' })],
    ['Speech bubble', '💬', () => SH({ shape: 'bubble', w: 230, h: 100, bg: '#FFFFFF', rad: 16 })],
    ['Ribbon', '🎀', () => SH({ shape: 'ribbon', h: 40, bg: RED })],
    ['Slanted bar', '▱', () => SH({ shape: 'slant', h: 40, bg: INK })],
    ['Line', '—', () => SH({ shape: 'line', h: 3, bg: INK })],
    ['Hazard band', '▧', () => SH({ shape: 'rect', h: 24, w: 390, x: 0, bg: '#FFC93C', pat: 'stripes' })],
    ['Halftone block', '⣿', () => SH({ shape: 'rect', bg: '#FF3B6B', pat: 'dots', rad: 14 })],
  ]],
  ['Buttons', [
    ['Pill button', '⬭', () => BT({ w: 180 })],
    ['Block button', '▭', () => BT({ w: 180, rad: 6, sh: 'hard', bg: RED })],
    ['Text link', '↗', () => T({ text: 'Read more →', font: 'cond', size: 17, weight: 800, upper: true, ls: .06, color: RED, w: 160, h: 28 })],
  ]],
];

function paintLeft() {
  const L = $('#weLeft');
  const tabs = `<nav class="we-tabs">${[['add', 'Add'], ['layers', 'Layers'], ['pages', 'Pages']]
    .map(([k, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'is-on' : ''}">${l}</button>`).join('')}</nav>`;
  let body = '';
  if (S.tab === 'add') {
    body = S.page ? PRESETS.map(([g, items]) => `<h4>${g}</h4><div class="we-presets">${items.map(([n, ic], i) =>
      `<button class="we-pre" data-pre="${esc(g)}|${i}" title="Add ${esc(n)}"><i>${ic}</i><span>${esc(n)}</span></button>`).join('')}</div>`).join('')
      + `<h4>Template</h4><button class="btn btn-ghost btn-sm we-wide" data-act="template">Start over from a template…</button>
         <p class="we-tip">Tip: paste a picture (Ctrl+V) or drop one on the page to add it.</p>`
      : '<p class="we-tip">Open or make a page first.</p>';
  } else if (S.tab === 'layers') {
    const els = doc()?.els || [];
    body = els.length ? `<p class="we-tip">Top of the list is on top of the page.</p><div class="we-layers">${[...els].reverse().map(e => `
      <button class="we-layer ${e.id === S.sel ? 'is-on' : ''}" data-layer="${esc(e.id)}">
        <i>${{ text: 'T', image: '🖼', shape: '■', button: '⬭' }[e.t]}</i>
        <span>${esc(layerName(e))}</span>
        <em data-locktog="${esc(e.id)}" title="${e.lock ? 'Unlock' : 'Lock'}">${e.lock ? '🔒' : '🔓'}</em>
      </button>`).join('')}</div>` : '<p class="we-tip">Nothing on this page yet.</p>';
  } else {
    body = `<button class="btn btn-primary btn-sm we-wide" data-act="newpage">＋ New page</button>
      <div class="we-plist">${S.pages.map(p => `
        <button class="we-prow ${S.page?.id === p.id ? 'is-on' : ''}" data-open="${esc(p.address)}">
          <b>${esc(p.title || 'Untitled')}</b><small>${esc(p.address)}</small>
          <span class="nn-tag ${p.status === 'live' ? '' : 'draft'}">${p.status === 'live' ? 'Live' : 'Draft'}</span>
        </button>`).join('') || '<p class="we-tip">No pages yet.</p>'}</div>`;
  }
  L.innerHTML = tabs + `<div class="we-lbody">${body}</div>`;
}

function layerName(e) {
  if (e.t === 'text' || e.t === 'button') return (e.text || '').replace(/[*_~=[\]{}|]/g, '').replace(/\s+/g, ' ').slice(0, 34) || 'Text';
  if (e.t === 'image') return e.src ? 'Picture' : 'Empty picture';
  return SHAPES[e.shape] || 'Shape';
}

$('#weLeft').addEventListener('click', async ev => {
  const t = ev.target;
  const tab = t.closest('[data-tab]');
  if (tab) { S.tab = tab.dataset.tab; paintLeft(); return; }
  const lt = t.closest('[data-locktog]');
  if (lt) {
    ev.stopPropagation();
    const e = doc().els.find(x => x.id === lt.dataset.locktog);
    if (e) { e.lock = !e.lock; changed(); paintLeft(); }
    return;
  }
  const lay = t.closest('[data-layer]');
  if (lay) { select(lay.dataset.layer); scrollToSel(); return; }
  const pre = t.closest('[data-pre]');
  if (pre) { addPreset(...pre.dataset.pre.split('|')); return; }
  const open = t.closest('[data-open]');
  if (open) { openPage(open.dataset.open).then(ok => ok && paintLeft()); return; }
  const act = t.closest('[data-act]');
  if (act) runAct(act.dataset.act);
});
$('#weCanvas').addEventListener('click', ev => {
  const act = ev.target.closest('[data-act]');
  if (act) runAct(act.dataset.act);
});

/** Where new boxes land: the middle of what's on screen. */
function dropPoint(w = 310, h = 60) {
  const st = $('#weStage'), pg = $('.we-page');
  if (!pg) return { x: 40, y: 40 };
  const r = pg.getBoundingClientRect(), sr = st.getBoundingClientRect();
  const cy = ((sr.top + sr.height / 2) - r.top) / S.zoom;
  return { x: Math.round((PAGE_W - w) / 2), y: Math.round(clamp(cy - h / 2, 0, doc().h - h)) };
}

function addEls(list) {
  list = Array.isArray(list) ? list : [list];
  doc().els.push(...list);
  S.sel = list[list.length - 1].id;
  changed(true); paintCanvas(); paintRight(); if (S.tab === 'layers') paintLeft();
}

function addPreset(group, i) {
  const fn = PRESETS.find(([g]) => g === group)[1][+i][2];
  const probe = fn(0, 0);
  if (Array.isArray(probe)) {
    const w = Math.max(...probe.map(e => e.x + e.w)), h = Math.max(...probe.map(e => e.y + e.h));
    const p = dropPoint(w, h);
    addEls(fn(p.x, p.y));
  } else {
    const p = dropPoint(probe.w, probe.h);
    if (probe.x === 0 && probe.w >= PAGE_W) p.x = 0;
    probe.x = p.x; probe.y = p.y;
    addEls(probe);
  }
}

function scrollToSel() {
  const e = selEl(), st = $('#weStage'), pg = $('.we-page');
  if (!e || !pg) return;
  const top = pg.getBoundingClientRect().top - st.getBoundingClientRect().top + st.scrollTop;
  st.scrollTo({ top: top + e.y * S.zoom - st.clientHeight / 3, behavior: 'smooth' });
}

/* ------------------------------------------------------------------ */
/*  right panel: inspector                                             */
/* ------------------------------------------------------------------ */

const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${String(v) === k ? 'selected' : ''}>${esc(l)}</option>`).join('');
const num = (label, k, v, { step = 1, min = '', max = '', scope = '' } = {}) =>
  `<label class="we-num"><span>${label}</span><input type="number" data-k="${k}" ${scope ? `data-scope="${scope}"` : ''} value="${round(+v || 0)}" step="${step}" min="${min}" max="${max}"></label>`;
const tog = (label, k, v, scope = '') =>
  `<button type="button" class="we-tog ${v ? 'is-on' : ''}" data-tog="${k}" ${scope ? `data-scope="${scope}"` : ''}>${label}</button>`;

function colorField(label, k, v, { none = true, scope = '' } = {}) {
  const hex = /^#[0-9a-f]{6}$/i.test(v || '') ? v : '#000000';
  const sc = scope ? `data-scope="${scope}"` : '';
  return `<div class="we-f"><label>${label}</label>
    <div class="we-color">
      <input type="color" data-k="${k}" ${sc} value="${hex}">
      <input class="mono we-hex" data-k="${k}" ${sc} value="${esc(v || '')}" placeholder="${none ? 'none' : '#000000'}" maxlength="9">
      ${none ? `<button type="button" class="we-mini" data-clear="${k}" ${sc} title="No colour">∅</button>` : ''}
    </div>
    <div class="we-sw">${SWATCHES.map(([c, n]) => `<button type="button" data-sw="${k}" ${sc} data-c="${c}" title="${n}" style="background:${c}" class="${(v || '').toUpperCase() === c ? 'is-on' : ''}"></button>`).join('')}</div>
  </div>`;
}

function paintRight() {
  const R = $('#weRight');
  if (!S.page) { R.innerHTML = ''; return; }
  const e = selEl();
  if (!e) { R.innerHTML = pagePanel(); wireRight(); return; }
  const isText = e.t === 'text' || e.t === 'button';
  R.innerHTML = `
    <div class="we-ihead">
      <b>${{ text: 'Text', image: 'Picture', shape: SHAPES[e.shape] || 'Shape', button: 'Button' }[e.t]}</b>
      <span class="grow"></span>
      <button class="we-mini" data-act="dup" title="Duplicate (Ctrl+D)">⧉</button>
      <button class="we-mini" data-act="lock" title="${e.lock ? 'Unlock' : 'Lock in place'}">${e.lock ? '🔒' : '🔓'}</button>
      <button class="we-mini danger" data-act="del" title="Delete (Del)">🗑</button>
    </div>
    <div class="we-sec">
      <div class="we-layerbtns">
        <button class="we-mini" data-act="back" title="Send to back">⤓ Back</button>
        <button class="we-mini" data-act="down" title="Send backward ([)">↓</button>
        <button class="we-mini" data-act="up" title="Bring forward (])">↑</button>
        <button class="we-mini" data-act="front" title="Bring to front">⤒ Front</button>
        <button class="we-mini" data-act="hcenter" title="Centre on the page">⇔ Centre</button>
      </div>
      <div class="we-nums">${num('X', 'x', e.x)}${num('Y', 'y', e.y)}${num('W', 'w', e.w, { min: 4 })}${num('H', 'h', e.h, { min: 2 })}${num('↻', 'r', e.r, { min: -360, max: 360 })}</div>
    </div>

    ${isText ? `<div class="we-sec"><h5>${e.t === 'button' ? 'Label' : 'Text'}</h5>
      ${toolbarHtml(['bold', 'italic', 'strike', 'link', 'ul', 'ol', 'quote'])}
      <textarea id="weText" data-k="text" rows="${e.t === 'button' ? 2 : 6}">${esc(e.text)}</textarea>
      <div class="we-marks">
        <button type="button" data-wrap="{{red|,}}" title="Red words"><span style="color:#E5512A">A</span></button>
        <button type="button" data-wrap="{{teal|,}}" title="Teal words"><span style="color:#1FA696">A</span></button>
        <button type="button" data-wrap="{{lime|,}}" title="Lime words"><span style="color:#9DBE12">A</span></button>
        <button type="button" data-wrap="{{pink|,}}" title="Pink words"><span style="color:#FF3B6B">A</span></button>
        <button type="button" data-wrap="==,==" title="Highlighter"><span class="wp-hl">ab</span></button>
        <button type="button" data-wrap="[[,]]" title="Boxed red"><span class="wp-boxhl">ab</span></button>
      </div>
      <div class="we-row"><label class="we-f grow"><span>Font</span><select data-k="font">${opt(Object.fromEntries(Object.entries(FONTS).map(([k, f]) => [k, f.label])), e.font)}</select></label>
        ${num('Size', 'size', e.size, { min: 6, max: 200, step: .5 })}</div>
      <div class="we-row">
        <label class="we-f grow"><span>Weight</span><select data-k="weight">${opt({ 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' }, e.weight)}</select></label>
        ${num('Line', 'lh', e.lh, { step: .05, min: .6, max: 3 })}${num('Space', 'ls', e.ls, { step: .01, min: -.2, max: 1 })}
      </div>
      <div class="we-row we-seg">
        ${['left', 'center', 'right'].map(a => `<button type="button" data-set="align" data-v="${a}" class="${e.align === a ? 'is-on' : ''}" title="Align ${a}">${{ left: '⯇', center: '≡', right: '⯈' }[a]}</button>`).join('')}
        <span class="we-gap"></span>
        ${['top', 'middle', 'bottom'].map(a => `<button type="button" data-set="valign" data-v="${a}" class="${(e.valign || 'top') === a ? 'is-on' : ''}" title="${a}">${{ top: '⤒', middle: '⇕', bottom: '⤓' }[a]}</button>`).join('')}
      </div>
      <div class="we-row">${tog('ABC', 'upper', e.upper)}${tog('<i>I</i>', 'italic', e.italic)}${tog('Outline', 'outline', e.outline)}</div>
      ${colorField('Text colour', 'color', e.color, { none: false })}
    </div>` : ''}

    ${e.t === 'image' ? `<div class="we-sec"><h5>Picture</h5>
      ${e.src ? `<img class="we-thumb" src="${esc(e.src)}" alt="">` : ''}
      <div class="we-row"><button class="btn btn-sm btn-primary" data-act="upload">⬆ Upload</button>
        ${e.src ? '<button class="btn btn-sm btn-ghost" data-act="noimg">Remove</button>' : ''}</div>
      <label class="we-f"><span>…or a picture link</span><input data-k="src" value="${esc(e.src)}" placeholder="https://…"></label>
      <label class="we-f"><span>Fit</span><select data-k="fit">${opt({ cover: 'Fill the box (crop)', contain: 'Show all of it' }, e.fit)}</select></label>
    </div>` : ''}

    ${e.t === 'shape' ? `<div class="we-sec"><h5>Shape</h5>
      <label class="we-f"><select data-k="shape">${opt(SHAPES, e.shape)}</select></label></div>` : ''}

    <div class="we-sec"><h5>Box</h5>
      ${colorField(e.t === 'shape' ? 'Fill' : 'Background', 'bg', e.bg)}
      <div class="we-row">${num('Border', 'bw', e.bw, { min: 0, max: 30 })}${num('Corners', 'rad', e.rad, { min: 0, max: 999 })}${num('Padding', 'pad', e.pad, { min: 0, max: 80 })}</div>
      ${e.bw > 0 ? colorField('Border colour', 'bc', e.bc, { none: false }) : ''}
      <div class="we-row">
        <label class="we-f grow"><span>Shadow</span><select data-k="sh">${opt(SHADOW_NAMES, e.sh)}</select></label>
        <label class="we-f grow"><span>Frame</span><select data-k="frame">${opt(FRAMES, e.frame)}</select></label>
      </div>
      <div class="we-row">
        <label class="we-f grow"><span>Texture</span><select data-k="pat">${opt(PATTERNS, e.pat)}</select></label>
        <label class="we-f grow"><span>Opacity</span><input type="range" data-k="op" min="0.05" max="1" step="0.05" value="${e.op ?? 1}"></label>
      </div>
    </div>

    <div class="we-sec"><h5>Link</h5>
      <input data-k="link" list="weAddrs" value="${esc(e.link)}" placeholder="juniversity.edu/admissions or https://…">
      <datalist id="weAddrs">${S.pages.map(p => `<option value="${esc(p.address)}">${esc(p.title)}</option>`).join('')}</datalist>
      <p class="we-tip">Tapping this box opens the page. Leave empty for no link.</p>
    </div>`;
  wireRight();
}

function pagePanel() {
  const p = S.page, d = p.doc;
  return `
    <div class="we-ihead"><b>Page</b><span class="grow"></span>
      <button class="we-mini" data-act="duppage" title="Copy this page to a new address">⧉ Copy</button>
      <button class="we-mini danger" data-act="delpage" title="Delete this page">🗑</button></div>
    <div class="we-sec">
      <label class="we-f"><span>Address</span><input class="mono" data-k="address" data-scope="row" value="${esc(p.address)}" placeholder="juniversity.edu/admissions"></label>
      <label class="we-f"><span>Title (shown in the Browser)</span><input data-k="title" data-scope="row" value="${esc(p.title)}" maxlength="120"></label>
      <div class="we-row we-seg">
        <button type="button" data-set="status" data-scope="row" data-v="draft" class="${p.status !== 'live' ? 'is-on' : ''}">Draft</button>
        <button type="button" data-set="status" data-scope="row" data-v="live" class="${p.status === 'live' ? 'is-on' : ''}">Live</button>
        <span class="we-gap"></span>
        ${tog('Listed in directory', 'listed', p.listed, 'row')}
      </div>
      <p class="we-tip">${p.status === 'live' ? 'Players can open this page.' : 'Only you can see drafts.'} Unlisted pages only open from a link or by typing the address.</p>
    </div>
    <div class="we-sec"><h5>Background</h5>
      ${num('Page length', 'h', d.h, { min: 300, max: 20000, step: 10, scope: 'page' })}
      ${colorField('Colour', 'bg', d.bg, { none: false, scope: 'page' })}
      <label class="we-f"><span>Texture</span><select data-k="pattern" data-scope="page">${opt(PATTERNS, d.pattern)}</select></label>
      <div class="we-row"><button class="btn btn-sm btn-ghost" data-act="bgupload">⬆ Background picture</button>
        ${d.bgImg ? '<button class="btn btn-sm btn-ghost" data-act="nobg">Remove</button>' : ''}</div>
    </div>
    <div class="we-sec"><h5>How to</h5>
      <p class="we-tip">Add boxes from the left. Drag to move, pull the corners to resize, and use the round handle to rotate.
      Click empty page to see these settings again. Share a page in chat or mail by writing <code>neo://${esc(p.address)}</code>.</p>
    </div>`;
}

function wireRight() {
  const ta = $('#weText');
  if (ta) wireToolbar($('#weRight .rt-bar'), ta);
}

function target(scope) {
  return scope === 'page' ? doc() : scope === 'row' ? S.page : selEl();
}

function readVal(inp) {
  if (inp.type === 'number' || inp.type === 'range') return inp.value === '' ? 0 : +inp.value;
  return inp.value;
}

function setProp(scope, k, v) {
  const o = target(scope);
  if (!o) return;
  if (k === 'address') v = String(v).toLowerCase();
  if (o.lock && ['x', 'y', 'w', 'h', 'r'].includes(k)) { toast('Unlock this box to move it.', 'info'); return; }
  o[k] = v;
  changed();
  if (scope === 'row') { paintTop(); return; }
  paintCanvas();
}

function changed(now = false) { dirty(); checkpoint(now); }

const R = $('#weRight');
R.addEventListener('input', ev => {
  const inp = ev.target, k = inp.dataset.k;
  if (!k) return;
  let v = readVal(inp);
  if (inp.classList.contains('we-hex')) {
    if (v && !/^#[0-9a-f]{3,8}$/i.test(v)) return;
  }
  setProp(inp.dataset.scope, k, v);
  // Keep the twin colour inputs in step.
  if (inp.type === 'color') { const h = inp.parentElement.querySelector('.we-hex'); if (h) h.value = v; }
  if (inp.classList.contains('we-hex') && /^#[0-9a-f]{6}$/i.test(v)) inp.parentElement.querySelector('[type=color]').value = v;
});
R.addEventListener('change', ev => {
  // Selects and numbers that change layout (border on/off) need the panel redrawn.
  const k = ev.target.dataset.k;
  if (['bw', 'shape', 'frame'].includes(k)) paintRight();
  if (k === 'address' || k === 'title') paintTop();
});
R.addEventListener('click', ev => {
  const t = ev.target;
  const sw = t.closest('[data-sw]');
  if (sw) { setProp(sw.dataset.scope, sw.dataset.sw, sw.dataset.c); paintRight(); return; }
  const cl = t.closest('[data-clear]');
  if (cl) { setProp(cl.dataset.scope, cl.dataset.clear, ''); paintRight(); return; }
  const tg = t.closest('[data-tog]');
  if (tg) { const o = target(tg.dataset.scope); setProp(tg.dataset.scope, tg.dataset.tog, !o[tg.dataset.tog]); paintRight(); return; }
  const st = t.closest('[data-set]');
  if (st) { setProp(st.dataset.scope, st.dataset.set, st.dataset.v); paintRight(); paintTop(); return; }
  const wr = t.closest('[data-wrap]');
  if (wr) {
    const ta = $('#weText'); if (!ta) return;
    const [L, Rr] = wr.dataset.wrap.split(',');
    const a = ta.selectionStart, z = ta.selectionEnd, s = ta.value.slice(a, z) || 'words';
    ta.focus(); ta.setRangeText(L + s + Rr, a, z, 'end');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const act = t.closest('[data-act]');
  if (act) runAct(act.dataset.act);
});

/* ------------------------------------------------------------------ */
/*  actions                                                            */
/* ------------------------------------------------------------------ */

function reorder(fn) {
  const els = doc().els, i = els.findIndex(e => e.id === S.sel);
  if (i < 0) return;
  const [e] = els.splice(i, 1);
  els.splice(clamp(fn(i, els.length), 0, els.length), 0, e);
  changed(true); paintCanvas(); if (S.tab === 'layers') paintLeft();
}

function duplicate() {
  const e = selEl(); if (!e) return;
  const c = { ...structuredClone(e), id: uid(), x: e.x + 14, y: e.y + 14, lock: false };
  addEls(c);
}

function remove() {
  const e = selEl(); if (!e) return;
  doc().els = doc().els.filter(x => x.id !== e.id);
  S.sel = null;
  changed(true); paintCanvas(); paintRight(); if (S.tab === 'layers') paintLeft();
}

async function pickImage() {
  return new Promise(res => {
    const f = document.createElement('input');
    f.type = 'file'; f.accept = 'image/*';
    f.onchange = () => res(f.files[0] || null);
    f.click();
  });
}

async function upload(file) {
  toast('Uploading…', 'info');
  try {
    const small = await shrinkImage(file, 1800, 0.88);
    return await uploadFile('web_media', me.id, small);
  } catch (err) {
    toast(/bucket|not found/i.test(err.message) ? 'Run sql/city-web.sql in Supabase first (it makes the picture folder).' : err.message, 'error');
    return null;
  }
}

/** Natural size of a picture, to give a new box the right shape. */
const imgSize = src => new Promise(res => {
  const i = new Image(); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res(null); i.src = src;
});

async function addPicture(file) {
  if (!S.page) return;
  const url = await upload(file); if (!url) return;
  const sz = await imgSize(url);
  const w = 280, h = sz ? Math.round(w * sz.h / sz.w) : 200;
  const p = dropPoint(w, h);
  addEls(newEl('image', { src: url, x: p.x, y: p.y, w, h, bg: '' }));
}

async function runAct(a) {
  const e = selEl();
  switch (a) {
    case 'dup': return duplicate();
    case 'del': return remove();
    case 'lock': if (e) { e.lock = !e.lock; changed(true); paintSel(); paintRight(); if (S.tab === 'layers') paintLeft(); } return;
    case 'front': return reorder((i, n) => n);
    case 'back': return reorder(() => 0);
    case 'up': return reorder(i => i + 1);
    case 'down': return reorder(i => i - 1);
    case 'hcenter': if (e && !e.lock) { e.x = Math.round((PAGE_W - e.w) / 2); changed(true); paintCanvas(); paintRight(); } return;
    case 'upload': {
      const f = await pickImage(); if (!f) return;
      const url = await upload(f); if (!url || !selEl()) return;
      selEl().src = url; if (selEl().bg === '#D8D0BF') selEl().bg = '';
      changed(true); paintCanvas(); paintRight(); return;
    }
    case 'noimg': if (e) { e.src = ''; changed(true); paintCanvas(); paintRight(); } return;
    case 'bgupload': {
      const f = await pickImage(); if (!f) return;
      const url = await upload(f); if (!url) return;
      doc().bgImg = url; changed(true); paintCanvas(); paintRight(); return;
    }
    case 'nobg': doc().bgImg = ''; changed(true); paintCanvas(); paintRight(); return;
    case 'newpage': return newPageModal();
    case 'template': return newPageModal({ replace: true });
    case 'duppage': return newPageModal({ copy: true });
    case 'delpage': {
      if (!S.page.id) { S.page = null; dirty(false); paintAll(); return; }
      if (!confirm(`Delete ${S.page.address}? Links to it will show “page not found”.`)) return;
      const { error } = await supa.from('web_pages').delete().eq('id', S.page.id);
      if (error) return toast(error.message, 'error');
      toast('Page deleted.', 'ok');
      S.page = null; S.sel = null; dirty(false);
      history.replaceState(null, '', location.pathname);
      await loadPages(); S.tab = 'pages'; paintAll();
      return;
    }
  }
}

/* ------------------------------------------------------------------ */
/*  new page / template picker                                         */
/* ------------------------------------------------------------------ */

function newPageModal({ replace = false, copy = false, address = '' } = {}) {
  const root = document.createElement('div');
  const title = replace ? 'Start over from a template' : copy ? 'Copy this page' : 'New page';
  root.innerHTML = `<div class="scrim"><div class="modal we-modal" role="dialog" aria-modal="true" aria-label="${title}">
    <div class="modal-head"><h3>${title}</h3><button class="icon-btn" data-x>✕</button></div>
    <div class="modal-body">
      ${replace ? '<p class="muted small">This replaces everything on the page (you can undo it).</p>' : `
      <div class="field"><label>Address</label><input type="text" class="mono" id="npAddr" value="${esc(address || (copy ? S.page.address + '-copy' : ''))}" placeholder="juniversity.edu/admissions"></div>
      <div class="field"><label>Title</label><input type="text" id="npTitle" value="${esc(copy ? S.page.title : '')}" placeholder="Admissions — Justice University" maxlength="120"></div>
      <p class="muted small">Make the address up: a name with a dot (<code>herald.neo</code>, <code>juniversity.edu</code>), then <code>/</code> and a page name if you like.</p>`}
      ${copy ? '' : `<div class="we-tpls">${Object.entries(TEMPLATES).map(([k, t], i) => `
        <button class="we-tpl ${i === 0 && !replace ? '' : ''}" data-tpl="${k}">
          <span class="we-tpl-prev"><span>${pageHtml(t.make())}</span></span>
          <b>${esc(t.name)}</b><small>${esc(t.desc)}</small>
        </button>`).join('')}</div>`}
    </div>
    <div class="modal-foot"><button class="btn btn-ghost" data-x>Cancel</button>
      ${copy ? '<button class="btn btn-primary" data-go>Make copy</button>' : ''}</div>
  </div></div>`;
  document.body.appendChild(root);
  const close = () => root.remove();
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  let tpl = null;

  const go = async () => {
    const d = copy ? structuredClone(S.page.doc) : TEMPLATES[tpl].make();
    if (replace) {
      S.page.doc = d; S.sel = null; changed(true); paintAll(); fitZoom(); close(); return;
    }
    const addr = cleanAddress($('#npAddr', root).value);
    if (!ADDRESS_RE.test(addr)) return toast('Give it an address with a dot, like juniversity.edu/admissions.', 'error');
    if (S.pages.some(p => p.address === addr)) return toast('There is already a page at that address.', 'error');
    if (S.dirty && !confirm('You have unsaved changes on this page. Leave without saving?')) return;
    const { error } = await supa.from('web_pages').insert({
      address: addr, title: $('#npTitle', root).value.trim(), doc: d, status: 'draft', listed: true });
    if (error) return toast(/web_pages/.test(error.message) ? 'Run sql/city-web.sql in Supabase first.' : error.message, 'error');
    close();
    S.dirty = false;
    await loadPages(); await openPage(addr);
    S.tab = 'add'; paintLeft();
    toast('Page made. It’s a draft until you switch it to Live.', 'ok');
  };
  $$('[data-tpl]', root).forEach(b => b.addEventListener('click', () => { tpl = b.dataset.tpl; go(); }));
  $('[data-go]', root)?.addEventListener('click', go);
  $('#npAddr', root)?.focus();
}

/* ------------------------------------------------------------------ */
/*  dragging: move, resize, rotate, page length                        */
/* ------------------------------------------------------------------ */

const stage = $('#weStage');
let drag = null;

function pagePt(ev) {
  const r = $('.we-page').getBoundingClientRect();
  return { x: (ev.clientX - r.left) / S.zoom, y: (ev.clientY - r.top) / S.zoom };
}

stage.addEventListener('pointerdown', ev => {
  if (!S.page || ev.button > 0) return;
  const grip = ev.target.closest('.we-hgrip');
  if (grip) { drag = { mode: 'height', sy: ev.clientY, h0: doc().h }; grip.setPointerCapture(ev.pointerId); ev.preventDefault(); return; }
  if (!ev.target.closest('.we-page')) { if (ev.target === stage || ev.target.closest('.we-canvas')) select(null); return; }
  const h = ev.target.closest('[data-h]');
  const e0 = selEl();
  if (h && e0) {
    if (e0.lock) return toast('Unlock this box to change it.', 'info');
    drag = { mode: h.dataset.h === 'rot' ? 'rot' : 'resize', h: h.dataset.h, p0: pagePt(ev), e: e0, o: { ...e0 } };
  } else {
    const n = ev.target.closest('.wp-el');
    if (!n) { select(null); return; }
    select(n.dataset.id);
    const e = selEl();
    if (e.lock) return;
    drag = { mode: 'move', p0: pagePt(ev), e, o: { ...e } };
  }
  stage.setPointerCapture(ev.pointerId);
  ev.preventDefault();
});

stage.addEventListener('pointermove', ev => {
  if (!drag) return;
  if (drag.mode === 'height') {
    const h = Math.round(clamp(drag.h0 + (ev.clientY - drag.sy) / S.zoom, 300, 20000) / 10) * 10;
    doc().h = h;
    $('.we-pagewrap').style.height = `${h * S.zoom}px`;
    $('.wp').style.height = `${h}px`;
    $('.we-hgrip').textContent = `⇕ ${h}px`;
    drag.moved = true;
    return;
  }
  const p = pagePt(ev), dx = p.x - drag.p0.x, dy = p.y - drag.p0.y, e = drag.e, o = drag.o;
  if (!drag.moved && Math.hypot(dx, dy) < 2) return;
  drag.moved = true;
  const free = ev.altKey || !S.snap;

  if (drag.mode === 'move') {
    let x = o.x + dx, y = o.y + dy;
    const g = free ? { x, y, lines: [] } : snapMove(e, x, y);
    e.x = Math.round(g.x); e.y = Math.round(g.y);
    showGuides(g.lines);
  } else if (drag.mode === 'resize') {
    const rad = (o.r || 0) * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    let lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;   // drag in the box's own axes
    const hn = drag.h;
    let dw = hn.includes('e') ? lx : hn.includes('w') ? -lx : 0;
    let dh = hn.includes('s') ? ly : hn.includes('n') ? -ly : 0;
    // Shift on a corner keeps the shape (pictures keep it by default).
    const keep = hn.length === 2 && (ev.shiftKey !== (e.t === 'image'));
    if (keep) {
      const k = Math.max((o.w + dw) / o.w, (o.h + dh) / o.h);
      dw = o.w * k - o.w; dh = o.h * k - o.h;
    }
    const w = Math.max(4, o.w + dw), hh = Math.max(2, o.h + dh);
    dw = w - o.w; dh = hh - o.h;
    // Keep the opposite edge where it was.
    const cxl = hn.includes('e') ? dw / 2 : hn.includes('w') ? -dw / 2 : 0;
    const cyl = hn.includes('s') ? dh / 2 : hn.includes('n') ? -dh / 2 : 0;
    const cx = o.x + o.w / 2 + cxl * cos - cyl * sin, cy = o.y + o.h / 2 + cxl * sin + cyl * cos;
    e.w = Math.round(w); e.h = Math.round(hh);
    e.x = Math.round(cx - e.w / 2); e.y = Math.round(cy - e.h / 2);
  } else if (drag.mode === 'rot') {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    let a = Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI + 90;
    if (a > 180) a -= 360;
    if (ev.shiftKey) a = Math.round(a / 15) * 15;
    else if (!free) for (const t of [-180, -90, 0, 90, 180]) if (Math.abs(a - t) < 3) a = t;
    e.r = Math.round(a * 10) / 10;
  }
  moveDom(e);
});

function endDrag() {
  if (!drag) return;
  const d = drag; drag = null;
  showGuides([]);
  if (!d.moved) return;
  changed(true);
  if (d.mode === 'height') { paintCanvas(); if (!selEl()) paintRight(); return; }
  paintCanvas(); paintRight();
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);

/** Snap a moving box to the page centre/edges and other boxes. */
function snapMove(e, x, y) {
  const T = 6 / S.zoom, lines = [];
  const xs = [0, PAGE_W / 2, PAGE_W], ys = [0, doc().h];
  for (const o of doc().els) {
    if (o.id === e.id || o.r) continue;
    xs.push(o.x, o.x + o.w / 2, o.x + o.w);
    ys.push(o.y, o.y + o.h / 2, o.y + o.h);
  }
  const best = (pos, size, cands) => {
    let hit = null;
    for (const [off] of [[0], [size / 2], [size]]) {
      for (const c of cands) {
        const d = c - (pos + off);
        if (Math.abs(d) <= T && (!hit || Math.abs(d) < Math.abs(hit.d))) hit = { d, c };
      }
    }
    return hit;
  };
  const hx = best(x, e.w, xs), hy = best(y, e.h, ys);
  if (hx) { x += hx.d; lines.push({ v: true, at: hx.c }); }
  if (hy) { y += hy.d; lines.push({ v: false, at: hy.c }); }
  return { x, y, lines };
}

function showGuides(lines) {
  const g = $('.we-guides'); if (!g) return;
  g.innerHTML = lines.map(l => l.v
    ? `<i class="v" style="left:${l.at}px"></i>`
    : `<i class="h" style="top:${l.at}px"></i>`).join('');
}

stage.addEventListener('dblclick', ev => {
  const n = ev.target.closest('.wp-el');
  if (!n) return;
  select(n.dataset.id);
  const ta = $('#weText');
  if (ta) { ta.focus(); ta.select(); }
  else if (selEl()?.t === 'image') runAct('upload');
});

/* drop / paste pictures */
stage.addEventListener('dragover', ev => { if (ev.dataTransfer?.types?.includes('Files')) ev.preventDefault(); });
stage.addEventListener('drop', ev => {
  const f = [...(ev.dataTransfer?.files || [])].find(f => f.type.startsWith('image/'));
  if (!f) return;
  ev.preventDefault(); addPicture(f);
});
document.addEventListener('paste', ev => {
  if (ev.target.closest?.('input, textarea')) return;
  const f = [...(ev.clipboardData?.files || [])].find(f => f.type.startsWith('image/'));
  if (f) { ev.preventDefault(); addPicture(f); return; }
  if (S.clip && S.page) {
    ev.preventDefault();
    const c = { ...structuredClone(S.clip), id: uid(), x: S.clip.x + 14, y: S.clip.y + 14 };
    S.clip = c;
    addEls(c);
  }
});
document.addEventListener('copy', ev => {
  if (ev.target.closest?.('input, textarea')) return;
  const e = selEl(); if (!e) return;
  S.clip = structuredClone(e);
  ev.preventDefault();
  toast('Copied. Ctrl+V pastes it (on any page).', 'info');
});

/* ------------------------------------------------------------------ */
/*  keys                                                               */
/* ------------------------------------------------------------------ */

document.addEventListener('keydown', ev => {
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && ev.key.toLowerCase() === 's') { ev.preventDefault(); save(); return; }
  if (ev.target.closest('input, textarea, select, [contenteditable]')) return;
  if (!S.page) return;
  const k = ev.key.toLowerCase();
  if (mod && k === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { ev.preventDefault(); redo(); return; }
  if (mod && k === 'd') { ev.preventDefault(); duplicate(); return; }
  const e = selEl();
  if (!e) return;
  if (k === 'escape') { select(null); return; }
  if (k === 'delete' || k === 'backspace') { ev.preventDefault(); remove(); return; }
  if (k === '[') { reorder(i => i - 1); return; }
  if (k === ']') { reorder(i => i + 1); return; }
  const step = ev.shiftKey ? 10 : 1;
  const mv = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[k];
  if (mv && !e.lock) {
    ev.preventDefault();
    e.x += mv[0]; e.y += mv[1];
    moveDom(e); changed();
    clearTimeout(keyTimer); keyTimer = setTimeout(paintRight, 250);
  }
});
let keyTimer = null;

/* ------------------------------------------------------------------ */
/*  top bar                                                            */
/* ------------------------------------------------------------------ */

function setZoom(z, fit = false) {
  S.zoom = clamp(Math.round(z * 100) / 100, .3, 3);
  S.fitZoom = fit;
  paintCanvas(); paintTop();
}
function fitZoom() {
  const w = stage.clientWidth - 60;
  setZoom(clamp(w / PAGE_W, .5, 1.3), true);
}
window.addEventListener('resize', () => { if (S.fitZoom && S.page) fitZoom(); });

$('#weZoomIn').addEventListener('click', () => setZoom(S.zoom + .1));
$('#weZoomOut').addEventListener('click', () => setZoom(S.zoom - .1));
$('#weZoomVal').addEventListener('click', fitZoom);
$('#weGrid').addEventListener('click', () => { S.snap = !S.snap; paintTop(); toast(S.snap ? 'Snapping on (hold Alt to drag freely).' : 'Snapping off.', 'info'); });
$('#weUndo').addEventListener('click', undo);
$('#weRedo').addEventListener('click', redo);
$('#weSave').addEventListener('click', save);
$('#wePreview').addEventListener('click', async () => {
  if (S.dirty && !(await save())) return;
  window.open(`browser.html?u=${encodeURIComponent(S.page.address)}`, '_blank');
});
$('#wePageBtn').addEventListener('click', () => { S.tab = 'pages'; paintLeft(); });
window.addEventListener('beforeunload', ev => { if (S.dirty) { ev.preventDefault(); ev.returnValue = ''; } });

/* ------------------------------------------------------------------ */
/*  start                                                              */
/* ------------------------------------------------------------------ */

await loadPages();
const params = new URLSearchParams(location.search);
const want = cleanAddress(params.get('page') || '');
const makeNew = cleanAddress(params.get('new') || '');
paintAll();
if (want && S.pages.some(p => p.address === want)) await openPage(want);
else if (makeNew) newPageModal({ address: makeNew });
else if (!S.pages.length) { S.tab = 'pages'; paintLeft(); }
else { S.tab = 'pages'; paintLeft(); }
