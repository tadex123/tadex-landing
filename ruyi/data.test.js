// Regression: hubDb() from /auth.js returns a Promise of the Supabase client, so the RUYI store must await it.
// Loads data.js with /auth.js swapped for a stub whose hubDb() resolves to a fake client (no network, no real data).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

function fakeClient(calls) {
  const result = { data: [{ id: "x" }], error: null };
  const chain = new Proxy(function () {}, {
    get(_, prop) {
      if (prop === "then") return (ok, bad) => Promise.resolve(result).then(ok, bad);
      return (...args) => { calls.push(prop); return chain; };
    },
  });
  return { from: t => { calls.push(`from:${t}`); return chain; }, storage: { from: b => { calls.push(`bucket:${b}`); return chain; } } };
}

async function loadStore(calls) {
  globalThis.__ruyiFakeDb = () => Promise.resolve(fakeClient(calls));
  const src = fs.readFileSync(new URL("./data.js", import.meta.url), "utf8").replace(
    /import \{[^}]*\} from "\/auth\.js";/,
    "const hubDb = () => globalThis.__ruyiFakeDb(); const previewMode = false;",
  );
  assert.notEqual(src.indexOf("globalThis.__ruyiFakeDb"), -1, "stub for /auth.js was not applied");
  const mod = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64") + `#${Math.random()}`);
  return mod.store;
}

test("real store awaits hubDb() before querying (hubDb returns a Promise)", async () => {
  const calls = [];
  const store = await loadStore(calls);
  assert.equal(store.demo, false);
  assert.deepEqual(await store.listItems(), [{ id: "x" }]);
  await store.listPhotos();
  await store.listInvoices();
  await store.saveItem({ code: "T-1" });
  await store.saveItem({ code: "T-1" }, "id-1");
  await store.insertItems([{ code: "T-2" }]);
  await store.setStatus(["id-1"], "odobreno");
  await store.deleteItem("id-1", [{ path: "a", thumb_path: "b" }]);
  await store.signedUrls(["a"]);
  await store.download("a");
  assert.ok(calls.includes("from:ruyi_items"));
  assert.ok(calls.includes("from:ruyi_photos"));
  assert.ok(calls.includes("from:ruyi_invoices"));
  assert.ok(calls.includes("bucket:ruyi"));
});

test("data.js never calls .from/.storage on the un-awaited hubDb() promise", () => {
  const src = fs.readFileSync(new URL("./data.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /(?<!await )db\(\)\.(from|storage)/);
});
