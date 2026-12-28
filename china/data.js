// TADEX CHINA data layer.
// Real: WhatsApp +1 data and the tadija@ / team@ / sourcing@ mail log (tadex-clients) READ-ONLY through /sbc/hub-china-read (checks is_admin server-side);
//       Tadija's own additions in tadex-hub tables cn_cases, cn_case_items, cn_log (RLS is_admin; supabase/tadex-china.sql).
// Preview (?preview=admin on a local server without config): in-memory demo data. All names/numbers are invented.
import { hubDb, previewMode, accessToken } from "/auth.js";
import { offerReviewComment } from "./model.js";

const READ_FN = "/sbc/hub-china-read";
// The only Hub writes into tadex-clients: clear the red flag, save a comment / AI instruction (admin-checked server-side).
const WRITE_FN = "/sbc/hub-china-write";

// The WhatsApp AI writes "unknown" / "n/a" for fields it does not know yet; show them as empty.
const BLANK = /^(unknown|n\/?a|none|null|-|—|nepoznato)$/i;
export function cleanLead(row) {
  if (!row || typeof row !== "object") return row;
  for (const part of [row.lead, row.contact]) {
    if (!part) continue;
    for (const [k, v] of Object.entries(part)) if (typeof v === "string" && BLANK.test(v.trim())) part[k] = null;
  }
  return row;
}

/** Where a quote's case opens in the Hub: the WhatsApp conversation, or "r:<case id>" for a manual inquiry. */
/** Private bucket with the PDF offers (supabase/tadex-china-offers.sql). Signed links live 15 min. */
export const OFFER_BUCKET = "cn-ponude";
const OFFER_URL_SECONDS = 900;

const dossierOf = c => (!c ? null : c.conversation_id || (c.kind === "rucni" ? "r:" + c.id : null));

