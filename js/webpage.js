// =====================================================================
//  Web pages — the shared renderer.
//
//  A page is a free-form canvas, 390px wide (a phone screen) and as tall
//  as you like. Every box sits at x/y with a width, height and rotation:
//
//    doc = { v:1, h:1200, bg:'#EFE8D8', pattern:'paper', bgImg:'', els:[…] }
//    el  = { id, t:'text'|'image'|'shape'|'button', x, y, w, h, r, …style }
//
//  Later boxes in els sit on top. The Browser app, the page editor and
//  the feed all draw pages through this file.
// =====================================================================

import { renderRich } from './richtext.js';

export const PAGE_W = 390;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const FONTS = {
  display: { label: 'Poster (tall, heavy)', css: "'Anton', 'Rubik', sans-serif" },
  cond:    { label: 'Condensed',            css: "'Barlow Condensed', 'Rubik', sans-serif" },
  body:    { label: 'Body',                 css: "'Rubik', system-ui, sans-serif" },
  mono:    { label: 'Mono',                 css: "'JetBrains Mono', ui-monospace, monospace" },
  marker:  { label: 'Marker',               css: "'Permanent Marker', 'Rubik', cursive" },
  serif:   { label: 'Newspaper serif',      css: "'Playfair Display', Georgia, serif" },
};

/* The palette offered in the editor; any hex also works. */
export const SWATCHES = [
  ['#1A1816', 'Ink'], ['#2B2724', 'Charcoal'], ['#EFE8D8', 'Cream'], ['#FAF7EF', 'Paper'], ['#FFFFFF', 'White'],
  ['#E5512A', 'Signal red'], ['#F08A24', 'Orange'], ['#FFC93C', 'Yellow'], ['#CFF23A', 'Lime'],
  ['#2BC3B0', 'Teal'], ['#3E7BFA', 'Blue'], ['#1F2A6B', 'Navy'], ['#FF3B6B', 'Pink'], ['#8E5CF5', 'Violet'],
  ['#9A6B44', 'Brown'], ['#8A847A', 'Grey'],
];

/* Inline colour marks for page text, on top of the usual rich text:
     {{red|words}}  ==highlight==  [[boxed words]]                        */
const NAMED = { red: '#E5512A', orange: '#F08A24', yellow: '#FFC93C', lime: '#9DBE12', teal: '#1FA696',
                blue: '#2F6BFF', navy: '#1F2A6B', pink: '#FF3B6B', violet: '#8E5CF5', brown: '#9A6B44',
                white: '#FFFFFF', ink: '#1A1816', grey: '#8A847A', cream: '#EFE8D8' };

