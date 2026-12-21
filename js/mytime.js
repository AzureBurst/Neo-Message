// =====================================================================
//  MYTIME — a place for heroes
//
//  A MySpace-style profile for each character (the player writes it),
//  their Savage Worlds sheet laid out like a school transcript (the GM
//  writes it), and the Free Time tracker: 3 points a week, the GM
//  approves, then the player rolls.
//
//  Rules live in sql/mytime.sql — this file only draws them.
// =====================================================================

import {
  supa, requireProfile, ungate, mountCarrier, setClockSource, startPresence,
  esc, toast, uploadFile, shrinkImage, lightbox, initials, icStamp, $, $$
} from './supa.js';
import { loadClock, storyNow } from './clock.js';
import { mountShade } from './shade.js';
import { playSound } from './sfx.js';
import {
  openRoller, openRequest, rollCard, requestCard, loadRequests, wireRequestButtons, wireVerdicts,
  ATTRS, SKILLS, CORE_SKILLS, DIES, dieLabel, signed, blankSheet
} from './dice.js';
import {
  ARCHETYPES, STYLES, ABILITY_TYPES, archetypeOf, heroChips, statusStrip, abilityCards, heroPanels, meritHtml, checkBuild, fromBuilder,
  CHANGES, STANDARD_OFFERS, previewChange, belowAttr
} from './hero.js';
import { loadDirectory, loadCategoryList, sortPeople, filterBar, wireFilter } from './directory.js';

// The 1 / 2 / 3 point explanation cards on Free Time. Hidden for now;
// set to true to bring them back.
const SHOW_POINT_RULES = false;

const me = await requireProfile();
if (!me) throw new Error('redirecting');

await loadClock();
setClockSource(storyNow);
ungate();
mountCarrier($('#carrier'));
startPresence();
mountShade();
try { sessionStorage.setItem('neo.deep', '1'); sessionStorage.setItem('neo.lastApp', 'mytime'); } catch {}

if (me.is_admin) $$('.mt-gm-link').forEach(a => a.hidden = false);

const main = $('#mtMain');
const NEEDS_SQL = 'Run sql/mytime.sql in Supabase first.';
const sqlMsg = e => (/neo_\w+.*(schema cache|does not exist)/i.test(e?.message || '') ? 'Run sql/neoroll-sync.sql in Supabase first.'
  : /shop_approve|shop_undo|(merit_cost|picks|change).*(schema cache|does not exist)/i.test(e?.message || '') ? 'Run sql/mytime-merit-shop.sql in Supabase first.'
  : /(hero|live|sw_gm|sw_tiers|sw_merit|give_merit|set_live|reroll)\b.*(does not exist|schema cache)|Could not find.*(hero|live|sw_gm|sw_tiers|merit|reroll)/i.test(e?.message || '') ? 'Run sql/mytime-hero.sql in Supabase first.'
  : /does not exist|schema cache|Could not find/i.test(e?.message || '') ? NEEDS_SQL : (e?.message || 'Something went wrong.'));
const cap = s => String(s || '').replace(/\b\w/g, c => c.toUpperCase());

/* ------------------------------------------------------------------ */
/*  the rules, as drawn                                               */
/* ------------------------------------------------------------------ */

const TRACKS = [
  { key: 'academics', name: 'Academics', traits: ['Smarts', 'Common Knowledge'], color: '#3C6FD9', perks: [
    ['Second Draft', 'Reroll one Smarts-linked skill roll each session.'],
    ['Honor Roll', 'Gain a permanent skill point for any Smarts-linked skill.'],
    ['Office Hours', 'Once a session, take +2 on a Smarts roll when a roleplay scene calls for it.'],
    ['Valedictorian', 'Take a free Edge with a Smarts requirement.']] },
  { key: 'conditioning', name: 'Conditioning', traits: ['Vigor', 'Athletics'], color: '#1E8A5A', perks: [
    ['Marathon Runner', 'Add 1 to your Pace.'],
    ['Second Wind', 'Free reroll on Vigor rolls made to resist Fatigue.'],
    ['Iron Body', 'Add 1 to your Toughness, permanently.'],
    ['Varsity Captain', 'Take a free Combat or Background Edge you qualify for.']] },
  { key: 'bonds', name: 'Bonds', traits: ['Persuasion', 'Spirit'], color: '#C23A78', perks: [
    ['Wingman', 'Once a session, Support an ally at +2 without rolling.'],
    ['Good Standing', 'Start every session with one extra Benny.'],
    ['Pay It Forward', 'Once a session, hand one of your Bennies to another player.'],
    ['Student Council', 'Take a free Social or Leadership Edge.']] },
  { key: 'heroism', name: 'Heroism', traits: ['Spirit'], color: '#7A4FD0', perks: [
    ['Hero Instinct', 'Once a session, reroll anything you roll to protect or rescue someone else.'],
    ['What Goes Around', 'Once a session, someone you helped before returns the favor. A ride, a warning, an open door.'],
    ['Hero Moment', 'Once a session, risk yourself for someone who can\'t fight back and the GM hands you a Benny.'],
    ['Hall of Fame', 'Take a free Edge: Brave, Command, Inspire, or Healer.']] },
  { key: 'control', name: 'Control', traits: ['Focus'], color: '#C76A1C', perks: [
    ['Steady Hands', 'Reroll one Focus roll each session.'],
    ['Growth Spurt', 'Gain 5 more Super Power Points.'],
    ['Fine Tuning', 'Permanently ease one drawback your power carries.'],
    ['Full Potential', 'Gain 5 more Power Points, or drop a negative modifier without repaying it.']] }
];
const TRACK = Object.fromEntries(TRACKS.map(t => [t.key, t]));
const STAGES = [{ size: 3, pen: 0, rank: 2 }, { size: 4, pen: -1, rank: 3 }, { size: 5, pen: -2, rank: 4 }, { size: 6, pen: -3, rank: 5 }];
const rankOf = b => 1 + (b >= 3) + (b >= 7) + (b >= 12) + (b >= 18);
const penaltyOf = b => (b < 3 ? 0 : b < 7 ? -1 : b < 12 ? -2 : b < 18 ? -3 : null);
const capOf = (prog, key) => {
  if (key !== 'control') return 18;
  if (rankOf(prog.conditioning || 0) < 3) return 7;
  if (rankOf(prog.heroism || 0) < 3) return 12;
  return 18;
};
const REPUTATION = [
  ['Disgraced', 'supervised missions only'], ['Unknown', 'nobody\'s heard of you'],
  ['Promising', 'better assignments'], ['Rising Star', 'internships, gear budget'],
  ['Household Name', 'villains come looking']
];
const DEFAULT_HEADLINE = 'Together we are Neo Heroes';
const repSlug = l => String(l || 'Unknown').toLowerCase().replace(/\s+/g, '-');
/* Reputation is free text the GM writes; nothing shows until there is some. */
const repPill = (t, cls = 'mt-rep') => (t && t.trim() ? `<span class="${cls} rep-text">★ ${esc(t.trim())}</span>` : '');

/* ------------------------------------------------------------------ */
/*  people                                                            */
/* ------------------------------------------------------------------ */

let people = new Map();          // id -> profile
let mtRows = new Map();          // id -> mt_profiles row
async function loadPeople() {
  const [{ data: ppl }, { data: mts }] = await Promise.all([
    supa.from('profiles').select('*').order('username'),
    supa.from('mt_profiles').select('user_id, char_name, photo_url, mood, headline')
  ]);
  people = new Map((ppl || []).map(p => [p.id, p]));
  mtRows = new Map((mts || []).map(m => [m.user_id, m]));
  // Players only see who their category lets them see (sql/categories.sql);
  // the directory also says who's an NPC, so real players can go first.
  const [dir, c] = await Promise.all([loadDirectory({ fresh: true }), loadCategoryList()]);
  cats = c;
  npcIds = new Set(dir.filter(r => r.is_npc).map(r => r.id));
  dir.forEach(r => { const p = people.get(r.id); if (p && !p.category_id) p.category_id = r.category_id; });
  if (!me.is_admin) visible = new Set(dir.map(r => r.id).concat(me.id));
}
let visible = null, npcIds = new Set(), cats = [];
const catOf = p => p.category_id;
/** Everyone shown in MyTime lists: players first, then by group, then by name. */
const players = () => sortPeople([...people.values()].filter(p => !p.is_admin && (!visible || visible.has(p.id))),
  { catOf, isNpc: p => npcIds.has(p.id), nameOf: p => nameOf(p.id) }, cats);
const playerTag = id => npcIds.has(id) ? '' : '<span class="player-tag">Player</span>';
const nameOf = id => mtRows.get(id)?.char_name || people.get(id)?.username || 'someone';
const userOf = id => people.get(id)?.username || '';
const photoOf = id => mtRows.get(id)?.photo_url || people.get(id)?.avatar_url || null;
const pic = (id, cls = '') => {
  const url = photoOf(id);
  return `<span class="mt-pic ${cls}">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : `<b>${esc(initials(nameOf(id)))}</b>`}</span>`;
};
const canSeePrivate = id => id === me.id || me.is_admin;

/* ------------------------------------------------------------------ */
/*  routing                                                           */
/* ------------------------------------------------------------------ */

function parseHash() {
  const [view, arg] = (location.hash.slice(1) || 'profile').split('/');
  return { view: view || 'profile', arg: arg || null };
}

async function route() {
  const { view, arg } = parseHash();
  $$('#mtNav [data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === view));
  const who = arg && people.has(arg) ? arg : me.id;
  main.classList.remove('mt-wide');
  window.scrollTo(0, 0);
  try {
    if (view === 'browse') await viewBrowse();
    else if (view === 'transcript') await viewTranscript(canSeePrivate(who) ? who : me.id);
    else if (view === 'freetime') await viewFreeTime(canSeePrivate(who) ? who : me.id);
    else if (view === 'gm' && me.is_admin) await viewGM();
    else await viewProfile(who);
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="mt-empty">${esc(sqlMsg(e))}</div>`;
  }
}
const goto = (view, id = null) => {
  const h = '#' + view + (id && id !== me.id ? '/' + id : '');
  if (location.hash === h) route(); else location.hash = h;
};
window.addEventListener('hashchange', route);

/* ------------------------------------------------------------------ */
/*  profile                                                           */
/* ------------------------------------------------------------------ */

async function viewProfile(uid) {
  const own = uid === me.id;
  const [{ data: p, error }, { data: rep }, { data: comments }] = await Promise.all([
    supa.from('mt_profiles').select('*').eq('user_id', uid).maybeSingle(),
    supa.from('ft_reputation').select('level').eq('user_id', uid).maybeSingle(),
    supa.from('mt_comments').select('*').eq('profile_id', uid).order('created_at', { ascending: false }).limit(40)
  ]);
  if (error) throw error;
  const v = p || {};
  const name = v.char_name || userOf(uid);
  const first = esc(name.split(' ')[0]);
  const top8 = (v.top8 || []).filter(id => people.has(id)).slice(0, 8);
  const level = rep?.level || '';
  const row = (k, val) => val ? `<tr><th>${k}</th><td>${esc(val)}</td></tr>` : '';
  const interests = [row('Likes', v.likes), row('Dislikes', v.dislikes), row('Favorite Hero', v.favorite_hero)].join('');
  const details = [row('Status', v.status), row('Height / Weight', v.height_weight), row('Birthday', v.birthday),
    row('Birthplace', v.birthplace)].join('');
  const myTop = mtRows.get(me.id)?.top8 || [];

  main.innerHTML = `
    <div class="mt-profile">
      <aside class="mt-col mt-left">
        <h1 class="mt-name">${esc(name)}</h1>
        <div class="mt-idcard">
          <button class="mt-photo" type="button" ${photoOf(uid) ? 'data-zoom' : ''}>${pic(uid, 'xl')}</button>
          <div class="mt-idinfo">
            <q>${esc(v.headline || DEFAULT_HEADLINE)}</q>
            ${v.status ? `<span>${esc(v.status)}</span>` : ''}
            ${v.birthplace ? `<span>${esc(v.birthplace)}</span>` : ''}
            ${repPill(level)}
            ${own ? '<span class="mt-online"><i></i>Online now!</span>' : ''}
          </div>
        </div>
        ${v.mood ? `<div class="mt-mood"><b>Mood:</b> ${esc(v.mood)}</div>` : ''}
        ${canSeePrivate(uid) ? `<div class="mt-viewmy"><b>View my:</b>
          <a href="#transcript${own ? '' : '/' + uid}">Transcript</a> · <a href="#freetime${own ? '' : '/' + uid}">Free Time</a></div>` : ''}
        ${own || me.is_admin ? `<button class="mt-edit-btn" id="mtEdit" type="button">✎ Edit ${own ? 'my' : 'this'} profile</button>` : ''}

        <section class="mt-box">
          <h3>Contacting ${esc(name)}</h3>
          <div class="mt-contact">
            <a href="app.html"><span>✉</span>Send Message</a>
            ${!own ? `<button type="button" id="mtAddFriend"><span>${myTop.includes(uid) ? '✓' : '＋'}</span>${myTop.includes(uid) ? 'In your Top 8' : 'Add to Top 8'}</button>` : '<a href="#browse"><span>👥</span>Browse people</a>'}
            <button type="button" id="mtToComment"><span>💬</span>Leave a Comment</button>
            <a href="#freetime${own ? '' : '/' + uid}" ${canSeePrivate(uid) ? '' : 'hidden'}><span>⏳</span>Free Time</a>
          </div>
        </section>

        ${v.song ? `<div class="mt-player"><span class="mt-play">▶</span><span class="mt-song"><b>${esc(v.song)}</b><i><em style="width:${20 + (v.song.length * 7) % 60}%"></em></i></span><small>${1 + v.song.length % 3}:${String(10 + (v.song.length * 13) % 49).padStart(2, '0')}</small></div>` : ''}

        <section class="mt-box">
          <h3>${esc(name)}'s Interests</h3>
          ${interests ? `<table class="mt-table">${interests}</table>` : '<p class="mt-none">Nothing here yet.</p>'}
        </section>
        <section class="mt-box">
          <h3>${esc(name)}'s Details</h3>
          ${details ? `<table class="mt-table">${details}</table>` : '<p class="mt-none">Nothing here yet.</p>'}
        </section>
      </aside>

      <section class="mt-col mt-right">
        <div class="mt-network"><b>${esc(name)}</b> ${own ? 'is you.' : 'is in your extended network'}</div>

        <section class="mt-box">
          <h3>${esc(name)}'s Blurbs</h3>
          <h4>About me:</h4>
          <div class="mt-prose">${v.about_me ? paras(v.about_me) : '<p class="mt-none">…</p>'}</div>
          <h4>Who I'd like to meet:</h4>
          <div class="mt-prose">${v.want_to_meet ? paras(v.want_to_meet) : '<p class="mt-none">…</p>'}</div>
        </section>

        ${v.relationships ? `<section class="mt-box"><h3>${esc(name)}'s Relationships</h3><div class="mt-prose">${paras(v.relationships)}</div></section>` : ''}

        <section class="mt-box">
          <h3>${esc(name)}'s Friend Space</h3>
          <p class="mt-friendcount"><b>${esc(name)}</b> has <b class="hot">${top8.length}</b> friend${top8.length === 1 ? '' : 's'} in their Top 8.</p>
          <div class="mt-top8">${top8.map(id => `
            <a class="mt-friend" href="#profile/${esc(id)}">${pic(id, 'lg')}<span>${esc(nameOf(id))}</span></a>`).join('')
            || `<p class="mt-none">${own ? 'Pick your Top 8 in Edit profile.' : 'No Top 8 yet.'}</p>`}</div>
        </section>

        <section class="mt-box" id="mtComments">
          <h3>${esc(name)}'s Friends Comments</h3>
          <p class="mt-friendcount">Displaying <b class="hot">${comments?.length || 0}</b> comment${comments?.length === 1 ? '' : 's'}.</p>
          <form class="mt-comment-form" id="mtCommentForm">
            <textarea id="mtCommentText" rows="2" maxlength="1000" placeholder="Leave ${esc(first)} a comment…"></textarea>
            <button class="mt-btn" type="submit">Post</button>
          </form>
          <div class="mt-comments">${(comments || []).map(c => `
            <div class="mt-comment">
              <a class="mt-comment-who" href="#profile/${esc(c.author_id)}">${pic(c.author_id)}<span>${esc(nameOf(c.author_id))}</span></a>
              <div class="mt-comment-body">
                <div class="mt-comment-when">${icStamp(c, { fmt: 'short' })}
                  ${c.author_id === me.id || own || me.is_admin ? `<button type="button" data-delc="${esc(c.id)}" title="Delete">✕</button>` : ''}</div>
                <p>${esc(c.body).replace(/\n/g, '<br>')}</p>
              </div>
            </div>`).join('')}</div>
        </section>
      </section>
    </div>`;

  $('[data-zoom]', main)?.addEventListener('click', () => lightbox(photoOf(uid)));
  $('#mtEdit')?.addEventListener('click', () => openProfileEditor(uid, v));
  $('#mtToComment').addEventListener('click', () => { $('#mtCommentText').focus(); $('#mtComments').scrollIntoView({ behavior: 'smooth' }); });
  $('#mtAddFriend')?.addEventListener('click', async () => {
    const cur = mtRows.get(me.id)?.top8 || [];
    const next = cur.includes(uid) ? cur.filter(x => x !== uid) : [...cur, uid];
    if (next.length > 8) return toast('Your Top 8 is full. Edit your profile to swap someone out.', 'info');
    const { error } = await supa.from('mt_profiles').upsert({ user_id: me.id, top8: next, updated_at: new Date().toISOString() });
    if (error) return toast(sqlMsg(error), 'error');
    mtRows.set(me.id, { ...(mtRows.get(me.id) || {}), top8: next });
    toast(cur.includes(uid) ? 'Removed from your Top 8.' : 'Added to your Top 8!', 'ok');
    route();
  });
  $('#mtCommentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = $('#mtCommentText').value.trim();
    if (!body) return;
    const { error } = await supa.from('mt_comments').insert({ profile_id: uid, author_id: me.id, body });
    if (error) return toast(sqlMsg(error), 'error');
    playSound('sent'); route();
  });
  $$('[data-delc]', main).forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Delete this comment?')) return;
    const { error } = await supa.from('mt_comments').delete().eq('id', b.dataset.delc);
    if (error) return toast(error.message, 'error');
    route();
  }));
}

const paras = t => String(t || '').split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

function openProfileEditor(uid, v) {
  const root = $('#modalRoot');
  const f = (id, label, val, ph = '', type = 'input') => `
    <div class="field"><label for="${id}">${label}</label>
      ${type === 'area' ? `<textarea id="${id}" rows="3" placeholder="${esc(ph)}">${esc(val || '')}</textarea>`
        : `<input type="text" id="${id}" value="${esc(val || '')}" placeholder="${esc(ph)}" maxlength="200">`}</div>`;
  const top = new Set(v.top8 || []);
  root.innerHTML = `
    <div class="scrim"><div class="modal modal-wide mt-modal" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>Edit profile</h3><button class="icon-btn" data-x>✕</button></div>
      <div class="modal-body">
        <div class="mt-edit-grid">
          <div>
            <h5 class="mt-edit-h">The basics</h5>
            ${f('eName', 'Character name', v.char_name, userOf(uid))}
            <div class="field"><label>Picture <span class="muted">(character skin)</span></label>
              <div class="mt-photo-edit">${pic(uid, 'lg')}<input type="file" id="ePhoto" accept="image/*">
              <input type="text" id="ePhotoUrl" value="${esc(v.photo_url || '')}" placeholder="…or paste an image link"></div></div>
            ${f('eHead', 'Headline', v.headline, DEFAULT_HEADLINE)}
            ${f('eMood', 'Mood', v.mood, 'caffeinated')}
            ${f('eSong', 'Profile song', v.song, 'Artist – Song')}
            <h5 class="mt-edit-h">Details</h5>
            ${f('eStatus', 'Status', v.status, 'Single · Sophomore · On probation…')}
            ${f('eHW', 'Height / Weight', v.height_weight, '5\'9" / 150 lbs')}
            ${f('eBday', 'Birthday', v.birthday)}
            ${f('eBplace', 'Birthplace', v.birthplace)}
            <p class="muted small">Social class, languages and your biggest secret are on your Transcript, where only you and the GM can see them.</p>
          </div>
          <div>
            <h5 class="mt-edit-h">Interests</h5>
            ${f('eHero', 'Favorite hero', v.favorite_hero)}
            ${f('eLikes', 'Likes', v.likes, '', 'area')}
            ${f('eDislikes', 'Dislikes', v.dislikes, '', 'area')}
            <h5 class="mt-edit-h">Blurbs</h5>
            ${f('eAbout', 'About me', v.about_me, '', 'area')}
            ${f('eMeet', 'Who I\'d like to meet', v.want_to_meet, '', 'area')}
            ${f('eRel', 'Relationships', v.relationships, 'Who matters to your character, and how.', 'area')}
          </div>
        </div>
        <h5 class="mt-edit-h">Top 8 <small class="muted" id="eTopN"></small></h5>
        <div class="mt-top-pick">${players().filter(p => p.id !== uid).map(p => `
          <label><input type="checkbox" value="${esc(p.id)}" ${top.has(p.id) ? 'checked' : ''}>${pic(p.id)}<span>${esc(nameOf(p.id))}</span></label>`).join('')}</div>
        <div id="eMsg"></div>
      </div>
      <div class="modal-foot"><button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" id="eSave">Save profile</button></div>
    </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  const paintN = () => {
    const n = $$('.mt-top-pick input:checked', root).length;
    $('#eTopN', root).textContent = `${n} / 8`;
    $$('.mt-top-pick input:not(:checked)', root).forEach(i => { i.disabled = n >= 8; });
  };
  root.addEventListener('change', paintN); paintN();

  $('#eSave', root).addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.textContent = 'Saving…';
    const val = id => $(id, root).value.trim() || null;
    let photo = val('#ePhotoUrl');
    const file = $('#ePhoto', root).files[0];
    try {
      if (file) photo = await uploadFile('avatars', me.id, await shrinkImage(file, 900));
    } catch (err) { btn.disabled = false; btn.textContent = 'Save profile'; return toast(err.message, 'error'); }
    const row = {
      user_id: uid, char_name: val('#eName'), photo_url: photo, headline: val('#eHead'), mood: val('#eMood'),
      song: val('#eSong'), status: val('#eStatus'), height_weight: val('#eHW'), birthday: val('#eBday'),
      birthplace: val('#eBplace'),
      favorite_hero: val('#eHero'), likes: val('#eLikes'), dislikes: val('#eDislikes'), about_me: val('#eAbout'),
      want_to_meet: val('#eMeet'), relationships: val('#eRel'),
      top8: $$('.mt-top-pick input:checked', root).map(i => i.value), updated_at: new Date().toISOString()
    };
    const { error } = await supa.from('mt_profiles').upsert(row);
    if (error) {
      btn.disabled = false; btn.textContent = 'Save profile';
      $('#eMsg', root).innerHTML = `<div class="notice notice-error">${esc(sqlMsg(error))}</div>`;
      return;
    }
    mtRows.set(uid, row);
    toast('Profile saved.', 'ok'); close(); route();
  });
}

