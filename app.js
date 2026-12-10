// TADEX Hub UI. Renders the signed-out form, the apps grid and the admin panel.
import * as auth from "./auth.js";
import * as i18n from "./i18n.js";
import { setupUpdates } from "./updates.js";
import { renderBiz } from "./home-biz.js";
const { t } = i18n;

// Off on tadexhub.com (Coming soon) until a later China-only unlock. Other hosts keep the live tile.
const QUOTES_ENABLED = !/(^|\.)tadexhub\.com$/.test(location.hostname);
const APPS = [
  { id: "calculator", title: "Kalkulator", label: "Otvori", href: "/kalkulator/",
    icon: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><rect x="8" y="5.5" width="8" height="3.5" rx="1"/><path d="M8.5 13h.01M12 13h.01M15.5 13h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01"/>' },
  // Hidden from the home grid (Tadija, 4. 12. 2026): Kalkulator has its own "Povijest" button. Access/Admin unchanged.
  { id: "app2", title: "Povijest kalkulacija", label: "Otvori", href: "/kalkulator/historija", hideTile: true,
    icon: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v4.5h4.5"/><path d="M12 7.5V12l3 2"/>' },
  { id: "crm", title: "CRM", label: "Otvori", href: "/kalkulator/crm",
    icon: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15.5 5.3a3 3 0 0 1 0 5.4M17.5 14.8c1.7.6 2.7 2.2 3 4.7"/>' },
  // Email kontakti: every approved hub member. Not an Admin checkbox, and not the Ponude/China gate.
  // TADEX side opens the Tadex baza; the Strong baza has its own tile on the STRONG side.
  { id: "email-kontakti", title: "Email kontakti", label: "Otvori", href: "/email-kontakti/?baza=tadex", everyone: true,
    icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M4 7l8 6 8-6"/>' },
  // Kalendar praznika i rokova (BiH, HR, Kina, svijet, vjerski): every signed-in member. Data in praznici/data.js.
  { id: "praznici", title: "Kalendar", label: "Otvori", href: "/praznici/", everyone: true,
    icon: '<rect x="3" y="4.5" width="18" height="17" rx="2"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01"/>' },
  // Prodajne skripte (TADEX China EN/BS + STRONG): every signed-in member. Text in skripte/data.js.
  { id: "skripte", title: "Prodajne skripte", label: "Otvori", href: "/skripte/?s=tadex", everyone: true,
    icon: '<path d="M4 5h11a3 3 0 0 1 3 3v11H7a3 3 0 0 1-3-3z"/><path d="M8 9h6M8 12.5h6M8 16h3.5"/><path d="M18 8h1.5A1.5 1.5 0 0 1 21 9.5V15l-3 3"/>' },
  // Dokumenti (Uvoz iz Kine: Supplier Information Request, vodič za male biznise): every signed-in member.
  // Files in the private bucket "hub-dokumenti" (supabase/hub-dokumenti.sql); list in dokumenti/data.js.
  { id: "dokumenti", title: "Dokumenti · Uvoz iz Kine", label: "Otvori", href: "/dokumenti/", everyone: true,
    icon: '<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/><path d="M12 11v5M9.5 13.5L12 16l2.5-2.5"/>' },
  // Video vodič: one video through the whole hub, for every signed-in member.
  // Hidden from the home grid (4. 12. 2026): the team has watched it. /vodic/ stays, linked in the footer.
  { id: "vodic", title: "Video vodič", label: "Otvori", href: "/vodic/", everyone: true, hideTile: true,
    icon: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10 9.5v5l4.5-2.5z"/>' },
  // app3 = Ponude · 报价单 · Quotations. On tadexhub.com the tile stays Coming soon; the /kalkulator/ponude app is unchanged.
  QUOTES_ENABLED
    ? { id: "app3", title: "Ponude · 报价单 · Quotations", label: "Otvori", href: "/kalkulator/ponude",
        icon: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M10 12h5M10 15.5h5M10 8.5h2"/>' }
    : { id: "app3", title: "Uskoro", label: "Mjesto za novu aplikaciju", href: "#", placeholder: true, public: true, hideTile: true,
        icon: '<path d="M12 5v14M5 12h14"/>' },
  // Logistics (Pošiljke / Ture / Flota): open to every signed-in team member, one "Logistika" tile.
  { id: "posiljke", title: "Pošiljke", label: "Otvori", href: "/kalkulator/posiljke", everyone: true,
    icon: '<path d="M3 7h18v10H3z"/><path d="M3 11h18"/><path d="M7 7V5h4v2"/>' },
  { id: "ture", title: "Ture", label: "Otvori", href: "/kalkulator/ture", everyone: true,
    icon: '<circle cx="7" cy="17" r="2.5"/><circle cx="17" cy="17" r="2.5"/><path d="M3 13V8h9l4 5h3v5h-2"/><path d="M3 13h10"/>' },
  { id: "flota", title: "Flota · Vozni park", label: "Otvori", href: "/kalkulator/flota", everyone: true,
    icon: '<rect x="3" y="10" width="18" height="7" rx="1.5"/><path d="M6 10V7h7l3 3"/><circle cx="7.5" cy="17" r="1.8"/><circle cx="16.5" cy="17" r="1.8"/>' },  // Sajmovi: admin only (Tadija's trade-fair overview). Server also refuses non-admins.
  { id: "sajmovi", title: "Sajmovi", label: "Otvori", href: "/kalkulator/sajmovi", adminOnly: true,
    icon: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/><path d="M8 14h3M8 17h6"/>' },
];
// ---------- Companies: TADEX, STRONG and RUYI sides of the hub ----------
// profiles.companies = any of "tadex" | "strong" | "ruyi". Admins see all.
// Until supabase/companies.sql runs, the column is missing: admins see all, everyone else Tadex.
// Everyone sees every side in the switch; a side you have no access to shows its tiles greyed with a lock.
// The calculator/CRM/logistics servers check the company too, so a link alone never opens another side.
// TADEX CHINA (adminOnly): Tadija's sales desk (WhatsApp +1 leads, case file, Yiwu suppliers). Only is_admin sees it:
// non-admins don't even get the button, and the data itself is guarded server-side (RLS is_admin + hub-china-read).
const COMPANIES = [{ id: "tadex", label: "TADEX" }, { id: "strong", label: "STRONG" }, { id: "ruyi", label: "RUYI" },
  { id: "china", label: "TADEX CHINA", adminOnly: true }];
const COMPANY_IDS = COMPANIES.map(c => c.id);
const TEAM_COMPANY_IDS = COMPANIES.filter(c => !c.adminOnly).map(c => c.id);
function companiesOf(p) {
  if (!p) return ["tadex"];
  if (p.is_admin) return [...COMPANY_IDS];
  const c = Array.isArray(p.companies) ? p.companies.filter(x => TEAM_COMPANY_IDS.includes(x)) : [];
  return c.length ? [...new Set(c)] : ["tadex"];
}
/** Sides shown in the switch and the picker: team sides for everyone, admin-only sides only for admins. */
const visibleCompanies = p => COMPANIES.filter(c => !c.adminOnly || (p && p.is_admin));
const COMPANY_KEY = "hub-company";
function currentCompany() {
  const mine = companiesOf(session && session.profile);
  let saved = null;
  try { saved = localStorage.getItem(COMPANY_KEY); } catch {}
  const ids = visibleCompanies(session && session.profile).map(c => c.id);
  return ids.includes(saved) ? saved : mine[0];
}
function setCompany(id) {
  try { localStorage.setItem(COMPANY_KEY, id); } catch {}
  renderApps();
}
/** Hero line follows the side: "tim TADEX" / "tim STRONG" / "tim RUYI". */
function applyCompanyHero(id) {
  const h = document.querySelector('[data-i18n="h1.b"]');
  const label = (COMPANIES.find(c => c.id === id) || COMPANIES[0]).label;
  if (h) h.textContent = t("h1.b").replace(/TADEX/g, label);
}
const LOCK_SVG = '<svg class="lock-ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
// Strong apps: in preparation. Tiles show "U pripremi" and do not open until each app is finished.
const STRONG_APPS = [
  { id: "s-katalog", title: "Katalog i cijene", note: "Modeli, konfiguracije, cijene i stanje po modelu", href: "/kalkulator/strong/katalog",
    icon: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/><path d="M6.5 8h2.5M6.5 11h2.5M15.5 8h2M15.5 11h2"/>' },
  // PDF katalog 2026/2027 (s cijenama i bez): private bucket hub-dokumenti, folder strong/ (dokumenti/data.js).
  { id: "s-pdf-katalog", title: "PDF katalog", note: "Katalog 2026/2027 s cijenama i bez, za slanje kupcu", href: "/dokumenti/?s=strong",
    icon: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M9.5 13h5M9.5 16.5h5"/>' },
  { id: "s-crm", title: "Kupci · CRM", note: "Upiti, ponude, kapare, isporuke", href: "/kalkulator/strong/crm",
    icon: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15.5 5.3a3 3 0 0 1 0 5.4M17.5 14.8c1.7.6 2.7 2.2 3 4.7"/>' },
  // "Predračun" tile removed 4. 12. 2026: it opened the same CRM as "Kupci · CRM" (predračun is made there).
  { id: "s-garancija", title: "Garancija i servis", note: "Serijski broj, kupac, servisni nalozi", href: "/kalkulator/strong/garancija",
    icon: '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>' },
  { id: "s-skladiste", title: "Skladište", note: "Stanje po modelu, roba u dolasku", href: "/kalkulator/strong/zalihe",
    icon: '<path d="M3 9l9-5 9 5v11H3z"/><path d="M8 20v-6h8v6"/><path d="M8 17h8"/>' },
  { id: "s-skripte", title: "Prodajna skripta", note: "Razgovor s kupcem, rate, gotovina, prigovori", href: "/skripte/?s=strong",
    icon: '<path d="M4 5h11a3 3 0 0 1 3 3v11H7a3 3 0 0 1-3-3z"/><path d="M8 9h6M8 12.5h6M8 16h3.5"/><path d="M18 8h1.5A1.5 1.5 0 0 1 21 9.5V15l-3 3"/>' },
  { id: "s-email", title: "Email kontakti", note: "Strong baza · kupci mehanizacije, poslani mailovi", href: "/email-kontakti/?baza=strong",
    icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M4 7l8 6 8-6"/>' },
  { id: "s-praznici", title: "Kalendar", note: "Praznici BiH, Kine i svijeta, rokovi za narudžbe", href: "/praznici/",
    icon: '<rect x="3" y="4.5" width="18" height="17" rx="2"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01"/>' },
  // Hidden until the app is ready (4. 12. 2026).
  { id: "s-posiljke", title: "Pošiljke", note: "Kontejneri iz Kine i dokumenti", hideTile: true,
    icon: '<path d="M3 7h18v10H3z"/><path d="M3 11h18"/><path d="M7 7V5h4v2"/>' },
];
// RUYI (decor & small furniture shop) is one app of its own: a single tile that opens the whole RUYI app
// (products from the supplier invoice, photo processing and approval; later Instagram plan, stock & sales).
const RUYI_APPS = [
  { id: "ruyi", title: "RUYI Artikli", note: "Artikli, faktura dobavljača i slike", href: "/ruyi/",
    icon: '<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>' },
];

// TADEX CHINA: admin only. F1 = case file + upiti; the rest comes in later phases.
const CHINA_APPS = [
  { id: "cn-case", title: "Case file", note: "Klijenti spremni za uplatu: sve na jednom mjestu", href: "/china/",
    icon: '<path d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M9 13h6"/>' },
  { id: "cn-upiti", title: "Upiti", note: "Svi leadovi s WhatsAppa +1 i njihov status", href: "/china/?v=upiti",
    icon: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>' },
  { id: "cn-dobavljaci", title: "Dobavljači", note: "Tržnica, 1688, Alibaba, Yiwugo, WeChat – sve na jednom mjestu", href: "/china/?v=dobavljaci",
    icon: '<path d="M3 10l9-6 9 6v10H3z"/><path d="M9 20v-6h6v6"/>' },
  { id: "cn-exw", title: "EXW ponude i kalkulacija", note: "Po artiklu u case fileu: nabavna, +10 %, kontrola kvalitete", href: "/china/",
    icon: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M10 12h5M10 16h5"/>' },
  { id: "cn-uplate", title: "Uplate", note: "Kupci nama, mi dobavljačima, s potvrdom",
    icon: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h3"/>' },
  { id: "cn-email", title: "Emailovi", note: "tadija@ · team@ · sourcing@, samo čitanje", href: "/china/?v=emailovi",
    icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>' },
];
const SIDE_APPS = { strong: () => STRONG_APPS, ruyi: () => RUYI_APPS, china: () => CHINA_APPS };

const ADMIN_APPS = [{ id: "calculator", label: "Calculator" }, { id: "app2", label: "Povijest kalkulacija" }, { id: "crm", label: "CRM", noPerms: true },
  ...(QUOTES_ENABLED ? [{ id: "app3", label: "Ponude · Quotations", noPerms: true }] : [])];
// One role model for every hub app: Admin / Direktor / Operator (Operator default). Enforced server-side by each app.
// Calculator: Admin = full + company settings + Operator policy + export; Direktor = full view, edits articles and
//   per-line duty, sees the team (read-only); Operator = company Operator defaults + per-person overrides.
// Povijest kalkulacija (app2): Admin and Direktor see everyone's calculations; Operator only their own
//   (unless the per-person "Sees all calculations" permission is allowed).
// CRM: Operator owns and sees only their own clients; Direktor sees all, assigns/reassigns clients and
//   approves final invoices; Admin = full (also deletes clients).
const ROLE_CHOICES = [["admin", "Admin"], ["direktor", "Direktor"], ["operator", "Operator"]];
const APP_ROLES = { calculator: ROLE_CHOICES, app2: ROLE_CHOICES, crm: ROLE_CHOICES, app3: ROLE_CHOICES, posiljke: ROLE_CHOICES, ture: ROLE_CHOICES, flota: ROLE_CHOICES };
const DEFAULT_ROLE = "operator";
// Teams: each Operator belongs to at most ONE Direktor (profiles.direktor_id). A Direktor's default view in
// Povijest kalkulacija and the CRM is their team (+ own); they can switch to "Svi". Admin sees everything.
const isDirektor = u => Object.values(u.app_roles || {}).includes("direktor");
const defaultRole = () => DEFAULT_ROLE;

// Calculator permission toggles (same keys as the calculator's company policy). Labels/defaults are
// loaded from /kalkulator/api/hub-policy when available; this list is the fallback.
const CALC_PERMS_FALLBACK = {
  // Mirrors calculator DEFAULT_POLICY, except EUR/USD kurs: editRates and seeRates are open for
  // every approved member (the live hub-policy response may still say false until kalkulator ships).
  operatorDefaults: {
    editArticles: true, editLineDuty: false, editRates: true, editFreight: false, editDefaultDuty: false, editMargin: false, editVat: false,
    seePrices: true, seeRates: true, seeFreight: false, seeDuty: true, seeMargin: false, seeVat: false,
    seeCost: false, seeVpc: true, seeMpc: true, seePdv: false, seeFormula: false,
  },
  edit: [["editArticles","Artikli"],["editLineDuty","Carina po artiklu"],["editRates","Kursevi"],["editFreight","Prijevoz"],
         ["editDefaultDuty","Podrazumijevana carina"],["editMargin","Marža"],["editVat","PDV stopa"]].map(([key,label]) => ({ key, label })),
  see: [["seePrices","Nabavne cijene"],["seeRates","Kursevi"],["seeFreight","Prijevoz"],["seeDuty","Carinske stope"],["seeMargin","Marža"],
        ["seeVat","PDV stopa"],["seeCost","Trošak uvoza"],["seeVpc","VPC"],["seeMpc","MPC"],
        ["seePdv","Tabla PDV-a"],["seeFormula","Objašnjenje računice"]].map(([key,label]) => ({ key, label })),
};
let calcPerms = null;
async function loadCalcPerms() {
  if (calcPerms) return calcPerms;
  try {
    const token = await auth.accessToken();
    if (!token) throw new Error("no token");
    const r = await fetch("/kalkulator/api/hub-policy", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    if (!r.ok) throw new Error("status " + r.status);
    calcPerms = await r.json();
  } catch { calcPerms = CALC_PERMS_FALLBACK; }
  return calcPerms;
}

// Fallback copy of the calculator's DIREKTOR_POLICY (src/lib/access.ts) if hub-policy is unreachable.
const DIREKTOR_FALLBACK = { editArticles: true, editLineDuty: true, editRates: true, editFreight: false, editDefaultDuty: false, editMargin: true, editVat: false,
  seePrices: true, seeRates: true, seeFreight: true, seeDuty: true, seeMargin: true, seeVat: true, seeCost: true, seeVpc: true, seeMpc: true, seePdv: true, seeFormula: true };
const HISTORY_PERMS = { operatorDefaults: { seeAll: false }, edit: [], see: [{ key: "seeAll", label: "Sees all calculations (all operators)" }] };
const permsFor = app => app === "app2" ? Promise.resolve(HISTORY_PERMS) : loadCalcPerms();

function permsEditor(u, perms, app = "calculator") {
  const over = ((u.app_perms || {})[app]) || {};
  const role = ((u.app_roles || {})[app]) || DEFAULT_ROLE;
  // Admin always has everything (locked). Direktor and Operator: role defaults + per-person Allow / Deny.
  const isAdmin = role === "admin";
  const defs = isAdmin ? null
    : role === "direktor" ? (app === "app2" ? { seeAll: true } : (perms.direktorPolicy || DIREKTOR_FALLBACK))
    : perms.operatorDefaults;
  const row = (o) => {
    if (app === "calculator" && (o.key === "editRates" || o.key === "seeRates")) {
      return `<label class="perm"><span>${esc(o.label)}</span>
      <select data-fixed="yes" disabled><option selected>Allow (svi odobreni)</option></select></label>`;
    }
    if (isAdmin) {
      return `<label class="perm"><span>${esc(o.label)}</span>
      <select data-perm="${esc(o.key)}" data-fixed="yes" disabled><option selected>Admin (✓ yes)</option></select></label>`;
    }
    const d = defs ? (defs[o.key] ? "yes" : "no") : null;
    const v = o.key in over ? (over[o.key] ? "allow" : "deny") : "default";
    return `<label class="perm"><span>${esc(o.label)}</span>
      <select data-perm="${esc(o.key)}" ${isAdmin ? "disabled" : ""}>
        <option value="default" ${v === "default" ? "selected" : ""}>Default${d ? (d === "yes" ? " (✓ yes)" : " (✕ no)") : ""}</option>
        <option value="allow" ${v === "allow" ? "selected" : ""}>Allow</option>
        <option value="deny" ${v === "deny" ? "selected" : ""}>Deny</option>
      </select></label>`;
  };
  if (app === "app2") {
    return `<div class="perms"><h4>Povijest kalkulacija</h4>
      <p class="muted small">${isAdmin ? "Admin sees everyone's calculations." :
        role === "direktor" ? "Direktor sees their team by default and can switch to everyone (Svi). Deny to limit this person to their team." :
        "Operator sees only their own calculations by default. Allow to let this person see all operators' calculations."}</p>
      <div class="perm-cols"><div>${perms.see.map(row).join("")}</div></div></div>`;
  }
  return `<div class="perms"><h4>Calculator</h4>
    <p class="muted small">${role === "admin" ? "Calculator Admin always has full access (locked)." :
      role === "direktor" ? "Direktor defaults: sees everything (incl. exchange rates and margin) and edits articles, per-line duties, and EUR/USD rates. Freight, default duty, margin and VAT stay on the role default until you choose Allow or Deny. Kursevi (EUR/USD) are open for every approved member." :
      "Inherits the Operator defaults set in the calculator (Admin panel). Choose Allow / Deny to override for this person only. Kursevi (EUR/USD) are open for every approved member. Trošak uvoza is off by default for Operators — set Allow to unlock it."}</p>
    <div class="perm-cols"><div><h4>Can edit</h4>${perms.edit.map(row).join("")}</div>
    <div><h4>Can see</h4>${perms.see.map(row).join("")}</div></div></div>`;
}

// ?next=/kalkulator/... : where to go after sign-in (same-origin app paths only).
const NEXT = (() => {
  const raw = new URLSearchParams(location.search).get("next") || "";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return null;
  const path = raw.split(/[?#]/)[0];
  const app = APPS.filter(a => !a.placeholder && (path === a.href.replace(/\/$/, "") || path.startsWith(a.href.endsWith("/") ? a.href : a.href + "/") || path === a.href))
    .sort((x, y) => y.href.length - x.href.length)[0];
  return app ? { path: raw, app: app.id } : null;
})();

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = iso => iso ? new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";

let session = null;
let mode = "signin"; // or "request"

function setStatus(text, kind = "info") {
  const el = $("#status");
  el.textContent = text || "";
  el.className = "status" + (text ? " show " + kind : "");
}

function setState(state) {
  document.body.dataset.state = state; // out | apps | admin
  // The language this person chose on this device; with no choice yet, the browser language
  // (bs / hr / sr), else English signed out and Bosnian signed in.
  i18n.setLang(state === "out" ? i18n.signedOutLang() : i18n.savedLang());
  $("#sub").textContent = t(state === "out" ? "sub.out" : "sub.in");
}

// ---------- Signed-out form ----------
function setMode(m) {
  mode = m;
  const req = m === "request", reset = m === "reset";
  $("#form-title").textContent = t(req ? "form.request" : reset ? "form.reset" : "form.signin");
  $("#submit-label").textContent = t(req ? "submit.request" : reset ? "submit.reset" : "submit.signin");
  $("#toggle").textContent = t(req || reset ? "toggle.back" : "form.request");
  $("#toggle-lead").textContent = t(req ? "lead.request" : reset ? "lead.reset" : "lead.signin");
  $("#password").autocomplete = req ? "new-password" : "current-password";
  $("#password").minLength = req ? 8 : 0;
  $("#password").required = !reset;
  $("#password-field").hidden = reset;
  $("#forgot-row").hidden = m !== "signin";
  $("#reset-hint").hidden = !reset;
  $("#name-field").hidden = !req;
  $("#full-name").required = req;
  setStatus("");
}

async function onSubmit(e) {
  e.preventDefault();
  const email = $("#email").value.trim();
  const password = $("#password").value;
  const fullName = $("#full-name").value.trim();
  const btn = $("#submit");
  btn.disabled = true; btn.classList.add("busy");
  try {
    if (mode === "reset") {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setStatus(t("err.email"), "error"); $("#email").focus(); return; }
      await auth.requestPasswordReset(email);
      setStatus(t("ok.reset", { email }), "ok");
    } else if (mode === "request") {
      if (fullName.length < 2) { setStatus(t("err.name"), "error"); $("#full-name").focus(); return; }
      await auth.requestAccess(email, password, fullName);
      $("#form").reset();
      setStatus(t("ok.request"), "ok");
    } else {
      session = await auth.signIn(email, password);
      $("#form").reset();
      renderSignedIn();
    }
  } catch (err) {
    setStatus(err.message || t("err.generic"), err.code === "pending" ? "warn" : "error");
  } finally {
    btn.disabled = false; btn.classList.remove("busy");
  }
}

// ---------- Signed-in ----------
function renderChip() {
  const { user, profile } = session;
  $("#chip-initial").textContent = (profile.full_name || user.email || "?").charAt(0).toUpperCase();
  $("#chip-email").textContent = profile.full_name || user.email;
  $("#chip-email").title = user.email;
  $("#admin-link").hidden = !profile.is_admin;
}

function hasAppAccess(appId, allowed) {
  if (allowed.has(appId)) return true;
  if (APPS.some(a => a.id === appId && a.everyone)) return true;
  // Ponude shares calculator access so the team does not need a separate Admin checkbox to open the live tile.
  if (appId === "app3" && QUOTES_ENABLED && allowed.has("calculator")) return true;
  return false;
}

function renderSwitch() {
  const el = $("#company-switch");
  if (!el) return;
  const mine = companiesOf(session.profile);
  const cur = currentCompany();
  document.body.dataset.company = cur;
  document.body.dataset.companyLocked = mine.includes(cur) ? "0" : "1";
  applyCompanyHero(cur);
  el.hidden = false;
  el.innerHTML = visibleCompanies(session.profile).map(c => {
    const locked = !mine.includes(c.id);
    return `<button type="button" role="tab" class="cs-btn cs-${c.id}${locked ? " locked" : ""}" data-company="${c.id}" aria-selected="${c.id === cur}"${locked ? ' title="Nemaš pristup — javi se adminu"' : ""}>${locked ? LOCK_SVG : ""}${c.label}</button>`;
  }).join("");
  el.querySelectorAll("[data-company]").forEach(b => b.addEventListener("click", () => setCompany(b.dataset.company)));
}

/** Greyed tiles with a lock: the side exists, this person has no access to it. Never links anywhere. */
function lockedTiles(list, cls) {
  return list.map(a => `
    <div class="tile locked ${cls}" aria-disabled="true" title="Nemaš pristup — javi se adminu">
      <span class="tile-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${a.icon}</svg></span>
      <span class="tile-title">${esc(a.titleText || a.title)}</span>
      <span class="tile-label">Nemaš pristup</span>
      <span class="tile-lock">${LOCK_SVG}</span>
    </div>`).join("");
}

function renderSideApps(company) {
  const grid = $("#apps-grid");
  const list = (SIDE_APPS[company] || SIDE_APPS.strong)().filter(a => !a.hideTile);
  // An app with an href is ready and opens; the others stay "U pripremi". No video guide on STRONG/RUYI (Tadija, 30.11.2026).
  grid.innerHTML = list.map(a => a.href ? `
    <a class="tile ${company}" href="${a.href}" title="${esc(a.note)}">
      <span class="tile-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${a.icon}</svg></span>
      <span class="tile-title">${esc(a.title)}</span>
      <span class="tile-label">${esc(a.note)}</span>
    </a>` : `
    <a class="tile placeholder ${company}" href="#" data-placeholder="1" title="${esc(a.note)}">
      <span class="tile-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${a.icon}</svg></span>
      <span class="tile-title">${esc(a.title)}</span>
      <span class="tile-label">${esc(a.note)}</span>
      <span class="tile-badge">U pripremi</span>
    </a>`).join("");
  grid.querySelectorAll("[data-placeholder]").forEach(el => el.addEventListener("click", e => e.preventDefault()));
}

function renderLockedSide(company) {
  const grid = $("#apps-grid");
  const label = (COMPANIES.find(c => c.id === company) || {}).label || company;
  const list = (SIDE_APPS[company] ? SIDE_APPS[company]()
    : APPS.filter(a => !a.public && !a.adminDraft && a.id !== "vodic")).filter(a => !a.hideTile).map(a => ({ ...a, titleText: t("app." + a.id) !== "app." + a.id ? t("app." + a.id) : a.title }));
  grid.innerHTML = `<p class="locked-note">${LOCK_SVG} Nemaš pristup ${esc(label)} aplikacijama. Ako ti trebaju, javi se adminu.</p>` + lockedTiles(list, company);
}

function renderApps() {
  renderSwitch();
  renderVodicNotice();
  const side = currentCompany();
  if (!companiesOf(session.profile).includes(side)) { renderLockedSide(side); return; }
  if (side !== "tadex") { renderSideApps(side); return; }
  const allowed = new Set(session.profile.apps || []);
  const isAdmin = !!session.profile.is_admin;
  const isOwner = ["tadija@tadexchina.com", "tadijasaric92@gmail.com"].includes((session.user.email || "").toLowerCase());
  const visible = APPS.filter(a => a.public || (!a.adminOnly && hasAppAccess(a.id, allowed)) || ((a.adminDraft || a.adminOnly) && isAdmin));
  const grid = $("#apps-grid");
  const ownerTile = isOwner ? `
    <a class="tile" href="/kalendar/">
      <span class="tile-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg></span>
      <span class="tile-title">${esc(t("app.kalendar"))}</span>
      <span class="tile-label">${esc(t("app.kalendar.label"))} <span aria-hidden="true">→</span></span>
    </a>` : "";
  const none = !isOwner && !visible.some(a => !a.public && !a.everyone) ? `<p class="empty">${esc(t("apps.none"))}</p>` : "";
  const LOGI = ["posiljke", "ture", "flota"];
  const logi = visible.filter(a => LOGI.includes(a.id));
  const tiles = visible.filter(a => !LOGI.includes(a.id) && !a.hideTile);
  if (logi.length) tiles.push({ id: "logistika", title: "Logistika", href: logi[0].href, icon: logi[0].icon,
    label: logi.map(a => t("app." + a.id)).join(" · ") + (logi.every(a => a.adminDraft && !hasAppAccess(a.id, allowed)) ? " · " + t("app.draft") : "") });
  grid.innerHTML = none + ownerTile + tiles.map(a => `
    <a class="tile${a.placeholder ? " placeholder" : ""}" href="${a.href}"${a.placeholder ? ' data-placeholder="1"' : ""}>
      <span class="tile-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${a.icon}</svg></span>
      <span class="tile-title">${esc(a.placeholder ? t("app.soon") : i18n.has("app." + a.id) ? t("app." + a.id) : a.title)}</span>
      <span class="tile-label">${esc(a.placeholder ? t("app.soon.label") : a.id === "logistika" ? a.label : t("open"))}${a.placeholder ? "" : ' <span aria-hidden="true">→</span>'}</span>
    </a>`).join("");
  grid.querySelectorAll("[data-placeholder]").forEach(el => el.addEventListener("click", e => e.preventDefault()));
}

/** Team picker: which Direktor this person reports to (one per person). Direktors and admins lead, not join. */
function teamCell(u, users) {
  const leads = users.filter(x => x.id !== u.id && x.approved && isDirektor(x));
  if (u.is_admin) return '<span class="muted small">Admin — sees all</span>';
  if (isDirektor(u) && !u.direktor_id) {
    const n = users.filter(x => x.direktor_id === u.id).length;
    return `<span class="muted small">Direktor · team: ${n}</span>`;
  }
  if (!leads.length) return '<span class="muted small">No Direktor yet</span>';
  return `<select class="app-role" data-direktor aria-label="Team (Direktor)">
    <option value="">— none —</option>
    ${leads.map(d => `<option value="${esc(d.id)}" ${u.direktor_id === d.id ? "selected" : ""}>${esc(d.full_name || d.email)}</option>`).join("")}
  </select>`;
}


/** True when this hub profile is Kalkulator Direktor (sees the kurs notice). */
function isCalculatorDirektor(profile) {
  return ((profile && profile.app_roles) || {}).calculator === "direktor";
}

function renderTeamKurs() {
  const box = $("#team-kurs");
  const body = $("#team-kurs-body");
  if (!box || !body || !session) return;
  const show = isCalculatorDirektor(session.profile);
  box.hidden = !show;
  body.innerHTML = "";
}

/** Permissions dot ignores the always-on kurs flags so they don't look like a personal override. */
function permMark(perms, app) {
  const mine = { ...(((perms || {})[app]) || {}) };
  if (app === "calculator") {
    delete mine.editRates;
    delete mine.seeRates;
  }
  return Object.keys(mine).length ? " •" : "";
}

// ---------- Who's online (Admin only) ----------
const ONLINE_MS = 150000; // no heartbeat for 2.5 min (heartbeat is every 45 s) = offline
const APP_NAMES = { hub: "TADEX Hub", kalkulator: "Kalkulator", historija: "Povijest kalkulacija", crm: "CRM", ponude: "Ponude", posiljke: "Pošiljke", ture: "Ture", flota: "Flota" };
let presenceTimer = null;
function ago(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}
function presenceOf(row, now) {
  if (!row) return { online: false, text: "Never seen" };
  const seen = Date.parse(row.last_seen_at);
  const out = row.signed_out_at && Date.parse(row.signed_out_at) >= seen;
  const where = APP_NAMES[row.app] || "TADEX Hub";
  if (!out && now - seen < ONLINE_MS) return { online: true, text: `Online · ${where}`, seen };
  return { online: false, text: out ? `Signed out ${ago(now - Date.parse(row.signed_out_at))}` : `Last seen ${ago(now - seen)} · ${where}`, seen };
}
async function refreshPresence(users) {
  const box = $("#online");
  if (!box) return;
  let rows;
  try { rows = await auth.listPresence(); } catch { box.querySelector(".online-list").innerHTML = '<p class="muted small">Could not load who\'s online.</p>'; return; }
  const now = Date.now(), by = new Map(rows.map(r => [r.user_id, r]));
  // The admin looking at this is online by definition (their own first heartbeat may still be in flight).
  const me = session.user.id;
  const people = users.filter(u => u.approved).map(u => ({ u, p: u.id === me ? { online: true, text: "Online · TADEX Hub", seen: now } : presenceOf(by.get(u.id), now) }))
    .sort((a, b) => (b.p.online - a.p.online) || ((b.p.seen || 0) - (a.p.seen || 0)));
  const n = people.filter(x => x.p.online).length;
  box.querySelector(".online-count").textContent = n === 1 ? "1 online" : `${n} online`;
  box.querySelector(".online-list").innerHTML = people.map(({ u, p }) => `
    <li class="pres-item${p.online ? " on" : ""}" data-pres-id="${esc(u.id)}">
      <span class="pres-dot${p.online ? " on" : ""}" aria-hidden="true"></span>
      <span class="pres-name">${esc(u.full_name || u.email)}${u.id === session.user.id ? ' <span class="muted small">(you)</span>' : ""}</span>
      <span class="pres-when" title="${p.seen ? esc(new Date(p.seen).toLocaleString()) : ""}">${esc(p.text)}</span>
    </li>`).join("") || '<li class="muted small">No approved people yet.</li>';
  document.querySelectorAll("tr[data-id] .who-dot").forEach(dot => {
    const id = dot.closest("tr").dataset.id;
    const p = id === me ? { online: true, text: "Online" } : presenceOf(by.get(id), now);
    dot.classList.toggle("on", p.online); dot.title = p.text;
  });
  box.dataset.updated = String(now);
}
function startPresence(users) {
  clearInterval(presenceTimer);
  refreshPresence(users);
  presenceTimer = setInterval(() => { if (document.body.dataset.state !== "admin") { clearInterval(presenceTimer); presenceTimer = null; return; } if (document.visibilityState === "visible") refreshPresence(users); }, 30000);
}

async function renderAdmin() {
  const body = $("#admin-body");
  body.innerHTML = '<p class="muted">Loading users…</p>';
  try {
    const users = await auth.listUsers();
    if (!users.length) { body.innerHTML = '<p class="muted">No users yet.</p>'; return; }
    body.innerHTML = `
      <section class="online" id="online" aria-labelledby="online-title">
        <div class="online-head"><h3 id="online-title"><span class="pres-dot on" aria-hidden="true"></span>Who's online</h3><span class="online-count"></span><span class="muted small online-note">Updates every 30 s · offline after 2–3 min without activity</span></div>
        <ul class="online-list"><li class="muted small">Loading…</li></ul>
      </section>
      <table class="users">
        <thead><tr><th>Person</th><th>Rank</th><th>Hub role</th><th>Requested</th><th>Status</th><th>Firme</th><th>Apps</th><th>Team (Direktor)</th><th><span class="sr">Action</span></th></tr></thead>
        <tbody>${users.map(u => {
          const self = u.id === session.user.id;
          return `<tr data-id="${esc(u.id)}">
            <td data-k="Person" class="who"><div><span class="who-name"><span class="who-dot" aria-hidden="true"></span>${esc(u.full_name || "—")}</span><span class="who-email">${esc(u.email)}</span></div></td>
            <td data-k="Rank"><input class="rank" data-rank type="text" maxlength="60" placeholder="e.g. Komercijalista" value="${esc(u.rank || "")}" aria-label="Rank"></td>
            <td data-k="Hub role"><span class="role ${u.is_admin ? "admin" : "operator"}">${u.is_admin ? "Admin" : "Operator"}</span></td>
            <td data-k="Requested">${esc(fmtDate(u.created_at))}</td>
            <td data-k="Status"><span class="badge ${u.approved ? "ok" : "wait"}">${u.approved ? "Approved" : "Pending"}</span></td>
            <td data-k="Firme"><div class="checks firms">${u.is_admin ? '<span class="muted small">Admin — sve</span>' : COMPANIES.filter(c => !c.adminOnly).map(c =>
              `<label><input type="checkbox" data-firm="${c.id}" ${companiesOf(u).includes(c.id) ? "checked" : ""}> ${c.label}</label>`).join("")}</div></td>
            <td data-k="Apps"><div class="checks">${ADMIN_APPS.map(a => {
              const on = (u.apps || []).includes(a.id);
              const role = (u.app_roles || {})[a.id] || defaultRole(a.id);
              return `<div class="app-row"><label><input type="checkbox" data-app="${a.id}" ${on ? "checked" : ""}> ${a.label}</label>
              <select class="app-role" data-role-for="${a.id}" aria-label="${esc(a.label)} role" ${on ? "" : "disabled"}>${APP_ROLES[a.id].map(([v, l]) =>
                `<option value="${v}" ${v === role ? "selected" : ""}>${l}</option>`).join("")}</select>
                ${a.noPerms ? "" : `<button type="button" class="perms-btn" data-perms="${a.id}" ${on ? "" : "disabled"}>Permissions${permMark(u.app_perms, a.id)}</button>`}</div>`; }).join("")}</div></td>
            <td data-k="Team (Direktor)">${teamCell(u, users)}</td>
            <td class="act">${self ? '<span class="muted small">You</span>' :
              `<button class="ab ${u.approved ? "revoke" : "approve"}" data-approved="${u.approved ? 1 : 0}">${u.approved ? "Revoke" : "Approve"}</button>`}</td>
          </tr>`; }).join("")}</tbody>
      </table>`;
    startPresence(users);
    body.querySelectorAll("tr[data-id]").forEach(tr => {
      const id = tr.dataset.id;
      const current = users.find(x => x.id === id);
      tr.querySelectorAll("input[data-firm]").forEach(cb => cb.addEventListener("change", async () => {
        const firms = [...tr.querySelectorAll("input[data-firm]:checked")].map(x => x.dataset.firm);
        if (!firms.length) { cb.checked = true; return; } // at least one side
        tr.querySelectorAll("input[data-firm]").forEach(x => x.disabled = true);
        try {
          const saved = await auth.updateUser(id, { companies: firms });
          current.companies = saved.companies;
        } catch (err) {
          cb.checked = !cb.checked;
          alert(err.message || "Could not save the change.");
        } finally { tr.querySelectorAll("input[data-firm]").forEach(x => x.disabled = false); }
      }));
      const rolesNow = () => {
        const roles = { ...(current.app_roles || {}) };
        tr.querySelectorAll("select[data-role-for]").forEach(sel => {
          const on = tr.querySelector(`input[data-app="${sel.dataset.roleFor}"]`).checked;
          if (on) roles[sel.dataset.roleFor] = sel.value;
        });
        return roles;
      };
      tr.querySelectorAll("input[data-app]").forEach(cb => cb.addEventListener("change", async () => {
        const apps = [...tr.querySelectorAll("input[data-app]:checked")].map(x => x.dataset.app);
        const sel = tr.querySelector(`select[data-role-for="${cb.dataset.app}"]`);
        const app_roles = rolesNow();
        cb.disabled = true;
        try {
          const saved = await auth.updateUser(id, { apps, app_roles });
          current.apps = saved.apps; current.app_roles = saved.app_roles;
          if (sel) sel.disabled = !cb.checked;
          const pb = tr.querySelector(`button[data-perms="${cb.dataset.app}"]`);
          if (pb) pb.disabled = !cb.checked;
          toast("Saved");
        }
        catch (e) { cb.checked = !cb.checked; toast(e.message, true); }
        finally { cb.disabled = false; }
      }));
      const team = tr.querySelector("select[data-direktor]");
      if (team) team.addEventListener("change", async () => {
        const before = current.direktor_id || "";
        team.disabled = true;
        try { const saved = await auth.updateUser(id, { direktor_id: team.value || null }); current.direktor_id = saved.direktor_id; toast("Saved"); renderAdmin(); }
        catch (e) { team.value = before; toast(e.message, true); }
        finally { team.disabled = false; }
      });
      const rank = tr.querySelector("input[data-rank]");
      rank.addEventListener("change", async () => {
        rank.disabled = true;
        try { const saved = await auth.updateUser(id, { rank: rank.value }); current.rank = saved.rank; rank.value = saved.rank; toast("Saved"); }
        catch (e) { rank.value = current.rank || ""; toast(e.message, true); }
        finally { rank.disabled = false; }
      });
      const openPerms = async (pbtn) => {
        const app = pbtn.dataset.perms;
        const next = tr.nextElementSibling;
        const isOpen = next && next.classList.contains("perm-row");
        if (isOpen) { const same = next.dataset.app === app; next.remove(); if (same) return; }
        const perms = await permsFor(app);
        const pr = document.createElement("tr");
        pr.className = "perm-row";
        pr.dataset.app = app;
        pr.innerHTML = `<td colspan="9">${permsEditor(current, perms, app)}</td>`;
        tr.after(pr);
        pr.querySelectorAll("select[data-perm]").forEach(sel => sel.addEventListener("change", async () => {
          const all = { ...(current.app_perms || {}) };
          const mine = { ...(all[app] || {}) };
          const before = sel.dataset.perm in mine ? (mine[sel.dataset.perm] ? "allow" : "deny") : "default";
          if (sel.value === "default") delete mine[sel.dataset.perm]; else mine[sel.dataset.perm] = sel.value === "allow";
          all[app] = mine;
          sel.disabled = true;
          try {
            const saved = await auth.updateUser(id, { app_perms: all });
            current.app_perms = saved.app_perms;
            pbtn.textContent = "Permissions" + permMark(saved.app_perms, app);
            toast("Saved");
          } catch (e) { sel.value = before; toast(e.message, true); }
          finally { sel.disabled = false; }
        }));
      };
      tr.querySelectorAll("button[data-perms]").forEach(pbtn => pbtn.addEventListener("click", () => openPerms(pbtn)));
      tr.querySelectorAll("select[data-role-for]").forEach(sel => sel.addEventListener("change", async () => {
        const before = (current.app_roles || {})[sel.dataset.roleFor] || defaultRole(sel.dataset.roleFor);
        sel.disabled = true;
        try {
          const saved = await auth.updateUser(id, { app_roles: rolesNow() });
          current.app_roles = saved.app_roles;
          const pr = tr.nextElementSibling;
          if (pr && pr.classList.contains("perm-row") && pr.dataset.app === sel.dataset.roleFor) {
            pr.remove(); openPerms(tr.querySelector(`button[data-perms="${sel.dataset.roleFor}"]`));
          }
          toast("Saved");
        }
        catch (e) { sel.value = before; toast(e.message, true); }
        finally { sel.disabled = !tr.querySelector(`input[data-app="${sel.dataset.roleFor}"]`).checked; }
      }));
      const btn = tr.querySelector("button.ab");
      if (btn) btn.addEventListener("click", async () => {
        btn.disabled = true;
        try { await auth.updateUser(id, { approved: btn.dataset.approved !== "1" }); toast("Saved"); renderAdmin(); }
        catch (e) { toast(e.message, true); btn.disabled = false; }
      });
    });
  } catch (e) {
    body.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
  }
}

// ---------- Company picker right after sign-in ----------
// People with more than one side pick TADEX / STRONG / RUYI first; once per browser tab session.
// The switch above the tiles still changes the side later.
const PICK_KEY = "hub-company-picked";
const PICK_INFO = {
  tadex: "Uvoz iz Kine · kalkulator, CRM, logistika",
  strong: "Mehanizacija · katalog, kupci, skladište",
  ruyi: "Dekor za dom · artikli i slike",
  china: "Yiwu · upiti, case file, dobavljači",
};
function pickDone() { try { return sessionStorage.getItem(PICK_KEY) === "1"; } catch { return true; } }
function markPicked() { try { sessionStorage.setItem(PICK_KEY, "1"); } catch {} }
function closePickSilently() {
  afterPick = null;
  const box = $("#company-pick");
  if (box) box.hidden = true;
  document.body.classList.remove("picking");
}
let afterPick = null;
function closePick() {
  const box = $("#company-pick");
  if (box) box.hidden = true;
  document.body.classList.remove("picking");
  markPicked();
  const next = afterPick; afterPick = null;
  if (next && session) next();
}
/** Shows the picker when needed; returns true if it is open (then `then` runs after the pick). */
function renderPick(then) {
  const box = $("#company-pick");
  if (!box || pickDone()) return false;
  const mine = companiesOf(session.profile);
  if (mine.length < 2) { markPicked(); return false; }
  afterPick = then || null;
  const grid = $("#pick-grid");
  const sides = visibleCompanies(session.profile);
  grid.classList.toggle("n4", sides.length === 4);
  grid.innerHTML = sides.map(c => {
    const locked = !mine.includes(c.id);
    return `<button type="button" class="pick-card pick-${c.id}${locked ? " locked" : ""}" data-pick="${c.id}"${locked ? ' disabled aria-disabled="true"' : ""}>
      <span class="pick-name">${locked ? LOCK_SVG : ""}${c.label}</span>
      <span class="pick-note">${locked ? "Nemaš pristup — javi se adminu" : esc(PICK_INFO[c.id] || "")}</span>
      ${locked ? "" : '<span class="pick-go" aria-hidden="true">Uđi →</span>'}
    </button>`;
  }).join("");
  grid.querySelectorAll("[data-pick]:not([disabled])").forEach(b => b.addEventListener("click", () => {
    closePick();
    setCompany(b.dataset.pick);
    const panel = document.querySelector("#apps-title");
    if (panel) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  box.hidden = false;
  document.body.classList.add("picking");
  const first = grid.querySelector(`[data-pick="${currentCompany()}"]:not([disabled])`) || grid.querySelector("[data-pick]:not([disabled])");
  if (first) first.focus();
  return true;
}

let toastTimer;
function toast(text, bad) {
  const t = $("#toast");
  t.textContent = text; t.className = "toast show" + (bad ? " bad" : "");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = "toast"), 2200);
}

function route() {
  if (!session) return setState("out");
  if (location.hash === "#admin" && session.profile.is_admin) { setState("admin"); renderAdmin(); }
  else {
    setState("apps"); renderApps(); renderTeamKurs(); renderVodicNotice();
    renderBiz({ companies: companiesOf(session.profile) });
    // The "what's new" popup waits until the company is picked, so the two never overlap.
    const showUpdates = () => setupUpdates({ userId: session.user.id, companies: companiesOf(session.profile) });
    if (!renderPick(showUpdates)) showUpdates();
  }
}

/** "Write to us": a small window that composes an email to tadija@tadexchina.com. */
const FEEDBACK_EMAIL = "tadija@tadexchina.com";
const FB_SUBJECT = { prijedlog: "Prijedlog", savjet: "Savjet", pitanje: "Pitanje", problem: "Problem" };
function feedbackMailto() {
  const kind = document.querySelector('input[name="fb-kind"]:checked')?.value || "prijedlog";
  const msg = ($("#fb-msg")?.value || "").trim();
  const who = session ? (session.profile.full_name || session.user.email) : "";
  const email = session ? session.user.email : "";
  const subject = `TADEX Hub – ${FB_SUBJECT[kind] || "Prijedlog"}`;
  const body = `${msg || ""}\n\n—\n${who}${email && email !== who ? ` (${email})` : ""}\nTADEX Hub · ${new Date().toLocaleDateString("bs-BA")}`;
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
function setupFeedback() {
  const modal = $("#fb-modal");
  if (!modal) return;
  const send = $("#fb-send");
  const refresh = () => { send.href = feedbackMailto(); };
  $("#fb-open").addEventListener("click", () => {
    refresh();
    if (typeof modal.showModal === "function") modal.showModal(); else modal.setAttribute("open", "");
    setTimeout(() => $("#fb-msg")?.focus(), 50);
  });
  $("#fb-close").addEventListener("click", () => modal.close());
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.close(); });
  $("#fb-msg").addEventListener("input", refresh);
  for (const r of document.querySelectorAll('input[name="fb-kind"]')) r.addEventListener("change", refresh);
  send.addEventListener("click", () => { refresh(); setTimeout(() => modal.close(), 300); });
  $("#fb-copy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(FEEDBACK_EMAIL); toast(t("fb.copied")); }
    catch { toast(FEEDBACK_EMAIL); }
  });
}

/** First visits after the video guide went live: a card at the top until watched or dismissed (per person, per device). */
const vodicKey = () => "hub-vodic-seen:" + (session ? session.user.id : "");
function vodicSeen() {
  try { return localStorage.getItem(vodicKey()) === "1"; } catch { return false; }
}
function markVodicSeen() {
  try { localStorage.setItem(vodicKey(), "1"); } catch { /* private mode */ }
}
function renderVodicNotice() {
  const box = $("#vodic-notice");
  // Banner retired 4. 12. 2026 (Tadija: the team has watched the guide). /vodic/ stays, linked in the footer.
  if (box) box.hidden = true;
}

/** After sign-in: return to the app that sent the person here (if they have it). */
function goNext() {
  if (!NEXT || !session || auth.previewMode) return false;
  const apps = session.profile.apps || [];
  if (!hasAppAccess(NEXT.app, new Set(apps))) {
    setStatus("");
    toast(t("err.noaccess"), true);
    return false;
  }
  location.replace(NEXT.path);
  return true;
}

function renderSignedIn() {
  if (goNext()) return;
  auth.startHeartbeat("hub");
  renderChip();
  if (auth.previewMode === "admin" && !location.hash) history.replaceState(null, "", "#admin");
  route();
}

async function doSignOut(e) {
  e.preventDefault();
  auth.stopHeartbeat();
  await auth.signOut();
  session = null;
  try { sessionStorage.removeItem(PICK_KEY); } catch {}
  closePickSilently();
  if (auth.previewMode) { location.href = location.pathname; return; }
  history.replaceState(null, "", location.pathname + location.search);
  setState("out"); setMode("signin");
}

async function init() {
  // Apply the signed-out language before setMode() writes the form texts below.
  i18n.setLang(i18n.signedOutLang());
  $("#form").addEventListener("submit", onSubmit);
  $("#toggle").addEventListener("click", e => { e.preventDefault(); setMode(mode === "signin" ? "request" : "signin"); $("#email").focus(); });
  $("#vodic-watch").addEventListener("click", () => markVodicSeen());
  setupFeedback();
  $("#vodic-dismiss").addEventListener("click", () => { markVodicSeen(); renderVodicNotice(); });
  $("#forgot").addEventListener("click", e => { e.preventDefault(); setMode("reset"); $("#email").focus(); });
  $("#signout").addEventListener("click", doSignOut);
  // Language picker (header, signed out and signed in): save the choice and redraw the texts that JS writes.
  $("#lang").addEventListener("change", e => {
    i18n.saveLang(e.target.value);
    setState(document.body.dataset.state);
    setMode(mode);
    if (document.body.dataset.state === "apps") renderApps();
  });
  window.addEventListener("hashchange", route);
  document.addEventListener("keydown", e => { if (e.key === "Escape" && document.body.classList.contains("picking")) closePick(); });
  if (auth.previewMode) $("#preview-flag").hidden = false;
  // /?reset=1 (from an expired reset link on /auth/confirm) opens "Reset password" directly.
  const wantsReset = new URLSearchParams(location.search).get("reset") === "1";
  setMode(wantsReset ? "reset" : "signin");
  if (wantsReset) history.replaceState(null, "", location.pathname + location.hash);
  let redirect = null;
  try {
    session = await auth.getSession();
    redirect = auth.consumeAuthRedirect();
    if (!session && redirect) setStatus(redirect.kind === "error" ? redirect.message : t("ok.confirmed"), redirect.kind === "error" ? "error" : "ok");
  } catch (err) {
    session = null;
    auth.consumeAuthRedirect();
    setStatus(err.message, err.code === "pending" ? "warn" : "error");
  }
  if (session) renderSignedIn(); else setState("out");
  document.body.classList.remove("booting");
}
init();
