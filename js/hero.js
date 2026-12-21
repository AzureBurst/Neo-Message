// =====================================================================
//  The hero side of a transcript: archetype, Style, abilities,
//  Overdrive, Awakening Flaw and Merit.
//
//  This file is public, like the rest of the site. Rules every player
//  knows can live here. The GM's numbers can't: those are in sw_tiers,
//  which only the GM's account can read.
// =====================================================================

import { esc, icStamp } from './supa.js';
import { ATTRS, SKILLS, dieLabel } from './dice.js';

const cap = s => String(s || '').replace(/\b\w/g, c => c.toUpperCase());

/* Keys are NeoRoll's internal ids; players only see the names. */
export const ARCHETYPES = {
  vanguard:     { name: 'Powerhouse',   style: 'force',   rule: ['Momentum', 'Build Momentum with raises, then spend it to hit harder, knock enemies back or shake off a hit.'], overdrive: ['Unleashed', 'Spend all your Momentum on one hit: +1d6 for each point.'] },
  striker:      { name: 'Shadow',       style: 'finesse', rule: ['Openings', 'Hit a target that is unaware, Exposed, Vulnerable or ganged up on for extra damage. Vanish once a scene.'], overdrive: ['Perfect Opening', 'The attack counts as an Opening with no setup, and its Opening dice double.'] },
  skirmisher:   { name: 'Speedster',    style: 'finesse', rule: ['Blur and Evade', 'Move after an attack or a Test without being hit for it. Once a round, make an attack on you harder to land.'], overdrive: ['Flurry', 'Move your full Pace and attack every enemy you pass, each at −2.'] },
  guardian:     { name: 'Protector',    style: 'guard',   rule: ['Intercept and Counter', 'Take a hit meant for an ally next to you. Punish enemies who miss you or ignore you.'], overdrive: ['Last Stand', 'Intercept every attack on allies within 2 blocks until your next turn.'] },
  controller:   { name: 'Manipulator',  style: 'guard',   rule: ['Set Up', 'Your control abilities also leave a target Exposed, Pinned or Off-Balance for the team.'], overdrive: ['Lockdown', 'Your Bind or condition lasts until broken. On a raise the target is Bound.'] },
  support:      { name: 'Beacon',       style: 'guard',   rule: ['Bond and Rally', 'Pick a Bond each scene: +1 to their rolls and Toughness, and you can help them for free once a round.'], overdrive: ['Second Wind', 'Heal or Rally every ally within range.'] },
  specialist:   { name: 'Gadgeteer',    style: '',        rule: ['Contingency and Scan', 'Spend Contingency charges to help the team at the right moment, and Scan enemies for their Style and a Weakness.'], overdrive: ['Master Plan', 'Refill your Contingency charges and Scan every enemy you can see.'], styleNote: 'Picks a Style each scene' },
  shapeshifter: { name: 'Shapeshifter', style: '',        rule: ['Forms', 'Your archetype and Style follow the form you are in.'], overdrive: ['By form', 'Use the Overdrive of your current form.'], styleNote: 'Style follows the form' }
};
/* The character builder still exports the old names, which are the ids. */
export const STYLES = {
  force:   { name: 'Force',   beats: 'guard' },
  guard:   { name: 'Guard',   beats: 'finesse' },
  finesse: { name: 'Finesse', beats: 'force' }
};
export const ABILITY_TYPES = ['Blast', 'Strike', 'Armor', 'Shield', 'Enhance', 'Senses', 'Move', 'Phase', 'Bind', 'Weaken',
  'Stun / Push / Fear', 'Heal', 'Boost', 'Telekinesis', 'Utility'];

export const archetypeOf = s => ARCHETYPES[s.hero?.archetype] || null;
/** The Style in play: this scene's pick, then the sheet's, then the archetype's. */
export const styleOf = s => STYLES[s.live?.scene_style || s.hero?.style || archetypeOf(s)?.style] || null;
const styleKey = s => s.live?.scene_style || s.hero?.style || archetypeOf(s)?.style || '';

/* ------------------------------------------------------------------ */
/*  what the player sees                                              */
/* ------------------------------------------------------------------ */

