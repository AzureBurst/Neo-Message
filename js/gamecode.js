// =====================================================================
//  NEO MESSAGE — game code
//
//  Makes the one-time code that signs you in on a phone in Minecraft,
//  and signs those phones out again. See sql/login-codes.sql.
// =====================================================================

import { supa, toast } from './supa.js';

export function openGameCode() {
  document.getElementById('codeModal')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'codeModal';
  wrap.innerHTML = `
    <div class="scrim scrim-top"><div class="modal" role="dialog" aria-modal="true" aria-label="Game code">
      <div class="modal-head"><h3>Game code</h3><button class="icon-btn" data-x>✕</button></div>
      <div class="modal-body">
        <p class="muted small" style="margin-top:0">Type this into the phone in Minecraft.
          The phone signs out by itself after a few hours. Don't share the code: it opens your account.</p>
        <output class="game-code" id="gcCode">····-····-····</output>
        <p class="muted small game-code-left" id="gcLeft" aria-live="polite">Making a code…</p>
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" id="gcEnd">Sign out game phones</button>
        <button class="btn btn-primary" id="gcNew">New code</button>
      </div>
    </div></div>`;
  document.body.appendChild(wrap);

  const $ = (s) => wrap.querySelector(s);
  let timer = null;
  const close = () => { clearInterval(timer); wrap.remove(); };
  const blank = (msg) => { clearInterval(timer); $('#gcCode').textContent = '····-····-····'; $('#gcLeft').textContent = msg; };

  async function make() {
    $('#gcNew').disabled = true;
    blank('Making a code…');
    const { data, error } = await supa.rpc('login_code_create');
    $('#gcNew').disabled = false;
    if (error) {
      return blank(/login_code_create/.test(error.message)
        ? 'Run sql/login-codes.sql in Supabase first.' : error.message);
    }
    const row = Array.isArray(data) ? data[0] : data;
    $('#gcCode').textContent = row.code;
    const ends = performance.now() + row.seconds * 1000;
    const tick = () => {
      const left = Math.round((ends - performance.now()) / 1000);
      if (left <= 0) return blank('That code ran out. Make a new one.');
      $('#gcLeft').textContent = `Works once. ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left.`;
    };
    timer = setInterval(tick, 1000);
    tick();
  }

  $('[data-x]').addEventListener('click', close);
  $('.scrim').addEventListener('click', (e) => { if (e.target === e.currentTarget) close(); });
  $('#gcNew').addEventListener('click', make);
  $('#gcEnd').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const { data, error } = await supa.rpc('login_sessions_end');
    btn.disabled = false;
    if (error) return toast(error.message, 'error');
    blank('Make a new code when you want to sign in again.');
    toast(data ? `Signed out ${data} game phone${data === 1 ? '' : 's'}.` : 'No game phones were signed in.', 'ok');
  });
  make();
}
