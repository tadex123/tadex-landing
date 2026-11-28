// node --test ruyi/
import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import * as m from "./model.js";
import { makeZip, readZip, readXlsxRows, crc32 } from "./zip.js";

test("access: RUYI side or admin; lead = admin or direktor with RUYI", () => {
  assert.equal(m.hasRuyi(null), false);
  assert.equal(m.hasRuyi({ approved: true, companies: ["tadex", "strong"] }), false);
  assert.equal(m.hasRuyi({ approved: false, companies: ["ruyi"] }), false);
  assert.equal(m.hasRuyi({ approved: true, companies: ["ruyi"] }), true);
  assert.equal(m.hasRuyi({ approved: true, is_admin: true }), true);
  assert.equal(m.isLead({ approved: true, companies: ["ruyi"], app_roles: { calculator: "operator" } }), false);
  assert.equal(m.isLead({ approved: true, companies: ["ruyi"], app_roles: { crm: "direktor" } }), true);
  assert.equal(m.isLead({ approved: true, companies: ["tadex"], app_roles: { crm: "direktor" } }), false);
  assert.equal(m.isLead({ approved: true, is_admin: true }), true);
});

test("price and quantity parsing", () => {
  assert.equal(m.parsePrice("24,90"), 24.9);
  assert.equal(m.parsePrice("1.234,50 KM"), 1234.5);
  assert.equal(m.parsePrice("12.5"), 12.5);
  assert.equal(m.parsePrice("1.200"), 1200);
  assert.equal(m.parsePrice(""), null);
  assert.ok(Number.isNaN(m.parsePrice("abc")));
  assert.equal(m.parseQty("12 kom"), 12);
  assert.equal(m.parseQty("100.0"), 100);
  assert.equal(m.parseQty("50件"), 50);
  assert.ok(Number.isNaN(m.parseQty("2,5")));
  assert.equal(m.formatKM(24.9), "24,90 KM");
  assert.equal(m.formatKM(1234.5), "1.234,50 KM");
  assert.equal(m.normalizeSupplier("yiwu home", [{ supplier: "Yiwu Home" }]), "Yiwu Home");
  assert.equal(m.normalizeSupplier("  ", []), null);
});

test("categories: base list, custom ones added, Ostalo last, case reuse", () => {
  const items = [{ category: "Svijeće" }, { category: "svijeće" }, { category: "Satovi" }, { category: "Ogledala" }];
  const opts = m.categoryOptions(items);
  assert.equal(opts.at(-1), "Ostalo");
  assert.ok(opts.includes("Svijeće") && opts.includes("Ogledala"));
  assert.equal(opts.filter(o => o.toLowerCase() === "svijeće").length, 1);
  assert.equal(m.normalizeCategory("ogledala", items), "Ogledala");
  assert.equal(m.normalizeCategory("vaze", items), "Vaze");
  assert.equal(m.normalizeCategory("satovi", []), "Satovi");
});

test("validateItem: required fields, duplicate code per supplier", () => {
  const items = [{ id: "a", code: "HX-101", supplier: "Yiwu Home", name: "Zidni sat" }];
  let r = m.validateItem({ code: "", name: "", category: "" }, items);
  assert.deepEqual(Object.keys(r.errors).sort(), ["category", "code", "name"]);
  r = m.validateItem({ code: "hx-101", supplier: "yiwu home", name: "Sat", category: "satovi" }, items);
  assert.match(r.errors.code, /već postoji/);
  r = m.validateItem({ code: "HX-101", supplier: "Drugi", name: "Sat", category: "satovi", price_km: "19,90", qty: "4" }, items);
  assert.deepEqual(r.errors, {});
  assert.equal(r.value.category, "Satovi");
  assert.equal(r.value.price_km, 19.9);
  r = m.validateItem({ id: "a", code: "HX-101", supplier: "Yiwu Home", name: "Sat", category: "Satovi" }, items);
  assert.deepEqual(r.errors, {}, "editing itself is not a duplicate");
  r = m.validateItem({ code: "X", name: "Y", category: "Z", price_km: "abc", qty: "1,5" }, []);
  assert.ok(r.errors.price_km && r.errors.qty);
});

test("invoice paste: Excel tabs with Chinese headers, totals skipped", () => {
  const text = "Yiwu Home Co.\n货号\t品名\t数量\t单价\nHX-101\tWall clock 30cm\t24\t3.5\nHX-102\tGlass vase\t12 pcs\t2\n合计\t\t36\t";
  const lines = m.parseInvoiceRows(m.splitTable(text));
  assert.deepEqual(lines.map(l => [l.code, l.name, l.qty]), [["HX-101", "Wall clock 30cm", 24], ["HX-102", "Glass vase", 12]]);
});

test("invoice paste: CSV with semicolons and quotes; no header = šifra, naziv, količina", () => {
  const csv = 'Šifra;Naziv;Količina\nA1;"Tanjur ""Rosa"" 27cm";6\nA2;Čaša;';
  assert.deepEqual(m.parseInvoiceRows(m.splitTable(csv)).map(l => [l.code, l.name, l.qty]), [["A1", 'Tanjur "Rosa" 27cm', 6], ["A2", "Čaša", null]]);
  const bare = m.parseInvoiceRows(m.splitTable("K-1\tKip lav\t2\nK-2\tKip slon\t3"));
  assert.equal(bare.length, 2);
  assert.equal(bare[1].qty, 3);
});

