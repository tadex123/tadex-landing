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
];

export const BUCKET = "hub-dokumenti";
/** Link for opening/downloading inside the Hub. */
export const OPEN_SECONDS = 3600;
/** "Kopiraj link" for forwarding outside the Hub (supplier, customer). */
export const SHARE_DAYS = 7;