/* ------------------------------------------------------------------ */
/*  browse                                                            */
/* ------------------------------------------------------------------ */

async function viewBrowse() {
  const { data: reps } = await supa.from('ft_reputation').select('user_id, level');
  const rep = new Map((reps || []).map(r => [r.user_id, r.level]));
  const list = players();
  main.innerHTML = `
    <section class="mt-box mt-browse">
      <h3>Browse people</h3>
      <div class="mt-browse-bar"><input type="search" id="mtFind" placeholder="Search by name…"></div>
      ${filterBar(list, catOf, 'mytime-browse', cats)}
      <div class="mt-browse-grid">${list.map(p => `
        <a class="mt-card" href="#profile/${esc(p.id)}" data-cat="${esc(p.category_id || 'none')}" data-name="${esc((nameOf(p.id) + ' ' + p.username).toLowerCase())}">
          ${pic(p.id, 'lg')}
          <strong>${esc(nameOf(p.id))}</strong>
          <small>@${esc(p.username)}${playerTag(p.id)}</small>
          <q class="mt-card-head">${esc(mtRows.get(p.id)?.headline || DEFAULT_HEADLINE)}</q>
          ${mtRows.get(p.id)?.mood ? `<em>Mood: ${esc(mtRows.get(p.id).mood)}</em>` : ''}
          ${repPill(rep.get(p.id))}
        </a>`).join('') || '<p class="mt-none">Nobody here yet.</p>'}</div>
    </section>`;
  wireFilter(main, 'mytime-browse', { items: '.mt-card' });
  $('#mtFind').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    $$('.mt-card', main).forEach(c => { c.hidden = q && !c.dataset.name.includes(q); });
  });
}

/* ------------------------------------------------------------------ */
/*  transcript — the character sheet, laid out like the school's       */
/* ------------------------------------------------------------------ */

let transcriptTab = 'education';

async function getSheet(uid) {
  const { data, error } = await supa.from('sw_sheets').select('*').eq('user_id', uid).maybeSingle();
  if (error) throw error;
  return data;
}

/** The GM's Tier numbers (sw_tiers). Empty until the GM fills them in. */
let tierCache = null;
async function tierRows(fresh = false) {
  if (!tierCache || fresh) {
    const { data } = await supa.from('sw_tiers').select('*').order('tier');
    tierCache = data || [];
  }
  return tierCache;
}
const GM_FIELDS = ['tier', 'stage', 'overcap', 'flaw_levels', 'training', 'crucible', 'primed', 'notoriety', 'wild_die'];
const gmKey = s => JSON.stringify([s.gm_notes || '', ...GM_FIELDS.map(k => s.gm?.[k] || null)]);

/** GM only: Tier, notes and the rest live in sw_gm, because a player can read their whole sheet row. */
async function withGm(uid, s) {
  if (!me.is_admin) return s;
  const [{ data, error }] = await Promise.all([supa.from('sw_gm').select('*').eq('user_id', uid).maybeSingle(), tierRows()]);
  if (error) return { ...s, gm: {}, gm_locked: 'The GM details didn\'t load, so they can\'t be edited right now: ' + sqlMsg(error) };
  const out = { ...s, gm_notes: data?.notes || '', gm: Object.fromEntries(GM_FIELDS.map(k => [k, data?.[k] ?? null])) };
  out.gm_saved = gmKey(out);
  return out;
}
const checkOf = s => checkBuild(s, s.gm, (tierCache || []).find(t => t.tier === +s.gm?.tier));

function derivedOf(s) {
  const skill = n => (s.skills || []).find(x => x.name.toLowerCase() === n);
  const fighting = skill('fighting');
  const vigor = s.attributes?.vigor?.die || 4;
  const str = s.attributes?.strength?.die || 4;
  const d = s.derived || {};
  const armor = +d.armor || 0;
  return {
    parry: d.parry ?? (2 + (fighting ? fighting.die / 2 : 0)),
    toughness: d.toughness ?? (2 + vigor / 2 + armor),
    armor,
    pace: d.pace ?? 6,
    dash: d.dash ?? 'd6',
    // Savage Worlds load limit: d4 20, d6 40, d8 60, d10 80, d12 100. Max carry is 4× that.
    encumbrance: d.encumbrance ?? (str / 2 - 1) * 20,
    carry: d.carry ?? (d.encumbrance ?? (str / 2 - 1) * 20) * 4
  };
}

async function viewTranscript(uid) {
  if (!canSeePrivate(uid)) uid = me.id;          // transcripts are private
  const sheet = await getSheet(uid);
  const { data: priv } = await supa.from('mt_private').select('*').eq('user_id', uid).maybeSingle();
  const pv = priv || {};
  const s = await withGm(uid, { hero: {}, live: {}, ...(sheet || blankSheet(uid)) });
  const { data: rep } = await supa.from('ft_reputation').select('level').eq('user_id', uid).maybeSingle();
  const d = derivedOf(s);
  const own = uid === me.id;
  const pw = s.power || {};
  const canRoll = own && !!sheet;
  const { data: merit } = await supa.from('sw_merit').select('*').eq('user_id', uid).order('created_at', { ascending: false });
  const { data: mNotes } = me.is_admin && merit?.length ? await supa.from('sw_merit_notes').select('*').in('merit_id', merit.map(r => r.id)) : { data: [] };
  const meritNotes = new Map((mNotes || []).map(n => [n.merit_id, n.note]));
  const check = me.is_admin && sheet ? checkOf(s) : null;
  const shop = transcriptTab === 'shop' ? await loadShop(uid) : null;
  const dieRow = (label, t, key) => `
    <tr class="tr-die">
      <td class="tr-d">D</td><td class="tr-n">${t.die || 4}</td><td class="tr-d">+</td><td class="tr-m">${t.mod ? t.mod : ''}</td>
      <td class="tr-label">${esc(label)}</td>
      ${canRoll ? `<td class="tr-roll"><button type="button" data-rolltrait="${esc(key)}" title="Roll ${esc(label)}">🎲</button></td>` : ''}
    </tr>`;
  const list = (rows, cls = '', empty = 5) => {
    const filled = rows.map(r => `<tr><th>${esc(r.name || '')}${r.severity ? ` <small>(${esc(r.severity)})</small>` : ''}</th><td>${esc(r.desc || r.notes || '')}</td></tr>`);
    while (filled.length < empty) filled.push('<tr><th></th><td></td></tr>');
    return `<table class="tr-table tr-list ${cls}">${filled.join('')}</table>`;
  };

  const tabs = {
    education: `
      <div class="tr-personal-head"><h4 class="tr-h">Personal record</h4>
        <button type="button" class="tr-editlink" id="trPersonal">✎ Edit</button></div>
      <table class="tr-table tr-kv tr-personal">
        <tr><th>Familial Social Class</th><td>${esc(pv.social_class || '')}</td></tr>
        <tr><th>Languages</th><td>${esc(pv.languages || '')}</td></tr>
        <tr><th>Fears / Biggest Secret</th><td>${esc(pv.secret || '')}</td></tr>
      </table>
      <table class="tr-table tr-derived">
        <tr><th>Parry <small>(2 + Fighting/2)</small></th><td>${d.parry}</td><th>Toughness <small>(2 + Vigor/2)</small></th><td>${d.toughness}${d.armor ? ` (${d.armor})` : ''}</td></tr>
        <tr><th>Pace</th><td>${esc(d.pace)} Blocks</td><th>Dash</th><td>${esc(d.dash)}</td></tr>
        <tr><th>Encumbrance level <small>(lbs)</small></th><td>${esc(d.encumbrance)}</td><th>Maximum carry <small>(lbs)</small></th><td>${esc(d.carry)}</td></tr>
      </table>
      ${statusStrip(s, repPill(rep?.level, 'tr-pill'))}
      ${meritHtml(merit, meritNotes, me.is_admin)}
      <h4 class="tr-h">Attributes</h4>
      <table class="tr-table tr-points"><tr><th>Attribute points</th><td>${s.attr_points || 0}</td></tr></table>
      <table class="tr-table tr-dice">${ATTRS.map(a => dieRow(cap(a), s.attributes?.[a] || {}, a)).join('')}</table>
      <h4 class="tr-h">Skills</h4>
      <table class="tr-table tr-points"><tr><th>Skill points</th><td>${s.skill_points || 0}</td></tr></table>
      <table class="tr-table tr-dice tr-skills">${(s.skills || []).map(k =>
        dieRow(`${k.name} (${cap(k.attr || SKILLS[k.name] || 'smarts')})`, k, k.name.toLowerCase())).join('')}</table>`,
    activities: `
      <table class="tr-table tr-kv">
        <tr><th>Power</th><td>${esc(pw.name || '')}</td></tr>
        ${pw.level && !(pw.abilities || []).length ? `<tr><th>Level</th><td>${esc(pw.level)}</td></tr>` : ''}
      </table>
      ${heroPanels(s)}
      <h4 class="tr-h">Abilities</h4>
      ${abilityCards(s)}
      <table class="tr-table tr-kv">
        <tr><th>Trigger <small>(what causes the power to activate)</small></th><td>${esc(pw.trigger || '')}</td></tr>
        <tr><th>Tells</th><td>${esc(pw.tells || '')}</td></tr>
        <tr><th>Weaknesses</th><td>${esc(pw.weaknesses || '')}</td></tr>
      </table>
      <h4 class="tr-h">Boosts / Edges</h4>
      ${list(s.edges || [])}
      <h4 class="tr-h">Hindrances</h4>
      ${list(s.hindrances || [], 'tr-pink', 4)}`,
    finaid: `
      <h4 class="tr-h">Gear</h4>
      ${list(s.gear || [], '', 6)}
      <h4 class="tr-h">Suits</h4>
      ${list(s.suits || [], '', 3)}
      ${me.is_admin && s.gm_notes ? `<h4 class="tr-h">GM notes <small>(only you see these)</small></h4><div class="tr-note">${paras(s.gm_notes)}</div>` : ''}`,
    shop: shop ? shopHtml(uid, shop, (merit || []).reduce((n, r) => n + r.amount, 0)) : ''
  };

  main.classList.add('mt-wide');
  main.innerHTML = `
    ${me.is_admin ? `
      <div class="mt-gmbar">
        <strong>GM</strong> · ${esc(nameOf(uid))}'s sheet ${sheet ? '' : '<em>— not filled in yet</em>'}
        <span class="mt-spacer"></span>
        <button class="mt-btn" id="trQuick">⚡ Quick entry</button>
        <button class="mt-btn ghost" id="trEdit">✎ Edit sheet</button>
        ${sheet ? `<button class="mt-btn ghost" id="trMerit">＋ Merit</button>
        <button class="mt-btn ghost" id="trLive">◷ Live state</button>
        <span class="mt-stepper" title="Wounds"><button data-adj="wounds:-1">−</button>🩸 ${s.wounds}<button data-adj="wounds:1">+</button></span>
        <span class="mt-stepper" title="Fatigue"><button data-adj="fatigue:-1">−</button>💤 ${s.fatigue}<button data-adj="fatigue:1">+</button></span>` : ''}
        ${sheet ? gmLine(s, check) : ''}
      </div>` : ''}
    <div class="tr-folder">
      <div class="tr-paper">
        <header class="tr-head">
          ${pic(uid, 'lg')}
          <div><small>Student Transcript</small><h2>${esc(nameOf(uid))}</h2>
            <span>${s.hero?.hero_name ? `<b class="tr-heroname">${esc(s.hero.hero_name)}</b> · ` : ''}@${esc(userOf(uid))}</span>
            ${heroChips(s)}</div>
          <span class="tr-seal">OFFICIAL<br>RECORD</span>
        </header>
        ${!sheet && !me.is_admin ? '<p class="tr-empty">GM is yet to fill in your record.</p>' : ''}
        <div class="tr-body">${tabs[transcriptTab]}</div>
      </div>
      <nav class="tr-tabs" aria-label="Sections">
        <button type="button" data-ttab="education" class="${transcriptTab === 'education' ? 'on' : ''}">Education</button>
        <button type="button" data-ttab="activities" class="${transcriptTab === 'activities' ? 'on' : ''}">Activities</button>
        <button type="button" data-ttab="finaid" class="${transcriptTab === 'finaid' ? 'on' : ''}">Fin-Aid</button>
        <button type="button" data-ttab="shop" class="${transcriptTab === 'shop' ? 'on' : ''}">Shop</button>
      </nav>
      <span class="tr-rings"><i></i><i></i></span>
    </div>`;

  $$('[data-ttab]', main).forEach(b => b.addEventListener('click', () => { transcriptTab = b.dataset.ttab; viewTranscript(uid); }));
  $$('[data-rolltrait]', main).forEach(b => b.addEventListener('click', () =>
    openRoller({ me, kind: 'mytime', title: 'Roll ' + b.closest('tr').querySelector('.tr-label').textContent,
      rollFn: async (_t, mod) => {
        const { data, error } = await supa.rpc('sw_roll', { p_trait: b.dataset.rolltrait, p_mod: mod, p_kind: 'mytime' });
        if (error) throw error; return data;
      }, options: [b.dataset.rolltrait] })));
  $('#trPersonal')?.addEventListener('click', () => openPersonalEditor(uid, pv));
  if (shop) wireShop(uid, s, shop, (merit || []).reduce((n, r) => n + r.amount, 0));
  $$('[data-meritdel]', main).forEach(b => b.addEventListener('click', async () => {
    const r = merit.find(x => x.id === b.dataset.meritdel);
    if (!r || !confirm(`Remove "${r.reason}" (${r.amount > 0 ? '+' : ''}${r.amount} Merit)?`)) return;
    const { error } = await supa.from('sw_merit').delete().eq('id', r.id);
    if (error) return toast(sqlMsg(error), 'error');
    viewTranscript(uid);
  }));
  $('#trMerit')?.addEventListener('click', () => openMerit(uid));
  $('#trLive')?.addEventListener('click', () => openLive(uid, s));
  if (own) showRerolls(() => viewTranscript(uid));
  $('#trQuick')?.addEventListener('click', () => openQuickEntry(uid, s, !sheet));
  $('#trEdit')?.addEventListener('click', () => openSheetEditor(uid, s, !sheet));
  $$('[data-adj]', main).forEach(b => b.addEventListener('click', async () => {
    const [k, n] = b.dataset.adj.split(':');
    const val = Math.max(0, Math.min(k === 'wounds' ? 6 : 5, (s[k] || 0) + +n));
    const { error } = await supa.from('sw_sheets').update({ [k]: val, updated_at: new Date().toISOString() }).eq('user_id', uid);
    if (error) return toast(sqlMsg(error), 'error');
    viewTranscript(uid);
  }));
}

