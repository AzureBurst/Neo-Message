// =====================================================================
//  City feed — a front page of news and happenings, like a phone's
//  "Discover" screen. Swipe in from the left of the home screen (or tap
//  the small tab on the left edge).
//
//  Top: the in-story date, weather, sunrise/sunset and any city alert
//  (city_days). Then the stories and ads the GM pushes (city_feed), with
//  a strip of trending Instagrat posts mixed in. Tapping a card opens its
//  page in the Browser. Tables: sql/city-web.sql.
// =====================================================================

import { supa, esc, $, $$ } from './supa.js';
import { storyNow, onClockChange } from './clock.js';
import { renderRich, plainText } from './richtext.js';
import { cleanAddress, isAddress, isWebUrl } from './webpage.js';

export const WEATHER = {
  sunny: ['☀️', 'Sunny'], clear: ['🌙', 'Clear'], partly: ['⛅', 'Partly cloudy'], cloudy: ['☁️', 'Cloudy'],
  rain: ['🌧️', 'Rain'], storm: ['⛈️', 'Thunderstorms'], snow: ['🌨️', 'Snow'], fog: ['🌫️', 'Fog'],
  wind: ['💨', 'Windy'], heat: ['🔥', 'Heatwave'], iso: ['🌀', 'Iso-Storm'],
};
export const LOOKS = { paper: 'Paper', poster: 'Poster', night: 'Night', screen: 'Screen' };

const pad = n => String(n).padStart(2, '0');
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const when = c => c.story_at || c.publish_at || c.created_at;

function isoColor(n) {
  return n <= 50 ? '#3DDC91' : n <= 100 ? '#FFE14D' : n <= 150 ? '#F08A24' : n <= 200 ? '#E5512A' : '#8E5CF5';
}

