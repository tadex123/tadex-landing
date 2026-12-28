// node --test china/
import test from "node:test";
import assert from "node:assert/strict";
import * as m from "./model.js";

test("access: only an approved admin", () => {
  assert.equal(m.canUse(null), false);
  assert.equal(m.canUse({ approved: true, is_admin: false, companies: ["tadex", "strong", "ruyi"] }), false);
  assert.equal(m.canUse({ approved: true, is_admin: false, app_roles: { crm: "direktor" } }), false);
  assert.equal(m.canUse({ approved: false, is_admin: true }), false);
  assert.equal(m.canUse({ approved: true, is_admin: true }), true);
});

test("status: WhatsApp side, manual Hub status wins", () => {
  assert.equal(m.autoStatus(null), "novi");
  assert.equal(m.autoStatus({ offer_status: "sent" }), "ponuda");
  assert.equal(m.autoStatus({ offer_status: "sent", payment_ready_at: "2026-12-08T10:00:00Z" }), "spreman");
  assert.equal(m.autoStatus({ payment_ready_at: "x", lost_at: "y" }), "izgubljen");
  assert.equal(m.effectiveStatus({ payment_ready_at: "x" }, { status: "placeno" }), "placeno");
  assert.equal(m.effectiveStatus({ payment_ready_at: "x" }, { status: null }), "spreman");
  assert.equal(m.effectiveStatus({}, { status: "hacked" }), "novi");
});

test("join, count, filter", () => {
  const leads = [
    { conversation_id: "a", contact: { full_name: "Ana Demo", wa_id: "+385990000001" }, lead: { product: "Šarke", payment_ready_at: "2026-12-08T10:00:00Z" }, last_inbound_at: "2026-12-08T10:00:00Z" },
    { conversation_id: "b", contact: { profile_name: "Ben" }, lead: { product: "LED" }, last_inbound_at: "2026-12-07T10:00:00Z" },
  ];
  const rows = m.joinRows(leads, [{ conversation_id: "b", status: "izgubljen" }]);
  assert.equal(rows[0].name, "Ana Demo");
  assert.equal(rows[0].status, "spreman");
  assert.equal(rows[1].status, "izgubljen");
  assert.deepEqual(m.statusCounts(rows), { novi: 0, ponuda: 0, spreman: 1, placeno: 0, isporuceno: 0, izgubljen: 1 });
  assert.equal(m.filterRows(rows, { q: "šarke" }).length, 1);
  assert.equal(m.filterRows(rows, { q: "+38599" })[0].conversation_id, "a");
  assert.equal(m.filterRows(rows, { status: "izgubljen" })[0].name, "Ben");
});

test("routes", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  assert.deepEqual(m.parseRoute(""), { view: "case", id: "", status: "", box: "" });
  assert.deepEqual(m.parseRoute(`?v=upiti&s=ponuda&id=${id}`), { view: "upiti", id, status: "ponuda", box: "" });
  assert.equal(m.parseRoute("?id=<script>").id, "");
  assert.equal(m.hrefFor({ view: "upiti", status: "novi" }), "/china/?v=upiti&s=novi");
  assert.equal(m.hrefFor({ id }), `/china/?id=${id}`);
});

test("time: CET + Shanghai", () => {
  assert.equal(m.fmtBoth("2026-12-08T15:20:00Z"), "08. 12. 16:20 CET · 23:20 Shanghai");
  assert.equal(m.fmtBoth("2026-12-08T22:30:00Z"), "08. 12. 23:30 CET · 09. 12. 06:30 Shanghai");
  assert.equal(m.fmtBoth("2026-07-01T10:00:00Z"), "01. 07. 12:00 CEST · 18:00 Shanghai");
  assert.equal(m.fmtBoth(null), "—");
});

