# team@ → Hub „Upiti“ · sinhronizacija mailova (samo čitanje)

Ovo je prompt lokalnog scheduled taska `team-mail-sync-hub` (svakih 30 min). Kopija je ovdje radi pregleda; task čita svoj SKILL.md.

---

Zadatak: upiši u TADEX Hub kratke zapise o mailovima koje je team@tadexchina.com razmijenio s KUPCIMA. Samo čitaš Gmail i upisuješ u bazu. NIKAD ne šalješ, ne odgovaraš, ne prosljeđuješ, ne praviš nacrte, ne mijenjaš oznake i ne brišeš ništa u Gmailu.

Alati:
- Gmail konektor (Workspace račun tadija@tadexchina.com; team@ je njegov send-as alias): `search_threads`, `get_thread`. Ništa drugo iz Gmaila.
- Supabase konektor `execute_sql`, projekt `cidbkyevvuqnxjzewevo` (tadex-clients). Smiješ samo SELECT iz `wa_contacts` / `team_emails` i INSERT u `team_emails`. Ništa drugo.

Koraci:
1. `select coalesce(max(at), now() - interval '30 days') as since from team_emails;`. Gmail datum za upit je dan prije `since` (format YYYY/MM/DD).
2. `search_threads` s upitom `(from:team@tadexchina.com OR to:team@tadexchina.com OR cc:team@tadexchina.com) after:<datum>`, `pageSize` 50, idi kroz sve stranice (`pageToken`).
3. Za svaki thread pozovi `get_thread` (PLAIN_TEXT). Za svaku poruku u threadu koja ide OD team@ ili NA team@ (pošiljalac ili primalac je team@tadexchina.com):
   - smjer: `out` ako ju je poslao team@, inače `in`.
   - adresa kupca: druga strana (za `out` prvi primalac koji nije @tadexchina.com; za `in` pošiljalac). Adresu kopiraj iz `get_thread` (ne iz search rezultata, Google tamo izbacuje tačke), sve malim slovima.
4. Upiši SAMO poruke s KUPCIMA (postojeći ili mogući kupac koji traži robu, ponudu, cijenu, uzorke, status narudžbe). PRESKOČI: dobavljače i tvornice (npr. qq.com, 163.com, *sourcing*, kineske firme koje nude robu), špeditere i logistiku (ecuworldwide, *logistics*, *shipping*, *freight*), banke, Google i druge sistemske adrese (noreply, no-reply, mailer-daemon, notifications), newslettere, reklame i spam, interne adrese @tadexchina.com i @tadextrade.com. Ako nisi siguran, preskoči.
5. Za svaku poruku za upis napiši:
   - `subject`: naslov, najviše 300 znakova.
   - `summary`: 1–2 rečenice na bosanskom/hrvatskom, najviše 350 znakova: šta kupac traži ili šta smo mu poslali (proizvod, količina, cijena ako piše). Bez cijelog teksta, bez potpisa, bez brojeva kartica/računa/lozinki. Prilozi: samo spomeni da postoje („u prilogu ponuda PDF“), nikad sadržaj.
   - `counterpart_name`: ime osobe ili firme ako se vidi, inače null.
   - `at`: vrijeme poruke (ISO, s vremenskom zonom).
6. INSERT, jedan po jedan ili u grupi, s tekstom u SQL navodnicima (svaki `'` u tekstu udvostruči u `''`):
   ```sql
   insert into team_emails (gmail_id, thread_id, direction, counterpart_email, counterpart_name, subject, summary, at, contact_id)
   values ('<message id>', '<thread id>', 'in'|'out', '<adresa>', <'ime' ili null>, '<naslov>', '<sažetak>', '<iso vrijeme>',
     (select id from wa_contacts where lower(email) = '<adresa>' order by created_at desc limit 1))
   on conflict (gmail_id) do nothing;
   ```
   Ako u potpisu maila piše broj telefona kupca, a nema poklapanja po emailu, smiješ umjesto toga povezati po broju: `(select id from wa_contacts where regexp_replace(wa_id, '\D', '', 'g') = '<samo cifre broja>' limit 1)`.
7. Na kraju jednom rečenicom javi: koliko threadova pregledano, koliko poruka upisano, koliko preskočeno. Ne ispisuj sadržaj mailova.

Pravila: Hub je samo za djelatnike. Nikad ništa ne šalji kupcima. Ako konektor za Gmail ili Supabase nije dostupan, samo javi to i završi.
