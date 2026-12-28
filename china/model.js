// TADEX CHINA · pure logic (no DOM, no network): statuses, routes, time in CET + Shanghai. Tested in model.test.js.

/** Only admins (Tadija) use TADEX CHINA. The server checks the same (RLS is_admin + hub-china-read). */
export const canUse = p => !!(p && p.approved !== false && p.is_admin === true);

export const STATUSES = [
  { id: "novi", label: "Novi" },
  { id: "ponuda", label: "Ponuda poslana" },
  { id: "spreman", label: "Spreman za uplatu" },
  { id: "placeno", label: "Plaćeno" },
  { id: "isporuceno", label: "Isporučeno" },
  { id: "izgubljen", label: "Izgubljen" },
];
const STATUS_IDS = STATUSES.map(s => s.id);
export const statusLabel = id => (STATUSES.find(s => s.id === id) || { label: id || "—" }).label;
/** Statuses that belong in the case file (client said "spreman za uplatu" or later). */
export const CASE_STATUSES = ["spreman", "placeno", "isporuceno"];

/** Status from the WhatsApp side alone (wa_leads). */
export function autoStatus(lead) {
  if (!lead) return "novi";
  if (lead.lost_at) return "izgubljen";
  if (lead.payment_ready_at) return "spreman";
  if (lead.offer_status === "sent" || lead.offer_sent_at) return "ponuda";
  return "novi";
}
/** Tadija's manual status in the Hub (cn_cases.status) wins; otherwise the WhatsApp status. */
export function effectiveStatus(lead, caseRow) {
  const manual = caseRow && caseRow.status;
  return STATUS_IDS.includes(manual) ? manual : autoStatus(lead);
}

/** Leads joined with Hub case rows -> rows for lists. */
export function joinRows(leads, cases) {
  const byConv = new Map((cases || []).map(c => [c.conversation_id, c]));
  return (leads || []).map(l => {
    const c = byConv.get(l.conversation_id) || null;
    const contact = l.contact || {};
    return {
      ...l,
      case: c,
      status: effectiveStatus(l.lead, c),
      name: contact.full_name || contact.profile_name || contact.wa_id || "Bez imena",
      phone: contact.wa_id || "",
      country: (l.lead && l.lead.country) || contact.country || "",
      product: (l.lead && l.lead.product) || "",
      quantity: (l.lead && l.lead.quantity) || "",
      last_at: l.last_inbound_at || l.last_outbound_at || l.created_at || null,
    };
  });
}

// ---------- Ručni upiti (cn_cases.kind = 'rucni'): no WhatsApp conversation, offer goes to Tadija ----------
export const MANUAL = "rucni";
export const manualId = caseId => "r:" + caseId;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isManualId = id => /^r:/.test(id || "") && (UUID_RE.test(String(id).slice(2)) || /^r:demo-/.test(id));
/** Manual cases -> list rows. Status: Tadija's / agent's status, else "novi". Flag from cn_cases.needs_*. */
export function manualRows(cases = []) {
  return cases.filter(c => c && c.kind === MANUAL).map(c => ({
    kind: MANUAL, id: manualId(c.id), conversation_id: null, case: c, lead: null, contact: {}, mail: null, channels: [MANUAL],
    status: STATUS_IDS.includes(c.status) ? c.status : "novi",
    name: c.client_label || "Ručni upit", phone: "", email: "", country: "",
    product: String(c.note || "").split(String.fromCharCode(10))[0].trim().slice(0, 140), quantity: "",
    created_at: c.created_at, last_at: c.updated_at || c.created_at, last: null,
    flag: { on: !!c.needs_tadija, reason: c.needs_reason || null, since: c.needs_since || null, source: c.needs_source || null, resolved_at: c.needs_resolved_at || null },
  }));
}

// ---------- team@ mail next to WhatsApp (one timeline per client) ----------
/** Strict address check, the same one the server uses (hub-china-read). */
export const MAIL_RE = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
export const mailId = email => "mail:" + String(email || "").trim().toLowerCase();
export const isMailId = id => /^mail:/.test(id || "") && MAIL_RE.test(String(id).slice(5));
const later = (a, b) => (!a ? b : !b ? a : String(a) > String(b) ? a : b);
/** Who wrote last on WhatsApp: "kupac" (client) or "mi" (our AI / Tadija). */
function waLast(r) {
  const i = r.last_inbound_at, o = r.last_outbound_at;
  if (!i && !o) return null;
  return { at: later(i, o), by: i && (!o || String(i) >= String(o)) ? "kupac" : "mi", channel: "wa" };
}
/**
 * Adds the team@ mail groups to the WhatsApp rows: a group joins a lead by wa_contacts id (set by the sync)
 * or by the contact's e-mail; a group that matches no lead becomes its own row with source "email".
 * Every row gets channels ["wa"|"mail"], last_at and last {by, channel} over both channels.
 */
