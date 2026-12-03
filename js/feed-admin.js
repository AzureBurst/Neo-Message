// =====================================================================
//  GM tools for the city feed: push a story or an ad, and set the day's
//  weather and city alert. Opened from the feed's GM bar and the Desk.
// =====================================================================

import { supa, esc, toast, $, $$, uploadFile, shrinkImage } from './supa.js';
import { storyNow } from './clock.js';
import { toolbarHtml, wireToolbar, plainText } from './richtext.js';
import { cardHtml, WEATHER, LOOKS, dayKey } from './feed.js';
import { cleanAddress, isAddress, isWebUrl, ADDRESS_RE } from './webpage.js';

const pad = n => String(n).padStart(2, '0');
const toInput = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const setupMsg = e => /city_feed|city_days|web_media|bucket/i.test(e?.message || '') ? 'Run sql/city-web.sql in Supabase first.' : (e?.message || 'Something went wrong.');

function modal(title, inner, { wide = true } = {}) {
  const root = document.createElement('div');
  root.innerHTML = `<div class="scrim"><div class="modal ${wide ? 'fa-modal' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-x title="Close">✕</button></div>
    ${inner}</div></div>`;
  document.body.appendChild(root);
  const close = () => root.remove();
  $$('[data-x]', root).forEach(b => b.addEventListener('click', close));
  return { root, close };
}

/* ------------------------------------------------------------------ */
/*  stories and ads                                                    */
/* ------------------------------------------------------------------ */

