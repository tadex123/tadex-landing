-- TADEX CHINA · PDF ponude kupcima u case fileu (Tadija 11.12.2026: „može da prvo pregledam i da ih mogu vidjeti u tadex hub“).
-- Projekt tadex-hub (ichcxptnnzakwzlmixvk). Migracija: tadex_china_offers. Primijeniti TEK uz Tadijino „da“.
--
-- Tok:
--   1) agent-ponude napravi PDF (ponuda-pdf.py) i pokrene tools/hub-ponuda-upload.mjs (service role):
--      PDF ide u privatni bucket cn-ponude/<case_id>/<PRO-broj>.pdf, red u cn_offers sa statusom ceka_pregled.
--   2) Hub (samo admin): crvena zastavica „Treba tvoju reakciju“, dugmad „Odobri slanje“ / „Vrati na doradu“.
--      Komentar ide i u cn_case_comments (kind uputa), agent ga čita u sljedećem krugu.
--   3) Agent šalje kupcu SAMO ponudu sa statusom odobreno, pa je označi poslano (baza odbija poslano bez odobrenja).
--   Vraćena ponuda: agent je ispravi i učita ponovo pod istim brojem -> opet ceka_pregled.
-- Bez ličnih podataka kupca u ovoj tabeli (ime/email kupca su samo u samom PDF-u).

-- 1) Ponude
create table if not exists public.cn_offers (
  id            uuid primary key default gen_random_uuid(),
  case_id       uuid not null references public.cn_cases(id) on delete cascade,
  number        text not null unique check (number ~ '^PRO-(TEST|[0-9]{4})-[0-9]{4}$'),
  amount        numeric(14,2) check (amount is null or amount >= 0),
  currency      text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  valid_until   date,
  status        text not null default 'ceka_pregled' check (status in ('ceka_pregled', 'odobreno', 'vraceno', 'poslano')),
  storage_path  text not null check (storage_path ~ '^[0-9a-f-]{36}/PRO-(TEST|[0-9]{4})-[0-9]{4}\.pdf$'),
  file_size     integer check (file_size is null or file_size between 1 and 26214400),
  review_note   text check (review_note is null or char_length(review_note) <= 2000),
  reviewed_at   timestamptz,
  reviewed_by   text check (reviewed_by is null or char_length(reviewed_by) <= 200),
  sent_at       timestamptz,
  created_by    text not null default 'agent-ponude' check (char_length(created_by) <= 200),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists cn_offers_case on public.cn_offers (case_id, created_at desc);
create index if not exists cn_offers_open on public.cn_offers (status) where status in ('ceka_pregled', 'odobreno');

-- 2) Pravila statusa (vrijede i za service role, tj. i za agenta):
--    insert samo kao ceka_pregled; ceka_pregled -> odobreno | vraceno; odobreno -> poslano | vraceno;
--    vraceno -> ceka_pregled (nova verzija PDF-a); poslano je konačno. Pregled i slanje se bilježe sami.
create or replace function public.cn_offer_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text := (select email from public.profiles where id = auth.uid());
begin
  if tg_op = 'INSERT' then
    if new.status <> 'ceka_pregled' then raise exception 'Nova ponuda mora čekati pregled (ceka_pregled).'; end if;
    new.reviewed_at := null; new.reviewed_by := null; new.sent_at := null;
    return new;
  end if;
  if new.number <> old.number or new.case_id <> old.case_id then raise exception 'Broj i predmet ponude se ne mijenjaju.'; end if;
  if new.status is distinct from old.status then
    if not ((old.status = 'ceka_pregled' and new.status in ('odobreno', 'vraceno'))
         or (old.status = 'odobreno' and new.status in ('poslano', 'vraceno'))
         or (old.status = 'vraceno' and new.status = 'ceka_pregled')) then
      raise exception 'Nedozvoljen prelaz statusa ponude: % -> %', old.status, new.status;
    end if;
    if new.status in ('odobreno', 'vraceno') then
      new.reviewed_at := now(); new.reviewed_by := coalesce(who, new.reviewed_by, 'hub');
    elsif new.status = 'poslano' then
      new.sent_at := coalesce(new.sent_at, now());
    elsif new.status = 'ceka_pregled' then
      new.reviewed_at := null; new.reviewed_by := null; new.sent_at := null;
    end if;
  else
    -- Isti status: PDF i iznos smije mijenjati samo agent dok ponuda čeka pregled.
    if old.status <> 'ceka_pregled' and (new.storage_path, new.amount, new.currency, new.valid_until) is distinct from (old.storage_path, old.amount, old.currency, old.valid_until) then
      raise exception 'Ponuda % je %: PDF se ne mijenja.', old.number, old.status;
    end if;
    if new.sent_at is distinct from old.sent_at and new.status <> 'poslano' then raise exception 'Vrijeme slanja samo uz status poslano.'; end if;
  end if;
  return new;
end $$;
revoke all on function public.cn_offer_status() from public, anon, authenticated;

drop trigger if exists cn_offers_status on public.cn_offers;
create trigger cn_offers_status before insert or update on public.cn_offers for each row execute function public.cn_offer_status();
drop trigger if exists cn_offers_touch on public.cn_offers;
create trigger cn_offers_touch before update on public.cn_offers for each row execute function public.cn_touch();
drop trigger if exists cn_offers_log on public.cn_offers;
create trigger cn_offers_log after insert or update or delete on public.cn_offers for each row execute function public.cn_log_change();

-- 3) Pristup: samo admin čita i odlučuje (status + komentar); upis i PDF samo service role (agent).
alter table public.cn_offers enable row level security;
revoke all on public.cn_offers from anon, authenticated;
grant select on public.cn_offers to authenticated;
grant update (status, review_note) on public.cn_offers to authenticated;
drop policy if exists "cn_offers: admin read" on public.cn_offers;
create policy "cn_offers: admin read" on public.cn_offers for select to authenticated using (public.is_admin());
drop policy if exists "cn_offers: admin review" on public.cn_offers;
create policy "cn_offers: admin review" on public.cn_offers for update to authenticated
  using (public.is_admin()) with check (public.is_admin() and status in ('odobreno', 'vraceno'));

-- 4) Privatni bucket za PDF (25 MB, samo PDF). Admin čita (signed URL), piše samo service role.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cn-ponude', 'cn-ponude', false, 26214400, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "cn ponude admin read" on storage.objects;
create policy "cn ponude admin read" on storage.objects for select to authenticated
  using (bucket_id = 'cn-ponude' and public.is_admin());

comment on table public.cn_offers is 'PDF ponude kupcima (agent-ponude). Šalje se samo status odobreno; Tadija odobrava u Hubu. PDF u bucketu cn-ponude.';