export function mergeMail(rows, groups) {
  const byContact = new Map(), byEmail = new Map();
  for (const r of rows) {
    const c = r.contact || {};
    if (c.id) byContact.set(c.id, r);
    const e = String(c.email || "").trim().toLowerCase();
    if (e && !byEmail.has(e)) byEmail.set(e, r);
  }
  const out = rows.map(r => ({ ...r, kind: "wa", id: r.conversation_id, channels: ["wa"], mail: null, last: waLast(r) }));
  const index = new Map(out.map(r => [r.conversation_id, r]));
  for (const g of groups || []) {
    const hit = (g.contact_id && byContact.get(g.contact_id)) || byEmail.get(g.email);
    const lastMail = { at: g.last_at, by: g.last_direction === "in" ? "kupac" : "mi", channel: "mail" };
    if (hit) {
      const r = index.get(hit.conversation_id);
      if (r.mail) { r.mail = { ...r.mail, count: r.mail.count + g.count }; if (String(g.last_at) > String(r.mail.last_at)) Object.assign(r.mail, { last_at: g.last_at, last_direction: g.last_direction, last_subject: g.last_subject }); }
      else r.mail = { ...g };
      if (!r.channels.includes("mail")) r.channels.push("mail");
      if (!r.last || String(lastMail.at) > String(r.last.at)) r.last = lastMail;
      r.last_at = later(r.last_at, g.last_at);
      continue;
    }
    out.push({
      kind: "mail", id: mailId(g.email), conversation_id: null, channels: ["mail"], mail: { ...g }, case: null, lead: null,
      contact: { email: g.email, full_name: g.name || "" }, status: "novi",
      name: g.name || g.email, phone: "", email: g.email, country: "", product: g.last_subject || "", quantity: "",
      created_at: g.first_at, last_at: g.last_at, last: lastMail,
    });
  }
  return out;
}
/** WhatsApp messages and team@ mails of one client in one list, oldest first. */
export function mergeTimeline(messages = [], emails = []) {
  return [
    ...messages.map(m => ({ ...m, channel: "wa", at: m.created_at })),
    ...emails.map(e => ({ ...e, channel: "mail" })),
  ].filter(x => x.at).sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

// ---------- "Treba tvoju reakciju" (red flag, 10.12.) ----------
/** Hours without a confirmed seller price before a new case asks for Tadija (agent-ponude could not confirm). */
export const NO_PRICE_HOURS = 72;
const after = (a, b) => !b || String(a) > String(b);
/**
 * Why a client needs Tadija now, newest rule first. One place for the explicit flag (router / agent-ponude write
 * wa_conversations.needs_*) and the rules the Hub sees itself in the data. "Riješeno" sets flag.resolved_at,
 * which hides every derived reason that started before it; a new event after that raises the flag again.
 * Returns null or { reason, since, source, reasons: [...] }.
 */
export function needsReaction(row, { confirmedCases = null, pendingOffers = null, now = Date.now() } = {}) {
  if (!row || row.kind === "mail") return null;
  const f = row.flag || {}, l = row.lead || {}, solved = f.resolved_at || null;
  const out = [];
  if (f.on) out.push({ reason: f.reason || (row.kind === MANUAL ? "Agent za ponude čeka tvoju odluku." : "AI ne zna kako dalje i čeka tvoju odluku."), since: f.since || row.last_at, source: f.source || "router" });
  const closed = ["placeno", "isporuceno", "izgubljen"].includes(row.status);
  if (!closed && l.handover && after(l.updated_at || row.last_at, solved))
    out.push({ reason: l.handover_reason ? `AI je predao razgovor: ${l.handover_reason}` : "AI je predao razgovor timu.", since: l.updated_at || row.last_at, source: "router" });
  if (!closed && l.offer_status === "draft_ready" && after(l.offer_queued_at || l.updated_at, solved))
    out.push({ reason: "Ponuda je spremna i čeka tvoje odobrenje.", since: l.offer_queued_at || l.updated_at || row.last_at, source: "agent-ponude" });
  if (!closed && confirmedCases && row.case && (row.status === "novi" || (row.kind === MANUAL && row.status === "ponuda")) && !l.offer_sent_at && !confirmedCases.has(row.case.id)) {
    const start = row.case.created_at || row.created_at;
    const due = start ? new Date(new Date(start).getTime() + NO_PRICE_HOURS * 3600000).toISOString() : null;
    if (due && new Date(due).getTime() <= now && after(due, solved))
      out.push({ reason: `Već ${NO_PRICE_HOURS} h nema nijedne potvrđene cijene prodavača.`, since: due, source: "hub" });
  }
  if (pendingOffers && row.case) for (const o of pendingOffers.get(row.case.id) || [])
    out.push({ reason: `PDF ponuda ${o.number} čeka tvoj pregled prije slanja kupcu.`, since: o.created_at, source: "agent-ponude", offer: o.number });
  if (!out.length) return null;
  out.sort((a, b) => String(b.since || "").localeCompare(String(a.since || "")));
  return { ...out[0], reasons: out };
}
/** Case ids that have at least one POTVRĐENO quote. Rows: { case_id, note }. */
export function confirmedCaseIds(quotes = []) {
  return new Set(quotes.filter(q => confidence(q) === "potvrdeno").map(q => q.case_id));
}
/** Adds `needs` to every row (null when nothing waits for Tadija). */
export function withNeeds(rows, opts = {}) {
  return rows.map(r => ({ ...r, needs: needsReaction(r, opts) }));
}
// ---------- "Žele doći u Kinu" (Tadija, 28.12.): visitors matter most, small inquiries go to the websites ----------
export const VISIT = "dolazak";
/** "unknown (nakon ponude)" -> "nakon ponude"; "unknown" -> "". */
const known = v => { const s = String(v || "").trim(); const m = /^(?:unknown|nepoznato)\b[\s:,-]*(.*)$/i.exec(s); return (m ? m[1].replace(/^\((.*)\)$/, "$1") : s).trim(); };
/** Markets we do not take clients from (Tadija, 10.12. sanctions; 28.12. India and Iraq paused). Same list as whatsapp-ai/lib/markets.ts. */
const CLOSED = /\b(india|indija|indiji|indien|iraq|irak|iraku|russia|russian federation|rusija|rusiji|russland|belarus|bjelorusija|belorusija|iran|iranu|afghanistan|afganistan|afganistanu|syria|sirija|siriji|cuba|kuba|north korea|sjeverna koreja|severna koreja|myanmar|mjanmar|sudan|crimea|krim|donetsk|donjeck|luhansk|lugansk)\b/;
export function closedMarket(country) {
  const parts = String(country || "").toLowerCase().replace(/south(ern)? sudan|južni sudan/g, "ssd").split(/,|;|\/|\band\b|\bi\b|\+/).map(s => s.trim()).filter(s => s && s !== "unknown");
  return parts.length > 0 && parts.every(p => CLOSED.test(p));
}
/** Wants to come to China: { level: "yes" | "maybe", when, people }, or null (also for lost clients, suppliers and spam). */
export function visitOf(row) {
  const l = row && row.lead;
  if (!l || !["yes", "maybe"].includes(l.visit_china) || row.status === "izgubljen" || ["supplier_or_job", "spam"].includes(l.segment) || closedMarket(row.country || l.country)) return null;
  return { level: l.visit_china, when: known(l.visit_when), people: known(l.visit_people) };
}
/** "2 (s kolegom)" -> "2 osobe (s kolegom)", "2-3" -> "2-3 osobe", "5" -> "5 osoba". */
function peopleLabel(p) {
  const m = /^(\d+(?:\s*[-–]\s*(\d+))?)(?=$|\s*[(,])(.*)$/.exec(p);
  if (!m) return p;
  const n = parseInt(m[2] || m[1], 10);
  return `${m[1]} ${n > 1 && n < 5 ? "osobe" : "osoba"}${m[3]}`;
}
export function visitLabel(v) {
  if (!v) return "";
  return [v.level === "yes" ? "Želi doći" : "Razmišlja o dolasku", v.when || "termin nije poznat", peopleLabel(v.people)].filter(Boolean).join(" · ");
}
const MONTHS = [/\bjan/, /\bfeb/, /\bmar/, /\bapr/, /\bmaj|\bmay|\bsvib/, /\bjun|\blip/, /\bjul|\bsrp/, /\bau?g|\bkolov/, /\bsep|\bruj/, /\bok?t|\boct|\blistop/, /\bnov(?!e\b|a\b|ogod)|\bstud/, /\bdec|\bpros/];
/** Free text ("19.-27.12.2026", "početak marta 2027", "proljeće 2027") -> { from, to } in ms, or null. */
export function visitDates(when, now = Date.now()) {
  const t = String(when || "").toLowerCase();
  if (/trenutno|već u kini|currently|now in china/.test(t)) return { from: now, to: now };
  const days = [...t.matchAll(/(\d{1,2})\.\s*(\d{1,2})\.\s*(20\d\d)/g)].map(m => Date.UTC(+m[3], +m[2] - 1, +m[1])).filter(Number.isFinite);
  if (days.length) {
    const range = /(\d{1,2})\.?\s*[-–]\s*\d{1,2}\.\s*(\d{1,2})\.\s*(20\d\d)/.exec(t);
    return { from: Math.min(...days, range ? Date.UTC(+range[3], +range[2] - 1, +range[1]) : Infinity), to: Math.max(...days) };
  }
  const y = /\b(20\d\d)\b/.exec(t);
  if (!y) return null;
  let mo = MONTHS.map((re, i) => ({ i, at: t.search(re) })).filter(x => x.at >= 0).sort((a, b) => a.at - b.at).map(x => x.i)[0];
  if (mo == null) mo = /prolje|spring/.test(t) ? 3 : /ljet|summer/.test(t) ? 6 : /jesen|autumn|fall/.test(t) ? 8 : 11;
  const day = /sredin|\bmid/.test(t) ? 15 : /\bkraj|\bend\b|\bend of/.test(t) ? 25 : 1;
  return { from: Date.UTC(+y[1], mo, day), to: Date.UTC(+y[1], mo + 1, 0) };
}
/** Surely coming first and the nearest date on top; then no date, dates that already passed, then "maybe". */
export function sortVisits(rows, now = Date.now()) {
  const key = r => {
    const v = visitOf(r); if (!v) return [9, 0];
    const d = visitDates(v.when, now), base = v.level === "yes" ? 0 : 4;
    return d && d.to + 86400000 >= now ? [base, d.from] : [base + (d ? 3 : v.when ? 1 : 2), 0];
  };
  return rows.map(r => [key(r), r]).sort(([a, x], [b, y]) => a[0] - b[0] || a[1] - b[1] || String(y.last_at || "").localeCompare(String(x.last_at || ""))).map(x => x[1]);
}
const coming = r => (visitOf(r) || {}).level === "yes" ? 1 : 0;

/** Flagged first (clients who want to come to China on top, then the oldest wait), then the usual newest-contact order. */
export function sortNeedsFirst(rows) {
  return [...rows].sort((a, b) => (b.needs ? 1 : 0) - (a.needs ? 1 : 0)
    || (a.needs && b.needs ? coming(b) - coming(a) : 0)
    || (a.needs && b.needs ? String(a.needs.since || "").localeCompare(String(b.needs.since || "")) : 0)
    || String(b.last_at || "").localeCompare(String(a.last_at || "")));
}
// ---------- PDF ponude kupcima (cn_offers): agent učita, Tadija odobri, tek onda agent šalje ----------
export const OFFER_STATUS = { ceka_pregled: "Čeka tvoj pregled", odobreno: "Odobreno, agent šalje", vraceno: "Vraćeno na doradu", poslano: "Poslano kupcu" };
export const offerStatusLabel = s => OFFER_STATUS[s] || s || "";
/** case id -> offers waiting for review (oldest first). Rows: { case_id, number, created_at, status }. */
export function pendingOfferMap(offers = []) {
  const m = new Map();
  for (const o of [...offers].filter(o => o.status === "ceka_pregled").sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))) {
    if (!m.has(o.case_id)) m.set(o.case_id, []);
    m.get(o.case_id).push(o);
  }
  return m;
}
/** Only flags that "Riješeno" can clear; an offer waiting for review is cleared by Odobri / Vrati. */
export const resolvableReasons = needs => (needs ? needs.reasons.filter(r => !r.offer) : []);
/** Which review buttons an offer shows. */
export function offerActions(o) {
  if (!o) return [];
  if (o.status === "ceka_pregled") return ["odobreno", "vraceno"];
  if (o.status === "odobreno") return ["vraceno"];
  return [];
}
/** Text that goes to cn_case_comments (kind uputa) so agent-ponude reads Tadija's decision. */
export function offerReviewComment(o, decision, note = "") {
  const n = String(note || "").trim();
  const head = decision === "odobreno" ? `Ponuda ${o.number} ODOBRENA za slanje kupcu.` : `Ponuda ${o.number} VRAĆENA na doradu.`;
  return (n ? `${head} ${n}` : head).slice(0, 2000);
}
export function fmtAmount(v, cur) {
  if (v == null || v === "") return "—";
  return `${Number(v).toLocaleString("hr-HR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur || ""}`.trim();
}
export const COMMENT_KINDS = { komentar: "Komentar", uputa: "Uputa AI-u" };

