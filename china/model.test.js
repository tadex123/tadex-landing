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
  assert.deepEqual(m.parseRoute(""), { view: "case", id: "", status: "" });
  assert.deepEqual(m.parseRoute(`?v=upiti&s=ponuda&id=${id}`), { view: "upiti", id, status: "ponuda" });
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
