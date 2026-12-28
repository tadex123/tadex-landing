// TADEX Hub · TADEX CHINA: read-only access to the WhatsApp +1 data and the mail log of tadija@, team@ and sourcing@
// (project tadex-clients). Upiti/dossiers see only team@ mails with clients; the "Emailovi" tab (view=emails) sees all three.
// Deployed in tadex-clients (it reads its own DB with the built-in service role key, which never leaves the server).
// Since 10.12. it also returns the red flag "Treba tvoju reakciju" (wa_conversations.needs_*) and, per case,
// Tadija's comment history (wa_tadija_comments); hub-china-write is the only writer of those from the Hub.
// Caller = TADEX Hub browser with a tadex-hub session token. We verify that token against tadex-hub and
// require profiles.is_admin = true (only Tadija). Anything else gets 401/403. This function never writes.
// The Hub reaches it through the same-origin proxy /sbc/functions/v1/hub-china-read (vercel.json), so it works from China.
import { createClient } from "jsr:@supabase/supabase-js@2";

const HUB_URL = "https://ichcxptnnzakwzlmixvk.supabase.co";
const HUB_ANON = "sb_publishable_Jmg77iLX836M9HwOju8LdA_7_W7cTBo"; // public by design
const ORIGINS = ["https://tadexhub.com", "https://www.tadexhub.com"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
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

const FLAG = "needs_tadija,needs_reason,needs_since,needs_source,needs_resolved_at";
const CONTACT = "id,wa_id,profile_name,full_name,email,country,city,source,newsletter_consent,created_at";
const LEAD = "segment,budget_range,urgency,shipping,country,product,quantity,language,score,route,summary,handover,handover_reason,offer_status,offer_queued_at,offer_sent_at,offer_note,agreed_price,payment_ready_at,lost_reason,lost_at,visit_china,visit_when,visit_people,small_order,updated_at";

// Strict on purpose: the address goes into a PostgREST or() filter, so no commas, parentheses or spaces.
const EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const MAIL_COLS = "id,gmail_id,thread_id,direction,counterpart_email,counterpart_name,subject,summary,at,contact_id,mailbox,kind";
const BOXES = ["team", "tadija", "sourcing"];
/** Upiti and client dossiers: only what team@ exchanged with clients (the original scope of that tab). */
const clientMail = (q: any) => q.eq("mailbox", "team").eq("kind", "kupac");
/** Search text for a PostgREST or(): letters, digits, space and a few address characters only. */
const cleanQ = (v: string) => String(v || "").normalize("NFC").replace(/[^\p{L}\p{N} @._+-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
// Opens the thread in Tadija's Workspace mailbox (team@ is a send-as alias there).
const threadUrl = (t: string) => `https://mail.google.com/mail/u/?authuser=tadija@tadexchina.com#all/${encodeURIComponent(t)}`;
const mailOut = (m: any) => ({
  id: m.id, direction: m.direction, counterpart_email: m.counterpart_email, counterpart_name: m.counterpart_name,
  subject: m.subject, summary: m.summary, at: m.at, thread_url: threadUrl(m.thread_id),
});

/** One row per client e-mail address: how many mails, the last one, who wrote last. Input sorted newest first. */
function mailGroups(rows: any[]) {
  const by = new Map<string, any>();
  for (const m of rows) {
    const g = by.get(m.counterpart_email);
    if (!g) by.set(m.counterpart_email, {
      email: m.counterpart_email, name: m.counterpart_name || null, count: 1, contact_id: m.contact_id || null,
      last_at: m.at, last_direction: m.direction, last_subject: m.subject || "", first_at: m.at,
    });
    else {
      g.count++; g.first_at = m.at;
      if (!g.name && m.counterpart_name) g.name = m.counterpart_name;
      if (!g.contact_id && m.contact_id) g.contact_id = m.contact_id;
    }
  }
  return [...by.values()];
}

function shape(c: any) {
  const lead = Array.isArray(c.wa_leads) ? c.wa_leads[0] : c.wa_leads;
  return {
    conversation_id: c.id,
    conv_status: c.status,
    created_at: c.created_at,
    last_inbound_at: c.last_inbound_at,
    last_outbound_at: c.last_outbound_at,
    contact: c.wa_contacts || null,
    lead: lead || null,
    flag: {
      on: c.needs_tadija === true, reason: c.needs_reason || null, since: c.needs_since || null,
      source: c.needs_source || null, resolved_at: c.needs_resolved_at || null,
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "GET") return json(req, 405, { error: "method" });
  let admin;
  try { admin = await hubAdmin(req); } catch { admin = null; }
  if (!admin) return json(req, 403, { error: "forbidden" });

  const url = new URL(req.url);
  const view = url.searchParams.get("view") || "leads";
  try {
    if (view === "leads") {
      const { data, error } = await db.from("wa_conversations")
        .select(`id,status,created_at,last_inbound_at,last_outbound_at,${FLAG},wa_contacts(${CONTACT}),wa_leads(${LEAD})`)
        .order("last_inbound_at", { ascending: false, nullsFirst: false }).limit(1000);
      if (error) throw error;
      const { data: mails, error: em } = await clientMail(db.from("team_emails").select(MAIL_COLS))
        .order("at", { ascending: false }).limit(5000);
      if (em) throw em;
      return json(req, 200, { leads: (data || []).map(shape), mail: mailGroups(mails || []) });
    }
    if (view === "case") {
      const id = url.searchParams.get("id") || "";
      if (!UUID.test(id)) return json(req, 400, { error: "id" });
      const { data: c, error } = await db.from("wa_conversations")
        .select(`id,status,created_at,last_inbound_at,last_outbound_at,${FLAG},wa_contacts(${CONTACT}),wa_leads(${LEAD})`)
        .eq("id", id).maybeSingle();
      if (error) throw error;
      if (!c) return json(req, 404, { error: "not_found" });
      const { data: msgs, error: e2 } = await db.from("wa_messages")
        .select("id,direction,author,body,media,created_at").eq("conversation_id", id)
        .order("created_at", { ascending: false }).limit(400);
      if (e2) throw e2;
      const messages = (msgs || []).reverse().map((m: any) => ({
        id: m.id, direction: m.direction, author: m.author, body: m.body, created_at: m.created_at,
        media: Array.isArray(m.media) ? m.media.length : 0,
      }));
      const k = c.wa_contacts as any;
      const addr = String(k?.email || "").trim().toLowerCase();
      let mq = clientMail(db.from("team_emails").select(MAIL_COLS)).order("at", { ascending: true }).limit(500);
      mq = k?.id && EMAIL.test(addr) ? mq.or(`contact_id.eq.${k.id},counterpart_email.eq.${addr}`)
        : k?.id ? mq.eq("contact_id", k.id) : mq.eq("counterpart_email", "-");
      const { data: mails, error: e3 } = await mq;
      if (e3) throw e3;
      const { data: notes, error: e4 } = await db.from("wa_tadija_comments")
        .select("id,kind,body,author,resolved_flag,created_at").eq("conversation_id", id)
        .order("created_at", { ascending: false }).limit(200);
      if (e4) throw e4;
      return json(req, 200, { case: { ...shape(c), messages, emails: (mails || []).map(mailOut), comments: notes || [] } });
    }
    if (view === "mail") {
      const addr = String(url.searchParams.get("email") || "").trim().toLowerCase();
      if (!EMAIL.test(addr) || addr.length > 254) return json(req, 400, { error: "email" });
      const { data: mails, error } = await clientMail(db.from("team_emails").select(MAIL_COLS))
        .eq("counterpart_email", addr).order("at", { ascending: true }).limit(500);
      if (error) throw error;
      if (!mails || !mails.length) return json(req, 404, { error: "not_found" });
      const g = mailGroups([...mails].reverse())[0];
      return json(req, 200, { mail: { ...g, emails: mails.map(mailOut) } });
    }
    if (view === "emails") {
      // "Emailovi": newest first, 60 per page (cursor = `before`), filter by mailbox, search subject/summary/address.
      const box = url.searchParams.get("box") || "";
      if (box && !BOXES.includes(box)) return json(req, 400, { error: "box" });
      const before = url.searchParams.get("before") || "";
      if (before && Number.isNaN(Date.parse(before))) return json(req, 400, { error: "before" });
      const q = cleanQ(url.searchParams.get("q") || "");
      const PAGE = 60;
      let lq = db.from("team_emails").select(MAIL_COLS).order("at", { ascending: false }).limit(PAGE + 1);
      if (box) lq = lq.eq("mailbox", box);
      if (before) lq = lq.lt("at", new Date(before).toISOString());
      if (q) lq = lq.or(["subject", "summary", "counterpart_email", "counterpart_name"].map(c => `${c}.ilike."*${q}*"`).join(","));
      const { data: rows, error } = await lq;
      if (error) throw error;
      const page = (rows || []).slice(0, PAGE);
      // Client mails that belong to a WhatsApp lead link to its dossier.
      const ids = [...new Set(page.map((m: any) => m.contact_id).filter(Boolean))];
      const conv = new Map<string, string>();
      if (ids.length) {
        const { data: cs, error: ec } = await db.from("wa_conversations").select("id,contact_id,created_at")
          .in("contact_id", ids).order("created_at", { ascending: true });
        if (ec) throw ec;
        for (const c of cs || []) conv.set(c.contact_id, c.id);
      }
      const counts: Record<string, number> = {};
      await Promise.all(BOXES.map(async b => {
        const { count, error: e } = await db.from("team_emails").select("id", { count: "exact", head: true }).eq("mailbox", b);
        if (e) throw e;
        counts[b] = count || 0;
      }));
      return json(req, 200, {
        emails: page.map((m: any) => ({ ...mailOut(m), mailbox: m.mailbox, kind: m.kind,
          conversation_id: m.contact_id ? conv.get(m.contact_id) || null : null })),
        counts, more: (rows || []).length > PAGE,
      });
    }
    return json(req, 400, { error: "view" });
  } catch (e) {
    console.error("hub-china-read", e);
    return json(req, 500, { error: "server" });
  }
});
