// RUYI Artikli: articles with photos, supplier invoice import, photo processing round trip (ZIP out, processed photos back).
// Only for hub members with the RUYI side (or admins). Delete and "Odobreno": admin or a Direktor.
import { getSession, signOut, startHeartbeat, previewMode } from "/auth.js";
import * as model from "./model.js";
import { store } from "./data.js";
import { makeZip, readXlsxRows } from "./zip.js";

const app = document.querySelector("#app");
const esc = v => String(v ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const ICON = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  down: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  up: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

let me = null, lead = false;
let cache = null; // { items, photos, invoices, urls }

// ---------- helpers ----------
function toast(text) {
  const t = $("#toast"); t.textContent = text; t.classList.add("on");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.classList.remove("on"), 3200);
}
function dbMessage(error) {
  const blob = `${error && error.message || ""} ${error && error.details || ""} ${error && error.hint || ""}`;
  if ((error && error.code) === "23505" || /ruyi_items_code_uniq/.test(blob)) return "Ta šifra već postoji kod istog dobavljača.";
  if (/ruyi_odobreno_samo_direktor/.test(blob)) return "Odobrenje može dati samo direktor ili admin.";
  if (/ruyi_items_values|ruyi_invoices_lengths/.test(blob)) return "Jedno polje nije ispravno ili je predugo.";
  if ((error && error.code) === "42P01" || /relation .*ruyi_|Could not find the table/i.test(blob)) return "RUYI baza još nije uključena. Javi se Tadiji.";
  if ((error && error.code) === "42501" || /permission denied|row-level security|Unauthorized|403/i.test(blob)) return "Nemaš pravo za ovu radnju.";
  if (/Payload too large|maximum allowed size|413/i.test(blob)) return "Fajl je prevelik (najviše 15 MB).";
  if (/Failed to fetch|NetworkError|network/i.test(blob)) return "Nema veze s internetom. Pokušaj ponovo.";
  return "Radnja nije uspjela. Pokušaj ponovo.";
}
async function load(force = false) {
  if (cache && !force) return cache;
  const [items, photos, invoices] = await Promise.all([store.listItems(), store.listPhotos(), store.listInvoices()]);
  cache = { items, photos, invoices, urls: cache ? cache.urls : {} };
  return cache;
}
const photosOf = (id, kind) => cache.photos.filter(p => p.item_id === id && (!kind || p.kind === kind)).sort((a, b) => a.sort - b.sort);
async function ensureUrls(paths) {
  const missing = paths.filter(p => p && !cache.urls[p]);
  if (missing.length) Object.assign(cache.urls, await store.signedUrls(missing));
}
const coverOf = id => photosOf(id, "katalog")[0] || photosOf(id, "original")[0] || null;
function suppliers() {
  const set = new Set();
  for (const it of cache.items) if (it.supplier) set.add(it.supplier);
  for (const inv of cache.invoices) if (inv.supplier) set.add(inv.supplier);
  return [...set].sort((a, b) => a.localeCompare(b, "bs"));
}
const statusPill = s => `<span class="status st-${esc(s)}">${esc(model.statusLabel(s))}</span>`;
function go(view, id) {
  // local preview keeps its ?preview=… / &kao=… so the sample session stays the same
  const cur = new URLSearchParams(location.search), keep = new URLSearchParams();
  for (const k of ["preview", "kao"]) if (previewMode && cur.get(k)) keep.set(k, cur.get(k));
  let href = model.hrefFor(view, id);
  if ([...keep].length) href += (href.includes("?") ? "&" : "?") + keep.toString();
  history.pushState(null, "", href); render(); window.scrollTo(0, 0);
}
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-go]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); go(a.dataset.go, a.dataset.id || "");
});
window.addEventListener("popstate", () => render());