test("timeline + log text", () => {
  const ev = m.timeline({ created_at: "2026-12-01T10:00:00Z", lead: { offer_sent_at: "2026-12-03T10:00:00Z", payment_ready_at: "2026-12-05T10:00:00Z", agreed_price: "1.200 EUR" } },
    [{ at: "2026-12-06T10:00:00Z", actor_email: "admin@example.com", entity: "cn_cases", action: "update", detail: { status: { prije: null, poslije: "placeno" } } }]);
  assert.equal(ev.length, 4);
  assert.equal(ev[0].text, "Case · status: automatski → Plaćeno");
  assert.match(ev[1].text, /SPREMAN ZA UPLATU · dogovoreno 1.200 EUR/);
  assert.equal(m.describeLog({ entity: "cn_case_items", action: "insert", detail: { product: "Šarke", quantity: 2000, unit: "kom" } }), "Artikl dodan: Šarke × 2000 kom");
});

test("quantity parse", () => {
  assert.equal(m.parseQty("2 000"), 2000);
  assert.equal(m.parseQty("2.000"), 2000);
  assert.equal(m.parseQty("2,5"), 2.5);
  assert.equal(m.parseQty(""), null);
  assert.ok(Number.isNaN(m.parseQty("abc")));
  assert.ok(Number.isNaN(m.parseQty("-3")));
});

test("calc: nabavna, +10 % skriveno, QC 5 % ispod 20k", () => {
  const items = [{ id: "i1", product: "Šarke", quantity: 2000 }, { id: "i2", product: "Klizači", quantity: 500 }];
  const suppliers = [{ id: "s1", name_en: "A", bank_status: "approved" }, { id: "s2", name_en: "B", bank_status: "approved" }];
  const quotes = [
    { id: "q1", item_id: "i1", supplier_id: "s1", price: 3.6, currency: "CNY" },
    { id: "q2", item_id: "i1", supplier_id: "s2", price: 3.2, currency: "CNY" },          // cheapest, used when none chosen
    { id: "q3", item_id: "i2", supplier_id: "s1", price: 1.5, currency: "USD", chosen: true },
  ];
  const c = m.calc({ items, quotes, suppliers, fx: 8 });
  assert.equal(c.complete, true);
  assert.equal(c.costUsd, 800 + 750);           // 2000 × 3.2/8 + 500 × 1.5
  assert.equal(c.goodsUsd, 1705);               // +10 %
  assert.equal(c.marginUsd, 155);
  assert.equal(c.qcRate, 0.05);
  assert.equal(c.qcUsd, 85.25);
  assert.equal(c.oursUsd, 240.25);
  assert.equal(c.customerUsd, 1790.25);
  assert.equal(c.warnings.length, 0);
});

test("calc: QC 4 % od 20.000 $ robe, upozorenja", () => {
  const items = [{ id: "i1", product: "LED", quantity: 1000 }, { id: "i2", product: "Maske", quantity: null }];
  const suppliers = [{ id: "s1", name_en: "Shop", bank_status: "pending" }];
  const quotes = [{ id: "q1", item_id: "i1", supplier_id: "s1", price: 20, currency: "USD", moq: 2000 }];
  const c = m.calc({ items, quotes, suppliers, fx: null });
  assert.equal(c.goodsUsd, 22000);
  assert.equal(c.qcRate, 0.04);
  assert.equal(c.qcUsd, 880);
  assert.equal(c.complete, false);
  assert.ok(c.warnings.some(w => /ispod MOQ/.test(w)));
  assert.ok(c.warnings.some(w => /nije odobren/.test(w)));
  assert.ok(c.warnings.some(w => /Maske: nema EXW/.test(w)));
  assert.equal(m.qcRate(19999.99), 0.05);
  assert.equal(m.qcRate(20000), 0.04);
});

test("CNY bez tečaja, USCC", () => {
  assert.equal(m.toUsd(7.2, "CNY", null), null);
  assert.equal(m.toUsd(7.2, "CNY", 7.2), 1);
  assert.equal(m.validUscc("91330782MA2EAC0436"), true);
  assert.equal(m.validUscc("91330782MA2EAC043"), false);
  assert.equal(m.validUscc("91330782MA2EAC043O"), false);
  assert.equal(m.validUscc(""), true);
});

