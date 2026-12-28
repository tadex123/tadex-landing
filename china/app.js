// TADEX CHINA: Tadija's sales desk. Case file per client (WhatsApp +1 → "SPREMAN ZA UPLATU") and all leads (Upiti).
// Admin only: this screen checks is_admin, and so do the server (RLS on cn_* tables, hub-china-read for WhatsApp data).
import { getSession, signOut, startHeartbeat, previewMode } from "/auth.js";
import * as model from "./model.js";
import { store } from "./data.js";

const app = document.querySelector("#app");
const esc = v => String(v ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const ICON = {
  back: '<path d="M15 6l-6 6 6 6"/>',
  wa: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  ok: '<path d="M5 12l4 4 10-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  in: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  out: '<path d="M12 16V5M7 10l5-5 5 5"/><path d="M5 20h14"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5H5V6h5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  pdf: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
  note: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  plane: '<path d="M10.5 13.5 3 11l1.5-1.5 7 .5L16 5.5a1.8 1.8 0 0 1 2.5 2.5L14 12.5l.5 7L13 21z"/><path d="M8 16l-3 3"/>',
  hand: '<path d="M6 4h9l3 3v13H6z"/><path d="M14 4v4h4M9 12h6M9 16h4"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

let me = null;
let cache = null; // { leads, cases, rows }
let suppliersCache = null;
async function suppliers(force = false) {
  if (!suppliersCache || force) suppliersCache = await store.listSuppliers();
  return suppliersCache;
}
const bankBadge = s => `<span class="bank b-${esc(s.bank_status)}">${s.bank_status === "pending" ? icon("warn") : s.bank_status === "approved" ? icon("ok") : ""}${esc(model.BANK[s.bank_status] || "")}</span>`;
const conf = q => { const c = model.confidence(q); return c ? ` <span class="conf c-${c}">${c === "potvrdeno" ? "Potvrđeno" : "Okvirno"}</span>` : ""; };
const num = v => { const n = model.parseQty(v); return Number.isNaN(n) ? NaN : n; };

function toast(text, bad) {
  const t = $("#toast"); t.textContent = text; t.className = "on" + (bad ? " bad" : "");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.className = ""), 3200);
}
function dbMessage(error) {
  const blob = `${error && error.message || ""} ${error && error.details || ""}`;
  if ((error && error.code) === "42501" || /permission denied|row-level security|Unauthorized|403/i.test(blob)) return "Nemaš pravo za ovu radnju.";
  if ((error && error.code) === "42P01" || /relation .*cn_|Could not find the table/i.test(blob)) return "TADEX CHINA baza još nije uključena.";
  if (/odobrava samo/.test(blob)) return "Račun se odobrava samo dugmetom „Odobri račun”.";
  if (/Nema računa koji čeka/.test(blob)) return "Ovaj račun ne čeka odobrenje.";
  if (/cn_suppliers_uscc|uscc/i.test(blob)) return "USCC kod nije ispravan.";
  if ((error && error.code) === "23503" || /violates foreign key/i.test(blob)) return "Dobavljač ima ponude, ne može se obrisati.";
  if (/WhatsApp podaci/.test(blob)) return "WhatsApp podaci se trenutno ne mogu učitati. Pokušaj za minut.";
  if (/Failed to fetch|NetworkError|network/i.test(blob)) return "Nema veze s internetom. Pokušaj ponovo.";
  return "Radnja nije uspjela. Pokušaj ponovo.";
}
async function load(force = false) {
  if (cache && !force) return cache;
  const [{ leads, mail }, cases, qn, po] = await Promise.all([store.listInbox(), store.listCases(), store.listQuoteNotes().catch(() => null),
    // Before the cn_offers migration the table does not exist: no offer flags, nothing else breaks.
    store.listPendingOffers().catch(() => [])]);
  // Red flag "Treba tvoju reakciju": explicit (router / agent-ponude) + rules the Hub sees in the data.
  // Ručni upiti (no WhatsApp conversation) join the same list with their own flag.
  const rows = model.withNeeds([...model.mergeMail(model.joinRows(leads, cases), mail), ...model.manualRows(cases)],
    { confirmedCases: qn ? model.confirmedCaseIds(qn) : null, pendingOffers: model.pendingOfferMap(po) });
  cache = { leads, mail, cases, rows };
  return cache;
}
function go(route) {
  const keep = new URLSearchParams();
  const cur = new URLSearchParams(location.search);
  if (previewMode && cur.get("preview")) keep.set("preview", cur.get("preview"));
  let href = model.hrefFor(route);
  if ([...keep].length) href += (href.includes("?") ? "&" : "?") + keep.toString();
  history.pushState(null, "", href); render();
}
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-go]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  go({ view: a.dataset.go, id: a.dataset.id || "", status: a.dataset.status || "" });
});
window.addEventListener("popstate", () => render());

const pill = s => `<span class="st st-${esc(s)}">${esc(model.statusLabel(s))}</span>`;
const withPreview = href => previewMode ? href + (href.includes("?") ? "&" : "?") + "preview=" + previewMode : href;
const linkAttrs = (view, id = "", status = "") => `href="${esc(withPreview(model.hrefFor({ view, id, status })))}" data-go="${view}" data-id="${esc(id)}" data-status="${esc(status)}"`;
const when = iso => `<time datetime="${esc(iso || "")}">${esc(model.fmtBoth(iso))}</time>`;

// ---------- Case file ----------
const CASE_FILTERS = [[model.REACT, "Treba moju reakciju"], [model.VISIT, "Žele doći u Kinu"], ["spreman", "Spremni"], ["placeno", "Plaćeno"], ["isporuceno", "Isporučeno"], [model.MANUAL, "Ručni upiti"]];
/** Default tab: whatever waits for Tadija; otherwise clients ready to pay. Links always carry their tab. */
const caseTab = (route, nReact) => [model.REACT, model.VISIT, model.MANUAL, ...model.CASE_STATUSES].includes(route.status) ? route.status : nReact ? model.REACT : "spreman";
async function renderCaseFile(route) {
  const { rows } = await load();
  const flagged = rows.filter(r => r.needs);
  // The case file holds clients ready to pay and later, every manual inquiry, plus anyone the flag puts in front of Tadija.
  const all = rows.filter(r => model.CASE_STATUSES.includes(r.status) || r.needs || model.visitOf(r) || r.kind === model.MANUAL);
  const status = caseTab(route, flagged.length);
  const list = model.filterRows(all, { status });
  const counts = { ...model.statusCounts(rows.filter(r => model.CASE_STATUSES.includes(r.status))), [model.REACT]: flagged.length, [model.VISIT]: rows.filter(model.visitOf).length,
    [model.MANUAL]: rows.filter(r => r.kind === model.MANUAL).length };
  const id = route.id || (matchMedia("(min-width: 980px)").matches && list[0] ? list[0].id : "");
  app.innerHTML = `
    <div class="desk${route.id ? " has-id" : ""}${model.isMailId(route.id) ? " solo" : ""}">
      <aside class="queue" aria-label="Klijenti">
        <div class="q-head">
          <h1>Case file</h1>
          <p class="sub">Klijenti koji su na WhatsAppu rekli da žele platiti ili doći u Kinu, ručni upiti mimo WhatsAppa i svi kod kojih AI ili agent čeka tvoju odluku. Sve o klijentu na jednom mjestu.</p>
        </div>
        <div class="seg seg-4" role="tablist">${CASE_FILTERS.map(([s, l]) =>
          `<a role="tab" class="${s === model.REACT ? "t-react" + (counts[s] ? " hot" : "") : s === model.VISIT ? "t-visit" : s === model.MANUAL ? "t-manual" : ""}" aria-selected="${s === status}" ${linkAttrs("case", "", s)}>${s === model.REACT ? icon("flag") : s === model.VISIT ? icon("plane") : s === model.MANUAL ? icon("hand") : ""}${l}<b>${counts[s]}</b></a>`).join("")}</div>
        ${status === model.MANUAL ? `<details class="new-manual"${counts[model.MANUAL] ? "" : " open"}><summary>${icon("plus")} Novi ručni upit</summary>
          <form id="manual-form" autocomplete="off">
            <label>Naziv upita <small>firma ili projekt, bez ličnih podataka</small><input name="label" required minlength="2" maxlength="120" placeholder="Npr. Panorama Hills (projekt)"></label>
            <label>Napomena <small>prvi red se vidi u listi</small><textarea name="note" rows="2" maxlength="5000" placeholder="Šta se traži, od koga je upit, rokovi…"></textarea></label>
            <button class="btn" type="submit">Otvori upit</button>
          </form></details>` : ""}
        <ol class="q-list">${list.map(r => `
          <li><a class="q-item${r.id === id ? " on" : ""}${r.needs ? " flagged" : ""}" ${linkAttrs("case", r.id, status)}>
            <span class="q-top"><strong>${esc(r.name)}</strong><span class="q-ago">${esc(model.ago(r.last_at))}</span></span>
            ${r.needs ? `<span class="q-need">${icon("flag")}<span>${esc(r.needs.reason)}</span></span>` : ""}
            ${visitTag(r)}
            <span class="q-prod">${esc(r.product || "Proizvod još nije poznat")}${r.quantity ? ` · ${esc(r.quantity)}` : ""}</span>
            <span class="q-meta">${r.kind === model.MANUAL ? `<span class="q-manual">${icon("hand")}Ručni upit · ${esc(model.statusLabel(r.status))}</span>` : esc(r.country || "—")}${r.lead && r.lead.agreed_price ? `<span class="q-price">${esc(r.lead.agreed_price)}</span>` : ""}</span>
          </a></li>`).join("") || `<li class="q-empty">${status === model.MANUAL ? "Još nema ručnih upita. Otvori ga ovdje ili ga otvara agent za ponude kad Tadija preda projekt mimo WhatsAppa." : status === model.VISIT ? "Trenutno niko nije spomenuo dolazak u Kinu. Čim klijent na WhatsAppu kaže da želi doći, pojavi se ovdje." : status === model.REACT ? "Ništa ne čeka tvoju reakciju. Kad AI ili agent za ponude zapne, klijent se pojavi ovdje s crvenom zastavicom." : status === "spreman" ? "Trenutno nema klijenata spremnih za uplatu. Čim WhatsApp AI javi „SPREMAN ZA UPLATU”, klijent se pojavi ovdje." : "Nema klijenata s ovim statusom."}</li>`}</ol>
        <a class="q-all" ${linkAttrs("upiti")}>Svi upiti (${rows.length}) ${icon("chev")}</a>
      </aside>
      <section class="dossier" id="dossier" aria-live="polite">${id ? '<p class="loading">Učitavam dosje…</p>' : '<div class="d-empty"><p>Izaberi klijenta lijevo.</p></div>'}</section>
    </div>`;
  $("#manual-form")?.addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, label = f.label.value.trim();
    if (label.length < 2) { f.label.focus(); return; }
    const b = e.submitter; if (b) b.disabled = true;
    try {
      const c = await store.createManualCase({ client_label: label, note: f.note.value.trim() });
      toast("Ručni upit otvoren"); cache = null;
      go({ view: "case", id: model.manualId(c.id), status: model.MANUAL });
    } catch (error) { toast(dbMessage(error), true); if (b) b.disabled = false; }
  });
  if (id) await renderDossier(id, status);
}

