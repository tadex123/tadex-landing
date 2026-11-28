// RUYI Artikli: pure logic (no DOM, no network). Tested by model.test.js (node --test).

export const BASE_CATEGORIES = [
  "Satovi", "Čaše", "Tanjuri i posuđe", "Dekor", "Tepisi", "Mali namještaj", "Kipovi i figure", "Umjetno cvijeće", "Ostalo",
];

export const STATUSES = [
  { value: "ceka_slike", label: "Čeka slike", hint: "Unesen s fakture, još bez slike" },
  { value: "novo", label: "Novo", hint: "Ima sliku, čeka obradu" },
  { value: "u_obradi", label: "U obradi", hint: "Slike su preuzete na obradu" },
  { value: "obradeno", label: "Obrađeno", hint: "Slike za katalog i objavu su gotove" },
  { value: "odobreno", label: "Odobreno", hint: "Odobreno za objave" },
];
export const statusLabel = v => (STATUSES.find(s => s.value === v) || { label: v || "" }).label;

export const PHOTO_KINDS = { original: "Original", katalog: "Katalog", objava: "Objava" };

/** RUYI side, or admin. Approval and delete: admin, or a Direktor who has the RUYI side. */
export function hasRuyi(p) {
  if (!p || !p.approved) return false;
  return Boolean(p.is_admin || (Array.isArray(p.companies) && p.companies.includes("ruyi")));
}
export function isLead(p) {
  if (!hasRuyi(p)) return false;
  if (p.is_admin) return true;
  const roles = p.app_roles && typeof p.app_roles === "object" ? Object.values(p.app_roles) : [];
  return roles.includes("direktor");
}

const clean = v => String(v ?? "").replace(/\s+/g, " ").trim();