test("agent-ponude: POTVRĐENO / OKVIRNO", () => {
  assert.equal(m.confidence({ note: "Cijena POTVRĐENO na WeChatu" }), "potvrdeno");
  assert.equal(m.confidence({ note: "okvirno, 1688 lista" }), "okvirno");
  assert.equal(m.confidence({ note: "" }), "");
  const items = [{ id: "i1", product: "Maske", quantity: 300 }];
  const suppliers = [{ id: "s1", name_en: "A", bank_status: "none" }];
  const quotes = [
    { id: "q1", item_id: "i1", supplier_id: "s1", price: 1, currency: "USD", note: "OKVIRNO" },
    { id: "q2", item_id: "i1", supplier_id: "s1", price: 1.2, currency: "USD", note: "POTVRĐENO" },
  ];
  const c = m.calc({ items, quotes, suppliers });
  assert.equal(c.lines[0].quote.id, "q2"); // confirmed wins over cheaper estimate
  assert.equal(c.costUsd, 360);
  const c2 = m.calc({ items, quotes: [quotes[0]], suppliers });
  assert.ok(c2.warnings.some(w => /OKVIRNA/.test(w)));
  assert.equal(m.actorLabel("agent-ponude"), "Agent za ponude");
  assert.equal(m.actorLabel(null), "Agent / sistem");
});

test("team@ mail: joins a WhatsApp lead by e-mail or contact id, else its own email row", () => {
  const leads = [
    { conversation_id: "c1", last_inbound_at: "2026-12-08T10:00:00Z", last_outbound_at: "2026-12-08T11:00:00Z", contact: { id: "k1", email: "Ana@Example.com", full_name: "Ana" }, lead: {} },
    { conversation_id: "c2", last_inbound_at: "2026-12-08T09:00:00Z", contact: { id: "k2", full_name: "Bo" }, lead: {} },
  ];
  const rows = m.joinRows(leads, []);
  const groups = [
    { email: "ana@example.com", name: "Ana", count: 2, contact_id: null, last_at: "2026-12-08T12:00:00Z", last_direction: "in", last_subject: "Re: ponuda", first_at: "2026-12-07T08:00:00Z" },
    { email: "bo@firm.hr", name: null, count: 1, contact_id: "k2", last_at: "2026-12-08T08:00:00Z", last_direction: "out", last_subject: "Ponuda", first_at: "2026-12-08T08:00:00Z" },
    { email: "new@shop.de", name: "New Shop", count: 1, contact_id: null, last_at: "2026-12-08T07:00:00Z", last_direction: "in", last_subject: "Upit vaze", first_at: "2026-12-08T07:00:00Z" },
  ];
  const out = m.mergeMail(rows, groups);
  assert.equal(out.length, 3);
  const ana = out.find(r => r.conversation_id === "c1");
  assert.deepEqual(ana.channels, ["wa", "mail"]);
  assert.equal(ana.last_at, "2026-12-08T12:00:00Z");
  assert.deepEqual(ana.last, { at: "2026-12-08T12:00:00Z", by: "kupac", channel: "mail" });
  const bo = out.find(r => r.conversation_id === "c2");
  assert.deepEqual(bo.channels, ["wa", "mail"]);
  assert.equal(bo.last.channel, "wa"); // WhatsApp 09:00 is newer than the mail at 08:00
  assert.equal(bo.last.by, "kupac");
  const solo = out.find(r => r.kind === "mail");
  assert.equal(solo.id, "mail:new@shop.de");
  assert.equal(solo.name, "New Shop");
  assert.equal(solo.status, "novi");
  assert.deepEqual(solo.channels, ["mail"]);
  assert.equal(m.filterRows(out, { q: "vaze" }).length, 1);
  // WhatsApp only, we wrote last
  const plain = m.mergeMail(m.joinRows([leads[0]], []), []);
  assert.deepEqual(plain[0].last, { at: "2026-12-08T11:00:00Z", by: "mi", channel: "wa" });
});

test("team@ mail: route ids and merged timeline", () => {
  assert.equal(m.isMailId("mail:new@shop.de"), true);
  assert.equal(m.isMailId("mail:x,contact_id.eq.1@a.com"), false);
  assert.equal(m.isMailId("mail:bad"), false);
  assert.equal(m.parseRoute("?id=mail:new@shop.de").id, "mail:new@shop.de");
  assert.equal(m.parseRoute("?id=mail:a(b)@c.com").id, "");
  assert.equal(m.hrefFor({ view: "case", id: "mail:new@shop.de" }), "/china/?id=mail%3Anew%40shop.de");
  const t = m.mergeTimeline(
    [{ id: 1, direction: "in", body: "hi", created_at: "2026-12-08T10:00:00Z" }],
    [{ id: "e1", direction: "out", subject: "Ponuda", at: "2026-12-08T09:00:00Z" }]);
  assert.deepEqual(t.map(x => x.channel), ["mail", "wa"]);
});

