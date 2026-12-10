// =====================================================================
//  FLIGHT PORTAL — sign-ups (sql/flight-signups.sql)
//
//  The GM lists dates and times for an event and players pick one.
//  Times show in the player's own time zone, never the story clock or
//  the story time zone. The GM types times in the story time zone
//  (the zone the rest of the site uses) and sees who took each one.
// =====================================================================

import { supa, esc, toast, $, $$ } from './supa.js';
import { LOCAL_TZ, STORY_TZ } from './tz.js';

const fmtDay  = iso => new Date(iso).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', timeZone: LOCAL_TZ });
const fmtTime = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short', timeZone: LOCAL_TZ });
const zoneName = z => z.replace(/_/g, ' ');
const pad = n => String(n).padStart(2, '0');
const inputOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export async function viewSignups({ main, me, sheet, refresh, focus = null }) {
  const [ev, sl, cnt, mine, ppl] = await Promise.all([
    supa.from('flight_events').select('*').order('created_at', { ascending: false }),
    supa.from('flight_slots').select('*').order('starts_at'),
    supa.rpc('flight_slot_counts'),
    supa.from('flight_slot_picks').select('*'),
    me.is_admin ? supa.from('profiles').select('id, username') : Promise.resolve({ data: [] })
  ]);
  if (ev.error) throw new Error(/does not exist/i.test(ev.error.message)
    ? 'Run sql/flight-signups.sql in Supabase to turn on sign-ups.' : ev.error.message);

  const taken = new Map((cnt.data || []).map(r => [r.slot_id, r.taken]));
  const picks = mine.data || [];
  const myPick = new Map(picks.filter(p => p.user_id === me.id).map(p => [p.event_id, p.slot_id]));
  const names = new Map((ppl.data || []).map(p => [p.id, p.username]));
  const slots = sl.data || [];
  const now = Date.now();

  const eventHtml = e => {
    const list = slots.filter(s => s.event_id === e.id);
    const chosen = myPick.get(e.id);
    return `
      <section class="fl-section" data-event="${esc(e.id)}">
        <div class="fl-section-head"><h3>${esc(e.title)}</h3>
          <span>
            <button class="btn btn-ghost btn-sm" data-share="${esc(e.id)}">Copy link</button>
            ${me.is_admin ? `
            <button class="btn btn-ghost btn-sm" data-editevent="${esc(e.id)}">Edit</button>
            <button class="btn btn-ghost btn-sm" data-addtime="${esc(e.id)}">＋ Add times</button>
            <button class="btn btn-ghost btn-sm" data-delevent="${esc(e.id)}">Delete</button>` : ''}</span>
        </div>
        ${e.details ? `<p class="muted">${esc(e.details)}</p>` : ''}
        ${list.length ? list.map(s => {
          const n = taken.get(s.id) || 0, full = n >= s.capacity, past = new Date(s.starts_at) < now;
          const mineHere = chosen === s.id;
          const who = me.is_admin ? picks.filter(p => p.slot_id === s.id).map(p => names.get(p.user_id) || 'Unknown').join(', ') : '';
          return `
            <div class="fl-admin-row ${mineHere ? 'is-on' : ''}">
              <span class="fl-admin-row-main"><strong>${esc(fmtDay(s.starts_at))}</strong>
                <span class="muted">${esc(fmtTime(s.starts_at))}${s.capacity > 1 ? ` · ${n}/${s.capacity} taken` : ''}${who ? ` · ${esc(who)}` : ''}</span></span>
              ${me.is_admin
                ? `<span><button class="btn btn-ghost btn-sm" data-editslot="${esc(s.id)}">Edit</button>
                   <button class="btn btn-ghost btn-sm" data-delslot="${esc(s.id)}">Remove</button></span>`
                : mineHere ? `<button class="btn btn-ghost btn-sm" data-unpick="${esc(s.id)}">Picked · Cancel</button>`
                : past ? '<span class="muted">Passed</span>'
                : full ? '<span class="muted">Taken</span>'
                : `<button class="btn btn-primary btn-sm" data-pick="${esc(s.id)}">${chosen ? 'Switch to this' : 'Pick'}</button>`}
            </div>`;
        }).join('') : '<div class="fl-empty">No times listed yet.</div>'}
      </section>`;
  };

  main.innerHTML = `
    <div class="fl-admin">
      <p class="muted small">Times are shown in your time zone: ${esc(zoneName(LOCAL_TZ))}.</p>
      ${me.is_admin ? '<div class="fl-actions"><button class="btn btn-primary" id="suNew">＋ New sign-up</button></div>' : ''}
      ${(ev.data || []).map(eventHtml).join('') || '<div class="ig-empty">Nothing to sign up for right now.</div>'}
    </div>`;

  const link = id => `${location.origin}${location.pathname}?signups${id ? '=' + id : ''}`;
  $$('[data-share]', main).forEach(b => b.addEventListener('click', async () => {
    const url = link(b.dataset.share);
    try { await navigator.clipboard.writeText(url); toast('Link copied.', 'ok'); }
    catch { window.prompt('Copy this link:', url); }
  }));
  if (focus) {
    const el = main.querySelector(`[data-event="${CSS.escape(focus)}"]`);
    if (el) { el.scrollIntoView({ block: 'start' }); el.style.outline = '2px solid #CFF23A'; el.style.outlineOffset = '4px'; }
  }

  const act = async (fn, okMsg) => {
    const { error } = await fn();
    if (error) return toast(error.message, 'error');
    if (okMsg) toast(okMsg, 'ok');
    refresh();
  };
  $$('[data-pick]', main).forEach(b => b.addEventListener('click', () =>
    act(() => supa.rpc('flight_pick_slot', { p_slot: b.dataset.pick }), 'Time picked.')));
  $$('[data-unpick]', main).forEach(b => b.addEventListener('click', () =>
    act(() => supa.rpc('flight_unpick_slot', { p_slot: b.dataset.unpick }), 'Cancelled.')));
  if (!me.is_admin) return;
  $$('[data-delslot]', main).forEach(b => b.addEventListener('click', () => {
    if (confirm('Remove this time? Anyone who picked it loses their pick.'))
      act(() => supa.from('flight_slots').delete().eq('id', b.dataset.delslot));
  }));
  $$('[data-delevent]', main).forEach(b => b.addEventListener('click', () => {
    if (confirm('Delete this sign-up and all of its times?'))
      act(() => supa.from('flight_events').delete().eq('id', b.dataset.delevent));
  }));
  $('#suNew').addEventListener('click', () => openEditor({ sheet, refresh }));
  $$('[data-editslot]', main).forEach(b => b.addEventListener('click', () =>
    openSlotEditor({ sheet, refresh, slot: slots.find(x => x.id === b.dataset.editslot) })));
  $$('[data-editevent]', main).forEach(b => b.addEventListener('click', () =>
    openEventEditor({ sheet, refresh, event: (ev.data || []).find(x => x.id === b.dataset.editevent) })));
  $$('[data-addtime]', main).forEach(b => b.addEventListener('click', () =>
    openEditor({ sheet, refresh, eventId: b.dataset.addtime })));
}