/** "2h", "Yesterday", "Sep 3" — measured against the story clock. */
export function ago(iso) {
  const d = new Date(iso), now = storyNow(), m = Math.round((now - d) / 60000);
  if (m < 0) return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m`;
  if (m < 60 * 24) return `${Math.round(m / 60)}h`;
  if (m < 60 * 48) return 'Yesterday';
  if (m < 60 * 24 * 7) return `${Math.round(m / 1440)}d`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** One card. Used by the feed and by the GM's live preview. */
export function cardHtml(c, { gm = false, preview = false } = {}) {
  const ad = c.kind === 'ad';
  const src = c.source || (ad ? 'Sponsored' : 'City news');
  const flags = [];
  if (gm) {
    if (c.status === 'draft') flags.push('<span class="f-draft">Draft</span>');
    else if (c.publish_at && new Date(c.publish_at) > storyNow()) flags.push(`<span class="f-sched">Shows ${esc(ago(c.publish_at))}</span>`);
    if ((c.target_users?.length || 0) + (c.target_cats?.length || 0)) flags.push('<span>Chosen readers</span>');
  }
  if (c.pinned && gm) flags.push('<span class="f-pin">📌 Pinned</span>');
  const strip = c.look === 'screen' ? `<div class="cf-strip">${esc(ad ? 'Sponsored' : src)}</div>`
    : (c.look === 'poster' || c.look === 'night') && !c.image_url ? `<div class="cf-strip">${esc(ad ? 'Sponsored' : 'City news')}</div>` : '';
  const tag = preview ? 'div' : 'article';
  return `<${tag} class="cf-card look-${esc(c.look || 'paper')} ${ad ? 'is-ad' : ''} ${c.image_url ? '' : 'no-img'}" data-card="${esc(c.id || '')}" tabindex="0">
    ${flags.length ? `<div class="cf-flag">${flags.join('')}</div>` : ''}
    ${ad ? '<span class="cf-tag">Ad</span>' : ''}
    ${strip}
    ${c.image_url ? `<div class="cf-img"><img src="${esc(c.image_url)}" alt="" loading="lazy"></div>` : ''}
    <div class="cf-body">
      <h3 class="cf-title">${esc(c.title || (preview ? 'Your headline' : ''))}</h3>
      ${c.blurb ? `<div class="cf-blurb">${renderRich(c.blurb)}</div>` : ''}
      ${ad && c.cta ? `<div><span class="cf-cta">${esc(c.cta)} →</span></div><div style="height:10px"></div>` : ''}
      <div class="cf-foot">
        <span class="cf-src-ic">${esc(src.trim().charAt(0).toUpperCase())}</span>
        <span class="cf-src">${esc(src)}</span>
        <span>· ${esc(ago(when(c) || storyNow().toISOString()))}</span>
        ${c.pinned && !gm ? '<span title="Pinned">📌</span>' : ''}
        <span class="grow"></span>
        ${gm && !preview ? '<button class="cf-more" data-edit title="Edit">⋯</button>' : ''}
      </div>
    </div>
  </${tag}>`;
}

/* ------------------------------------------------------------------ */

export async function mountFeed(me) {
  const gm = !!me.is_admin;
  const SEEN = `neo.feed.seen.${me.id}`;
  let cards = [], day = null, city = 'Neo City', trending = [], loaded = false, ready = false;

  document.body.insertAdjacentHTML('beforeend', `
    <button class="cf-tab" id="cfTab" title="City feed (swipe right)" aria-label="Open the city feed">›<span class="cf-dot" hidden></span></button>
    <aside class="cf" id="cf" aria-hidden="true" aria-label="City feed">
      <div class="cf-scroll" id="cfScroll"><div class="cf-inner" id="cfInner"><div class="ig-loading">Loading…</div></div></div>
    </aside>`);
  const panel = $('#cf'), tab = $('#cfTab');

  async function load() {
    const today = dayKey(storyNow());
    const [f, d, s] = await Promise.all([
      supa.from('city_feed').select('*').order('story_at', { ascending: false }),
      supa.from('city_days').select('*').lte('day', today).order('day', { ascending: false }).limit(1),
      supa.from('app_settings').select('value').eq('key', 'city_feed').maybeSingle(),
    ]);
    ready = !f.error;
    cards = (f.data || []).sort((a, b) => (b.pinned - a.pinned) || (new Date(when(b)) - new Date(when(a))));
    day = (d.data || [])[0] || null;
    city = s.data?.value?.city || 'Neo City';
    loaded = true;
    paintDot();
    if (panel.classList.contains('is-open')) paint();
    loadTrending();
  }

  async function loadTrending() {
    const { data: posts, error } = await supa.from('ig_posts').select('*').eq('status', 'approved')
      .order('created_at', { ascending: false }).limit(40);
    if (error || !posts?.length) { trending = []; return; }
    const ids = posts.map(p => p.id);
    const [{ data: likes }, { data: profs }] = await Promise.all([
      supa.from('ig_likes').select('post_id').in('post_id', ids),
      supa.from('ig_profiles').select('id, screen_name').in('id', [...new Set(posts.map(p => p.author_id))]),
    ]);
    const n = new Map(); (likes || []).forEach(l => n.set(l.post_id, (n.get(l.post_id) || 0) + 1));
    const who = new Map((profs || []).map(p => [p.id, p.screen_name]));
    const now = storyNow();
    trending = posts
      .filter(p => new Date(p.story_at || p.created_at) <= now)
      .map(p => {
        const likesN = (n.get(p.id) || 0) + (p.fake_likes || 0);
        const days = Math.max(0, (now - new Date(p.story_at || p.created_at)) / 864e5);
        return { ...p, likesN, handle: who.get(p.author_id) || 'someone', score: (likesN + 1) / Math.pow(days + 2, 1.3) };
      })
      .sort((a, b) => b.score - a.score).slice(0, 8);
    if (panel.classList.contains('is-open')) paint();
  }

  function paintDot() {
    const seen = localStorage.getItem(SEEN) || '';
    const newest = cards.filter(c => c.status !== 'draft').map(c => c.created_at).sort().pop() || '';
    tab.querySelector('.cf-dot').hidden = !(newest && newest > seen);
  }

  /* ---------- tiles ---------- */

  function tiles() {
    const out = [];
    const now = storyNow();
    if (day) {
      const [ic, label] = WEATHER[day.weather] || WEATHER.cloudy;
      const iso = day.iso != null ? `<span><i class="cf-iso" style="background:${isoColor(day.iso)}"></i><b>${day.iso}</b> Iso</span>` : '';
      out.push(`<div class="cf-tile">
        <h4>${esc(city)}</h4>
        <div class="cf-big">${day.temp != null ? `${day.temp}°` : ''}<span class="cf-wx" title="${esc(label)}">${ic}</span></div>
        <div class="cf-meta">${day.rain != null ? `<span>☂ <b>${day.rain}%</b></span>` : ''}${iso}
          ${day.hi != null ? `<span>H <b>${day.hi}°</b> L <b>${day.lo ?? '–'}°</b></span>` : ''}</div>
        ${day.forecast ? `<div class="cf-meta">${esc(day.forecast)}</div>` : ''}
      </div>`);
      const sun = sunTile(day, now);
      if (sun) out.push(sun);
      if (day.alert_level && (day.alert_title || day.alert_body)) {
        out.push(`<div class="cf-tile alert lv-${esc(day.alert_level)}">
          <h4>${{ info: 'ℹ', warn: '⚠', danger: '⛔' }[day.alert_level] || '⚠'} ${esc(day.alert_title || 'City alert')}</h4>
          ${day.alert_body ? `<p>${esc(day.alert_body)}</p>` : ''}</div>`);
      }
    } else if (gm) {
      out.push(`<button class="cf-tile cf-empty-tile" data-day><h4>No weather yet</h4><div class="cf-meta">Tap to set today’s weather and alert.</div></button>`);
    }
    return out.length ? `<div class="cf-tiles">${out.join('')}</div>` : '';
  }

  function sunTile(d, now) {
    const t = s => {
      const m = String(s || '').trim().match(/^(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)?$/i);
      if (!m) return null;
      let h = +m[1] % 12 + (m[3] && /p/i.test(m[3]) ? 12 : 0);
      if (!m[3]) h = +m[1];
      const x = new Date(now); x.setHours(h, +m[2], 0, 0); return x;
    };
    const rise = t(d.sunrise), set = t(d.sunset);
    let head, val;
    if (rise && now < rise) { head = 'Sunrise'; val = d.sunrise; }
    else if (set && now < set) { head = 'Sunset'; val = d.sunset; }
    else if (rise) { head = 'Sunrise tomorrow'; val = d.sunrise; }
    else return '';
    return `<div class="cf-tile sun"><h4>${head}</h4><div class="cf-big">${esc(val)} <span class="cf-wx">${head === 'Sunset' ? '🌇' : '🌅'}</span></div></div>`;
  }

  function igStrip() {
    if (!trending.length) return '';
    return `<section class="cf-ig"><div class="cf-ig-head"><i>◎</i> Trending on Instagrat</div>
      <div class="cf-ig-row">${trending.map(p => `<button class="cf-ig-post" data-ig="${esc(p.id)}">
        <img src="${esc(p.image_url)}" alt="" loading="lazy"><b>@${esc(p.handle)}</b>
        <small>♥ ${p.likesN}${p.caption ? ' · ' + esc(plainText(p.caption).slice(0, 24)) : ''}</small></button>`).join('')}</div></section>`;
  }

  /* ---------- paint ---------- */

  function paint() {
    const now = storyNow();
    const list = cards.map(c => cardHtml(c, { gm }));
    if (trending.length) list.splice(Math.min(2, list.length), 0, igStrip());
    $('#cfInner').innerHTML = `
      <header class="cf-head">
        <span class="cf-brand">${esc(city)} <em>Feed</em></span>
        <button class="cf-close" id="cfClose" title="Back to the home screen" aria-label="Close the feed">‹</button>
      </header>
      <div class="cf-date">${esc(now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))} · ${esc(now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</div>
      ${tiles()}
      ${gm ? `<div class="cf-gm"><b>GM</b>
        <button data-new="story">＋ Story</button><button data-new="ad">＋ Ad</button>
        <button data-day>☀ Weather & alert</button><a href="webedit.html">▦ Pages</a></div>` : ''}
      ${!ready && gm ? '<div class="cf-empty">Run <b>sql/city-web.sql</b> in Supabase to switch the feed on.</div>' : ''}
      <div class="cf-list">${list.join('') || (ready ? `<div class="cf-empty">Nothing in the news yet.${gm ? ' Push a story with ＋ Story.' : ''}</div>` : '')}</div>
      ${list.length ? '<p class="cf-end">You’re all caught up</p>' : ''}`;
  }

  /* ---------- open / close ---------- */

  function open() {
    if (!loaded) load();
    paint();
    panel.classList.add('is-open'); panel.removeAttribute('aria-hidden');
    panel.style.transform = '';
    tab.hidden = true;
    const newest = cards.map(c => c.created_at).sort().pop();
    if (newest) try { localStorage.setItem(SEEN, newest); } catch {}
    paintDot();
    history.pushState({ cf: 1 }, '');
    setTimeout(() => $('#cfClose')?.focus({ preventScroll: true }), 50);
  }
  function close(fromPop = false) {
    if (!panel.classList.contains('is-open')) return;
    panel.classList.remove('is-open'); panel.setAttribute('aria-hidden', 'true');
    panel.style.transform = '';
    tab.hidden = false;
    if (!fromPop && history.state?.cf) history.back();
  }
  window.addEventListener('popstate', () => close(true));
  tab.addEventListener('click', open);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('.scrim, .cf-read')) close(); });

  /* ---------- clicks inside ---------- */

  function follow(link) {
    if (!link) return false;
    if (isWebUrl(link)) { window.open(link, '_blank', 'noopener'); return true; }
    if (/^(app|home|instagrat|calendar|mail|flight|queree|journal|mytime|browser)\.html(\?.*)?$/i.test(link)) { location.href = link; return true; }
    const a = cleanAddress(link);
    if (isAddress(a)) { location.href = `browser.html?u=${encodeURIComponent(a)}`; return true; }
    return false;
  }

  function reader(c) {
    const w = document.createElement('div');
    w.className = 'cf-read';
    w.innerHTML = `<div class="cf-sheet">${cardHtml(c, { gm: false, preview: true })}<button class="cf-x" aria-label="Close">✕</button></div>`;
    document.body.appendChild(w);
    w.addEventListener('click', e => { if (e.target === w || e.target.closest('.cf-x')) w.remove(); });
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { w.remove(); document.removeEventListener('keydown', k); } });
  }

  panel.addEventListener('click', async e => {
    const t = e.target;
    if (t.closest('#cfClose')) return close();
    const nw = t.closest('[data-new]');
    if (nw) return (await import('./feed-admin.js')).openCardEditor({ kind: nw.dataset.new, onDone: load });
    if (t.closest('[data-day]')) return (await import('./feed-admin.js')).openDayEditor({ onDone: load });
    const ig = t.closest('[data-ig]');
    if (ig) { location.href = `instagrat.html?post=${encodeURIComponent(ig.dataset.ig)}`; return; }
    if (t.closest('a[href]')) return;                  // links inside a blurb
    const cardEl = t.closest('[data-card]');
    if (!cardEl) return;
    const c = cards.find(x => x.id === cardEl.dataset.card);
    if (!c) return;
    if (t.closest('[data-edit]')) return (await import('./feed-admin.js')).openCardEditor({ card: c, onDone: load });
    if (!follow(c.link)) reader(c);
  });
  panel.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('[data-card]')) e.target.click();
  });

  /* ---------- swiping ---------- */
  // Closed: a sideways swipe on the home screen pulls the feed in (to the
  // right like a phone's Discover page, or to the left). Open: swipe left
  // to put it away. The panel follows your finger.

  let sw = null;
  const W = () => window.innerWidth;
  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || document.getElementById('lockScreen') || document.querySelector('.scrim, .cf-read')) return;
    const t = e.touches[0];
    const isOpen = panel.classList.contains('is-open');
    if (!isOpen && e.target.closest('input, textarea, .home-greeting')) return;
    sw = { x: t.clientX, y: t.clientY, open: isOpen, dir: 0, t: Date.now() };
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!sw) return;
    const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.dir) {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.4) { sw = null; return; }   // a scroll, not a swipe
      sw.dir = dx > 0 ? 1 : -1;
      if (sw.open && sw.dir > 0) { sw = null; return; }
      if (!sw.open && !loaded) load();
      if (!sw.open) { paint(); panel.classList.add('is-drag'); }
      else panel.classList.add('is-drag');
    }
    let off;
    if (sw.open) off = Math.min(0, dx);
    else off = sw.dir > 0 ? Math.min(0, -W() + dx) : Math.min(0, -W() - dx);
    panel.style.transform = `translateX(${off}px)`;
    sw.dx = dx;
  }, { passive: true });

  document.addEventListener('touchend', () => {
    if (!sw) return;
    const s = sw; sw = null;
    panel.classList.remove('is-drag');
    if (!s.dir) return;
    const dist = Math.abs(s.dx || 0), fast = dist > 40 && Date.now() - s.t < 260;
    if (s.open) { (dist > W() * 0.28 || fast) ? close() : (panel.style.transform = ''); }
    else { (dist > W() * 0.22 || fast) ? open() : (panel.style.transform = ''); }
  });

  // Trackpads: a two-finger sideways swipe opens it too.
  let wheelX = 0, wheelT = 0;
  document.addEventListener('wheel', e => {
    if (panel.classList.contains('is-open') || document.getElementById('lockScreen')) return;
    if (Math.abs(e.deltaX) < Math.abs(e.deltaY)) return;
    if (Date.now() - wheelT > 300) wheelX = 0;
    wheelT = Date.now(); wheelX += e.deltaX;
    if (Math.abs(wheelX) > 120) { wheelX = 0; open(); }
  }, { passive: true });

  /* ---------- live ---------- */

  supa.channel('city-feed')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'city_feed' }, () => load())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'city_days' }, () => load())
    .subscribe();
  onClockChange?.(() => load());

  load();
  // Deep link: home.html#feed opens it straight away.
  if (location.hash === '#feed') { history.replaceState(null, '', location.pathname); open(); }
}