test("Emailovi: route, mailbox filter param, day groups, links", () => {
  assert.deepEqual(m.parseRoute("?v=emailovi&m=sourcing"), { view: "emailovi", id: "", status: "", box: "sourcing" });
  assert.equal(m.parseRoute("?v=emailovi&m=privatno").box, "");
  assert.equal(m.hrefFor({ view: "emailovi", box: "tadija" }), "/china/?v=emailovi&m=tadija");
  assert.equal(m.hrefFor({ view: "emailovi" }), "/china/?v=emailovi");
  assert.equal(m.hrefFor({ view: "upiti", box: "team" }), "/china/?v=upiti");
  const now = Date.parse("2026-12-09T12:00:00Z");
  assert.equal(m.dayLabel("2026-12-09T08:00:00Z", now), "Danas");
  assert.equal(m.dayLabel("2026-12-08T08:00:00Z", now), "Jučer");
  assert.equal(m.dayLabel("2026-12-07T08:00:00Z", now), "ponedjeljak, 07. 12.");
  // 23:30 UTC on the 8th is already the 9th in CET
  assert.equal(m.dayLabel("2026-12-08T23:30:00Z", now), "Danas");
  const g = m.groupByDay([{ at: "2026-12-09T10:00:00Z" }, { at: "2026-12-09T09:00:00Z" }, { at: "2026-12-07T09:00:00Z" }], now);
  assert.deepEqual(g.map(x => [x.day, x.items.length]), [["Danas", 2], ["ponedjeljak, 07. 12.", 1]]);
  const sups = [{ id: "s1", name_en: "Hinge Co", email: " Sales@Hinge.example " }];
  assert.deepEqual(m.mailLinks({ conversation_id: "c1", kind: "kupac", mailbox: "team", counterpart_email: "a@b.com" }, sups), [{ type: "case", id: "c1", label: "Dosje kupca" }]);
  assert.deepEqual(m.mailLinks({ kind: "kupac", mailbox: "team", counterpart_email: "a@b.com" }), [{ type: "case", id: "mail:a@b.com", label: "Upit" }]);
  assert.deepEqual(m.mailLinks({ kind: "kupac", mailbox: "tadija", counterpart_email: "a@b.com" }), []);
  assert.deepEqual(m.mailLinks({ kind: "dobavljac", mailbox: "sourcing", counterpart_email: "sales@hinge.example" }, sups), [{ type: "dobavljaci", id: "s1", label: "Hinge Co" }]);
  const list = [{ subject: "Ponuda šarke", summary: "", counterpart_email: "x@y.z" }, { subject: "Kontejner", summary: "Ningbo", counterpart_email: "f@g.h" }];
  assert.equal(m.filterMails(list, "ningbo").length, 1);
  assert.equal(m.filterMails(list, " ").length, 2);
});

