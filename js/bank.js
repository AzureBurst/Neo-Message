// =====================================================================
//  BANK OF RYTON — Minecraft money (MEconomy) inside the phone
//
//  Players see their balance and history and can send money. The GM
//  links Minecraft servers, ties characters to accounts, edits history
//  and adds or removes money. The server applies changes when it is
//  online and the player is in game. See sql/bank.sql.
// =====================================================================

import {
  supa, requireProfile, ungate, mountCarrier, setClockSource, startPresence,
  esc, toast, icStamp, icAt, $, $$
} from './supa.js';
import { loadClock, storyNow } from './clock.js';
import { mountShade } from './shade.js';
import { playSound } from './sfx.js';

const me = await requireProfile();
if (!me) throw new Error('redirecting');

await loadClock();
setClockSource(storyNow);
ungate();
mountCarrier($('#carrier'));
startPresence();
mountShade();
try { sessionStorage.setItem('neo.deep', '1'); sessionStorage.setItem('neo.lastApp', 'bank'); } catch {}

const main = $('#bkMain');
const params = new URLSearchParams(location.search);
let view = { name: 'mine', accountId: params.get('account') };
let db = { servers: [], accounts: [], people: new Map() };

if (me.is_admin) $('#bkTabs').hidden = false;

// Opening the bank clears its notifications.
supa.from('notifications').update({ read_at: new Date().toISOString() })
  .eq('app', 'bank').eq('user_id', me.id).is('read_at', null).then(() => {}, () => {});

/* ------------------------------------------------------------------ */
/*  helpers                                                           */
/* ------------------------------------------------------------------ */

