# TADEX Hub · Supabase SQL migrations

Project: **tadex-hub** (ref `ichcxptnnzakwzlmixvk`). Hub SSO + profiles live here.
Calc/CRM data is on **Neon**, not this database — do not mix.

## How we apply SQL today

There is no `supabase/migrations/` runner and no CI gate. We keep idempotent `.sql` files under `supabase/` and run them in the Supabase **SQL Editor** (or paste into a one-off apply script). Source of truth for the live schema:

| File | What |
| --- | --- |
| `setup.sql` | profiles, RLS, helpers, hub_presence — safe to re-run |
| `quotes-storage.sql` | Storage bucket `quotes` + policies (Ponude photos) |
| `direktor-team-kurs.sql` | EUR/USD kurs open for every member: `editRates` + `seeRates` forced true (clears Deny) |
| `email-kontakti.sql` | `email_contacts` table for the Email kontakti tile (same SQL inlined at the bottom of `setup.sql`). A recorded send requires `from_address` only. `sent_by` is kept and not required. Run in the SQL Editor on a fresh database. This file does not update existing rows. |
| `email-kontakti-tijelo-i-brend.sql` | Forward change (26.11.2026). Adds `last_email_body` (text of the last sent email, max 20000) and limits each baza to people with that hub side: RLS uses `hub_email_contacts_brand_allowed(brand)` (approved and admin or brand in `profiles.companies`). A recorded send (date, subject or text) needs `from_address`. Idempotent. Apply before deploying the hub that reads `last_email_body`. |
| `email-kontakti-send-from-only.sql` | Forward change for a database that already has `email_contacts`. Relaxes `email_contacts_send_record` so a recorded send needs `from_address` only. Does not drop `sent_by` and does not rewrite existing rows. Includes the table GRANTs. Run in the SQL Editor. Not applied from the app. |
| `ruyi-artikli.sql` | RUYI Artikli (28.11.2026, applied to tadex-hub as migration `ruyi_artikli`). Tables `ruyi_items`, `ruyi_photos`, `ruyi_invoices` + private bucket `ruyi`. Read/add/edit: approved member with the RUYI side or admin (`hub_has_ruyi()`); delete and status `odobreno`: admin or Direktor with RUYI (`hub_ruyi_lead()`). Idempotent. |
| `_template_new_table.sql` | Copy this for every **new** public table |

## Rule (Tadija, 21 Oct 2026) — GRANTs on every new public table

From **30 Oct 2026** Supabase stops auto-granting new `public` tables to `anon` / `authenticated` / `service_role`. Existing tables keep their grants. New tables without an explicit `GRANT` make `supabase-js` fail with `42501 permission denied`.

**Every future `CREATE TABLE public.…` must include the privilege block** (same shape as `profiles` / `hub_presence` in `setup.sql`):

```sql
alter table public.YOUR_TABLE enable row level security;

revoke all on public.YOUR_TABLE from anon, authenticated;

grant select on public.YOUR_TABLE to authenticated;
-- + insert / update / delete (or column-level update) only as needed

-- only if a trusted server uses the service_role key on this table:
-- grant select, insert, update, delete on public.YOUR_TABLE to service_role;
```

Then add RLS policies for each operation you granted. Functions callable from the client:

```sql
revoke all on function public.your_fn(…) from public, anon;
grant execute on function public.your_fn(…) to authenticated;
```

Do **not** blanket-GRANT all existing tables unless Tadija asks — this rule is for **future** tables only.

## Checklist before you Run in SQL Editor

- [ ] Copied from `_template_new_table.sql` (or mirrored the `hub_presence` block in `setup.sql`)
- [ ] `enable row level security`
- [ ] `revoke all … from anon, authenticated`
- [ ] Explicit `grant … to authenticated` for every op the app needs
- [ ] Policies for those ops (`to authenticated`)
- [ ] Functions: revoke + `grant execute` (or revoke from authenticated if trigger-only)
- [ ] No `service_role` key in the hub repo / client
- [ ] Appended the same SQL into `setup.sql` if it should stay in the “full hub schema” re-run script

## Existing public tables (grants already applied — for copy, not re-run)

| Table | anon | authenticated | Notes |
| --- | --- | --- | --- |
| `profiles` | none (revoked) | `SELECT`; `UPDATE (approved, apps, app_roles, rank, app_perms, direktor_id)` | RLS: read own or admin; update admin-only |
| `hub_presence` | none (revoked) | `SELECT` | RLS: admin read; writes only via `hub_heartbeat` / `hub_presence_signed_out` |

`email_contacts` revokes `anon` and grants `authenticated` `SELECT`, `INSERT`, and `UPDATE` only (no `DELETE`). RLS: since `email-kontakti-tijelo-i-brend.sql`, an approved member sees only the baza of their hub side (`profiles.companies`); admins see both. A recorded send (date or subject) must store `from_address`. `sent_by` stays on the table for existing values and is not required. A database created from an older copy of `email-kontakti.sql` still has the stricter check (`from_address` and `sent_by`) until someone runs `email-kontakti-send-from-only.sql` in the SQL Editor. Do not apply that file from the app.

`cn_cases`, `cn_case_items` (TADEX CHINA, `tadex-china.sql`, applied 8. 12. 2026): `anon` none; `authenticated` `SELECT, INSERT, UPDATE, DELETE`, RLS `is_admin()` only. `cn_log`: `authenticated` `SELECT` (admin only), written only by the `cn_log_change` trigger. WhatsApp data is not copied here: it is read from project tadex-clients through the Edge Function `hub-china-read` (deployed there, checks is_admin in this project). Check: `tadex-china-rls-test.sql`.