/** The GM's line under the bar: Tier, Levels and anything out of bounds. */
function gmLine(s, check) {
  if (s.gm_locked) return `<p class="gm-line warn">${esc(s.gm_locked)}</p>`;
  if (!s.gm?.tier) return '<p class="gm-line">No Tier set. Add it in ✎ Edit sheet → GM only.</p>';
  const bits = [`Tier ${s.gm.tier}${s.gm.stage ? ` · Stage ${esc(s.gm.stage)}` : ''}`,
    check ? `${check.used}${check.have != null ? ` of ${check.have}` : ''} Levels` : 'No numbers for this Tier yet (GM page → Tier numbers)',
    s.gm.primed ? 'Primed' : ''].filter(Boolean);
  return `<p class="gm-line">${bits.join(' · ')} <small>only you see this</small></p>
    ${check?.warnings.length ? `<ul class="gm-warn">${check.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`;
}

/** A small dark pop-up. Returns { root, close }. */
function popup(title, body, saveLabel, onSave) {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="scrim"><div class="modal mt-pop" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-x aria-label="Close">✕</button></div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot"><button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" id="popSave">${esc(saveLabel)}</button></div>
    </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  $('#popSave', root).addEventListener('click', async e => {
    const b = e.currentTarget; b.disabled = true;
    if (await onSave(root) === false) b.disabled = false; else close();
  });
  return { root, close };
}

function openMerit(uid) {
  popup(`Merit · ${nameOf(uid)}`, `
    <div class="field"><label for="mrAmt">Amount</label><input type="number" id="mrAmt" value="1" min="-100" max="100">
      <small class="muted">Use a minus number to take Merit away.</small></div>
    <div class="field"><label for="mrWhy">Reason <span class="muted">(the player sees this)</span></label><input type="text" id="mrWhy" maxlength="200" placeholder="Protected the crowd at the docks"></div>
    <div class="field"><label for="mrNote">Private note <span class="muted">(only you)</span></label><textarea id="mrNote" rows="2"></textarea></div>`,
  'Save Merit', async root => {
    const n = Math.round(+$('#mrAmt', root).value), why = $('#mrWhy', root).value.trim();
    if (!n) { toast('Enter an amount.', 'error'); return false; }
    if (!why) { toast('Write a reason. The player sees it.', 'error'); return false; }
    const { error } = await supa.rpc('sw_give_merit', { p_user: uid, p_amount: n, p_reason: why, p_note: $('#mrNote', root).value.trim() || null });
    if (error) { toast(sqlMsg(error), 'error'); return false; }
    toast('Merit saved.', 'ok'); viewTranscript(uid);
  });
}

/** Overdrive, this scene's Style and trackers such as Heat. Kept apart from the build. */
function openLive(uid, s) {
  const L = s.live || {};
  const row = t => `<div class="se-row" data-track><input type="text" data-k="name" value="${esc(t.name || '')}" placeholder="Heat" aria-label="Tracker name" style="flex:2">
    <input type="number" data-k="value" value="${esc(t.value ?? 0)}" aria-label="Now"><span class="se-of">of</span>
    <input type="number" data-k="max" value="${esc(t.max ?? '')}" aria-label="Most it can be"><button type="button" class="qe-x" data-rm aria-label="Remove tracker">✕</button></div>`;
  const { root } = popup(`Live state · ${nameOf(uid)}`, `
    <div class="field"><label for="lvOd">Overdrive</label><select id="lvOd"><option value="ready">Ready</option><option value="used" ${L.overdrive === 'used' ? 'selected' : ''}>Used</option></select></div>
    <div class="field"><label for="lvSt">Style this scene</label><select id="lvSt"><option value="">As on the sheet</option>
      ${Object.entries(STYLES).map(([k, v]) => `<option value="${k}" ${L.scene_style === k ? 'selected' : ''}>${v.name}</option>`).join('')}</select></div>
    <h5 class="mt-edit-h">Trackers</h5><div class="se-rows" id="lvTr">${(L.trackers || []).map(row).join('')}</div>
    <button type="button" class="se-add" id="lvAdd">＋ Add a tracker</button>`,
  'Save live state', async r => {
    const trackers = $$('[data-track]', r).map(el => {
      const g = k => $(`[data-k="${k}"]`, el).value.trim();
      return { name: g('name'), value: +g('value') || 0, ...(g('max') !== '' ? { max: +g('max') } : {}) };
    }).filter(t => t.name);
    const { error } = await supa.rpc('sw_set_live', { p_user: uid, p_patch: { overdrive: $('#lvOd', r).value, scene_style: $('#lvSt', r).value || null, trackers } });
    if (error) { toast(sqlMsg(error), 'error'); return false; }
    viewTranscript(uid);
  });
  $('#lvAdd', root).addEventListener('click', () => { $('#lvTr', root).insertAdjacentHTML('beforeend', row({})); $('#lvTr [data-track]:last-child input', root).focus(); });
  $('#lvTr', root).addEventListener('click', e => { if (e.target.closest('[data-rm]')) e.target.closest('[data-track]').remove(); });
}

/** Rerolls the GM has granted, at the top of the player's own pages. */
async function showRerolls(after) {
  const { data } = await supa.from('sw_rolls').select('*').eq('user_id', me.id).eq('reroll_state', 'granted').order('created_at');
  if (!data?.length) return;
  $('.mt-rerolls', main)?.remove();
  main.insertAdjacentHTML('afterbegin', `<div class="mt-rerolls">${data.map(r => `<div><span>The GM granted you a reroll on <b>${esc(r.label)} ${r.best_total}</b>. The better total is kept.</span>
    <button type="button" class="mt-btn" data-reroll="${esc(r.id)}">Reroll</button></div>`).join('')}</div>`);
  $$('[data-reroll]', main).forEach(b => b.addEventListener('click', () => {
    const r = data.find(x => x.id === b.dataset.reroll);
    openRoller({ me, kind: r.context_kind, title: 'Reroll ' + r.label, options: [r.trait], fixedMod: r.modifier,
      rollFn: async () => { const { data: d, error } = await supa.rpc('sw_reroll', { p_roll: r.id }); if (error) throw error; return d; },
      onDone: after });
  }));
}

/* ------------------------------------------------------------------ */
/*  The shop (sql/mytime-judge-shop.sql): the GM offers upgrades, the  */
/*  player picks one, the GM adds it to the transcript by hand.        */
/* ------------------------------------------------------------------ */

const SHOP_KIND = { trait: 'Trait increase', edge: 'Edge', other: 'Upgrade' };

async function loadShop(uid) {
  const [it, rq] = await Promise.all([
    supa.from('mt_shop_items').select('*').order('created_at'),
    supa.from('mt_shop_requests').select('*').eq('user_id', uid).order('created_at', { ascending: false })
  ]);
  if (it.error || rq.error) return { missing: true, items: [], reqs: [] };
  const items = (it.data || []).filter(i => (!i.for_user || i.for_user === uid) && (me.is_admin || i.active));
  return { items, reqs: rq.data || [] };
}

const price = i => i.merit_cost != null ? (i.merit_cost ? `${i.merit_cost} Merit` : 'Free') : '';
const heldMerit = shop => shop.reqs.filter(q => q.status === 'requested').reduce((n, q) => n + (q.merit_cost || 0), 0);

function shopHtml(uid, shop, total) {
  if (shop.missing) return me.is_admin
    ? '<p class="tr-empty">Run sql/mytime-judge-shop.sql in Supabase to open the shop.</p>'
    : '<p class="tr-empty">The shop isn\'t open yet.</p>';
  const own = uid === me.id;
  const waiting = new Set(shop.reqs.filter(q => q.status === 'requested').map(q => q.item_id));
  const held = heldMerit(shop), free = total - held;
  const item = i => `
    <div class="tr-shop-item k-${esc(i.kind)} ${i.active ? '' : 'off'}">
      <div class="tr-shop-top">
        <span class="tr-shop-kind">${esc(SHOP_KIND[i.kind] || 'Upgrade')}</span>
        <strong>${esc(i.name)}</strong>
        ${price(i) || i.cost ? `<span class="tr-shop-cost">${esc([price(i), i.cost].filter(Boolean).join(' · '))}</span>` : ''}
      </div>
      ${i.description ? `<p>${esc(i.description)}</p>` : ''}
      <div class="tr-shop-acts">
        ${me.is_admin ? `<small>${i.for_user ? `Only ${esc(nameOf(i.for_user))}` : 'Everyone'}${i.active ? '' : ' · hidden'}</small>
          <button type="button" data-shopedit="${esc(i.id)}">✎ Edit</button>
          <button type="button" data-shopdel="${esc(i.id)}">Remove</button>` : ''}
        ${own ? (waiting.has(i.id) ? '<span class="tr-shop-wait">Picked · waiting for the GM</span>'
          : (i.merit_cost || 0) > free && !me.is_admin ? `<span class="tr-shop-wait">${i.merit_cost - free} more Merit needed</span>`
          : `<button type="button" class="tr-shop-pick" data-shoppick="${esc(i.id)}">Choose this</button>`) : ''}
      </div>
    </div>`;
  const STATUS = { requested: ['Waiting for the GM', ''], done: ['Added to the transcript', 'ok'], declined: ['Not this time', 'no'] };
  const pick = q => { const st = STATUS[q.status] || STATUS.requested; return `
    <tr class="tr-shop-req">
      <th>${esc(q.item_name)}${q.merit_cost ? ` <span class="tr-shop-cost">${q.merit_cost} Merit</span>` : ''}${q.choice ? `<small>${esc(q.choice)}</small>` : ''}</th>
      <td>${q.note ? `<span class="tr-shop-note">“${esc(q.note)}”</span>` : ''}${q.gm_note ? `<span class="tr-shop-gm">GM: ${esc(q.gm_note)}</span>` : ''}</td>
      <td class="tr-shop-st ${st[1]}">${st[0]}
        ${q.status === 'requested' && me.is_admin ? `<span class="tr-shop-decide">
          <button type="button" data-shopdone="${esc(q.id)}">Review</button>
          <button type="button" data-shopno="${esc(q.id)}">Decline</button></span>` : ''}
        ${q.status === 'done' && me.is_admin && (q.applied || q.merit_cost) ? `<button type="button" data-shopundo="${esc(q.id)}">Undo</button>` : ''}
        ${q.status === 'requested' && own && !me.is_admin ? `<button type="button" data-shopcancel="${esc(q.id)}">Take back</button>` : ''}
      </td>
    </tr>`; };
  return `
    <div class="tr-shop-head"><h4 class="tr-h">Shop</h4>
      ${me.is_admin ? `<span>${shop.items.some(i => i.change) ? '' : '<button type="button" class="tr-editlink" id="shopStd">Add the standard list</button>'}<button type="button" class="tr-editlink" id="shopNew">＋ Offer an upgrade</button></span>` : ''}</div>
    <p class="tr-merit-total tr-shop-bal"><b>${free}</b> Merit to spend${held ? ` <small>${held} more held for picks waiting on the GM</small>` : ''}</p>
    <p class="tr-shop-intro">${me.is_admin
      ? `Upgrades on offer to ${esc(nameOf(uid))}. When they pick one, press Review to see what changes, then approve it.`
      : 'Upgrades the GM is offering you. Pick one, and once the GM approves it your Merit is spent and your transcript updates.'}</p>
    <div class="tr-shop-list">${shop.items.map(item).join('') || '<p class="tr-empty">Nothing on offer right now.</p>'}</div>
    ${shop.reqs.length ? `<h4 class="tr-h">${own ? 'Your picks' : 'Their picks'}</h4>
      <table class="tr-table tr-shop-reqs">${shop.reqs.map(pick).join('')}</table>` : ''}`;
}

function mtModal(title, body, foot) {
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="scrim"><div class="modal mt-modal mt-pop" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-x>✕</button></div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot">${foot}</div>
    </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  return { root, close };
}

function wireShop(uid, s, shop, total) {
  const again = () => viewTranscript(uid);
  const fail = e => toast(/mt_shop\w*["' ].*does not exist/.test(e.message) ? 'Run sql/mytime-judge-shop.sql in Supabase first.' : sqlMsg(e), 'error');

  // GM: offer / edit / remove.
  const editItem = (i = {}) => {
    const { root, close } = mtModal(i.id ? 'Edit offer' : 'Offer an upgrade', `
      <div class="field"><label for="shName">What is it?</label>
        <input type="text" id="shName" maxlength="120" value="${esc(i.name || '')}" placeholder="e.g. Raise a skill one die, Quick (edge)"></div>
      <div class="field"><label for="shKind">Kind</label>
        <select id="shKind">${Object.entries(SHOP_KIND).map(([k, l]) => `<option value="${k}" ${(i.kind || 'trait') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="se-two"><div class="field"><label for="shMerit">Price in Merit</label>
        <input type="number" id="shMerit" min="0" max="1000" value="${esc(i.merit_cost ?? (i.id ? '' : 5))}"></div>
      <div class="field"><label for="shCost">Anything else it needs</label>
        <input type="text" id="shCost" maxlength="80" value="${esc(i.cost || '')}" placeholder="A story moment"></div></div>
      <div class="field"><label for="shChange">What it does when you approve it</label>
        <select id="shChange">${Object.entries(CHANGES).map(([k, l]) => `<option value="${k}" ${(i.change?.type || '') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <div class="field" id="shNameWrap"><label for="shTarget" id="shTargetL"></label><input type="text" id="shTarget" maxlength="120" value="${esc(i.change?.name || '')}"></div>
      <div class="field" id="shEdgeWrap"><label for="shEdge">What the Edge does</label><input type="text" id="shEdge" maxlength="400" value="${esc(i.change?.desc || '')}"></div>
      <div class="field"><label for="shDesc">Details <span class="muted">(optional)</span></label>
        <textarea id="shDesc" rows="3">${esc(i.description || '')}</textarea></div>
      <div class="field"><label for="shFor">Offered to</label>
        <select id="shFor"><option value="">Everyone</option>
          <option value="${esc(uid)}" ${i.for_user === uid ? 'selected' : ''}>Only ${esc(nameOf(uid))}</option></select></div>
      <label class="check"><input type="checkbox" id="shOn" ${i.active === false ? '' : 'checked'}> <span>Show it in the shop</span></label>`,
      `<button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" id="shSave">${i.id ? 'Save' : 'Offer it'}</button>`);
    const showFields = () => {
      const t = $('#shChange', root).value;
      $('#shNameWrap', root).hidden = !['trait', 'edge'].includes(t); $('#shEdgeWrap', root).hidden = t !== 'edge';
      $('#shTargetL', root).textContent = t === 'edge' ? 'Which Edge (blank lets them choose)' : 'Which trait';
    };
    $('#shChange', root).addEventListener('change', showFields); showFields();
    $('#shSave', root).addEventListener('click', async (e) => {
      const t = $('#shChange', root).value, target = $('#shTarget', root).value.trim(), mc = $('#shMerit', root).value.trim();
      if (t === 'trait' && !target) return toast('Say which trait goes up.', 'error');
      const change = !t ? null : { type: t, ...(['trait', 'edge'].includes(t) && target ? { name: target } : {}), ...(t === 'edge' && $('#shEdge', root).value.trim() ? { desc: $('#shEdge', root).value.trim() } : {}) };
      const name = $('#shName', root).value.trim();
      if (!name) return toast('Give it a name.', 'error');
      e.currentTarget.disabled = true;
      const row = { name, kind: $('#shKind', root).value, merit_cost: mc === '' ? null : Math.max(0, Math.round(+mc)), change, cost: $('#shCost', root).value.trim() || null,
        description: $('#shDesc', root).value.trim() || null, for_user: $('#shFor', root).value || null, active: $('#shOn', root).checked };
      const { error } = i.id ? await supa.from('mt_shop_items').update(row).eq('id', i.id)
                             : await supa.from('mt_shop_items').insert(row);
      if (error) { e.currentTarget.disabled = false; return fail(error); }
      close(); toast(i.id ? 'Saved.' : 'It\'s in the shop.', 'ok'); again();
    });
  };
  $('#shopNew')?.addEventListener('click', () => editItem());
  $('#shopStd')?.addEventListener('click', async (e) => {
    if (!confirm(`Add ${STANDARD_OFFERS.length} standard offers for everyone? You can edit or remove each one after.`)) return;
    e.target.disabled = true;
    const { error } = await supa.from('mt_shop_items').insert(STANDARD_OFFERS);
    if (error) { e.target.disabled = false; return fail(error); }
    toast('The standard list is in the shop.', 'ok'); again();
  });
  $$('[data-shopedit]', main).forEach(b => b.addEventListener('click', () => editItem(shop.items.find(i => i.id === b.dataset.shopedit))));
  $$('[data-shopdel]', main).forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Take this out of the shop? Picks already made stay listed.')) return;
    const { error } = await supa.from('mt_shop_items').delete().eq('id', b.dataset.shopdel);
    if (error) return fail(error);
    again();
  }));

  // Player: pick one.
  $$('[data-shoppick]', main).forEach(b => b.addEventListener('click', () => {
    const i = shop.items.find(x => x.id === b.dataset.shoppick);
    const t = i.change?.type, skills = s.skills || [];
    const die = x => dieLabel(x?.die || 4, x?.mod || 0);
    const opt = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;
    const skillOpts = list => list.map(k => opt(k.name, `${k.name} (${die(k)})`)).join('');
    const low = skills.filter(k => belowAttr(s, k));
    const attrOpts = ATTRS.map(a => opt(cap(a), `${cap(a)} (${die(s.attributes?.[a])})`)).join('');
    const known = new Set(skills.map(k => k.name.toLowerCase()));
    const field = (id, label, inner) => `<div class="field"><label for="${id}">${label}</label>${inner}</div>`;
    const ask = {
      skills: () => field('spA', 'Which skill goes up?', `<select id="spA">${skillOpts(skills)}</select>`)
        + `<div id="spBWrap">${field('spB', 'And a second one?', '<select id="spB"></select><small class="muted">You get a second skill when both are lower than their attribute.</small>')}</div>`,
      attribute: () => field('spA', 'Which attribute goes up?', `<select id="spA">${attrOpts}</select>`),
      new_skill: () => field('spA', 'Which skill?', `<input type="text" id="spA" list="spList" maxlength="60"><datalist id="spList">${Object.keys(SKILLS).filter(k => !known.has(k.toLowerCase())).map(k => opt(k, k)).join('')}</datalist>`),
      edge: () => i.change.name ? '' : field('spA', 'Which Edge?', '<input type="text" id="spA" maxlength="120">'),
      training: () => field('spA', 'Where does the Level go?', `<select id="spA"><option value="">Save it for later</option>${(s.power?.abilities || []).map(a => opt(a.name, `${a.name} (Level ${String(a.level || 0).replace(/\D/g, '') || 0})`)).join('')}</select>`),
      trait: () => ''
    }[t] || (() => i.kind === 'trait'
      ? field('spA', 'Which one goes up?', `<select id="spA">${attrOpts}${skillOpts(skills)}</select>`)
      : field('spA', 'Your choice <span class="muted">(if the offer lets you choose)</span>', '<input type="text" id="spA" maxlength="120">'));
    const { root, close } = mtModal(i.name, `
      ${i.description ? `<p class="muted small">${esc(i.description)}</p>` : ''}
      ${i.merit_cost ? `<p class="tr-shop-price">Costs <b>${i.merit_cost} Merit</b>. You'd have ${total - heldMerit(shop) - i.merit_cost} left. It's only spent if the GM approves.</p>` : ''}
      ${ask()}
      <div class="field"><label for="spNote">Anything the GM should know? <span class="muted">(optional)</span></label>
        <textarea id="spNote" rows="2" maxlength="500"></textarea></div>`,
      `<button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" id="spGo">Choose</button>`);
    if (t === 'skills') {
      const second = () => {
        const a = $('#spA', root).value, others = low.filter(k => k.name !== a);
        $('#spBWrap', root).hidden = !(low.some(k => k.name === a) && others.length);
        $('#spB', root).innerHTML = '<option value="">Just the one</option>' + skillOpts(others);
      };
      $('#spA', root).addEventListener('change', second); second();
    }
    $('#spGo', root).addEventListener('click', async (e) => {
      const picks = [$('#spA', root)?.value, $('#spBWrap', root)?.hidden === false ? $('#spB', root).value : ''].map(x => (x || '').trim()).filter(Boolean);
      if (!picks.length && ($('#spA', root) && (['new_skill', 'edge'].includes(t) || (!t && i.kind === 'trait')))) return toast('Say which one you want.', 'error');
      const b = e.currentTarget; b.disabled = true;
      const { error } = await supa.from('mt_shop_requests').insert({
        item_id: i.id, item_name: i.name, kind: i.kind, user_id: me.id, status: 'requested', picks, note: $('#spNote', root).value.trim() || null });
      if (error) { b.disabled = false; return fail(error); }
      close(); playSound('sent'); toast('Picked. The GM will look at it.', 'ok'); again();
    });
  }));
  $$('[data-shopcancel]', main).forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Take back this pick?')) return;
    const { error } = await supa.from('mt_shop_requests').delete().eq('id', b.dataset.shopcancel);
    if (error) return fail(error);
    again();
  }));

  // GM: see what an approval would do, then approve or decline.
  const review = q => {
    const before = checkOf(s)?.warnings || [];
    const plan = previewChange(s, q.change, q.picks || []);
    const fresh = q.change ? (checkOf(plan.sheet)?.warnings || []).filter(w => !before.includes(w)) : [];
    if (q.change?.type === 'attribute') {
      const past = shop.reqs.filter(r => r.status === 'done' && r.change?.type === 'attribute' && r.id !== q.id);
      if (past.length) fresh.push(`Already raised an attribute here (${past.map(r => r.choice).join(', ')}). The rule is once per Tier`);
    }
    const { root, close } = mtModal(`${q.item_name} · ${nameOf(uid)}`, `
      ${q.choice ? `<p>Picked <b>${esc(q.choice)}</b></p>` : ''}${q.note ? `<p class="muted">“${esc(q.note)}”</p>` : ''}
      ${q.change ? `<h5 class="mt-edit-h">What changes</h5><ul class="rv-list">${plan.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`
                 : '<p class="muted">This one doesn\'t change the sheet by itself. Edit the sheet before or after you approve it.</p>'}
      ${fresh.length ? `<ul class="gm-warn">${fresh.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      <div class="field"><label for="rvCost">Price in Merit</label><input type="number" id="rvCost" min="0" value="${q.merit_cost || 0}">
        <small class="muted" id="rvLeft"></small></div>
      ${q.change ? '<label class="se-check"><input type="checkbox" id="rvApply" checked> Change the sheet for me</label>' : ''}
      <div class="field rv-note"><label for="dNote">Note to ${esc(nameOf(uid))} <span class="muted">(optional)</span></label><textarea id="dNote" rows="2" maxlength="500"></textarea></div>`,
      `<button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" id="dGo">Approve</button>`);
    const cost = () => Math.max(0, Math.round(+$('#rvCost', root).value || 0));
    const left = () => { const n = total - cost(); $('#rvLeft', root).textContent = `They have ${total}. ${n < 0 ? `This would put them ${-n} below zero.` : `${n} left after this.`}`; $('#rvLeft', root).classList.toggle('warn', n < 0); };
    $('#rvCost', root).addEventListener('input', left); left();
    $('#dGo', root).addEventListener('click', async (e) => {
      const b = e.currentTarget, force = total - cost() < 0;
      if (force && !confirm(`${nameOf(uid)} doesn't have enough Merit. Approve anyway and go below zero?`)) return;
      b.disabled = true;
      const { error } = await supa.rpc('shop_approve', { p_request: q.id, p_cost: cost(), p_apply: $('#rvApply', root)?.checked ?? false, p_note: $('#dNote', root).value.trim() || null, p_force: force });
      if (error) { b.disabled = false; return fail(error); }
      close(); toast('Approved. They\'ve been told.', 'ok'); again();
    });
  };
  $$('[data-shopdone]', main).forEach(b => b.addEventListener('click', () => review(shop.reqs.find(x => x.id === b.dataset.shopdone))));
  $$('[data-shopundo]', main).forEach(b => b.addEventListener('click', async () => {
    const q = shop.reqs.find(x => x.id === b.dataset.shopundo);
    if (!confirm(`Undo "${q.item_name}"? The Merit goes back, the sheet change is reversed, and the pick waits for you again.`)) return;
    const { error } = await supa.rpc('shop_undo', { p_request: q.id });
    if (error) return fail(error);
    toast('Undone.', 'ok'); again();
  }));
  $$('[data-shopno]', main).forEach(b => b.addEventListener('click', () => {
    const q = shop.reqs.find(x => x.id === b.dataset.shopno);
    const { root, close } = mtModal(`Decline: ${q.item_name}`, `
      <p class="muted small">No Merit is spent.</p>
      <div class="field"><label for="dNote">Note to ${esc(nameOf(uid))} <span class="muted">(optional)</span></label>
        <textarea id="dNote" rows="2" maxlength="500"></textarea></div>`,
      `<button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-danger" id="dGo">Decline</button>`);
    $('#dGo', root).addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      const { error } = await supa.from('mt_shop_requests').update({
        status: 'declined', gm_note: $('#dNote', root).value.trim() || null, decided_at: new Date().toISOString() }).eq('id', q.id);
      if (error) { b.disabled = false; return fail(error); }
      close(); toast('They\'ve been told.', 'ok'); again();
    });
  }));
}

