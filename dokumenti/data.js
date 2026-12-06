// Dokumenti u TADEX Hubu. Fajlovi su u privatnom Supabase bucketu "hub-dokumenti" (supabase/hub-dokumenti.sql),
// vide ih samo odobreni članovi Huba. Novi dokument: dodaj red ovdje, pa ga Admin učita dugmetom "Zamijeni fajl".
// path = ključ u bucketu (mala slova, crtice, .pdf); file = ime fajla kad kolega preuzme dokument.

export const SECTIONS = [
  {
    id: "uvoz-iz-kine",
    title: "Kina · uvoz iz Kine",
    lead: "Dokumenti za uvoz iz Kine: šta tražimo od dobavljača i vodič za kupce.",
    docs: [
      {
        id: "supplier-request",
        title: "Supplier Information Request (EN + 中文)",
        when: "Pošalji kineskom dobavljaču da zna napraviti proformu i packing listu: HS kod, dimenzije i težina paketa, CBM, MOQ, EXW/FOB.",
        meta: "PDF · 2 stranice · engleski i kineski",
        path: "uvoz-iz-kine/supplier-information-request-en-cn.pdf",
        file: "Supplier_Information_Request_EN-CN.pdf",
        shareText: "Dear supplier, please prepare the proforma invoice and packing list as described in this document. 请按照此文件准备形式发票和装箱单。",
      },
      {
        id: "vodic-male-biznise",
        title: "Vodič za uvoz iz Kine za male biznise",
        when: "Pošalji kupcu (mala firma, obrt, online trgovina) koji želi uvesti manju količinu zbirnim transportom: 5 koraka od Alibabe do robe na adresi.",
        meta: "PDF · 7 stranica · bosanski",
        path: "uvoz-iz-kine/vodic-za-uvoz-iz-kine-za-male-biznise.pdf",
        file: "TadexChina - Vodic za uvoz iz Kine za male biznise.pdf",
        shareText: "Vodič Tadex China: uvoz iz Kine za male biznise, korak po korak.",
      },
    ],
  },
  {
    // STRONG side: opened from the STRONG tile "PDF katalog" (/dokumenti/?s=strong). Katalog odobren 4. 12. 2026.
    id: "strong-katalog",
    company: "strong",
    title: "STRONG · katalog 2026/2027",
    lead: "PDF katalog STRONG mehanizacije: 30 modela, tehnički podaci, slike i kontakt. Verziju s cijenama šalji kupcu kad traži cijene.",
    docs: [
      {
        id: "strong-katalog-bez-cijena",
        title: "STRONG katalog 2026/2027 · bez cijena",
        when: "Pošalji kupcu koji tek gleda modele, ili za sajam i prvi kontakt.",
        meta: "PDF · 64 stranice · bosanski",
        path: "strong/strong-katalog-2026.pdf",
        file: "STRONG katalog 2026-2027.pdf",
        shareText: "STRONG katalog mehanizacije 2026/2027.",
      },
      {
        id: "strong-katalog-s-cijenama",
        title: "STRONG katalog 2026/2027 · s cijenama",
        when: "Pošalji kupcu koji pita za cijene. Cijene su iste na rate; za gotovinu vrijedi dogovoreni popust.",
        meta: "PDF · 64 stranice · bosanski · s cjenovnikom",
        path: "strong/strong-katalog-2026-s-cijenama.pdf",
        file: "STRONG katalog 2026-2027 s cijenama.pdf",
        shareText: "STRONG katalog mehanizacije 2026/2027 s cijenama.",
      },
    ],
  },
];

export const BUCKET = "hub-dokumenti";
/** Link for opening/downloading inside the Hub. */
export const OPEN_SECONDS = 3600;
/** "Kopiraj link" for forwarding outside the Hub (supplier, customer). */
export const SHARE_DAYS = 7;
