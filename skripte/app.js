// Prodajne skripte (TADEX China EN/BS, STRONG BS). Every approved hub member; text lives in ./data.js.
import { getSession, startHeartbeat } from "/auth.js";
import { SCRIPTS, UPDATED } from "./data.js";

const app = document.querySelector("#app");
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LOCAL_PREVIEW = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("preview");
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

const params = new URLSearchParams(location.search);
// Default tab follows the hub side the person last used (TADEX / STRONG); a ?s= link wins.
const sideDefault = store.get("hub-company") === "strong" ? "strong" : "tadex";
let scriptId = SCRIPTS.some(s => s.id === params.get("s")) ? params.get("s") : (store.get("skripte-tab") || sideDefault);
if (!SCRIPTS.some(s => s.id === scriptId)) scriptId = SCRIPTS[0].id;
const langOf = s => {
  const saved = store.get("skripte-lang-" + s.id);
  return s.langs.some(l => l.id === saved) ? saved : s.langs[0].id;
};

const txt = (v, lang) => (v && typeof v === "object") ? (v[lang] ?? v.bs ?? v.en ?? "") : (v ?? "");
const COPY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';

function lineHtml(l, lang) {
  if (l.tip) return `<li class="tip"><span class="tip-k">Za nas</span><p>${esc(txt(l.tip, lang))}</p></li>`;
  const s = txt(l.say, lang);
  return `<li class="say"><p>${esc(s)}</p><button type="button" class="copy" data-copy="${esc(s)}" aria-label="Kopiraj rečenicu">${COPY_SVG}<span>Kopiraj</span></button></li>`;
}

function objectionsHtml(list, lang) {
  return `<div class="objs">${list.map((o, i) => `
    <details class="obj"${i === 0 ? " open" : ""}>
      <summary><span>${esc(txt(o.q, lang))}</span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary>
      <div class="obj-a"><p>${esc(txt(o.a, lang))}</p>
        <button type="button" class="copy" data-copy="${esc(txt(o.a, lang))}" aria-label="Kopiraj odgovor">${COPY_SVG}<span>Kopiraj</span></button></div>
    </details>`).join("")}</div>`;
}

function pricesHtml(p) {
  return `<section class="block prices" id="cijene" aria-labelledby="cijene-t">
    <div class="block-head"><h2 id="cijene-t">Cijene i uslovi · decembar 2026</h2>
      <p class="goal">${esc(p.note)}</p></div>
    <div class="facts">
      <div><b>Rate</b><span>30 % učešća + 11 rata, 0 % kamate, bez naknade</span></div>
      <div><b>Gotovina</b><span>−5 % do 31. 12. 2026. Više ne dajemo.</span></div>
      <div><b>Dostava</b><span>Besplatna u BiH, za sve kupce</span></div>
      <div><b>Garancija</b><span>3 god. / 3.000 h uz servis u STRONG-u</span></div>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th scope="col">Model</th><th scope="col">Cijena (i na rate)</th><th scope="col">Učešće 30 %</th><th scope="col">11 rata po</th><th scope="col">Gotovina −5 %</th><th scope="col">Brza spojnica</th></tr></thead>
      <tbody>${p.rows.map(r => `<tr${r.paused ? ' class="paused"' : ""}>
        <th scope="row"><b>${esc(r.model)}</b><small>${esc(r.kind)}</small>${r.paused ? `<em>${esc(r.paused)}</em>` : ""}</th>
        <td data-k="Cijena">${esc(r.price)} KM</td><td data-k="Učešće">${esc(r.down)} KM</td><td data-k="Rata">${esc(r.rate)} KM</td>
        <td data-k="Gotovina">${esc(r.cash)} KM</td><td data-k="Spojnica">${r.coupler ? "Da" : "Ne"}</td></tr>`).join("")}</tbody>
    </table></div>
    <p class="small muted">Mehanički palac ne ide ni uz jedan bager.</p>
  </section>`;
}

