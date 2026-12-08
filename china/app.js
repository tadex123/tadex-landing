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
};
const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

let me = null;
let cache = null; // { leads, cases, rows }

function toast(text, bad) {
  const t = $("#toast"); t.textContent = text; t.className = "on" + (bad ? " bad" : "");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => (t.className = ""), 3200);
}
function dbMessage(error) {
  const blob = `${error && error.message || ""} ${error && error.details || ""}`;
  if ((error && error.code) === "42501" || /permission denied|row-level security|Unauthorized|403/i.test(blob)) return "Nemaš pravo za ovu radnju.";
  if ((error && error.code) === "42P01" || /relation .*cn_|Could not find the table/i.test(blob)) return "TADEX CHINA baza još nije uključena.";
  if (/WhatsApp podaci/.test(blob)) return "WhatsApp podaci se trenutno ne mogu učitati. Pokušaj za minut.";
  if (/Failed to fetch|NetworkError|network/i.test(blob)) return "Nema veze s internetom. Pokušaj ponovo.";
  return "Radnja nije uspjela. Pokušaj ponovo.";
}
async function load(force = false) {
  if (cache && !force) return cache;
  const [leads, cases] = await Promise.all([store.listLeads(), store.listCases()]);
  cache = { leads, cases, rows: model.joinRows(leads, cases) };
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
const CASE_FILTERS = [["spreman", "Spremni"], ["placeno", "Plaćeno"], ["isporuceno", "Isporučeno"]];
async function renderCaseFile(route) {
  const { rows } = await load();
  const all = rows.filter(r => model.CASE_STATUSES.includes(r.status));
  const status = model.CASE_STATUSES.includes(route.status) ? route.status : "spreman";
  const list = model.filterRows(all, { status });
  const counts = model.statusCounts(all);
  const id = route.id || (matchMedia("(min-width: 980px)").matches && list[0] ? list[0].conversation_id : "");
  app.innerHTML = `
    <div class="desk${route.id ? " has-id" : ""}">
      <aside class="queue" aria-label="Klijenti">
        <div class="q-head">
          <h1>Case file</h1>
          <p class="sub">Klijenti koji su na WhatsAppu rekli da žele platiti. Sve o klijentu na jednom mjestu, prije uplate.</p>
        </div>
        <div class="seg" role="tablist">${CASE_FILTERS.map(([s, l]) =>
          `<a role="tab" aria-selected="${s === status}" ${linkAttrs("case", "", s === "spreman" ? "" : s)}>${l}<b>${counts[s]}</b></a>`).join("")}</div>
        <ol class="q-list">${list.map(r => `
          <li><a class="q-item${r.conversation_id === id ? " on" : ""}" ${linkAttrs("case", r.conversation_id, status === "spreman" ? "" : status)}>
            <span class="q-top"><strong>${esc(r.name)}</strong><span class="q-ago">${esc(model.ago(r.last_at))}</span></span>
            <span class="q-prod">${esc(r.product || "Proizvod još nije poznat")}${r.quantity ? ` · ${esc(r.quantity)}` : ""}</span>
            <span class="q-meta">${esc(r.country || "—")}${r.lead && r.lead.agreed_price ? `<span class="q-price">${esc(r.lead.agreed_price)}</span>` : ""}</span>
          </a></li>`).join("") || `<li class="q-empty">${status === "spreman" ? "Trenutno nema klijenata spremnih za uplatu. Čim WhatsApp AI javi „SPREMAN ZA UPLATU”, klijent se pojavi ovdje." : "Nema klijenata s ovim statusom."}</li>`}</ol>
        <a class="q-all" ${linkAttrs("upiti")}>Svi upiti (${rows.length}) ${icon("chev")}</a>
      </aside>
      <section class="dossier" id="dossier" aria-live="polite">${id ? '<p class="loading">Učitavam dosje…</p>' : '<div class="d-empty"><p>Izaberi klijenta lijevo.</p></div>'}</section>
    </div>`;
  if (id) await renderDossier(id, status);
}

async function renderDossier(id, status) {
  const box = $("#dossier");
  let c;
  try { c = await store.getCase(id); }
  catch (error) { box.innerHTML = `<p class="msg bad">${esc(dbMessage(error))}</p>`; return; }
  if (!c) { box.innerHTML = '<p class="msg">Ovaj razgovor više ne postoji.</p>'; return; }
  const caseRow = cache.cases.find(x => x.conversation_id === id) || null;
  const [items, log] = caseRow ? await Promise.all([store.listItems(caseRow.id), store.listLog(caseRow.id)]) : [[], []];
  const row = model.joinRows([c], caseRow ? [caseRow] : [])[0];
  const l = c.lead || {}, k = c.contact || {};
  const auto = model.autoStatus(c.lead);
  const facts = [["Segment", l.segment], ["Budžet", l.budget_range], ["Hitnost", l.urgency], ["Prijevoz", l.shipping], ["Jezik", l.language], ["Ocjena", l.score != null ? `${l.score}/100` : ""]].filter(([, v]) => v);
  const msgs = c.messages || [];
  const phoneDigits = String(k.wa_id || "").replace(/[^\d]/g, "");
  box.innerHTML = `
    <a class="d-back" ${linkAttrs("case", "", status === "spreman" ? "" : status)}>${icon("back")} Svi klijenti</a>
    <header class="d-head">
      <div>
        <p class="d-k">Case · ${esc(model.statusLabel(row.status))}</p>
        <h2>${esc(row.name)}</h2>
        <p class="d-sub">${esc([row.product, row.quantity].filter(Boolean).join(" · ") || "Proizvod još nije poznat")}</p>
      </div>
      <div class="d-status">
        <label for="st">Status</label>
        <select id="st">
          <option value="">Auto · ${esc(model.statusLabel(auto))}</option>
          ${model.STATUSES.map(s => `<option value="${s.id}" ${caseRow && caseRow.status === s.id ? "selected" : ""}>${esc(s.label)}</option>`).join("")}
        </select>
      </div>
    </header>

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

    <section class="d-sec" aria-labelledby="s2"><h3 id="s2"><span>02</span>Razgovor na WhatsAppu</h3>
      <p class="summary">${esc(l.summary || "AI još nije napisao sažetak.")}</p>
      ${facts.length ? `<ul class="facts">${facts.map(([a, b]) => `<li><span>${esc(a)}</span>${esc(b)}</li>`).join("")}</ul>` : ""}
      ${msgs.length ? `<details class="chat"><summary>Cijeli razgovor · ${msgs.length} poruka</summary>
        <ol>${msgs.map(m => `<li class="b ${m.direction === "in" ? "in" : "out"} a-${esc(m.author)}">
          <span class="b-who">${esc({ client: "Klijent", ai: "AI", tadija: "Tadija", system: "Sistem" }[m.author] || m.author)}</span>
          <p>${esc(m.body)}${m.media ? ` <em>· ${m.media} prilog</em>` : ""}</p>
          <time datetime="${esc(m.created_at)}">${esc(model.fmtBoth(m.created_at))}</time></li>`).join("")}</ol></details>` : ""}
    </section>

    <section class="d-sec" aria-labelledby="s3"><h3 id="s3"><span>03</span>Artikli i količine</h3>
      ${l.product ? `<p class="from-wa"><span>Iz WhatsAppa</span>${esc(l.product)}${l.quantity ? ` · ${esc(l.quantity)}` : ""}</p>` : ""}
      <ul class="items">${items.map(it => `<li><span class="it-name">${esc(it.product)}</span><span class="it-qty">${it.quantity != null ? esc(Number(it.quantity).toLocaleString("bs-BA")) : "—"} ${esc(it.unit)}</span>
        <button type="button" class="ic-btn" data-del="${esc(it.id)}" aria-label="Obriši ${esc(it.product)}">${icon("x")}</button></li>`).join("")}</ul>
      <form class="add-item" id="add-item" autocomplete="off">
        <input name="product" placeholder="Artikl, npr. Šarke 3D sa usporivačem" maxlength="300" required aria-label="Artikl">
        <input name="quantity" inputmode="decimal" placeholder="Količina" aria-label="Količina">
        <select name="unit" aria-label="Jedinica"><option>kom</option><option>par</option><option>kutija</option><option>karton</option><option>kg</option><option>m</option><option>set</option></select>
        <button class="btn" type="submit">Dodaj</button>
      </form>
    </section>

    <section class="d-sec later" aria-labelledby="s4"><h3 id="s4"><span>04</span>EXW Yiwu ponude prodavača</h3>
      <p>Ovdje dolaze 2–3 potvrđene EXW ponude po artiklu: prodavač i štand, cijena/kom u RMB, MOQ, kom/karton, karton (dimenzije, težina), rok izrade, važenje, fapiao, izvor (Yiwugo chat · sourcing@ · WeChat). <b>Faza 2.</b></p>
    </section>

    <section class="d-sec" aria-labelledby="s5"><h3 id="s5"><span>05</span>Kalkulacija i poslana ponuda</h3>
      <dl class="kv">
        <dt>Ponuda</dt><dd>${esc({ none: "Nije poslana", queued: "U redu za slanje", draft_ready: "Nacrt spreman", sent: "Poslana" }[l.offer_status] || "Nije poslana")}</dd>
        <dt>Poslana</dt><dd>${l.offer_sent_at ? when(l.offer_sent_at) : "—"}</dd>
        <dt>Napomena</dt><dd>${esc(l.offer_note || "—")}</dd>
        <dt>Dogovoreno</dt><dd class="strong">${esc(l.agreed_price || "—")}</dd>
        <dt>Spreman za uplatu</dt><dd>${l.payment_ready_at ? when(l.payment_ready_at) : "—"}</dd>
      </dl>
      <p class="later-note">Kalkulacija iz EXW ponuda (prijevoz, carina, provizija) dolazi u fazi 2.</p>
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
      const now = cache.rows.find(r => r.conversation_id === id);
      const next = now && model.CASE_STATUSES.includes(now.status) ? now.status : status;
      go({ view: "case", id, status: next === "spreman" ? "" : next });
    }
    catch (error) { toast(dbMessage(error), true); sel.disabled = false; }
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
  $$("[data-del]", box).forEach(b => b.addEventListener("click", async () => {
    if (!confirm("Obrisati ovaj artikl iz case-a?")) return;
    b.disabled = true;
    try { await store.deleteItem(b.dataset.del); toast("Artikl obrisan"); await refresh(); }
    catch (error) { toast(dbMessage(error), true); b.disabled = false; }
  }));
}

// ---------- Upiti ----------
const PIPE = ["novi", "ponuda", "spreman", "placeno", "isporuceno"];
const listState = { q: "" };
async function renderUpiti(route) {
  const { rows } = await load();
  const counts = model.statusCounts(rows);
  const draw = () => {
    const list = model.filterRows(rows, { status: route.status, q: listState.q });
    $("#rows").innerHTML = list.map(r => `
      <tr>
        <td data-k="Klijent"><a class="row-link" ${linkAttrs("case", r.conversation_id)}><strong>${esc(r.name)}</strong><span class="mono">${esc(r.phone)}</span></a></td>
        <td data-k="Država">${esc(r.country || "—")}</td>
        <td data-k="Proizvod"><span>${esc(r.product || "—")}${r.quantity ? `<span class="muted"> · ${esc(r.quantity)}</span>` : ""}</span></td>
        <td data-k="Status">${pill(r.status)}</td>
        <td data-k="Zadnja poruka" class="t-when">${esc(model.ago(r.last_at))}<span>${esc(model.fmtBoth(r.last_at))}</span></td>
      </tr>`).join("") || `<tr class="empty"><td colspan="5">${rows.length ? "Ništa ne odgovara pretrazi." : "Još nema upita s WhatsAppa +1."}</td></tr>`;
  };
  app.innerHTML = `
    <div class="head">
      <div><h1>Upiti</h1><p class="sub">Svi leadovi s WhatsAppa +1 (341) 212-7888. Podaci se samo čitaju iz WhatsApp sistema.</p></div>
    </div>
    <ol class="pipe">${PIPE.map((s, i) => `<li><a ${linkAttrs("upiti", "", route.status === s ? "" : s)} aria-current="${route.status === s}" class="p-${s}">
      <span class="p-n">${counts[s]}</span><span class="p-l">${esc(model.statusLabel(s))}</span></a>${i < PIPE.length - 1 ? '<span class="p-arrow" aria-hidden="true"></span>' : ""}</li>`).join("")}
      <li class="p-lost"><a ${linkAttrs("upiti", "", route.status === "izgubljen" ? "" : "izgubljen")} aria-current="${route.status === "izgubljen"}"><span class="p-n">${counts.izgubljen}</span><span class="p-l">Izgubljen</span></a></li></ol>
    <div class="tools">
      <label class="search">${icon("search")}<input id="q" type="search" placeholder="Ime, broj, država, proizvod" value="${esc(listState.q)}" aria-label="Pretraga"></label>
      ${route.status ? `<a class="clear" ${linkAttrs("upiti")}>${icon("x")} ${esc(model.statusLabel(route.status))}</a>` : ""}
    </div>
    <table class="leads"><thead><tr><th>Klijent</th><th>Država</th><th>Proizvod</th><th>Status</th><th>Zadnja poruka</th></tr></thead><tbody id="rows"></tbody></table>`;
  draw();
  $("#q").addEventListener("input", e => { listState.q = e.target.value; draw(); });
}

function renderNoAccess() {
  app.innerHTML = `<div class="noaccess"><h1>Nemaš pristup</h1><p>TADEX CHINA je samo za admina.</p><a class="btn" href="/">Nazad u Hub</a></div>`;
}

async function render() {
  const route = model.parseRoute(location.search);
  document.title = `${route.view === "upiti" ? "Upiti" : "Case file"} · TADEX CHINA · TADEX Hub`;
  $$(".tabs a").forEach(a => a.setAttribute("aria-current", String(a.dataset.tab === route.view)));
  try {
    if (route.view === "upiti") return await renderUpiti(route);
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
