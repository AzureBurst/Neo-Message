// =====================================================================
//  game-login — Supabase Edge Function
//
//  Trades a one-time code (made by a player who is already signed in on
//  their own browser) for a new sign-in on the phone in Minecraft. The
//  sign-in is registered with an end time before it is handed over.
//  The player's password is never typed into the game, and nothing is
//  emailed. See sql/login-codes.sql.
//
//  Deploy with "Verify JWT" OFF: the person calling is not signed in
//  yet, and the code is what proves who they are.
//
//  Needs no secrets of its own: SUPABASE_URL, SUPABASE_ANON_KEY and
//  SUPABASE_SERVICE_ROLE_KEY are provided automatically. The service key
//  only ever lives here, on Supabase's side.
// =====================================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false } };
const BAD_CODE = "That code didn't work. Codes can be used once and last a few minutes.";

/** The session_id claim inside an access token. */
function sessionId(jwt: string): string {
  const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(part + "=".repeat((4 - part.length % 4) % 4))).session_id;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);

  let code = "";
  try { code = String((await req.json())?.code ?? ""); } catch { /* empty body */ }
  if (code.replace(/[^A-Za-z0-9]/g, "").length !== 12) return reply({ error: BAD_CODE }, 400);

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, NO_SESSION);

  // 1. Use up the code.
  const { data: userId, error: cErr } = await admin.rpc("login_code_redeem", { p_code: code });
  if (cErr) return reply({ error: "Sign-in codes aren't set up yet." }, 500);
  if (!userId) {
    await new Promise((r) => setTimeout(r, 800)); // slows down guessing
    return reply({ error: BAD_CODE }, 400);
  }

  // 2. Make a fresh sign-in for that player.
  const failed = () => reply({ error: "Couldn't sign you in. Make a new code and try again." }, 500);
  const { data: u } = await admin.auth.admin.getUserById(userId);
  if (!u?.user?.email) return failed();
  const { data: link } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
  const token = link?.properties?.hashed_token;
  if (!token) return failed();

  const visitor = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, NO_SESSION);
  const { data: made, error: vErr } = await visitor.auth.verifyOtp({ token_hash: token, type: "magiclink" });
  const session = made?.session;
  if (vErr || !session) return failed();

  // 3. Give it an end time. If that fails, the sign-in is thrown away.
  const { error: sErr } = await admin.rpc("login_session_start", {
    p_session: sessionId(session.access_token), p_user: userId,
  });
  if (sErr) {
    await admin.auth.admin.signOut(session.access_token, "local");
    return failed();
  }

  return reply({ access_token: session.access_token, refresh_token: session.refresh_token });
});