function real() {
  const db = () => hubDb();
  const must = ({ data, error }) => { if (error) throw error; return data; };
  async function wa(params) {
    const token = await accessToken();
    if (!token) throw Object.assign(new Error("Unauthorized"), { code: "401" });
    const r = await fetch(`${READ_FN}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (r.status === 403 || r.status === 401) throw Object.assign(new Error("permission denied"), { code: "42501" });
    if (!r.ok) throw new Error(`WhatsApp podaci: ${r.status}`);
    return r.json();
  }
  async function waWrite(payload) {
    const token = await accessToken();
    if (!token) throw Object.assign(new Error("Unauthorized"), { code: "401" });
    const r = await fetch(WRITE_FN, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload), cache: "no-store" });
    if (r.status === 403 || r.status === 401) throw Object.assign(new Error("permission denied"), { code: "42501" });
    if (!r.ok) throw new Error(`WhatsApp podaci: ${r.status}`);
    return r.json();
  }
  return {
    demo: false,
    async resolveFlag(conversationId) { await waWrite({ action: "resolve", id: conversationId }); },
    async addComment(conversationId, { kind, body, resolve = false }) { return (await waWrite({ action: "comment", id: conversationId, kind, body, resolve })).comment; },
    // For the 72 h "no confirmed price" rule: which cases already have a POTVRĐENO quote.
    async listQuoteNotes() { return must(await (await db()).from("cn_quotes").select("case_id, note").limit(20000)); },
    async listLeads() { return (await this.listInbox()).leads; },
    // WhatsApp leads + team@ mail grouped per client address (metadata + short summary only).
    async listInbox() { const r = await wa({ view: "leads" }); return { leads: (r.leads || []).map(cleanLead), mail: r.mail || [] }; },
    async getCase(id) { return cleanLead((await wa({ view: "case", id })).case); },
    async getMail(email) {
      try { return (await wa({ view: "mail", email })).mail; }
      catch (e) { if (/: 404$/.test(e.message)) return null; throw e; }
    },
    // "Emailovi": one page (60) of the mail log, newest first; box = tadija|team|sourcing, before = cursor.
    async listEmails({ box = "", q = "", before = "" } = {}) {
      const p = { view: "emails" };
      if (box) p.box = box; if (q) p.q = q; if (before) p.before = before;
      const r = await wa(p);
      return { emails: r.emails || [], counts: r.counts || {}, more: !!r.more };
    },
    async listCases() { return must(await (await db()).from("cn_cases").select("*").limit(5000)); },
    async ensureCase(conversationId) {
      const found = must(await (await db()).from("cn_cases").select("*").eq("conversation_id", conversationId).maybeSingle());
      if (found) return found;
      return must(await (await db()).from("cn_cases").insert({ conversation_id: conversationId }).select().single());
    },
    async updateCase(id, changes) { return must(await (await db()).from("cn_cases").update(changes).eq("id", id).select().single()); },
    // Ručni upiti: case without a WhatsApp conversation; flag and comments live in tadex-hub (cn_cases.needs_*, cn_case_comments).
    async createManualCase({ client_label, note = "" }) { return must(await (await db()).from("cn_cases").insert({ kind: "rucni", client_label, note }).select().single()); },
    async resolveCaseFlag(caseId) { return this.updateCase(caseId, { needs_tadija: false, needs_resolved_at: new Date().toISOString() }); },
    async listCaseComments(caseId) { return must(await (await db()).from("cn_case_comments").select("*").eq("case_id", caseId).order("created_at", { ascending: false }).limit(200)); },
    async addCaseComment(caseId, { kind, body, resolve = false, author = null }) {
      const c = must(await (await db()).from("cn_case_comments").insert({ case_id: caseId, kind, body: String(body || "").trim(), author, resolved_flag: !!resolve }).select().single());
      if (resolve) await this.resolveCaseFlag(caseId);
      return c;
    },
    // PDF ponude kupcima: agent-ponude uploads (service role), Tadija approves or sends back here; comment -> cn_case_comments (uputa).
    async listPendingOffers() { return must(await (await db()).from("cn_offers").select("id, case_id, number, status, created_at").eq("status", "ceka_pregled").limit(2000)); },
    async listOffers(caseId) { return must(await (await db()).from("cn_offers").select("*").eq("case_id", caseId).order("created_at", { ascending: false })); },
    async offerUrl(offer) {
      const { data, error } = await (await db()).storage.from(OFFER_BUCKET).createSignedUrl(offer.storage_path, OFFER_URL_SECONDS);
      if (error) throw error;
      return data.signedUrl;
    },
    async reviewOffer(offer, { decision, note = "", author = null }) {
      const text = String(note || "").trim();
      const row = must(await (await db()).from("cn_offers").update({ status: decision, review_note: text || null }).eq("id", offer.id).select().single());
      await this.addCaseComment(offer.case_id, { kind: "uputa", body: offerReviewComment(offer, decision, text), author });
      return row;
    },
    async listItems(caseId) { return must(await (await db()).from("cn_case_items").select("*").eq("case_id", caseId).order("sort").order("created_at")); },
    async addItem(row) { return must(await (await db()).from("cn_case_items").insert(row).select().single()); },
    async deleteItem(id) { must(await (await db()).from("cn_case_items").delete().eq("id", id).select("id")); },
    async listLog(caseId) { return must(await (await db()).from("cn_log").select("*").eq("case_id", caseId).order("at", { ascending: false }).limit(300)); },
    // F2
    async listSuppliers() { return must(await (await db()).from("cn_suppliers").select("*").order("name_en").limit(5000)); },
    async saveSupplier(row, id) {
      const d = await db();
      return must(await (id ? d.from("cn_suppliers").update(row).eq("id", id) : d.from("cn_suppliers").insert(row)).select().single());
    },
    async approveBank(id) { return must(await (await db()).rpc("cn_approve_bank", { p_id: id })); },
    async supplierLog(id) { return must(await (await db()).from("cn_log").select("*").eq("entity", "cn_suppliers").eq("entity_id", id).order("at", { ascending: false }).limit(100)); },
    async listQuotes(caseId) { return must(await (await db()).from("cn_quotes").select("*").eq("case_id", caseId).order("created_at")); },
    async countQuotesBySupplier() { return must(await (await db()).from("cn_quotes").select("supplier_id, source").limit(20000)); },
    async supplierQuotes(id) {
      const rows = must(await (await db()).from("cn_quotes")
        .select("id, price, currency, moq, note, chosen, source, product_url, created_at, cn_case_items(product, unit), cn_cases(id, conversation_id, kind)")
        .eq("supplier_id", id).order("created_at", { ascending: false }).limit(60));
      return rows.map(({ cn_case_items: it, cn_cases: c, ...q }) => ({ ...q, product: it ? it.product : "", unit: it ? it.unit : "", conversation_id: dossierOf(c) }));
    },
    async addQuote(row) { return must(await (await db()).from("cn_quotes").insert(row).select().single()); },
    async deleteQuote(id) { must(await (await db()).from("cn_quotes").delete().eq("id", id).select("id")); },
    async chooseQuote(itemId, quoteId) {
      const d = await db();
      must(await d.from("cn_quotes").update({ chosen: false }).eq("item_id", itemId).eq("chosen", true).select("id"));
      if (quoteId) must(await d.from("cn_quotes").update({ chosen: true }).eq("id", quoteId).select("id"));
    },
  };
}

// ---------- demo (invented, never real clients) ----------
function demo() {
  const H = 3600000, now = Date.now();
  const iso = h => new Date(now - h * H).toISOString();
  const conv = (n) => `demo-${n}`;
  const leads = [
    { conversation_id: conv(1), conv_status: "tadija", created_at: iso(140), last_inbound_at: iso(2), last_outbound_at: iso(1.5),
      contact: { wa_id: "+385 99 000 0001", full_name: "Ivana Primjer", email: "ivana@example.com", country: "Hrvatska", city: "Split", source: "Instagram @tadijainchina", newsletter_consent: "yes" },
      lead: { segment: "mala trgovina", budget_range: "1.000–3.000 EUR", urgency: "ovaj mjesec", shipping: "zbirni kontejner", country: "Hrvatska", product: "Šarke 3D sa usporivačem", quantity: "2.000 kom", language: "hr", score: 82,
        summary: "Ima radnju s okovom u Splitu. Traži 3D šarke sa usporivačem, 2.000 kom, i klizače 500 mm. Želi EXW Yiwu + prijevoz do Splita. Prihvatio cijenu iz ponude, pita za uplatu.",
        offer_status: "sent", offer_queued_at: iso(100), offer_sent_at: iso(90), offer_note: "Ponuda #DEMO-01, 3 artikla", agreed_price: "1.480 EUR", payment_ready_at: iso(3), updated_at: iso(3) } },
    { conversation_id: conv(2), conv_status: "ai", created_at: iso(200), last_inbound_at: iso(20), last_outbound_at: iso(20),
      contact: { wa_id: "+49 151 0000 0002", full_name: "Jonas Beispiel", email: "jonas@example.com", country: "Njemačka", city: "Köln", source: "tadexchina.com", newsletter_consent: "no" },
      lead: { segment: "e-commerce", budget_range: "5.000+ EUR", urgency: "2 mjeseca", country: "Njemačka", product: "Svjetleći kamenčići 14 mm", quantity: "50 kg", language: "en", score: 74,
        summary: "Online shop za dekor. Traži svjetleće kamenčiće (stroncij-aluminat), 50 kg, više boja. Dogovorena cijena, čeka predračun.",
        offer_status: "sent", offer_sent_at: iso(150), agreed_price: "2.950 EUR", payment_ready_at: iso(26), updated_at: iso(26) } },
    { conversation_id: conv(3), conv_status: "ai", created_at: iso(60),
      flag: { on: true, reason: "Kupac pita može li doći u Yiwu 15. 1. i treba li mu pomoć s vizom (DOLAZAK).", since: iso(4), source: "router", resolved_at: null }, last_inbound_at: iso(5), last_outbound_at: iso(5),
      contact: { wa_id: "+387 61 000 0003", full_name: "Emir Test", country: "BiH", source: "TikTok" },
      lead: { product: "Autići od kockica (generički)", quantity: "500 kutija", country: "BiH", score: 55, visit_china: "yes", visit_when: "15. 1. 2027.", visit_people: "2", summary: "Igračke za radnju. Ponuda poslana, razmišlja.", offer_status: "sent", offer_sent_at: iso(30) } },
    { conversation_id: conv(4), conv_status: "ai", created_at: iso(9), last_inbound_at: iso(8), last_outbound_at: iso(8),
      contact: { wa_id: "+43 660 000 0004", profile_name: "Lena", country: "Austrija", source: "Facebook" },
      lead: { product: "Bežični kontroleri PC", quantity: "", score: 30, visit_china: "maybe", visit_when: "unknown", summary: "Tek se javila, AI pita za količinu i email.",
        handover: true, handover_reason: "traži uzorak poslan u Beč prije narudžbe", updated_at: iso(7) } },
    { conversation_id: conv(5), conv_status: "closed", created_at: iso(400), last_inbound_at: iso(300), last_outbound_at: iso(290),
      contact: { wa_id: "+382 68 000 0005", full_name: "Marko Uzorak", country: "Crna Gora" },
      lead: { product: "LED high bay", quantity: "100 kom", lost_at: iso(280), lost_reason: "našao lokalno" } },
  ];
  const messages = {
    [conv(1)]: [
      ["in", "client", "Pozdrav, trebaju mi šarke 3D sa usporivačem, oko 2000 komada, i klizači 500 mm.", 140],
      ["out", "ai", "Pozdrav Ivana! Možemo to nabaviti direktno s tržnice u Yiwuu. Za koji grad je dostava i na koji email da pošaljemo ponudu?", 139.9],
      ["in", "client", "Split. ivana@example.com", 139],
      ["out", "ai", "Hvala! Skupljamo 2–3 potvrđene EXW ponude prodavača i javljamo se s ponudom.", 138.9],
      ["out", "ai", "Ponuda je poslana na email. Ukupno s prijevozom do Splita: 1.480 EUR.", 90],
      ["in", "client", "Odgovara mi. Kako da uplatim?", 3],
      ["out", "ai", "Super! Javljam kolegi da pripremi predračun za uplatu. Hvala na povjerenju.", 2.9],
    ],
    [conv(2)]: [["in", "client", "Hi, I need glow-in-the-dark pebbles, 50 kg, mixed colours.", 200], ["out", "ai", "Hi Jonas! Sure, we source those in Yiwu. Size and colours?", 199.9], ["in", "client", "Price is fine, please send the proforma.", 26]],
  };
  // team@ mails (invented). Matched to Ivana by e-mail; Petra wrote only by mail, so she becomes her own "email" row.
  const mails = [
    { id: "m1", direction: "out", counterpart_email: "ivana@example.com", counterpart_name: "Ivana Primjer", subject: "Ponuda #DEMO-01 · šarke i klizači",
      summary: "Poslana ponuda s 3 artikla i prijevozom do Splita, ukupno 1.480 EUR. Rok isporuke 35 dana od uplate.", at: iso(89), thread_url: "https://mail.google.com/" },
    { id: "m2", direction: "in", counterpart_email: "ivana@example.com", counterpart_name: "Ivana Primjer", subject: "Re: Ponuda #DEMO-01 · šarke i klizači",
      summary: "Pita može li R1 račun na firmu i da li su klizači s potpunim izvlačenjem.", at: iso(60), thread_url: "https://mail.google.com/" },
    { id: "m3", direction: "in", counterpart_email: "petra@example.org", counterpart_name: "Petra Uzorak", subject: "Upit: staklene vaze za cvjećaru",
      summary: "Cvjećara iz Zagreba traži 300 staklenih vaza u 3 veličine, pita za cijenu s dostavom.", at: iso(30), thread_url: "https://mail.google.com/" },
    { id: "m4", direction: "out", counterpart_email: "petra@example.org", counterpart_name: "Petra Uzorak", subject: "Re: Upit: staklene vaze za cvjećaru",
      summary: "Zahvalili na upitu, tražimo fotografije i dimenzije vaza; ponuda za 2–3 dana.", at: iso(28), thread_url: "https://mail.google.com/" },
  ];
  // Other mailboxes for "Emailovi" (invented): sourcing@ with suppliers, tadija@ with a partner.
  const box = (m, mailbox, kind, extra = {}) => ({ mailbox, kind, conversation_id: null, ...m, ...extra });
  const allMails = () => [
    ...mails.map(m => box(m, "team", "kupac", m.counterpart_email === "ivana@example.com" ? { conversation_id: conv(1) } : {})),
    box({ id: "s1", direction: "out", counterpart_email: "sales@yiwu-primjer.example", counterpart_name: "Yiwu Primjer Hardware", subject: "Inquiry: 3D soft-close hinges, 2,000 pcs",
      summary: "Pitali EXW cijenu za 2.000 kom 3D šarki sa usporivačem i klizače 500 mm, rok i MOQ.", at: iso(120), thread_url: "https://mail.google.com/" }, "sourcing", "dobavljac"),
    box({ id: "s2", direction: "in", counterpart_email: "sales@yiwu-primjer.example", counterpart_name: "Yiwu Primjer Hardware", subject: "Re: Inquiry: 3D soft-close hinges, 2,000 pcs",
      summary: "Prodavač javlja EXW 4,2 RMB/kom za šarke, MOQ 500, isporuka 7 dana; klizače nudi u drugoj poruci.", at: iso(26), thread_url: "https://mail.google.com/" }, "sourcing", "dobavljac"),
    box({ id: "s3", direction: "in", counterpart_email: "export@lumen-demo.example", counterpart_name: "Lumen Demo Factory", subject: "Quotation glow pebbles 14 mm",
      summary: "Tvornica šalje ponudu za svjetleće kamenčiće 14 mm, 68 RMB/kg, MOQ 10 kg; u prilogu PDF ponuda.", at: iso(4), thread_url: "https://mail.google.com/" }, "sourcing", "dobavljac"),
    box({ id: "t1", direction: "in", counterpart_email: "ops@demo-freight.example", counterpart_name: "Demo Freight d.o.o.", subject: "Zbirni kontejner Ningbo–Rijeka, siječanj",
      summary: "Špediter nudi mjesto u zbirnom kontejneru Ningbo–Rijeka za siječanj i pita za volumen robe.", at: iso(1.2), thread_url: "https://mail.google.com/" }, "tadija", "partner"),
    box({ id: "t2", direction: "out", counterpart_email: "ops@demo-freight.example", counterpart_name: "Demo Freight d.o.o.", subject: "Re: Zbirni kontejner Ningbo–Rijeka, siječanj",
      summary: "Javili smo okvirno 6 m³ i zamolili konačnu cijenu do Splita.", at: iso(0.6), thread_url: "https://mail.google.com/" }, "tadija", "partner"),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const groups = () => {
    const by = new Map();
    for (const m of [...mails].sort((a, b) => b.at.localeCompare(a.at))) {
      const g = by.get(m.counterpart_email);
      if (!g) by.set(m.counterpart_email, { email: m.counterpart_email, name: m.counterpart_name, count: 1, contact_id: null, last_at: m.at, last_direction: m.direction, last_subject: m.subject, first_at: m.at });
      else { g.count++; g.first_at = m.at; }
    }
    return [...by.values()];
  };
  const state = { cases: [], items: [], log: [], quotes: [], comments: [
    { id: "demo-cm-1", conversation_id: conv(1), kind: "komentar", body: "Dobar kupac, R1 račun na firmu je OK.", author: "admin@example.com", resolved_flag: false, created_at: iso(50) },
  ], suppliers: [
    { id: "demo-sup-1", name_cn: "义乌市示例五金商行", name_en: "Yiwu Primjer Hardware", uscc: "91330782MA2DEM001X", market: "Yiwu International Trade City, District 2", stand: "2-1-10001",
      category: "Okovi, šarke, klizači", contact_name: "Ms. Demo", phone: "+86 138 0000 0001", wechat: "demo_hardware", email: "sales@yiwu-primjer.example", note: "Izmišljen dobavljač za demo.",
      bank_holder: "Yiwu Primjer Hardware", bank_name: "Demo Bank Yiwu", bank_account: "6222 0000 0000 1111", bank_swift: "DEMOCNBJ", bank_status: "approved", bank_prev: null,
      bank_approved_at: iso(300), bank_approved_by: "admin@example.com", created_at: iso(400),
      entrance: "Ulaz 3", supplier_type: "trgovac", verified: true,
      links: [{ kind: "1688", url: "https://shop-primjer.1688.com", name: "义乌示例五金 1688 店", type: "trgovac", rating: "4.7", years: 6 }] },
    { id: "demo-sup-2", name_cn: "义乌市样品塑料厂", name_en: "Yiwu Uzorak Plastics", uscc: null, market: "Yiwu International Trade City, District 2", stand: "2-3-20002",
      category: "Okovi", contact_name: "Mr. Test", phone: "", wechat: "demo_plastics", email: "", note: "",
      bank_holder: "Yiwu Uzorak Plastics", bank_name: "Demo Bank", bank_account: "6222 0000 0000 2222", bank_swift: "", bank_status: "pending",
      bank_prev: { bank_holder: "Yiwu Uzorak Plastics", bank_name: "Demo Bank", bank_account: "6222 0000 0000 9999", bank_swift: "", approved_at: iso(200), approved_by: "admin@example.com" },
      bank_approved_at: null, bank_approved_by: null, created_at: iso(350), entrance: "", supplier_type: "tvornica", verified: false, links: [] },
    { id: "demo-sup-3", name_cn: "宁波样例灯饰有限公司", name_en: "Lumen Demo Factory", uscc: null, market: "", stand: "", entrance: "",
      category: "Rasvjeta; Svjetleći kamenčići", contact_name: "Ms. Lumen", phone: "", wechat: "", email: "export@lumen-demo.example", note: "Izmišljena tvornica za demo.",
      bank_holder: "", bank_name: "", bank_account: "", bank_swift: "", bank_status: "none", bank_prev: null, bank_approved_at: null, bank_approved_by: null, created_at: iso(120),
      supplier_type: "tvornica", verified: false,
      links: [{ kind: "alibaba", url: "https://lumen-demo.en.alibaba.example", name: "Lumen Demo Factory", type: "tvornica", rating: "4.9", years: 11 },
        { kind: "made_in_china", url: "https://lumen-demo.made-in-china.example", name: "", type: "tvornica", rating: "", years: null }] },
    { id: "demo-sup-4", name_cn: "义乌样本饰品店", name_en: "Yiwu Demo Accessories", uscc: null, market: "", stand: "", entrance: "",
      category: "Nakit", contact_name: "", phone: "", wechat: "demo_jewel", email: "", note: "",
      bank_holder: "", bank_name: "", bank_account: "", bank_swift: "", bank_status: "none", bank_prev: null, bank_approved_at: null, bank_approved_by: null, created_at: iso(60),
      supplier_type: "trgovac", verified: false, links: [{ kind: "yiwugo", url: "https://www.yiwugo.example/shop/demo", name: "Demo Accessories", type: "trgovac", rating: "", years: 3 }] },
  ] };
  const uid = () => crypto.randomUUID();
  function log(entity, action, row, detail) {
    state.log.push({ id: state.log.length + 1, at: new Date().toISOString(), actor_email: "admin@example.com", entity, entity_id: row.id,
      case_id: entity === "cn_cases" ? row.id : row.case_id, action, detail });
  }
  // A paid sample so the "Plaćeno" filter has something
  const c2 = { id: uid(), conversation_id: conv(2), status: null, note: "", fx_usd_cny: 7.1, created_at: iso(25), updated_at: iso(25) };
  state.cases.push(c2);
  // What the hourly quote agent (agent-ponude) writes: item + quotes marked POTVRĐENO / OKVIRNO, and its log lines.
  const it2 = { id: uid(), case_id: c2.id, product: "Svjetleći kamenčići 14 mm", quantity: 50, unit: "kg", note: "", sort: 0, created_at: iso(24) };
  state.items.push(it2);
  state.quotes.push(
    { id: uid(), case_id: c2.id, item_id: it2.id, supplier_id: "demo-sup-1", price: 68, currency: "CNY", moq: 10, pcs_per_carton: null, carton_dims: "", carton_kg: 25, lead_days: 7,
      valid_until: null, fapiao: false, source: "yiwugo", note: "POTVRĐENO preko Yiwugo chata", chosen: false, product_url: "https://www.yiwugo.com/", image_url: null, created_at: iso(23) },
    { id: uid(), case_id: c2.id, item_id: it2.id, supplier_id: "demo-sup-2", price: 55, currency: "CNY", moq: 20, pcs_per_carton: null, carton_dims: "", carton_kg: null, lead_days: null,
      valid_until: null, fapiao: false, source: "1688", note: "OKVIRNO, cijena s 1688 liste", chosen: false, product_url: "https://www.1688.com/", image_url: null, created_at: iso(23) });
  state.log.push({ id: 900, at: iso(23), actor_email: "agent-ponude", entity: "cn_quotes", entity_id: null, case_id: c2.id, action: "insert", detail: { price: 68, currency: "CNY", note: "POTVRĐENO" } });
  // A manual inquiry (Ručni upiti): invented project, no WhatsApp; agent-ponude raised the flag.
  const m1 = { id: "demo-rucni-1", conversation_id: null, kind: "rucni", client_label: "Hotel Primjer (projekt)", status: "ponuda",
    note: "Hotel Primjer – opremanje 40 soba (ručni upit). Ponuda ide Tadiji.", fx_usd_cny: 7.1, created_at: iso(30), updated_at: iso(6),
    needs_tadija: true, needs_reason: "Tvornica traži odluku: mat crna ili antracit za 40 slavina.", needs_since: iso(6), needs_source: "agent-ponude", needs_resolved_at: null };
  state.cases.push(m1);
  const mi1 = { id: uid(), case_id: m1.id, product: "Kuhinjska slavina crna", quantity: 40, unit: "kom", note: "", sort: 0, created_at: iso(29) };
  state.items.push(mi1);
  state.quotes.push({ id: uid(), case_id: m1.id, item_id: mi1.id, supplier_id: "demo-sup-3", price: 160, currency: "CNY", moq: 20, pcs_per_carton: null, carton_dims: "", carton_kg: null, lead_days: 20,
    valid_until: null, fapiao: false, source: "email", note: "POTVRĐENO mailom tvornice", chosen: false, product_url: null, image_url: null, created_at: iso(10) });
  state.log.push({ id: 901, at: iso(30), actor_email: "agent-ponude", entity: "cn_cases", entity_id: m1.id, case_id: m1.id, action: "insert", detail: { kind: "rucni", client_label: m1.client_label } });
  state.caseComments = [];
  // PDF offers (invented, PRO-TEST numbers): one waits for Tadija on the manual case, one already went to the WhatsApp client.
  state.offers = [
    { id: uid(), case_id: m1.id, number: "PRO-TEST-0002", amount: 7480, currency: "EUR", valid_until: new Date(now + 14 * 24 * H).toISOString().slice(0, 10), status: "ceka_pregled",
      storage_path: m1.id + "/PRO-TEST-0002.pdf", file_size: 182000, review_note: null, reviewed_at: null, reviewed_by: null, sent_at: null, created_by: "agent-ponude", created_at: iso(6.5), updated_at: iso(6.5) },
    { id: uid(), case_id: c2.id, number: "PRO-TEST-0001", amount: 2950, currency: "EUR", valid_until: new Date(now + 7 * 24 * H).toISOString().slice(0, 10), status: "poslano",
      storage_path: c2.id + "/PRO-TEST-0001.pdf", file_size: 164000, review_note: "Može.", reviewed_at: iso(22), reviewed_by: "admin@example.com", sent_at: iso(21), created_by: "agent-ponude", created_at: iso(23), updated_at: iso(21) },
  ];
  state.log.push({ id: 902, at: iso(6.5), actor_email: "agent-ponude", entity: "cn_offers", entity_id: state.offers[0].id, case_id: m1.id, action: "insert", detail: { number: "PRO-TEST-0002", status: "ceka_pregled" } });
  // A one-page PDF so "Otvori PDF" works in preview without any storage.
  const demoPdf = number => {
    const txt = `BT /F1 18 Tf 72 760 Td (TADEX DEMO ${number}) Tj 0 -28 Td /F1 11 Tf (Izmisljena ponuda za pregled u Hubu. Nije stvarni kupac.) Tj ET`;
    const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      `<< /Length ${txt.length} >>\nstream\n${txt}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
    let out = "%PDF-1.4\n"; const offs = [];
    objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(n => String(n).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
    return URL.createObjectURL(new Blob([out], { type: "application/pdf" }));
  };
  const flagOf = id => { const l = leads.find(x => x.conversation_id === id); if (!l.flag) l.flag = { on: false, reason: null, since: null, source: null, resolved_at: null }; return l.flag; };
  return {
    demo: true,
    async resolveFlag(id) { Object.assign(flagOf(id), { on: false, resolved_at: new Date().toISOString() }); },
    async addComment(id, { kind, body, resolve = false }) {
      const text = String(body || "").trim();
      if (!text || text.length > 2000 || !["komentar", "uputa"].includes(kind)) throw new Error("WhatsApp podaci: 400");
      const c = { id: uid(), conversation_id: id, kind, body: text, author: "admin@example.com", resolved_flag: !!resolve, created_at: new Date().toISOString() };
      state.comments.push(c);
      if (resolve) await this.resolveFlag(id);
      return structuredClone(c);
    },
    async listQuoteNotes() { return state.quotes.map(q => ({ case_id: q.case_id, note: q.note })); },
    async listLeads() { return structuredClone(leads); },
    async listInbox() { return { leads: structuredClone(leads), mail: groups() }; },
    async getCase(id) {
      const l = leads.find(x => x.conversation_id === id);
      if (!l) return null;
      const email = String(l.contact && l.contact.email || "").toLowerCase();
      return { ...structuredClone(l), messages: (messages[id] || []).map(([direction, author, body, h], i) => ({ id: i + 1, direction, author, body, created_at: iso(h), media: 0 })),
        emails: structuredClone(mails.filter(m => email && m.counterpart_email === email).sort((a, b) => a.at.localeCompare(b.at))),
        comments: structuredClone(state.comments.filter(c => c.conversation_id === id)).sort((a, b) => b.created_at.localeCompare(a.created_at)) };
    },
    async getMail(email) {
      const list = mails.filter(m => m.counterpart_email === email).sort((a, b) => a.at.localeCompare(b.at));
      if (!list.length) return null;
      return { ...groups().find(g => g.email === email), emails: structuredClone(list) };
    },
    async listEmails({ box: b = "", q = "", before = "" } = {}) {
      const all = allMails();
      const n = q.trim().toLowerCase();
      const list = all.filter(m => (!b || m.mailbox === b) && (!before || m.at < before) &&
        (!n || [m.subject, m.summary, m.counterpart_email, m.counterpart_name].some(v => String(v || "").toLowerCase().includes(n))));
      const counts = Object.fromEntries(["team", "tadija", "sourcing"].map(k => [k, all.filter(m => m.mailbox === k).length]));
      return { emails: structuredClone(list.slice(0, 60)), counts, more: list.length > 60 };
    },
    async listCases() { return structuredClone(state.cases); },
    async ensureCase(conversationId) {
      let c = state.cases.find(x => x.conversation_id === conversationId);
      if (!c) { c = { id: uid(), conversation_id: conversationId, status: null, note: "", fx_usd_cny: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }; state.cases.push(c); log("cn_cases", "insert", c, {}); }
      return structuredClone(c);
    },
    async updateCase(id, changes) {
      const c = state.cases.find(x => x.id === id);
      const detail = {};
      for (const [k, v] of Object.entries(changes)) if (c[k] !== v) detail[k] = { prije: c[k], poslije: v };
      Object.assign(c, changes, { updated_at: new Date().toISOString() });
      if (Object.keys(detail).length) log("cn_cases", "update", c, detail);
      return structuredClone(c);
    },
    async createManualCase({ client_label, note = "" }) {
      const label = String(client_label || "").trim();
      if (label.length < 2 || label.length > 120) throw new Error("check constraint cn_cases_kind_chk");
      const c = { id: uid(), conversation_id: null, kind: "rucni", client_label: label, status: null, note, fx_usd_cny: null, needs_tadija: false, needs_reason: null, needs_since: null,
        needs_source: null, needs_resolved_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      state.cases.push(c); log("cn_cases", "insert", c, { kind: "rucni", client_label: label }); return structuredClone(c);
    },
    async resolveCaseFlag(caseId) { return this.updateCase(caseId, { needs_tadija: false, needs_resolved_at: new Date().toISOString() }); },
    async listCaseComments(caseId) { return structuredClone(state.caseComments.filter(c => c.case_id === caseId)).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    async addCaseComment(caseId, { kind, body, resolve = false, author = "admin@example.com" }) {
      const text = String(body || "").trim();
      if (!text || text.length > 2000 || !["komentar", "uputa"].includes(kind)) throw new Error("check constraint");
      const c = { id: uid(), case_id: caseId, kind, body: text, author, resolved_flag: !!resolve, created_at: new Date().toISOString() };
      state.caseComments.push(c);
      if (resolve) await this.resolveCaseFlag(caseId);
      return structuredClone(c);
    },
    async listPendingOffers() { return structuredClone(state.offers.filter(o => o.status === "ceka_pregled")); },
    async listOffers(caseId) { return structuredClone(state.offers.filter(o => o.case_id === caseId)).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    async offerUrl(offer) { return demoPdf(offer.number); },
    async reviewOffer(offer, { decision, note = "", author = "admin@example.com" }) {
      const o = state.offers.find(x => x.id === offer.id);
      const ok = { ceka_pregled: ["odobreno", "vraceno"], odobreno: ["vraceno", "poslano"], vraceno: ["ceka_pregled"] }[o.status] || [];
      if (!ok.includes(decision)) throw new Error(`Nedozvoljen prelaz statusa ponude: ${o.status} -> ${decision}`);
      const text = String(note || "").trim();
      const detail = { status: { prije: o.status, poslije: decision } };
      if ((o.review_note || null) !== (text || null)) detail.review_note = { prije: o.review_note, poslije: text || null };
      Object.assign(o, { status: decision, review_note: text || null, reviewed_at: new Date().toISOString(), reviewed_by: author, updated_at: new Date().toISOString() });
      state.log.push({ id: state.log.length + 1000, at: new Date().toISOString(), actor_email: author, entity: "cn_offers", entity_id: o.id, case_id: o.case_id, action: "update", detail });
      await this.addCaseComment(o.case_id, { kind: "uputa", body: offerReviewComment(o, decision, text), author });
      return structuredClone(o);
    },
    async listItems(caseId) { return structuredClone(state.items.filter(i => i.case_id === caseId)); },
    async addItem(row) { const it = { id: uid(), unit: "kom", note: "", sort: 0, ...row, created_at: new Date().toISOString() }; state.items.push(it); log("cn_case_items", "insert", it, { product: it.product, quantity: it.quantity, unit: it.unit }); return structuredClone(it); },
    async deleteItem(id) { const it = state.items.find(i => i.id === id); state.items = state.items.filter(i => i.id !== id); if (it) log("cn_case_items", "delete", it, { product: it.product }); },
    async listLog(caseId) { return structuredClone(state.log.filter(e => e.case_id === caseId)).reverse(); },
    // F2 (invented suppliers; bank rules mirror the cn_supplier_bank trigger)
    async listSuppliers() { return structuredClone(state.suppliers); },
    async saveSupplier(row, id) {
      const bankKeys = ["bank_holder", "bank_name", "bank_account", "bank_swift"];
      const hasBank = r => bankKeys.some(k => r[k]);
      if (!id) {
        const s = { id: uid(), name_cn: "", name_en: "", uscc: null, market: "", stand: "", entrance: "", category: "", contact_name: "", phone: "", wechat: "", email: "", note: "",
          links: [], supplier_type: "", verified: false,
          bank_holder: "", bank_name: "", bank_account: "", bank_swift: "", ...row, bank_prev: null, bank_approved_at: null, bank_approved_by: null, created_at: new Date().toISOString() };
        s.bank_status = hasBank(s) ? "pending" : "none";
        state.suppliers.push(s); log("cn_suppliers", "insert", { ...s, case_id: null }, { name_en: s.name_en, name_cn: s.name_cn }); return structuredClone(s);
      }
      const s = state.suppliers.find(x => x.id === id);
      const detail = {};
      for (const [k, v] of Object.entries(row)) if ((s[k] ?? "") !== (v ?? "")) detail[k] = { prije: s[k], poslije: v };
      const bankChanged = bankKeys.some(k => k in row && (s[k] || "") !== (row[k] || ""));
      if (bankChanged) {
        if (s.bank_status === "approved") s.bank_prev = Object.fromEntries([...bankKeys.map(k => [k, s[k]]), ["approved_at", s.bank_approved_at], ["approved_by", s.bank_approved_by]]);
        Object.assign(s, row);
        s.bank_status = hasBank(s) ? "pending" : "none"; s.bank_approved_at = null; s.bank_approved_by = null;
      } else Object.assign(s, row);
      if (Object.keys(detail).length) log("cn_suppliers", "update", { ...s, case_id: null }, detail);
      return structuredClone(s);
    },
    async approveBank(id) {
      const s = state.suppliers.find(x => x.id === id);
      if (!s || s.bank_status !== "pending") throw new Error("Nema računa koji čeka odobrenje.");
      Object.assign(s, { bank_status: "approved", bank_prev: null, bank_approved_at: new Date().toISOString(), bank_approved_by: "admin@example.com" });
      log("cn_suppliers", "update", { ...s, case_id: null }, { bank_status: { prije: "pending", poslije: "approved" } });
      return structuredClone(s);
    },
    async supplierLog(id) { return structuredClone(state.log.filter(e => e.entity === "cn_suppliers" && e.entity_id === id)).reverse(); },
    async listQuotes(caseId) { return structuredClone(state.quotes.filter(q => q.case_id === caseId)); },
    async countQuotesBySupplier() { return state.quotes.map(q => ({ supplier_id: q.supplier_id, source: q.source })); },
    async supplierQuotes(id) {
      return structuredClone(state.quotes.filter(q => q.supplier_id === id).map(q => {
        const it = state.items.find(i => i.id === q.item_id), c = state.cases.find(x => x.id === q.case_id);
        return { ...q, product: it ? it.product : "", unit: it ? it.unit : "", conversation_id: dossierOf(c) };
      })).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    },
    async addQuote(row) {
      if (row.chosen && state.quotes.some(q => q.item_id === row.item_id && q.chosen)) throw new Error("duplicate key");
      const q = { id: uid(), currency: "CNY", moq: null, pcs_per_carton: null, carton_dims: "", carton_kg: null, lead_days: null, valid_until: null, fapiao: false, source: "market", note: "", chosen: false, ...row, created_at: new Date().toISOString() };
      state.quotes.push(q); log("cn_quotes", "insert", q, { price: q.price, currency: q.currency, chosen: q.chosen }); return structuredClone(q);
    },
    async deleteQuote(id) { const q = state.quotes.find(x => x.id === id); state.quotes = state.quotes.filter(x => x.id !== id); if (q) log("cn_quotes", "delete", q, { price: q.price, currency: q.currency }); },
    async chooseQuote(itemId, quoteId) {
      for (const q of state.quotes.filter(x => x.item_id === itemId && x.chosen)) { q.chosen = false; log("cn_quotes", "update", q, { chosen: { prije: true, poslije: false } }); }
      const q = state.quotes.find(x => x.id === quoteId);
      if (q) { q.chosen = true; log("cn_quotes", "update", q, { chosen: { prije: false, poslije: true } }); }
    },
  };
}

export const store = previewMode ? demo() : real();