export async function openCardEditor({ card = null, kind = 'story', onDone } = {}) {
  const c = card ? structuredClone(card) : {
    kind, look: kind === 'ad' ? 'poster' : 'paper', source: '', title: '', blurb: '', image_url: '', link: '', cta: kind === 'ad' ? 'Learn more' : '',
    target_users: [], target_cats: [], publish_at: null, story_at: null, pinned: false, status: 'live',
  };
  const now = storyNow();
  let mode = c.status === 'draft' ? 'draft' : c.publish_at && new Date(c.publish_at) > now ? 'later' : 'now';
  let audience = (c.target_users.length || c.target_cats.length) ? 'some' : 'all';

  const [{ data: cats }, { data: people }, { data: npcs }, { data: pages }, { data: prev }] = await Promise.all([
    supa.from('account_categories').select('id, name, color, hidden, sort').order('sort'),
    supa.from('profiles').select('id, username, is_admin, category_id').order('username'),
    supa.from('npcs').select('id'),
    supa.from('web_pages').select('address, title, status').order('address'),
    supa.from('city_feed').select('source').limit(200),
  ]);
  const npcIds = new Set((npcs || []).map(n => n.id));
  const players = (people || []).filter(p => !p.is_admin && !npcIds.has(p.id));
  const groups = (cats || []).filter(g => !g.hidden);
  const sources = [...new Set((prev || []).map(r => r.source).filter(Boolean))];

  const { root, close } = modal(card ? 'Edit card' : kind === 'ad' ? 'Push an ad' : 'Push a story', `
    <div class="modal-body"><div class="fa-grid">
      <div class="fa-form">
        <div class="fa-row">
          <span class="fa-seg" id="faKind"><button data-v="story">Story</button><button data-v="ad">Ad</button></span>
          <label class="fa-row small" style="margin-left:auto"><input type="checkbox" id="faPin" ${c.pinned ? 'checked' : ''}> 📌 Pin to top</label>
        </div>
        <div class="field"><label id="faSrcL">Outlet</label><input type="text" id="faSrc" list="faSrcs" maxlength="80" value="${esc(c.source)}" placeholder="The Neo City Herald">
          <datalist id="faSrcs">${sources.map(s => `<option value="${esc(s)}">`).join('')}</datalist></div>
        <div class="field"><label>Headline</label><input type="text" id="faTitle" maxlength="200" value="${esc(c.title)}" placeholder="What happened?"></div>
        <div class="field"><label>Summary</label>${toolbarHtml(['bold', 'italic', 'blue', 'link'])}
          <textarea id="faBlurb" rows="3" maxlength="2000" placeholder="One or two lines. Shown on the card.">${esc(c.blurb)}</textarea></div>
        <div class="field"><label>Picture</label>
          <div class="fa-img-row"><input type="text" id="faImg" value="${esc(c.image_url || '')}" placeholder="https://… or upload">
            <button class="btn btn-sm btn-ghost" id="faUp" type="button">⬆ Upload</button></div></div>
        <div class="fa-row">
          <div class="field"><label>Opens</label><input type="text" id="faLink" list="faPages" value="${esc(c.link || '')}" placeholder="herald.neo/story or https://…">
            <datalist id="faPages">${(pages || []).map(p => `<option value="${esc(p.address)}">${esc(p.title)}${p.status === 'live' ? '' : ' (draft)'}</option>`).join('')}</datalist></div>
          <div class="field" id="faCtaF"><label>Button</label><input type="text" id="faCta" maxlength="40" value="${esc(c.cta)}" placeholder="Shop now"></div>
        </div>
        <div class="fa-row" style="align-items:center;gap:10px">
          <button class="btn btn-sm" id="faMake" type="button">＋ Make a page for this story</button>
          <span class="muted small" id="faMakeNote" style="flex:1">Tapping the card opens the page in the Browser. With no page, it shows the summary only.</span>
        </div>
        <div class="field"><label>Card look</label><div class="fa-looks" id="faLooks">${Object.entries(LOOKS).map(([k, l]) =>
          `<button class="fa-look" data-v="${k}"><i class="lk-${k}" style="background:${{ paper: '#EFE8D8', poster: '#E5512A', night: '#1E1C1A', screen: 'linear-gradient(#46E0C9,#1E9D8C)' }[k]}"></i>${l}</button>`).join('')}</div></div>

        <div class="field"><label>Who sees it</label>
          <span class="fa-seg" id="faAud"><button data-v="all">Everyone</button><button data-v="some">Chosen players / groups</button></span>
          <div id="faPick" style="margin-top:8px">
            <div class="fa-chips">${groups.map(g => `<button class="fa-chip ${c.target_cats.includes(g.id) ? 'is-on' : ''}" data-cat="${g.id}"><span class="dot" style="background:${esc(g.color)}"></span>${esc(g.name)}</button>`).join('')}</div>
            <div class="fa-chips" style="margin-top:6px">${players.map(p => `<button class="fa-chip ${c.target_users.includes(p.id) ? 'is-on' : ''}" data-user="${p.id}">${esc(p.username)}</button>`).join('')}</div>
          </div></div>

        <div class="field"><label>When</label>
          <span class="fa-seg" id="faWhen"><button data-v="now">Now</button><button data-v="later">At a story time</button><button data-v="draft">Save as draft</button></span>
          <div class="fa-row" style="margin-top:8px">
            <div class="field" id="faAtF"><label>Appears at (story time)</label><input type="datetime-local" id="faAt" class="mono" value="${toInput(new Date(c.publish_at || now))}"></div>
            <div class="field"><label>Time shown on the card</label><input type="datetime-local" id="faShown" class="mono" value="${toInput(new Date(c.story_at || c.publish_at || now))}"></div>
          </div></div>
        <label class="fa-row small"><input type="checkbox" id="faDiscord"> Also post it to the Discord channel</label>
      </div>
      <div class="fa-prev"><h5>Preview</h5><div id="faPrev"></div></div>
    </div></div>
    <div class="modal-foot">
      ${card ? '<button class="btn btn-ghost" id="faDel" style="margin-right:auto;color:#FF4D5E">Delete</button>' : ''}
      <button class="btn btn-ghost" data-x>Cancel</button>
      <button class="btn btn-primary" id="faSave">${card ? 'Save' : 'Push it'}</button>
    </div>`);

  const q = s => $(s, root);
  wireToolbar(q('.rt-bar'), q('#faBlurb'));

  const segs = () => {
    $$('#faKind button', root).forEach(b => b.classList.toggle('is-on', b.dataset.v === c.kind));
    $$('#faLooks button', root).forEach(b => b.classList.toggle('is-on', b.dataset.v === c.look));
    $$('#faAud button', root).forEach(b => b.classList.toggle('is-on', b.dataset.v === audience));
    $$('#faWhen button', root).forEach(b => b.classList.toggle('is-on', b.dataset.v === mode));
    q('#faPick').hidden = audience !== 'some';
    q('#faAtF').hidden = mode !== 'later';
    q('#faCtaF').hidden = c.kind !== 'ad';
    q('#faSrcL').textContent = c.kind === 'ad' ? 'Sponsor' : 'Outlet';
  };
  const read = () => {
    c.source = q('#faSrc').value.trim();
    c.title = q('#faTitle').value.trim();
    c.blurb = q('#faBlurb').value.trim();
    c.image_url = q('#faImg').value.trim();
    c.link = q('#faLink').value.trim();
    c.cta = q('#faCta').value.trim();
    c.pinned = q('#faPin').checked;
  };
  const preview = () => { read(); q('#faPrev').innerHTML = cardHtml({ ...c, story_at: new Date(q('#faShown').value || now).toISOString() }, { preview: true }); };
  segs(); preview();
  root.addEventListener('input', preview);
  root.addEventListener('change', preview);

  q('#faKind').addEventListener('click', e => { const v = e.target.closest('[data-v]')?.dataset.v; if (!v) return;
    c.kind = v; if (v === 'ad' && !q('#faCta').value) q('#faCta').value = 'Learn more'; segs(); preview(); });
  q('#faLooks').addEventListener('click', e => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { c.look = v; segs(); preview(); } });
  q('#faAud').addEventListener('click', e => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { audience = v; segs(); } });
  q('#faWhen').addEventListener('click', e => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { mode = v; segs(); } });
  q('#faPick').addEventListener('click', e => {
    const b = e.target.closest('.fa-chip'); if (!b) return;
    b.classList.toggle('is-on');
  });
  q('#faUp').addEventListener('click', () => {
    const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*';
    f.onchange = async () => {
      if (!f.files[0]) return;
      const me = (await supa.auth.getUser()).data.user;
      try {
        toast('Uploading…', 'info');
        q('#faImg').value = await uploadFile('web_media', me.id, await shrinkImage(f.files[0], 1600, .86));
        preview();
      } catch (err) { toast(setupMsg(err), 'error'); }
    };
    f.click();
  });

  /* Makes a draft news page from this card and points the card at it. */
  q('#faMake').addEventListener('click', async (e) => {
    read();
    if (!c.title) return toast('Give it a headline first.', 'error');
    const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    const host = (slug(c.source).replace(/-/g, '') || 'news') + '.neo';
    const addr = cleanAddress(prompt('Address for the story page:', `${host}/${slug(c.title) || 'story'}`) || '');
    if (!addr) return;
    if (!ADDRESS_RE.test(addr)) return toast('Use an address with a dot, like herald.neo/story.', 'error');
    if ((pages || []).some(p => p.address === addr)) return toast('There is already a page at that address. Type it in Opens instead.', 'error');

    const { default: TEMPLATES } = await import('./webtemplates.js');
    const doc = TEMPLATES.news.make();
    for (const el of doc.els) {
      if (el.t === 'text' && el.y === 12 && c.source) el.text = c.source;
      else if (el.t === 'text' && el.y === 134) el.text = c.title;
      else if (el.t === 'text' && el.y === 268) el.text = plainText(c.blurb) || el.text;
      else if (el.t === 'image' && c.image_url) el.src = c.image_url;
    }
    e.currentTarget.disabled = true;
    const { error } = await supa.from('web_pages').insert({ address: addr, title: c.title, doc, status: 'draft', listed: true });
    e.currentTarget.disabled = false;
    if (error) return toast(/web_pages/.test(error.message) ? 'Run sql/city-web.sql in Supabase first.' : error.message, 'error');
    pages?.push({ address: addr, title: c.title, status: 'draft' });
    q('#faLink').value = addr;
    q('#faMakeNote').innerHTML = `Made <b>${esc(addr)}</b> as a draft. <a href="webedit.html?page=${encodeURIComponent(addr)}" target="_blank" rel="noopener">Write the story</a>, switch it to Live, then save this card.`;
    preview();
  });

  q('#faDel')?.addEventListener('click', async () => {
    if (!confirm('Delete this card for everyone?')) return;
    const { error } = await supa.from('city_feed').delete().eq('id', card.id);
    if (error) return toast(setupMsg(error), 'error');
    close(); toast('Card deleted.', 'ok'); onDone?.();
  });

  q('#faSave').addEventListener('click', async e => {
    read();
    if (!c.title) return toast('Give it a headline.', 'error');
    if (c.link && !isWebUrl(c.link) && !isAddress(c.link) && !/^[a-z]+\.html/i.test(c.link))
      return toast('“Opens” should be a page address (like herald.neo/story) or an https:// link.', 'error');
    if (c.link && isAddress(c.link) && !/^[a-z]+\.html/i.test(c.link)) {
      const page = (pages || []).find(p => p.address === cleanAddress(c.link));
      if (!page && !confirm(`There is no page at ${cleanAddress(c.link)} yet, so tapping this card will say it can't be found. Save anyway?`)) return;
      if (page && page.status !== 'live' && !confirm('That page is still a draft, so players can’t open it from this card yet. Save anyway?')) return;
    }
    const at = new Date(q('#faAt').value), shown = new Date(q('#faShown').value);
    if (mode === 'later' && isNaN(at)) return toast('Pick when it should appear.', 'error');
    const users = $$('[data-user].is-on', root).map(b => b.dataset.user);
    const catsOn = $$('[data-cat].is-on', root).map(b => b.dataset.cat);
    if (audience === 'some' && !users.length && !catsOn.length) return toast('Pick at least one player or group, or choose Everyone.', 'error');
    const row = {
      kind: c.kind, look: c.look, source: c.source, title: c.title, blurb: c.blurb,
      image_url: c.image_url || null,
      link: c.link ? (isWebUrl(c.link) || /^[a-z]+\.html/i.test(c.link) ? c.link : cleanAddress(c.link)) : null,
      cta: c.kind === 'ad' ? c.cta : '',
      target_users: audience === 'some' ? users : [], target_cats: audience === 'some' ? catsOn : [],
      publish_at: mode === 'later' ? at.toISOString() : null,
      story_at: (!isNaN(shown) ? shown : mode === 'later' ? at : storyNow()).toISOString(),
      pinned: c.pinned, status: mode === 'draft' ? 'draft' : 'live',
    };
    e.currentTarget.disabled = true;
    const { error } = card
      ? await supa.from('city_feed').update(row).eq('id', card.id)
      : await supa.from('city_feed').insert(row);
    if (error) { e.currentTarget.disabled = false; return toast(setupMsg(error), 'error'); }
    if (q('#faDiscord').checked && mode !== 'draft') {
      const { postToDiscord, siteLink } = await import('./discord-post.js');
      const link = !row.link ? siteLink('home.html#feed') : isWebUrl(row.link) ? row.link
        : siteLink(/\.html/.test(row.link) ? row.link : `browser.html?u=${encodeURIComponent(row.link)}`);
      const img = row.image_url ? new URL(row.image_url, location.href).href : '';
      postToDiscord({ kind: 'announce', title: `${row.kind === 'ad' ? '📣 ' : '📰 '}${row.title}`,
        note: [row.source, plainText(row.blurb)].filter(Boolean).join(' — '), image: /^https:/.test(img) ? img : '', link });
    }
    close();
    toast(mode === 'draft' ? 'Saved as a draft.' : mode === 'later' ? 'Scheduled. It appears when the story clock gets there.' : card ? 'Saved.' : 'Pushed to the feed.', 'ok');
    onDone?.();
  });
}