/** Who wants to come to China: when and how many people. */
const visitTag = r => { const v = model.visitOf(r); return v ? `<span class="q-visit v-${v.level}">${icon("plane")}<span>${esc(model.visitLabel(v))}</span></span>` : ""; };
/** Red banner at the top of a dossier: why the client waits, since when, and "Riješeno". */
function flagBanner(needs) {
  if (!needs) return "";
  const src = { router: "WhatsApp AI", "agent-ponude": "Agent za ponude", hub: "Hub", tadija: "Tadija" };
  return `<div class="need-box" role="status">
    <p class="nb-k">${icon("flag")} Treba tvoju reakciju</p>
    <ul>${needs.reasons.map(x => `<li><p>${esc(x.reason)}</p><span>${esc(src[x.source] || "Sistem")} · ${when(x.since)}</span>${x.offer ? ` <a class="nb-go" href="#s-pdf">Pregledaj ponudu</a>` : ""}</li>`).join("")}</ul>
    ${model.resolvableReasons(needs).length ? `<button type="button" class="btn" id="resolve">${icon("ok")} Riješeno</button>` : ""}
  </div>`;
}
/** PDF offers to the client: open the PDF, approve sending or send back with an instruction to agent-ponude. */
function offersBox(offers, urls) {
  if (!offers.length) return "";
  return `<section class="d-sec offers-sec" id="s-pdf" aria-labelledby="sp"><h3 id="sp"><span>${icon("pdf")}</span>Ponude kupcu (PDF)</h3>
    <ol class="offers">${offers.map((o, i) => {
      const acts = model.offerActions(o);
      return `<li class="offer of-${esc(o.status)}" data-offer="${esc(o.id)}">
        <div class="of-top"><b class="mono">${esc(o.number)}</b><span class="of-st">${esc(model.offerStatusLabel(o.status))}</span></div>
        <dl class="of-kv">
          <dt>Iznos</dt><dd class="mono">${esc(model.fmtAmount(o.amount, o.currency))}</dd>
          <dt>Vrijedi do</dt><dd>${o.valid_until ? esc(o.valid_until.split("-").reverse().join(". ") + ".") : "—"}</dd>
          <dt>Učitana</dt><dd>${when(o.created_at)}</dd>
          ${o.reviewed_at ? `<dt>${o.status === "vraceno" ? "Vraćena" : "Odobrena"}</dt><dd>${when(o.reviewed_at)}</dd>` : ""}
          ${o.sent_at ? `<dt>Poslana kupcu</dt><dd>${when(o.sent_at)}</dd>` : ""}
        </dl>
        ${urls[i] ? `<a class="btn ghost of-open" href="${esc(urls[i])}" target="_blank" rel="noopener">${icon("pdf")} Otvori PDF</a>` : '<p class="hint">PDF trenutno nije dostupan. Osvježi stranicu.</p>'}
        ${o.review_note ? `<p class="of-note">${esc(o.review_note)}</p>` : ""}
        ${acts.length ? `<form class="of-form" data-offer="${esc(o.id)}" autocomplete="off">
          <label for="of-note-${i}">Komentar ili uputa agentu <small>obavezno kad vraćaš na doradu</small></label>
          <textarea id="of-note-${i}" name="note" rows="2" maxlength="2000" placeholder="Npr. Dodaj CE certifikat i rok isporuke 25 dana."></textarea>
          <div class="of-btns">
            ${acts.includes("odobreno") ? `<button class="btn" type="submit" name="decision" value="odobreno">${icon("ok")} Odobri slanje</button>` : ""}
            <button class="btn ghost of-back" type="submit" name="decision" value="vraceno">Vrati na doradu</button>
          </div>
        </form>` : ""}
      </li>`;
    }).join("")}</ol>
    <p class="hint">Agent šalje kupcu samo odobrenu ponudu, u sljedećem krugu (svaki sat). Komentar ide agentu kao uputa. Kupac ga ne vidi.</p>
  </section>`;
}
/** Tadija's comment on the whole case or instruction to the AI, with history. The client never sees it. */
function commentBox(comments, needs, manual = false) {
  const kinds = manual ? { uputa: "Uputa agentu" } : model.COMMENT_KINDS;
  return `<section class="d-sec note-sec" aria-labelledby="sc"><h3 id="sc"><span>${icon("note")}</span>${manual ? "Tvoj komentar i uputa agentu za ponude" : "Tvoj komentar i uputa AI-u"}</h3>
    <form id="cm-form" class="cm-form" autocomplete="off">
      <fieldset class="cm-kind"><legend class="sr">Vrsta</legend>
        ${manual
          ? `<label><input type="radio" name="kind" value="uputa" checked> Uputa agentu za ponude <small>agent je čita u sljedećem krugu (svaki sat)</small></label>
        <label><input type="radio" name="kind" value="komentar"> Komentar na predmet <small>samo za tebe</small></label>`
          : `<label><input type="radio" name="kind" value="uputa" checked> Uputa AI-u <small>AI je koristi od sljedećeg odgovora kupcu</small></label>
        <label><input type="radio" name="kind" value="komentar"> Komentar na predmet <small>za tebe i agenta za ponude</small></label>`}
      </fieldset>
      <textarea id="cm-body" name="body" rows="3" maxlength="2000" required placeholder="${manual ? "Npr. Za slavine traži samo mat crnu, CE obavezno; tvornice iz Kaipinga." : "Npr. Ponudi mu 5 % popusta ako uzme 3.000 kom; prijevoz do Beča računam ja."}"></textarea>
      <div class="cm-foot">
        ${needs ? '<label class="chk"><input type="checkbox" name="resolve" checked> Ujedno označi riješeno</label>' : "<span></span>"}
        <button class="btn" type="submit">Spremi</button>
      </div>
      <p class="hint">${manual ? "Kupac ovo nikad ne vidi. Ručni upit nema WhatsApp: ponuda ide tebi, nikad automatski kupcu." : "Kupac ovo nikad ne vidi. Uputa ide u interne bilješke razgovora, isto kao „#KOD uputa” preko +1."}</p>
    </form>
    ${comments.length ? `<ol class="cm-list">${comments.map(c => `<li class="cm-${esc(c.kind)}">
      <span class="cm-k">${esc(kinds[c.kind] || model.COMMENT_KINDS[c.kind] || c.kind)}${c.resolved_flag ? " · riješeno" : ""}</span>
      <p>${esc(c.body)}</p><time datetime="${esc(c.created_at)}">${esc(model.fmtBoth(c.created_at))}</time></li>`).join("")}</ol>` : ""}
  </section>`;
}

// "Who wrote last" chip, same in the list, the mail strip and the mail dossier.
const lastBy = (by, channel) => `<em class="lw lw-${by === "in" || by === "kupac" ? "kupac" : "mi"}">${channel ? icon(channel) + " " : ""}${by === "in" || by === "kupac" ? "kupac" : "mi"}</em>`;
// One entry of the merged WhatsApp + team@ timeline.
const WHO = { client: "Klijent", ai: "AI", tadija: "Tadija", system: "Sistem" };
function feedItem(m) {
  if (m.channel === "mail") return `<li class="b ${m.direction === "in" ? "in" : "out"} mail">
    <span class="b-who">${icon("mail")} ${m.direction === "in" ? "Kupac → team@" : "team@ → kupac"}</span>
    <p><strong>${esc(m.subject || "(bez naslova)")}</strong>${m.summary ? `<br>${esc(m.summary)}` : ""}</p>
    <span class="b-foot"><time datetime="${esc(m.at)}">${esc(model.fmtBoth(m.at))}</time>${m.thread_url ? `<a href="${esc(m.thread_url)}" target="_blank" rel="noopener">Otvori u Gmailu</a>` : ""}</span></li>`;
  return `<li class="b ${m.direction === "in" ? "in" : "out"} a-${esc(m.author)}">
    <span class="b-who">${icon("wa")} ${esc(WHO[m.author] || m.author)}</span>
    <p>${esc(m.body)}${m.media ? ` <em>· ${m.media} prilog</em>` : ""}</p>
    <time datetime="${esc(m.created_at)}">${esc(model.fmtBoth(m.created_at))}</time></li>`;
}
/** Short list of the last team@ mails, visible without opening the whole conversation. */
function mailStrip(emails) {
  const last = emails.slice(-3).reverse();
  return `<div class="mail-strip"><p class="ms-h">${icon("mail")} team@ · ${emails.length} ${emails.length === 1 ? "mail" : "mailova"}</p>
    <ul>${last.map(m => `<li>${lastBy(m.direction)}
      <span class="ms-s">${m.thread_url ? `<a href="${esc(m.thread_url)}" target="_blank" rel="noopener">${esc(m.subject || "(bez naslova)")}</a>` : esc(m.subject || "(bez naslova)")}
      ${m.summary ? `<span class="ms-sum">${esc(m.summary)}</span>` : ""}</span>
      <span class="ms-t">${esc(model.ago(m.at))}</span></li>`).join("")}</ul></div>`;
}

