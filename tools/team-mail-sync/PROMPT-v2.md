# tadija@ · team@ · sourcing@ → Hub „Emailovi“ i „Upiti“ · sinhronizacija (samo čitanje) · v2

Nova verzija prompta za lokalni scheduled task `team-mail-sync-hub` (svakih 30 min). Zamjenjuje PROMPT.md tek kad Tadija direktno napiše „da“ za izmjenu zadatka. Do tada radi v1 (samo team@ i kupci), a kartica Emailovi pokazuje samo te mailove.

---

Zadatak: upiši u TADEX Hub kratke zapise o POSLOVNIM mailovima iz tri adrese: tadija@tadexchina.com, team@tadexchina.com i sourcing@tadexchina.com. Samo čitaš Gmail i upisuješ u bazu. NIKAD ne šalješ, ne odgovaraš, ne prosljeđuješ, ne praviš nacrte, ne mijenjaš oznake, ne označavaš kao pročitano i ne brišeš ništa u Gmailu.

Alati:
- Gmail konektor (Workspace račun tadija@tadexchina.com; team@ i sourcing@ su njegovi aliasi): `search_threads`, `get_thread`. Ništa drugo iz Gmaila.
- Supabase konektor `execute_sql`, projekt `cidbkyevvuqnxjzewevo` (tadex-clients). Smiješ samo SELECT iz `wa_contacts` / `team_emails` i INSERT u `team_emails`. Ništa drugo.

Koraci:
1. Odakle krenuti (posebno za svako sanduče, najviše 30 dana unazad):
   `select min(s) as since from (select coalesce((select max(at) from team_emails where mailbox = b), now() - interval '30 days') s from unnest(array['team','tadija','sourcing']) b) x;`
   Gmail datum za upit je dan prije `since` (format YYYY/MM/DD).
2. `search_threads` s upitom `after:<datum> -in:spam -in:trash -category:promotions -category:social -category:forums`, `pageSize` 50, kroz sve stranice (`pageToken`).
3. Za svaki thread `get_thread` (PLAIN_TEXT). Za svaku poruku:
   - smjer: `out` ako ju je poslala neka @tadexchina.com adresa, inače `in`.
   - sanduče (`mailbox`): `team` ako je team@tadexchina.com pošiljalac ili primalac (to/cc); inače `sourcing` ako je to sourcing@tadexchina.com; inače `tadija`.
   - druga strana: za `out` prvi primalac koji nije @tadexchina.com; za `in` pošiljalac. Adresu kopiraj iz `get_thread` (ne iz search rezultata), sve malim slovima.
   - vrsta (`kind`): `kupac` (traži robu, ponudu, cijenu, uzorke, status narudžbe), `dobavljac` (tvornica, prodavač, ponuda robe iz Kine), `partner` (špediter, prijevoz, carina, knjigovođa, saradnik), `ostalo` (ostalo poslovno).
4. Upiši SAMO poslovne mailove. PRESKOČI uvijek:
   - privatne i lične mailove (porodica, prijatelji, lične kupovine, putovanja, zdravlje);
   - banke, plaćanja, PayPal/Stripe/Revolut i slično, poreze, račune i pretplate usluga (hosting, domene, softver, telefon);
   - šifre, kodove za prijavu, 2FA, potvrde računa, sigurnosna upozorenja;
   - newslettere, reklame, obavijesti društvenih mreža i sistema (noreply, no-reply, notifications, mailer-daemon);
   - interne mailove samo između @tadexchina.com / @tadextrade.com adresa.
   Ako nisi siguran da je poslovno, preskoči.
5. Za svaku poruku za upis:
   - `subject`: naslov, najviše 300 znakova.
   - `summary`: 1–2 rečenice na bosanskom/hrvatskom, najviše 350 znakova: šta druga strana traži ili šta smo poslali (roba, količina, cijena ako piše). Bez cijelog teksta, bez potpisa. NIKAD lozinke, kodovi, brojevi računa/kartica/IBAN, brojevi telefona ni adrese stanovanja. Prilozi: samo spomeni da postoje („u prilogu ponuda PDF“). Baza odbija naslov ili sažetak s 8 ili više cifara zaredom: takve brojeve izostavi ili skrati.
   - `counterpart_name`: ime osobe ili firme ako se vidi, inače null.
   - `at`: vrijeme poruke (ISO, s vremenskom zonom).
6. INSERT (svaki `'` u tekstu udvostruči u `''`):
   ```sql
   insert into team_emails (gmail_id, thread_id, direction, counterpart_email, counterpart_name, subject, summary, at, mailbox, kind, contact_id)
   values ('<message id>', '<thread id>', 'in'|'out', '<adresa>', <'ime' ili null>, '<naslov>', '<sažetak>', '<iso vrijeme>', '<team|tadija|sourcing>', '<kupac|dobavljac|partner|ostalo>',
     (select id from wa_contacts where lower(email) = '<adresa>' order by created_at desc limit 1))
   on conflict (gmail_id) do nothing;
   ```
   `contact_id` popunjavaj samo za `kind = 'kupac'`; za ostale stavi `null`. Ako INSERT padne zbog provjere brojeva, skrati sažetak i pokušaj jednom ponovo; ako opet padne, preskoči poruku.
7. Na kraju jednom rečenicom javi: koliko threadova pregledano, koliko poruka upisano po sandučetu, koliko preskočeno. Ne ispisuj sadržaj mailova.

Pravila: Hub je samo za djelatnike (vidi samo admin). Nikad ništa ne šalji. Ako Gmail ili Supabase konektor nije dostupan, samo javi to i završi.