export function pageText(text) {
  return renderRich(text)
    .replace(/\{\{(red|orange|yellow|lime|teal|navy|pink|violet|brown|white|ink|grey|cream|#[0-9a-f]{3,8})\|([\s\S]+?)\}\}/gi,
      (_, c, t) => `<span style="color:${NAMED[c.toLowerCase()] || c}">${t}</span>`)
    .replace(/==([\s\S]+?)==/g, '<mark class="wp-hl">$1</mark>')
    .replace(/\[\[([\s\S]+?)\]\]/g, '<span class="wp-boxhl">$1</span>');
}

const SHADOWS = {
  none: '',
  soft: '0 10px 24px rgba(0,0,0,.28)',
  hard: '5px 5px 0 #0D0C0B',
  lift: '0 3px 0 #0D0C0B, 0 12px 22px rgba(0,0,0,.25)',
  glow: '0 0 0 3px rgba(255,255,255,.9), 0 0 22px rgba(207,242,58,.65)',
};
export const SHADOW_NAMES = { none: 'None', soft: 'Soft', hard: 'Hard (offset)', lift: 'Lifted', glow: 'Glow' };

export const PATTERNS = { none: 'None', paper: 'Paper grain', dots: 'Halftone dots', grid: 'Grid', stripes: 'Hazard stripes', scan: 'Scanlines', checker: 'Checker' };
export const FRAMES = { none: 'None', polaroid: 'Photo print', pin: 'Push pin', tape: 'Tape', sticker: 'Sticker outline', screen: 'Screen bezel' };
export const SHAPES = { rect: 'Rectangle', ellipse: 'Circle / oval', burst: 'Starburst', tri: 'Triangle', ribbon: 'Ribbon', slant: 'Slanted bar', line: 'Line', bubble: 'Speech bubble' };

const CLIP = {
  burst: 'polygon(50% 0%,61% 20%,82% 9%,79% 32%,100% 38%,84% 54%,98% 73%,75% 74%,72% 97%,54% 83%,36% 100%,30% 77%,7% 82%,15% 60%,0% 43%,20% 33%,13% 11%,36% 20%)',
  tri: 'polygon(50% 0, 100% 100%, 0 100%)',
  ribbon: 'polygon(0 0, 100% 0, calc(100% - 14px) 50%, 100% 100%, 0 100%)',
  slant: 'polygon(12px 0, 100% 0, calc(100% - 12px) 100%, 0 100%)',
};

export const uid = () => Math.random().toString(36).slice(2, 10);

export function blankDoc() {
  return { v: 1, h: 1100, bg: '#EFE8D8', pattern: 'paper', bgImg: '', els: [] };
}

/** Default boxes for each kind; presets in the editor build on these. */
export function newEl(t, over = {}) {
  const base = { id: uid(), t, x: 40, y: 40, w: 310, h: 60, r: 0, op: 1,
                 bg: '', bc: '#1A1816', bw: 0, rad: 0, sh: 'none', pad: 0, frame: 'none', pat: 'none', link: '', lock: false };
  const kind = {
    text:   { text: 'Double-click to edit this text', font: 'body', size: 16, weight: 500, color: '#1A1816', align: 'left',
              lh: 1.35, ls: 0, upper: false, italic: false, outline: false, valign: 'top', h: 60 },
    image:  { src: '', fit: 'cover', h: 220, bg: '#D8D0BF' },
    shape:  { shape: 'rect', bg: '#E5512A', h: 120 },
    button: { text: 'Open', font: 'cond', size: 18, weight: 800, color: '#FFFFFF', align: 'center', lh: 1.1, ls: .04,
              upper: true, italic: false, outline: false, valign: 'middle', bg: '#1A1816', rad: 999, h: 48, sh: 'lift', link: '' },
  }[t];
  return { ...base, ...kind, ...over };
}

const px = n => `${Math.round(Number(n) || 0)}px`;

function boxStyle(e) {
  const s = [];
  if (e.bg && !(e.t === 'shape' && ['line'].includes(e.shape) && false)) s.push(`background-color:${e.bg}`);
  if (e.bw > 0) s.push(`border:${px(e.bw)} solid ${e.bc || '#000'}`);
  const rad = e.t === 'shape' && e.shape === 'ellipse' ? '50%' : px(e.rad);
  s.push(`border-radius:${rad}`);
  if (SHADOWS[e.sh]) s.push(`box-shadow:${SHADOWS[e.sh]}`);
  if (e.pad) s.push(`padding:${px(e.pad)}`);
  if (e.t === 'shape' && CLIP[e.shape]) s.push(`clip-path:${CLIP[e.shape]}`);
  return s.join(';');
}

function textStyle(e) {
  const f = FONTS[e.font] || FONTS.body;
  const s = [`font-family:${f.css}`, `font-size:${px(e.size)}`, `font-weight:${e.weight || 500}`,
    `color:${e.color || '#1A1816'}`, `text-align:${e.align || 'left'}`, `line-height:${e.lh || 1.3}`,
    `letter-spacing:${(+e.ls || 0)}em`];
  if (e.upper) s.push('text-transform:uppercase');
  if (e.italic) s.push('font-style:italic');
  return s.join(';');
}

function elInner(e, { edit }) {
  if (e.t === 'image') {
    if (!e.src) return edit ? `<div class="wp-ph">🖼 Picture<br><small>Pick one in the panel →</small></div>` : '';
    return `<img src="${esc(e.src)}" alt="" draggable="false" style="object-fit:${e.fit === 'contain' ? 'contain' : 'cover'}">`;
  }
  if (e.t === 'shape') {
    if (e.shape === 'bubble') return '<i class="wp-tail" style="border-top-color:' + esc(e.bg || '#fff') + '"></i>';
    return '';
  }
  const cls = `wp-txt${e.outline ? ' wp-outline' : ''}`;
  return `<div class="${cls}" style="${textStyle(e)}">${pageText(e.text)}</div>`;
}

export function elHtml(e, { edit = false } = {}) {
  const cls = ['wp-el', `wp-${e.t}`, `fr-${e.frame || 'none'}`, `pat-${e.pat || 'none'}`];
  if (e.t === 'shape') cls.push(`sh-${e.shape || 'rect'}`);
  if (e.valign) cls.push(`va-${e.valign}`);
  if (e.link && !edit) cls.push('wp-linked');
  const style = `left:${px(e.x)};top:${px(e.y)};width:${px(e.w)};height:${px(e.h)};` +
    (e.r ? `transform:rotate(${+e.r}deg);` : '') + (e.op != null && e.op < 1 ? `opacity:${e.op};` : '');
  const link = e.link && !edit ? ` data-link="${esc(e.link)}" role="link" tabindex="0"` : '';
  return `<div class="${cls.join(' ')}" data-id="${esc(e.id)}" style="${style}"${link}>` +
    `<div class="wp-box" style="${boxStyle(e)}">${elInner(e, { edit })}</div></div>`;
}

export function pageStyle(doc) {
  const s = [`width:${PAGE_W}px`, `height:${px(doc.h || 900)}`, `background-color:${doc.bg || '#EFE8D8'}`];
  if (doc.bgImg) s.push(`background-image:url("${String(doc.bgImg).replace(/"/g, '%22')}")`, 'background-size:cover', 'background-position:center top');
  return s.join(';');
}

/** The page as HTML, at its true size (390 wide). */
export function pageHtml(doc, { edit = false } = {}) {
  doc = doc || blankDoc();
  return `<div class="wp pat-${doc.pattern || 'none'}" style="${pageStyle(doc)}">` +
    (doc.els || []).map(e => elHtml(e, { edit })).join('') + '</div>';
}

/**
 * Draws a page into host, scaled to fit its width (up to maxW).
 * onLink(target) is called when a linked box or a neo:// link is tapped.
 */
export function mountPage(host, doc, { maxW = 540, onLink } = {}) {
  host.innerHTML = `<div class="wp-fit">${pageHtml(doc)}</div>`;
  const fit = host.firstElementChild, page = fit.firstElementChild;
  const size = () => {
    const w = Math.min(host.clientWidth || PAGE_W, maxW);
    const s = w / PAGE_W;
    page.style.transform = `scale(${s})`;
    fit.style.width = `${PAGE_W * s}px`;
    fit.style.height = `${(doc.h || 900) * s}px`;
  };
  size();
  const ro = new ResizeObserver(size);
  ro.observe(host);
  const go = (el, ev) => {
    const a = ev.target.closest('a[data-neo]');
    if (a) { ev.preventDefault(); onLink?.(a.dataset.neo); return; }
    if (ev.target.closest('a[href]')) return;      // ordinary links work as links
    if (el) onLink?.(el.dataset.link);
  };
  page.addEventListener('click', ev => go(ev.target.closest('[data-link]'), ev));
  page.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && ev.target.matches('[data-link]')) go(ev.target, ev);
  });
  return { destroy: () => ro.disconnect() };
}

/* ------------------------------------------------------------------ */
/*  addresses                                                          */
/* ------------------------------------------------------------------ */

/** 'NEO://JUniversity.edu/Admissions/' → 'juniversity.edu/admissions' */
export function cleanAddress(s) {
  return String(s || '').trim().toLowerCase()
    .replace(/^neo:\/\//, '').replace(/^https?:\/\//, '').replace(/^www\./, '')
    .replace(/[?#].*$/, '').replace(/\/+$/, '');
}
export const ADDRESS_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[a-z0-9._~-]+)*$/;
export const isAddress = s => ADDRESS_RE.test(cleanAddress(s));
export const isWebUrl = s => /^https?:\/\//i.test(String(s || '').trim());