/** Social class, languages, secret — only the player and the GM see these. */
function openPersonalEditor(uid, pv) {
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="scrim"><div class="modal mt-modal" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>Personal record</h3><button class="icon-btn" data-x>✕</button></div>
      <div class="modal-body">
        <p class="muted small">Only ${uid === me.id ? 'you' : esc(nameOf(uid))} and the GM can see these.</p>
        <div class="field"><label for="pClass">Familial social class</label><input type="text" id="pClass" maxlength="200" value="${esc(pv.social_class || '')}"></div>
        <div class="field"><label for="pLang">Languages</label><input type="text" id="pLang" maxlength="200" value="${esc(pv.languages || '')}"></div>
        <div class="field"><label for="pSecret">Fears / biggest secret</label><textarea id="pSecret" rows="4">${esc(pv.secret || '')}</textarea></div>
      </div>
      <div class="modal-foot"><button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" id="pSave">Save</button></div>
    </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  $('#pSave', root).addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const v = id => $(id, root).value.trim() || null;
    const { error } = await supa.from('mt_private').upsert({
      user_id: uid, social_class: v('#pClass'), languages: v('#pLang'), secret: v('#pSecret'), updated_at: new Date().toISOString() });
    if (error) {
      e.currentTarget.disabled = false;
      return toast(/social_class|languages|column/i.test(error.message) ? 'Run sql/mytime-private.sql in Supabase first.' : sqlMsg(error), 'error');
    }
    toast('Saved.', 'ok'); close(); viewTranscript(uid);
  });
}

/* ------------------------------------------------------------------ */
/*  GM: quick entry — paste a stat block, or click dice               */
/* ------------------------------------------------------------------ */

/** Pulls traits, edges, hindrances etc. out of free text. */
function parseStatBlock(text, base) {
  const built = fromBuilder(text, base);
  if (built) return { sheet: built.sheet, found: { attrs: [], skills: [], other: built.found } };
  const out = structuredClone(base);
  const found = { attrs: [], skills: [], other: [] };
  const lines = String(text || '').split(/\n/);
  const listLine = /^\s*(edges?|boosts?(?:\s*\/\s*edges)?|hindrances?|gear|suits?)\s*[:\-]\s*(.+)$/i;
  const numLine = /\b(pace|parry|toughness|armor|attribute points|skill points|power level|level)\s*[:=]?\s*(-?\d+)/gi;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const lm = line.match(listLine);
    if (lm) {
      const key = lm[1].toLowerCase();
      const items = lm[2].split(/[;,](?![^(]*\))/).map(x => x.trim()).filter(Boolean).map(x => {
        const m = x.match(/^(.*?)\s*\((major|minor)\)\s*(.*)$/i);
        if (m) return { name: m[1].trim(), severity: cap(m[2].toLowerCase()), desc: m[3].replace(/^[-–:]\s*/, '') };
        const [n, ...rest] = x.split(/\s+[-–:]\s+/);
        return { name: n.trim(), desc: rest.join(' — ') };
      });
      const field = key.startsWith('hind') ? 'hindrances' : key.startsWith('gear') ? 'gear' : key.startsWith('suit') ? 'suits' : 'edges';
      out[field] = field === 'gear' || field === 'suits' ? items.map(i => ({ name: i.name, notes: i.desc })) : items;
      found.other.push(`${cap(field)}: ${items.length}`);
      continue;
    }
    const pm = line.match(/^\s*power\s*[:\-]\s*(.+)$/i);
    if (pm) { out.power = { ...(out.power || {}), name: pm[1].trim() }; found.other.push('Power'); continue; }

    const hm = line.match(/^\s*(archetype|style|hero name|hero)\s*[:\-]\s*(.+)$/i);
    if (hm) {
      const k = hm[1].toLowerCase(), v = hm[2].trim(), low = v.toLowerCase();
      const id = Object.keys(ARCHETYPES).find(a => a === low || ARCHETYPES[a].name.toLowerCase() === low);
      out.hero = { ...(out.hero || {}) };
      if (k === 'archetype') { if (id) { out.hero.archetype = id; found.other.push(ARCHETYPES[id].name); } }
      else if (k === 'style') { if (STYLES[low]) { out.hero.style = low; found.other.push(STYLES[low].name); } }
      else { out.hero.hero_name = v; found.other.push('Hero name'); }
      continue;
    }

    // Traits: "Agility d6", "Fighting: d8+1", "Common Knowledge (Smarts) d6"
    const traitRe = /([A-Za-z][A-Za-z' ]*?)\s*(?:\(([A-Za-z]+)\))?\s*[:\-]?\s*d(4|6|8|10|12)(?:\s*\+\s*(\d+))?/gi;
    let m, any = false;
    while ((m = traitRe.exec(line))) {
      any = true;
      const name = m[1].replace(/^(attributes?|skills?)\s*[:\-]?\s*/i, '').trim();
      const die = +m[3], mod = +(m[4] || 0);
      const low = name.toLowerCase();
      if (ATTRS.includes(low)) {
        out.attributes[low] = { die, mod }; found.attrs.push(`${cap(low)} ${dieLabel(die, mod)}`);
      } else if (name) {
        const proper = Object.keys(SKILLS).find(k => k.toLowerCase() === low) || cap(name);
        const attr = (m[2] && ATTRS.includes(m[2].toLowerCase()) ? m[2].toLowerCase() : null) || SKILLS[proper] || 'smarts';
        const i = out.skills.findIndex(k => k.name.toLowerCase() === proper.toLowerCase());
        const row = { name: proper, attr, die, mod };
        if (i >= 0) out.skills[i] = row; else out.skills.push(row);
        found.skills.push(`${proper} ${dieLabel(die, mod)}`);
      }
    }
    if (any) continue;
    let n;
    while ((n = numLine.exec(line))) {
      const k = n[1].toLowerCase(), v = +n[2];
      if (k === 'attribute points') out.attr_points = v;
      else if (k === 'skill points') out.skill_points = v;
      else if (k === 'power level' || k === 'level') out.power = { ...(out.power || {}), level: v };
      else out.derived = { ...(out.derived || {}), [k]: v };
      found.other.push(`${cap(k)} ${v}`);
    }
  }
  return { sheet: out, found };
}

/** A SWADE skill from the list, or a custom trait the GM names. */
function pickTrait(value) {
  if (!value) return null;
  if (value !== '__custom') return { name: value, attr: SKILLS[value] };
  const name = (prompt('Trait name (e.g. Flight, Hero Lore, Driving: Hoverbike):') || '').trim();
  if (!name) return null;
  let attr = (prompt('Linked attribute: Agility, Smarts, Spirit, Strength or Vigor', 'Smarts') || 'smarts').trim().toLowerCase();
  if (!ATTRS.includes(attr)) attr = 'smarts';
  return { name, attr, custom: true };
}

function openQuickEntry(uid, current, isNew) {
  const root = $('#modalRoot');
  let draft = structuredClone({ ...blankSheet(uid), ...current });
  delete draft.missing;
  const chips = (key, val, sel) => DIES.map(d => `<button type="button" class="qe-die ${val === d ? 'on' : ''}" data-${sel}="${esc(key)}" data-die="${d}">d${d}</button>`).join('');
  const paint = () => {
    $('#qeAttrs', root).innerHTML = ATTRS.map(a => `
      <div class="qe-row"><span>${cap(a)}</span><div class="qe-dice">${chips(a, draft.attributes[a]?.die, 'qa')}</div></div>`).join('');
    $('#qeSkills', root).innerHTML = draft.skills.map((k, i) => `
      <div class="qe-row"><span>${esc(k.name)} <small>${esc(cap(k.attr || ''))}</small></span>
        <div class="qe-dice">${chips(i, k.die, 'qs')}<input type="number" class="qe-mod" data-qmod="${i}" value="${k.mod || 0}" min="0" max="5" title="d12+ bonus">
        <button type="button" class="qe-x" data-qdel="${i}" title="Remove">✕</button></div></div>`).join('');
  };
  root.innerHTML = `
    <div class="scrim"><div class="modal modal-wide mt-modal qe" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>⚡ Quick entry · ${esc(nameOf(uid))}</h3><button class="icon-btn" data-x>✕</button></div>
      <div class="modal-body">
        <div class="qe-grid">
          <div>
            <h5 class="mt-edit-h">Paste a stat block, or a builder export</h5>
            <textarea id="qePaste" rows="9" placeholder="Agility d6, Smarts d8, Spirit d6, Strength d4, Vigor d6&#10;Skills: Athletics d6, Fighting d6, Notice d8, Shooting d8, Focus d10&#10;Edges: Alertness, Quick&#10;Hindrances: Curious (Major), Loyal (Minor)&#10;Power: Kinetic Pulse&#10;Archetype: Shadow&#10;Pace 6"></textarea>
            <div class="qe-found" id="qeFound"><small class="muted">Anything recognised shows up here and on the right.</small></div>
          </div>
          <div>
            <h5 class="mt-edit-h">Attributes</h5>
            <div id="qeAttrs"></div>
            <h5 class="mt-edit-h">Skills</h5>
            <div id="qeSkills"></div>
            <div class="qe-add"><select id="qeAddSkill"><option value="">＋ Add a skill…</option>
              <option value="__custom">✦ Custom trait…</option>
              ${Object.keys(SKILLS).map(k => `<option>${esc(k)}</option>`).join('')}</select></div>
          </div>
        </div>
        <div id="qeMsg"></div>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" id="qeFull">Open full editor</button><span class="grow"></span>
        <button class="btn btn-ghost" data-x>Cancel</button>
        <button class="btn btn-primary" id="qeSave">${isNew ? 'Create sheet' : 'Save sheet'}</button>
      </div>
    </div></div>`;
  paint();
  const close = () => { root.innerHTML = ''; };
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  let base = structuredClone(draft);
  $('#qePaste', root).addEventListener('input', (e) => {
    const { sheet, found } = parseStatBlock(e.target.value, base);
    draft = sheet; paint();
    const bits = [...found.attrs, ...found.skills, ...found.other];
    $('#qeFound', root).innerHTML = bits.length ? bits.map(b => `<span class="qe-tag">${esc(b)}</span>`).join('') : '<small class="muted">Nothing recognised yet. Try “Agility d6”.</small>';
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.qa) { draft.attributes[b.dataset.qa] = { ...(draft.attributes[b.dataset.qa] || {}), die: +b.dataset.die }; paint(); }
    else if (b.dataset.qs != null) { draft.skills[+b.dataset.qs].die = +b.dataset.die; paint(); }
    else if (b.dataset.qdel != null) { draft.skills.splice(+b.dataset.qdel, 1); paint(); }
    else return;
    base = structuredClone(draft);
  });
  root.addEventListener('change', (e) => {
    if (e.target.dataset.qmod != null) { draft.skills[+e.target.dataset.qmod].mod = +e.target.value || 0; base = structuredClone(draft); }
    if (e.target.id === 'qeAddSkill' && e.target.value) {
      const t = pickTrait(e.target.value);
      if (t && !draft.skills.some(k => k.name.toLowerCase() === t.name.toLowerCase())) draft.skills.push({ ...t, die: 4, mod: 0 });
      e.target.value = ''; base = structuredClone(draft); paint();
    }
  });
  $('#qeFull', root).addEventListener('click', () => openSheetEditor(uid, draft, isNew));
  $('#qeSave', root).addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const ok = await saveSheet(uid, draft);
    if (!ok) { e.currentTarget.disabled = false; return; }
    close(); route();
  });
}