// Client who only wrote to / got mail from team@ (no WhatsApp yet): contact + mail timeline.
async function renderMailDossier(email, status) {
  const box = $("#dossier");
  let g;
  try { g = await store.getMail(email); }
  catch (error) { box.innerHTML = `<p class="msg bad">${esc(dbMessage(error))}</p>`; return; }
  if (!g) { box.innerHTML = '<p class="msg">Za ovu adresu nema mailova.</p>'; return; }
  const emails = g.emails || [];
  box.innerHTML = `
    <a class="d-back" ${linkAttrs("upiti", "", status && status !== "spreman" ? status : "")}>${icon("back")} Svi upiti</a>
    <header class="d-head">
      <div>
        <p class="d-k">Upit · email</p>
        <h2>${esc(g.name || g.email)}</h2>
        <p class="d-sub">${esc(g.last_subject || "")}</p>
      </div>
    </header>
    <section class="d-sec" aria-labelledby="m1"><h3 id="m1"><span>01</span>Kontakt</h3>
      <dl class="kv">
        <dt>Ime</dt><dd>${esc(g.name || "—")}</dd>
        <dt>Email</dt><dd><a href="mailto:${esc(g.email)}">${esc(g.email)}</a></dd>
        <dt>Izvor</dt><dd>Email na team@tadexchina.com</dd>
        <dt>Prvi kontakt</dt><dd>${when(g.first_at)}</dd>
        <dt>Zadnji</dt><dd>${when(g.last_at)} ${lastBy(g.last_direction, "mail")}</dd>
      </dl>
    </section>
    <section class="d-sec" aria-labelledby="m2"><h3 id="m2"><span>02</span>Mailovi · team@</h3>
      <p class="hint">Samo naslov i kratki sažetak svakog maila. Cijeli mail i prilozi ostaju u Gmailu. Kad se kupac javi na WhatsApp s ovim emailom, mailovi idu u njegov dosje.</p>
      <ol class="chat-list">${emails.map(m => feedItem({ ...m, channel: "mail" })).join("")}</ol>
    </section>`;
}

