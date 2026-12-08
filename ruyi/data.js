// RUYI data layer. Real: Supabase (tables ruyi_*, private bucket "ruyi"; see supabase/ruyi-artikli.sql).
// Preview (?preview=… on a local server without config): an in-memory demo store with sample data, never real.
import { hubDb, previewMode } from "/auth.js";

const BUCKET = "ruyi";
const uuid = () => crypto.randomUUID();
const extOf = type => ({ "image/png": "png", "image/webp": "webp" }[type] || "jpg");

// ---------- Supabase ----------
function real() {
  const db = () => hubDb();
  const must = ({ data, error }) => { if (error) throw error; return data; };
  return {
    demo: false,
    async listItems() {
      return must(await (await db()).from("ruyi_items").select("*").order("updated_at", { ascending: false }).limit(5000));
    },
    async listPhotos() {
      return must(await (await db()).from("ruyi_photos").select("*").order("sort").limit(20000));
    },
    async listInvoices() {
      return must(await (await db()).from("ruyi_invoices").select("*").order("created_at", { ascending: false }).limit(500));
    },
    async saveItem(row, id) {
      const d = await db();
      const q = id ? d.from("ruyi_items").update(row).eq("id", id) : d.from("ruyi_items").insert(row);
      return must(await q.select().single());
    },
    async insertItems(rows) {
      if (!rows.length) return [];
      return must(await (await db()).from("ruyi_items").insert(rows).select());
    },
    async setStatus(ids, status) {
      if (!ids.length) return;
      must(await (await db()).from("ruyi_items").update({ status }).in("id", ids).select("id"));
    },
    async deleteItem(id, photos) {
      const paths = photos.flatMap(p => [p.path, p.thumb_path]).filter(Boolean);
      if (paths.length) must(await (await db()).storage.from(BUCKET).remove(paths));
      must(await (await db()).from("ruyi_items").delete().eq("id", id).select("id"));
    },
    async addPhoto(itemId, kind, blob, thumb, sort) {
      const id = uuid(), path = `i/${itemId}/${id}.${extOf(blob.type)}`, thumb_path = `i/${itemId}/${id}-t.jpg`;
      must(await (await db()).storage.from(BUCKET).upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: false }));
      must(await (await db()).storage.from(BUCKET).upload(thumb_path, thumb, { contentType: "image/jpeg", upsert: false }));
      return must(await (await db()).from("ruyi_photos").insert({ id, item_id: itemId, kind, path, thumb_path, sort }).select().single());
    },
    async deletePhoto(photo) {
      must(await (await db()).storage.from(BUCKET).remove([photo.path, photo.thumb_path].filter(Boolean)));
      must(await (await db()).from("ruyi_photos").delete().eq("id", photo.id).select("id"));
    },
    async signedUrls(paths) {
      const list = [...new Set(paths.filter(Boolean))];
      if (!list.length) return {};
      const out = {};
      for (let i = 0; i < list.length; i += 200) {
        const data = must(await (await db()).storage.from(BUCKET).createSignedUrls(list.slice(i, i + 200), 3600));
        for (const d of data) if (d.signedUrl) out[d.path] = d.signedUrl;
      }
      return out;
    },
    async download(path) {
      return must(await (await db()).storage.from(BUCKET).download(path));
    },
    async createInvoice(row, file) {
      const id = uuid();
      let file_path = null, file_name = null;
      if (file) {
        const ext = (file.name.split(".").pop() || "").toLowerCase();
        file_path = `f/${id}/${uuid()}.${ext}`; file_name = file.name.slice(0, 200);
        must(await (await db()).storage.from(BUCKET).upload(file_path, file, { contentType: file.type || "application/octet-stream" }));
      }
      return must(await (await db()).from("ruyi_invoices").insert({ id, ...row, file_path, file_name }).select().single());
    },
  };
}