async function saveSheet(uid, s) {
  // Wounds, Fatigue and the live state are left out on purpose: they change
  // during play, and saving a build must not put old numbers back.
  const row = {
    user_id: uid, attributes: s.attributes, skills: s.skills, attr_points: +s.attr_points || 0,
    skill_points: +s.skill_points || 0, derived: s.derived || {}, power: s.power || {}, hero: s.hero || {}, edges: s.edges || [],
    hindrances: s.hindrances || [], gear: s.gear || [], suits: s.suits || [], updated_at: new Date().toISOString()
  };
  const { error } = await supa.from('sw_sheets').upsert(row);
  if (error) { toast(sqlMsg(error), 'error'); return false; }
  if (!s.gm_locked && gmKey(s) !== s.gm_saved) {
    const g = s.gm || {};
    const { error: gmErr } = await supa.from('sw_gm').upsert({
      user_id: uid, notes: s.gm_notes || null, tier: +g.tier || null, stage: g.stage || null, overcap: g.overcap || null,
      flaw_levels: +g.flaw_levels || 0, training: +g.training || 0, crucible: !!g.crucible, primed: !!g.primed,
      notoriety: +g.notoriety || 0, wild_die: +g.wild_die || null, updated_at: new Date().toISOString() });
    if (gmErr) { toast('The sheet saved, but the GM details didn\'t: ' + sqlMsg(gmErr), 'error'); return false; }
    s.gm_saved = gmKey(s);
  }
  toast('Sheet saved.', 'ok');
  return true;
}

/* ------------------------------------------------------------------ */
/*  GM: the full sheet editor                                         */
/* ------------------------------------------------------------------ */

let editorTab = 'traits';

function openSheetEditor(uid, current, isNew) {
  const root = $('#modalRoot');
  const s = structuredClone({ ...blankSheet(uid), ...current });
  s.power = { abilities: [], ...(s.power || {}) };
  s.hero = s.hero || {}; s.gm = s.gm || {};
  const d = s.derived || {}, od = s.hero.overdrive || {}, fl = s.hero.flaw || {}, g = s.gm;
  const opts = (list, val) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(val ?? '') === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('');

  /* One trait: a chip for each die, then the bonus past the die. */
  const trait = (label, t, attr, extra = '') => `
    <div class="se-trait" ${attr}><span>${label}</span>
      <div class="qe-dice" role="group" aria-label="${esc(label)} die">${DIES.map(n => `<button type="button" class="qe-die ${(+t.die || 4) === n ? 'on' : ''}" data-die="${n}" aria-pressed="${(+t.die || 4) === n}">d${n}</button>`).join('')}</div>
      <label class="se-bonus" title="Bonus added to the die">+<input type="number" min="0" max="9" data-mod value="${+t.mod || 0}" aria-label="${esc(label)} bonus"></label>${extra}</div>`;
  const skillRow = k => trait(esc(k.name), k, `data-skill="${esc(JSON.stringify({ name: k.name, attr: k.attr, ...(k.custom ? { custom: true } : {}) }))}"`,
    `<button type="button" class="qe-x" data-rmskill aria-label="Remove ${esc(k.name)}">✕</button>`);

  const COLS = {
    edges: [['name', 'Edge', 1], ['desc', 'What it does', 2]],
    hindrances: [['name', 'Hindrance', 1], ['severity'], ['desc', 'Notes', 2]],
    gear: [['name', 'Item', 1], ['notes', 'Notes', 2]],
    suits: [['name', 'Suit', 1], ['notes', 'Notes', 2]]
  };
  const listRow = (field, r) => `<div class="se-row" data-row>${COLS[field].map(([k, ph, w]) => k === 'severity'
    ? `<select data-k="severity" aria-label="Severity">${opts([['Minor', 'Minor'], ['Major', 'Major']], r.severity || 'Minor')}</select>`
    : `<input type="text" data-k="${k}" value="${esc(r[k] ?? '')}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" style="flex:${w}">`).join('')}
    <button type="button" class="qe-x" data-rmrow aria-label="Remove">✕</button></div>`;
  const abilityRow = a => `<div class="se-ability" data-row>
    <div class="se-row"><input type="text" data-k="name" value="${esc(a.name || '')}" placeholder="Ability name" aria-label="Ability name" style="flex:3">
      <label class="se-lv">Level <input type="number" min="0" max="20" data-k="level" value="${esc(String(a.level ?? '').match(/\d+/)?.[0] || '')}"></label>
      <button type="button" class="qe-x" data-rmrow aria-label="Remove ability">✕</button></div>
    <div class="se-row"><select data-k="type" aria-label="Type"><option value="">Type…</option>${opts([...new Set([...ABILITY_TYPES, ...(a.type ? [a.type] : [])])].map(t => [t, t]), a.type)}</select>
      <input type="text" data-k="range" value="${esc(a.range || '')}" placeholder="Range" aria-label="Range" style="flex:1">
      <label class="se-check"><input type="checkbox" data-k="signature" ${a.signature ? 'checked' : ''}> Signature</label></div>
    <textarea data-k="desc" rows="2" placeholder="What it does" aria-label="What it does">${esc(a.desc || '')}</textarea>
    <input type="text" data-k="weakness" value="${esc(a.weakness || '')}" placeholder="Weakness, if it has one" aria-label="Weakness"></div>`;
  const rowsEd = (field, label) => `<h5 class="mt-edit-h">${label}</h5><div class="se-rows" data-rows="${field}">${(s[field] || []).map(r => listRow(field, r)).join('')}</div>
    <button type="button" class="se-add" data-addrow="${field}">＋ Add</button>`;
  const text = (id, label, val, ph = '', hint = '') => `<div class="field"><label for="${id}">${label}</label><input type="text" id="${id}" value="${esc(val || '')}" placeholder="${esc(ph)}">${hint}</div>`;
  const lockd = s.gm_locked ? 'disabled' : '';
  const TABS = [['traits', 'Traits'], ['hero', 'Hero and power'], ['edges', 'Edges and gear'], ['gm', 'GM only']];

  root.innerHTML = `
    <div class="scrim"><div class="modal modal-wide mt-modal se" role="dialog" aria-modal="true" aria-label="Sheet editor">
      <div class="modal-head"><h3>✎ ${esc(nameOf(uid))}'s sheet</h3><button class="icon-btn" data-x aria-label="Close">✕</button></div>
      <div class="se-tabs">${TABS.map(([k, l]) => `<button type="button" data-setab="${k}">${l}</button>`).join('')}</div>
      <div class="modal-body">
        <div class="se-pane se-grid" data-pane="traits">
          <section>
            <h5 class="mt-edit-h">Attributes <label class="se-inline">points left <input type="number" id="seAP" value="${s.attr_points || 0}"></label></h5>
            ${ATTRS.map(a => trait(cap(a), s.attributes[a] || {}, `data-attr="${a}"`)).join('')}
            <h5 class="mt-edit-h">Derived <small class="muted">leave blank to calculate</small></h5>
            <div class="se-nums">
              ${[['parry', 'Parry'], ['toughness', 'Toughness'], ['armor', 'Armor'], ['pace', 'Pace'], ['dash', 'Dash'], ['encumbrance', 'Encumbrance'], ['carry', 'Max carry']]
                .map(([k, l]) => `<label>${l} <input type="text" data-der="${k}" value="${esc(d[k] ?? '')}" placeholder="${esc(derivedOf({ ...s, derived: {} })[k] ?? '')}"></label>`).join('')}
            </div>
          </section>
          <section>
            <h5 class="mt-edit-h">Skills <label class="se-inline">points left <input type="number" id="seSP" value="${s.skill_points || 0}"></label></h5>
            <div id="seSkills">${s.skills.map(skillRow).join('')}</div>
            <select id="seAddSkill" aria-label="Add a skill"><option value="">＋ Add a skill…</option><option value="__custom">✦ Custom trait…</option>${Object.keys(SKILLS).map(k => `<option>${esc(k)}</option>`).join('')}</select>
          </section>
        </div>

        <div class="se-pane se-grid" data-pane="hero">
          <section>
            ${text('seHero', 'Hero name', s.hero.hero_name)}
            <div class="se-two">
              <div class="field"><label for="seArch">Archetype</label><select id="seArch"><option value="">Not set</option>${opts(Object.entries(ARCHETYPES).map(([k, v]) => [k, v.name]), s.hero.archetype)}</select></div>
              <div class="field"><label for="seStyle">Style</label><select id="seStyle"><option value="">From the archetype</option>${opts(Object.entries(STYLES).map(([k, v]) => [k, v.name]), s.hero.style)}</select></div>
            </div>
            <h5 class="mt-edit-h">Overdrive</h5>
            ${text('seOdName', 'Move name', od.name, ARCHETYPES[s.hero.archetype]?.overdrive[0] || 'Unleashed')}
            <div class="field"><label for="seOdDesc">What it does</label><textarea id="seOdDesc" rows="2" placeholder="Blank uses the archetype's">${esc(od.desc || '')}</textarea></div>
            ${text('seOdCost', 'What it costs now', od.cost, 'Takes your action and 1 Fatigue', '<small class="muted">The player sees this. Setting a Tier fills it in.</small>')}
            <h5 class="mt-edit-h">Awakening Flaw</h5>
            <div class="se-row"><input type="text" id="seFlaw" value="${esc(fl.name || '')}" placeholder="Name" aria-label="Flaw name" style="flex:2">
              <select id="seFlawSev" aria-label="Flaw severity">${opts([['', '—'], ['Minor', 'Minor'], ['Major', 'Major']], fl.severity)}</select></div>
            <textarea id="seFlawDesc" rows="2" placeholder="How it shows up" aria-label="Flaw description">${esc(fl.desc || '')}</textarea>
          </section>
          <section>
            <div class="se-two">${text('sePow', 'Power', s.power.name)}${text('seTrig', 'Trigger', s.power.trigger)}</div>
            <h5 class="mt-edit-h">Abilities <span class="se-count" data-levels></span></h5>
            <div class="se-rows" data-rows="abilities">${s.power.abilities.map(abilityRow).join('')}</div>
            <button type="button" class="se-add" data-addrow="abilities">＋ Add an ability</button>
            <h5 class="mt-edit-h">Whole power</h5>
            ${text('seTells', 'Tells', s.power.tells)}${text('seWeak', 'Weaknesses', s.power.weaknesses)}
          </section>
        </div>

        <div class="se-pane se-grid" data-pane="edges">
          <section>${rowsEd('edges', 'Boosts / Edges')}${rowsEd('hindrances', 'Hindrances')}</section>
          <section>${rowsEd('gear', 'Gear')}${rowsEd('suits', 'Suits')}</section>
        </div>

        <div class="se-pane se-grid" data-pane="gm">
          <section>
            ${s.gm_locked ? `<p class="gm-line warn">${esc(s.gm_locked)}</p>` : ''}
            <fieldset class="se-gm" ${lockd}>
              <div class="se-two">
                <div class="field"><label for="gmTier">Tier</label><select id="gmTier"><option value="">Not set</option>${opts(Array.from({ length: 10 }, (_, i) => [i + 1, 'Tier ' + (i + 1)]), g.tier)}</select></div>
                <div class="field"><label for="gmStage">Stage</label><select id="gmStage">${opts([['', 'Not set'], ['A', 'Stage A'], ['B', 'Stage B']], g.stage)}</select></div>
                <div class="field"><label for="gmOver">Over-cap trait</label><input type="text" id="gmOver" list="gmOverList" value="${esc(g.overcap || '')}" placeholder="Focus"><datalist id="gmOverList">${[...ATTRS.map(cap), ...s.skills.map(k => k.name)].map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
                <div class="field"><label for="gmWild">Wild Die</label><select id="gmWild">${opts([['', 'Follow the Tier'], ...DIES.map(n => [n, 'd' + n])], g.wild_die)}</select></div>
                <div class="field"><label for="gmFlaw">Flaw Levels</label><input type="number" id="gmFlaw" min="0" max="9" value="${+g.flaw_levels || 0}"></div>
                <div class="field"><label for="gmTrain">Trained Levels</label><input type="number" id="gmTrain" min="0" max="40" value="${+g.training || 0}"></div>
                <div class="field"><label for="gmNoto">Notoriety</label><input type="number" id="gmNoto" min="0" value="${+g.notoriety || 0}"></div>
              </div>
              <label class="se-check"><input type="checkbox" id="gmCruc" ${g.crucible ? 'checked' : ''}> Used this semester's Crucible</label>
              <label class="se-check"><input type="checkbox" id="gmPrimed" ${g.primed ? 'checked' : ''}> Primed for a Breakthrough</label>
            </fieldset>
          </section>
          <section>
            <h5 class="mt-edit-h">Build check</h5><div id="seCheck"></div>
            <div class="field"><label for="seNotes">GM notes</label><textarea id="seNotes" rows="8" ${lockd}>${esc(s.gm_notes || '')}</textarea></div>
          </section>
        </div>
      </div>
      <div class="modal-foot"><span class="se-count" data-levels></span><span class="grow"></span><button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" id="seSave">${isNew ? 'Create sheet' : 'Save sheet'}</button></div>
    </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  const showTab = k => {
    editorTab = k;
    $$('[data-setab]', root).forEach(b => { b.classList.toggle('on', b.dataset.setab === k); b.setAttribute('aria-pressed', b.dataset.setab === k); });
    $$('[data-pane]', root).forEach(p => { p.hidden = p.dataset.pane !== k; });
    $('.modal-body', root).scrollTop = 0;
  };
  showTab(editorTab);

  const val = id => $(id, root).value.trim();
  const dieOf = r => ({ die: +$('.qe-die.on', r).dataset.die, mod: +$('[data-mod]', r).value || 0 });
  const rows = field => $$(`[data-rows="${field}"] [data-row]`, root).map(r => Object.fromEntries($$('[data-k]', r)
    .map(i => [i.dataset.k, i.type === 'checkbox' ? i.checked : i.value.trim()]))).filter(r => r.name);
  const collect = () => {
    $$('[data-attr]', root).forEach(r => { s.attributes[r.dataset.attr] = dieOf(r); });
    s.skills = $$('#seSkills [data-skill]', root).map(r => ({ ...JSON.parse(r.dataset.skill), ...dieOf(r) }));
    s.attr_points = +val('#seAP') || 0; s.skill_points = +val('#seSP') || 0;
    s.derived = {};
    $$('[data-der]', root).forEach(i => { const v = i.value.trim(); if (v !== '') s.derived[i.dataset.der] = isNaN(+v) ? v : +v; });
    s.power = { ...s.power, name: val('#sePow'), abilities: rows('abilities'), trigger: val('#seTrig'), tells: val('#seTells'), weaknesses: val('#seWeak') };
    s.hero = { ...s.hero, hero_name: val('#seHero'), archetype: val('#seArch'), style: val('#seStyle'),
      overdrive: { name: val('#seOdName'), desc: val('#seOdDesc'), cost: val('#seOdCost') },
      flaw: { name: val('#seFlaw'), severity: val('#seFlawSev'), desc: val('#seFlawDesc') } };
    ['edges', 'hindrances', 'gear', 'suits'].forEach(f => { s[f] = rows(f); });
    if (!s.gm_locked) {
      s.gm_notes = val('#seNotes');
      s.gm = { tier: +val('#gmTier') || null, stage: val('#gmStage') || null, overcap: val('#gmOver') || null, wild_die: +val('#gmWild') || null,
        flaw_levels: +val('#gmFlaw') || 0, training: +val('#gmTrain') || 0, notoriety: +val('#gmNoto') || 0,
        crucible: $('#gmCruc', root).checked, primed: $('#gmPrimed', root).checked };
    }
  };
  const recheck = () => {
    collect();
    const c = checkOf(s), used = s.power.abilities.reduce((n, a) => n + (+a.level || 0), 0);
    $$('[data-levels]', root).forEach(el => {
      el.textContent = `${used}${c?.have != null ? ` of ${c.have}` : ''} Levels${c?.warnings.length ? ` · ${c.warnings.length} to check` : ''}`;
      el.classList.toggle('warn', !!c?.warnings.length);
    });
    $('#seCheck', root).innerHTML = !s.gm.tier ? '<p class="muted">Set a Tier to check this build against it.</p>'
      : !c ? '<p class="muted">There are no numbers for this Tier yet. Add them on the GM page, under Tier numbers.</p>'
      : c.warnings.length ? `<ul class="gm-warn">${c.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul><p class="muted">These are only warnings. You can save anyway.</p>`
      : '<p class="se-ok">✓ Inside every limit.</p>';
  };
  recheck();

  root.querySelector('.modal').addEventListener('input', recheck);
  root.querySelector('.modal').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.setab) return showTab(b.dataset.setab);
    if (b.dataset.die) $$('.qe-die', b.parentElement).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
    else if (b.hasAttribute('data-rmskill')) b.closest('[data-skill]').remove();
    else if (b.hasAttribute('data-rmrow')) b.closest('[data-row]').remove();
    else if (b.dataset.addrow) {
      const f = b.dataset.addrow, box = $(`[data-rows="${f}"]`, root);
      box.insertAdjacentHTML('beforeend', f === 'abilities' ? abilityRow({ level: 1 }) : listRow(f, {}));
      box.lastElementChild.querySelector('input').focus();
    } else return;
    recheck();
  });
  $('#seAddSkill', root).addEventListener('change', (e) => {
    const t = pickTrait(e.target.value); e.target.value = '';
    if (!t || s.skills.some(k => k.name.toLowerCase() === t.name.toLowerCase())) return;
    $('#seSkills', root).insertAdjacentHTML('beforeend', skillRow({ ...t, die: 4, mod: 0 }));
    recheck();
  });
  $('#seArch', root).addEventListener('change', (e) => { $('#seOdName', root).placeholder = ARCHETYPES[e.target.value]?.overdrive[0] || 'Unleashed'; });
  // A new Tier brings its own Overdrive cost, unless the GM wrote a custom one.
  $('#gmTier', root).addEventListener('change', (e) => {
    const box = $('#seOdCost', root), lines = (tierCache || []).map(t => t.overdrive).filter(Boolean);
    const next = (tierCache || []).find(t => t.tier === +e.target.value)?.overdrive;
    if (next && (!box.value.trim() || lines.includes(box.value.trim()))) { box.value = next; toast('Overdrive cost updated to match.', 'ok'); }
    recheck();
  });
  // Flaw severity sets how many extra Levels it's worth.
  $('#seFlawSev', root).addEventListener('change', (e) => { if (!s.gm_locked) { $('#gmFlaw', root).value = { Minor: 1, Major: 2 }[e.target.value] || 0; recheck(); } });
  $('#seSave', root).addEventListener('click', async (e) => {
    const b = e.currentTarget; collect(); b.disabled = true;
    if (await saveSheet(uid, s)) { close(); route(); } else b.disabled = false;
  });
}

/* ------------------------------------------------------------------ */
/*  GM: the link to NeoRoll in Minecraft (sql/neoroll-sync.sql)       */
/* ------------------------------------------------------------------ */

const agoText = t => {
  if (!t) return 'waiting for its first sync';
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  return 'last synced ' + (m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`);
};
const neoValue = v => {
  if (v == null || v === '') return 'not set';
  if (typeof v !== 'object') return String(v);
  if (v.die) return dieLabel(v.die, v.mod || 0);
  return Object.entries(v).filter(([, x]) => x !== '' && x !== false && x != null).map(([k, x]) => `${k} ${x === true ? 'yes' : x}`).join(', ') || 'on the sheet';
};