/* ------------------------------------------------------------------ */
/*  weather and alerts                                                 */
/* ------------------------------------------------------------------ */

export async function openDayEditor({ onDone } = {}) {
  let d = dayKey(storyNow());
  const { data: set } = await supa.from('app_settings').select('value').eq('key', 'city_feed').maybeSingle();
  const { root, close } = modal('Weather & city alert', `
    <div class="modal-body fa-form">
      <div class="fa-row">
        <div class="field"><label>Story date</label><input type="date" id="dyDay" class="mono" value="${d}"></div>
        <div class="field"><label>City name</label><input type="text" id="dyCity" maxlength="40" value="${esc(set?.value?.city || 'Neo City')}"></div>
      </div>
      <div class="field"><label>Weather</label><div class="fa-wx" id="dyWx">${Object.entries(WEATHER).map(([k, [ic, l]]) =>
        `<button type="button" data-v="${k}"><i>${ic}</i>${l}</button>`).join('')}</div></div>
      <div class="fa-row">
        <div class="field"><label>Now °</label><input type="number" id="dyTemp"></div>
        <div class="field"><label>High °</label><input type="number" id="dyHi"></div>
        <div class="field"><label>Low °</label><input type="number" id="dyLo"></div>
        <div class="field"><label>Rain %</label><input type="number" id="dyRain" min="0" max="100"></div>
        <div class="field"><label>Iso index</label><input type="number" id="dyIso" min="0" max="999" title="Like an air-quality number: 0–50 calm, 100+ unsafe, 200+ storm"></div>
      </div>
      <div class="fa-row">
        <div class="field"><label>Sunrise</label><input type="text" id="dyRise" placeholder="7:07 AM"></div>
        <div class="field"><label>Sunset</label><input type="text" id="dySet" placeholder="6:48 PM"></div>
        <div class="field" style="flex:2"><label>Forecast line</label><input type="text" id="dyFc" maxlength="200" placeholder="Showers clearing by evening."></div>
      </div>
      <div class="field"><label>City alert</label>
        <span class="fa-seg" id="dyLv"><button data-v="">None</button><button data-v="info">Notice</button><button data-v="warn">Watch</button><button data-v="danger">Danger</button></span></div>
      <div id="dyAlert" class="fa-form">
        <div class="field"><label>Alert title</label><input type="text" id="dyAT" maxlength="120" placeholder="Iso-Storm watch"></div>
        <div class="field"><label>Details</label><textarea id="dyAB" rows="2" maxlength="600" placeholder="Stay clear of Pier 9 after dark."></textarea></div>
      </div>
      <p class="muted small" id="dyNote"></p>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" id="dyCopy" style="margin-right:auto">Copy the day before</button>
      <button class="btn btn-ghost" data-x>Cancel</button>
      <button class="btn btn-primary" id="dySave">Save</button>
    </div>`, { wide: false });
  const q = s => $(s, root);
  let wx = 'cloudy', lv = '';
  const segs = () => {
    $$('#dyWx button', root).forEach(b => b.classList.toggle('is-on', b.dataset.v === wx));
    $$('#dyLv button', root).forEach(b => b.classList.toggle('is-on', b.dataset.v === lv));
    q('#dyAlert').hidden = !lv;
  };
  const fill = (r, note) => {
    wx = r?.weather || 'cloudy'; lv = r?.alert_level || '';
    q('#dyTemp').value = r?.temp ?? ''; q('#dyHi').value = r?.hi ?? ''; q('#dyLo').value = r?.lo ?? '';
    q('#dyRain').value = r?.rain ?? ''; q('#dyIso').value = r?.iso ?? '';
    q('#dyRise').value = r?.sunrise || ''; q('#dySet').value = r?.sunset || ''; q('#dyFc').value = r?.forecast || '';
    q('#dyAT').value = r?.alert_title || ''; q('#dyAB').value = r?.alert_body || '';
    q('#dyNote').textContent = note; segs();
  };
  const loadDay = async () => {
    d = q('#dyDay').value;
    const { data, error } = await supa.from('city_days').select('*').eq('day', d).maybeSingle();
    if (error) return toast(setupMsg(error), 'error');
    fill(data, data ? 'Editing this day.' : 'Nothing set for this day yet. Players see the latest day before it until you save.');
  };
  q('#dyDay').addEventListener('change', loadDay);
  q('#dyWx').addEventListener('click', e => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { wx = v; segs(); } });
  q('#dyLv').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { lv = b.dataset.v; segs(); } });
  q('#dyCopy').addEventListener('click', async () => {
    const { data } = await supa.from('city_days').select('*').lt('day', q('#dyDay').value).order('day', { ascending: false }).limit(1);
    if (!data?.[0]) return toast('No earlier day to copy.', 'info');
    fill(data[0], `Copied from ${data[0].day}. Save to keep it.`);
  });
  const n = s => { const v = q(s).value; return v === '' ? null : Math.round(+v); };
  q('#dySave').addEventListener('click', async () => {
    const row = { day: q('#dyDay').value, weather: wx, temp: n('#dyTemp'), hi: n('#dyHi'), lo: n('#dyLo'),
      rain: n('#dyRain'), iso: n('#dyIso'), sunrise: q('#dyRise').value.trim() || null, sunset: q('#dySet').value.trim() || null,
      forecast: q('#dyFc').value.trim(), alert_level: lv, alert_title: lv ? q('#dyAT').value.trim() : '',
      alert_body: lv ? q('#dyAB').value.trim() : '', updated_at: new Date().toISOString() };
    if (!row.day) return toast('Pick a date.', 'error');
    if (row.rain != null && (row.rain < 0 || row.rain > 100)) return toast('Rain is a percentage (0–100).', 'error');
    const { error } = await supa.from('city_days').upsert(row, { onConflict: 'day' });
    if (error) return toast(setupMsg(error), 'error');
    const city = q('#dyCity').value.trim() || 'Neo City';
    await supa.from('app_settings').upsert({ key: 'city_feed', value: { city }, updated_at: new Date().toISOString() });
    close(); toast('Weather saved.', 'ok'); onDone?.();
  });
  loadDay();
}