export function heroChips(s) {
  const a = archetypeOf(s), st = styleOf(s);
  if (!a && !st) return '';
  return `<div class="tr-chips">
    ${a ? `<span class="tr-chip arch">${esc(a.name)}</span>` : ''}
    ${st ? `<span class="tr-chip st-${styleKey(s)}">${st.name} <small>beats ${STYLES[st.beats].name}</small></span>`
         : a?.styleNote ? `<span class="tr-chip">${esc(a.styleNote)}</span>` : ''}
  </div>`;
}

/** Wounds, Fatigue, Overdrive and trackers. Never "2 of 4": the maximum is the GM's to know. */
export function statusStrip(s, extra = '') {
  const L = s.live || {};
  const hasOd = !!(s.hero?.archetype || s.hero?.overdrive?.name);
  return `<div class="tr-status">
    <span class="tr-pill ${s.wounds ? 'bad' : ''}"><b>${s.wounds}</b> Wound${s.wounds === 1 ? '' : 's'}</span>
    <span class="tr-pill ${s.fatigue ? 'bad' : ''}"><b>${s.fatigue}</b> Fatigue</span>
    ${hasOd ? `<span class="tr-pill ${L.overdrive === 'used' ? 'spent' : 'ready'}">Overdrive <b>${L.overdrive === 'used' ? 'used' : 'ready'}</b></span>` : ''}
    ${(L.trackers || []).map(t => `<span class="tr-pill">${esc(t.name)} <b>${esc(t.value)}${t.max ? ` / ${esc(t.max)}` : ''}</b></span>`).join('')}
    ${extra}
  </div>
  ${L.from === 'neoroll' && L.at ? `<p class="tr-synced">Updated from Minecraft ${icStamp({ created_at: L.at }, { fmt: 'short' })}</p>` : ''}`;
}

export function abilityCards(s) {
  const list = s.power?.abilities || [];
  if (!list.length) return '<p class="tr-none">No abilities written down yet.</p>';
  return `<div class="tr-abils">${list.map(a => `
    <article class="tr-ab ${a.signature ? 'sig' : ''}">
      <header><h5>${esc(a.name || '')}</h5>
        ${a.level !== '' && a.level != null ? `<span class="tr-lv">Level ${esc(String(a.level).replace(/^l(?:evel)?\s*/i, ''))}</span>` : ''}</header>
      ${a.type || a.range || a.signature ? `<p class="tr-ab-meta">${[a.signature ? '<b>Signature</b>' : '', esc(a.type || ''), a.range ? 'Range ' + esc(a.range) : ''].filter(Boolean).join('<i>·</i>')}</p>` : ''}
      ${a.desc ? `<p>${esc(a.desc)}</p>` : ''}
      ${a.weakness ? `<p class="tr-ab-weak"><b>Weakness</b> ${esc(a.weakness)}</p>` : ''}
    </article>`).join('')}</div>`;
}

export function heroPanels(s) {
  const a = archetypeOf(s), od = s.hero?.overdrive || {}, f = s.hero?.flaw || {};
  const bits = [];
  if (a) bits.push(`<section class="tr-panel"><small>${esc(a.name)}</small><h5>${esc(a.rule[0])}</h5><p>${esc(a.rule[1])}</p></section>`);
  if (a || od.name || od.desc) bits.push(`<section class="tr-panel od"><small>Overdrive · once per session</small>
    <h5>${esc(od.name || a?.overdrive[0] || 'Overdrive')}</h5><p>${esc(od.desc || a?.overdrive[1] || '')}</p>
    ${od.cost ? `<p class="tr-od-cost">${esc(od.cost)}</p>` : ''}</section>`);
  if (f.name || f.desc) bits.push(`<section class="tr-panel flaw"><small>Awakening Flaw${f.severity ? ' · ' + esc(f.severity) : ''}</small>
    <h5>${esc(f.name || 'Awakening Flaw')}</h5><p>${esc(f.desc || '')}</p></section>`);
  return bits.length ? `<div class="tr-panels">${bits.join('')}</div>` : '';
}