function neoCard(neo, clashes) {
  const LABEL = { hero_name: 'Hero name', overcap: 'Over-cap trait', flaw_levels: 'Flaw Levels', training: 'Trained Levels', wild_die: 'Wild Die' };
  return `<section class="ft-card gm-neo">
    <h3>Minecraft · NeoRoll</h3>
    ${neo.servers.map(v => `<div class="gm-mini"><b>${esc(v.name)}</b>
        <span>${v.linked ? `<span class="gm-ok">Linked</span> · ${agoText(v.last_sync_at)} · ${v.players} character${v.players === 1 ? '' : 's'}` : 'Not linked to NeoRoll'}</span>
        <span class="gm-acts"><button class="mt-btn ${v.linked ? 'ghost' : ''}" data-neolink="${esc(v.id)}">${v.linked ? 'New code' : 'Link NeoRoll'}</button>
          ${v.linked ? `<button class="mt-btn ghost" data-neooff="${esc(v.id)}">Unlink</button>` : ''}</span></div>
      ${v.linked && v.missing.length ? `<p class="muted small">Has a sheet but no Minecraft player: ${v.missing.map(esc).join(', ')}. Tie them together in the Bank app.</p>` : ''}`).join('')
      || '<p class="mt-none">Link your server in the Bank app first. NeoRoll uses the same player list.</p>'}
    ${clashes.length ? `<h4 class="ft-sub">Changed in both places · ${clashes.length}</h4>
      ${clashes.map(c => `<div class="gm-sub"><div class="gm-sub-head">${pic(c.user_id)}<strong>${esc(nameOf(c.user_id))}</strong><small>${esc(LABEL[c.key] || cap(c.key || c.field))}</small></div>
        <div class="gm-acts neo-pick"><button class="mt-btn ghost" data-neokeep="${esc(c.id)}">Keep the website's: ${esc(neoValue(c.website))}</button>
          <button class="mt-btn ghost" data-neouse="${esc(c.id)}">Use Minecraft's: ${esc(neoValue(c.minecraft))}</button></div></div>`).join('')}` : ''}
  </section>`;
}

function wireNeo(neo) {
  $$('[data-neolink]', main).forEach(b => b.addEventListener('click', async () => {
    const v = neo.servers.find(x => x.id === b.dataset.neolink);
    if (v.linked && !confirm('Make a new code? The current link keeps working until the new code is used.')) return;
    const { data: code, error } = await supa.rpc('neo_make_code', { p_server: v.id });
    if (error) return toast(sqlMsg(error), 'error');
    const { root, close } = mtModal('Link NeoRoll', `<p>Type this in Minecraft as an operator, or in the server console:</p>
      <p class="neo-code">/nsync register ${esc(code)}</p><p class="muted small">It works once, for 15 minutes.</p>`,
      '<button class="btn btn-ghost" id="neoCopy">Copy</button><button class="btn btn-primary" id="neoDone">Done</button>');
    $('#neoCopy', root).addEventListener('click', async () => {
      try { await navigator.clipboard.writeText('/nsync register ' + code); toast('Copied.', 'ok'); } catch { toast('Select the command and copy it.', 'error'); }
    });
    $('#neoDone', root).addEventListener('click', () => { close(); viewGM(); });
  }));
  $$('[data-neooff]', main).forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Unlink NeoRoll? Sheets stop syncing until you link it again. Nothing is deleted.')) return;
    const { error } = await supa.rpc('neo_unlink', { p_server: b.dataset.neooff });
    if (error) return toast(sqlMsg(error), 'error');
    toast('Unlinked.', 'ok'); viewGM();
  }));
  $$('[data-neokeep],[data-neouse]', main).forEach(b => b.addEventListener('click', async () => {
    const { error } = await supa.rpc('neo_resolve', { p_id: b.dataset.neokeep || b.dataset.neouse, p_minecraft: !!b.dataset.neouse });
    if (error) return toast(sqlMsg(error), 'error');
    toast('Settled. Minecraft picks it up on its next sync.', 'ok'); viewGM();
  }));
}

/** GM: the numbers behind each Tier. Only the GM's account can read them. */
async function openTiers() {
  const have = new Map((await tierRows(true)).map(t => [t.tier, t]));
  const COL = [['levels_base', 'Levels'], ['levels_ceiling', 'Ceiling'], ['max_ability', 'Max ability'], ['cap_die', 'Trait cap d'], ['cap_mod', 'Cap +'], ['wild_die', 'Wild Die d']];
  const { root } = popup('Tier numbers', `<p class="muted">These drive the build warnings and each character's Wild Die. Players can't read them.</p>
    <div class="tn-wrap"><table class="tn"><thead><tr><th>Tier</th>${COL.map(c => `<th>${c[1]}</th>`).join('')}<th>Overdrive cost line</th></tr></thead>
    <tbody>${Array.from({ length: 10 }, (_, i) => { const t = have.get(i + 1) || {}; return `<tr data-tier="${i + 1}"><th>${i + 1}</th>
      ${COL.map(([k, l]) => `<td><input type="number" data-k="${k}" value="${esc(t[k] ?? '')}" aria-label="Tier ${i + 1} ${l}"></td>`).join('')}
      <td><input type="text" data-k="overdrive" value="${esc(t.overdrive || '')}" aria-label="Tier ${i + 1} Overdrive cost line"></td></tr>`; }).join('')}</tbody></table></div>`,
  'Save numbers', async r => {
    const out = $$('[data-tier]', r).map(tr => ({ tier: +tr.dataset.tier, ...Object.fromEntries($$('[data-k]', tr).map(i => {
      const v = i.value.trim(); return [i.dataset.k, i.type === 'number' ? (v === '' ? (i.dataset.k === 'cap_mod' ? 0 : null) : +v) : v || null]; })) }));
    const bad = out.find(t => [t.cap_die, t.wild_die].some(n => n != null && !DIES.includes(n)));
    if (bad) { toast(`Tier ${bad.tier}: dice have to be 4, 6, 8, 10 or 12.`, 'error'); return false; }
    const { error } = await supa.from('sw_tiers').upsert(out);
    if (error) { toast(sqlMsg(error), 'error'); return false; }
    await tierRows(true); toast('Tier numbers saved.', 'ok');
  });
  root.querySelector('.mt-pop').classList.add('wide');
}

/* ------------------------------------------------------------------ */
/*  free time                                                         */
/* ------------------------------------------------------------------ */

async function freeTimeData(uid) {
  const { data: terms, error } = await supa.from('ft_terms').select('*').eq('active', true).order('created_at', { ascending: false }).limit(1);
  if (error) throw error;
  const term = terms?.[0] || null;
  const [{ data: prog }, { data: conns }, { data: rep }, { data: plan }, { data: weeks }, { data: sheet }] = await Promise.all([
    supa.from('ft_progress').select('*').eq('user_id', uid),
    supa.from('ft_connections').select('*').eq('user_id', uid).order('created_at'),
    supa.from('ft_reputation').select('level').eq('user_id', uid).maybeSingle(),
    term ? supa.from('ft_plans').select('*').eq('user_id', uid).eq('term_id', term.id).maybeSingle() : Promise.resolve({ data: null }),
    term ? supa.from('ft_weeks').select('*').eq('user_id', uid).eq('term_id', term.id).order('week') : Promise.resolve({ data: [] }),
    supa.from('sw_sheets').select('attributes, skills').eq('user_id', uid).maybeSingle()
  ]);
  const weekIds = (weeks || []).map(w => w.id);
  const { data: entries } = weekIds.length
    ? await supa.from('ft_entries').select('*').in('week_id', weekIds).order('created_at')
    : { data: [] };
  const rollIds = (entries || []).map(e => e.id);
  const { data: rolls } = rollIds.length
    ? await supa.from('sw_rolls').select('*').eq('context_kind', 'freetime').in('context_id', rollIds).order('created_at')
    : { data: [] };
  const progress = Object.fromEntries(TRACKS.map(t => [t.key, 0]));
  (prog || []).forEach(p => { progress[p.track] = p.boxes; });
  const latestRoll = new Map();
  (rolls || []).filter(r => !r.pending).forEach(r => latestRoll.set(r.context_id, r));
  const byWeek = new Map();
  (entries || []).forEach(e => { if (!byWeek.has(e.week_id)) byWeek.set(e.week_id, []); byWeek.get(e.week_id).push(e); });
  return { term, progress, conns: conns || [], rep: rep?.level || '', plan: plan || {}, weeks: weeks || [],
           byWeek, latestRoll, sheet };
}

const traitDie = (sheet, name) => {
  if (!sheet) return 'd4';
  const k = name.toLowerCase();
  if (ATTRS.includes(k)) return dieLabel(sheet.attributes?.[k]?.die || 4, sheet.attributes?.[k]?.mod || 0);
  const s = (sheet.skills || []).find(x => x.name.toLowerCase() === k);
  return s ? dieLabel(s.die, s.mod) : 'd4−2';
};

function trackBoard(D, { gm = false } = {}) {
  return `<div class="ft-board">${TRACKS.map(t => {
    const b = D.progress[t.key] || 0;
    const capB = capOf(D.progress, t.key);
    let start = 0;
    const stages = STAGES.map((st, i) => {
      const filled = Math.max(0, Math.min(st.size, b - start));
      const done = filled === st.size;
      const current = !done && b >= start && (i === 0 || b >= start);
      const locked = start >= capB;
      const html = `
        <div class="ft-stage ${done ? 'done' : ''} ${current && !locked ? 'current' : ''} ${locked ? 'locked' : ''}">
          <div class="ft-stage-top">
            <span class="ft-boxes">${Array.from({ length: st.size }, (_, j) => `<i class="${j < filled ? 'on' : ''}"></i>`).join('')}</span>
            <span class="ft-pen">${st.pen === 0 ? '−0' : '−' + Math.abs(st.pen)}</span>
          </div>
          ${done || gm ? `
          <strong>${done ? '✓ ' : ''}${esc(t.perks[i][0])}</strong>
          <small>${esc(t.perks[i][1])}${!done ? ' <em class="ft-gmonly">(hidden from player)</em>' : ''}</small>` : `
          <strong class="ft-hidden">${locked ? '🔒 ' : ''}Rank ${st.rank} reward</strong>
          <small>${locked ? 'Locked' : `${filled} / ${st.size} boxes`}</small>`}
        </div>`;
      start += st.size;
      return html;
    }).join('');
    return `
      <div class="ft-track" style="--tc:${t.color}">
        <div class="ft-track-name">
          <strong>${t.name}</strong>
          <small>${t.traits.map(x => `${x} <b>${traitDie(D.sheet, x)}</b>`).join(' or ')}</small>
          <span class="ft-rank">Rank ${rankOf(b)} · ${b}/18</span>
          ${gm ? `<span class="ft-adj"><button data-boxadj="${t.key}:-1" title="Remove a box">−</button><button data-boxadj="${t.key}:1" title="Add a box">+</button></span>` : ''}
        </div>
        <div class="ft-stages">${stages}</div>
      </div>`;
  }).join('')}
  <p class="ft-gate">Control Rank 4 needs Conditioning Rank 3. Control Rank 5 needs Heroism Rank 3.</p>
  </div>`;
}

const entryLabel = (e, D) => e.track ? TRACK[e.track].name : (D.conns.find(c => c.id === e.connection_id)?.name || 'Connection');
const ptsWord = n => `${n} pt${n === 1 ? '' : 's'}`;

function entryLine(e, D, { roll = true } = {}) {
  const r = D.latestRoll.get(e.id);
  const t = e.track ? TRACK[e.track] : null;
  const result = e.status === 'to_roll' ? `<span class="ft-await">Waiting for a roll</span>`
    : e.status === 'judging' ? `<span class="ft-await">Rolled · the GM is deciding</span>`
    : e.status === 'pending' ? '' :
    `<span class="ft-gain ${e.complication ? 'bad' : ''}">${e.boxes_gained ? `+${e.boxes_gained} box${e.boxes_gained === 1 ? '' : 'es'}` : 'no boxes'}${e.complication ? ' · complication' : ''}</span>`;
  return `
    <div class="ft-entry" style="--tc:${t?.color || '#6b7280'}">
      <div class="ft-entry-top"><strong>${esc(entryLabel(e, D))}</strong><span class="ft-pts">${ptsWord(e.points)}${e.points === 1 && e.track ? ' · roll' : ''}</span>${result}</div>
      <p>${esc(e.note)}</p>
      ${roll && r ? rollCard(r, { compact: true }) : ''}
      ${e.status === 'to_roll' && e.user_id === me.id ? `<button class="mt-btn ft-roll-btn" data-ftroll="${esc(e.id)}">🎲 Roll ${esc(t.traits.join(' or '))}</button>` : ''}
      ${me.is_admin && e.track && (e.status === 'judging' || e.status === 'rolled') ? judgeHtml(e, r) : ''}
    </div>`;
}

/* GM: decide a free time roll. The buttons start on what the dice suggest
   (raise 2, success 1, otherwise 0; a critical failure ticks Complication)
   but the call is yours. Already decided ones can be changed. */
function judgeHtml(e, r) {
  const decided = e.status === 'rolled';
  const suggest = decided ? (e.boxes_gained || 0)
    : ({ raise: 2, success: 1 }[r?.best_outcome || r?.outcome] ?? 0);
  const comp = decided ? e.complication : (r?.best_outcome || r?.outcome) === 'crit_fail';
  return `
    <div class="ft-judge ${decided ? 'done' : ''}" data-judge="${esc(e.id)}">
      <span class="ft-judge-label">${decided ? 'Decided · change it?' : 'Your call'}</span>
      ${[2, 1, 0].map(n => `<button type="button" class="mt-btn ${n === suggest ? '' : 'ghost'}" data-jb="${n}">${n ? `+${n} box${n === 1 ? '' : 'es'}` : 'No boxes'}</button>`).join('')}
      <label class="ft-judge-comp"><input type="checkbox" data-jcomp ${comp ? 'checked' : ''}> Complication</label>
    </div>`;
}

function wireJudge(scope, after) {
  $$('[data-judge]', scope).forEach(box => $$('[data-jb]', box).forEach(b => b.addEventListener('click', async () => {
    $$('[data-jb]', box).forEach(x => { x.disabled = true; });
    const { error } = await supa.rpc('ft_judge', {
      p_entry: box.dataset.judge, p_boxes: +b.dataset.jb, p_complication: $('[data-jcomp]', box).checked });
    if (error) {
      $$('[data-jb]', box).forEach(x => { x.disabled = false; });
      return toast(/ft_judge/.test(error.message) ? 'Run sql/mytime-judge-shop.sql in Supabase first.' : sqlMsg(error), 'error');
    }
    toast('Decided. They\'ve been told.', 'ok');
    after();
  })));
}

let draftWeek = null;   // the planner's state survives redraws