test("Dobavljači: one directory, sources, filters, duplicates, history", () => {
  const sups = [
    { id: "a", name_en: "Hinge Co", market: "District 2", stand: "2-1-100", wechat: "hinge", email: "", category: "Okovi, šarke", verified: true,
      links: [{ kind: "1688", url: "https://hinge.1688.com/" }] },
    { id: "b", name_en: "Lamp Factory", category: "Rasvjeta; Okovi", verified: false, links: [{ kind: "alibaba", url: "https://lamp.en.alibaba.com" }], email: "x@lamp.cn" },
    { id: "c", name_cn: "义乌饰品", category: "Nakit", links: [] },
  ];
  assert.deepEqual(m.supplierSources(sups[0]), ["market", "1688", "wechat"]);
  // sources of quotes count too (agent-ponude writes cn_quotes.source); sourcing@ mail = Email
  const qsrc = m.quoteSourceMap([{ supplier_id: "c", source: "yiwugo" }, { supplier_id: "c", source: "sourcing" }, { supplier_id: "c", source: "yiwugo" }]);
  assert.deepEqual(qsrc, { c: ["yiwugo", "sourcing"] });
  assert.deepEqual(m.supplierSources(sups[2], qsrc.c), ["yiwugo", "email"]);
  assert.deepEqual(m.sourceCounts(sups, qsrc), { "": 3, market: 1, 1688: 1, wechat: 1, alibaba: 1, email: 2, yiwugo: 1 });
  assert.equal(m.filterSuppliers(sups, { source: "email" }, qsrc).length, 2);
  assert.deepEqual(m.categoryTokens(sups), ["Nakit", "Okovi", "Rasvjeta", "šarke"]);
  assert.deepEqual(m.filterSuppliers(sups, { cat: "okovi" }).map(s => s.id).sort(), ["a", "b"]);
  assert.deepEqual(m.filterSuppliers(sups, { ver: "da" }).map(s => s.id), ["a"]);
  assert.deepEqual(m.filterSuppliers(sups, { ver: "ne" }).map(s => s.id).sort(), ["b", "c"]);
  assert.deepEqual(m.filterSuppliers(sups, { q: "lamp.en.alibaba" }).map(s => s.id), ["b"]);
  assert.equal(m.filterSuppliers(sups, "hinge").length, 1); // old call style still works
  assert.equal(m.normUrl("HTTPS://www.Hinge.1688.com/?spm=1#x"), "hinge.1688.com");
  assert.equal(m.validShopUrl("javascript:alert(1)"), false);
  assert.equal(m.validShopUrl("https://a.b/c"), true);
  const d = m.findDuplicates({ links: [{ url: "http://hinge.1688.com" }], email: "X@lamp.cn", stand: "2-1-100 " }, sups);
  assert.deepEqual(d.map(x => [x.supplier.id, x.why]), [["a", ["isti link", "isti štand"]], ["b", ["isti email"]]]);
  assert.equal(m.findDuplicates({ wechat: "hinge" }, sups, "a").length, 0);
  const h = m.supplierHistory([
    { id: 1, conversation_id: "k1", product: "Šarke", created_at: "2026-12-01T10:00:00Z" },
    { id: 2, conversation_id: "k1", product: "Klizači", created_at: "2026-12-05T10:00:00Z", chosen: true },
    { id: 3, conversation_id: "k2", product: "Lampe", created_at: "2026-12-03T10:00:00Z" },
    { id: 4, conversation_id: null, product: "x", created_at: "2026-12-04T10:00:00Z" }]);
  assert.deepEqual(h.quotes.map(q => q.id), [2, 4, 3, 1]);
  assert.deepEqual(h.cases.map(c => [c.conversation_id, c.products, c.chosen]), [["k1", ["Klizači", "Šarke"], true], ["k2", ["Lampe"], false]]);
});