/** Photo file -> { blob (max 3000px JPEG unless already a fitting JPEG), thumb (480px JPEG) }. */
async function preparePhoto(file) {
  if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new Error("Ovo nije slika.");
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch { throw new Error(`Slika „${file.name}” se ne može otvoriti. Probaj JPG ili PNG.`); }
  const draw = (max, q) => {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise(ok => c.toBlob(ok, "image/jpeg", q));
  };
  const keep = file.type === "image/jpeg" && Math.max(bmp.width, bmp.height) <= 3000 && file.size <= 12 * 1048576;
  const blob = keep ? file : await draw(3000, 0.92);
  const thumb = await draw(480, 0.82);
  bmp.close && bmp.close();
  return { blob, thumb };
}
async function uploadPhotos(itemId, kind, files, onProgress) {
  let sort = photosOf(itemId, kind).length, done = 0;
  for (const file of files) {
    const { blob, thumb } = await preparePhoto(file);
    const p = await store.addPhoto(itemId, kind, blob, thumb, sort++);
    cache.photos.push(p);
    onProgress && onProgress(++done, files.length);
  }
  const item = cache.items.find(i => i.id === itemId);
  if (item) {
    let next = model.statusAfterPhotos(item, cache.photos);
    if (kind !== "original" && ["ceka_slike", "novo", "u_obradi"].includes(item.status)) next = "obradeno";
    if (next !== item.status) { await store.setStatus([itemId], next); item.status = next; }
  }
}
function saveBlob(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
function dropZone(id, label, { multiple = true, capture = false, accept = "image/*" } = {}) {
  return `<label class="drop" data-drop="${id}">${icon("cam")}<strong>${esc(label)}</strong>
    <span class="small">Klikni ili prevuci slike ovdje. Na mobitelu možeš odmah slikati.</span>
    <input type="file" id="${id}" accept="${accept}" ${multiple ? "multiple" : ""} ${capture ? 'capture="environment"' : ""}></label>`;
}
function wireDrop(id, onFiles) {
  const zone = $(`[data-drop="${id}"]`), input = $("#" + id);
  if (!zone) return;
  input.addEventListener("change", () => { onFiles([...input.files]); input.value = ""; });
  zone.addEventListener("dragover", e => { e.preventDefault(); zone.classList.add("over"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  zone.addEventListener("drop", e => { e.preventDefault(); zone.classList.remove("over"); onFiles([...e.dataTransfer.files]); });
}
function lightbox(src) {
  const d = document.createElement("div"); d.className = "lightbox"; d.innerHTML = `<img src="${esc(src)}" alt="">`;
  d.addEventListener("click", () => d.remove()); document.body.append(d);
}

// ---------- list ----------
const listState = { q: "", category: "", status: "" };
async function renderList() {
  await load();
  const counts = model.statusCounts(cache.items);
  const cats = model.categoryOptions(cache.items);
  if (listState.category && !cats.includes(listState.category)) listState.category = "";
  app.innerHTML = `
    <div class="head">
      <div><h1>Artikli</h1><p class="lead">Svaki artikal ima šifru kao na fakturi dobavljača i slike na bijeloj pozadini. Mi od njih pravimo slike za katalog i objave.</p></div>
      <div class="actions">
        <a class="btn" href="${model.hrefFor("new")}" data-go="new">${icon("plus")}Novi artikal</a>
        <a class="btn ghost" href="${model.hrefFor("faktura")}" data-go="faktura">${icon("doc")}Unesi fakturu</a>
        <a class="btn ghost" href="${model.hrefFor("obrada")}" data-go="obrada">${icon("down")}Obrada slika</a>
      </div>
    </div>
    <div class="statusbar" role="group" aria-label="Status">
      <button type="button" class="pill" data-status="" aria-pressed="${!listState.status}">Svi <b>${cache.items.length}</b></button>
      ${model.STATUSES.map(s => `<button type="button" class="pill" data-status="${s.value}" aria-pressed="${listState.status === s.value}" title="${esc(s.hint)}">${esc(s.label)} <b>${counts[s.value]}</b></button>`).join("")}
    </div>
    <div class="filters">
      <input type="search" id="q" placeholder="Traži po šifri, nazivu ili dobavljaču" value="${esc(listState.q)}" aria-label="Pretraga">
      <select id="cat" aria-label="Kategorija"><option value="">Sve kategorije</option>${cats.map(c => `<option ${c === listState.category ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
    </div>
    <div id="cards"></div>
    <div class="fab">
      <a class="btn" href="${model.hrefFor("new")}" data-go="new">${icon("plus")}Novi artikal</a>
      <a class="btn ghost" style="background:var(--sand)" href="${model.hrefFor("faktura")}" data-go="faktura">${icon("doc")}Faktura</a>
    </div>`;
  $$(".pill").forEach(b => b.addEventListener("click", () => { listState.status = b.dataset.status; renderList(); }));
  $("#q").addEventListener("input", e => { listState.q = e.target.value; drawCards(); });
  $("#cat").addEventListener("change", e => { listState.category = e.target.value; drawCards(); });
  await drawCards();
}
async function drawCards() {
  const box = $("#cards");
  if (!box) return;
  if (!cache.items.length) {
    box.innerHTML = `<div class="empty-state"><h2>Još nema artikala</h2><p>Počni s fakturom dobavljača da šifre budu iste kao kod njih, ili dodaj prvi artikal ručno.</p>
      <div class="actions" style="justify-content:center"><a class="btn" href="${model.hrefFor("faktura")}" data-go="faktura">${icon("doc")}Unesi fakturu</a>
      <a class="btn ghost" href="${model.hrefFor("new")}" data-go="new">${icon("plus")}Novi artikal</a></div></div>`;
    return;
  }
  const list = model.filterItems(cache.items, listState);
  if (!list.length) { box.innerHTML = `<p class="msg">Nema artikala za ovu pretragu.</p>`; return; }
  const shown = list.slice(0, 300);
  await ensureUrls(shown.map(it => coverOf(it.id)).filter(Boolean).map(p => p.thumb_path || p.path));
  box.innerHTML = `<div class="cards">${shown.map(it => {
    const cover = coverOf(it.id), src = cover && cache.urls[cover.thumb_path || cover.path];
    return `<a class="card" href="${model.hrefFor("item", it.id)}" data-go="item" data-id="${esc(it.id)}">
      <span class="tag"><span>${esc(it.code)}</span></span>
      <div class="photo ${src ? "" : "empty"}">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : "<span>Nema slike</span>"}</div>
      <div class="card-body">
        <span class="card-name">${esc(it.name)}</span>
        <span class="card-meta"><span>${esc(it.category)}</span>${it.price_km != null ? `<span class="price">${esc(model.formatKM(it.price_km))}</span>` : ""}${it.qty != null ? `<span>${esc(it.qty)} kom</span>` : ""}</span>
        ${statusPill(it.status)}
      </div></a>`;
  }).join("")}</div>${list.length > shown.length ? `<p class="muted small">Prikazano ${shown.length} od ${list.length}. Suzi pretragu.</p>` : ""}`;
}

// ---------- form (new / edit) ----------
function categoryField(value) {
  const opts = model.categoryOptions(cache.items);
  const known = !value || opts.includes(value);
  return `<label class="field" data-f="category"><span>Kategorija</span>
    <select name="category_pick">${!value ? '<option value="">Odaberi…</option>' : ""}${opts.map(c => `<option ${c === value ? "selected" : ""}>${esc(c)}</option>`).join("")}
      <option value="__new" ${known ? "" : "selected"}>+ Nova kategorija…</option></select>
    <input name="category_new" placeholder="Upiši novu kategoriju, npr. Svijeće" maxlength="60" value="${known ? "" : esc(value)}" ${known ? "hidden" : ""}>
    <p class="err" hidden></p></label>`;
}
async function renderForm(id) {
  await load();
  const item = id ? cache.items.find(i => i.id === id) : null;
  if (id && !item) return renderMissing();
  const v = item || {};
  app.innerHTML = `
    <p class="crumbs"><a href="/ruyi/" data-go="list">Artikli</a>${item ? ` / <a href="${model.hrefFor("item", id)}" data-go="item" data-id="${esc(id)}">${esc(item.code)}</a>` : ""}</p>
    <div class="head"><h1>${item ? "Uredi artikal" : "Novi artikal"}</h1></div>
    <form class="panel narrow" id="f" novalidate>
      <div class="grid2">
        <label class="field" data-f="code"><span>Šifra</span>
          <input name="code" maxlength="60" autocomplete="off" value="${esc(v.code)}" placeholder="kao na fakturi, npr. HX-1024">
          <p class="hint">Ista šifra kao kod dobavljača. Nema šifre? <button type="button" class="linkbtn" id="sug">Predloži RUYI šifru</button></p>
          <p class="err" hidden></p></label>
        <label class="field" data-f="name"><span>Naziv</span><input name="name" maxlength="200" autocomplete="off" value="${esc(v.name)}" placeholder="npr. Zidni sat zlatni 40 cm"><p class="err" hidden></p></label>
        ${categoryField(v.category)}
        <label class="field" data-f="supplier"><span>Dobavljač</span><input name="supplier" maxlength="120" list="sup" autocomplete="off" value="${esc(v.supplier)}">
          <datalist id="sup">${suppliers().map(s => `<option value="${esc(s)}">`).join("")}</datalist><p class="err" hidden></p></label>
        <label class="field" data-f="price_km"><span>Cijena (KM)</span><input name="price_km" inputmode="decimal" autocomplete="off" value="${v.price_km != null ? esc(String(v.price_km).replace(".", ",")) : ""}" placeholder="npr. 24,90"><p class="err" hidden></p></label>
        <label class="field" data-f="qty"><span>Količina (kom)</span><input name="qty" inputmode="numeric" autocomplete="off" value="${v.qty ?? ""}"><p class="err" hidden></p></label>
        <label class="field wide" data-f="note"><span>Napomena</span><textarea name="note" maxlength="2000">${esc(v.note)}</textarea><p class="err" hidden></p></label>
        ${item ? "" : `<div class="wide">${dropZone("ph", "Dodaj slike artikla (bijela pozadina)", { capture: false })}<div class="previews" id="pv"></div></div>`}
      </div>
      <p class="msg bad" id="ferr" hidden></p>
      <div class="actions" style="margin-top:18px">
        <button class="btn" type="submit" id="save">${item ? "Spremi izmjene" : "Spremi artikal"}</button>
        <a class="btn ghost" href="${item ? model.hrefFor("item", id) : "/ruyi/"}" data-go="${item ? "item" : "list"}" data-id="${esc(id || "")}">Odustani</a>
      </div>
    </form>`;
  const f = $("#f");
  const pick = f.elements.category_pick, typed = f.elements.category_new;
  pick.addEventListener("change", () => { typed.hidden = pick.value !== "__new"; if (!typed.hidden) typed.focus(); });
  $("#sug").addEventListener("click", () => { f.elements.code.value = model.suggestCode(cache.items); });
  const files = [];
  if (!item) wireDrop("ph", list => {
    for (const file of list) if (/^image\//.test(file.type)) files.push(file);
    $("#pv").innerHTML = files.map((file, i) => `<div style="background-image:url('${URL.createObjectURL(file)}')"><button type="button" data-rm="${i}" aria-label="Ukloni">×</button></div>`).join("");
    $$("[data-rm]").forEach(b => b.addEventListener("click", () => { files.splice(Number(b.dataset.rm), 1); b.parentElement.remove(); }));
  });
  f.addEventListener("submit", async e => {
    e.preventDefault();
    const input = {
      id, code: f.elements.code.value, name: f.elements.name.value, supplier: f.elements.supplier.value,
      category: pick.value === "__new" ? typed.value : pick.value, price_km: f.elements.price_km.value, qty: f.elements.qty.value, note: f.elements.note.value,
    };
    const { value, errors } = model.validateItem(input, cache.items);
    $$("[data-f]", f).forEach(el => { const m = errors[el.dataset.f]; el.classList.toggle("bad", Boolean(m)); const p = $(".err", el); p.hidden = !m; p.textContent = m || ""; });
    if (Object.keys(errors).length) { $(".bad input, .bad select", f)?.focus(); return; }
    const btn = $("#save"); btn.disabled = true; btn.textContent = "Spremam…"; $("#ferr").hidden = true;
    try {
      const saved = await store.saveItem(item ? value : { ...value, status: "ceka_slike" }, id || undefined);
      if (item) Object.assign(item, saved); else cache.items.unshift(saved);
      if (files.length) {
        await uploadPhotos(saved.id, "original", files, (n, all) => { btn.textContent = `Šaljem slike ${n}/${all}…`; });
      }
      toast(item ? "Izmjene su spremljene." : "Artikal je spremljen.");
      go("item", saved.id);
    } catch (error) {
      $("#ferr").textContent = error instanceof Error && !error.code && error.message && !/fetch/i.test(error.message) && error.message.length < 120 ? error.message : dbMessage(error);
      $("#ferr").hidden = false; btn.disabled = false; btn.textContent = item ? "Spremi izmjene" : "Spremi artikal";
      // the article may be saved while a photo failed: reload so nothing is lost
      await load(true);
    }
  });
}

// ---------- item ----------
async function renderItem(id) {
  await load();
  const it = cache.items.find(i => i.id === id);
  if (!it) return renderMissing();
  const all = photosOf(id);
  await ensureUrls(all.flatMap(p => [p.thumb_path || p.path, p.path]));
  const inv = it.invoice_id && cache.invoices.find(x => x.id === it.invoice_id);
  const kindBlock = (kind, title, sub) => {
    const list = photosOf(id, kind);
    return `<div class="kind-title"><h3>${title}</h3><p>${sub}</p></div>
      ${list.length ? `<div class="gallery">${list.map(p => `<div class="shot ${kind}"><img src="${esc(cache.urls[p.thumb_path || p.path] || "")}" data-full="${esc(p.path)}" alt="${esc(title)}">
        ${lead ? `<button type="button" class="x" data-del="${esc(p.id)}" aria-label="Obriši sliku">${icon("x")}</button>` : ""}</div>`).join("")}</div>` : `<p class="muted small">Još nema.</p>`}`;
  };
  app.innerHTML = `
    <p class="crumbs"><a href="/ruyi/" data-go="list">Artikli</a> / ${esc(it.code)}</p>
    <div class="item-head">
      <div>
        <span class="tag big"><span>${esc(it.code)}</span></span>
        <h1 style="margin-top:14px">${esc(it.name)}</h1>
        <dl class="facts">
          <dt>Status</dt><dd>${statusPill(it.status)}</dd>
          <dt>Kategorija</dt><dd>${esc(it.category)}</dd>
          <dt>Cijena</dt><dd>${it.price_km != null ? esc(model.formatKM(it.price_km)) : '<span class="muted">nije upisana</span>'}</dd>
          <dt>Količina</dt><dd>${it.qty != null ? esc(it.qty) + " kom" : '<span class="muted">—</span>'}</dd>
          <dt>Dobavljač</dt><dd>${esc(it.supplier || "—")}</dd>
          ${inv ? `<dt>Faktura</dt><dd>${esc(inv.invoice_no || "bez broja")}${inv.invoice_date ? " · " + esc(model.formatDate(inv.invoice_date)) : ""}</dd>` : ""}
          ${it.note ? `<dt>Napomena</dt><dd style="white-space:pre-wrap">${esc(it.note)}</dd>` : ""}
          <dt>Izmjena</dt><dd class="muted">${esc(model.formatDate(it.updated_at))}</dd>
        </dl>
        <div class="actions">
          <a class="btn ghost" href="${model.hrefFor("edit", id)}" data-go="edit" data-id="${esc(id)}">Uredi</a>
          ${all.length ? `<button class="btn ghost" type="button" id="dl">${icon("down")}Preuzmi slike</button>` : ""}
          ${lead && it.status === "obradeno" ? `<button class="btn moss" type="button" id="approve">Odobri za objave</button>` : ""}
          ${lead ? `<button class="btn danger" type="button" id="del">Obriši artikal</button>` : ""}
        </div>
        <p class="msg bad" id="ierr" hidden></p>
      </div>
      <div class="panel">
        ${kindBlock("original", "Originalne slike", "bijela pozadina, kako je slikano")}
        <div style="margin-top:12px">${dropZone("ph", "Dodaj originalne slike")}</div>
        ${kindBlock("katalog", "Za katalog", "očišćeno, kvadrat 1:1")}
        ${kindBlock("objava", "Za objave", "artikal u enterijeru, 4:5")}
        <div style="margin-top:12px">${dropZone("pk", "Ubaci obrađene slike za katalog")}</div>
        <div style="margin-top:10px">${dropZone("po", "Ubaci slike za objave")}</div>
      </div>
    </div>`;
  const err = m => { $("#ierr").textContent = m; $("#ierr").hidden = false; };
  $$("img[data-full]").forEach(img => img.addEventListener("click", () => lightbox(cache.urls[img.dataset.full] || img.src)));
  for (const [zone, kind] of [["ph", "original"], ["pk", "katalog"], ["po", "objava"]]) {
    wireDrop(zone, async files => {
      const imgs = files.filter(f => /^image\//.test(f.type));
      if (!imgs.length) return;
      try { toast(`Šaljem ${imgs.length} ${imgs.length === 1 ? "sliku" : "slike"}…`); await uploadPhotos(id, kind, imgs); toast("Slike su dodane."); renderItem(id); }
      catch (e) { err(e && !e.code && e.message && e.message.length < 120 ? e.message : dbMessage(e)); await load(true); }
    });
  }
  $$("[data-del]").forEach(b => b.addEventListener("click", async () => {
    if (!confirm("Obrisati ovu sliku? Ne može se vratiti.")) return;
    const p = cache.photos.find(x => x.id === b.dataset.del);
    try {
      await store.deletePhoto(p); cache.photos = cache.photos.filter(x => x.id !== p.id);
      const next = model.statusAfterPhotos(it, cache.photos);
      if (next !== it.status) { await store.setStatus([id], next); it.status = next; }
      renderItem(id);
    } catch (e) { err(dbMessage(e)); }
  }));
  $("#dl")?.addEventListener("click", async () => {
    try { toast("Pripremam ZIP…"); await downloadZip([it], ["original", "katalog", "objava"], `${it.code}.zip`); }
    catch (e) { err(dbMessage(e)); }
  });
  $("#approve")?.addEventListener("click", async () => {
    try { await store.setStatus([id], "odobreno"); it.status = "odobreno"; toast("Artikal je odobren za objave."); renderItem(id); }
    catch (e) { err(dbMessage(e)); }
  });
  $("#del")?.addEventListener("click", async () => {
    if (!confirm(`Obrisati artikal ${it.code} – ${it.name} sa svim slikama? Ovo se ne može vratiti.`)) return;
    try {
      await store.deleteItem(id, photosOf(id));
      cache.items = cache.items.filter(x => x.id !== id); cache.photos = cache.photos.filter(p => p.item_id !== id);
      toast("Artikal je obrisan."); go("list");
    } catch (e) { err(dbMessage(e)); }
  });
}

async function downloadZip(items, kinds, name) {
  const enc = new TextEncoder(), files = [];
  for (const it of items) {
    for (const kind of kinds) {
      const list = photosOf(it.id, kind);
      for (let i = 0; i < list.length; i++) {
        const blob = await store.download(list[i].path);
        const ext = (list[i].path.split(".").pop() || "jpg").replace(/[^a-z]/g, "") || "jpg";
        files.push({ name: model.photoFileName(it, i + 1, ext.length <= 4 ? ext : "jpg", kind), data: new Uint8Array(await blob.arrayBuffer()) });
      }
    }
  }
  files.push({ name: "artikli.csv", data: enc.encode(model.itemsCsv(items)) });
  saveBlob(new Blob([makeZip(files)], { type: "application/zip" }), name);
  return files.length - 1;
}

// ---------- supplier invoice ----------
async function renderInvoice() {
  await load();
  let lines = [];
  app.innerHTML = `
    <p class="crumbs"><a href="/ruyi/" data-go="list">Artikli</a> / Faktura dobavljača</p>
    <div class="head"><div><h1>Faktura dobavljača</h1><p class="lead">Unesi fakturu prije slikanja. Artikli dobiju iste šifre kao kod dobavljača i status „Čeka slike”. Ako šifra već postoji, samo joj se doda količina.</p></div></div>
    <div class="steps">
      <section class="panel step"><h2>Dobavljač i faktura</h2>
        <div class="grid2">
          <label class="field" data-f="supplier"><span>Dobavljač</span><input id="isup" list="sup" maxlength="120" autocomplete="off"><datalist id="sup">${suppliers().map(s => `<option value="${esc(s)}">`).join("")}</datalist><p class="err" hidden></p></label>
          <label class="field"><span>Broj fakture</span><input id="ino" maxlength="60" autocomplete="off"></label>
          <label class="field"><span>Datum fakture</span><input id="idate" type="date"></label>
          <label class="field"><span>Original fakture (PDF, Excel ili slika)</span><input id="ifile" type="file" accept=".pdf,.xlsx,.xls,.csv,image/jpeg,image/png"><p class="hint">Čuva se uz fakturu da se uvijek može pogledati.</p></label>
        </div>
      </section>
      <section class="panel step"><h2>Stavke s fakture</h2>
        <div class="tabs" role="tablist">
          <button type="button" role="tab" data-tab="paste" aria-selected="true">Zalijepi iz Excela</button>
          <button type="button" role="tab" data-tab="file" aria-selected="false">Učitaj Excel ili CSV</button>
          <button type="button" role="tab" data-tab="hand" aria-selected="false">Upiši ručno</button>
        </div>
        <div data-pane="paste"><label class="field"><span>Označi u Excelu kolone šifra, naziv i količina (može i s naslovima), kopiraj i zalijepi ovdje</span>
          <textarea id="paste" rows="6" placeholder="HX-101&#9;Zidni sat 30 cm&#9;24"></textarea></label></div>
        <div data-pane="file" hidden><label class="field"><span>Excel (.xlsx) ili CSV fajl</span><input id="xfile" type="file" accept=".xlsx,.csv,text/csv"></label>
          <p class="hint small">Kolone se prepoznaju po naslovu (šifra/naziv/količina, code/description/qty ili 货号/品名/数量). PDF fakturu sačuvaj gore, a stavke zalijepi iz Excela.</p></div>
        <div data-pane="hand" hidden><button type="button" class="btn ghost small" id="addrow">${icon("plus")}Dodaj red</button></div>
        <label class="field" style="margin-top:14px;max-width:320px"><span>Kategorija za nove artikle</span>
          <select id="defcat"><option value="">Odaberi kasnije po artiklu</option>${model.categoryOptions(cache.items).map(c => `<option>${esc(c)}</option>`).join("")}</select></label>
        <div id="lines" style="margin-top:16px"></div>
      </section>
    </div>
    <p class="msg bad" id="ierr" hidden></p>
    <div class="actions" style="margin-top:18px"><button class="btn" type="button" id="isave" disabled>Spremi artikle</button>
      <a class="btn ghost" href="/ruyi/" data-go="list">Odustani</a></div>`;
  const cats = model.categoryOptions(cache.items);
  const draw = () => {
    const plan = model.planImport(lines, cache.items, $("#isup").value);
    const statusOf = l => plan.update.find(u => u.code.toLowerCase() === l.code.trim().toLowerCase()) ? "upd" : (!l.code.trim() || !l.name.trim()) ? "skip" : "new";
    $("#lines").innerHTML = lines.length ? `
      <div class="summary"><span class="badge b-new">${plan.create.length} novih</span><span class="badge b-upd">${plan.update.length} postojećih, dodaje se količina</span>${plan.skip.length ? `<span class="badge b-skip">${plan.skip.length} bez šifre ili naziva</span>` : ""}</div>
      <div class="tbl-wrap"><table><thead><tr><th>Šifra</th><th>Naziv</th><th>Kol.</th><th>Kategorija</th><th></th><th></th></tr></thead><tbody>
      ${lines.map((l, i) => { const st = statusOf(l); return `<tr data-i="${i}">
        <td><input data-k="code" value="${esc(l.code)}" maxlength="60"></td><td><input data-k="name" value="${esc(l.name)}" maxlength="200"></td>
        <td><input data-k="qty" value="${l.qty ?? ""}" inputmode="numeric" style="min-width:64px"></td>
        <td><select data-k="category"><option value="">${$("#defcat").value ? "kao gore" : "—"}</option>${cats.map(c => `<option ${c === l.category ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></td>
        <td><span class="badge b-${st}">${st === "new" ? "novi" : st === "upd" ? "+ količina" : "preskače se"}</span></td>
        <td><button type="button" class="linkbtn" data-rm="${i}">ukloni</button></td></tr>`; }).join("")}
      </tbody></table></div>` : `<p class="muted small">Stavke će se pojaviti ovdje, pa ih možeš provjeriti i ispraviti prije spremanja.</p>`;
    $("#isave").disabled = !(plan.create.length + plan.update.length);
    $("#isave").textContent = `Spremi ${plan.create.length + plan.update.length || ""} ${plan.create.length + plan.update.length === 1 ? "artikal" : "artikala"}`.replace("  ", " ");
    $$("#lines [data-k]").forEach(el => el.addEventListener("change", () => {
      const l = lines[Number(el.closest("tr").dataset.i)], k = el.dataset.k;
      l[k] = k === "qty" ? (Number.isNaN(model.parseQty(el.value)) ? null : model.parseQty(el.value)) : el.value;
      draw();
    }));
    $$("#lines [data-rm]").forEach(b => b.addEventListener("click", () => { lines.splice(Number(b.dataset.rm), 1); draw(); }));
  };
  $$("[data-tab]").forEach(b => b.addEventListener("click", () => {
    $$("[data-tab]").forEach(x => x.setAttribute("aria-selected", String(x === b)));
    $$("[data-pane]").forEach(p => { p.hidden = p.dataset.pane !== b.dataset.tab; });
  }));
  $("#paste").addEventListener("input", e => { lines = model.parseInvoiceRows(model.splitTable(e.target.value)); draw(); });
  $("#xfile").addEventListener("change", async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const rows = /\.xlsx$/i.test(file.name) ? await readXlsxRows(await file.arrayBuffer()) : model.splitTable(await file.text());
      lines = model.parseInvoiceRows(rows); draw();
      if (!lines.length) toast("U fajlu nisam našao stavke. Probaj zalijepiti kolone iz Excela.");
    } catch { toast("Fajl se ne može pročitati. Sačuvaj ga kao .xlsx ili CSV, ili zalijepi kolone."); }
  });
  $("#addrow").addEventListener("click", () => { lines.push({ code: "", name: "", qty: null, category: "" }); draw(); });
  $("#isup").addEventListener("input", draw);
  $("#defcat").addEventListener("change", draw);
  draw();
  $("#isave").addEventListener("click", async () => {
    const supplier = model.normalizeSupplier($("#isup").value, cache.items, cache.invoices.map(i => i.supplier)) || "", box = $("[data-f=supplier]");
    box.classList.toggle("bad", !supplier); $(".err", box).hidden = Boolean(supplier); $(".err", box).textContent = "Upiši dobavljača.";
    if (!supplier) { $("#isup").focus(); return; }
    const plan = model.planImport(lines, cache.items, supplier);
    const defcat = $("#defcat").value;
    const btn = $("#isave"); btn.disabled = true; btn.textContent = "Spremam…"; $("#ierr").hidden = true;
    try {
      const file = $("#ifile").files[0] || null;
      const inv = await store.createInvoice({ supplier, invoice_no: $("#ino").value.trim() || null, invoice_date: $("#idate").value || null }, file);
      cache.invoices.unshift(inv);
      const rows = plan.create.map(l => ({
        code: l.code, name: l.name, category: model.normalizeCategory(l.category || defcat || "Ostalo", cache.items), qty: l.qty, price_km: l.price_km ?? null,
        supplier, invoice_id: inv.id, status: "ceka_slike",
      }));
      const created = await store.insertItems(rows);
      cache.items.unshift(...created);
      for (const u of plan.update) {
        const it = cache.items.find(x => x.id === u.id);
        const saved = await store.saveItem({ qty: (it.qty || 0) + (u.qty || 0), invoice_id: inv.id }, u.id);
        Object.assign(it, saved);
      }
      toast(`Spremljeno: ${created.length} novih, ${plan.update.length} ažurirano.`);
      listState.status = created.length ? "ceka_slike" : ""; go("list");
    } catch (e) {
      $("#ierr").textContent = dbMessage(e); $("#ierr").hidden = false; btn.disabled = false; btn.textContent = "Spremi artikle";
      await load(true);
    }
  });
}

// ---------- photo processing round trip ----------
async function renderObrada() {
  await load();
  const queue = cache.items.filter(i => ["novo", "u_obradi"].includes(i.status));
  const done = cache.items.filter(i => i.status === "obradeno");
  await ensureUrls([...queue, ...done].map(i => coverOf(i.id)).filter(Boolean).map(p => p.thumb_path || p.path));
  const row = (it, check) => {
    const c = coverOf(it.id), src = c && cache.urls[c.thumb_path || c.path];
    return `<tr>${check ? `<td><input type="checkbox" data-pick="${esc(it.id)}" ${it.status === "novo" ? "checked" : ""} aria-label="Odaberi ${esc(it.code)}" style="width:22px;min-width:0;min-height:22px"></td>` : ""}
      <td>${src ? `<img class="thumb" src="${esc(src)}" alt="">` : ""}</td>
      <td><a href="${model.hrefFor("item", it.id)}" data-go="item" data-id="${esc(it.id)}"><b>${esc(it.code)}</b></a></td><td>${esc(it.name)}</td>
      <td class="num">${photosOf(it.id, "original").length}</td><td>${statusPill(it.status)}</td></tr>`;
  };
  app.innerHTML = `
    <p class="crumbs"><a href="/ruyi/" data-go="list">Artikli</a> / Obrada slika</p>
    <div class="head"><div><h1>Obrada slika</h1><p class="lead">Preuzmi originale u ZIP (imena fajlova počinju šifrom artikla), obradi ih, pa ubaci gotove slike nazad. Slike se same spoje s artiklom po šifri.</p></div></div>
    <section class="panel"><h2>1. Preuzmi za obradu</h2>
      ${queue.length ? `<div class="tbl-wrap"><table><thead><tr><th></th><th></th><th>Šifra</th><th>Naziv</th><th class="num">Slika</th><th>Status</th></tr></thead><tbody>${queue.map(i => row(i, true)).join("")}</tbody></table></div>
        <div class="actions" style="margin-top:14px"><button class="btn" type="button" id="zip">${icon("down")}Preuzmi ZIP</button></div>
        <p class="hint small muted">Preuzeti artikli prelaze u „U obradi”, da se zna da su kod tebe.</p>`
      : `<p class="muted">Nema novih artikala sa slikama. Kad kolege dodaju slike, pojavit će se ovdje.</p>`}
    </section>
    <section class="panel"><h2>2. Ubaci obrađene slike</h2>
      <p class="small">Ime fajla mora počinjati šifrom artikla i donjom crtom, npr. <b>HX-101_zidni-sat_1_katalog.jpg</b>. Ako ime završava s <b>_objava</b>, slika ide u objave, inače u katalog.</p>
      ${dropZone("back", "Ubaci obrađene slike")}
      <div id="backres" style="margin-top:12px"></div>
    </section>
    ${lead ? `<section class="panel"><h2>3. Odobri za objave</h2>
      ${done.length ? `<div class="tbl-wrap"><table><thead><tr><th></th><th></th><th>Šifra</th><th>Naziv</th><th class="num">Slika</th><th>Status</th></tr></thead><tbody>${done.map(i => row(i, true)).join("")}</tbody></table></div>
        <div class="actions" style="margin-top:14px"><button class="btn moss" type="button" id="appr">Odobri odabrane</button></div>`
        : `<p class="muted">Nema obrađenih artikala koji čekaju odobrenje.</p>`}</section>` : ""}
    <p class="msg bad" id="oerr" hidden></p>`;
  const err = m => { $("#oerr").textContent = m; $("#oerr").hidden = false; };
  // "Obrađeno" rows are checked by default only in section 3
  $$("section:nth-of-type(3) [data-pick]").forEach(c => { c.checked = true; });
  $("#zip")?.addEventListener("click", async () => {
    const ids = $$("section:first-of-type [data-pick]").filter(c => c.checked).map(c => c.dataset.pick);
    const items = cache.items.filter(i => ids.includes(i.id));
    if (!items.length) { toast("Odaberi bar jedan artikal."); return; }
    const btn = $("#zip"); btn.disabled = true; btn.textContent = "Pripremam ZIP…";
    try {
      const d = new Date(), stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const n = await downloadZip(items, ["original"], `RUYI-za-obradu-${stamp}.zip`);
      const toMark = items.filter(i => i.status === "novo").map(i => i.id);
      await store.setStatus(toMark, "u_obradi");
      for (const i of items) if (toMark.includes(i.id)) i.status = "u_obradi";
      toast(`Preuzeto ${n} slika za ${items.length} artikala.`); renderObrada();
    } catch (e) { err(dbMessage(e)); btn.disabled = false; btn.textContent = "Preuzmi ZIP"; }
  });
  wireDrop("back", async files => {
    const imgs = files.filter(f => /^image\//.test(f.type));
    const groups = new Map(), unmatched = [];
    for (const f of imgs) {
      const head = f.name.split("_")[0].toLowerCase();
      const hits = cache.items.filter(i => model.photoFileName(i, 1).split("_")[0].toLowerCase() === head);
      if (hits.length !== 1) { unmatched.push(`${f.name}${hits.length > 1 ? " (ista šifra kod više dobavljača)" : ""}`); continue; }
      const kind = /_objava(\.|_|$)/i.test(f.name) ? "objava" : "katalog";
      const key = hits[0].id + "|" + kind;
      if (!groups.has(key)) groups.set(key, { item: hits[0], kind, files: [] });
      groups.get(key).files.push(f);
    }
    const res = $("#backres");
    res.innerHTML = `<p class="msg">Šaljem ${imgs.length - unmatched.length} slika…</p>`;
    let ok = 0;
    try {
      for (const g of groups.values()) { await uploadPhotos(g.item.id, g.kind, g.files); ok += g.files.length; }
      res.innerHTML = `<p class="msg ok">Dodano ${ok} obrađenih slika za ${new Set([...groups.values()].map(g => g.item.id)).size} artikala.</p>`
        + (unmatched.length ? `<p class="msg bad">Nisu spojeni s artiklom (provjeri šifru na početku imena): ${unmatched.map(esc).join(", ")}</p>` : "");
      setTimeout(renderObrada, 1800);
    } catch (e) { res.innerHTML = `<p class="msg bad">${esc(dbMessage(e))} Dodano ${ok} prije greške.</p>`; await load(true); }
  });
  $("#appr")?.addEventListener("click", async () => {
    const ids = $$("section:nth-of-type(3) [data-pick]").filter(c => c.checked).map(c => c.dataset.pick);
    if (!ids.length) { toast("Odaberi bar jedan artikal."); return; }
    try { await store.setStatus(ids, "odobreno"); for (const i of cache.items) if (ids.includes(i.id)) i.status = "odobreno"; toast(`Odobreno: ${ids.length}.`); renderObrada(); }
    catch (e) { err(dbMessage(e)); }
  });
}

function renderMissing() {
  app.innerHTML = `<p class="crumbs"><a href="/ruyi/" data-go="list">Artikli</a></p><h1>Artikal nije pronađen</h1><p class="lead">Možda je obrisan.</p>
    <p style="margin-top:18px"><a class="btn" href="/ruyi/" data-go="list">Nazad na artikle</a></p>`;
}
function renderNoAccess() {
  app.innerHTML = `<h1>RUYI Artikli</h1><p class="lead">Nemaš pristup RUYI strani Huba. Ako ti treba, javi se adminu.</p>
    <p style="margin-top:18px"><a class="btn" href="/">Nazad na Hub</a></p>`;
}

async function render() {
  const route = model.parseRoute(location.search);
  document.title = `${{ list: "Artikli", new: "Novi artikal", item: "Artikal", edit: "Uredi artikal", faktura: "Faktura", obrada: "Obrada slika" }[route.view]} · RUYI · TADEX Hub`;
  try {
    if (route.view === "new") return await renderForm("");
    if (route.view === "edit") return await renderForm(route.id);
    if (route.view === "item") return await renderItem(route.id);
    if (route.view === "faktura") return await renderInvoice();
    if (route.view === "obrada") return await renderObrada();
    return await renderList();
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
  // Local preview only: ?preview=apps&kao=ruyi shows the screen as a RUYI colleague (sample data, nothing real).
  if (previewMode && new URLSearchParams(location.search).get("kao") === "ruyi") me = { ...me, approved: true, is_admin: false, companies: ["ruyi"], app_roles: {} };
  lead = model.isLead(me);
  startHeartbeat("hub");
  const who = $("#who"); if (who) who.textContent = me.full_name || session.user.email;
  $("#signout")?.addEventListener("click", async () => { await signOut(); location.href = "/"; });
  if (!model.hasRuyi(me)) { renderNoAccess(); return; }
  await render();
}
boot();