/** "Aug 21" — the first day of week n of a term. */
function weekStart(term, n) {
  if (!term?.start_date) return '';
  const d = new Date(term.start_date + 'T12:00:00');
  d.setDate(d.getDate() + (n - 1) * 7);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** GM: set a player's points for the current week, field by field. */
function openGmPoints(uid, D, after) {
  const term = D.term;
  const week = term ? D.weeks.find(w => w.week === term.current_week) : null;
  if (week && ['approved', 'resolved'].includes(week.status)) {
    return toast(`Week ${term.current_week} is already approved. Change their boxes with − / + instead.`, 'info');
  }
  const cur = new Map((week ? D.byWeek.get(week.id) || [] : []).map(e => [e.track || e.connection_id, e]));
  const fields = [...TRACKS.map(t => ({ key: t.key, name: t.name, color: t.color, track: true })),
                  ...D.conns.map(c => ({ key: c.id, name: c.name, color: '#6b7280', track: false }))];
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="scrim"><div class="modal modal-wide mt-modal" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${esc(nameOf(uid))} · week ${term?.current_week ?? '—'} points</h3><button class="icon-btn" data-x>✕</button></div>
      <div class="modal-body">
        <p class="muted small">Set any field from 0 to 3. As the GM you can go over 3 in total. It goes into your review queue as usual.</p>
        ${fields.map(f => {
          const e = cur.get(f.key);
          return `
          <div class="ft-plan-row ${e ? 'on' : ''}" style="--tc:${f.color}" data-gkey="${esc(f.key)}" data-track="${f.track ? 1 : 0}">
            <div class="ft-plan-name"><strong>${esc(f.name)}</strong><small>${f.track ? 'Track' : 'Connection'}</small></div>
            <div class="ft-pts-pick">${[0, 1, 2, 3].map(n => `<button type="button" data-gpts="${n}" class="${(e?.points || 0) === n ? 'on' : ''}">${n || '–'}</button>`).join('')}</div>
            <textarea class="ft-note" rows="2" placeholder="Note (optional)">${esc(e?.note || '')}</textarea>
          </div>`;
        }).join('')}
        <p class="muted small" id="gpTotal"></p>
      </div>
      <div class="modal-foot"><button class="btn btn-ghost" data-x>Cancel</button><button class="btn btn-primary" id="gpSave">Save points</button></div>
    </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  const total = () => $$('[data-gkey]', root).reduce((a, r) => a + +($('[data-gpts].on', r)?.dataset.gpts || 0), 0);
  const paintTotal = () => { $('#gpTotal', root).textContent = `${total()} point${total() === 1 ? '' : 's'} this week.`; };
  $$('[data-gkey]', root).forEach(r => $$('[data-gpts]', r).forEach(b => b.addEventListener('click', () => {
    $$('[data-gpts]', r).forEach(x => x.classList.toggle('on', x === b));
    r.classList.toggle('on', b.dataset.gpts !== '0'); paintTotal();
  })));
  paintTotal();
  $('#gpSave', root).addEventListener('click', async (ev) => {
    const entries = $$('[data-gkey]', root).map(r => {
      const pts = +($('[data-gpts].on', r)?.dataset.gpts || 0), note = $('.ft-note', r).value.trim();
      const had = cur.has(r.dataset.gkey);
      if (!pts && !had) return null;
      return r.dataset.track === '1' ? { track: r.dataset.gkey, points: pts, note } : { connection_id: r.dataset.gkey, points: pts, note };
    }).filter(Boolean);
    ev.currentTarget.disabled = true;
    const { error } = await supa.rpc('ft_gm_set_week', { p_user: uid, p_entries: entries });
    if (error) {
      ev.currentTarget.disabled = false;
      return toast(/ft_gm_set_week|does not exist/.test(error.message) ? 'Run sql/freetime-v2.sql in Supabase first.' : error.message, 'error');
    }
    toast('Points saved.', 'ok'); close(); after?.();
  });
}

async function viewFreeTime(uid) {
  const D = await freeTimeData(uid);
  const own = uid === me.id;
  const term = D.term;
  const thisWeek = term ? D.weeks.find(w => w.week === term.current_week) : null;
  const spentByWeek = new Map(D.weeks.map(w => [w.week, (D.byWeek.get(w.id) || []).reduce((a, e) => a + e.points, 0)]));
  main.classList.add('mt-wide');

  let weekCard = '';
  if (!term) weekCard = `<div class="ft-card"><p>No term is running yet. ${me.is_admin ? 'Start one from the GM page.' : 'The GM starts one.'}</p></div>`;
  else if (!thisWeek || thisWeek.status === 'returned') weekCard = own ? plannerHtml(D, thisWeek) : `<div class="ft-card"><h3>Week ${term.current_week}</h3><p class="muted">${esc(nameOf(uid))} hasn't submitted this week yet.</p></div>`;
  else {
    const es = D.byWeek.get(thisWeek.id) || [];
    const head = {
      submitted: ['Submitted', 'The GM will review it. You\'ll get a notification.'],
      approved: ['Approved', 'Roll each 1-point track below.'],
      resolved: ['Done', 'All points for this week are spent.']
    }[thisWeek.status];
    weekCard = `
      <div class="ft-card ft-week ${thisWeek.status}">
        <div class="ft-card-head"><h3>Week ${term.current_week} · ${head[0]}</h3>
          ${own && thisWeek.status === 'submitted' ? '<button class="mt-btn ghost" id="ftEditWeek">✎ Change it</button>' : ''}
          ${me.is_admin && thisWeek.status === 'submitted' ? `<span class="ft-gm-actions"><button class="mt-btn" data-approve="${esc(thisWeek.id)}">✓ Approve</button><button class="mt-btn ghost" data-return="${esc(thisWeek.id)}">Send back</button></span>` : ''}</div>
        <p class="muted">${head[1]}</p>
        ${thisWeek.gm_note ? `<p class="ft-gmnote"><b>GM:</b> ${esc(thisWeek.gm_note)}</p>` : ''}
        ${es.map(e => entryLine(e, D)).join('')}
      </div>`;
  }

  const past = D.weeks.filter(w => !term || w.week !== term.current_week).reverse();
  main.innerHTML = `
    ${me.is_admin && !own ? `<div class="mt-gmbar"><strong>GM</strong> · ${esc(nameOf(uid))}'s free time<span class="mt-spacer"></span>
      <button class="mt-btn" id="ftGmPoints">✎ Set points this week</button></div>` : ''}
    <div class="ft-wrap">
      <header class="ft-head">
        <div><h2>Student Progress</h2><p>Spend free time to fill boxes. Fill a whole stage to rank up and unlock its reward.</p></div>
        <div class="ft-meta"><span><small>Student</small><b>${esc(nameOf(uid))}</b></span>
          <span><small>Term</small><b>${esc(term?.name || '—')}</b></span>
          <span><small>Week</small><b>${term ? `${term.current_week} / ${term.weeks}` : '—'}</b>${term?.start_date ? `<small class="ft-began">from ${weekStart(term, term.current_week)}</small>` : ''}</span></div>
      </header>

      ${SHOW_POINT_RULES ? `<div class="ft-rules">
        <div><b>1 point</b><span>Roll the track's trait with the stage penalty, then the GM looks at your roll and decides. An excellent roll fills 2 boxes and a success fills 1. A critical failure (a 1 on both dice) fills nothing and gives you a complication.</span></div>
        <div><b>2 points</b><span>No roll, fill 1 box. Only at −0 or −1.</span></div>
        <div><b>3 points</b><span>No roll, fill 1 box. For −2 and −3.</span></div>
      </div>` : ''}

      ${weekCard}

      ${trackBoard(D, { gm: me.is_admin })}

      <div class="ft-two">
        <section class="ft-card">
          <div class="ft-card-head"><h3>Connections</h3>${own ? '<button class="mt-btn ghost" id="ftAddConn">＋ Add</button>' : ''}</div>
          <p class="muted small">NPCs you've built a connection with.</p>
          ${D.conns.map(c => `
            <div class="ft-conn ${c.gate_cleared ? '' : 'gated'}">
              <div class="ft-conn-top"><strong>${esc(c.name)}</strong>
                <span class="ft-boxes">${Array.from({ length: 5 }, (_, j) => `<i class="${j < c.boxes ? 'on' : ''}"></i>`).join('')}</span>
                ${me.is_admin ? `<span class="ft-adj"><button data-connadj="${esc(c.id)}:-1" title="Remove a box">−</button><button data-connadj="${esc(c.id)}:1" title="Add a box">+</button></span>` : ''}</div>
              ${c.about ? `<small>${esc(c.about)}</small>` : ''}
              <div class="ft-gate-line">${c.gate_cleared ? '✓ Gate cleared' : `🔒 Gate: ${esc(c.gate || 'the GM will set one')}`}
                ${me.is_admin ? `<button type="button" class="mt-link" data-gate="${esc(c.id)}">edit</button>` : ''}</div>
            </div>`).join('') || '<p class="mt-none">No connections yet.</p>'}
        </section>
        <section class="ft-card">
          <h3>Reputation</h3>
          <p class="muted small">How you're seen.</p>
          ${me.is_admin
            ? `<textarea id="ftRep" class="ft-rep-text" rows="3" placeholder="Written by the GM">${esc(D.rep)}</textarea>`
            : `<p class="ft-rep-text">${D.rep ? esc(D.rep) : '<span class="mt-none">Nothing yet.</span>'}</p>`}
        </section>
      </div>

      <section class="ft-card">
        <h3>This term</h3>
        <div class="ft-plan">
          <label>What I'm working toward<textarea data-plan="toward" rows="2" ${own ? '' : 'readonly'}>${esc(D.plan.toward || '')}</textarea></label>
          <label>Where I'm spending time this week<textarea data-plan="sliding" rows="2" ${own ? '' : 'readonly'}>${esc(D.plan.sliding || '')}</textarea></label>
          <label class="wide">Deadlines<textarea data-plan="deadlines" rows="2" ${own ? '' : 'readonly'}>${esc(D.plan.deadlines || '')}</textarea></label>
        </div>
      </section>

      <section class="ft-card">
        <div class="ft-card-head"><h3>Semester</h3><small class="muted">${term ? `${term.weeks} weeks, ${term.weeks * 3} points${term.start_date ? ` · began ${weekStart(term, 1)}` : ''}` : ''}</small></div>
        <div class="ft-semester">${term ? Array.from({ length: term.weeks }, (_, i) => {
          const w = i + 1, n = spentByWeek.get(w) || 0;
          return `<div class="ft-wk ${w === term.current_week ? 'now' : ''} ${w < term.current_week ? 'past' : ''}" ${term.start_date ? `title="Week ${w} · from ${weekStart(term, w)}"` : ''}><b>${w}</b>
            <span>${[0, 1, 2].map(j => `<i class="${j < n ? 'on' : ''}"></i>`).join('')}</span></div>`;
        }).join('') : ''}</div>
      </section>

      ${past.length ? `<section class="ft-card"><h3>Earlier weeks</h3>${past.map(w => `
        <details class="ft-past"><summary>Week ${w.week} · ${esc(w.status)}</summary>
          ${(D.byWeek.get(w.id) || []).map(e => entryLine(e, D)).join('')}</details>`).join('')}</section>` : ''}

      <p class="ft-foot">Every entry needs a note on what your character did. Everyone starts each track at Rank 1.</p>
    </div>`;

  if (own) showRerolls(() => viewFreeTime(uid));
  wirePlanner(D, uid);
  $('#ftEditWeek')?.addEventListener('click', async () => {
    draftWeek = Object.fromEntries((D.byWeek.get(thisWeek.id) || []).map(e => [e.track || e.connection_id, { points: e.points, note: e.note }]));
    const { error } = await supa.rpc('ft_withdraw', { p_week: thisWeek.id });
    if (error) return toast(sqlMsg(error), 'error');
    viewFreeTime(uid);
  });
  $$('[data-ftroll]', main).forEach(b => b.addEventListener('click', () => {
    const e = [...D.byWeek.values()].flat().find(x => x.id === b.dataset.ftroll);
    const t = TRACK[e.track];
    openRoller({
      me, kind: 'freetime', title: `${t.name} · free time roll`, options: t.traits,
      penalty: penaltyOf(D.progress[e.track]) ?? -3,
      rollFn: async (trait) => {
        const { data, error } = await supa.rpc('ft_roll', { p_entry: e.id, p_trait: trait });
        if (error) throw error; return data;
      },
      onDone: () => viewFreeTime(uid)
    });
  }));
  wireJudge(main, () => viewFreeTime(uid));
  $$('[data-approve]', main).forEach(b => b.addEventListener('click', () => reviewWeek(b.dataset.approve, true, () => viewFreeTime(uid))));
  $$('[data-return]', main).forEach(b => b.addEventListener('click', () => reviewWeek(b.dataset.return, false, () => viewFreeTime(uid))));
  $$('[data-boxadj]', main).forEach(b => b.addEventListener('click', async () => {
    const [track, n] = b.dataset.boxadj.split(':');
    const val = Math.max(0, Math.min(18, (D.progress[track] || 0) + +n));
    const { error } = await supa.from('ft_progress').upsert({ user_id: uid, track, boxes: val });
    if (error) return toast(sqlMsg(error), 'error');
    viewFreeTime(uid);
  }));
  $$('[data-gate]', main).forEach(b => b.addEventListener('click', () => editGate(D.conns.find(c => c.id === b.dataset.gate), () => viewFreeTime(uid))));
  $('#ftRep')?.addEventListener('change', async (e) => {
    const { error } = await supa.from('ft_reputation').upsert({ user_id: uid, level: e.target.value.trim(), updated_at: new Date().toISOString() });
    if (error) return toast(/check constraint/i.test(error.message) ? 'Run sql/freetime-v2.sql in Supabase first.' : sqlMsg(error), 'error');
    toast('Reputation saved.', 'ok');
  });
  $('#ftGmPoints')?.addEventListener('click', () => openGmPoints(uid, D, () => viewFreeTime(uid)));
  $$('[data-connadj]', main).forEach(b => b.addEventListener('click', async () => {
    const [id, n] = b.dataset.connadj.split(':');
    const c = D.conns.find(x => x.id === id);
    const { error } = await supa.from('ft_connections').update({ boxes: Math.max(0, Math.min(5, c.boxes + +n)) }).eq('id', id);
    if (error) return toast(sqlMsg(error), 'error');
    viewFreeTime(uid);
  }));
  $('#ftAddConn')?.addEventListener('click', async () => {
    const name = prompt('Connection name (an NPC):');
    if (!name?.trim()) return;
    const about = prompt('How do you know them? (optional)') || '';
    const { error } = await supa.rpc('ft_add_connection', { p_name: name, p_about: about });
    if (error) return toast(sqlMsg(error), 'error');
    toast('Added. The GM will set the gate.', 'ok'); viewFreeTime(uid);
  });
  let planT;
  $$('[data-plan]', main).forEach(t => t.addEventListener('input', () => {
    if (!own || !term) return;
    clearTimeout(planT);
    planT = setTimeout(async () => {
      const row = { user_id: uid, term_id: term.id };
      $$('[data-plan]', main).forEach(x => { row[x.dataset.plan] = x.value.trim() || null; });
      const { error } = await supa.from('ft_plans').upsert(row);
      if (error) toast(sqlMsg(error), 'error');
    }, 600);
  }));
}

function plannerHtml(D, returned) {
  const draft = draftWeek || {};
  const row = (key, label, sub, color, opts) => {
    const cur = draft[key] || { points: 0, note: '' };
    return `
      <div class="ft-plan-row ${cur.points ? 'on' : ''}" style="--tc:${color}" data-key="${esc(key)}">
        <div class="ft-plan-name"><strong>${esc(label)}</strong><small>${sub}</small></div>
        <div class="ft-pts-pick">${[0, 1, 2, 3].map(n => {
          const why = opts.block?.(n);
          return `<button type="button" data-pts="${n}" class="${cur.points === n ? 'on' : ''}" ${why ? `disabled title="${esc(why)}"` : ''}>${n || '–'}</button>`;
        }).join('')}</div>
        <textarea class="ft-note" rows="2" placeholder="What did your character do?" ${cur.points ? '' : 'hidden'}>${esc(cur.note || '')}</textarea>
      </div>`;
  };
  const trackRows = TRACKS.map(t => {
    const b = D.progress[t.key] || 0, pen = penaltyOf(b), full = b >= capOf(D.progress, t.key);
    return row(t.key, t.name, full ? (b >= 18 ? 'Complete' : '🔒 Locked') : `Rank ${rankOf(b)} · stage ${pen === 0 ? '−0' : '−' + Math.abs(pen)} · ${t.traits.map(x => traitDie(D.sheet, x)).join('/')}`,
      t.color, { block: n => (n && full ? 'This track can\'t move right now.' : n === 2 && pen < -1 ? '2 points only works at −0 or −1.' : n === 3 && pen > -2 ? '3 points is for −2 and −3. Use 2 here.' : null) });
  }).join('');
  const connRows = D.conns.filter(c => c.gate_cleared && c.boxes < 5).map(c =>
    row(c.id, c.name, `Connection · ${c.boxes}/5 · 1 box per point`, '#6b7280', { block: n => (n > 5 - c.boxes ? 'Not enough boxes left.' : null) })).join('');
  return `
    <div class="ft-card ft-planner">
      <div class="ft-card-head"><h3>Week ${D.term.current_week} · plan your free time</h3>
        <span class="ft-left" id="ftLeft"></span></div>
      ${returned?.gm_note ? `<p class="ft-gmnote"><b>GM sent it back:</b> ${esc(returned.gm_note)}</p>` : ''}
      <p class="muted small">Up to 3 points, one entry per track. Unspent points don't carry over.</p>
      ${trackRows}
      ${connRows ? `<h4 class="ft-sub">Connections</h4>${connRows}` : ''}
      <div class="ft-plan-foot"><span class="muted small" id="ftWhy"></span><button class="mt-btn" id="ftSubmit" disabled>Submit to the GM</button></div>
    </div>`;
}

function wirePlanner(D, uid) {
  const card = $('.ft-planner', main);
  if (!card) return;
  draftWeek = draftWeek || {};
  const total = () => Object.values(draftWeek).reduce((a, x) => a + (x.points || 0), 0);
  const check = () => {
    const t = total();
    $('#ftLeft').innerHTML = `${[0, 1, 2].map(i => `<i class="${i < t ? 'on' : ''} ${t > 3 && i === 2 ? 'over' : ''}"></i>`).join('')} <b>${Math.max(0, 3 - t)}</b> left`;
    const missing = Object.entries(draftWeek).filter(([, x]) => x.points && (x.note || '').trim().length < 3);
    const why = !t ? 'Spend at least one point.' : t > 3 ? 'That\'s more than 3 points.' : missing.length ? 'Add a note to every entry.' : '';
    $('#ftWhy').textContent = why;
    $('#ftSubmit').disabled = !!why;
  };
  $$('.ft-plan-row', card).forEach(r => {
    const key = r.dataset.key;
    $$('[data-pts]', r).forEach(b => b.addEventListener('click', () => {
      const n = +b.dataset.pts;
      draftWeek[key] = { ...(draftWeek[key] || {}), points: n };
      $$('[data-pts]', r).forEach(x => x.classList.toggle('on', x === b));
      r.classList.toggle('on', !!n);
      const note = $('.ft-note', r); note.hidden = !n; if (n) note.focus();
      check();
    }));
    $('.ft-note', r).addEventListener('input', e => { draftWeek[key] = { ...(draftWeek[key] || { points: 0 }), note: e.target.value }; check(); });
  });
  check();
  $('#ftSubmit').addEventListener('click', async (e) => {
    const entries = Object.entries(draftWeek).filter(([, x]) => x.points).map(([k, x]) =>
      TRACK[k] ? { track: k, points: x.points, note: x.note.trim() } : { connection_id: k, points: x.points, note: x.note.trim() });
    e.currentTarget.disabled = true;
    const { error } = await supa.rpc('ft_submit', { p_entries: entries });
    if (error) { e.currentTarget.disabled = false; return toast(sqlMsg(error), 'error'); }
    draftWeek = null; playSound('sent'); toast('Sent to the GM.', 'ok');
    viewFreeTime(uid);
  });
}

async function reviewWeek(weekId, approve, after) {
  let note = null;
  if (!approve) {
    note = prompt('What should they change? (they\'ll see this)');
    if (note === null) return;
  }
  const { error } = await supa.rpc('ft_review', { p_week: weekId, p_approve: approve, p_note: note });
  if (error) return toast(sqlMsg(error), 'error');
  toast(approve ? 'Approved.' : 'Sent back.', 'ok');
  after?.();
}

async function editGate(c, after) {
  const gate = prompt(`Gate for ${c.name}: what do they need to do first?`, c.gate || '');
  if (gate === null) return;
  const cleared = confirm(`Has ${nameOf(c.user_id)} cleared it?\n\nOK = cleared (they can spend points)\nCancel = still locked`);
  const { error } = await supa.from('ft_connections').update({ gate: gate.trim() || null, gate_cleared: cleared }).eq('id', c.id);
  if (error) return toast(sqlMsg(error), 'error');
  after?.();
}

/* ------------------------------------------------------------------ */
/*  GM hub                                                            */
/* ------------------------------------------------------------------ */

async function viewGM() {
  main.classList.add('mt-wide');
  const { data: terms, error } = await supa.from('ft_terms').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  const term = (terms || []).find(t => t.active);
  const [{ data: weeks }, { data: sheets }, { data: reps }, { data: conns }, { data: rolls }] = await Promise.all([
    term ? supa.from('ft_weeks').select('*').eq('term_id', term.id).in('status', ['submitted', 'approved']).order('created_at') : Promise.resolve({ data: [] }),
    supa.from('sw_sheets').select('*'),
    supa.from('ft_reputation').select('*'),
    supa.from('ft_connections').select('*').eq('gate_cleared', false),
    supa.from('sw_rolls').select('*').order('created_at', { ascending: false }).limit(30)
  ]);
  const wIds = (weeks || []).map(w => w.id);
  const { data: entries } = wIds.length ? await supa.from('ft_entries').select('*').in('week_id', wIds) : { data: [] };
  const { data: comps } = await supa.from('ft_entries').select('*').eq('complication', true).order('created_at', { ascending: false }).limit(12);
  const { data: toJudge } = await supa.from('ft_entries').select('*').eq('status', 'judging').order('created_at');
  const jIds = (toJudge || []).map(e => e.roll_id).filter(Boolean);
  const { data: jRolls } = jIds.length ? await supa.from('sw_rolls').select('*').in('id', jIds) : { data: [] };
  const jRoll = new Map((jRolls || []).map(r => [r.context_id, r]));
  const { data: picks, error: pickErr } = await supa.from('mt_shop_requests').select('*').eq('status', 'requested').order('created_at');
  const { data: progRows } = await supa.from('ft_progress').select('*');
  const prog = new Map();
  (progRows || []).forEach(p => { if (!prog.has(p.user_id)) prog.set(p.user_id, {}); prog.get(p.user_id)[p.track] = p.boxes; });
  const sheetOf = new Map((sheets || []).map(s => [s.user_id, s]));
  const { data: gmRows } = await supa.from('sw_gm').select('*');
  const tierOf = new Map((gmRows || []).map(r => [r.user_id, r.tier]));
  const { data: asks } = await supa.from('sw_rolls').select('*').eq('reroll_state', 'asked').order('created_at');
  const [{ data: neo }, { data: clashes }] = await Promise.all([supa.rpc('neo_status'), supa.from('neo_conflicts').select('*').order('created_at')]);
  const repOf = new Map((reps || []).map(r => [r.user_id, r.level]));
  const byWeek = new Map();
  (entries || []).forEach(e => { if (!byWeek.has(e.week_id)) byWeek.set(e.week_id, []); byWeek.get(e.week_id).push(e); });
  const submitted = (weeks || []).filter(w => w.status === 'submitted');
  const rolling = (weeks || []).filter(w => w.status === 'approved');
  const D0 = { conns: conns || [], latestRoll: new Map() };

  function gmRow(p) {
            const s = sheetOf.get(p.id);
            return `<tr data-cat="${esc(p.category_id || 'none')}">
              <td><a href="#profile/${esc(p.id)}" class="gm-who">${pic(p.id)}<span>${esc(nameOf(p.id))}${npcIds.has(p.id) ? '<span class="npc-tag">NPC</span>' : playerTag(p.id)}<small>@${esc(p.username)}</small></span></a></td>
              <td>${s ? `<span class="gm-ok">✓</span> ${esc(archetypeOf(s)?.name || '')}${tierOf.get(p.id) ? ` <small class="muted">Tier ${tierOf.get(p.id)}</small>` : ''}${s.wounds ? ` · 🩸${s.wounds}` : ''}` : '<span class="muted">—</span>'}</td>
              <td><input type="text" class="gm-rep" data-rep="${esc(p.id)}" value="${esc(repOf.get(p.id) || '')}" placeholder="How they're seen" maxlength="200"></td>
              <td class="gm-acts"><button class="mt-btn" data-quick="${esc(p.id)}">⚡ Stats</button>
                <a class="mt-btn ghost" href="#transcript/${esc(p.id)}">Sheet</a><a class="mt-btn ghost" href="#freetime/${esc(p.id)}">Free time</a></td>
            </tr>`;
  }
  const gmBody = (() => {
            const all = players(), pl = all.filter(p => !npcIds.has(p.id)), np = all.filter(p => npcIds.has(p.id));
            const sect = (label, n) => n ? `<tr class="gm-sect"><th colspan="4">${label} <span>${n}</span></th></tr>` : '';
            return sect('Players', pl.length) + pl.map(gmRow).join('') + sect('NPCs', np.length) + np.map(gmRow).join('');
          });
  main.innerHTML = `
    <div class="gm-grid">
      <section class="ft-card gm-term">
        <div class="ft-card-head"><h3>Term</h3><button class="mt-btn ghost" id="gmNewTerm">Start a new term</button></div>
        ${term ? `
          <div class="gm-week"><button class="mt-btn ghost" id="gmPrev" ${term.current_week <= 1 ? 'disabled' : ''}>‹</button>
            <div><small>${esc(term.name)}</small><b>Week ${term.current_week}</b><small>of ${term.weeks}${term.start_date ? ` · from ${weekStart(term, term.current_week)}` : ''}</small></div>
            <button class="mt-btn" id="gmNext" ${term.current_week >= term.weeks ? 'disabled' : ''}>Next week ›</button></div>
          <label class="gm-start">Term began <input type="date" id="gmStart" min="1000-01-01" max="9999-12-31" value="${esc(term.start_date || '')}"></label>
          <p class="muted small">Next week gives everyone 3 new points. Unspent points are lost.</p>` : '<p>No term running.</p>'}
      </section>

      ${neo ? neoCard(neo, clashes || []) : ''}

      <section class="ft-card gm-queue">
        <h3>To review · ${submitted.length}</h3>
        ${submitted.map(w => {
          const p = prog.get(w.user_id) || {};
          return `
          <div class="gm-sub">
            <div class="gm-sub-head">${pic(w.user_id)}<strong>${esc(nameOf(w.user_id))}</strong><small>week ${w.week} · ${icStamp(w, { fmt: 'short' })}</small>
              <span class="mt-spacer"></span>
              <button class="mt-btn" data-approve="${esc(w.id)}">✓ Approve</button><button class="mt-btn ghost" data-return="${esc(w.id)}">Send back</button></div>
            ${(byWeek.get(w.id) || []).map(e => {
              const b = e.track ? (p[e.track] || 0) : null;
              return entryLine(e, { ...D0, conns: conns || [] }, { roll: false }).replace('</strong>',
                `</strong>${e.track ? `<small class="gm-stage">Rank ${rankOf(b)} · ${penaltyOf(b) === 0 ? '−0' : '−' + Math.abs(penaltyOf(b) ?? 3)}</small>` : ''}`);
            }).join('')}
          </div>`;
        }).join('') || '<p class="mt-none">Nothing to review.</p>'}
        ${rolling.length ? `<h4 class="ft-sub">Approved, waiting on rolls</h4>${rolling.map(w =>
          `<div class="gm-mini">${pic(w.user_id)} ${esc(nameOf(w.user_id))} · week ${w.week} · ${(byWeek.get(w.id) || []).filter(e => e.status === 'to_roll').map(e => TRACK[e.track]?.name).join(', ')}</div>`).join('')}` : ''}
      </section>

      <section class="ft-card gm-judge">
        <h3>Rolls to judge · ${(toJudge || []).length}</h3>
        ${(toJudge || []).map(e => `<div class="gm-sub"><div class="gm-sub-head">${pic(e.user_id)}<strong>${esc(nameOf(e.user_id))}</strong></div>
          ${entryLine(e, { ...D0, latestRoll: jRoll }, { roll: true })}</div>`).join('')
          || '<p class="mt-none">Nothing waiting.</p>'}
      </section>

      ${asks?.length ? `<section class="ft-card gm-rerolls">
        <h3>Rerolls asked for · ${asks.length}</h3>
        ${asks.map(r => `<div class="gm-sub">${rollCard(r, { who: nameOf(r.user_id), compact: true })}
          <div class="gm-acts"><button class="mt-btn" data-rrok="${esc(r.id)}">Grant the reroll</button><button class="mt-btn ghost" data-rrno="${esc(r.id)}">Decline</button></div></div>`).join('')}
      </section>` : ''}

      ${pickErr ? '' : `<section class="ft-card gm-picks">
        <h3>Shop picks · ${(picks || []).length}</h3>
        ${(picks || []).map(q => `<div class="gm-mini">${pic(q.user_id)} <b>${esc(nameOf(q.user_id))}</b> · ${esc(q.item_name)}${q.choice ? ` <small>(${esc(q.choice)})</small>` : ''}
          <a class="mt-link" href="#transcript/${esc(q.user_id)}" data-toshop>open</a></div>`).join('')
          || '<p class="mt-none">No picks waiting.</p>'}
      </section>`}

      <section class="ft-card">
        <h3>Complications</h3>
        ${(comps || []).map(e => `<div class="gm-mini bad">${pic(e.user_id)} <b>${esc(nameOf(e.user_id))}</b> · ${esc(TRACK[e.track]?.name || '')} — <span>${esc(e.note)}</span></div>`).join('')
          || '<p class="mt-none">None yet.</p>'}
      </section>

      <section class="ft-card">
        <h3>Connection gates</h3>
        ${(conns || []).map(c => `<div class="gm-mini">${pic(c.user_id)} <b>${esc(nameOf(c.user_id))}</b> → ${esc(c.name)}
          <small>${esc(c.gate || 'no gate set')}</small><button class="mt-link" data-gate="${esc(c.id)}">set</button></div>`).join('')
          || '<p class="mt-none">No locked connections.</p>'}
      </section>

      <section class="ft-card gm-players">
        <div class="ft-card-head"><h3>Characters</h3><span class="gm-acts"><button class="mt-btn ghost" id="gmTiers">Tier numbers</button><button class="mt-btn ghost" id="gmAsk">🎲 Ask for a roll</button></span></div>
        ${filterBar(players(), catOf, 'mytime-gm', cats)}
        <table class="gm-table">
          <thead><tr><th>Character</th><th>Sheet</th><th>Reputation</th><th></th></tr></thead>
          <tbody>${gmBody()}</tbody>
        </table>
      </section>

      <section class="ft-card gm-log">
        <h3>Roll log</h3>
        ${(rolls || []).filter(r => !r.pending).map(r => `<div class="gm-roll">${rollCard(r, { who: nameOf(r.user_id) + ' · ' + ({ freetime: 'free time', message: 'chat', queree: 'Queree', flight: 'Flight', mytime: 'MyTime' }[r.context_kind] || 'roll'), compact: true, judge: !!r.request_id })}${icStamp(r, { fmt: 'short' })}</div>`).join('')
          || '<p class="mt-none">No rolls yet.</p>'}
      </section>
    </div>`;

  wireVerdicts(main, viewGM);
  wireFilter(main, 'mytime-gm', { items: '.gm-table tbody tr[data-cat]', onChange: () => {
    $$('.gm-table tbody tr.gm-sect', main).forEach(h => {
      let n = h.nextElementSibling, any = false;
      while (n && !n.classList.contains('gm-sect')) { if (!n.classList.contains('cat-out')) any = true; n = n.nextElementSibling; }
      h.classList.toggle('cat-out', !any);
    });
  } });
  wireJudge(main, viewGM);
  $$('[data-toshop]', main).forEach(a => a.addEventListener('click', () => { transcriptTab = 'shop'; }));
  $$('[data-approve]', main).forEach(b => b.addEventListener('click', () => reviewWeek(b.dataset.approve, true, viewGM)));
  $$('[data-return]', main).forEach(b => b.addEventListener('click', () => reviewWeek(b.dataset.return, false, viewGM)));
  $$('[data-gate]', main).forEach(b => b.addEventListener('click', () => editGate((conns || []).find(c => c.id === b.dataset.gate), viewGM)));
  $$('[data-rep]', main).forEach(s => s.addEventListener('change', async () => {
    const { error } = await supa.from('ft_reputation').upsert({ user_id: s.dataset.rep, level: s.value.trim(), updated_at: new Date().toISOString() });
    if (error) return toast(/check constraint/i.test(error.message) ? 'Run sql/freetime-v2.sql in Supabase first.' : sqlMsg(error), 'error');
    toast(`Saved ${nameOf(s.dataset.rep)}'s reputation.`, 'ok');
  }));
  $$('[data-quick]', main).forEach(b => b.addEventListener('click', async () => {
    const s = await getSheet(b.dataset.quick);
    openQuickEntry(b.dataset.quick, await withGm(b.dataset.quick, s || blankSheet(b.dataset.quick)), !s);
  }));
  $('#gmTiers').addEventListener('click', openTiers);
  wireNeo(neo);
  $$('[data-rrok],[data-rrno]', main).forEach(b => b.addEventListener('click', async () => {
    const ok = !!b.dataset.rrok;
    const { error } = await supa.rpc('sw_answer_reroll', { p_roll: b.dataset.rrok || b.dataset.rrno, p_ok: ok });
    if (error) return toast(sqlMsg(error), 'error');
    toast(ok ? 'Reroll granted.' : 'Reroll declined.', 'ok'); viewGM();
  }));
  $('#gmAsk').addEventListener('click', () => openRequest({ kind: 'mytime', people: players().map(p => ({ id: p.id, username: nameOf(p.id) })), preselect: [] }));
  const setWeek = async (n) => {
    const { error } = await supa.from('ft_terms').update({ current_week: n }).eq('id', term.id);
    if (error) return toast(sqlMsg(error), 'error');
    viewGM();
  };
  $('#gmPrev')?.addEventListener('click', () => setWeek(term.current_week - 1));
  // Save when the GM leaves the box or presses Enter — not on every keystroke,
  // or typing the year "2160" saves 0002 after the first digit.
  const startBox = $('#gmStart');
  const saveStart = async () => {
    const v = startBox.value;
    if (v === (term.start_date || '')) return;
    if (v && +v.slice(0, 4) < 1000) return toast('Finish typing the year.', 'info');
    const { error } = await supa.from('ft_terms').update({ start_date: v || null }).eq('id', term.id);
    if (error) return toast(/start_date/.test(error.message) ? 'Run sql/freetime-v2.sql in Supabase first.' : sqlMsg(error), 'error');
    term.start_date = v || null;
    toast(v ? `Term start set to ${new Date(v + 'T12:00:00').toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}.` : 'Term start cleared.', 'ok');
    viewGM();
  };
  startBox?.addEventListener('blur', saveStart);
  startBox?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); startBox.blur(); } });
  $('#gmNext')?.addEventListener('click', () => {
    if (submitted.length && !confirm(`${submitted.length} plan${submitted.length === 1 ? ' is' : 's are'} still waiting for review. Move on anyway?`)) return;
    setWeek(term.current_week + 1);
  });
  $('#gmNewTerm').addEventListener('click', async () => {
    const name = prompt('Name the new term:', `Term ${(terms || []).length + 1}`);
    if (!name?.trim()) return;
    const weeksN = +(prompt('How many weeks?', '16') || 16);
    if (!confirm(`Start “${name}”? Track progress carries over and the week resets to 1.`)) return;
    if (term) await supa.from('ft_terms').update({ active: false }).eq('id', term.id);
    const { error } = await supa.from('ft_terms').insert({ name: name.trim(), weeks: Math.max(1, Math.min(52, weeksN || 16)) });
    if (error) return toast(sqlMsg(error), 'error');
    viewGM();
  });
}