`cn_suppliers`, `cn_quotes`, `cn_cases.fx_usd_cny` (TADEX CHINA F2, `tadex-china-f2.sql`, migration `tadex_china_f2`, applied 8. 12. 2026): `anon` none; `authenticated` `SELECT, INSERT, UPDATE, DELETE`, RLS `is_admin()` only. Bank account: trigger `cn_supplier_bank` sets `bank_status` to `pending` on every new or changed account (old approved one kept in `bank_prev`) and refuses a direct change of the status; only the SECURITY DEFINER RPC `cn_approve_bank(id)` (checks `is_admin()`) approves. `cn_quote_check` keeps a quote on an item of the same case; one chosen quote per item (partial unique index). Both tables logged by `cn_log_change`. Check: `tadex-china-f2-test.sql`.

`service_role` was never granted explicitly in our SQL (pre–30 Oct defaults covered it). New tables that a server must touch with the service key need an explicit `grant … to service_role`.

## Related

- Hub setup steps: `../SETUP.md`
- Changelog: [Tables not exposed to Data API automatically](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)

`team_emails` (project **tadex-clients**, `tadex-china-team-emails.sql`, applied 9. 12. 2026): team@tadexchina.com mail log per client, metadata + 1–2 sentence summary only (no attachments, no body). RLS on, no policies, `anon`/`authenticated` revoked: only the service role (Edge Function `hub-china-read`, admin-checked) reads it; the read-only Gmail sync (`tools/team-mail-sync/PROMPT.md`) inserts.

`team_emails` + `mailbox`, `kind` (project **tadex-clients**, `tadex-china-hub-emails.sql`, applied 9. 12. 2026): one read-only mail log for tadija@, team@ and sourcing@ (Hub tab "Emailovi"). Defaults `team` / `kupac` keep the v1 sync and the Upiti tab unchanged (Upiti reads only team + kupac). Check `team_emails_no_numbers` rejects 8+ digit runs in subject/summary (account/card numbers, codes).

`cn_suppliers` + `links`, `supplier_type`, `verified`, `entrance`; `cn_quotes.source` + `made_in_china` (project **tadex-hub**, `tadex-china-suppliers-sources.sql`, applied 10. 12. 2026): one "Dobavljači" directory for every source. `links` is a checked JSON array of online shops (1688, Alibaba, Yiwugo, Made-in-China, other: url https only, name, type, rating, years). Market (hall/stand/entrance), WeChat and email stay in their columns; quote sources also count as supplier sources. Additive only: agent-ponude inserts unchanged; bank_* untouched.

`wa_conversations.needs_*` + `wa_tadija_comments` + RPC `wa_flag_tadija` (project **tadex-clients**, `tadex-china-flags.sql`, migration `tadex_china_flags`, applied 10. 12. 2026): red flag "Treba tvoju reakciju" in the Hub Case file and Tadija's comment / AI-instruction history. Raised by the WhatsApp router and agent-ponude with `rpc('wa_flag_tadija', {p_conv, p_reason, p_source})` (service_role only); cleared only by the Edge Function `hub-china-write` (admin-checked, Riješeno button). An `uputa` is also appended to `wa_conversations.tadija_notes` (same format as `#KOD` notes). `wa_tadija_comments`: RLS on, no policies, `anon`/`authenticated` revoked, `service_role` select+insert. The Hub also derives flags itself (AI handover, offer `draft_ready`, 72 h without a POTVRĐENO quote); Riješeno (`needs_resolved_at`) hides those until a newer event.

`cn_cases` + `kind`, `client_label`, `needs_*`; `conversation_id` NULL allowed; new `cn_case_comments` (project **tadex-hub**, `tadex-china-manual.sql`, migration `tadex_china_manual`, applied 10. 12. 2026): Ručni upiti (manual inquiries without a WhatsApp conversation, e.g. a project Tadija hands over). Backward compatible: existing rows get `kind = 'whatsapp'`; check `cn_cases_kind_chk` requires a conversation for `whatsapp` and none plus a 2–120 char label (firma / projekt, no personal data) for `rucni`; UNIQUE on `conversation_id` stays. Red flag for manual cases lives on `cn_cases.needs_*` (agent-ponude raises it with a plain update, the Hub "Riješeno" clears it); comments / instructions to agent-ponude in `cn_case_comments` (RLS `is_admin()`, `authenticated` select+insert only). Hub: Case file tab "Ručni upiti", dossier without WhatsApp sections, route `?id=r:<case id>`.

`cn_offers` + private bucket `cn-ponude` (project **tadex-hub**, `tadex-china-offers.sql`, migration `tadex_china_offers`, **applied 11. 12. 2026 on Tadija's "da"**; check test passed, rolled back): PDF offers to clients, reviewed by Tadija in the Hub case file before sending (11. 12. 2026). agent-ponude uploads with `tools/hub-ponuda-upload.mjs` (service role, status `ceka_pregled`); the Hub shows a red flag and "Odobri slanje" / "Vrati na doradu" (comment also goes to `cn_case_comments` as `uputa`). Trigger `cn_offer_status` enforces the flow for everyone incl. the service role: insert only as `ceka_pregled`; `ceka_pregled → odobreno | vraceno`, `odobreno → poslano | vraceno`, `vraceno → ceka_pregled` (new PDF version); `poslano` only after `odobreno`; an approved/sent PDF cannot be swapped. `authenticated`: select + update(status, review_note) only, RLS `is_admin()`, to `odobreno`/`vraceno` only. Bucket: PDF only, 25 MB, admin read (signed URL 15 min), writes service role only. No client personal data in the table. Check: `tadex-china-offers-test.sql` (rolls back).
