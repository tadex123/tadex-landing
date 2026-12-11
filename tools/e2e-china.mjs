#!/usr/bin/env node
/**
 * TADEX CHINA e2e (npm run e2e in the hub folder). Local copy only, demo data only: no real client is ever touched.
 *  - Serves the hub with an empty config (preview mode, invented sample data) on 127.0.0.1.
 *  - Admin: picker + switch show TADEX CHINA, case file works (item, note, status, dnevnik), Upiti filters and search.
 *  - Direktor, operator, colleague without apps: no TADEX CHINA anywhere, /china/ says "Nemaš pristup" and loads no data.
 *  - Mobile 375 px: no sideways scrolling.
 *  - Red flag "Treba tvoju reakciju" (tab first, reason, Riješeno) and Tadija's comment / AI instruction with history.
 *  - Server: hub-china-read and hub-china-write refuse a request without a Hub admin token (403).
 *  - Unit tests: node --test china/
 * The database side (RLS is_admin on cn_*) is checked with supabase/tadex-china-rls-test.sql.
 * Report: e2e-report/china-latest.md, exit 1 if anything fails.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.E2E_PORT || 8793);
const B = `http://127.0.0.1:${PORT}`;
const results = [];
const record = (area, name, status, detail = "") => {
  results.push({ area, name, status, detail: String(detail).replace(/\s+/g, " ").slice(0, 300) });
  console.log(`${status.padEnd(4)} ${area} · ${name}${detail ? ` — ${String(detail).slice(0, 160)}` : ""}`);
};
async function check(area, name, fn) {
  try { const r = await fn(); record(area, name, r === false ? "FAIL" : "PASS", typeof r === "string" ? r : ""); }
  catch (e) { record(area, name, "FAIL", e instanceof Error ? e.message.split("\n")[0] : String(e)); }
}
const must = (ok, msg) => { if (!ok) throw new Error(msg); return true; };

async function loadPlaywright() {
  try { return await import("playwright"); }
  catch {
    const alt = path.resolve(ROOT, "../tadex-kalkulator/node_modules/playwright/index.mjs");
    return await import(pathToFileURL(alt).href);
  }
}

// ---------- static server, preview config ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".webp": "image/webp" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, B);
  if (u.pathname === "/config.js") {
    res.writeHead(200, { "Content-Type": TYPES[".js"] });
    return res.end('export const SUPABASE_PROJECT_URL = ""; export const SUPABASE_URL = ""; export const SUPABASE_STORAGE_KEY = "local-preview"; export const SUPABASE_ANON_KEY = "";');
  }
  let file = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(file).pipe(res);
});

async function main() {
  await new Promise(ok => server.listen(PORT, "127.0.0.1", ok));
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER || "msedge" }).catch(() => chromium.launch());
  const errors = [];
  const page = async (role, { mobile = false, company = null } = {}) => {
    const ctx = await browser.newContext({ viewport: mobile ? { width: 375, height: 812 } : { width: 1440, height: 1000 } });
    await ctx.addInitScript(c => { try { localStorage.setItem("lang", "bs"); if (c) localStorage.setItem("hub-company", c); } catch {} }, company);
    const p = await ctx.newPage();
    p.on("pageerror", e => errors.push(`${role}: ${e.message}`));
    p.on("dialog", d => d.accept());
    return p;
  };

  // ---------- unit ----------
  await check("Logika", "node --test china/", () => {
    const r = spawnSync(process.execPath, ["--test", "china/"], { cwd: ROOT, encoding: "utf8" });
    must(r.status === 0, (r.stdout + r.stderr).split("\n").filter(l => /fail|not ok/i.test(l)).join(" ") || "testovi pali");
    return (r.stdout.match(/# pass (\d+)|ℹ pass (\d+)/) || [])[0] || "ok";
  });

  // ---------- admin ----------
  const a = await page("admin");
  await check("Admin", "izbor firme ima TADEX CHINA", async () => {
    await a.goto(`${B}/?preview=admin#aplikacije`); // preview admin otherwise opens the user list (#admin)
    await a.waitForSelector("#pick-grid [data-pick]");
    const names = await a.$$eval("#pick-grid [data-pick]", els => els.map(e => e.dataset.pick));
    must(names.join() === "tadex,strong,ruyi,china", `kartice: ${names}`);
    await a.click('[data-pick="china"]');
    await a.waitForSelector("#company-switch .cs-china[aria-selected=true]");
    const tiles = await a.$$eval("#apps-grid .tile", els => els.map(e => e.textContent.replace(/\s+/g, " ").trim()));
    must(tiles.some(t => t.startsWith("Case file")) && tiles.some(t => t.startsWith("Upiti")), `pločice: ${tiles.length}`);
    const href = await a.$eval('#apps-grid a.tile[href="/china/"]', e => e.getAttribute("href"));
    return `pločica vodi na ${href}`;
  });
  await check("Admin", "korisnici: TADEX CHINA se ne dodjeljuje kao firma", async () => {
    await a.goto(`${B}/?preview=admin#admin`);
    await a.waitForSelector(".checks.firms");
    const t = await a.$$eval(".checks.firms", els => els.map(e => e.textContent).join(" "));
    must(!/CHINA/.test(t), "CHINA kvačica postoji");
  });
  await check("Admin", "case file: lista spremnih + dosje", async () => {
    await a.goto(`${B}/china/?s=spreman&preview=admin`);
    await a.waitForSelector(".q-item");
    const n = await a.$$eval(".q-item", els => els.length);
    must(n === 2, `spremnih: ${n}`);
    await a.waitForSelector(".d-head h2");
    const secs = await a.$$eval(".d-sec h3", els => els.map(e => e.textContent));
    must(secs.length === 9, `sekcija: ${secs.length}`);
    must(/Tvoj komentar i uputa AI-u/.test(secs[0]), "komentar nije na vrhu dosjea");
    const t = await a.textContent(".kv");
    must(/Shanghai/.test(await a.textContent(".dossier")), "nema Shanghai vremena");
    return `${n} klijenta, ${secs.length} sekcija`;
  });
  await check("Admin", "artikl, napomena, status → dnevnik", async () => {
    await a.goto(`${B}/china/?id=demo-1&preview=admin`);
    await a.waitForSelector("#add-item");
    await a.fill('#add-item [name="product"]', "Klizači 500 mm (E2E)");
    await a.fill('#add-item [name="quantity"]', "300");
    await a.selectOption('#add-item [name="unit"]', "par");
    await a.click("#add-item button");
    await a.waitForFunction(() => /Klizači 500 mm \(E2E\)/.test(document.querySelector(".items")?.textContent || ""));
    await a.fill("#note", "E2E napomena");
    await a.click("#note-form button");
    await a.waitForFunction(() => document.querySelector("#note")?.value === "E2E napomena");
    await a.selectOption("#st", "placeno");
    await a.waitForURL(/s=placeno/);
    await a.waitForFunction(() => /Plaćeno/.test(document.querySelector(".d-k")?.textContent || ""));
    const log = await a.textContent(".log");
    must(/Artikl dodan: Klizači 500 mm \(E2E\)/.test(log) && /status: automatski → Plaćeno/.test(log) && /napomena izmijenjena/.test(log), "dnevnik nepotpun");
    must(/CET · .*Shanghai/.test(log), "dnevnik bez CET/Shanghai");
  });
  await check("Admin", "kriva količina se ne sprema", async () => {
    await a.fill('#add-item [name="product"]', "Test");
    await a.fill('#add-item [name="quantity"]', "abc");
    await a.click("#add-item button");
    await a.waitForTimeout(300);
    const items = await a.textContent(".items");
    must(!/^Test/m.test(items) && !/Test\s+—/.test(items), "sačuvan artikl s krivom količinom");
  });
  // ---------- Red flag + comments (own page: demo data resets on every load) ----------
  const f = await page("admin");
  await check("Admin", "zastavica: tab „Treba moju reakciju” prvi, s brojačem i razlogom", async () => {
    await f.goto(`${B}/china/?preview=admin`);
    await f.waitForSelector(".q-item");
    const tab = await f.textContent('.seg a[aria-selected="true"]');
    must(/Treba moju reakciju\s*3/.test(tab), `tab: ${tab}`);
    const items = await f.$$eval(".q-item", els => els.map(e => e.textContent.replace(/\s+/g, " ")));
    must(items.length === 3 && items.every(t => /AI je predao|DOLAZAK|Tvornica traži/.test(t)), `stavke: ${items.join(" | ")}`);
    must(/Lena/.test(items[0]) && /Hotel Primjer/.test(items[1]) && /Emir Test/.test(items[2]), "najduže čekanje nije prvo");
    await f.waitForSelector(".need-box");
    must(/Treba tvoju reakciju/i.test(await f.textContent(".need-box .nb-k")), "nema zastavice na vrhu dosjea");
    return `${items.length} klijenta čekaju`;
  });
  await check("Admin", "uputa AI-u + Riješeno → zastavica nestaje, historija ostaje", async () => {
    await f.goto(`${B}/china/?id=demo-3&s=reakcija&preview=admin`);
    await f.waitForSelector(".need-box");
    must(/CET · .*Shanghai/.test(await f.textContent(".need-box")), "zastavica bez CET/Shanghai");
    await f.fill("#cm-body", "E2E uputa: ponudi termin 16. 1. u 10 h");
    must(await f.isChecked('#cm-form [name="resolve"]'), "riješeno nije uključeno");
    await f.click("#cm-form button[type=submit]");
    await f.waitForFunction(() => /E2E uputa/.test(document.querySelector(".cm-list")?.textContent || ""));
    must(!(await f.$(".need-box")), "zastavica i dalje stoji");
    const li = await f.textContent(".cm-list li");
    must(/Uputa AI-u · riješeno/.test(li) && /Shanghai/.test(li), `historija: ${li}`);
    const tab = await f.textContent(".t-react");
    must(/2$/.test(tab.trim()), `brojač: ${tab}`);
  });
  await check("Admin", "dugme Riješeno + komentar bez zastavice", async () => {
    await f.goto(`${B}/china/?id=demo-4&s=reakcija&preview=admin`);
    await f.waitForSelector("#resolve");
    await f.click("#resolve");
    await f.waitForFunction(() => !document.querySelector(".need-box"));
    await f.click('#cm-form [value="komentar"]');
    must(!(await f.$('#cm-form [name="resolve"]')), "kvačica riješeno bez zastavice");
    await f.fill("#cm-body", "E2E komentar");
    await f.click("#cm-form button[type=submit]");
    await f.waitForFunction(() => /E2E komentar/.test(document.querySelector(".cm-list")?.textContent || ""));
    const left = await f.$$eval(".q-item", els => els.map(e => e.textContent));
    must(left.length === 2 && /Hotel Primjer/.test(left[0]) && /Emir Test/.test(left[1]), `ostalo: ${left.length}`);
  });
  await check("Admin", "upiti: filter „Treba moju reakciju”", async () => {
    await f.goto(`${B}/china/?v=upiti&preview=admin`);
    await f.waitForSelector("#rows tr");
    must(/Treba moju reakciju\s*3/.test(await f.textContent(".react-chip")), "brojač na Upitima");
    await f.click(".react-chip");
    await f.waitForURL(/s=reakcija/);
    const n = await f.$$eval("#rows tr", els => els.length);
    must(n === 3 && /AI je predao|DOLAZAK/.test(await f.textContent("#rows")), `redova: ${n}`);
  });
  // ---------- Ručni upiti: case without WhatsApp (own page, demo resets on load) ----------
  const r = await page("admin");
  await check("Admin ručni", "tab „Ručni upiti”, dosje bez WhatsAppa, EXW ponuda, dnevnik", async () => {
    await r.goto(`${B}/china/?s=rucni&preview=admin`);
    await r.waitForSelector(".q-item");
    must(/Ručni upiti\s*1/.test(await r.textContent('.seg a[aria-selected="true"]')), "tab");
    must(/Ručni upit · Ponuda poslana/.test(await r.textContent(".q-item")), "oznaka u listi");
    await r.waitForSelector(".d-head h2");
    must(/Hotel Primjer/.test(await r.textContent(".d-head h2")) && /Ručni upit/.test(await r.textContent(".d-k")), "zaglavlje");
    const secs = await r.$$eval(".d-sec h3", els => els.map(e => e.textContent.trim()));
    must(/Ponude kupcu \(PDF\)/.test(secs[0]) && /uputa agentu za ponude/.test(secs[1]) && /Upit$/.test(secs[2]) && /Opis upita/.test(secs[3]), `sekcije: ${secs.slice(0, 4).join(" | ")}`);
    const txt = await r.textContent("#dossier");
    must(!/WhatsApp i team@|Newsletter|Ponuda s WhatsAppa/.test(txt), "WhatsApp dijelovi u ručnom upitu");
    must(/Ide Tadiji, nikad automatski kupcu/.test(txt), "nema napomene da ponuda ide Tadiji");
    must(/Lumen Demo Factory/.test(await r.textContent(".quotes")) && /Potvrđeno/.test(await r.textContent(".quotes")), "EXW ponuda");
    const log = await r.textContent(".log");
    must(/Ručni upit otvoren: Hotel Primjer/.test(log) && !/Prvi kontakt na WhatsApp/.test(log), "dnevnik");
  });
  await check("Admin ručni", "zastavica + uputa agentu + Riješeno (ponuda na pregledu ostaje)", async () => {
    await r.waitForSelector(".need-box");
    const nb = await r.textContent(".need-box");
    must(/Tvornica traži odluku/.test(nb) && /Agent za ponude/.test(nb) && /PRO-TEST-0002 čeka tvoj pregled/.test(nb), "razlozi zastavice");
    await r.fill("#cm-body", "E2E uputa agentu: samo mat crna");
    must(await r.isChecked('#cm-form [name="resolve"]'), "riješeno nije uključeno");
    await r.click("#cm-form button[type=submit]");
    await r.waitForFunction(() => /E2E uputa agentu/.test(document.querySelector(".cm-list")?.textContent || ""));
    const left = await r.textContent(".need-box");
    must(!/Tvornica traži/.test(left) && /PRO-TEST-0002/.test(left), "Riješeno je skinulo pogrešan razlog");
    must(!(await r.$("#resolve")) && await r.$(".need-box .nb-go"), "ponudu ne skida Riješeno nego pregled");
    must(/Uputa agentu · riješeno/.test(await r.textContent(".cm-list li")), "historija");
    must(/Zastavica označena riješeno/.test(await r.textContent(".log")), "dnevnik bez riješeno");
  });
  await check("Admin ručni", "PDF ponuda: otvori, vrati bez komentara ne ide, odobri, vrati odobrenu", async () => {
    must(await r.$$eval(".offer", els => els.length) === 1, "jedna ponuda");
    must(/PRO-TEST-0002/.test(await r.textContent(".offer .of-top")) && /Čeka tvoj pregled/.test(await r.textContent(".of-st")), "status");
    must(/7\.480,00 EUR/.test(await r.textContent(".of-kv")) && /Shanghai/.test(await r.textContent(".of-kv")), "iznos / vrijeme");
    const href = await r.getAttribute(".of-open", "href");
    must(/^blob:/.test(href) && (await r.getAttribute(".of-open", "target")) === "_blank", `link: ${href}`);
    must(/^%PDF-/.test(await r.evaluate(u => fetch(u).then(x => x.text()), href)), "PDF");
    await r.click(".of-form .of-back");
    await r.waitForFunction(() => /Napiši agentu/.test(document.querySelector("#toast")?.textContent || ""));
    must(/Čeka tvoj pregled/.test(await r.textContent(".of-st")), "vraćeno bez komentara");
    await r.fill(".of-form textarea", "E2E: može, pošalji danas");
    await r.click('.of-form button[value="odobreno"]');
    await r.waitForFunction(() => /Odobreno/.test(document.querySelector(".of-st")?.textContent || ""));
    must(!(await r.$(".need-box")), "zastavica nakon odobrenja");
    must(/Ponuda PRO-TEST-0002 ODOBRENA za slanje kupcu\. E2E: može/.test(await r.textContent(".cm-list li")), "uputa agentu");
    must(/PDF ponuda: Odobreno, agent šalje/.test(await r.textContent(".log")) && /PDF ponuda PRO-TEST-0002 učitana/.test(await r.textContent(".log")), "dnevnik");
    must(!(await r.$('.of-form button[value="odobreno"]')) && await r.$(".of-form .of-back"), "odobrena ima samo Vrati");
    await r.fill(".of-form textarea", "E2E: ipak dodaj CE certifikat");
    await r.click(".of-form .of-back");
    await r.waitForFunction(() => /Vraćeno/.test(document.querySelector(".of-st")?.textContent || ""));
    must(/dodaj CE certifikat/.test(await r.textContent(".of-note")) && !(await r.$(".of-form")), "vraćena čeka agenta");
  });
  await check("Admin", "PDF ponuda poslana WhatsApp kupcu: samo pregled", async () => {
    await f.goto(`${B}/china/?id=demo-2&preview=admin`);
    await f.waitForSelector(".offer");
    must(/Poslano kupcu/.test(await f.textContent(".of-st")) && /Poslana kupcu/.test(await f.textContent(".of-kv")) && !(await f.$(".of-form")), "poslana ponuda");
  });
  await check("Admin ručni", "novi ručni upit iz Huba + artikl + status ostaje u tabu", async () => {
    await r.click(".new-manual summary");
    await r.fill('#manual-form [name="label"]', "E2E Projekt");
    await r.fill('#manual-form [name="note"]', "E2E projekt – oprema\nDrugi red");
    await r.click("#manual-form button");
    await r.waitForFunction(() => /E2E Projekt/.test(document.querySelector(".d-head h2")?.textContent || ""));
    must(/id=r%3A/.test(r.url()) && /s=rucni/.test(r.url()), `url: ${r.url()}`);
    must(/Ručni upiti\s*2/.test(await r.textContent('.seg a[aria-selected="true"]')), "brojač");
    await r.fill('#add-item [name="product"]', "LED downlight 3000K");
    await r.fill('#add-item [name="quantity"]', "1650");
    await r.click("#add-item button");
    await r.waitForFunction(() => /LED downlight 3000K/.test(document.querySelector(".items")?.textContent || ""));
    await r.selectOption("#st", "ponuda");
    await r.waitForFunction(() => /Ponuda poslana/.test(document.querySelector(".d-k")?.textContent || ""));
    must(/s=rucni/.test(r.url()), "status prebacio iz taba Ručni upiti");
    must(/E2E projekt – oprema/.test(await r.textContent(".q-item.on")), "prvi red napomene u listi");
  });
  await check("Admin ručni", "prazan naziv se ne sprema", async () => {
    if (!(await r.isVisible('#manual-form [name="label"]'))) await r.click(".new-manual summary");
    await r.fill('#manual-form [name="label"]', " ");
    await r.click("#manual-form button");
    await r.waitForTimeout(300);
    must(/Ručni upiti\s*2/.test(await r.textContent(".t-manual")), "spremljen prazan upit");
  });
  await check("Admin ručni", "Upiti: kanal ručni, filter, otvara dosje", async () => {
    await r.goto(`${B}/china/?v=upiti&preview=admin`);
    await r.waitForSelector("#rows tr");
    const row = r.locator("#rows tr", { hasText: "Hotel Primjer" });
    must(await row.locator(".ch-rucni").count() === 1, "ikona ručnog upita");
    await r.click(".manual-chip");
    await r.waitForURL(/s=rucni/);
    must(await r.$$eval("#rows tr", els => els.length) === 1, "filter");
    await r.click("#rows .row-link");
    await r.waitForSelector(".d-head h2");
    must(/Hotel Primjer/.test(await r.textContent(".d-head h2")), "dosje");
  });
  // ---------- F2: dobavljači, račun, EXW, kalkulacija (one page load: demo data lives in memory) ----------
  await check("Admin F2", "novi dobavljač s računom → čeka odobrenje", async () => {
    await a.goto(`${B}/china/?v=dobavljaci&preview=admin`);
    await a.waitForSelector(".sup-item");
    must(/1 račun čeka/.test(await a.textContent(".alert")), "nema upozorenja za demo račun");
    await a.click("#sup-new");
    await a.waitForSelector("#sup-form");
    await a.fill('#sup-form [name="name_en"]', "E2E Hinges Co");
    await a.fill('#sup-form [name="name_cn"]', "义乌测试五金");
    await a.fill('#sup-form [name="uscc"]', "91330782MA2EAC043O"); // O nije dozvoljen
    await a.fill('#sup-form [name="stand"]', "2-1-30003");
    await a.fill('#sup-form [name="bank_holder"]', "E2E Hinges Co");
    await a.fill('#sup-form [name="bank_account"]', "6222 0000 0000 3333");
    await a.click("#sup-form button[type=submit]");
    await a.waitForTimeout(300);
    must(await a.$("#approve") === null && /Novi dobavljač/.test(await a.textContent("#sup-form h2")), "spremljen s krivim USCC");
    await a.fill('#sup-form [name="uscc"]', "91330782MA2EAC0436");
    await a.click("#sup-form button[type=submit]");
    await a.waitForSelector("#approve");
    must(/Račun čeka odobrenje/.test(await a.textContent(".bankset legend")), "status nije 'čeka'");
    return "USCC provjeren, račun čeka";
  });
  await check("Admin F2", "Odobri račun → odobren, dnevnik", async () => {
    await a.click("#approve");
    await a.waitForFunction(() => /Račun odobren/.test(document.querySelector(".bankset legend")?.textContent || ""));
    must(/Bankovni račun ODOBREN/.test(await a.textContent(".log")), "nema u dnevniku");
  });
  await check("Admin F2", "promjena odobrenog računa → UPOZORENJE, staro vs novo", async () => {
    await a.fill('#sup-form [name="bank_account"]', "6222 0000 0000 4444");
    await a.click("#sup-form button[type=submit]");
    await a.waitForSelector(".bank-warn .cmp");
    const cmp = await a.textContent(".bank-warn .cmp");
    must(/3333/.test(cmp) && /4444/.test(cmp), `usporedba: ${cmp}`);
    must(/UPOZORENJE: bankovni račun promijenjen/.test(await a.textContent(".log")), "dnevnik bez upozorenja");
    await a.click("#approve");
    await a.waitForFunction(() => /Račun odobren/.test(document.querySelector(".bankset legend")?.textContent || ""));
  });
  await check("Admin F2", "EXW ponude po artiklu + kalkulacija 10 % / QC 5 %", async () => {
    await a.click('.tabs a[data-tab="case"]');
    await a.waitForSelector(".q-item");
    await a.click('.seg a[data-status="spreman"]'); // the tab opens on "Treba moju reakciju" while something waits
    await a.waitForSelector('.q-item[data-id="demo-1"]');
    await a.click('.q-item[data-id="demo-1"]');
    await a.waitForSelector("#add-item");
    await a.fill('#add-item [name="product"]', "Šarke E2E");
    await a.fill('#add-item [name="quantity"]', "2.000");
    await a.click("#add-item button");
    await a.waitForSelector(".exw-item");
    const addQuote = async (supplierText, price) => {
      const item = a.locator(".exw-item", { hasText: "Šarke E2E" });
      await item.locator(".add-q summary").click();
      const form = item.locator(".qform");
      const val = await form.locator('[name="supplier_id"] option', { hasText: supplierText }).first().getAttribute("value");
      await form.locator('[name="supplier_id"]').selectOption(val);
      await form.locator('[name="price"]').fill(price);
      await form.locator('[name="moq"]').fill("500");
      await form.locator("button[type=submit]").click();
    };
    await addQuote("Yiwu Primjer Hardware", "3,60");
    await a.waitForFunction(() => document.querySelectorAll(".quotes tbody tr").length === 1);
    await addQuote("E2E Hinges Co", "3,20");
    await a.waitForFunction(() => document.querySelectorAll(".quotes tbody tr").length === 2);
    await a.fill("#fx", "8");
    await a.click("#fx-form button");
    await a.waitForFunction(() => document.querySelector('[data-t="cost"]')?.textContent === "$900.00");
    const t = k => a.textContent(`[data-t="${k}"]`);
    must(await t("goods") === "$990.00" && await t("margin") === "$90.00" && await t("qc") === "$49.50" && await t("ours") === "$139.50" && await t("customer") === "$1,039.50",
      `prva ponuda: ${await t("goods")} ${await t("qc")} ${await t("ours")}`);
    await a.locator(".quotes tbody tr", { hasText: "E2E Hinges Co" }).locator("input[type=radio]").check();
    await a.waitForFunction(() => document.querySelector('[data-t="ours"]')?.textContent === "$124.00");
    must(await t("cost") === "$800.00" && await t("qc") === "$44.00", "izbor ponude nije promijenio kalkulaciju");
    must(/Kontrola kvalitete 5 %/.test(await a.textContent("#totals")), "nema 5 %");
    const log = await a.textContent(".log");
    must(/EXW ponuda dodana: ¥3\.20\/kom/.test(log) && /EXW ponuda izabrana/.test(log) && /tečaj RMB\/USD/.test(log), "dnevnik EXW nepotpun");
    return "nabavna $800 · kupcu $880 · QC $44 · nama $124";
  });
  await check("Admin F2", "neodobren račun prodavača = upozorenje u kalkulaciji", async () => {
    await a.click('.tabs a[data-tab="dobavljaci"]');
    await a.waitForSelector(".sup-item");
    await a.click('.sup-item:has-text("E2E Hinges Co")');
    await a.waitForSelector("#sup-form");
    await a.fill('#sup-form [name="bank_swift"]', "TESTCNBJ");
    await a.click("#sup-form button[type=submit]");
    await a.waitForSelector(".bank-warn");
    await a.click('.tabs a[data-tab="case"]');
    await a.waitForSelector(".q-item");
    await a.click('.seg a[data-status="spreman"]');
    await a.click('.q-item[data-id="demo-1"]');
    await a.waitForSelector(".warns");
    must(/račun dobavljača E2E Hinges Co.*nije odobren/.test(await a.textContent(".warns")), "nema upozorenja");
  });

  await check("Admin F2", "agent-ponude: potvrđeno / okvirno, potvrđena ima prednost", async () => {
    await a.goto(`${B}/china/?id=demo-2&preview=admin`);
    await a.waitForSelector(".quotes");
    const q = await a.textContent(".quotes");
    must(/Potvrđeno/.test(q) && /Okvirno/.test(q) && /proizvod ↗/.test(q) && /1688/.test(q), "oznake ili link nedostaju");
    const calc = await a.textContent(".calc");
    must(/najjeftinija potvrđena/.test(calc) && /Yiwu Primjer Hardware/.test(calc), `kalkulacija ne uzima potvrđenu: ${calc.slice(0, 120)}`);
    must(/Agent za ponude/.test(await a.textContent(".log")), "dnevnik ne prikazuje agenta");
  });
  await check("Admin", "upiti: lijevak, filter, pretraga", async () => {
    await a.goto(`${B}/china/?v=upiti&preview=admin`);
    await a.waitForSelector("#rows tr");
    const all = await a.$$eval("#rows tr", els => els.length);
    must(all === 7, `redova: ${all}`);
    await a.click(".pipe a.p-novi");
    await a.waitForURL(/s=novi/);
    const novi = await a.$$eval("#rows tr", els => els.length);
    must(novi === 2, `novi: ${novi}`);
    await a.click(".clear");
    await a.waitForFunction(() => document.querySelectorAll("#rows tr").length === 7);
    await a.fill("#q", "kamen");
    const q = await a.$$eval("#rows tr", els => els.length);
    must(q === 1, `pretraga: ${q}`);
    await a.click("#rows .row-link");
    await a.waitForSelector(".d-head h2");
    return `${all} upita`;
  });

  await check("Admin team@", "upiti: kanal WA/mail, zadnji kontakt, kupac samo s mailom", async () => {
    await a.goto(`${B}/china/?v=upiti&preview=admin`);
    await a.waitForSelector("#rows tr");
    must(/team@/.test(await a.textContent(".head .sub")), "opis bez team@");
    const ivana = a.locator("#rows tr", { hasText: "Ivana Primjer" });
    must(await ivana.locator(".ch-wa").count() === 1 && await ivana.locator(".ch-mail").count() === 1, "Ivana: nema obje ikone");
    must(await ivana.locator(".lw").count() === 1, "nema ko je zadnji pisao");
    const petra = a.locator("#rows tr", { hasText: "Petra Uzorak" });
    must(await petra.locator(".ch-mail").count() === 1 && await petra.locator(".ch-wa").count() === 0, "Petra: kanal");
    must(/kupac|mi/.test(await petra.locator(".lw").textContent()), "Petra: zadnji");
    await a.fill("#q", "petra@example.org");
    must(await a.$$eval("#rows tr", els => els.length) === 1, "pretraga po emailu");
    await a.fill("#q", "");
    await petra.locator(".row-link").click();
    await a.waitForURL(/id=mail%3Apetra/);
    await a.waitForSelector(".d-head h2");
    const txt = await a.textContent("#dossier");
    must(/Petra Uzorak/.test(txt) && /staklene vaze/.test(txt) && /Otvori u Gmailu/.test(txt), "mail dosje");
    must(await a.locator("#dossier .b.mail").count() === 2, "2 maila u vremenskoj liniji");
    must(await a.isHidden(".queue"), "lista case filea vidljiva uz mail dosje");
  });

  await check("Admin team@", "WA dosje: mailovi u istoj vremenskoj liniji", async () => {
    await a.goto(`${B}/china/?id=demo-1&preview=admin`);
    await a.waitForSelector(".d-head h2");
    must(/WhatsApp i team@/.test(await a.textContent("#s2")), "naslov 02");
    must(await a.locator(".mail-strip li").count() === 2, "traka s mailovima");
    await a.click("details.chat summary");
    const order = await a.$$eval("details.chat ol > li", els => els.map(e => e.classList.contains("mail") ? "M" : "W").join(""));
    must(order.length === 9 && (order.match(/M/g) || []).length === 2, `redoslijed ${order}`);
    must(order.indexOf("M") > 0 && order.lastIndexOf("M") < order.length - 1, `mailovi nisu između poruka: ${order}`);
    return order;
  });

  await check("Admin Dobavljači", "jedan imenik: filter po izvoru, robi, provjeri, pretraga", async () => {
    await a.goto(`${B}/china/?v=dobavljaci&preview=admin`);
    await a.waitForSelector(".sup-item");
    must(/^Dobavljači$/.test((await a.textContent("h1")).trim()), "naslov");
    const all = await a.locator(".sup-item").count();
    const pick = async (src, n) => {
      await a.click(`#src-filter [data-src="${src}"]`);
      await a.waitForFunction(k => document.querySelectorAll(".sup-item").length === k, n);
    };
    await pick("alibaba", 1);
    must(/Lumen Demo Factory/.test(await a.textContent("#sup-rows")), "Alibaba filter");
    await pick("yiwugo", 2); // Yiwugo radnja + dobavljač s Yiwugo ponudom
    await pick("1688", 2);   // 1688 link + 1688 ponuda (agent-ponude)
    await pick("", all);
    await a.selectOption("#sver", "da");
    await a.waitForFunction(() => document.querySelectorAll(".sup-item").length === 1);
    must(/Yiwu Primjer Hardware/.test(await a.textContent("#sup-rows")), "provjereni");
    await a.selectOption("#sver", "");
    await a.selectOption("#scat", "Nakit");
    await a.waitForFunction(() => document.querySelectorAll(".sup-item").length === 1);
    await a.selectOption("#scat", "");
    await a.fill("#sq", "lumen-demo.made-in-china");
    await a.waitForFunction(() => document.querySelectorAll(".sup-item").length === 1);
    await a.fill("#sq", "");
    await a.waitForFunction(k => document.querySelectorAll(".sup-item").length === k, all);
    return `${all} dobavljača`;
  });
  await check("Admin Dobavljači", "izvori, zadnje ponude i predmeti; 1688 radnja bez duplog unosa", async () => {
    await a.click('.sup-item:has-text("Yiwu Primjer Hardware")');
    await a.waitForSelector("#sup-form");
    const head = await a.textContent(".sup-head");
    must(/Yiwu tržnica/.test(head) && /1688\.com/.test(head) && /WeChat/.test(head) && /Provjeren/.test(head), `izvori: ${head}`);
    must(/POTVRĐENO/.test(await a.textContent(".sq-table")), "zadnja ponuda bez POTVRĐENO");
    must(await a.locator(".sup-cases a").count() >= 1, "nema predmeta");
    // add an Alibaba shop to an existing supplier (no new row)
    const before = await a.locator(".sup-item").count();
    await a.click("#lk-add");
    const row = a.locator("#lks .lk").last();
    await row.locator('[name="lk_kind"]').selectOption("alibaba");
    await row.locator('[name="lk_url"]').fill("javascript:alert(1)");
    await a.click("#sup-form button[type=submit]");
    await a.waitForSelector("#toast.on");
    must(/https/.test(await a.textContent("#toast")), "loš link nije odbijen");
    await row.locator('[name="lk_url"]').fill("https://primjer-hardware.en.alibaba.example");
    await row.locator('[name="lk_years"]').fill("4");
    await a.click("#sup-form button[type=submit]");
    await a.waitForFunction(() => /Alibaba/.test(document.querySelector(".sup-head")?.textContent || ""));
    must(await a.locator(".sup-item").count() === before, "dupli dobavljač");
    must(/links/.test(await a.textContent(".log")) || (await a.locator(".log li").count()) > 0, "dnevnik");
    // a new supplier with the same 1688 shop → duplicate warning (e2e accepts dialogs, so it is checked via a fresh dialog listener)
    await a.click("#sup-new");
    await a.waitForSelector("#sup-form");
    await a.fill('#sup-form [name="name_en"]', "E2E Dupli");
    await a.click("#lk-add");
    await a.locator('#lks .lk [name="lk_url"]').fill("https://shop-primjer.1688.com/");
    let warned = "";
    a.once("dialog", d => { warned = d.message(); });
    await a.click("#sup-form button[type=submit]");
    await a.waitForFunction(() => /E2E Dupli/.test(document.querySelector("#sup-form h2")?.textContent || ""));
    must(/Yiwu Primjer Hardware/.test(warned) && /isti link/.test(warned), `upozorenje: ${warned}`);
  });

  await check("Admin Emailovi", "tri sandučeta, filter, pretraga, veze na kupca i dobavljača", async () => {
    await a.goto(`${B}/china/?v=emailovi&preview=admin`);
    await a.waitForSelector(".mail-row");
    must(await a.getAttribute('.tabs a[data-tab="emailovi"]', "aria-current") === "true", "tab nije označen");
    const all = await a.locator(".mail-row").count();
    must(all === 9, `svih mailova: ${all}`);
    must(/Sve\s*9/.test(await a.textContent("#boxes")), "brojač Sve");
    must(await a.locator(".day-h", { hasText: "Danas" }).count() === 1, "nema grupe Danas");
    for (const [box, n] of [["sourcing", 3], ["tadija", 2], ["team", 4]]) {
      await a.click(`#boxes a[data-box="${box}"]`);
      await a.waitForURL(new RegExp(`m=${box}`));
      await a.waitForFunction(k => document.querySelectorAll(".mail-row").length === k, n);
      must(await a.locator(`.mail-row .m-box:not(.mb-${box})`).count() === 0, `drugi sandučić u ${box}`);
    }
    await a.click('#boxes a[data-box=""]');
    await a.waitForFunction(() => document.querySelectorAll(".mail-row").length === 9);
    await a.fill("#mq", "ningbo");
    await a.waitForFunction(() => document.querySelectorAll(".mail-row").length === 2);
    await a.fill("#mq", "nema-takvog");
    await a.waitForSelector("#mail-list .q-empty");
    await a.fill("#mq", "");
    await a.waitForFunction(() => document.querySelectorAll(".mail-row").length === 9);
    // links: supplier, client dossier, mail-only client; Gmail opens in a new tab
    const sup = a.locator(".mail-row", { hasText: "Re: Inquiry" }).locator(".m-link", { hasText: "Yiwu Primjer Hardware" });
    must(await sup.count() === 1, "nema veze na dobavljača");
    must(await a.locator('.mail-row .m-link.gm[target="_blank"]').count() === 9, "Gmail linkovi");
    await a.locator(".mail-row", { hasText: "Ponuda #DEMO-01" }).first().locator(".m-link", { hasText: "Dosje kupca" }).click();
    await a.waitForURL(/id=demo-1/);
    await a.waitForSelector(".d-head h2");
    await a.goBack();
    await a.waitForSelector(".mail-row");
    await a.locator(".mail-row", { hasText: "Upit: staklene vaze" }).first().locator(".m-link", { hasText: "Upit" }).click();
    await a.waitForURL(/id=mail%3Apetra/);
    await a.goto(`${B}/china/?v=emailovi&preview=admin`);
    await a.waitForSelector(".mail-row");
    await a.locator(".mail-row", { hasText: "Re: Inquiry" }).locator(".m-link", { hasText: "Yiwu Primjer Hardware" }).click();
    await a.waitForURL(/v=dobavljaci&id=demo-sup-1/);
    return `${all} mailova`;
  });

  await check("Admin Emailovi", "samo čitanje: nema dugmeta za slanje ni brisanje", async () => {
    await a.goto(`${B}/china/?v=emailovi&preview=admin`);
    await a.waitForSelector(".mail-row");
    const txt = await a.textContent("#mail-list");
    must(!/Odgovori|Pošalji|Obriši|Arhiviraj/.test(txt), "ima akciju slanja/brisanja");
    must(await a.locator("#mail-list form, #mail-list button:not(#older)").count() === 0, "ima formu ili dugme");
  });

  // ---------- others: never see it ----------
  for (const [role, label] of [["direktor", "Direktor"], ["apps", "Operater"], ["noapps", "Kolega bez aplikacija"]]) {
    const p = await page(role, { company: "china" });
    await check(label, "nema TADEX CHINA na početnoj (ni sa spremljenim izborom)", async () => {
      await p.goto(`${B}/?preview=${role}`);
      await p.waitForSelector("#company-switch:not([hidden]), #apps-grid");
      await p.waitForTimeout(300);
      const html = await p.content();
      must(!/TADEX CHINA|cs-china|data-pick="china"/.test(html), "TADEX CHINA vidljiv");
      const cur = await p.evaluate(() => document.body.dataset.company);
      must(cur !== "china", `strana: ${cur}`);
    });
    await check(label, "/china/ i Dobavljači = Nemaš pristup, bez podataka", async () => {
      await p.goto(`${B}/china/?v=dobavljaci&preview=${role}`);
      await p.waitForSelector(".noaccess");
      must(!/Yiwu Primjer|6222/.test(await p.textContent("main")), "vidi dobavljače");
      await p.goto(`${B}/china/?preview=${role}`);
      await p.waitForSelector(".noaccess");
      const txt = await p.textContent("main");
      must(/Nemaš pristup/.test(txt) && !/Ivana|Jonas|Case file/.test(txt), "vidi podatke");
      must(await p.isHidden(".tabs"), "tabovi vidljivi");
      await p.goto(`${B}/china/?id=mail:petra@example.org&preview=${role}`);
      await p.waitForSelector(".noaccess");
      must(!/Petra|vaze/.test(await p.textContent("main")), "vidi mail kupca");
      await p.goto(`${B}/china/?v=emailovi&preview=${role}`);
      await p.waitForSelector(".noaccess");
      must(!/Demo Freight|Lumen|sourcing@|Ningbo/.test(await p.textContent("main")), "vidi Emailove");
    });
  }

  // ---------- mobile ----------
  const m = await page("admin", { mobile: true });
  for (const url of ["/china/", "/china/?id=demo-1", "/china/?id=demo-3&s=reakcija", "/china/?s=rucni&id=r:demo-rucni-1", "/china/?v=upiti&s=reakcija", "/china/?v=upiti", "/china/?v=dobavljaci", "/china/?v=dobavljaci&id=demo-sup-2", "/china/?id=mail:petra@example.org", "/china/?v=emailovi", "/china/?v=emailovi&m=sourcing", "/"]) {
    await check("Mobitel 375", `bez širenja: ${url}`, async () => {
      await m.goto(`${B}${url}${url.includes("?") ? "&" : "?"}preview=admin`);
      await m.waitForTimeout(500);
      const w = await m.evaluate(() => document.documentElement.scrollWidth);
      must(w <= 376, `širina ${w}px`);
    });
  }

  // ---------- server guard ----------
  await check("Server", "hub-china-read bez prijave → 403", async () => {
    try {
      const r = await fetch("https://cidbkyevvuqnxjzewevo.supabase.co/functions/v1/hub-china-read?view=leads", { signal: AbortSignal.timeout(15000) });
      must(r.status === 403, `status ${r.status}`);
      const r2 = await fetch("https://cidbkyevvuqnxjzewevo.supabase.co/functions/v1/hub-china-read?view=leads", { headers: { Authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.x" }, signal: AbortSignal.timeout(15000) });
      must(r2.status === 403, `lažni token: ${r2.status}`);
      const w = await fetch("https://cidbkyevvuqnxjzewevo.supabase.co/functions/v1/hub-china-write", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resolve", id: "00000000-0000-0000-0000-000000000000" }), signal: AbortSignal.timeout(15000) });
      must(w.status === 403, `hub-china-write: ${w.status}`);
      return "403 / 403 / write 403";
    } catch (e) {
      if (/fetch failed|timeout|ENOTFOUND/i.test(String(e && e.message))) { record("Server", "hub-china-read (mreža)", "WARN", "nema mreže, preskočeno"); return "preskočeno"; }
      throw e;
    }
  });

  await check("Stranica", "bez JS grešaka", () => must(!errors.length, errors.join(" | ")));
  await browser.close();
  server.close();

  const fails = results.filter(r => r.status === "FAIL");
  const md = [`# TADEX CHINA e2e · ${new Date().toISOString()}`, "", `PASS ${results.filter(r => r.status === "PASS").length} · FAIL ${fails.length} · WARN ${results.filter(r => r.status === "WARN").length}`, "",
    "| | Područje | Provjera | Detalj |", "|---|---|---|---|", ...results.map(r => `| ${r.status} | ${r.area} | ${r.name} | ${r.detail.replace(/\|/g, "/")} |`)].join("\n");
  fs.mkdirSync(path.join(ROOT, "e2e-report"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "e2e-report", "china-latest.md"), md);
  console.log(`\n${fails.length ? "FAIL" : "OK"}: ${results.length} provjera, ${fails.length} palo. Izvještaj: e2e-report/china-latest.md`);
  process.exit(fails.length ? 1 : 0);
}
main().catch(e => { console.error(e); server.close(); process.exit(1); });