/* ------------------------------------------------------------------ */
/*  checks the GM asked for (top strip), the 🎲 button, live updates  */
/* ------------------------------------------------------------------ */

async function paintChecks() {
  const box = $('#mtChecks');
  if (me.is_admin) { box.innerHTML = ''; return; }
  const { reqs, rolls } = await loadRequests('mytime');
  const open = reqs.filter(q => q.targets.includes(me.id) && !q.closed && !(rolls.get(q.id) || []).some(r => r.user_id === me.id));
  box.innerHTML = open.map(q => requestCard(q, { mine: [], canRoll: true })).join('');
  wireRequestButtons(box, { me, reqs, onDone: paintChecks });
}

$('#mtDice').addEventListener('click', () => openRoller({ me, kind: 'mytime' }));

let liveT;
supa.channel('mytime-live')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'ft_weeks' }, () => { clearTimeout(liveT); liveT = setTimeout(maybeRefresh, 400); })
  .on('postgres_changes', { event: '*', schema: 'public', table: 'ft_entries' }, () => { clearTimeout(liveT); liveT = setTimeout(maybeRefresh, 400); })
  .on('postgres_changes', { event: '*', schema: 'public', table: 'sw_requests' }, () => paintChecks())
  .subscribe();
function maybeRefresh() {
  // Don't yank the page out from under someone mid-typing or mid-roll.
  if (document.querySelector('.sw-host, #modalRoot .scrim')) return;
  if (document.activeElement?.matches('textarea, input')) return;
  const { view } = parseHash();
  if (view === 'freetime' || view === 'gm') route();
}

await loadPeople();
supa.from('notifications').update({ read_at: new Date().toISOString() })
  .eq('user_id', me.id).eq('app', 'mytime').is('read_at', null).then(() => {}, () => {});
paintChecks();
route();
