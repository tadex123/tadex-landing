// node --test china/  ·  PDF ponude kupcima (cn_offers): pregled i odobrenje prije slanja.
import test from "node:test";
import assert from "node:assert/strict";
import * as m from "./model.js";

const offer = (o = {}) => ({ id: "o1", case_id: "c1", number: "PRO-TEST-0002", status: "ceka_pregled", created_at: "2026-12-11T08:00:00Z", ...o });

test("offers: pending map keeps only ceka_pregled, oldest first, per case", () => {
  const map = m.pendingOfferMap([
    offer({ id: "a", created_at: "2026-12-11T09:00:00Z", number: "PRO-TEST-0003" }),
    offer({ id: "b", created_at: "2026-12-11T07:00:00Z" }),
    offer({ id: "c", status: "odobreno" }),
    offer({ id: "d", case_id: "c2", status: "poslano" }),
  ]);
  assert.deepEqual([...map.keys()], ["c1"]);
  assert.deepEqual(map.get("c1").map(o => o.id), ["b", "a"]);
});

test("offers: a pending offer raises the red flag, Riješeno cannot clear it", () => {
  const row = { kind: "rucni", case: { id: "c1", created_at: "2026-12-11T00:00:00Z" }, status: "ponuda", flag: { on: false, resolved_at: "2026-12-11T10:00:00Z" }, lead: {} };
  const needs = m.needsReaction(row, { pendingOffers: m.pendingOfferMap([offer()]) });
  assert.ok(needs);
  assert.match(needs.reason, /PRO-TEST-0002 čeka tvoj pregled/);
  assert.equal(needs.reasons[0].offer, "PRO-TEST-0002");
  assert.equal(m.resolvableReasons(needs).length, 0, "only Odobri / Vrati clear an offer flag");
  // WhatsApp case with the same offer: same flag.
  assert.ok(m.needsReaction({ kind: "wa", case: { id: "c1" }, status: "ponuda", lead: {} }, { pendingOffers: m.pendingOfferMap([offer()]) }));
  // Approved: no flag.
  assert.equal(m.needsReaction(row, { pendingOffers: m.pendingOfferMap([offer({ status: "odobreno" })]) }), null);
});

test("offers: explicit flag next to an offer keeps its Riješeno", () => {
  const row = { kind: "rucni", case: { id: "c1" }, status: "ponuda", flag: { on: true, reason: "Tvornica pita boju", since: "2026-12-11T05:00:00Z", source: "agent-ponude" }, lead: {} };
  const needs = m.needsReaction(row, { pendingOffers: m.pendingOfferMap([offer()]) });
  assert.equal(needs.reasons.length, 2);
  assert.equal(m.resolvableReasons(needs).length, 1);
});

test("offers: actions follow the database status rules", () => {
  assert.deepEqual(m.offerActions(offer()), ["odobreno", "vraceno"]);
  assert.deepEqual(m.offerActions(offer({ status: "odobreno" })), ["vraceno"]);
  assert.deepEqual(m.offerActions(offer({ status: "poslano" })), []);
  assert.deepEqual(m.offerActions(offer({ status: "vraceno" })), []);
});

test("offers: review comment for agent-ponude", () => {
  assert.equal(m.offerReviewComment(offer(), "odobreno"), "Ponuda PRO-TEST-0002 ODOBRENA za slanje kupcu.");
  assert.equal(m.offerReviewComment(offer(), "vraceno", " Dodaj CE. "), "Ponuda PRO-TEST-0002 VRAĆENA na doradu. Dodaj CE.");
  assert.ok(m.offerReviewComment(offer(), "vraceno", "x".repeat(3000)).length <= 2000);
});

test("offers: labels, amount and dnevnik", () => {
  assert.equal(m.offerStatusLabel("ceka_pregled"), "Čeka tvoj pregled");
  assert.equal(m.fmtAmount(7480, "EUR"), "7.480,00 EUR");
  assert.equal(m.fmtAmount(null, "EUR"), "—");
  assert.equal(m.describeLog({ entity: "cn_offers", action: "insert", detail: { number: "PRO-TEST-0002" } }), "PDF ponuda PRO-TEST-0002 učitana, čeka tvoj pregled");
  assert.equal(m.describeLog({ entity: "cn_offers", action: "update", detail: { status: { prije: "ceka_pregled", poslije: "vraceno" }, review_note: { prije: null, poslije: "Dodaj CE" } } }),
    "PDF ponuda: Vraćeno na doradu · „Dodaj CE”");
  assert.equal(m.describeLog({ entity: "cn_offers", action: "update", detail: { status: { prije: "odobreno", poslije: "poslano" } } }), "PDF ponuda: Poslano kupcu");
});