// ---------- Preview demo store (sample data, kept in this browser tab only) ----------
const DEMO_KEY = "ruyi-demo-v1";
function sampleImage(label, hue) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#fff"/>`
    + `<ellipse cx="300" cy="520" rx="170" ry="22" fill="#000" opacity=".06"/>`
    + `<rect x="190" y="150" width="220" height="340" rx="40" fill="hsl(${hue} 35% 62%)"/>`
    + `<text x="300" y="330" font-family="Georgia" font-size="34" text-anchor="middle" fill="#fff">${label}</text></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
function demoSeed() {
  const t = Date.now(), iso = d => new Date(t - d * 3600000).toISOString();
  const inv = { id: uuid(), supplier: "Primjer dobavljač Yiwu", invoice_no: "PRIMJER-001", invoice_date: "2026-11-20", note: null, file_path: null, file_name: null, created_at: iso(30) };
  const mk = (code, name, category, status, h, extra = {}) => ({ id: uuid(), code, name, category, status, price_km: null, qty: null,
    supplier: inv.supplier, invoice_id: inv.id, note: null, created_at: iso(h), updated_at: iso(h), ...extra });
  const items = [
    mk("PR-101", "Primjer: zidni sat", "Satovi", "novo", 3, { price_km: 49.9, qty: 6 }),
    mk("PR-102", "Primjer: vaza", "Dekor", "obradeno", 6, { price_km: 29.9, qty: 12 }),
    mk("PR-103", "Primjer: čaše set", "Čaše", "ceka_slike", 8, { qty: 24 }),
    mk("PR-104", "Primjer: umjetna orhideja", "Umjetno cvijeće", "odobreno", 20, { price_km: 19.9, qty: 10 }),
  ];
  const photos = [];
  const addP = (it, kind, label, hue) => { const id = uuid(); photos.push({ id, item_id: it.id, kind, path: `demo/${id}`, thumb_path: `demo/${id}`, sort: photos.length, created_at: iso(1) }); return [`demo/${id}`, sampleImage(label, hue)]; };
  const blobs = Object.fromEntries([
    addP(items[0], "original", "sat", 25), addP(items[1], "original", "vaza", 200), addP(items[1], "katalog", "katalog", 200),
    addP(items[1], "objava", "objava", 160), addP(items[3], "original", "orhideja", 320),
  ]);
  return { items, photos, invoices: [inv], blobs };
}
function demo() {
  let s;
  try { s = JSON.parse(sessionStorage.getItem(DEMO_KEY)); } catch { s = null; }
  if (!s) s = demoSeed();
  const save = () => { try { sessionStorage.setItem(DEMO_KEY, JSON.stringify(s)); } catch { /* quota: keep in memory */ } };
  save();
  const toDataUrl = blob => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(blob); });
  const clone = x => JSON.parse(JSON.stringify(x));
  const dupErr = () => Object.assign(new Error("duplicate key value violates unique constraint \"ruyi_items_code_uniq\""), { code: "23505" });
  const checkDup = (row, id) => {
    const k = r => `${String(r.code).trim().toLowerCase()}|${String(r.supplier || "").trim().toLowerCase()}`;
    if (s.items.some(it => it.id !== id && k(it) === k(row))) throw dupErr();
  };
  const now = () => new Date().toISOString();
  return {
    demo: true,
    async listItems() { return clone([...s.items].sort((a, b) => b.updated_at.localeCompare(a.updated_at))); },
    async listPhotos() { return clone(s.photos); },
    async listInvoices() { return clone(s.invoices); },
    async saveItem(row, id) {
      checkDup(row, id);
      if (id) { const it = s.items.find(x => x.id === id); if (!it) throw new Error("missing"); Object.assign(it, row, { updated_at: now() }); save(); return clone(it); }
      const it = { id: uuid(), status: "ceka_slike", created_at: now(), updated_at: now(), ...row }; s.items.push(it); save(); return clone(it);
    },
    async insertItems(rows) { const out = []; for (const r of rows) out.push(await this.saveItem(r)); return out; },
    async setStatus(ids, status) { for (const it of s.items) if (ids.includes(it.id)) { it.status = status; it.updated_at = now(); } save(); },
    async deleteItem(id) { s.items = s.items.filter(x => x.id !== id); s.photos = s.photos.filter(p => p.item_id !== id); save(); },
    async addPhoto(itemId, kind, blob, thumb, sort) {
      const id = uuid(), path = `demo/${id}`;
      s.blobs[path] = await toDataUrl(blob); s.blobs[path + "-t"] = await toDataUrl(thumb);
      const p = { id, item_id: itemId, kind, path, thumb_path: path + "-t", sort, created_at: now() };
      s.photos.push(p); save(); return clone(p);
    },
    async deletePhoto(photo) { s.photos = s.photos.filter(p => p.id !== photo.id); save(); },
    async signedUrls(paths) { return Object.fromEntries(paths.filter(p => s.blobs[p]).map(p => [p, s.blobs[p]])); },
    async download(path) { return (await fetch(s.blobs[path])).blob(); },
    async createInvoice(row, file) {
      const inv = { id: uuid(), ...row, file_path: null, file_name: file ? file.name : null, created_at: now() };
      s.invoices.unshift(inv); save(); return clone(inv);
    },
    reset() { sessionStorage.removeItem(DEMO_KEY); },
  };
}

export const store = previewMode ? demo() : real();