/* GM: new sign-up, or more times for an existing one. */
function openEditor({ sheet, refresh, eventId = null }) {
  const row = () => `
    <div class="su-row" style="display:flex;gap:8px;margin-bottom:8px">
      <input type="datetime-local" class="su-at" style="flex:1">
      <input type="number" class="su-cap" min="1" value="1" style="width:80px" title="How many players can take this time">
    </div>`;
  const { root, close } = sheet({
    title: eventId ? 'Add times' : 'New sign-up', wide: true,
    body: `
      ${eventId ? '' : `
        <div class="field"><label for="suTitle">What is it?</label><input type="text" id="suTitle" maxlength="120"></div>
        <div class="field"><label for="suDetails">Details (optional)</label><textarea id="suDetails" rows="3"></textarea></div>`}
      <p class="muted small">Times you type are in ${esc(zoneName(STORY_TZ))}. Players see their own time zone.
        The number is how many players can take that time.</p>
      <div id="suRows">${row()}${row()}${row()}</div>
      <button type="button" class="btn btn-ghost btn-sm" id="suMore">＋ Another time</button>`,
    footer: '<button class="btn btn-primary" id="suSave">Save</button>'
  });
  $('#suMore', root).addEventListener('click', () => $('#suRows', root).insertAdjacentHTML('beforeend', row()));
  $('#suSave', root).addEventListener('click', async (e) => {
    const times = $$('.su-row', root).map(r => ({ at: $('.su-at', r).value, cap: Math.max(1, parseInt($('.su-cap', r).value, 10) || 1) }))
      .filter(t => t.at);
    if (!times.length) return toast('Add at least one date and time.', 'error');
    let id = eventId;
    e.target.disabled = true;
    if (!id) {
      const title = $('#suTitle', root).value.trim();
      if (!title) { e.target.disabled = false; return toast('Give it a name.', 'error'); }
      const { data, error } = await supa.from('flight_events')
        .insert({ title, details: $('#suDetails', root).value.trim() || null }).select('id').single();
      if (error) { e.target.disabled = false; return toast(error.message, 'error'); }
      id = data.id;
    }
    const { error } = await supa.from('flight_slots').insert(
      times.map(t => ({ event_id: id, starts_at: new Date(t.at).toISOString(), capacity: t.cap })));
    if (error) { e.target.disabled = false; return toast(error.message, 'error'); }
    close(); refresh();
  });
}