export function meritHtml(rows, notes, gm) {
  if (!rows) return '';
  const total = rows.reduce((n, r) => n + r.amount, 0);
  if (!rows.length && !gm) return '';
  const line = r => `<li><b class="${r.amount > 0 ? 'up' : 'down'}">${r.amount > 0 ? '+' : '−'}${Math.abs(r.amount)}</b>
    <span>${esc(r.reason)}${gm && notes.get(r.id) ? `<em>Only you: ${esc(notes.get(r.id))}</em>` : ''}</span>
    ${icStamp(r, { fmt: 'short' })}
    ${gm ? `<button type="button" data-meritdel="${esc(r.id)}" title="Remove this entry" aria-label="Remove this entry">✕</button>` : ''}</li>`;
  return `<h4 class="tr-h">Merit</h4>
    <div class="tr-merit"><p class="tr-merit-total"><b>${total}</b> Merit <small>5 Merit = 1 Advance</small></p>
      ${rows.length ? `<ul>${rows.slice(0, 5).map(line).join('')}</ul>` : '<p class="tr-none">None yet.</p>'}
      ${rows.length > 5 ? `<details><summary>${rows.length - 5} earlier</summary><ul>${rows.slice(5).map(line).join('')}</ul></details>` : ''}</div>`;
}

/* ------------------------------------------------------------------ */
/*  GM: is the build inside this character's limits?                  */
/* ------------------------------------------------------------------ */

const steps = (die, mod = 0) => (die || 4) / 2 - 2 + (mod || 0);
const levelNum = a => +(String(a.level ?? '').match(/\d+/)?.[0] || 0);

/** { used, have, warnings[] }, or null with no Tier set. T is this Tier's sw_tiers row. */
export function checkBuild(s, gm, T) {
  const abil = s.power?.abilities || [];
  const used = abil.reduce((n, a) => n + levelNum(a), 0);
  if (!gm?.tier || !T) return null;
  const warnings = [];
  const trained = (T.levels_base ?? 0) + (gm.stage === 'B' ? 1 : 0) + (+gm.training || 0);
  const have = trained + (+gm.flaw_levels || 0);
  if (T.levels_base != null && used > have) warnings.push(`${used} Levels spent, but only ${have} available`);
  if (T.levels_ceiling != null && trained > T.levels_ceiling) warnings.push(`Trained to ${trained} Levels, past the ceiling of ${T.levels_ceiling}`);
  if (T.cap_die) {
    const top = steps(T.cap_die, T.cap_mod), over = String(gm.overcap || '').trim().toLowerCase();
    const check = (name, t) => {
      const by = steps(t.die, t.mod) - top;
      if (by <= 0 || (by === 1 && over === name.toLowerCase())) return;
      warnings.push(`${name} ${dieLabel(t.die, t.mod)} is over the ${dieLabel(T.cap_die, T.cap_mod)} cap${by === 1 && !over ? ' (it could be the over-cap trait)' : ''}`);
    };
    ATTRS.forEach(a => check(cap(a), s.attributes?.[a] || {}));
    (s.skills || []).forEach(k => check(k.name, k));
  }
  if (T.max_ability != null) abil.forEach(a => {
    const max = T.max_ability + (a.signature || a.weakness ? 1 : 0);
    if (levelNum(a) > max) warnings.push(`${a.name} is Level ${levelNum(a)}; the most it can be is ${max}`);
  });
  const sigs = abil.filter(a => a.signature).length;
  if (sigs > 1) warnings.push(`${sigs} Signature abilities; a student has one`);
  return { used, have: T.levels_base != null ? have : null, warnings };
}

/* ------------------------------------------------------------------ */
/*  GM: paste a character from the builder (neo-character/1)          */
/* ------------------------------------------------------------------ */