/** "12,50" / "1.234,5" / "12.5 KM" -> 12.5; "" -> null; garbage -> NaN. */
export function parsePrice(v) {
  let s = clean(v).replace(/\s*(km|bam)\s*$/i, "").replace(/\s/g, "");
  if (!s) return null;
  if (/,/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  return Math.round(Number(s) * 100) / 100;
}
export function parseQty(v) {
  const s = clean(v).replace(/\s*(kom|pcs|pc|件|个)\.?\s*$/i, "").replace(/[.,]0+$/, "").replace(/\s/g, "");
  if (!s) return null;
  if (!/^\d+$/.test(s)) return NaN;
  return Number(s);
}
export function formatKM(n) {
  if (n === null || n === undefined || n === "" || Number.isNaN(Number(n))) return "";
  // own formatting: browsers without the bs-BA locale would show 14.90
  const [int, dec] = Math.abs(Number(n)).toFixed(2).split(".");
  return (Number(n) < 0 ? "-" : "") + int.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + dec + " KM";
}

/** Categories offered in the picker: the base list, then any custom ones already used (sorted). */
export function categoryOptions(items = []) {
  const base = new Set(BASE_CATEGORIES.map(c => c.toLowerCase()));
  const extra = new Map();
  for (const it of items) {
    const c = clean(it && it.category);
    if (c && !base.has(c.toLowerCase()) && !extra.has(c.toLowerCase())) extra.set(c.toLowerCase(), c);
  }
  const custom = [...extra.values()].sort((a, b) => a.localeCompare(b, "bs"));
  return [...BASE_CATEGORIES.filter(c => c !== "Ostalo"), ...custom, "Ostalo"];
}
/** A typed category matching an existing one (any case) reuses its spelling. */
export function normalizeCategory(v, items = []) {
  const c = clean(v);
  if (!c) return "";
  return categoryOptions(items).find(o => o.toLowerCase() === c.toLowerCase()) || c.charAt(0).toUpperCase() + c.slice(1);
}

/** A typed supplier matching an existing one (any case) reuses its spelling. */
export function normalizeSupplier(v, items = [], extra = []) {
  const c = clean(v);
  if (!c) return null;
  const known = [...items.map(i => i && i.supplier), ...extra].map(clean).filter(Boolean);
  return known.find(k => k.toLowerCase() === c.toLowerCase()) || c;
}

/** Validate the article form. Returns { value, errors } where errors maps field -> message. */
export function validateItem(input, items = []) {
  const errors = {};
  const value = {
    code: clean(input.code), name: clean(input.name), category: normalizeCategory(input.category, items),
    supplier: normalizeSupplier(input.supplier, items), note: String(input.note ?? "").trim() || null,
    price_km: parsePrice(input.price_km), qty: parseQty(input.qty),
  };
  if (!value.code) errors.code = "Upiši šifru (kao na fakturi dobavljača).";
  else if (value.code.length > 60) errors.code = "Šifra je preduga.";
  if (!value.name) errors.name = "Upiši naziv artikla.";
  else if (value.name.length > 200) errors.name = "Naziv je predug.";
  if (!value.category) errors.category = "Odaberi ili upiši kategoriju.";
  else if (value.category.length > 60) errors.category = "Kategorija je preduga.";
  if (Number.isNaN(value.price_km)) errors.price_km = "Cijena u KM, npr. 24,90.";
  if (Number.isNaN(value.qty)) errors.qty = "Količina je cijeli broj.";
  if (value.note && value.note.length > 2000) errors.note = "Napomena je preduga.";
  const dup = findDuplicate(value, items, input.id);
  if (!errors.code && dup) errors.code = `Šifra ${value.code} već postoji${value.supplier ? " kod ovog dobavljača" : ""}: ${dup.name}.`;
  return { value, errors };
}
const sameKey = (a, b) => clean(a.code).toLowerCase() === clean(b.code).toLowerCase()
  && clean(a.supplier).toLowerCase() === clean(b.supplier).toLowerCase();
export function findDuplicate(value, items, exceptId) {
  return items.find(it => it.id !== exceptId && sameKey(it, value)) || null;
}

// ---------- supplier invoice rows ----------
const HEADERS = {
  code: /^(šifra|sifra|šif|sif|kod|code|item\s*(no|code|#)?\.?|art(ikl)?\.?\s*(no|br|broj)?\.?|model|sku|ref|货号|型号|编号|款号|产品编号)$/i,
  name: /^(naziv|opis|artikal|proizvod|name|description|desc|product( name)?|item( name)?|goods|品名|名称|产品名称|描述|商品名称)$/i,
  qty: /^(količina|kolicina|kol\.?|qty|quantity|pcs|komada|kom|数量|件数)$/i,
  category: /^(kategorija|category|vrsta|类别|分类)$/i,
  price_km: /^(cijena|mpc|cijena\s*km|price\s*km|maloprodajna)$/i,
};
const headerOf = cell => {
  const c = clean(cell).replace(/[:：]$/, "").replace(/\s*\(.*\)$/, "");
  return Object.keys(HEADERS).find(k => HEADERS[k].test(c)) || null;
};

/** Text pasted from Excel (tabs) or CSV (; or ,) -> rows of cells. Handles quoted CSV cells. */
export function splitTable(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n").filter(l => l.trim());
  if (!lines.length) return [];
  const sep = lines.some(l => l.includes("\t")) ? "\t" : lines[0].split(";").length > lines[0].split(",").length ? ";" : ",";
  return lines.map(line => {
    if (sep === "\t") return line.split("\t").map(clean);
    const out = []; let cur = "", q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === sep) { out.push(clean(cur)); cur = ""; } else cur += ch;
    }
    out.push(clean(cur));
    return out;
  });
}

/**
 * Rows of cells (from paste, CSV or an Excel sheet) -> invoice lines { code, name, qty, category, price_km }.
 * Finds the header row by its column names (BS/EN/中文). Without a header: column 1 = šifra, 2 = naziv, 3 = količina.
 */
export function parseInvoiceRows(rows) {
  const table = (rows || []).map(r => (r || []).map(clean)).filter(r => r.some(Boolean));
  let map = null, start = 0;
  for (let i = 0; i < Math.min(table.length, 15); i++) {
    const m = {};
    table[i].forEach((cell, col) => { const k = headerOf(cell); if (k && m[k] === undefined) m[k] = col; });
    if (m.code !== undefined && m.name !== undefined) { map = m; start = i + 1; break; }
  }
  if (!map) map = { code: 0, name: 1, qty: 2 };
  const lines = [];
  for (const r of table.slice(start)) {
    const code = r[map.code] || "", name = r[map.name] || "";
    if (!code && !name) continue;
    if (/^(ukupno|total|合计|总计|sum)/i.test(code) || /^(ukupno|total|合计|总计)/i.test(name)) continue;
    const qty = map.qty !== undefined ? parseQty(r[map.qty]) : null;
    const price = map.price_km !== undefined ? parsePrice(r[map.price_km]) : null;
    lines.push({
      code, name, category: map.category !== undefined ? r[map.category] || "" : "",
      qty: Number.isNaN(qty) ? null : qty, price_km: Number.isNaN(price) ? null : price,
    });
  }
  return lines;
}

/**
 * Plan an invoice import against existing articles of the same supplier.
 * New code -> create (status "Čeka slike"); existing code -> add the quantity to it.
 */
export function planImport(lines, items, supplier) {
  const plan = { create: [], update: [], skip: [] };
  const seen = new Map();
  for (const raw of lines) {
    const line = { ...raw, code: clean(raw.code), name: clean(raw.name), supplier: clean(supplier) || null };
    if (!line.code || !line.name) { plan.skip.push({ ...line, reason: !line.code ? "Nema šifre" : "Nema naziva" }); continue; }
    const key = line.code.toLowerCase();
    if (seen.has(key)) { const prev = seen.get(key); prev.qty = (prev.qty || 0) + (line.qty || 0); continue; }
    const existing = items.find(it => sameKey(it, line));
    const entry = existing
      ? { id: existing.id, code: existing.code, name: existing.name, oldQty: existing.qty, qty: line.qty }
      : { ...line, category: line.category || "" };
    seen.set(key, entry);
    (existing ? plan.update : plan.create).push(entry);
  }
  return plan;
}

// ---------- list ----------
export function filterItems(items, { q = "", category = "", status = "" } = {}) {
  const words = clean(q).toLowerCase().split(" ").filter(Boolean);
  return items.filter(it => {
    if (category && it.category !== category) return false;
    if (status && it.status !== status) return false;
    const hay = `${it.code} ${it.name} ${it.category} ${it.supplier || ""}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}
export function statusCounts(items) {
  const out = Object.fromEntries(STATUSES.map(s => [s.value, 0]));
  for (const it of items) if (it.status in out) out[it.status]++;
  return out;
}
/** Status after a change in photos: first original photo moves "Čeka slike" -> "Novo". */
export function statusAfterPhotos(item, photos) {
  const originals = photos.filter(p => p.item_id === item.id && p.kind === "original").length;
  if (item.status === "ceka_slike" && originals > 0) return "novo";
  if (item.status === "novo" && originals === 0) return "ceka_slike";
  return item.status;
}

// ---------- files ----------
export function slug(s, max = 40) {
  const map = { č: "c", ć: "c", đ: "dj", š: "s", ž: "z", Č: "c", Ć: "c", Đ: "dj", Š: "s", Ž: "z" };
  return String(s ?? "").replace(/[čćđšžČĆĐŠŽ]/g, ch => map[ch]).normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "") || "artikal";
}
const safeCode = c => String(c ?? "").trim().replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "") || "bez-sifre";
/** ZIP entry name for a photo: <šifra>_<naziv>_<n>.<ext>, unique inside the ZIP. */
export function photoFileName(item, n, ext = "jpg", kind = "original") {
  const tail = kind === "original" ? "" : "_" + kind;
  return `${safeCode(item.code)}_${slug(item.name)}_${n}${tail}.${ext}`;
}
/** Plain CSV list of the articles in a ZIP, opens in Excel (semicolon, BOM). */
export function itemsCsv(items) {
  const cell = v => { const s = String(v ?? ""); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ["Šifra", "Naziv", "Kategorija", "Cijena KM", "Količina", "Dobavljač", "Status"];
  const rows = items.map(it => [it.code, it.name, it.category, it.price_km ?? "", it.qty ?? "", it.supplier || "", statusLabel(it.status)]);
  return "﻿" + [head, ...rows].map(r => r.map(cell).join(";")).join("\r\n");
}

/** Next free suggestion when there is no supplier code: RY-0001, RY-0002 … */
export function suggestCode(items) {
  let max = 0;
  for (const it of items) { const m = /^RY-(\d+)$/i.exec(String(it.code || "")); if (m) max = Math.max(max, Number(m[1])); }
  return "RY-" + String(max + 1).padStart(4, "0");
}

export function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}.`;
}

/** ?v=list|new|item|edit|faktura|obrada & id= */
export function parseRoute(search) {
  const p = new URLSearchParams(search || "");
  const v = p.get("v") || "list";
  return { view: ["list", "new", "item", "edit", "faktura", "obrada"].includes(v) ? v : "list", id: p.get("id") || "" };
}
export function hrefFor(view = "list", id = "") {
  const p = new URLSearchParams();
  if (view !== "list") p.set("v", view);
  if (id) p.set("id", id);
  const s = p.toString();
  return "/ruyi/" + (s ? "?" + s : "");
}
