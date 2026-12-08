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

export function statusCounts(rows) {
  const out = Object.fromEntries(STATUS_IDS.map(id => [id, 0]));
  for (const r of rows) if (r.status in out) out[r.status]++;
  return out;
}

export function filterRows(rows, { status = "", q = "" } = {}) {
  const needle = q.trim().toLowerCase();
  return rows.filter(r => (!status || r.status === status) &&
    (!needle || [r.name, r.phone, r.country, r.product, r.contact && r.contact.email].some(v => String(v || "").toLowerCase().includes(needle))))
    .sort((a, b) => String(b.last_at || "").localeCompare(String(a.last_at || "")));
}

/** /china/ = case file, /china/?v=upiti = all leads, ?id=<conversation> opens one case. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function parseRoute(search) {
  const p = new URLSearchParams(search || "");
  const id = p.get("id") || "";
  const view = p.get("v") === "upiti" ? "upiti" : "case";
  return { view, id: UUID.test(id) || /^demo-/.test(id) ? id : "", status: STATUS_IDS.includes(p.get("s")) ? p.get("s") : "" };
}
export function hrefFor({ view = "case", id = "", status = "" } = {}) {
  const p = new URLSearchParams();
  if (view === "upiti") p.set("v", "upiti");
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
  if (row && row.created_at) ev.push({ at: row.created_at, who: "WhatsApp AI", text: "Prvi kontakt na WhatsApp +1" });
  if (l.offer_queued_at) ev.push({ at: l.offer_queued_at, who: "WhatsApp AI", text: "Ponuda stavljena u red" });
  if (l.offer_sent_at) ev.push({ at: l.offer_sent_at, who: "WhatsApp AI", text: "Ponuda poslana kupcu" });
  if (l.payment_ready_at) ev.push({ at: l.payment_ready_at, who: "WhatsApp AI", text: `SPREMAN ZA UPLATU${l.agreed_price ? ` · dogovoreno ${l.agreed_price}` : ""}` });
  if (l.lost_at) ev.push({ at: l.lost_at, who: "WhatsApp AI", text: `Izgubljen${l.lost_reason ? `: ${l.lost_reason}` : ""}` });
  for (const e of log) ev.push({ at: e.at, who: e.actor_email || "Hub", text: describeLog(e) });
  return ev.filter(e => e.at).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}
const FIELD = { status: "status", note: "napomena", product: "artikl", quantity: "količina", unit: "jedinica" };
export function describeLog(e) {
  const what = e.entity === "cn_case_items" ? "Artikl" : "Case";
  const d = e.detail || {};
  if (e.action === "insert") return e.entity === "cn_case_items" ? `Artikl dodan: ${d.product || ""}${d.quantity ? ` × ${d.quantity} ${d.unit || ""}` : ""}`.trim() : "Case otvoren u Hubu";
  if (e.action === "delete") return e.entity === "cn_case_items" ? `Artikl obrisan: ${d.product || ""}` : "Case obrisan";
  const parts = Object.entries(d).map(([k, v]) => {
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
