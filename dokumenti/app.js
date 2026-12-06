// Dokumenti (Uvoz iz Kine …). Every approved hub member opens, downloads and forwards; Admin replaces files.
// Files live in the private Storage bucket "hub-dokumenti" and are reached only through signed URLs.
import { getSession, startHeartbeat, hubDb } from "/auth.js";
import { SECTIONS, BUCKET, OPEN_SECONDS, SHARE_DAYS } from "./data.js";

const app = document.querySelector("#app");
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LOCAL_PREVIEW = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("preview");
const DOCS = SECTIONS.flatMap(s => s.docs);
// ?s=strong shows the STRONG side's documents (katalog); otherwise the TADEX documents.
const SIDE = new URLSearchParams(location.search).get("s") === "strong" ? "strong" : "tadex";
const SHOWN = SECTIONS.filter(s => (s.company || "tadex") === SIDE);
const byId = id => DOCS.find(d => d.id === id);

let session = null;
let db = null;
const present = new Map(); // path -> { size, updated } for files that exist in the bucket

const ICON = {
  pdf: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M9.5 13h5M9.5 16.5h5"/></svg>',
  open: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V9"/><path d="M7 14l5-5 5 5"/><path d="M5 4h14"/></svg>',
};

function sizeLabel(bytes) {
  if (!bytes) return "";
  return bytes > 1048576 ? (bytes / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.round(bytes / 1024) + " KB";
}

function docHtml(d, isAdmin) {
  const f = present.get(d.path);
  const missing = !LOCAL_PREVIEW && !f;
  const dis = missing ? " disabled" : "";
  return `<article class="doc" data-doc="${d.id}">
    <span class="doc-ic">${ICON.pdf}</span>
    <div class="doc-body">
      <h3>${esc(d.title)}</h3>
      <p class="when">${esc(d.when)}</p>
      <p class="meta">${esc(d.meta)}${f && f.size ? " · " + esc(sizeLabel(f.size)) : ""}</p>
      ${missing ? `<p class="missing">Fajl još nije učitan.${isAdmin ? " Učitaj ga dugmetom „Zamijeni fajl”." : " Javi se adminu."}</p>` : ""}
      <div class="actions">
        <button type="button" class="btn primary" data-act="download"${dis}>${ICON.down}<span>Preuzmi</span></button>
        <button type="button" class="btn" data-act="open"${dis}>${ICON.open}<span>Otvori</span></button>
        <button type="button" class="btn" data-act="share"${dis}>${ICON.share}<span>Podijeli</span></button>
        <button type="button" class="btn" data-act="link"${dis}>${ICON.link}<span>Kopiraj link</span></button>
        ${isAdmin ? `<label class="btn admin">${ICON.up}<span>Zamijeni fajl</span><input type="file" accept="application/pdf" data-act="upload" hidden></label>` : ""}
      </div>
    </div>
  </article>`;
}

function render() {
  const isAdmin = !!(session && session.profile && session.profile.is_admin) || LOCAL_PREVIEW;
  app.innerHTML = `
    <div class="intro">
      <h1>Dokumenti</h1>
      <p class="lede">${SIDE === "strong" ? "STRONG katalog za kupce." : "Dokumenti koje šaljemo dobavljačima i kupcima."} <b>Preuzmi</b> sprema PDF, <b>Podijeli</b> ga šalje u Viber, WhatsApp ili mail (na mobitelu kao fajl), a <b>Kopiraj link</b> daje link koji važi ${SHARE_DAYS} dana, i za ljude izvan Huba.</p>
    </div>
    ${SHOWN.map(s => `
      <section class="section" aria-labelledby="${s.id}-t">
        <div class="section-head"><h2 id="${s.id}-t">${esc(s.title)}</h2><p class="muted">${esc(s.lead)}</p></div>
        <div class="docs">${s.docs.map(d => docHtml(d, isAdmin)).join("")}</div>
      </section>`).join("")}`;
  app.querySelectorAll("[data-doc]").forEach(card => {
    const d = byId(card.dataset.doc);
    card.querySelectorAll("button[data-act]").forEach(b => b.addEventListener("click", () => act(b.dataset.act, d, b)));
    const up = card.querySelector('input[data-act="upload"]');
    if (up) up.addEventListener("change", () => upload(d, up));
  });
}

async function signed(d, seconds, download) {
  if (LOCAL_PREVIEW) return location.origin + "/dokumenti/?preview#" + d.path;
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(d.path, seconds, download ? { download: d.file } : undefined);
  if (error || !data) throw new Error("Dokument se nije otvorio. Osvježi stranicu ili se ponovo prijavi.");
  return data.signedUrl;
}

async function act(kind, d, btn) {
  btn.disabled = true;
  try {
    if (kind === "download") {
      const url = await signed(d, OPEN_SECONDS, true);
      const a = document.createElement("a"); a.href = url; a.download = d.file; document.body.append(a); a.click(); a.remove();
      toast("Preuzimanje je počelo");
    } else if (kind === "open") {
      // Open the tab first (popup blockers), then point it at the signed URL.
      const w = window.open("", "_blank");
      const url = await signed(d, OPEN_SECONDS, false);
      if (w) { w.opener = null; w.location.href = url; } else location.href = url;
    } else if (kind === "share") {
      await share(d);
    } else if (kind === "link") {
      const url = await signed(d, SHARE_DAYS * 86400, true);
      await copyText(url);
      toast(`Link kopiran · važi ${SHARE_DAYS} dana`);
    }
  } catch (e) {
    if (e && e.name !== "AbortError") toast(e.message || "Nije uspjelo, pokušaj ponovo.");
  } finally { btn.disabled = false; }
}

async function share(d) {
  // Phones: share the PDF itself (WhatsApp/Viber attach the file). Elsewhere: share or copy a 7-day link.
  if (navigator.share && navigator.canShare && !LOCAL_PREVIEW) {
    try {
      const res = await fetch(await signed(d, OPEN_SECONDS, false));
      const file = new File([await res.blob()], d.file, { type: "application/pdf" });
      if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: d.title, text: d.shareText }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
  }
  const url = await signed(d, SHARE_DAYS * 86400, true);
  if (navigator.share) { await navigator.share({ title: d.title, text: d.shareText, url }); return; }
  await copyText(d.shareText + "\n" + url);
  toast(`Tekst i link kopirani · link važi ${SHARE_DAYS} dana`);
}

async function upload(d, input) {
  const f = input.files && input.files[0];
  input.value = "";
  if (!f) return;
  if (f.type !== "application/pdf") { toast("Samo PDF fajl."); return; }
  if (LOCAL_PREVIEW) { toast("Pregled: fajl se ne učitava"); return; }
  toast("Učitavam…");
  const { error } = await db.storage.from(BUCKET).upload(d.path, f, { upsert: true, contentType: "application/pdf", cacheControl: "60" });
  if (error) { toast("Učitavanje nije uspjelo: " + error.message); return; }
  await loadPresent();
  render();
  toast("Fajl je zamijenjen");
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* fallback below */ }
  const ta = document.createElement("textarea"); ta.value = text; ta.setAttribute("readonly", "");
  ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.append(ta); ta.select();
  try { document.execCommand("copy"); } finally { ta.remove(); }
}

let toastTimer = null;
function toast(msg) {
  const el = document.querySelector("#toast");
  el.textContent = msg; el.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("on"), 2600);
}

async function loadPresent() {
  present.clear();
  const folders = [...new Set(DOCS.map(d => d.path.split("/")[0]))];
  for (const folder of folders) {
    const { data } = await db.storage.from(BUCKET).list(folder, { limit: 100 });
    (data || []).forEach(o => present.set(folder + "/" + o.name, { size: o.metadata && o.metadata.size, updated: o.updated_at }));
  }
}

async function boot() {
  if (LOCAL_PREVIEW) { render(); return; }
  try { session = await getSession(); } catch { session = null; }
  if (!session) { location.replace("/?next=" + encodeURIComponent(location.pathname)); return; }
  const who = document.querySelector("#who");
  if (who) who.textContent = session.profile.full_name || session.user.email;
  try { startHeartbeat("hub"); } catch { /* optional */ }
  db = await hubDb();
  try { await loadPresent(); } catch { /* shown as "not uploaded" */ }
  render();
}
boot();