async function renderDossier(id, status) {
  const box = $("#dossier");
  if (model.isMailId(id)) return renderMailDossier(id.slice(5), status);
  // Ručni upit: no WhatsApp conversation; the case row itself is the dossier, comments come from cn_case_comments.
  const manual = model.isManualId(id);
  let c, caseRow;
  try {
    if (manual) {
      caseRow = cache.cases.find(x => x.id === id.slice(2)) || null;
      if (!caseRow) { box.innerHTML = '<p class="msg">Ovaj ručni upit više ne postoji.</p>'; return; }
      c = { manual: true, lead: {}, contact: {}, messages: [], emails: [], created_at: caseRow.created_at, comments: await store.listCaseComments(caseRow.id) };
    } else {
      c = await store.getCase(id);
      if (!c) { box.innerHTML = '<p class="msg">Ovaj razgovor više ne postoji.</p>'; return; }
      caseRow = cache.cases.find(x => x.conversation_id === id) || null;
    }
  } catch (error) { box.innerHTML = `<p class="msg bad">${esc(dbMessage(error))}</p>`; return; }
  const [items, log, quotes, sups, offers] = await Promise.all([
    caseRow ? store.listItems(caseRow.id) : [], caseRow ? store.listLog(caseRow.id) : [], caseRow ? store.listQuotes(caseRow.id) : [], suppliers(),
    caseRow ? store.listOffers(caseRow.id).catch(() => []) : []]);
  const offerUrls = await Promise.all(offers.map(o => store.offerUrl(o).catch(() => null)));
  const fx = caseRow && caseRow.fx_usd_cny ? Number(caseRow.fx_usd_cny) : null;
  const k5 = model.calc({ items, quotes, suppliers: sups, fx });
  const supById = new Map(sups.map(x => [x.id, x]));
  const listRow = cache.rows.find(r => r.id === id) || null;
  const row = manual ? listRow : model.joinRows([c], caseRow ? [caseRow] : [])[0];
  const needs = (listRow || {}).needs || null;
  const l = c.lead || {}, k = c.contact || {};
  const auto = manual ? "novi" : model.autoStatus(c.lead);
  const facts = [["Segment", l.segment], ["Budžet", l.budget_range], ["Hitnost", l.urgency], ["Prijevoz", l.shipping], ["Jezik", l.language], ["Ocjena", l.score != null ? `${l.score}/100` : ""]].filter(([, v]) => v);
  const msgs = c.messages || [];
  const emails = c.emails || [];
  const feed = model.mergeTimeline(msgs, emails);
  const phoneDigits = String(k.wa_id || "").replace(/[^\d]/g, "");
  box.innerHTML = `
    <a class="d-back" ${linkAttrs("case", "", status)}>${icon("back")} Svi klijenti</a>
    <header class="d-head">
      <div>
        <p class="d-k">${manual ? `${icon("hand")} Ručni upit` : "Case"} · ${esc(model.statusLabel(row.status))}</p>
        <h2>${esc(row.name)}</h2>
        <p class="d-sub">${esc([row.product, row.quantity].filter(Boolean).join(" · ") || "Proizvod još nije poznat")}</p>
        ${visitTag(row)}
      </div>
      <div class="d-status">
        <label for="st">Status</label>
        <select id="st">
          <option value="">Auto · ${esc(model.statusLabel(auto))}</option>
          ${model.STATUSES.map(s => `<option value="${s.id}" ${caseRow && caseRow.status === s.id ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
        </select>
      </div>
    </header>
    ${flagBanner(needs)}
    ${offersBox(offers, offerUrls)}
    ${commentBox(c.comments || [], needs, manual)}
${manual ? `
    <section class="d-sec" aria-labelledby="s1"><h3 id="s1"><span>01</span>Upit</h3>
      <dl class="kv">
        <dt>Naziv</dt><dd>${esc(caseRow.client_label || "—")}</dd>
        <dt>Izvor</dt><dd>Ručni upit, mimo WhatsAppa i team@</dd>
        <dt>Otvoren</dt><dd>${when(caseRow.created_at)}</dd>
        <dt>Ponuda</dt><dd>Ide Tadiji, nikad automatski kupcu</dd>
      </dl>
    </section>
    <section class="d-sec" aria-labelledby="s2"><h3 id="s2"><span>02</span>Opis upita</h3>
      <p class="summary pre">${esc(caseRow.note || "Još nema opisa. Upiši ga u napomenu (07).")}</p>
    </section>` : `
    <section class="d-sec" aria-labelledby="s1"><h3 id="s1"><span>01</span>Kontakt</h3>
      <dl class="kv">
        <dt>Ime</dt><dd>${esc(k.full_name || k.profile_name || "—")}</dd>
        <dt>Broj</dt><dd class="mono">${esc(k.wa_id || "—")}${phoneDigits ? ` <a class="ic-link" href="https://wa.me/${esc(phoneDigits)}" target="_blank" rel="noopener" title="Otvori u WhatsAppu">${icon("wa")}</a>` : ""}</dd>
        <dt>Email</dt><dd>${k.email ? `<a href="mailto:${esc(k.email)}">${esc(k.email)}</a>` : "—"}</dd>
        <dt>Država</dt><dd>${esc([l.country || k.country, k.city].filter(Boolean).join(", ") || "—")}</dd>
        <dt>Izvor</dt><dd>${esc(k.source || "—")}</dd>
        <dt>Newsletter</dt><dd>${k.newsletter_consent === "yes" ? "Da, pristao" : k.newsletter_consent === "no" ? "Ne" : "Nije pitan"}</dd>
        <dt>Prvi kontakt</dt><dd>${when(c.created_at)}</dd>
      </dl>
    </section>

    <section class="d-sec" aria-labelledby="s2"><h3 id="s2"><span>02</span>Razgovor · WhatsApp i team@</h3>
      <p class="summary">${esc(l.summary || "AI još nije napisao sažetak.")}</p>
      ${facts.length ? `<ul class="facts">${facts.map(([a, b]) => `<li><span>${esc(a)}</span>${esc(b)}</li>`).join("")}</ul>` : ""}
      ${emails.length ? mailStrip(emails) : ""}
      ${feed.length ? `<details class="chat"><summary>Cijeli razgovor · ${msgs.length} ${msgs.length === 1 ? "poruka" : "poruka"} na WhatsAppu${emails.length ? ` · ${emails.length} ${emails.length === 1 ? "mail" : "mailova"}` : ""}</summary>
        <ol>${feed.map(feedItem).join("")}</ol></details>` : ""}
    </section>`}

    <section class="d-sec" aria-labelledby="s3"><h3 id="s3"><span>03</span>Artikli i količine</h3>
      ${l.product ? `<p class="from-wa"><span>Iz WhatsAppa</span>${esc(l.product)}${l.quantity ? ` · ${esc(l.quantity)}` : ""}</p>` : ""}
      <ul class="items">${items.map(it => `<li><span class="it-name">${esc(it.product)}</span><span class="it-qty">${it.quantity != null ? esc(Number(it.quantity).toLocaleString("hr-HR")) : "—"} ${esc(it.unit)}</span>
        <button type="button" class="ic-btn" data-del="${esc(it.id)}" aria-label="Obriši ${esc(it.product)}">${icon("x")}</button></li>`).join("")}</ul>
      <form class="add-item" id="add-item" autocomplete="off">
        <input name="product" placeholder="Artikl, npr. Šarke 3D sa usporivačem" maxlength="300" required aria-label="Artikl">
        <input name="quantity" inputmode="decimal" placeholder="Količina" aria-label="Količina">
        <select name="unit" aria-label="Jedinica"><option>kom</option><option>par</option><option>kutija</option><option>karton</option><option>kg</option><option>m</option><option>set</option></select>
        <button class="btn" type="submit">Dodaj</button>
      </form>
    </section>

    <section class="d-sec" aria-labelledby="s4"><h3 id="s4"><span>04</span>EXW Yiwu ponude prodavača</h3>
      ${!items.length ? '<p class="hint">Prvo dodaj artikl u 03, pa ovdje unesi 2–3 EXW ponude prodavača za njega.</p>' : ""}
      ${items.length && !sups.length ? `<p class="hint">Još nemaš nijednog dobavljača. <a ${linkAttrs("dobavljaci")}>Dodaj dobavljača</a>, pa unesi ponudu.</p>` : ""}
      ${items.map(it => {
        const qs = quotes.filter(q => q.item_id === it.id);
        return `<article class="exw-item">
          <header><strong>${esc(it.product)}</strong><span>${it.quantity != null ? esc(Number(it.quantity).toLocaleString("hr-HR")) : "—"} ${esc(it.unit)}</span><span class="exw-n">${qs.length} ${qs.length === 1 ? "ponuda" : "ponude"}</span></header>
          ${qs.length ? `<div class="tscroll"><table class="quotes"><thead><tr><th>Izabrana</th><th>Prodavač</th><th>EXW/kom</th><th>MOQ</th><th>Kom/karton</th><th>Karton</th><th>Rok</th><th>Važi do</th><th>Fapiao</th><th>Izvor</th><th></th></tr></thead><tbody>
            ${qs.map(q => { const sp = supById.get(q.supplier_id); return `<tr class="${q.chosen ? "on" : ""}">
              <td data-k="Izabrana"><input type="radio" name="pick-${esc(it.id)}" data-pick="${esc(q.id)}" data-item="${esc(it.id)}" ${q.chosen ? "checked" : ""} aria-label="Izaberi ovu ponudu"></td>
              <td data-k="Prodavač">${q.image_url ? `<img class="q-img" src="${esc(q.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<a ${linkAttrs("dobavljaci", q.supplier_id)}>${esc(sp ? sp.name_en || sp.name_cn : "—")}</a>${q.product_url ? ` <a class="q-url" href="${esc(q.product_url)}" target="_blank" rel="noopener noreferrer">proizvod ↗</a>` : ""}${sp && sp.stand ? `<span class="muted"> · ${esc(sp.stand)}</span>` : ""}${sp && sp.bank_status !== "approved" ? `<br>${bankBadge(sp)}` : ""}</td>
              <td data-k="EXW/kom" class="mono">${esc(model.fmtPrice(q.price, q.currency))}${conf(q)}</td>
              <td data-k="MOQ">${q.moq != null ? esc(Number(q.moq).toLocaleString("hr-HR")) : "—"}</td>
              <td data-k="Kom/karton">${q.pcs_per_carton != null ? esc(q.pcs_per_carton) : "—"}</td>
              <td data-k="Karton">${esc([q.carton_dims, q.carton_kg != null ? `${q.carton_kg} kg` : ""].filter(Boolean).join(" · ") || "—")}</td>
              <td data-k="Rok">${q.lead_days != null ? `${esc(q.lead_days)} d` : "—"}</td>
              <td data-k="Važi do">${q.valid_until ? esc(new Date(q.valid_until).toLocaleDateString("bs-BA")) : "—"}</td>
              <td data-k="Fapiao">${q.fapiao ? "Da" : "Ne"}</td>
              <td data-k="Izvor">${esc((model.SOURCES.find(x => x[0] === q.source) || ["", q.source])[1])}</td>
              <td><button type="button" class="ic-btn" data-delq="${esc(q.id)}" aria-label="Obriši ponudu">${icon("x")}</button></td></tr>`; }).join("")}
          </tbody></table></div>` : '<p class="hint">Još nema ponude za ovaj artikl.</p>'}
          ${sups.length ? `<details class="add-q"><summary>${icon("plus")} Dodaj EXW ponudu</summary>
            <form class="qform" data-item="${esc(it.id)}" autocomplete="off">
              <label class="w2">Prodavač<select name="supplier_id" required><option value="">Izaberi…</option>${sups.map(x => `<option value="${esc(x.id)}">${esc(model.supplierName(x))}${x.stand ? ` · ${esc(x.stand)}` : ""}</option>`).join("")}</select></label>
              <label>Cijena/kom<input name="price" inputmode="decimal" required placeholder="3,20"></label>
              <label>Valuta<select name="currency"><option value="CNY">RMB ¥</option><option value="USD">USD $</option></select></label>
              <label>MOQ<input name="moq" inputmode="decimal"></label>
              <label>Kom/karton<input name="pcs_per_carton" inputmode="decimal"></label>
              <label>Karton (cm)<input name="carton_dims" maxlength="60" placeholder="60×40×35"></label>
              <label>Karton kg<input name="carton_kg" inputmode="decimal"></label>
              <label>Rok (dana)<input name="lead_days" inputmode="numeric"></label>
              <label>Važi do<input name="valid_until" type="date"></label>
              <label>Izvor<select name="source">${model.SOURCES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select></label>
              <label class="chk"><input type="checkbox" name="fapiao"> Fapiao</label>
              <label class="w2">Link na proizvod<input name="product_url" type="url" maxlength="1000" placeholder="https://"></label>
              <label class="w2">Napomena<input name="note" maxlength="1000" placeholder="POTVRĐENO ili OKVIRNO, uslovi…"></label>
              <button class="btn" type="submit">Spremi ponudu</button>
            </form></details>` : ""}
        </article>`;
      }).join("")}
    </section>

    <section class="d-sec" aria-labelledby="s5"><h3 id="s5"><span>05</span>Kalkulacija</h3>
      <form class="fx" id="fx-form"><label for="fx">Tečaj</label><span>1 USD =</span><input id="fx" inputmode="decimal" value="${fx != null ? esc(String(fx).replace(".", ",")) : ""}" placeholder="7,10"><span>RMB</span><button class="btn ghost" type="submit">Spremi tečaj</button></form>
      ${k5.lines.length ? `<div class="tscroll"><table class="calc"><thead><tr><th>Artikl</th><th>Prodavač</th><th>Količina</th><th>EXW/kom</th><th>Nabavna</th><th>Kupcu/kom</th><th>Roba kupcu</th></tr></thead><tbody>
        ${k5.lines.map(l => `<tr><td data-k="Artikl">${esc(l.item.product)}</td>
          <td data-k="Prodavač">${l.supplier ? esc(l.supplier.name_en || l.supplier.name_cn) : "—"}${l.quote && !l.chosen && l.quotes > 1 ? `<span class="muted"> · ${model.confidence(l.quote) === "potvrdeno" ? "najjeftinija potvrđena" : "najjeftinija"}</span>` : ""}${l.quote ? conf(l.quote) : ""}</td>
          <td data-k="Količina">${l.qty != null ? esc(l.qty.toLocaleString("hr-HR")) : "—"}</td>
          <td data-k="EXW/kom" class="mono">${l.unitUsd != null ? esc(model.fmtUsd(l.unitUsd, 4)) : "—"}</td>
          <td data-k="Nabavna" class="mono">${esc(model.fmtUsd(l.costUsd))}</td>
          <td data-k="Kupcu/kom" class="mono">${l.unitCustomerUsd != null ? esc(model.fmtUsd(l.unitCustomerUsd, 4)) : "—"}</td>
          <td data-k="Roba kupcu" class="mono">${l.costUsd != null ? esc(model.fmtUsd(l.costUsd * (1 + model.MARGIN))) : "—"}</td></tr>`).join("")}
      </tbody></table></div>
      <dl class="totals" id="totals">
        <dt>Nabavna · EXW Yiwu</dt><dd data-t="cost">${esc(model.fmtUsd(k5.costUsd))}</dd>
        <dt>Roba za kupca <small>+10 %, skriveno u cijeni</small></dt><dd data-t="goods">${esc(model.fmtUsd(k5.goodsUsd))}</dd>
        <dt>Naša zarada na robi</dt><dd data-t="margin">${esc(model.fmtUsd(k5.marginUsd))}</dd>
        <dt>Kontrola kvalitete ${Math.round(k5.qcRate * 100)} % <small>odvojen račun · 5 % do 20.000 $, 4 % od 20.000 $</small></dt><dd data-t="qc">${esc(model.fmtUsd(k5.qcUsd))}</dd>
        <dt class="ours">Ukupno ostaje nama</dt><dd class="ours" data-t="ours">${esc(model.fmtUsd(k5.oursUsd))}</dd>
        <dt>Kupac plaća ukupno <small>roba + kontrola kvalitete, bez prijevoza</small></dt><dd data-t="customer">${esc(model.fmtUsd(k5.customerUsd))}</dd>
      </dl>
      ${k5.warnings.length ? `<ul class="warns">${k5.warnings.map(w => `<li>${icon("warn")}${esc(w)}</li>`).join("")}</ul>` : ""}
      ${!k5.complete && k5.lines.length ? '<p class="hint">Zbir je djelimičan dok svi artikli nemaju ponudu, količinu i tečaj.</p>' : ""}` : '<p class="hint">Kalkulacija se računa sama čim artikl u 03 dobije EXW ponudu u 04.</p>'}
      ${manual ? "" : `<h4 class="sub-h">Ponuda s WhatsAppa</h4>
      <dl class="kv">
        <dt>Ponuda</dt><dd>${esc({ none: "Nije poslana", queued: "U redu za slanje", draft_ready: "Nacrt spreman", sent: "Poslana" }[l.offer_status] || "Nije poslana")}</dd>
        <dt>Poslana</dt><dd>${l.offer_sent_at ? when(l.offer_sent_at) : "—"}</dd>
        <dt>Napomena</dt><dd>${esc(l.offer_note || "—")}</dd>
        <dt>Dogovoreno</dt><dd class="strong">${esc(l.agreed_price || "—")}</dd>
        <dt>Spreman za uplatu</dt><dd>${l.payment_ready_at ? when(l.payment_ready_at) : "—"}</dd>
      </dl>`}
    </section>

    <section class="d-sec later" aria-labelledby="s6"><h3 id="s6"><span>06</span>Uplate</h3>
      <p>Uplate kupca nama i naše uplate prodavačima, s potvrdom (PDF/slika). Uplata prodavaču samo na račun koji je Tadija odobrio. <b>Faza 3.</b></p>
    </section>

    <section class="d-sec" aria-labelledby="s7"><h3 id="s7"><span>07</span>Napomena</h3>
      <form id="note-form"><textarea id="note" rows="3" maxlength="5000" placeholder="Interna napomena, vidiš je samo ti.">${esc(caseRow ? caseRow.note : "")}</textarea>
      <button class="btn ghost" type="submit">Spremi napomenu</button></form>
    </section>

    <section class="d-sec" aria-labelledby="s8"><h3 id="s8"><span>08</span>Dnevnik</h3>
      <ol class="log">${model.timeline(c, log).map(e => `<li><time datetime="${esc(e.at)}">${esc(model.fmtBoth(e.at))}</time><span class="log-who">${esc(e.who)}</span><p>${esc(e.text)}</p></li>`).join("")}</ol>
    </section>`;
  if (!matchMedia("(min-width: 980px)").matches) window.scrollTo(0, 0);

  const ensure = async () => {
    if (manual) return caseRow;
    let cr = cache.cases.find(x => x.conversation_id === id);
    if (!cr) { cr = await store.ensureCase(id); cache.cases.push(cr); }
    return cr;
  };
  const refresh = async () => { cache = null; await load(); await renderCaseFile(model.parseRoute(location.search)); };
  $("#st").addEventListener("change", async e => {
    const sel = e.target; sel.disabled = true;
    try {
      const cr = await ensure(); await store.updateCase(cr.id, { status: sel.value || null }); toast("Status spremljen");
      // Stay on this client: follow it to its new filter (Plaćeno / Isporučeno), or keep it open where it is.
      cache = null; await load();
      const now = cache.rows.find(r => r.id === id);
      const next = (status === model.REACT && now && now.needs) || (status === model.VISIT && now && model.visitOf(now)) || status === model.MANUAL ? status : now && model.CASE_STATUSES.includes(now.status) ? now.status : status;
      go({ view: "case", id, status: next });
    }
    catch (error) { toast(dbMessage(error), true); sel.disabled = false; }
  });
  $("#resolve")?.addEventListener("click", async e => {
    const b = e.currentTarget; b.disabled = true;
    try { await (manual ? store.resolveCaseFlag(caseRow.id) : store.resolveFlag(id)); toast("Označeno riješeno"); await refresh(); }
    catch (error) { toast(dbMessage(error), true); b.disabled = false; }
  });
  $$(".of-form", box).forEach(f => f.addEventListener("submit", async e => {
    e.preventDefault();
    const decision = e.submitter && e.submitter.value, note = f.elements.note.value.trim();
    const offer = offers.find(o => o.id === f.dataset.offer);
    if (!offer || !decision) return;
    if (decision === "vraceno" && !note) { toast("Napiši agentu šta da popravi.", true); f.elements.note.focus(); return; }
    $$("button", f).forEach(b => { b.disabled = true; });
    try {
      await store.reviewOffer(offer, { decision, note, author: me && me.email || null });
      toast(decision === "odobreno" ? `${offer.number} odobrena, agent je šalje kupcu` : `${offer.number} vraćena agentu na doradu`);
      await refresh();
    } catch (error) { toast(dbMessage(error), true); $$("button", f).forEach(b => { b.disabled = false; }); }
  }));
  $("#cm-form").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, text = $("#cm-body").value.trim();
    if (!text) { $("#cm-body").focus(); return; }
    const b = e.submitter; if (b) b.disabled = true;
    const kind = f.elements.kind.value, resolve = !!(f.elements.resolve && f.elements.resolve.checked);
    try {
      if (manual) await store.addCaseComment(caseRow.id, { kind, body: text, resolve, author: me && me.email || null });
      else await store.addComment(id, { kind, body: text, resolve });
      toast(kind === "uputa" ? (resolve ? "Uputa spremljena, riješeno" : manual ? "Uputa spremljena za agenta" : "Uputa spremljena za AI") : (resolve ? "Komentar spremljen, riješeno" : "Komentar spremljen"));
      await refresh();
    } catch (error) { toast(dbMessage(error), true); if (b) b.disabled = false; }
  });
  $("#note-form").addEventListener("submit", async e => {
    e.preventDefault(); const b = e.submitter; if (b) b.disabled = true;
    try { const cr = await ensure(); await store.updateCase(cr.id, { note: $("#note").value.trim() }); toast("Napomena spremljena"); await refresh(); }
    catch (error) { toast(dbMessage(error), true); if (b) b.disabled = false; }
  });
  $("#add-item").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, product = f.product.value.trim(), qty = model.parseQty(f.quantity.value);
    if (!product) return;
    if (Number.isNaN(qty)) { toast("Količina mora biti broj veći od nule.", true); f.quantity.focus(); return; }
    const b = e.submitter; if (b) b.disabled = true;
    try { const cr = await ensure(); await store.addItem({ case_id: cr.id, product, quantity: qty, unit: f.unit.value, sort: items.length }); toast("Artikl dodan"); await refresh(); }
    catch (error) { toast(dbMessage(error), true); if (b) b.disabled = false; }
  });
  $("#fx-form").addEventListener("submit", async e => {
    e.preventDefault();
    const raw = $("#fx").value.trim(), v = raw ? num(raw) : null;
    if (raw && (Number.isNaN(v) || v < 1 || v > 20)) { toast("Tečaj upiši kao broj, npr. 7,10.", true); return; }
    const b = e.submitter; if (b) b.disabled = true;
    try { const cr = await ensure(); await store.updateCase(cr.id, { fx_usd_cny: v }); toast("Tečaj spremljen"); await refresh(); }
    catch (error) { toast(dbMessage(error), true); if (b) b.disabled = false; }
  });
  $$(".qform", box).forEach(f => f.addEventListener("submit", async e => {
    e.preventDefault();
    const g = n => f.elements[n].value.trim();
    const url = g("product_url");
    if (url && !/^https?:\/\//i.test(url)) { toast("Link mora počinjati s https://", true); f.elements.product_url.focus(); return; }
    const row = { item_id: f.dataset.item, supplier_id: g("supplier_id"), currency: g("currency"), source: g("source"), carton_dims: g("carton_dims"), product_url: url || null,
      note: g("note"), fapiao: f.elements.fapiao.checked, valid_until: g("valid_until") || null };
    for (const k of ["price", "moq", "pcs_per_carton", "carton_kg", "lead_days"]) {
      const v = g(k) ? num(g(k)) : null;
      if (Number.isNaN(v)) { toast("Brojevi moraju biti veći od nule.", true); f.elements[k].focus(); return; }
      row[k] = k === "lead_days" && v != null ? Math.round(v) : v;
    }
    if (!row.supplier_id || !row.price) { toast("Izaberi prodavača i upiši cijenu.", true); return; }
    const b = e.submitter; if (b) b.disabled = true;
    try {
      const cr = await ensure();
      row.case_id = cr.id;
      row.chosen = !quotes.some(q => q.item_id === row.item_id && q.chosen) && !quotes.some(q => q.item_id === row.item_id);
      await store.addQuote(row); toast("EXW ponuda spremljena"); await refresh();
    } catch (error) { toast(dbMessage(error), true); if (b) b.disabled = false; }
  }));
  $$("[data-pick]", box).forEach(r => r.addEventListener("change", async () => {
    try { await store.chooseQuote(r.dataset.item, r.dataset.pick); toast("Ponuda izabrana za kalkulaciju"); await refresh(); }
    catch (error) { toast(dbMessage(error), true); }
  }));
  $$("[data-delq]", box).forEach(b => b.addEventListener("click", async () => {
    if (!confirm("Obrisati ovu EXW ponudu?")) return;
    b.disabled = true;
    try { await store.deleteQuote(b.dataset.delq); toast("Ponuda obrisana"); await refresh(); }
    catch (error) { toast(dbMessage(error), true); b.disabled = false; }
  }));
  $$("[data-del]", box).forEach(b => b.addEventListener("click", async () => {
    if (!confirm("Obrisati ovaj artikl iz case-a?")) return;
    b.disabled = true;
    try { await store.deleteItem(b.dataset.del); toast("Artikl obrisan"); await refresh(); }
    catch (error) { toast(dbMessage(error), true); b.disabled = false; }
  }));
}

// ---------- Upiti ----------
const CH_ICON = { wa: "wa", mail: "mail", [model.MANUAL]: "hand" };
const chans = r => `<span class="chs">` + r.channels.map(c => `<span class="ch ch-${c}" title="${c === "wa" ? "WhatsApp +1" : c === model.MANUAL ? "Ručni upit, mimo WhatsAppa" : `team@ · ${r.mail ? r.mail.count : 0} ${r.mail && r.mail.count === 1 ? "mail" : "mailova"}`}">${icon(CH_ICON[c] || "note")}<span class="sr">${c === "wa" ? "WhatsApp" : c === model.MANUAL ? "Ručni upit" : "Email"}</span></span>`).join("") + "</span>";
const PIPE = ["novi", "ponuda", "spreman", "placeno", "isporuceno"];
const listState = { q: "" };
async function renderUpiti(route) {
  const { rows } = await load();
  const counts = model.statusCounts(rows);
  const nReact = rows.filter(r => r.needs).length;
  const nVisit = rows.filter(model.visitOf).length;
  const nManual = rows.filter(r => r.kind === model.MANUAL).length;
  const draw = () => {
    const list = model.filterRows(rows, { status: route.status, q: listState.q });
    $("#rows").innerHTML = list.map(r => `
      <tr>
        <td data-k="Klijent"><a class="row-link" ${linkAttrs("case", r.id, r.needs ? model.REACT : r.kind === model.MANUAL ? model.MANUAL : "")}><strong>${r.needs ? `<span class="flag-dot" title="Treba tvoju reakciju">${icon("flag")}</span>` : ""}${esc(r.name)}</strong><span class="mono">${esc(r.phone || (r.kind === "mail" ? r.email : ""))}</span>${r.needs ? `<span class="t-need">${esc(r.needs.reason)}</span>` : ""}${visitTag(r)}</a></td>
        <td data-k="Kanal" class="t-ch">${chans(r)}</td>
        <td data-k="Država">${esc(r.country || "—")}</td>
        <td data-k="Proizvod"><span>${esc(r.product || "—")}${r.quantity ? `<span class="muted"> · ${esc(r.quantity)}</span>` : ""}</span></td>
        <td data-k="Status">${pill(r.status)}</td>
        <td data-k="Zadnji kontakt" class="t-when"><b class="tw">${esc(model.ago(r.last_at))}${r.last ? " " + lastBy(r.last.by, r.last.channel) : ""}</b><span>${esc(model.fmtBoth(r.last_at))}</span></td>
      </tr>`).join("") || `<tr class="empty"><td colspan="6">${rows.length ? "Ništa ne odgovara pretrazi." : "Još nema upita s WhatsAppa +1 ni na team@."}</td></tr>`;
  };
  app.innerHTML = `
    <div class="head">
      <div><h1>Upiti</h1><p class="sub">Svi upiti s WhatsAppa +1 i team@ i njihov status. Podaci se samo čitaju; ništa se odavde ne šalje.</p></div>
    </div>
    <ol class="pipe">${PIPE.map((s, i) => `<li><a ${linkAttrs("upiti", "", route.status === s ? "" : s)} aria-current="${route.status === s}" class="p-${s}">
      <span class="p-n">${counts[s]}</span><span class="p-l">${esc(model.statusLabel(s))}</span></a>${i < PIPE.length - 1 ? '<span class="p-arrow" aria-hidden="true"></span>' : ""}</li>`).join("")}
      <li class="p-lost"><a ${linkAttrs("upiti", "", route.status === "izgubljen" ? "" : "izgubljen")} aria-current="${route.status === "izgubljen"}"><span class="p-n">${counts.izgubljen}</span><span class="p-l">Izgubljen</span></a></li></ol>
    <div class="tools">
      <label class="search">${icon("search")}<input id="q" type="search" placeholder="Ime, broj, email, država, proizvod" value="${esc(listState.q)}" aria-label="Pretraga"></label>
      <a class="react-chip${nReact ? " hot" : ""}" ${linkAttrs("upiti", "", route.status === model.REACT ? "" : model.REACT)} aria-current="${route.status === model.REACT}">${icon("flag")} Treba moju reakciju <b>${nReact}</b></a>
      <a class="react-chip visit-chip" ${linkAttrs("upiti", "", route.status === model.VISIT ? "" : model.VISIT)} aria-current="${route.status === model.VISIT}">${icon("plane")} Žele doći u Kinu <b>${nVisit}</b></a>
      ${nManual ? `<a class="react-chip manual-chip" ${linkAttrs("upiti", "", route.status === model.MANUAL ? "" : model.MANUAL)} aria-current="${route.status === model.MANUAL}">${icon("hand")} Ručni upiti <b>${nManual}</b></a>` : ""}
      ${route.status ? `<a class="clear" ${linkAttrs("upiti")}>${icon("x")} ${esc(route.status === model.REACT ? "Treba moju reakciju" : route.status === model.VISIT ? "Žele doći u Kinu" : route.status === model.MANUAL ? "Ručni upiti" : model.statusLabel(route.status))}</a>` : ""}
    </div>
    <table class="leads"><thead><tr><th>Klijent</th><th><span class="sr">Kanal</span></th><th>Država</th><th>Proizvod</th><th>Status</th><th>Zadnji kontakt</th></tr></thead><tbody id="rows"></tbody></table>`;
  draw();
  $("#q").addEventListener("input", e => { listState.q = e.target.value; draw(); });
}

// ---------- Emailovi (tadija@ · team@ · sourcing@, read-only) ----------
const mailState = { q: "", box: null, list: [], counts: {}, more: false, seq: 0 };
async function renderEmails(route) {
  const fresh = mailState.box !== route.box;
  mailState.box = route.box;
  const total = ["tadija", "team", "sourcing"].reduce((n, k) => n + (mailState.counts[k] || 0), 0);
  app.innerHTML = `
    <div class="head">
      <div><h1>Emailovi</h1><p class="sub">tadija@, team@ i sourcing@ na jednom mjestu: naslov, kratak sažetak i veza na kupca ili dobavljača. Cijeli mail i prilozi ostaju u Gmailu; odavde se ništa ne šalje.</p></div>
    </div>
    <div class="mail-tools">
      <nav class="seg box-seg" aria-label="Sandučić" id="boxes"></nav>
      <label class="search">${icon("search")}<input id="mq" type="search" placeholder="Naslov, sažetak, ime, email" value="${esc(mailState.q)}" aria-label="Pretraga mailova"></label>
    </div>
    <div id="mail-list" aria-live="polite"><p class="loading">Učitavam mailove…</p></div>`;
  const drawBoxes = () => {
    const all = ["tadija", "team", "sourcing"].reduce((n, k) => n + (mailState.counts[k] || 0), 0);
    $("#boxes").innerHTML = [["", "Sve", all], ...model.MAILBOXES.map(b => [b.id, b.label, mailState.counts[b.id] || 0])].map(([id, label, n]) =>
      `<a ${boxLink(id)} aria-current="${route.box === id ? "page" : "false"}" title="${esc(id ? (model.MAILBOXES.find(b => b.id === id) || {}).hint : "Sva tri sandučeta")}">${esc(label)} <b>${n}</b></a>`).join("");
  };
  const drawList = () => {
    const list = model.filterMails(mailState.list, mailState.q);
    const box = $("#mail-list");
    if (!list.length) {
      box.innerHTML = `<p class="q-empty">${mailState.q ? "Nijedan mail ne odgovara pretrazi." : route.box
        ? `U ${esc(model.mailboxLabel(route.box))} još nema mailova.` : "Još nema mailova. Sinhronizacija upisuje nove svakih 30 minuta."}</p>`;
      return;
    }
    box.innerHTML = model.groupByDay(list).map(g => `
      <section class="day"><h2 class="day-h">${esc(g.day)}</h2>
        <ol class="mails">${g.items.map(mailRow).join("")}</ol></section>`).join("") +
      (mailState.more && !mailState.q ? `<p class="more"><button type="button" class="btn ghost" id="older">Starije</button></p>` : "");
    $("#older")?.addEventListener("click", async e => {
      e.currentTarget.disabled = true;
      try { await fetchPage(true); drawList(); }
      catch (error) { toast(dbMessage(error), true); e.currentTarget.disabled = false; }
    });
  };
  const fetchPage = async (older = false) => {
    const seq = ++mailState.seq;
    const before = older && mailState.list.length ? mailState.list[mailState.list.length - 1].at : "";
    const r = await store.listEmails({ box: route.box, q: mailState.q.trim(), before });
    if (seq !== mailState.seq) return false;
    mailState.list = older ? [...mailState.list, ...r.emails] : r.emails;
    mailState.counts = r.counts; mailState.more = r.more;
    return true;
  };
  if (total || !fresh) drawBoxes();
  if (!fresh && mailState.list.length) drawList();
  // Suppliers are only needed to link a mail to "Dobavljači"; the list still shows if they fail to load.
  try { const [ok] = await Promise.all([fetchPage(), suppliersCache ? null : suppliers().catch(() => [])]); if (ok) { drawBoxes(); drawList(); } }
  catch (error) { $("#mail-list").innerHTML = `<p class="msg bad">${esc(dbMessage(error))}</p>`; }
  let timer;
  $("#mq").addEventListener("input", e => {
    mailState.q = e.target.value; drawList();
    clearTimeout(timer);
    timer = setTimeout(async () => { try { if (await fetchPage()) { drawBoxes(); drawList(); } } catch (error) { toast(dbMessage(error), true); } }, 350);
  });
}
const boxLink = id => `href="${esc(withPreview(model.hrefFor({ view: "emailovi", box: id })))}" data-box="${esc(id)}"`;
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-box]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  history.pushState(null, "", a.getAttribute("href")); render();
});
function mailRow(m) {
  const who = m.counterpart_name || m.counterpart_email;
  const links = model.mailLinks(m, suppliersCache || []);
  return `<li class="mail-row ${m.direction === "in" ? "is-in" : "is-out"}">
    <span class="m-dir" title="${m.direction === "in" ? "Primljen" : "Poslan"}">${icon(m.direction === "in" ? "in" : "out")}<span class="sr">${m.direction === "in" ? "Primljen" : "Poslan"}</span></span>
    <div class="m-body">
      <p class="m-top"><strong class="m-who">${esc(who)}</strong>${m.counterpart_name ? `<span class="m-addr">${esc(m.counterpart_email)}</span>` : ""}</p>
      <p class="m-subj">${esc(m.subject || "(bez naslova)")}</p>
      ${m.summary ? `<p class="m-sum">${esc(m.summary)}</p>` : ""}
      <p class="m-foot">
        <span class="m-box mb-${esc(m.mailbox)}">${esc(model.mailboxLabel(m.mailbox))}</span>
        <span class="m-kind">${esc(model.KIND[m.kind] || "")}</span>
        <time datetime="${esc(m.at)}">${esc(model.fmtBoth(m.at, { withDate: false }))}</time>
      </p>
    </div>
    <div class="m-links">
      ${links.map(l => `<a class="m-link" ${linkAttrs(l.type, l.id)}>${esc(l.label)}</a>`).join("")}
      ${m.thread_url ? `<a class="m-link gm" href="${esc(m.thread_url)}" target="_blank" rel="noopener">Gmail ${icon("ext")}</a>` : ""}
    </div>
  </li>`;
}