export function statusCounts(rows) {
  const out = Object.fromEntries(STATUS_IDS.map(id => [id, 0]));
  for (const r of rows) if (r.status in out) out[r.status]++;
  return out;
}

export function filterRows(rows, { status = "", q = "" } = {}) {
  const needle = q.trim().toLowerCase();
  // Clients that wait for Tadija always come first (red flag), see sortNeedsFirst.
  return (status === VISIT ? sortVisits : sortNeedsFirst)(rows.filter(r => (!status || (status === VISIT ? !!visitOf(r) : status === REACT ? !!r.needs : status === MANUAL ? r.kind === MANUAL : r.status === status)) &&
    (!needle || [r.name, r.phone, r.country, r.product, r.contact && r.contact.email, r.mail && r.mail.last_subject].some(v => String(v || "").toLowerCase().includes(needle)))));
}

// ---------- Emailovi: tadija@ · team@ · sourcing@ (read-only log, metadata + short summary) ----------
export const MAILBOXES = [
  { id: "tadija", label: "tadija@", hint: "Tadijina poslovna pošta" },
  { id: "team", label: "team@", hint: "Kupci" },
  { id: "sourcing", label: "sourcing@", hint: "Dobavljači i upiti tvornicama" },
];
const MAILBOX_IDS = MAILBOXES.map(b => b.id);
export const mailboxLabel = id => (MAILBOXES.find(b => b.id === id) || { label: id || "" }).label;
export const KIND = { kupac: "Kupac", dobavljac: "Dobavljač", partner: "Partner", ostalo: "Ostalo" };
/** Day heading in CET (the list is grouped per day): "Danas", "Jučer" or "ponedjeljak, 08. 12.". */
export function dayLabel(iso, now = Date.now()) {
  const key = t => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zagreb" }).format(new Date(t));
  const k = key(iso);
  if (k === key(now)) return "Danas";
  if (k === key(now - 86400000)) return "Jučer";
  const d = new Date(iso);
  // Own names: not every browser ships Bosnian weekday names in Intl.
  const wd = ["nedjelja", "ponedjeljak", "utorak", "srijeda", "četvrtak", "petak", "subota"][
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Zagreb", weekday: "short" }).format(d))];
  const dm = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zagreb", day: "2-digit", month: "2-digit" }).formatToParts(d).reduce((o, x) => (o[x.type] = x.value, o), {});
  return `${wd}, ${dm.day}. ${dm.month}.`;
}
/** Newest-first mails -> [{ day, items }] in the same order. */
export function groupByDay(emails, now = Date.now()) {
  const out = [];
  for (const m of emails || []) {
    const day = dayLabel(m.at, now);
    if (!out.length || out[out.length - 1].day !== day) out.push({ day, items: [] });
    out[out.length - 1].items.push(m);
  }
  return out;
}
/**
 * Where a mail can be opened in the Hub: a client's WhatsApp dossier, a team@ client's mail dossier,
 * or a supplier from "Dobavljači u Yiwuu" (matched by e-mail address).
 */
export function mailLinks(m, suppliers = []) {
  const out = [];
  if (m.conversation_id) out.push({ type: "case", id: m.conversation_id, label: "Dosje kupca" });
  else if (m.kind === "kupac" && m.mailbox === "team" && MAIL_RE.test(m.counterpart_email || "")) out.push({ type: "case", id: mailId(m.counterpart_email), label: "Upit" });
  const addr = String(m.counterpart_email || "").toLowerCase();
  const sup = addr && suppliers.find(s => String(s.email || "").trim().toLowerCase() === addr);
  if (sup) out.push({ type: "dobavljaci", id: sup.id, label: sup.name_en || sup.name_cn || "Dobavljač" });
  return out;
}
/** Local search over a loaded page (the server searches too; this keeps typing instant). */
export function filterMails(list, q = "") {
  const n = q.trim().toLowerCase();
  if (!n) return list;
  return list.filter(m => [m.subject, m.summary, m.counterpart_email, m.counterpart_name].some(v => String(v || "").toLowerCase().includes(n)));
}

/** Filter "Treba moju reakciju" (?s=reakcija), in the case file and in Upiti. */
export const REACT = "reakcija";
/** /china/ = case file, ?v=upiti = all leads, ?v=dobavljaci, ?v=emailovi[&m=box]; ?id=<conversation> opens one case. */
const VIEWS = ["upiti", "dobavljaci", "emailovi"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseRoute(search) {
  const p = new URLSearchParams(search || "");
  const id = p.get("id") || "";
  const v = p.get("v");
  const view = VIEWS.includes(v) ? v : "case";
  const box = MAILBOX_IDS.includes(p.get("m")) ? p.get("m") : "";
  const s = p.get("s");
  return { view, id: UUID.test(id) || /^demo-/.test(id) || isMailId(id) || isManualId(id) ? id : "", status: STATUS_IDS.includes(s) || s === REACT || s === VISIT || s === MANUAL ? s : "", box };
}
export function hrefFor({ view = "case", id = "", status = "", box = "" } = {}) {
  const p = new URLSearchParams();
  if (VIEWS.includes(view)) p.set("v", view);
  if (view === "emailovi" && MAILBOX_IDS.includes(box)) p.set("m", box);
  if (status) p.set("s", status);
  if (id) p.set("id", id);
  const s = p.toString();
  return "/china/" + (s ? "?" + s : "");
}

/** "08. 12. 16:20 CET · 23:20 Shanghai" (Tadija: every time also in Shanghai time). */
export function fmtBoth(iso, { withDate = true } = {}) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d)) return "—";
  const part = (tz, opts) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...opts }).formatToParts(d)
    .reduce((o, x) => (o[x.type] = x.value, o), {});
  const eu = part("Europe/Zagreb", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" });
  const sh = part("Asia/Shanghai", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const tzName = /\+2/.test(eu.timeZoneName || "") ? "CEST" : /\+1/.test(eu.timeZoneName || "") ? "CET" : (eu.timeZoneName || "CET");
  const shDay = sh.day !== eu.day ? `${sh.day}. ${sh.month}. ` : "";
  return `${withDate ? `${eu.day}. ${eu.month}. ` : ""}${eu.hour}:${eu.minute} ${tzName} · ${shDay}${sh.hour}:${sh.minute} Shanghai`;
}

/** "prije 3 h" style age for lists. */
export function ago(iso, now = Date.now()) {
  if (!iso) return "";
  const m = Math.round((now - new Date(iso).getTime()) / 60000);
  if (m < 1) return "upravo";
  if (m < 60) return `prije ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `prije ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "jučer" : `prije ${d} dana`;
}

/** Timeline: WhatsApp milestones + Hub log entries, newest first. */
export function timeline(row, log = []) {
  const ev = [];
  const l = row && row.lead || {};
  if (row && row.created_at && !row.manual) ev.push({ at: row.created_at, who: "WhatsApp AI", text: "Prvi kontakt na WhatsApp +1" });
  if (l.offer_queued_at) ev.push({ at: l.offer_queued_at, who: "WhatsApp AI", text: "Ponuda stavljena u red" });
  if (l.offer_sent_at) ev.push({ at: l.offer_sent_at, who: "WhatsApp AI", text: "Ponuda poslana kupcu" });
  if (l.payment_ready_at) ev.push({ at: l.payment_ready_at, who: "WhatsApp AI", text: `SPREMAN ZA UPLATU${l.agreed_price ? ` · dogovoreno ${l.agreed_price}` : ""}` });
  if (l.lost_at) ev.push({ at: l.lost_at, who: "WhatsApp AI", text: `Izgubljen${l.lost_reason ? `: ${l.lost_reason}` : ""}` });
  for (const e of log) ev.push({ at: e.at, who: actorLabel(e.actor_email), text: describeLog(e) });
  return ev.filter(e => e.at).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
const FIELD = { client_label: "naziv upita", status: "status", note: "napomena", product: "artikl", quantity: "količina", unit: "jedinica", fx_usd_cny: "tečaj RMB/USD",
  price: "cijena", currency: "valuta", moq: "MOQ", chosen: "izabrana", lead_days: "rok (dana)", valid_until: "važi do" };
export function describeLog(e) {
  const what = e.entity === "cn_case_items" ? "Artikl" : e.entity === "cn_quotes" ? "EXW ponuda" : e.entity === "cn_suppliers" ? "Dobavljač" : "Case";
  const d = e.detail || {};
  const free = d.text || d.message || d.summary || d.opis;
  if (typeof free === "string" && free) return free;
  if (e.entity === "cn_cases" && e.action === "insert" && d.kind === MANUAL) return `Ručni upit otvoren: ${d.client_label || ""}`.trim();
  if (e.entity === "cn_cases" && d.needs_tadija) {
    if (d.needs_tadija.poslije === true) return `Crvena zastavica: ${(d.needs_reason && d.needs_reason.poslije) || "treba tvoju reakciju"}`;
    if (d.needs_tadija.poslije === false) return "Zastavica označena riješeno";
  }
  if (e.entity === "cn_offers") {
    if (e.action === "insert") return `PDF ponuda ${d.number || ""} učitana, čeka tvoj pregled`.replace("  ", " ");
    if (e.action === "delete") return `PDF ponuda ${d.number || ""} obrisana`.replace("  ", " ");
    if (d.status) return `PDF ponuda: ${offerStatusLabel(d.status.poslije)}${d.review_note && d.review_note.poslije ? ` · „${d.review_note.poslije}”` : ""}`;
    if (d.storage_path) return "PDF ponuda: nova verzija učitana";
  }
  if (e.entity === "cn_quotes") {
    if (e.action === "insert") return `EXW ponuda dodana: ${fmtPrice(d.price, d.currency)}/kom${confidence(d) === "potvrdeno" ? " · POTVRĐENO" : confidence(d) === "okvirno" ? " · OKVIRNO" : ""}${d.chosen ? " (izabrana)" : ""}`;
    if (e.action === "delete") return `EXW ponuda obrisana: ${fmtPrice(d.price, d.currency)}/kom`;
    if (d.chosen && Object.keys(d).length === 1) return d.chosen.poslije ? "EXW ponuda izabrana" : "EXW ponuda više nije izabrana";
  }
  if (e.entity === "cn_suppliers") {
    if (e.action === "insert") return `Dobavljač dodan: ${d.name_en || d.name_cn || ""}`;
    if (e.action === "delete") return `Dobavljač obrisan: ${d.name_en || d.name_cn || ""}`;
    if (d.bank_status && d.bank_status.poslije === "approved") return "Bankovni račun ODOBREN";
    if (d.bank_account || d.bank_holder || d.bank_name || d.bank_swift) return "UPOZORENJE: bankovni račun promijenjen, čeka odobrenje";
  }
  if (e.action === "insert") return e.entity === "cn_case_items" ? `Artikl dodan: ${d.product || ""}${d.quantity ? ` × ${d.quantity} ${d.unit || ""}` : ""}`.trim() : "Case otvoren u Hubu";
  if (e.action === "delete") return e.entity === "cn_case_items" ? `Artikl obrisan: ${d.product || ""}` : "Case obrisan";
  const parts = Object.entries(d).filter(([k]) => !/^needs_/.test(k)).map(([k, v]) => {
    if (k === "status") return `status: ${v.prije ? statusLabel(v.prije) : "automatski"} → ${v.poslije ? statusLabel(v.poslije) : "automatski"}`;
    if (k === "note") return "napomena izmijenjena";
    return `${FIELD[k] || k}: ${v.prije ?? "—"} → ${v.poslije ?? "—"}`;
  });
  return `${what} · ${parts.join(", ") || "izmjena"}`;
}

/** Item quantity input: "2 000", "2.000", "2000,5" -> number or null. */
export function parseQty(v) {
  const s = String(v ?? "").trim().replace(/\s/g, "");
  if (!s) return null;
  const n = Number(/^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : NaN;
}

// ---------- F2: dobavljači, EXW ponude, kalkulacija ----------
/** Tadija 08.12.: +10 % is hidden in the product price; quality control is billed afterwards on a separate invoice:
 *  5 % below 20,000 USD, 4 % from 20,000 USD. Base for QC and for the threshold = goods value for the customer (with the 10 %). */
export const MARGIN = 0.10;
export const QC_THRESHOLD_USD = 20000;
export const qcRate = goodsUsd => (goodsUsd >= QC_THRESHOLD_USD ? 0.04 : 0.05);
const r2 = n => Math.round(n * 100) / 100;

/** Unit price in USD. CNY needs the case rate (RMB per 1 USD). */
export function toUsd(price, currency, fx) {
  const p = Number(price);
  if (!(p > 0)) return null;
  if (currency === "USD") return p;
  const f = Number(fx);
  return f > 0 ? p / f : null;
}

/**
 * Calculation for one case from its items and EXW quotes (the chosen quote per item, else the cheapest).
 * Returns per-line numbers and totals in USD, plus warnings (missing quote / quantity / rate, unapproved bank account).
 */
export function calc({ items = [], quotes = [], suppliers = [], fx = null } = {}) {
  const sup = new Map(suppliers.map(s => [s.id, s]));
  const warnings = [];
  const lines = items.map(it => {
    const qs = quotes.filter(q => q.item_id === it.id);
    const cheapest = list => [...list].sort((a, b) => (toUsd(a.price, a.currency, fx) ?? Infinity) - (toUsd(b.price, b.currency, fx) ?? Infinity))[0] || null;
    const pick = qs.find(q => q.chosen) || cheapest(qs.filter(q => confidence(q) === "potvrdeno")) || cheapest(qs);
    const qty = Number(it.quantity) > 0 ? Number(it.quantity) : null;
    const unitUsd = pick ? toUsd(pick.price, pick.currency, fx) : null;
    const s = pick ? sup.get(pick.supplier_id) : null;
    const line = { item: it, quote: pick, chosen: !!(pick && pick.chosen), supplier: s || null, quotes: qs.length, qty, unitUsd,
      costUsd: unitUsd != null && qty != null ? unitUsd * qty : null };
    line.unitCustomerUsd = unitUsd != null ? unitUsd * (1 + MARGIN) : null;
    if (!qs.length) warnings.push(`${it.product}: nema EXW ponude`);
    else if (unitUsd == null) warnings.push(`${it.product}: upiši tečaj RMB/USD`);
    if (qty == null) warnings.push(`${it.product}: nema količine`);
    if (pick && pick.moq && qty != null && qty < Number(pick.moq)) warnings.push(`${it.product}: količina ${qty} je ispod MOQ ${pick.moq}`);
    if (pick && confidence(pick) === "okvirno") warnings.push(`${it.product}: cijena je OKVIRNA, nije potvrđena kod prodavača`);
    if (s && s.bank_status !== "approved") warnings.push(`${it.product}: račun dobavljača ${supplierName(s)} nije odobren`);
    return line;
  });
  const complete = lines.length > 0 && lines.every(l => l.costUsd != null);
  const cost = lines.reduce((sum, l) => sum + (l.costUsd || 0), 0);
  const goods = cost * (1 + MARGIN);
  const rate = qcRate(goods);
  const qc = goods * rate;
  return {
    lines, warnings, complete,
    costUsd: r2(cost),                 // nabavna, zbir EXW Yiwu
    goodsUsd: r2(goods),               // cijena robe za kupca (+10 % skriveno)
    marginUsd: r2(goods - cost),       // naša zarada na robi
    qcRate: rate,                      // 0.05 ili 0.04
    qcUsd: r2(qc),                     // kontrola kvalitete, odvojen račun
    oursUsd: r2(goods - cost + qc),    // ukupno ostaje nama
    customerUsd: r2(goods + qc),       // kupac plaća ukupno (roba + QC)
  };
}

export const supplierName = s => (s ? [s.name_en, s.name_cn].filter(Boolean).join(" · ") || "Bez imena" : "—");
export const BANK = { none: "Nema računa", pending: "Račun čeka odobrenje", approved: "Račun odobren" };
/** 统一社会信用代码: 18 characters, no I, O, S, V, Z. Empty is allowed. */
export const validUscc = v => !v || /^[0-9A-HJ-NP-RTUW-Y]{18}$/.test(v);
export const SOURCES = [["market", "Tržnica (štand)"], ["yiwugo", "Yiwugo"], ["1688", "1688"], ["alibaba", "Alibaba"], ["made_in_china", "Made-in-China"],
  ["wechat", "WeChat"], ["email", "Email"], ["sourcing", "sourcing@ mail"], ["other", "Drugo"]];
/** The quote agent (agent-ponude) writes POTVRĐENO or OKVIRNO in the note. */
export function confidence(q) {
  const n = String(q && q.note || "");
  if (/POTVR[ĐD]ENO/i.test(n)) return "potvrdeno";
  if (/OKVIRNO/i.test(n)) return "okvirno";
  return "";
}
export const AGENT = "agent-ponude";
export const actorLabel = a => (!a ? "Agent / sistem" : a === AGENT ? "Agent za ponude" : a);

export function fmtUsd(n, maxDigits = 2) {
  if (n == null || !Number.isFinite(n)) return "—";
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: maxDigits });
}
export function fmtPrice(n, currency) {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  const v = Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return currency === "USD" ? "$" + v : "¥" + v;
}

// ---------- Dobavljači: one directory for every source ----------
/** Where a supplier can be found. Market, WeChat and email live in their own columns; online shops in `links`. */
export const SUPPLIER_SOURCES = [
  { id: "market", label: "Yiwu tržnica" }, { id: "1688", label: "1688.com" }, { id: "alibaba", label: "Alibaba" },
  { id: "yiwugo", label: "Yiwugo" }, { id: "made_in_china", label: "Made-in-China" }, { id: "wechat", label: "WeChat" },
  { id: "email", label: "Email" }, { id: "other", label: "Ostalo" },
];
export const LINK_KINDS = ["1688", "alibaba", "yiwugo", "made_in_china", "other"];
export const sourceLabel = id => (SUPPLIER_SOURCES.find(x => x.id === id) || { label: id || "" }).label;
export const SUPPLIER_TYPE = { tvornica: "Tvornica", trgovac: "Trgovac" };
const QUOTE_TO_SOURCE = { market: "market", yiwugo: "yiwugo", 1688: "1688", alibaba: "alibaba", made_in_china: "made_in_china", wechat: "wechat", email: "email", sourcing: "email", other: "other" };

/** All sources of one supplier, in directory order: its own fields plus the sources of its quotes. */
export function supplierSources(s, quoteSources = []) {
  const set = new Set();
  if (!s) return [];
  if (s.market || s.stand || s.entrance) set.add("market");
  for (const l of Array.isArray(s.links) ? s.links : []) if (l && l.kind) set.add(l.kind);
  if (s.wechat) set.add("wechat");
  if (s.email) set.add("email");
  for (const q of quoteSources) if (QUOTE_TO_SOURCE[q]) set.add(QUOTE_TO_SOURCE[q]);
  return SUPPLIER_SOURCES.map(x => x.id).filter(id => set.has(id));
}
/** supplier_id → [quote source, …] from rows { supplier_id, source }. */
export function quoteSourceMap(rows = []) {
  const m = {};
  for (const r of rows) (m[r.supplier_id] = m[r.supplier_id] || new Set()).add(r.source);
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v]]));
}
/** Goods categories as typed ("Okovi, šarke; klizači") → distinct tokens for the filter. */
export function categoryTokens(list = []) {
  const seen = new Map();
  for (const s of list) for (const t of String(s.category || "").split(/[,;/]+/)) {
    const v = t.trim(); if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "bs"));
}
export function sourceCounts(list = [], qsrc = {}) {
  const c = { "": list.length };
  for (const s of list) for (const id of supplierSources(s, qsrc[s.id])) c[id] = (c[id] || 0) + 1;
  return c;
}
export function filterSuppliers(list, f = "", qsrc = {}) {
  const { q = "", source = "", cat = "", ver = "" } = typeof f === "string" ? { q: f } : f;
  const n = q.trim().toLowerCase(), c = cat.trim().toLowerCase();
  return list.filter(s =>
      (!n || [s.name_cn, s.name_en, s.uscc, s.market, s.stand, s.entrance, s.category, s.contact_name, s.wechat, s.phone, s.email,
        ...(Array.isArray(s.links) ? s.links.flatMap(l => [l.url, l.name]) : [])].some(v => String(v || "").toLowerCase().includes(n)))
      && (!source || supplierSources(s, qsrc[s.id]).includes(source))
      && (!c || String(s.category || "").split(/[,;/]+/).some(t => t.trim().toLowerCase() === c))
      && (!ver || (ver === "da") === !!s.verified))
    .sort((a, b) => (a.bank_status === "pending" ? -1 : 0) - (b.bank_status === "pending" ? -1 : 0) || supplierName(a).localeCompare(supplierName(b)));
}
/** Shop URLs compare without scheme, www, query and trailing slash. */
export function normUrl(u) {
  const v = String(u || "").trim().toLowerCase();
  if (!v) return "";
  return v.replace(/^https?:\/\//, "").replace(/^www\.|^m\./, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
}
export const validShopUrl = u => !u || /^https?:\/\/[^\s]+$/i.test(String(u).trim());
/** Other suppliers that look like the same one (same shop link, email, WeChat or stand), so it is not entered twice. */
export function findDuplicates(row, list = [], selfId = null) {
  const urls = new Set((row.links || []).map(l => normUrl(l.url)).filter(Boolean));
  const em = String(row.email || "").trim().toLowerCase(), wc = String(row.wechat || "").trim().toLowerCase();
  const st = String(row.stand || "").replace(/\s/g, "").toLowerCase();
  const out = [];
  for (const s of list) {
    if (s.id === selfId) continue;
    const why = [];
    if ((s.links || []).some(l => urls.has(normUrl(l.url)))) why.push("isti link");
    if (em && String(s.email || "").trim().toLowerCase() === em) why.push("isti email");
    if (wc && String(s.wechat || "").trim().toLowerCase() === wc) why.push("isti WeChat");
    if (st && String(s.stand || "").replace(/\s/g, "").toLowerCase() === st) why.push("isti štand");
    if (why.length) out.push({ supplier: s, why });
  }
  return out;
}
/** Newest first; cases (dossiers) where the supplier appears, once each. */
export function supplierHistory(quotes = []) {
  const sorted = [...quotes].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const cases = new Map();
  for (const q of sorted) if (q.conversation_id && !cases.has(q.conversation_id))
    cases.set(q.conversation_id, { conversation_id: q.conversation_id, products: new Set(), at: q.created_at, chosen: false });
  for (const q of sorted) { const c = cases.get(q.conversation_id); if (c) { if (q.product) c.products.add(q.product); c.chosen = c.chosen || !!q.chosen; } }
  return { quotes: sorted, cases: [...cases.values()].map(c => ({ ...c, products: [...c.products] })) };
}