function render() {
  const s = SCRIPTS.find(x => x.id === scriptId);
  const lang = langOf(s);
  const tabs = SCRIPTS.map(x => `<button type="button" role="tab" class="tab tab-${x.id}" data-tab="${x.id}" aria-selected="${x.id === s.id}">${esc(x.label)}</button>`).join("");
  const langs = s.langs.length > 1 ? `<div class="langs" role="group" aria-label="Jezik skripte">${s.langs.map(l =>
    `<button type="button" class="lang" data-lang="${l.id}" aria-pressed="${l.id === lang}"><span class="l-long">${esc(l.label)}</span><span class="l-short">${esc(l.id.toUpperCase())}</span></button>`).join("")}</div>` : "";
  const nav = [...(s.prices ? [{ id: "cijene", title: { bs: "Cijene" } }] : []), ...s.sections].map(sec =>
    `<a href="#${sec.id}">${esc(txt(sec.title, lang).replace(/^\d+\.\s*/, ""))}</a>`).join("");

  app.innerHTML = `
    <div class="intro">
      <div><h1>Prodajne skripte</h1><p class="lede">Otvori dok razgovaraš s kupcem. Rečenice prilagodi sebi; dugme <b>Kopiraj</b> stavlja tekst u Viber, WhatsApp ili mail.</p></div>
      <p class="updated">Ažurirano ${esc(UPDATED)}</p>
    </div>
    <div class="switchbar">
      <div class="tabs" role="tablist" aria-label="Skripta">${tabs}</div>
      ${langs}
    </div>
    <div class="layout">
      <nav class="toc" aria-label="Dijelovi skripte">${nav}</nav>
      <div class="content">
        <p class="lead-in">${esc(txt(s.intro, lang))}</p>
        <section class="block rules" aria-labelledby="rules-t">
          <h2 id="rules-t">${lang === "en" ? "Rules" : "Pravila"}</h2>
          <ul>${s.rules.map(r => `<li>${esc(txt(r, lang))}</li>`).join("")}</ul>
        </section>
        ${s.prices ? pricesHtml(s.prices) : ""}
        ${s.sections.map(sec => `
          <section class="block" id="${sec.id}" aria-labelledby="${sec.id}-t">
            <div class="block-head"><h2 id="${sec.id}-t">${esc(txt(sec.title, lang))}</h2>
              <p class="goal">${esc(txt(sec.goal, lang))}</p></div>
            ${sec.lines ? `<ul class="lines">${sec.lines.map(l => lineHtml(l, lang)).join("")}</ul>` : ""}
            ${sec.objections ? objectionsHtml(sec.objections, lang) : ""}
          </section>`).join("")}
      </div>
    </div>`;

  app.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => {
    scriptId = b.dataset.tab; store.set("skripte-tab", scriptId);
    history.replaceState(null, "", "?s=" + scriptId);
    render(); window.scrollTo({ top: 0 });
  }));
  app.querySelectorAll("[data-lang]").forEach(b => b.addEventListener("click", () => {
    store.set("skripte-lang-" + s.id, b.dataset.lang); render();
  }));
  app.querySelectorAll("[data-copy]").forEach(b => b.addEventListener("click", () => copy(b)));
}

let toastTimer = null;
function toast(msg) {
  const el = document.querySelector("#toast");
  el.textContent = msg; el.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("on"), 1800);
}
async function copy(btn) {
  const text = btn.dataset.copy;
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", "");
    ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.append(ta); ta.select();
    try { document.execCommand("copy"); } catch { /* ignore */ } ta.remove();
  }
  btn.classList.add("done"); setTimeout(() => btn.classList.remove("done"), 1200);
  toast("Kopirano");
}

async function boot() {
  if (LOCAL_PREVIEW) { render(); return; }
  let session = null;
  try { session = await getSession(); } catch { session = null; }
  if (!session) { location.replace("/?next=" + encodeURIComponent(location.pathname + location.search)); return; }
  const who = document.querySelector("#who");
  if (who) who.textContent = session.profile.full_name || session.user.email;
  try { startHeartbeat("hub"); } catch { /* optional */ }
  render();
}
boot();