// ---------- "Treba tvoju reakciju" (10.12.) ----------
test("needsReaction: explicit flag from router / agent-ponude", () => {
  const r = { kind: "wa", status: "ponuda", last_at: "2026-12-10T08:00:00Z", flag: { on: true, reason: "DOLAZAK: kupac dolazi 15. 1.", since: "2026-12-10T07:00:00Z", source: "router" }, lead: {} };
  const n = m.needsReaction(r);
  assert.equal(n.reason, "DOLAZAK: kupac dolazi 15. 1.");
  assert.equal(n.source, "router");
  assert.equal(m.needsReaction({ ...r, flag: { on: false } }), null);
  assert.equal(m.needsReaction({ kind: "mail", flag: { on: true } }), null);
});
test("needsReaction: handover and draft offer, hidden after Riješeno until something new happens", () => {
  const base = { kind: "wa", status: "novi", last_at: "2026-12-10T08:00:00Z", flag: { on: false, resolved_at: null } };
  const h = { ...base, lead: { handover: true, handover_reason: "traži uzorak", updated_at: "2026-12-10T07:00:00Z" } };
  assert.match(m.needsReaction(h).reason, /predao razgovor: traži uzorak/);
  assert.equal(m.needsReaction({ ...h, flag: { on: false, resolved_at: "2026-12-10T07:30:00Z" } }), null);
  assert.ok(m.needsReaction({ ...h, flag: { on: false, resolved_at: "2026-12-10T06:00:00Z" } }));
  const d = { ...base, lead: { offer_status: "draft_ready", offer_queued_at: "2026-12-10T05:00:00Z" } };
  assert.match(m.needsReaction(d).reason, /čeka tvoje odobrenje/);
  assert.equal(m.needsReaction({ ...d, status: "placeno" }), null);
});
test("needsReaction: no confirmed seller price for 72 h", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const r = { kind: "wa", status: "novi", flag: {}, lead: { product: "Šarke" }, case: { id: "c1", created_at: "2026-12-07T10:00:00Z" } };
  assert.match(m.needsReaction(r, { confirmedCases: new Set(), now }).reason, /72 h/);
  assert.equal(m.needsReaction(r, { confirmedCases: m.confirmedCaseIds([{ case_id: "c1", note: "POTVRĐENO yiwugo" }]), now }), null);
  assert.equal(m.needsReaction({ ...r, case: { id: "c1", created_at: "2026-12-09T10:00:00Z" } }, { confirmedCases: new Set(), now }), null);
  assert.equal(m.needsReaction(r, { confirmedCases: null, now }), null, "unknown quotes: no guess");
});
test("filterRows: flagged first, oldest wait first; ?s=reakcija keeps only them", () => {
  const rows = m.withNeeds([
    { kind: "wa", id: "a", name: "A", status: "spreman", last_at: "2026-12-10T10:00:00Z", flag: {}, lead: {} },
    { kind: "wa", id: "b", name: "B", status: "novi", last_at: "2026-12-09T10:00:00Z", flag: { on: true, reason: "x", since: "2026-12-09T09:00:00Z" }, lead: {} },
    { kind: "wa", id: "c", name: "C", status: "ponuda", last_at: "2026-12-10T11:00:00Z", flag: { on: true, reason: "y", since: "2026-12-10T09:00:00Z" }, lead: {} },
  ]);
  assert.deepEqual(m.filterRows(rows).map(r => r.id), ["b", "c", "a"]);
  assert.deepEqual(m.filterRows(rows, { status: m.REACT }).map(r => r.id), ["b", "c"]);
  assert.equal(m.parseRoute("?s=reakcija").status, "reakcija");
  assert.equal(m.hrefFor({ view: "case", status: "reakcija" }), "/china/?s=reakcija");
});

// ---------- Ručni upiti (cn_cases.kind = 'rucni') ----------
const CID = "39c326c4-b1d1-47ce-99dc-0b12fe9902c9";
const manualCase = (over = {}) => ({ id: CID, conversation_id: null, kind: "rucni", client_label: "Panorama Hills", status: "ponuda",
  note: "Panorama Hills – projekt (ručni upit)\nPrioritet 1", created_at: "2026-12-10T10:00:00Z", updated_at: "2026-12-10T12:00:00Z",
  needs_tadija: false, needs_reason: null, needs_since: null, needs_source: null, needs_resolved_at: null, ...over });