// ---------- Dobavljači: one directory for every source ----------
const supState = { q: "", source: "", cat: "", ver: "" };
const SUP_FIELDS = [
  ["name_en", "Naziv (EN)", 200], ["name_cn", "Naziv (中文)", 200], ["uscc", "USCC kod (统一社会信用代码)", 18],
  ["category", "Roba (odvoji zarezom)", 200], ["contact_name", "Kontakt osoba", 120], ["phone", "Telefon", 60],
];
const MARKET_FIELDS = [["market", "Hala / distrikt", 200], ["stand", "Štand", 100], ["entrance", "Ulaz", 60]];
const REACH_FIELDS = [["wechat", "WeChat", 120], ["email", "Email", 200]];
const BANK_FIELDS = [["bank_holder", "Vlasnik računa", 200], ["bank_name", "Banka", 200], ["bank_account", "Broj računa", 80], ["bank_swift", "SWIFT", 20]];
const srcChips = ids => ids.length ? `<span class="srcs">${ids.map(id => `<span class="src s-${esc(id)}">${esc(model.sourceLabel(id))}</span>`).join("")}</span>` : "";
const verBadge = s => s.verified ? `<span class="ver" title="Provjeren dobavljač">${icon("ok")}Provjeren</span>` : "";
async function renderSuppliers(route) {
  const [list, qrows] = await Promise.all([suppliers(true), store.countQuotesBySupplier()]);
  const qn = qrows.reduce((m, r) => (m[r.supplier_id] = (m[r.supplier_id] || 0) + 1, m), {});
  const qsrc = model.quoteSourceMap(qrows);
  const cats = model.categoryTokens(list);
  if (supState.cat && !cats.some(c => c.toLowerCase() === supState.cat.toLowerCase())) supState.cat = "";
  const pending = list.filter(x => x.bank_status === "pending");
  const isNew = new URLSearchParams(location.search).get("novi") === "1";
  const sel = route.id ? list.find(x => x.id === route.id) || null : null;
  app.innerHTML = `
    <div class="head">
      <div><h1>Dobavljači</h1><p class="sub">Tržnica, 1688, Alibaba, Yiwugo, WeChat – sve na jednom mjestu. Jedan dobavljač, jedan red, svi njegovi izvori. Novi ili promijenjen bankovni račun čeka tvoje odobrenje prije bilo kakve uplate.</p></div>
      <a class="btn" id="sup-new" href="${esc(withPreview("/china/?v=dobavljaci&novi=1"))}">${icon("plus")} Novi dobavljač</a>
    </div>
    ${pending.length ? `<p class="alert" role="alert">${icon("warn")} <b>${pending.length} ${pending.length === 1 ? "račun čeka" : "računa čeka"} odobrenje.</b> Ne plaćaj na taj račun dok ga ne provjeriš i odobriš.</p>` : ""}
    <div class="sup-wrap${sel || isNew ? " has-id" : ""}">
      <div class="sup-list">
        <nav class="src-filter" id="src-filter" aria-label="Izvor"></nav>
        <div class="sup-tools">
          <label class="search">${icon("search")}<input id="sq" type="search" placeholder="Naziv, štand, link, WeChat, roba" value="${esc(supState.q)}" aria-label="Pretraga dobavljača"></label>
          <select id="scat" aria-label="Roba"><option value="">Sva roba</option>${cats.map(c => `<option${c.toLowerCase() === supState.cat.toLowerCase() ? " selected" : ""}>${esc(c)}</option>`).join("")}</select>
          <select id="sver" aria-label="Provjera"><option value="">Svi</option><option value="da"${supState.ver === "da" ? " selected" : ""}>Provjereni</option><option value="ne"${supState.ver === "ne" ? " selected" : ""}>Neprovjereni</option></select>
        </div>
        <p class="sup-count" id="sup-count" aria-live="polite"></p>
        <ol id="sup-rows" class="sup-rows"></ol>
      </div>
      <section class="sup-edit" id="sup-edit">${sel || isNew ? "" : '<div class="d-empty"><p>Izaberi dobavljača ili dodaj novog.</p></div>'}</section>
    </div>`;
  const draw = () => {
    const counts = model.sourceCounts(list, qsrc);
    $("#src-filter").innerHTML = [{ id: "", label: "Svi" }, ...model.SUPPLIER_SOURCES].filter(x => !x.id || counts[x.id] || supState.source === x.id)
      .map(x => `<button type="button" data-src="${esc(x.id)}" aria-pressed="${supState.source === x.id}">${esc(x.label)}<b>${counts[x.id] || 0}</b></button>`).join("");
    const rows = model.filterSuppliers(list, supState, qsrc);
    $("#sup-count").textContent = rows.length === list.length ? `${list.length} dobavljača` : `${rows.length} od ${list.length} dobavljača`;
    $("#sup-rows").innerHTML = rows.map(x => `
      <li><a class="sup-item${sel && sel.id === x.id ? " on" : ""}" ${linkAttrs("dobavljaci", x.id)}>
        <span class="q-top"><strong>${esc(x.name_en || x.name_cn)}</strong>${x.bank_status === "none" ? verBadge(x) : bankBadge(x)}</span>
        ${x.name_en && x.name_cn ? `<span class="cn">${esc(x.name_cn)}</span>` : ""}
        ${srcChips(model.supplierSources(x, qsrc[x.id]))}
        <span class="q-meta">${esc([model.SUPPLIER_TYPE[x.supplier_type], x.stand, x.category].filter(Boolean).join(" · ") || "—")}<span>${qn[x.id] || 0} ${(qn[x.id] || 0) === 1 ? "ponuda" : "ponuda"}</span></span>
      </a></li>`).join("") || `<li class="q-empty">${list.length ? "Ništa ne odgovara filteru." : "Još nema dobavljača. Dodaj prvog."}</li>`;
  };
  draw();
  $("#src-filter").addEventListener("click", e => { const b = e.target.closest("[data-src]"); if (!b) return; supState.source = b.dataset.src; draw(); });
  $("#sq").addEventListener("input", e => { supState.q = e.target.value; draw(); });
  $("#scat").addEventListener("change", e => { supState.cat = e.target.value; draw(); });
  $("#sver").addEventListener("change", e => { supState.ver = e.target.value; draw(); });
  $("#sup-new").addEventListener("click", e => { e.preventDefault(); history.pushState(null, "", e.currentTarget.getAttribute("href")); render(); });
  if (sel || isNew) await renderSupplierEditor(sel, list, qsrc[sel ? sel.id : ""] || []);
}