/* GM: change one time or its limit. Players who picked it keep their pick. */
function openSlotEditor({ sheet, refresh, slot }) {
  const { root, close } = sheet({
    title: 'Edit time',
    body: `
      <p class="muted small">In ${esc(zoneName(STORY_TZ))}. Players who already picked this time keep it and see the new time.</p>
      <div class="field"><label for="seAt">Date and time</label>
        <input type="datetime-local" id="seAt" value="${inputOf(new Date(slot.starts_at))}"></div>
      <div class="field"><label for="seCap">How many players can take it</label>
        <input type="number" id="seCap" min="1" value="${slot.capacity}"></div>`,
    footer: '<button class="btn btn-primary" id="seSave">Save</button>'
  });
  $('#seSave', root).addEventListener('click', async (e) => {
    const at = $('#seAt', root).value;
    if (!at) return toast('Pick a date and time.', 'error');
    e.target.disabled = true;
    const { error } = await supa.from('flight_slots').update({
      starts_at: new Date(at).toISOString(),
      capacity: Math.max(1, parseInt($('#seCap', root).value, 10) || 1)
    }).eq('id', slot.id);
    if (error) { e.target.disabled = false; return toast(error.message, 'error'); }
    close(); toast('Saved.', 'ok'); refresh();
  });
}

/* GM: change a sign-up's name or details. */
function openEventEditor({ sheet, refresh, event }) {
  const { root, close } = sheet({
    title: 'Edit sign-up',
    body: `
      <div class="field"><label for="eeTitle">What is it?</label>
        <input type="text" id="eeTitle" maxlength="120" value="${esc(event.title)}"></div>
      <div class="field"><label for="eeDetails">Details (optional)</label>
        <textarea id="eeDetails" rows="3">${esc(event.details || '')}</textarea></div>`,
    footer: '<button class="btn btn-primary" id="eeSave">Save</button>'
  });
  $('#eeSave', root).addEventListener('click', async (e) => {
    const title = $('#eeTitle', root).value.trim();
    if (!title) return toast('Give it a name.', 'error');
    e.target.disabled = true;
    const { error } = await supa.from('flight_events')
      .update({ title, details: $('#eeDetails', root).value.trim() || null }).eq('id', event.id);
    if (error) { e.target.disabled = false; return toast(error.message, 'error'); }
    close(); toast('Saved.', 'ok'); refresh();
  });
}