const money = n => (Number(n) < 0 ? '−$' : '$')
  + Math.abs(Number(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = n => (Number(n) > 0 ? '+' : '') + money(n);
const dayLabel = d => d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const toInput = d => {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const ago = iso => {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - new Date(iso)) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
// A server that synced in the last couple of minutes is running.
const isUp = s => s?.linked && s.last_sync_at && Date.now() - new Date(s.last_sync_at) < 120000;
const serverOf = a => db.servers.find(s => s.id === a.server_id);
const ownerName = a => db.people.get(a.profile_id)?.username;

function check({ data, error }) {
  if (error) {
    if (/does not exist|schema cache/i.test(error.message)) {
      throw new Error('The bank is not set up yet. Run sql/bank.sql in Supabase.');
    }
    throw new Error(error.message);
  }
  return data;
}

async function loadBase() {
  const [servers, accounts, people] = await Promise.all([
    supa.from('bank_servers').select('*').order('created_at'),
    supa.from('bank_accounts').select('*').order('mc_name'),
    me.is_admin ? supa.from('profiles').select('id, username').order('username') : { data: [me] }
  ]);
  db = {
    servers: check(servers) || [],
    accounts: check(accounts) || [],
    people: new Map((people.data || []).map(p => [p.id, p]))
  };
}

/* A pop-up sheet. `submit` runs on the form; returning false keeps it open. */
function sheet({ title, body, action, danger, submit }) {
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="scrim">
      <form class="modal" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>${esc(title)}</h3>
          <button type="button" class="icon-btn" data-close>✕</button></div>
        <div class="modal-body"><div class="bk-err"></div>${body}</div>
        ${action ? `<div class="modal-foot">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button>
          <button class="btn ${danger ? 'btn-danger' : ''}">${esc(action)}</button></div>` : ''}
      </form>
    </div>`;
  const form = $('form', root);
  const close = () => { root.innerHTML = ''; };
  $$('[data-close]', root).forEach(b => b.addEventListener('click', close));
  $('.scrim', root).addEventListener('click', e => { if (e.target.classList.contains('scrim')) close(); });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('.modal-foot .btn:last-child', root);
    if (!submit || btn.disabled) return;
    btn.disabled = true;
    try {
      if (await submit(form) !== false) { close(); await render(); }
    } catch (err) {
      $('.bk-err', root).innerHTML = `<div class="notice notice-error">${esc(err.message)}</div>`;
    }
    btn.disabled = false;
  });
  return { root, form, close };
}

const ask = (title, text, action, run) =>
  sheet({ title, body: `<p>${esc(text)}</p>`, action, danger: true, submit: run });

async function rpc(name, args) { return check(await supa.rpc(name, args)); }

function showCode(title, command, note) {
  const { root } = sheet({
    title,
    body: `<p>${esc(note)}</p>
      <div class="bk-code"><code>${esc(command)}</code>
        <button type="button" class="btn btn-sm" data-copy>Copy</button></div>
      <p class="muted">The code works once and runs out in 15 minutes.</p>`
  });
  $('[data-copy]', root).addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(command); toast('Copied', 'ok'); }
    catch { toast('Select the command and copy it', 'info'); }
  });
}

/* ------------------------------------------------------------------ */
/*  an account: balance, pending money, history                       */
/* ------------------------------------------------------------------ */

async function accountData(a) {
  const [entries, orders, transfers, names] = await Promise.all([
    supa.from('bank_entries').select('*').eq('account_id', a.id)
      .order('story_at', { ascending: false }).order('created_at', { ascending: false }).limit(300),
    supa.from('bank_orders').select('*').eq('account_id', a.id).eq('status', 'waiting'),
    supa.from('bank_transfers').select('*').eq('from_account', a.id)
      .in('status', ['pending', 'sent', 'failed']).order('created_at', { ascending: false }).limit(20),
    supa.rpc('bank_transfer_names')
  ]);
  return {
    entries: check(entries) || [],
    orders: check(orders) || [],
    transfers: check(transfers) || [],
    toName: new Map((names.data || []).map(n => [n.transfer_id, n.to_name]))
  };
}

function cardHtml(a, held) {
  const s = serverOf(a);
  const state = !s?.linked ? 'Disconnected' : isUp(s) ? 'Server online' : `Last synced ${ago(s.last_sync_at)}`;
  return `
    <section class="bk-card">
      <div class="bk-card-top">
        <span>${esc(s?.name || 'Server')}</span>
        <span class="bk-state ${isUp(s) ? 'is-up' : ''}">${esc(state)}</span>
      </div>
      <div class="bk-balance">${money(a.balance)}</div>
      ${held > 0 ? `<div class="bk-avail">${money(a.balance - held)} available, ${money(held)} on its way out</div>` : ''}
      <div class="bk-holder">
        <span>${esc(ownerName(a) || 'Not linked')}</span>
        <span>${esc(a.mc_name)}</span>
      </div>
    </section>`;
}

function pendingHtml(d, { gm }) {
  const rows = [];
  for (const t of d.transfers) {
    const name = d.toName.get(t.id) || 'someone';
    const taken = d.orders.some(o => o.transfer_id === t.id && o.delivered_at);
    const what = t.status === 'failed' ? (t.note || 'Failed')
      : t.status === 'sent' ? 'Taken from the account. Arrives when they are next in game.'
      : taken ? 'The server is processing it.'
      : 'Leaves when this character is next in game.';
    // old failures drop off after a day
    if (t.status === 'failed' && Date.now() - new Date(t.finished_at) > 86400000) continue;
    rows.push(`
      <div class="bk-row ${t.status === 'failed' ? 'is-failed' : ''}">
        <div class="bk-row-main">
          <b>${t.status === 'failed' ? 'Failed: ' : ''}To ${esc(name)}</b>
          <span>${esc(what)}</span>
        </div>
        <div class="bk-row-side">
          <b>${money(t.amount)}</b>
          ${t.status === 'pending' && !taken ? `<button class="bk-link" data-cancel="${esc(t.id)}">Cancel</button>` : ''}
        </div>
      </div>`);
  }
  if (gm) {
    for (const o of d.orders.filter(o => !o.transfer_id)) {
      rows.push(`
        <div class="bk-row">
          <div class="bk-row-main">
            <b>${o.amount > 0 ? 'Adding money' : 'Removing money'}</b>
            <span>${esc(o.memo || '')} ${o.delivered_at ? 'The server is processing it.' : 'Applies when they are next in game.'}</span>
          </div>
          <div class="bk-row-side">
            <b>${signed(o.amount)}</b>
            ${o.delivered_at ? '' : `<button class="bk-link" data-cancel-adjust="${esc(o.id)}">Cancel</button>`}
          </div>
        </div>`);
    }
  }
  return rows.length ? `<h2 class="bk-h">Pending</h2><div class="bk-list">${rows.join('')}</div>` : '';
}

function historyHtml(entries, { gm }) {
  if (!entries.length) return '<div class="bk-empty">No payments yet.</div>';
  let day = '', out = '';
  for (const e of entries) {
    const label = dayLabel(new Date(icAt(e)));
    if (label !== day) {
      out += `${day ? '</div>' : ''}<div class="bk-day">${esc(label)}</div><div class="bk-list">`;
      day = label;
    }
    out += `
      <${gm ? 'button type="button"' : 'div'} class="bk-row" ${gm ? `data-entry="${esc(e.id)}"` : ''}>
        <div class="bk-row-main">
          <b>${esc(e.title)}</b>
          <span>${icStamp(e)}${e.memo ? ` · ${esc(e.memo)}` : ''}</span>
        </div>
        <div class="bk-row-side">
          <b class="${e.amount > 0 ? 'is-in' : 'is-out'}">${signed(e.amount)}</b>
          ${e.balance_after != null ? `<span>${money(e.balance_after)}</span>` : ''}
        </div>
      </${gm ? 'button' : 'div'}>`;
  }
  return out + '</div>';
}

function wirePending(root) {
  $$('[data-cancel]', root).forEach(b => b.addEventListener('click', () =>
    ask('Cancel transfer', 'The money stays in the account.', 'Cancel transfer',
      () => rpc('bank_cancel', { p_transfer: b.dataset.cancel }))));
  $$('[data-cancel-adjust]', root).forEach(b => b.addEventListener('click', () =>
    ask('Cancel change', 'The balance will not be changed.', 'Cancel change',
      () => rpc('bank_cancel_adjust', { p_order: b.dataset.cancelAdjust }))));
}

/* ------------------------------------------------------------------ */
/*  my account                                                        */
/* ------------------------------------------------------------------ */

async function viewMine() {
  const mine = db.accounts.filter(a => a.profile_id === me.id);
  if (!mine.length) {
    return {
      html: `
        <div class="bk-empty bk-welcome">
          <img src="assets/apps/bank.png" alt="">
          <h2>No account yet</h2>
          <p>Get a link code, then type it in game on the server. The GM can also link your character for you.</p>
          <button class="btn" id="bkLink">Get a link code</button>
        </div>`,
      wire: wireLink
    };
  }
  const a = mine.find(x => x.id === view.accountId) || mine[0];
  view.accountId = a.id;
  const d = await accountData(a);
  const held = d.orders.reduce((n, o) => n + Math.max(0, -o.amount), 0);
  return {
    html: `
      ${mine.length > 1 ? `<div class="bk-switch">${mine.map(x => `
        <button class="bk-pill ${x.id === a.id ? 'is-on' : ''}" data-switch="${esc(x.id)}">${esc(serverOf(x)?.name || x.mc_name)}</button>`).join('')}</div>` : ''}
      ${cardHtml(a, held)}
      <div class="bk-actions">
        <button class="btn" id="bkSend" ${serverOf(a)?.linked ? '' : 'disabled'}>Send money</button>
        <button class="btn btn-ghost" id="bkLink">Link a character</button>
      </div>
      ${pendingHtml(d, { gm: false })}
      <h2 class="bk-h">History</h2>
      ${historyHtml(d.entries, { gm: false })}`,
    wire(root) {
      wireLink(root);
      wirePending(root);
      $$('[data-switch]', root).forEach(b => b.addEventListener('click', () => {
        view.accountId = b.dataset.switch; render();
      }));
      $('#bkSend', root).addEventListener('click', () => openSend(a, a.balance - held));
    }
  };
}

function wireLink(root) {
  $('#bkLink', root)?.addEventListener('click', async () => {
    try {
      const code = await rpc('bank_make_code', { p_kind: 'player' });
      showCode('Link a character', `/ryton link ${code}`,
        'Join the server and type this in chat.');
    } catch (err) { toast(err.message, 'error'); }
  });
}

async function openSend(a, available) {
  let payees;
  try { payees = await rpc('bank_payees', { p_from: a.id }); }
  catch (err) { toast(err.message, 'error'); return; }
  if (!payees.length) { toast('Nobody else on this server has an account yet.', 'info'); return; }
  sheet({
    title: 'Send money',
    body: `
      <div class="field"><label for="bkTo">To</label>
        <select id="bkTo" required>
          <option value="">Choose someone</option>
          ${payees.map(p => `<option value="${esc(p.account_id)}">${esc(p.username)}</option>`).join('')}
        </select></div>
      <div class="field"><label for="bkAmount">Amount (${money(available)} available)</label>
        <input id="bkAmount" type="number" min="0.01" step="0.01" inputmode="decimal" required></div>
      <div class="field"><label for="bkMemo">Note</label>
        <input id="bkMemo" type="text" maxlength="140" placeholder="Optional"></div>`,
    action: 'Send',
    async submit(f) {
      await rpc('bank_transfer', {
        p_from: a.id, p_to: $('#bkTo', f).value,
        p_amount: Number($('#bkAmount', f).value), p_memo: $('#bkMemo', f).value
      });
      playSound('sent');
      toast(isUp(serverOf(a)) ? 'Sent to the server' : 'Saved. It goes through when the server is next online.', 'ok');
    }
  });
}

/* ------------------------------------------------------------------ */
/*  GM: accounts                                                      */
/* ------------------------------------------------------------------ */

function viewAccounts() {
  if (!db.servers.length) {
    return { html: '<div class="bk-empty">Link a server first, on the Servers tab.</div>' };
  }
  const options = a => '<option value="">Not linked</option>' + [...db.people.values()].map(p =>
    `<option value="${esc(p.id)}" ${p.id === a.profile_id ? 'selected' : ''}>${esc(p.username)}</option>`).join('');
  return {
    html: db.servers.map(s => {
      const list = db.accounts.filter(a => a.server_id === s.id);
      return `
        <h2 class="bk-h">${esc(s.name)}</h2>
        ${list.length ? `<div class="bk-list">${list.map(a => `
          <div class="bk-row bk-acc">
            <button type="button" class="bk-row-main" data-open="${esc(a.id)}">
              <b>${esc(a.mc_name)}</b><span>${money(a.balance)} · seen ${ago(a.balance_at)}</span>
            </button>
            <select data-assign="${esc(a.id)}" aria-label="Neo Message account for ${esc(a.mc_name)}">${options(a)}</select>
            <button type="button" class="btn btn-ghost btn-sm" data-open="${esc(a.id)}">Open</button>
          </div>`).join('')}</div>`
        : '<div class="bk-empty">Players show up here after they join the server.</div>'}`;
    }).join(''),
    wire(root) {
      $$('[data-open]', root).forEach(b => b.addEventListener('click', () => {
        view = { name: 'account', accountId: b.dataset.open }; render(true);
      }));
      $$('[data-assign]', root).forEach(sel => sel.addEventListener('change', async () => {
        const a = db.accounts.find(x => x.id === sel.dataset.assign);
        const other = db.accounts.find(x => x.server_id === a.server_id && x.id !== a.id
          && sel.value && x.profile_id === sel.value);
        if (other && !confirm(`${sel.selectedOptions[0].text} is linked to ${other.mc_name} on this server. Move them to ${a.mc_name}?`)) {
          sel.value = a.profile_id || ''; return;
        }
        try {
          await rpc('bank_assign', { p_account: a.id, p_profile: sel.value || null });
          toast('Saved', 'ok');
        } catch (err) { toast(err.message, 'error'); }
        sel.blur();
        render();
      }));
    }
  };
}

async function viewAccount() {
  const a = db.accounts.find(x => x.id === view.accountId);
  if (!a) { view = { name: 'accounts' }; return viewAccounts(); }
  const d = await accountData(a);
  const held = d.orders.reduce((n, o) => n + Math.max(0, -o.amount), 0);
  return {
    html: `
      <button class="bk-link bk-back" id="bkBack">‹ All accounts</button>
      ${cardHtml(a, held)}
      <div class="bk-actions">
        <button class="btn" id="bkAdjust">Add or remove money</button>
        <button class="btn btn-ghost" id="bkRecord">Add a history record</button>
      </div>
      ${pendingHtml(d, { gm: true })}
      <h2 class="bk-h">History</h2>
      <p class="bk-note">Tap a record to edit it. Editing history never changes the balance.</p>
      ${historyHtml(d.entries, { gm: true })}`,
    wire(root) {
      wirePending(root);
      $('#bkBack', root).addEventListener('click', () => { view = { name: 'accounts' }; render(true); });
      $('#bkAdjust', root).addEventListener('click', () => openAdjust(a));
      $('#bkRecord', root).addEventListener('click', () => openRecord(a));
      $$('[data-entry]', root).forEach(b => b.addEventListener('click', () =>
        openRecord(a, d.entries.find(e => e.id === b.dataset.entry))));
    }
  };
}

function openAdjust(a) {
  sheet({
    title: 'Add or remove money',
    body: `
      <p>This changes ${esc(a.mc_name)}'s real balance in game.</p>
      <div class="field"><label for="bkDir">Action</label>
        <select id="bkDir"><option value="1">Add money</option><option value="-1">Remove money</option></select></div>
      <div class="field"><label for="bkAmount">Amount</label>
        <input id="bkAmount" type="number" min="0.01" step="0.01" inputmode="decimal" required></div>
      <div class="field"><label for="bkMemo">Note (the player sees it)</label>
        <input id="bkMemo" type="text" maxlength="140" placeholder="Optional"></div>`,
    action: 'Apply',
    async submit(f) {
      await rpc('bank_adjust', {
        p_account: a.id,
        p_amount: Number($('#bkDir', f).value) * Number($('#bkAmount', f).value),
        p_memo: $('#bkMemo', f).value
      });
    }
  });
}

function openRecord(a, entry) {
  const e = entry || { title: '', memo: '', amount: '', story_at: storyNow().toISOString() };
  const startAt = toInput(new Date(e.story_at));
  const { root, close } = sheet({
    title: entry ? 'Edit record' : 'Add a record',
    body: `
      <div class="field"><label for="bkTitle">Title</label>
        <input id="bkTitle" type="text" maxlength="80" required value="${esc(e.title)}"></div>
      <div class="field"><label for="bkAmount">Amount (use a minus for money out)</label>
        <input id="bkAmount" type="number" step="0.01" required value="${esc(e.amount)}"></div>
      <div class="field"><label for="bkWhen">In-story date and time</label>
        <input id="bkWhen" type="datetime-local" required value="${startAt}"></div>
      <div class="field"><label for="bkMemo">Note</label>
        <input id="bkMemo" type="text" maxlength="140" value="${esc(e.memo || '')}"></div>
      ${entry ? '<button type="button" class="btn btn-danger btn-sm" data-delete>Delete record</button>' : ''}`,
    action: 'Save',
    async submit(f) {
      const row = {
        title: $('#bkTitle', f).value.trim(),
        amount: Number($('#bkAmount', f).value),
        memo: $('#bkMemo', f).value.trim() || null
      };
      const at = $('#bkWhen', f).value;
      // leave the exact time alone unless it was changed
      if (!entry || at !== startAt) row.story_at = new Date(at).toISOString();
      // the running balance no longer adds up once the amount is rewritten
      if (entry && row.amount !== Number(entry.amount)) row.balance_after = null;
      if (!row.title) throw new Error('Give the record a title.');
      const q = entry
        ? supa.from('bank_entries').update(row).eq('id', entry.id)
        : supa.from('bank_entries').insert({ ...row, account_id: a.id });
      check(await q);
    }
  });
  $('[data-delete]', root)?.addEventListener('click', async () => {
    if (!confirm('Delete this record? The balance stays as it is.')) return;
    try { check(await supa.from('bank_entries').delete().eq('id', entry.id)); close(); render(); }
    catch (err) { toast(err.message, 'error'); }
  });
}

/* ------------------------------------------------------------------ */
/*  GM: servers                                                       */
/* ------------------------------------------------------------------ */

async function linkServer(serverId = null) {
  try {
    const code = await rpc('bank_make_code', { p_kind: 'server', p_server: serverId });
    showCode(serverId ? 'Reconnect server' : 'Link a server', `/ryton register ${code}`,
      'Run this on the Minecraft server as an operator, or in its console without the slash.');
  } catch (err) { toast(err.message, 'error'); }
}

function viewServers() {
  return {
    html: `
      <div class="bk-actions"><button class="btn" id="bkNewServer">Link a server</button></div>
      ${db.servers.length ? `<div class="bk-list">${db.servers.map(s => `
        <div class="bk-row bk-server">
          <div class="bk-row-main">
            <b>${esc(s.name)}</b>
            <span class="${isUp(s) ? 'is-up' : ''}">${!s.linked ? 'Disconnected'
              : isUp(s) ? 'Online' : `Last synced ${ago(s.last_sync_at)}`}
              · ${db.accounts.filter(a => a.server_id === s.id).length} players</span>
          </div>
          <div class="bk-server-btns">
            <button class="btn btn-ghost btn-sm" data-rename="${esc(s.id)}">Rename</button>
            <button class="btn btn-ghost btn-sm" data-reconnect="${esc(s.id)}">Reconnect</button>
            ${s.linked ? `<button class="btn btn-ghost btn-sm" data-disconnect="${esc(s.id)}">Disconnect</button>` : ''}
            <button class="btn btn-danger btn-sm" data-remove="${esc(s.id)}">Delete</button>
          </div>
        </div>`).join('')}</div>` : '<div class="bk-empty">No servers linked yet.</div>'}`,
    wire(root) {
      const pick = id => db.servers.find(s => s.id === id);
      $('#bkNewServer', root).addEventListener('click', () => linkServer());
      $$('[data-reconnect]', root).forEach(b => b.addEventListener('click', () => linkServer(b.dataset.reconnect)));
      $$('[data-rename]', root).forEach(b => b.addEventListener('click', () => {
        const s = pick(b.dataset.rename);
        sheet({
          title: 'Rename server',
          body: `<div class="field"><label for="bkName">Name</label>
            <input id="bkName" type="text" maxlength="60" required value="${esc(s.name)}"></div>`,
          action: 'Save',
          async submit(f) { await rpc('bank_rename_server', { p_server: s.id, p_name: $('#bkName', f).value }); }
        });
      }));
      $$('[data-disconnect]', root).forEach(b => b.addEventListener('click', () =>
        ask(`Disconnect ${pick(b.dataset.disconnect).name}`,
          'It stops syncing until you reconnect it. Accounts and history are kept.', 'Disconnect',
          () => rpc('bank_disconnect', { p_server: b.dataset.disconnect }))));
      $$('[data-remove]', root).forEach(b => b.addEventListener('click', () =>
        ask(`Delete ${pick(b.dataset.remove).name}`,
          'This removes the server with all of its accounts and payment history. It cannot be undone.', 'Delete',
          () => rpc('bank_delete_server', { p_server: b.dataset.remove }))));
    }
  };
}

/* ------------------------------------------------------------------ */
/*  router                                                            */
/* ------------------------------------------------------------------ */

let turn = 0;

async function render(fresh = false) {
  const mine = ++turn;
  if (fresh) { main.innerHTML = '<div class="ig-loading">Loading…</div>'; window.scrollTo(0, 0); }
  const tab = view.name === 'account' ? 'accounts' : view.name;
  $$('.bk-tab').forEach(t => t.classList.toggle('is-on', t.dataset.view === tab));
  try {
    await loadBase();
    const page = view.name === 'accounts' ? viewAccounts()
      : view.name === 'servers' ? viewServers()
      : view.name === 'account' ? await viewAccount()
      : await viewMine();
    if (mine !== turn) return;            // a newer render took over
    main.innerHTML = page.html;
    page.wire?.(main);
  } catch (err) {
    if (mine === turn) main.innerHTML = `<div class="notice notice-error">${esc(err.message)}</div>`;
  }
}

$$('.bk-tab').forEach(t => t.addEventListener('click', () => {
  view = { name: t.dataset.view }; render(true);
}));

/* Repaint when something changes, but not under someone's fingers. */
let pending = null;
function refreshSoon() {
  clearTimeout(pending);
  pending = setTimeout(() => {
    if ($('#modalRoot').children.length || document.activeElement?.matches('select')) return refreshSoon();
    render();
  }, 600);
}

const channel = supa.channel('bank');
for (const table of ['bank_servers', 'bank_accounts', 'bank_entries', 'bank_transfers', 'bank_orders']) {
  channel.on('postgres_changes', { event: '*', schema: 'public', table }, refreshSoon);
}
channel.subscribe();
setInterval(refreshSoon, 60_000);       // keeps "online" and "synced" honest

render(true);