test("planImport: new codes created, existing ones get quantity, duplicates in invoice merged", () => {
  const items = [{ id: "x", code: "HX-101", supplier: "Yiwu Home", name: "Zidni sat", qty: 5 }];
  const plan = m.planImport([
    { code: "HX-101", name: "Wall clock", qty: 24 }, { code: "HX-102", name: "Vase", qty: 2 },
    { code: "HX-102", name: "Vase", qty: 3 }, { code: "", name: "Bez šifre", qty: 1 },
  ], items, "Yiwu Home");
  assert.equal(plan.update.length, 1);
  assert.equal(plan.update[0].qty, 24);
  assert.equal(plan.create.length, 1);
  assert.equal(plan.create[0].qty, 5);
  assert.equal(plan.skip.length, 1);
  const other = m.planImport([{ code: "HX-101", name: "Wall clock", qty: 1 }], items, "Drugi dobavljač");
  assert.equal(other.create.length, 1, "same code, other supplier = new article");
});

test("filter, counts, status after photos", () => {
  const items = [
    { id: "1", code: "S-1", name: "Zidni sat zlatni", category: "Satovi", status: "novo" },
    { id: "2", code: "C-1", name: "Čaša kristal", category: "Čaše", status: "ceka_slike", supplier: "Yiwu Glass" },
  ];
  assert.equal(m.filterItems(items, { q: "sat zlat" }).length, 1);
  assert.equal(m.filterItems(items, { q: "yiwu" })[0].id, "2");
  assert.equal(m.filterItems(items, { category: "Satovi", status: "novo" }).length, 1);
  assert.equal(m.statusCounts(items).ceka_slike, 1);
  assert.equal(m.statusAfterPhotos(items[1], [{ item_id: "2", kind: "original" }]), "novo");
  assert.equal(m.statusAfterPhotos(items[0], []), "ceka_slike");
  assert.equal(m.statusAfterPhotos({ id: "3", status: "obradeno" }, []), "obradeno");
});

test("file names, CSV, code suggestion, routes", () => {
  assert.equal(m.photoFileName({ code: "HX/101", name: "Zidni sat Ø30 – zlatni" }, 2), "HX-101_zidni-sat-30-zlatni_2.jpg");
  assert.equal(m.photoFileName({ code: "A1", name: "Čaša đurđica" }, 1, "jpg", "katalog"), "A1_casa-djurdjica_1_katalog.jpg");
  const csv = m.itemsCsv([{ code: "A;1", name: "X", category: "Dekor", status: "novo" }]);
  assert.ok(csv.startsWith("﻿Šifra;"));
  assert.ok(csv.includes('"A;1"'));
  assert.equal(m.suggestCode([{ code: "RY-0009" }, { code: "HX-1" }]), "RY-0010");
  assert.deepEqual(m.parseRoute("?v=item&id=abc"), { view: "item", id: "abc" });
  assert.equal(m.parseRoute("?v=hack").view, "list");
  assert.equal(m.hrefFor("edit", "abc"), "/ruyi/?v=edit&id=abc");
  assert.equal(m.hrefFor(), "/ruyi/");
});

test("zip: round trip with UTF-8 names and correct CRC", async () => {
  const enc = new TextEncoder();
  assert.equal(crc32(enc.encode("123456789")), 0xCBF43926);
  const zip = makeZip([{ name: "A1_čaša_1.jpg", data: enc.encode("slika") }, { name: "artikli.csv", data: enc.encode("a;b") }]);
  const back = await readZip(zip);
  assert.equal(new TextDecoder().decode(back.get("A1_čaša_1.jpg")), "slika");
  assert.equal(back.size, 2);
});

test("xlsx: shared strings, numbers, deflated entries", async () => {
  const enc = new TextEncoder();
  const shared = '<sst><si><t>货号</t></si><si><t>品名</t></si><si><t>数量</t></si><si><t>HX-7</t></si><si><r><t>Kip </t></r><r><t>lav</t></r></si></sst>';
  const sheet = '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>'
    + '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="D2"><v>9</v></c></row></sheetData></worksheet>';
  // Build a deflated ZIP by hand: patch method 8 into stored headers.
  const files = [["xl/sharedStrings.xml", shared], ["xl/worksheets/sheet1.xml", sheet]].map(([name, xml]) => ({ name, raw: enc.encode(xml) }));
  const stored = makeZip(files.map(f => ({ name: f.name, data: new Uint8Array(deflateRawSync(f.raw)) })));
  const v = new DataView(stored.buffer);
  for (let i = 0; i < stored.length - 4; i++) {
    const sig = v.getUint32(i, true);
    if (sig === 0x04034b50) v.setUint16(i + 8, 8, true);
    if (sig === 0x02014b50) v.setUint16(i + 10, 8, true);
  }
  const rows = await readXlsxRows(stored);
  assert.deepEqual(rows[1], ["HX-7", "Kip lav", "", "9"]);
  const lines = m.parseInvoiceRows(rows);
  assert.deepEqual(lines, [{ code: "HX-7", name: "Kip lav", category: "", qty: null, price_km: null }]);
});
