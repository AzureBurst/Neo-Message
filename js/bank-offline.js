// =====================================================================
//  BANK OF RYTON — offline notice
//
//  bank.html loads this in place of js/bank.js while the bank is closed.
//  To open the bank again, point the script tag at js/bank.js.
// =====================================================================

import {
  requireProfile, ungate, mountCarrier, setClockSource, startPresence, $
} from './supa.js';
import { loadClock, storyNow } from './clock.js';

const me = await requireProfile();
if (!me) throw new Error('redirecting');

await loadClock();
setClockSource(storyNow);
ungate();
mountCarrier($('#carrier'));
startPresence();
try { sessionStorage.setItem('neo.deep', '1'); sessionStorage.setItem('neo.lastApp', 'bank'); } catch {}

$('#bkTabs')?.remove();   // nothing to switch between while closed
$('#bkMain').innerHTML = `
  <div class="notice notice-error" role="alert" style="margin:18vh auto 0;max-width:420px;text-align:center;font-weight:700">
    Services are currently offline
  </div>`;