test("manual: rows only from kind rucni, label as name, first note line as product", () => {
  const rows = m.manualRows([manualCase(), { id: "x", conversation_id: "00000000-0000-4000-8000-000000000001", kind: "whatsapp", status: null }]);
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.equal(r.kind, m.MANUAL);
  assert.equal(r.id, "r:" + CID);
  assert.equal(r.name, "Panorama Hills");
  assert.equal(r.product, "Panorama Hills – projekt (ručni upit)");
  assert.equal(r.status, "ponuda");
  assert.deepEqual(r.channels, ["rucni"]);
  assert.equal(m.manualRows([manualCase({ status: null })])[0].status, "novi");
});
test("manual: WhatsApp joinRows ignores manual cases (no conversation_id)", () => {
  const rows = m.joinRows([{ conversation_id: "c-1", contact: {}, lead: {} }], [manualCase()]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].case, null);
});
test("manual: route r:<uuid>, tab ?s=rucni, junk refused", () => {
  assert.equal(m.isManualId("r:" + CID), true);
  assert.equal(m.isManualId("r:../x"), false);
  assert.equal(m.isManualId(CID), false);
  assert.deepEqual(m.parseRoute(`?s=rucni&id=r:${CID}`), { view: "case", id: "r:" + CID, status: "rucni", box: "" });
  assert.equal(m.parseRoute("?id=r:abc").id, "");
  assert.equal(m.hrefFor({ view: "case", id: "r:" + CID, status: "rucni" }), `/china/?s=rucni&id=r%3A${CID}`);
});
test("manual: red flag from cn_cases.needs_*, Riješeno hides it, filter Ručni upiti", () => {
  const now = new Date("2026-12-10T13:00:00Z").getTime();
  const flagged = m.manualRows([manualCase({ needs_tadija: true, needs_reason: "Tvornica traži odluku o boji.", needs_since: "2026-12-10T11:00:00Z", needs_source: "agent-ponude" })])[0];
  const n = m.needsReaction(flagged, { now });
  assert.equal(n.reason, "Tvornica traži odluku o boji.");
  assert.equal(n.source, "agent-ponude");
  assert.equal(m.needsReaction(m.manualRows([manualCase({ needs_tadija: true })])[0], { now }).reason, "Agent za ponude čeka tvoju odluku.");
  const solved = m.manualRows([manualCase({ needs_tadija: false, needs_resolved_at: "2026-12-10T12:30:00Z" })])[0];
  assert.equal(m.needsReaction(solved, { now }), null);
  const rows = m.withNeeds([flagged, { kind: "wa", id: "a", name: "A", status: "spreman", last_at: "2026-12-10T10:00:00Z", flag: {}, lead: {} }], { now });
  assert.deepEqual(m.filterRows(rows, { status: m.MANUAL }).map(r => r.id), ["r:" + CID]);
  assert.deepEqual(m.filterRows(rows, { status: m.REACT }).map(r => r.id), ["r:" + CID]);
});
test("manual: 72 h without a confirmed price also flags a manual case", () => {
  const now = new Date("2026-12-14T12:00:00Z").getTime();
  const r = m.withNeeds(m.manualRows([manualCase()]), { confirmedCases: new Set(), now })[0];
  assert.match(r.needs.reason, /72 h/);
  assert.equal(m.withNeeds(m.manualRows([manualCase()]), { confirmedCases: new Set([CID]), now })[0].needs, null);
});
test("manual: dnevnik texts (opened, flag raised / solved), no WhatsApp first contact", () => {
  assert.equal(m.describeLog({ entity: "cn_cases", action: "insert", detail: { kind: "rucni", client_label: "Panorama Hills" } }), "Ručni upit otvoren: Panorama Hills");
  assert.equal(m.describeLog({ entity: "cn_cases", action: "update", detail: { needs_tadija: { prije: false, poslije: true }, needs_reason: { prije: null, poslije: "Boja?" } } }), "Crvena zastavica: Boja?");
  assert.equal(m.describeLog({ entity: "cn_cases", action: "update", detail: { needs_tadija: { prije: true, poslije: false }, needs_resolved_at: { prije: null, poslije: "x" } } }), "Zastavica označena riješeno");
  const ev = m.timeline({ manual: true, created_at: "2026-12-10T10:00:00Z", lead: {} }, []);
  assert.equal(ev.length, 0);
});
test("visit: yes/maybe only, no lost, suppliers or spam; label with date and people", () => {
  const r = (lead, status = "novi") => ({ id: "x", kind: "wa", status, lead });
  assert.deepEqual(m.visitOf(r({ visit_china: "yes", visit_when: "unknown (nakon ponude)", visit_people: "2" })), { level: "yes", when: "nakon ponude", people: "2" });
  assert.equal(m.visitOf(r({ visit_china: "unknown" })), null);
  assert.equal(m.visitOf(r({ visit_china: "no" })), null);
  assert.equal(m.visitOf(r({ visit_china: "yes" }, "izgubljen")), null);
  assert.equal(m.visitOf(r({ visit_china: "yes", segment: "supplier_or_job" })), null);
  assert.equal(m.visitOf({ lead: null }), null);
  assert.equal(m.visitLabel(m.visitOf(r({ visit_china: "yes", visit_when: "januar 2027", visit_people: "2" }))), "Želi doći · januar 2027 · 2 osobe");
  assert.equal(m.visitLabel(m.visitOf(r({ visit_china: "maybe", visit_when: "unknown", visit_people: null }))), "Razmišlja o dolasku · termin nije poznat");
  assert.match(m.visitLabel({ level: "yes", when: "maj", people: "1" }), /1 osoba$/);
  assert.match(m.visitLabel({ level: "yes", when: "maj", people: "5" }), /5 osoba$/);
  assert.match(m.visitLabel({ level: "yes", when: "maj", people: "2 (s kolegom)" }), /2 osobe \(s kolegom\)$/);
});
test("visit: filter, order (sure + date first), route, visitors on top of Treba moju reakciju", () => {
  const rows = [
    { id: "a", name: "a", status: "novi", last_at: "2026-12-28", lead: { visit_china: "maybe" }, needs: { since: "2026-12-01" } },
    { id: "b", name: "b", status: "novi", last_at: "2026-12-20", lead: { visit_china: "yes", visit_when: "maj 2027" }, needs: { since: "2026-12-20" } },
    { id: "c", name: "c", status: "novi", last_at: "2026-12-27", lead: { visit_china: "yes" }, needs: null },
    { id: "d", name: "d", status: "novi", last_at: "2026-12-28", lead: {}, needs: null },
  ];
  assert.deepEqual(m.filterRows(rows, { status: m.VISIT }).map(r => r.id), ["b", "c", "a"]);
  assert.deepEqual(m.filterRows(rows, { status: m.REACT }).map(r => r.id), ["b", "a"]);
  assert.equal(m.parseRoute("?s=dolazak").status, m.VISIT);
});
test("visit: free-text dates (real patterns) and nearest arrival first", () => {
  const now = Date.UTC(2026, 11, 28), d = (y, mo, day) => Date.UTC(y, mo - 1, day);
  const from = w => (m.visitDates(w, now) || {}).from;
  assert.equal(from("08.-14.01.2027 (6 days)"), d(2027, 1, 8));
  assert.equal(from("17. ili 18.12.2026 do 15.01.2027 (prva posjeta)"), d(2026, 12, 18));
  assert.equal(from("around 15.01.2027 (Yiwu)"), d(2027, 1, 15));
  assert.equal(from("april/maj 2027"), d(2027, 4, 1));
  assert.equal(from("kraj januara ili februar 2027"), d(2027, 1, 25));
  assert.equal(from("nakon kineske Nove godine (februar/mart 2027), 7 dana"), d(2027, 2, 1));
  assert.equal(from("in about 2 weeks (end of December 2026)"), d(2026, 12, 25));
  assert.equal(from("sredina januara 2027"), d(2027, 1, 15));
  assert.equal(from("septembar 2027"), d(2027, 9, 1));
  assert.equal(from("proljeće 2027 (možda)"), d(2027, 4, 1));
  assert.equal(from("krajem 2027"), d(2027, 12, 25));
  assert.equal(from("trenutno u Kini (decembar 2026)"), now);
  assert.equal(m.visitDates("nakon ponude", now), null);
  const r = (id, visit_china, visit_when) => ({ id, name: id, status: "novi", last_at: "2026-12-20", lead: { visit_china, visit_when } });
  const rows = [r("maybe", "maybe", "početak januara 2027"), r("prosao", "yes", "19.-26.12.2026"), r("bez", "yes", "unknown"), r("maj", "yes", "maj 2027"), r("jan", "yes", "08.-14.01.2027"), r("uvjet", "yes", "nakon ponude")];
  assert.deepEqual(m.sortVisits(rows, now).map(x => x.id), ["jan", "maj", "uvjet", "bez", "prosao", "maybe"]);
});
test("visit: paused and sanctioned markets are not shown as visitors", () => {
  const r = country => m.visitOf({ status: "novi", country, lead: { visit_china: "yes" } });
  for (const c of ["India", "Iraq", "Iran", "Afghanistan"]) assert.equal(r(c), null, c);
  for (const c of ["Germany, India", "Indonesia", "Brazil", "BiH", "Bosna i Hercegovina", "", "USA"]) assert.ok(r(c), c);
});