/** Returns { sheet, found[] }, or null when the text isn't a builder export. */
export function fromBuilder(text, base) {
  if (!/^\s*\{/.test(text || '')) return null;
  let c; try { c = JSON.parse(text); } catch { return null; }
  if (!String(c.schema || '').startsWith('neo-character/')) return null;
  const out = structuredClone(base), found = [];
  const int = v => Math.round(+v) || 0;
  const split = d => { const n = int(d); return n > 12 ? { die: 12, mod: n - 12 } : { die: [4, 6, 8, 10, 12].includes(n) ? n : 4, mod: 0 }; };
  const trait = v => {
    const raw = v && typeof v === 'object' ? v.die : v;
    const m = String(raw ?? '').match(/d?(\d+)(?:\s*\+\s*(\d+))?/);
    if (!m) return { die: 4, mod: 0 };
    const t = split(m[1]); return { die: t.die, mod: t.mod + int(m[2]) };
  };
  for (const a of ATTRS) {
    const v = c.attrs?.[a] ?? c.attrs?.[cap(a)];
    if (v != null) { out.attributes[a] = trait(v); found.push(`${cap(a)} ${dieLabel(out.attributes[a].die, out.attributes[a].mod)}`); }
  }
  if (c.skills && Object.keys(c.skills).length) {
    out.skills = Object.entries(c.skills).map(([name, v]) => ({
      name, attr: String(v?.attribute || SKILLS[name] || 'smarts').toLowerCase(), ...trait(v), ...(v?.custom || !SKILLS[name] ? { custom: true } : {}) }));
    found.push(`${out.skills.length} skills`);
  }
  const role = String(c.archetype || '').trim().toLowerCase();
  const id = ARCHETYPES[role] ? role : Object.keys(ARCHETYPES).find(k => ARCHETYPES[k].name.toLowerCase() === role);
  out.hero = { ...(out.hero || {}) };
  if (c.hero) out.hero.hero_name = String(c.hero);
  if (id) { out.hero.archetype = id; found.push(ARCHETYPES[id].name); }
  if (STYLES[String(c.style || '').toLowerCase()]) out.hero.style = c.style.toLowerCase();
  if (c.flaw?.name || c.flaw?.text) { out.hero.flaw = { name: c.flaw.name || '', severity: cap(String(c.flaw.sev || '').toLowerCase()), desc: c.flaw.text || '' }; found.push('Awakening Flaw'); }
  const join = (...p) => p.map(x => String(x || '').trim()).filter(Boolean).join(' ');
  if (c.power || c.abilities) {
    out.power = { ...(out.power || {}), name: c.power?.name || out.power?.name || '', trigger: c.power?.trigger || out.power?.trigger || '',
      weaknesses: c.power?.weakness || out.power?.weaknesses || '',
      abilities: (c.abilities || []).map(a => ({ name: a.name || '', type: a.type || '', level: String(a.rank ?? ''), range: a.range || '',
        desc: join(a.effect, a.note), signature: !!a.sig, weakness: typeof a.weak === 'string' ? a.weak : a.weak ? 'Yes' : '' })).filter(a => a.name) };
    found.push(`${out.power.abilities.length} abilities`);
  }
  if (c.edges) { out.edges = c.edges.map(e => ({ name: e.n || e.name || '', desc: e.note || '' })).filter(e => e.name); found.push(`${out.edges.length} Edges`); }
  if (c.hinds) { out.hindrances = c.hinds.map(h => ({ name: h.n || h.name || '', severity: /maj/i.test(h.sv || '') ? 'Major' : 'Minor', desc: h.note || '' })).filter(h => h.name); found.push(`${out.hindrances.length} Hindrances`); }
  if (c.gear) out.gear = c.gear.map(g => ({ name: g.n || g.name || '', notes: join(g.d, g.note) })).filter(g => g.name);
  if (c.gm) {
    const g = out.gm = { ...(out.gm || {}) };
    if (int(c.gm.tier)) g.tier = int(c.gm.tier);
    if (/^[ab]$/i.test(c.gm.stage || '')) g.stage = c.gm.stage.toUpperCase();
    if (c.gm.training != null) g.training = int(c.gm.training);
    if (c.gm.notoriety != null) g.notoriety = int(c.gm.notoriety);
    if (c.gifted) g.overcap = String(c.gifted);
    if (c.flaw?.sev) g.flaw_levels = /maj/i.test(c.flaw.sev) ? 2 : /min/i.test(c.flaw.sev) ? 1 : 0;
    if (c.gm.notes && !out.gm_notes) out.gm_notes = String(c.gm.notes);
    found.push('GM details');
  }
  return { sheet: out, found };
}

/* ------------------------------------------------------------------ */
/*  the Merit shop                                                    */
/* ------------------------------------------------------------------ */

/* What an offer can do. sql/mytime-merit-shop.sql does the real work;
   this words it and draws the preview. */
export const CHANGES = {
  '':        'Nothing automatic. I\'ll edit the sheet',
  skills:    '+1 die in two low skills, or one other skill',
  attribute: '+1 die in an attribute they pick',
  trait:     '+1 die in the trait I name',
  new_skill: 'A new skill at d4',
  edge:      'An Edge',
  training:  '+1 Level, into an ability or saved'
};
export const STANDARD_OFFERS = [
  { name: 'Sharpen your skills', kind: 'trait', merit_cost: 5, change: { type: 'skills' }, description: 'Raise two skills that are lower than their attribute by one die, or one other skill by one die.' },
  { name: 'Learn a new skill', kind: 'trait', merit_cost: 5, change: { type: 'new_skill' }, description: 'Start a new skill at d4.' },
  { name: 'Raise an attribute', kind: 'trait', merit_cost: 5, change: { type: 'attribute' }, description: 'Raise one attribute by one die.' },
  { name: 'Power Training', kind: 'other', merit_cost: 5, change: { type: 'training' }, description: 'Gain one Level for your power. Put it into an ability now, or save it.' },
  { name: 'Edge from your archetype', kind: 'edge', merit_cost: 5, change: { type: 'edge' }, description: 'An Edge that suits your archetype. Say which one you want.' },
  { name: 'Edge from another archetype', kind: 'edge', merit_cost: 10, change: { type: 'edge' }, description: 'Something outside your usual style. Say which one you want.' },
  { name: 'Personal Technique', kind: 'other', merit_cost: 10, change: null, description: 'A move of your own, written with the GM. It needs a story moment too.' }
];
const up = t => { const die = +t?.die || 4, mod = +t?.mod || 0; return die < 12 ? { ...t, die: die + 2, mod } : { ...t, die, mod: mod + 1 }; };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
export const belowAttr = (s, k) => steps(k.die, k.mod) < steps(s.attributes?.[k.attr || 'smarts']?.die, s.attributes?.[k.attr || 'smarts']?.mod);

/** The sheet as it would be after an offer. Returns { sheet, lines[] }. */
export function previewChange(s, change, picks = []) {
  const out = structuredClone(s), lines = [];
  const raise = name => {
    const a = ATTRS.find(x => same(x, name));
    if (a) { const was = out.attributes[a] || {}; out.attributes[a] = up(was); lines.push(`${cap(a)} ${dieLabel(was.die || 4, was.mod)} → ${dieLabel(out.attributes[a].die, out.attributes[a].mod)}`); return; }
    const i = (out.skills || []).findIndex(k => same(k.name, name));
    if (i < 0) { lines.push(`${name} isn't on the sheet`); return; }
    const was = out.skills[i]; out.skills[i] = up(was);
    lines.push(`${was.name} ${dieLabel(was.die, was.mod)} → ${dieLabel(out.skills[i].die, out.skills[i].mod)}`);
  };
  const t = change?.type;
  if (t === 'skills' || t === 'attribute') picks.forEach(raise);
  else if (t === 'trait') raise(change.name);
  else if (t === 'new_skill') { out.skills = [...(out.skills || []), { name: picks[0], attr: SKILLS[picks[0]] || 'smarts', die: 4, mod: 0 }]; lines.push(`New skill: ${picks[0]} d4`); }
  else if (t === 'edge') lines.push(`New Edge: ${change.name || picks[0]}`);
  else if (t === 'training') {
    out.gm = { ...(out.gm || {}), training: (+out.gm?.training || 0) + 1 };
    lines.push('+1 trained Level');
    const a = (out.power?.abilities || []).find(x => same(x.name, picks[0]));
    if (a) { const was = levelNum(a); a.level = String(was + 1); lines.push(`${a.name} Level ${was} → ${was + 1}`); }
    else lines.push('Saved to spend later');
  }
  return { sheet: out, lines };
}
