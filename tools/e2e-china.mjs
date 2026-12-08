#!/usr/bin/env node
/**
 * TADEX CHINA e2e (npm run e2e in the hub folder). Local copy only, demo data only: no real client is ever touched.
 *  - Serves the hub with an empty config (preview mode, invented sample data) on 127.0.0.1.
 *  - Admin: picker + switch show TADEX CHINA, case file works (item, note, status, dnevnik), Upiti filters and search.
 *  - Direktor, operator, colleague without apps: no TADEX CHINA anywhere, /china/ says "Nemaš pristup" and loads no data.
 *  - Mobile 375 px: no sideways scrolling.
 *  - Server: hub-china-read refuses a request without a Hub admin token (403).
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
    await a.goto(`${B}/china/?preview=admin`);
    await a.waitForSelector(".q-item");
    const n = await a.$$eval(".q-item", els => els.length);
    must(n === 2, `spremnih: ${n}`);
    await a.waitForSelector(".d-head h2");
    const secs = await a.$$eval(".d-sec h3", els => els.map(e => e.textContent));
    must(secs.length === 8, `sekcija: ${secs.length}`);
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
  await check("Admin", "upiti: lijevak, filter, pretraga", async () => {
    await a.goto(`${B}/china/?v=upiti&preview=admin`);
    await a.waitForSelector("#rows tr");
    const all = await a.$$eval("#rows tr", els => els.length);
    must(all === 5, `redova: ${all}`);
    await a.click(".pipe a.p-novi");
    await a.waitForURL(/s=novi/);
    const novi = await a.$$eval("#rows tr", els => els.length);
    must(novi === 1, `novi: ${novi}`);
    await a.click(".clear");
    await a.waitForFunction(() => document.querySelectorAll("#rows tr").length === 5);
    await a.fill("#q", "kamen");
    const q = await a.$$eval("#rows tr", els => els.length);
    must(q === 1, `pretraga: ${q}`);
    await a.click("#rows .row-link");
    await a.waitForSelector(".d-head h2");
    return `${all} upita`;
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
    await check(label, "/china/ = Nemaš pristup, bez podataka", async () => {
      await p.goto(`${B}/china/?preview=${role}`);
      await p.waitForSelector(".noaccess");
      const txt = await p.textContent("main");
      must(/Nemaš pristup/.test(txt) && !/Ivana|Jonas|Case file/.test(txt), "vidi podatke");
      must(await p.isHidden(".tabs"), "tabovi vidljivi");
    });
  }

  // ---------- mobile ----------
  const m = await page("admin", { mobile: true });
  for (const url of ["/china/", "/china/?id=demo-1", "/china/?v=upiti", "/"]) {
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
      return "403 / 403";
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