const linkRow = (l = {}) => `<li class="lk">
  <label>Izvor<select name="lk_kind">${model.LINK_KINDS.map(k => `<option value="${k}"${(l.kind || "1688") === k ? " selected" : ""}>${esc(model.sourceLabel(k))}</option>`).join("")}</select></label>
  <label class="w2">Link na radnju / profil<input name="lk_url" type="url" inputmode="url" maxlength="500" placeholder="https://" value="${esc(l.url || "")}" spellcheck="false"></label>
  <label>Naziv radnje<input name="lk_name" maxlength="200" value="${esc(l.name || "")}"></label>
  <label>Tip<select name="lk_type"><option value="">—</option><option value="tvornica"${l.type === "tvornica" ? " selected" : ""}>Tvornica</option><option value="trgovac"${l.type === "trgovac" ? " selected" : ""}>Trgovac</option></select></label>
  <label>Ocjena<input name="lk_rating" maxlength="40" value="${esc(l.rating || "")}" placeholder="npr. 4.8"></label>
  <label>Godina na platformi<input name="lk_years" type="number" min="0" max="100" inputmode="numeric" value="${l.years ?? ""}"></label>
  <button type="button" class="lk-del" aria-label="Ukloni izvor">${icon("x")}</button>
</li>`;

async function renderSupplierEditor(sup, list = [], quoteSources = []) {
  const box = $("#sup-edit");
  const [log, quotes] = sup ? await Promise.all([store.supplierLog(sup.id), store.supplierQuotes(sup.id).catch(() => [])]) : [[], []];
  const hist = model.supplierHistory(quotes);
  // Client names for "Predmeti"; the dossier list still shows if the inbox cannot load.
  const rows = hist.cases.length ? await load().then(c => c.rows).catch(() => []) : [];
  const clients = new Map(rows.map(r => [r.id, r.name]));
  const v = k => esc(sup ? sup[k] ?? "" : "");
  const prev = sup && sup.bank_prev;
  box.innerHTML = `
    <a class="d-back" ${linkAttrs("dobavljaci")}>${icon("back")} Svi dobavljači</a>
    <form id="sup-form" class="sup-form" autocomplete="off" novalidate>
      <h2>${sup ? esc(model.supplierName(sup)) : "Novi dobavljač"}</h2>
      ${sup ? `<div class="sup-head">${srcChips(model.supplierSources(sup, quoteSources))}${verBadge(sup)}</div>` : ""}
      <fieldset><legend>Firma</legend>
        ${SUP_FIELDS.map(([k, label, max]) => `<label class="${k === "category" ? "w2" : ""}">${esc(label)}<input name="${k}" maxlength="${max}" value="${v(k)}"${k === "uscc" ? ' spellcheck="false" autocapitalize="characters"' : ""}></label>`).join("")}
        <label>Tip<select name="supplier_type"><option value="">Ne znam</option>${Object.entries(model.SUPPLIER_TYPE).map(([k, l]) => `<option value="${k}"${sup && sup.supplier_type === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="chk"><input type="checkbox" name="verified"${sup && sup.verified ? " checked" : ""}> Provjeren dobavljač <small>licence, firma, uzorak ili posjeta</small></label>
        <label class="w2">Napomena<textarea name="note" rows="2" maxlength="3000">${v("note")}</textarea></label>
      </fieldset>
      <fieldset><legend>Yiwu tržnica</legend>
        ${MARKET_FIELDS.map(([k, label, max]) => `<label class="${k === "market" ? "w2" : ""}">${esc(label)}<input name="${k}" maxlength="${max}" value="${v(k)}"></label>`).join("")}
      </fieldset>
      <fieldset><legend>WeChat i email</legend>
        ${REACH_FIELDS.map(([k, label, max]) => `<label>${esc(label)}<input name="${k}" maxlength="${max}" value="${v(k)}"${k === "email" ? ' type="email" spellcheck="false"' : ' spellcheck="false"'}></label>`).join("")}
      </fieldset>
      <fieldset class="links-set"><legend>Online radnje <small>1688, Alibaba, Yiwugo, Made-in-China</small></legend>
        <ol class="lks" id="lks">${(sup && Array.isArray(sup.links) ? sup.links : []).map(linkRow).join("")}</ol>
        <button type="button" class="btn ghost" id="lk-add">${icon("plus")} Dodaj radnju</button>
      </fieldset>
      <fieldset class="bankset b-${esc(sup ? sup.bank_status : "none")}"><legend>Bankovni račun ${sup ? bankBadge(sup) : ""}</legend>
        ${sup && sup.bank_status === "pending" ? `<div class="bank-warn" role="alert">${icon("warn")}<div><b>${prev ? "Račun je promijenjen." : "Novi račun."} Ne plaćaj dok ga ne odobriš.</b>
          <p>Provjeri račun direktno s prodavačem (poziv ili WeChat glasom, ne samo poruka) i da vlasnik računa odgovara firmi i USCC kodu.</p>
          ${prev ? `<dl class="cmp"><dt>Prije (odobren)</dt><dd>${esc([prev.bank_holder, prev.bank_name, prev.bank_account, prev.bank_swift].filter(Boolean).join(" · "))}</dd>
            <dt>Sada (novo)</dt><dd>${esc([sup.bank_holder, sup.bank_name, sup.bank_account, sup.bank_swift].filter(Boolean).join(" · "))}</dd></dl>` : ""}
          <button type="button" class="btn danger" id="approve">Odobri račun</button></div></div>` : ""}
        ${sup && sup.bank_status === "approved" ? `<p class="hint">Odobrio ${esc(sup.bank_approved_by || "")} · ${esc(model.fmtBoth(sup.bank_approved_at))}</p>` : ""}
        ${BANK_FIELDS.map(([k, label, max]) => `<label class="${k === "bank_account" ? "w2" : ""}">${esc(label)}<input name="${k}" maxlength="${max}" value="${v(k)}" spellcheck="false"></label>`).join("")}
      </fieldset>
      <div class="sup-actions"><button class="btn" type="submit">${sup ? "Spremi izmjene" : "Dodaj dobavljača"}</button></div>
    </form>
    ${sup ? `<section class="d-sec"><h3><span>·</span>Zadnje ponude</h3>
      ${hist.quotes.length ? `<table class="sq-table"><thead><tr><th>Artikal</th><th>Cijena EXW</th><th>Status</th><th>Izvor</th><th>Datum</th></tr></thead><tbody>
        ${hist.quotes.slice(0, 12).map(q => { const c = model.confidence(q); return `<tr class="${q.chosen ? "on" : ""}">
          <td data-k="Artikal">${q.conversation_id ? `<a ${linkAttrs("case", q.conversation_id)}>${esc(q.product || "Artikal")}</a>` : esc(q.product || "—")}${q.product_url ? ` <a class="q-url" href="${esc(q.product_url)}" target="_blank" rel="noopener noreferrer">proizvod ↗</a>` : ""}</td>
          <td data-k="Cijena" class="num">${esc(model.fmtPrice(q.price, q.currency))}${q.unit ? `<span class="muted"> / ${esc(q.unit)}</span>` : ""}${q.moq ? `<span class="muted"> · MOQ ${esc(q.moq)}</span>` : ""}</td>
          <td data-k="Status">${c ? `<span class="conf c-${c}">${c === "potvrdeno" ? "POTVRĐENO" : "OKVIRNO"}</span>` : '<span class="muted">—</span>'}${q.chosen ? ' <span class="conf c-potvrdeno">izabrana</span>' : ""}</td>
          <td data-k="Izvor">${esc(model.sourceLabel({ sourcing: "email" }[q.source] || q.source) || "—")}</td>
          <td data-k="Datum"><time datetime="${esc(q.created_at)}">${esc(model.fmtBoth(q.created_at))}</time></td></tr>`; }).join("")}
      </tbody></table>` : '<p class="muted">Još nema ponuda od ovog dobavljača.</p>'}</section>
    <section class="d-sec"><h3><span>·</span>Predmeti</h3>
      ${hist.cases.length ? `<ul class="sup-cases">${hist.cases.map(c => `<li><a ${linkAttrs("case", c.conversation_id)}><strong>${esc(clients.get(c.conversation_id) || "Predmet kupca")}</strong>${c.chosen ? ' <span class="conf c-potvrdeno">izabran</span>' : ""}<span>${esc(c.products.join(", ") || "—")}</span></a></li>`).join("")}</ul>` : '<p class="muted">Dobavljač se još ne pojavljuje ni u jednom predmetu.</p>'}</section>
    <section class="d-sec"><h3><span>·</span>Dnevnik dobavljača</h3>
      <ol class="log">${log.map(e => `<li><time datetime="${esc(e.at)}">${esc(model.fmtBoth(e.at))}</time><span class="log-who">${esc(model.actorLabel(e.actor_email))}</span><p>${esc(model.describeLog(e))}</p></li>`).join("") || "<li><p>Nema zapisa.</p></li>"}</ol></section>` : ""}`;
  if (!matchMedia("(min-width: 980px)").matches) window.scrollTo(0, 0);

  $("#sup-form").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, row = {};
    for (const [k] of [...SUP_FIELDS, ...MARKET_FIELDS, ...REACH_FIELDS, ...BANK_FIELDS, ["note"], ["supplier_type"]]) row[k] = f.elements[k].value.trim();
    row.uscc = row.uscc.toUpperCase().replace(/\s/g, "") || null;
    row.verified = f.elements.verified.checked;
    row.links = $$("#lks .lk").map(li => {
      const g = n => li.querySelector(`[name="${n}"]`).value.trim();
      const y = g("lk_years");
      return { kind: g("lk_kind"), url: g("lk_url"), name: g("lk_name"), type: g("lk_type"), rating: g("lk_rating"), years: y === "" ? null : Math.max(0, Math.min(100, Math.round(Number(y)) || 0)) };
    }).filter(l => l.url || l.name);
    const badUrl = row.links.find(l => !model.validShopUrl(l.url));
    if (badUrl) { toast("Link radnje mora počinjati s https://", true); return; }
    if (!row.name_en && !row.name_cn) { toast("Upiši naziv firme (EN ili kineski).", true); f.elements.name_en.focus(); return; }
    if (!model.validUscc(row.uscc)) { toast("USCC kod ima 18 znakova (brojevi i velika slova bez I, O, S, V, Z).", true); f.elements.uscc.focus(); return; }
    const dups = model.findDuplicates(row, list, sup ? sup.id : null);
    if (dups.length && !confirm(`Možda već postoji:\n${dups.map(d => `• ${model.supplierName(d.supplier)} (${d.why.join(", ")})`).join("\n")}\n\nAko je isti dobavljač, otkaži i dodaj izvor postojećem. Ipak spremiti kao novog?`)) return;
    const bankChanged = sup ? BANK_FIELDS.some(([k]) => (sup[k] || "") !== row[k]) : BANK_FIELDS.some(([k]) => row[k]);
    if (sup && bankChanged && sup.bank_status === "approved" &&
        !confirm("Mijenjaš ODOBREN bankovni račun. Novi račun će čekati tvoje odobrenje i do tada se na njega ne plaća. Nastaviti?")) return;
    const b = e.submitter; if (b) b.disabled = true;
    try {
      const saved = await store.saveSupplier(row, sup ? sup.id : null);
      toast(bankChanged && saved.bank_status === "pending" ? "Spremljeno · račun čeka odobrenje" : "Dobavljač spremljen", bankChanged && saved.bank_status === "pending");
      suppliersCache = null; go({ view: "dobavljaci", id: saved.id });
    } catch (error) { toast(dbMessage(error), true); if (b) b.disabled = false; }
  });
  $("#lk-add").addEventListener("click", () => {
    if ($$("#lks .lk").length >= 12) { toast("Najviše 12 radnji po dobavljaču.", true); return; }
    $("#lks").insertAdjacentHTML("beforeend", linkRow()); $("#lks .lk:last-child [name=lk_url]").focus();
  });
  $("#lks").addEventListener("click", e => { const b = e.target.closest(".lk-del"); if (b) b.closest(".lk").remove(); });
  $("#approve")?.addEventListener("click", async e => {
    const acct = [sup.bank_holder, sup.bank_account].filter(Boolean).join(", ");
    if (!confirm(`Odobriti račun ${acct}? Potvrdi samo ako si ga provjerio direktno s prodavačem.`)) return;
    e.currentTarget.disabled = true;
    try { await store.approveBank(sup.id); toast("Račun odobren"); suppliersCache = null; go({ view: "dobavljaci", id: sup.id }); }
    catch (error) { toast(dbMessage(error), true); e.currentTarget.disabled = false; }
  });
}

function renderNoAccess() {
  app.innerHTML = `<div class="noaccess"><h1>Nemaš pristup</h1><p>TADEX CHINA je samo za admina.</p><a class="btn" href="/">Nazad u Hub</a></div>`;
}

async function render() {
  const route = model.parseRoute(location.search);
  document.title = `${{ upiti: "Upiti", dobavljaci: "Dobavljači", emailovi: "Emailovi" }[route.view] || "Case file"} · TADEX CHINA · TADEX Hub`;
  $$(".tabs a").forEach(a => a.setAttribute("aria-current", String(a.dataset.tab === route.view)));
  // Four tabs can be wider than a phone: keep the current one in view.
  const cur = $('.tabs a[aria-current="true"]'); if (cur) { const t = cur.parentElement; t.scrollLeft = cur.offsetLeft + cur.offsetWidth > t.offsetLeft + t.clientWidth ? t.scrollWidth : 0; }
  try {
    if (route.view === "upiti") return await renderUpiti(route);
    if (route.view === "dobavljaci") return await renderSuppliers(route);
    if (route.view === "emailovi") return await renderEmails(route);
    return await renderCaseFile(route);
  } catch (error) {
    app.innerHTML = `<p class="msg bad">${esc(dbMessage(error))}</p>`;
  }
}

async function boot() {
  let session = null;
  try { session = await getSession(); }
  catch (error) {
    if (error && error.code !== "pending" && error.code !== "not_connected") { app.textContent = error.message || "Prijava nije uspjela."; return; }
  }
  if (!session) { location.replace("/?next=" + encodeURIComponent(location.pathname + location.search)); return; }
  me = session.profile;
  const who = $("#who"); if (who) who.textContent = me.full_name || session.user.email;
  $("#signout")?.addEventListener("click", async () => { await signOut(); location.href = "/"; });
  if (!model.canUse(me)) { renderNoAccess(); return; }
  startHeartbeat("hub");
  if (store.demo) $("#demo-flag").hidden = false;
  const tabs = $(".tabs"); tabs.hidden = false;
  tabs.querySelectorAll("a").forEach(a => {
    const view = a.dataset.tab;
    a.dataset.go = view; a.dataset.id = ""; a.dataset.status = "";
    a.href = withPreview(model.hrefFor({ view }));
  });
  await render();
}
boot();
