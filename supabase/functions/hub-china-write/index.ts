// TADEX Hub · TADEX CHINA: the only two things the Hub writes into project tadex-clients (10.12.2026).
//   action "resolve": clears the red flag "Treba tvoju reakciju" on a conversation (needs_tadija = false).
//   action "comment": saves Tadija's comment (komentar) or AI instruction (uputa) to wa_tadija_comments;
//                     an uputa is also appended to wa_conversations.tadija_notes, which the WhatsApp router reads
//                     as an internal note (same "[dd/mm, hh:mm] text" format and 2000-character cap as #KOD notes).
// Nothing here ever reaches the client: no WhatsApp, no mail. Same admin check as hub-china-read
// (tadex-hub session token, profiles.is_admin = true). Reached through the same-origin proxy /sbc/hub-china-write.
import { createClient } from "jsr:@supabase/supabase-js@2";

const HUB_URL = "https://ichcxptnnzakwzlmixvk.supabase.co";
const HUB_ANON = "sb_publishable_Jmg77iLX836M9HwOju8LdA_7_W7cTBo"; // public by design
const ORIGINS = ["https://tadexhub.com", "https://www.tadexhub.com"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_NOTES = 2000;

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function hubAdmin(req: Request): Promise<{ id: string; email: string } | null> {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+$/.test(auth)) return null;
  const h = { apikey: HUB_ANON, Authorization: auth };
  const u = await fetch(`${HUB_URL}/auth/v1/user`, { headers: h });
  if (!u.ok) return null;
  const user = await u.json();
  if (!user?.id || !UUID.test(user.id)) return null;
  const p = await fetch(`${HUB_URL}/rest/v1/profiles?select=is_admin,approved&id=eq.${user.id}`, { headers: h });
  if (!p.ok) return null;
  const [prof] = await p.json();
  return prof?.is_admin === true && prof?.approved === true ? { id: user.id, email: user.email } : null;
}

/** Same formula as whatsapp-ai/lib/notes.ts appendNote, so the router sees Hub and #KOD instructions alike. */
function appendNote(existing: string | null | undefined, text: string, now = new Date()): string {
  const stamp = now.toLocaleString("en-GB", { timeZone: "Europe/Zagreb", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const all = `${existing ? `${existing}\n` : ""}[${stamp}] ${text}`;
  return all.length > MAX_NOTES ? all.slice(all.length - MAX_NOTES) : all;
}

async function resolve(id: string, by: string) {
  const { error } = await db.from("wa_conversations")
    .update({ needs_tadija: false, needs_resolved_at: new Date().toISOString(), needs_resolved_by: by }).eq("id", id);
  if (error) throw error;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, 405, { error: "method" });
  let admin;
  try { admin = await hubAdmin(req); } catch { admin = null; }
  if (!admin) return json(req, 403, { error: "forbidden" });

  let body: any;
  try { body = await req.json(); } catch { return json(req, 400, { error: "body" }); }
  const id = String(body?.id || "");
  if (!UUID.test(id)) return json(req, 400, { error: "id" });
  try {
    const { data: conv, error } = await db.from("wa_conversations").select("id,tadija_notes").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!conv) return json(req, 404, { error: "not_found" });

    if (body.action === "resolve") {
      await resolve(id, admin.email);
      return json(req, 200, { ok: true });
    }
    if (body.action === "comment") {
      const kind = body.kind === "uputa" ? "uputa" : body.kind === "komentar" ? "komentar" : "";
      const text = String(body.body || "").replace(/\r\n/g, "\n").trim();
      if (!kind) return json(req, 400, { error: "kind" });
      if (!text || text.length > 2000) return json(req, 400, { error: "body" });
      const wantResolve = body.resolve === true;
      if (kind === "uputa") {
        const { error: e1 } = await db.from("wa_conversations").update({ tadija_notes: appendNote(conv.tadija_notes, text) }).eq("id", id);
        if (e1) throw e1;
      }
      const { data: row, error: e2 } = await db.from("wa_tadija_comments")
        .insert({ conversation_id: id, kind, body: text, author: admin.email, resolved_flag: wantResolve })
        .select("id,kind,body,author,resolved_flag,created_at").single();
      if (e2) throw e2;
      if (wantResolve) await resolve(id, admin.email);
      return json(req, 200, { ok: true, comment: row });
    }
    return json(req, 400, { error: "action" });
  } catch (e) {
    console.error("hub-china-write", e);
    return json(req, 500, { error: "server" });
  }
});
