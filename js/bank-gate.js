// =====================================================================
//  BANK OF RYTON — who gets in
//
//  The GM always gets the bank. A player gets it once the GM has tied
//  one of their Minecraft accounts to them; everyone else sees the
//  "Services are currently offline" notice (js/bank-offline.js).
//  To open the bank to everyone, point bank.html at js/bank.js.
// =====================================================================

import { supa, requireProfile } from './supa.js';

const me = await requireProfile();
if (!me) throw new Error('redirecting');

let open = !!me.is_admin;
if (!open) {
  const { data, error } = await supa.from('bank_accounts').select('id').eq('profile_id', me.id).limit(1);
  open = !error && (data || []).length > 0;
}
await import(open ? './bank.js' : './bank-offline.js');
