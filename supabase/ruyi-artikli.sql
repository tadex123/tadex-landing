-- TADEX Hub · RUYI Artikli (28.11.2026). New tables + private Storage bucket. Idempotent.
-- Run in the Supabase SQL Editor before deploying the hub page /ruyi/ (not from the app).
-- Needs supabase/companies.sql first (profiles.companies).
--
-- Who may do what (RUYI side only; TADEX and STRONG never see these rows):
--   * read / add / edit  : approved hub member with the RUYI side (profiles.companies has 'ruyi') or admin
--   * status "odobreno"  : admin or a Direktor (any hub app role 'direktor')
--   * delete             : admin or a Direktor (Tadija and the director). Nobody else.
-- Storage keys are random: i/<item uuid>/<photo uuid>.jpg (+ -t.jpg thumbnail), f/<invoice uuid>/<uuid>.<ext>

-- ---------- helpers ----------
create or replace function public.hub_has_ruyi() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.approved
       and (p.is_admin or 'ruyi' = any (p.companies))
  );
$$;
revoke all on function public.hub_has_ruyi() from public, anon;
grant execute on function public.hub_has_ruyi() to authenticated;

create or replace function public.hub_ruyi_lead() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.approved
       and (p.is_admin or ('ruyi' = any (p.companies) and exists (
             select 1 from jsonb_each_text(coalesce(p.app_roles, '{}'::jsonb)) r where r.value = 'direktor')))
  );
$$;
revoke all on function public.hub_ruyi_lead() from public, anon;
grant execute on function public.hub_ruyi_lead() to authenticated;

-- ---------- supplier invoices ----------
create table if not exists public.ruyi_invoices (
  id uuid primary key default gen_random_uuid(),
  supplier text not null,
  invoice_no text,
  invoice_date date,
  note text,
  file_path text,
  file_name text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.ruyi_invoices drop constraint if exists ruyi_invoices_lengths;
alter table public.ruyi_invoices add constraint ruyi_invoices_lengths check (
  char_length(btrim(supplier)) between 1 and 120 and coalesce(char_length(invoice_no), 0) <= 60
  and coalesce(char_length(note), 0) <= 2000 and coalesce(char_length(file_name), 0) <= 200
);

-- ---------- articles ----------
create table if not exists public.ruyi_items (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  category text not null,
  price_km numeric(10,2),
  qty integer,
  supplier text,
  invoice_id uuid references public.ruyi_invoices(id) on delete set null,
  note text,
  status text not null default 'ceka_slike',
  created_by uuid default auth.uid(),
  updated_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ruyi_items drop constraint if exists ruyi_items_status;
alter table public.ruyi_items add constraint ruyi_items_status check (
  status in ('ceka_slike', 'novo', 'u_obradi', 'obradeno', 'odobreno')
);
alter table public.ruyi_items drop constraint if exists ruyi_items_values;
alter table public.ruyi_items add constraint ruyi_items_values check (
  char_length(btrim(code)) between 1 and 60 and char_length(btrim(name)) between 1 and 200
  and char_length(btrim(category)) between 1 and 60 and coalesce(char_length(supplier), 0) <= 120
  and coalesce(char_length(note), 0) <= 2000
  and (price_km is null or price_km between 0 and 1000000) and (qty is null or qty between 0 and 1000000)
);
-- Same supplier code once per supplier (codes stay as on the supplier invoice).
create unique index if not exists ruyi_items_code_uniq on public.ruyi_items (lower(btrim(code)), lower(coalesce(btrim(supplier), '')));
create index if not exists ruyi_items_updated_idx on public.ruyi_items (updated_at desc);

create or replace function public.ruyi_items_before_write() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  new.code := btrim(new.code);
  new.name := btrim(new.name);
  new.category := btrim(new.category);
  new.supplier := nullif(btrim(new.supplier), '');
  new.note := nullif(btrim(new.note), '');
  new.updated_at := now();
  new.updated_by := auth.uid();
  if new.status = 'odobreno' and (tg_op = 'INSERT' or old.status is distinct from 'odobreno') and not public.hub_ruyi_lead() then
    raise exception 'ruyi_odobreno_samo_direktor' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ruyi_items_before_write on public.ruyi_items;
create trigger ruyi_items_before_write before insert or update on public.ruyi_items
  for each row execute function public.ruyi_items_before_write();

-- ---------- photos ----------
create table if not exists public.ruyi_photos (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.ruyi_items(id) on delete cascade,
  kind text not null default 'original',
  path text not null unique,
  thumb_path text,
  sort integer not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.ruyi_photos drop constraint if exists ruyi_photos_kind;
alter table public.ruyi_photos add constraint ruyi_photos_kind check (kind in ('original', 'katalog', 'objava'));
alter table public.ruyi_photos drop constraint if exists ruyi_photos_path;
alter table public.ruyi_photos add constraint ruyi_photos_path check (
  path ~ '^i/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
  and (thumb_path is null or thumb_path ~ '^i/[0-9a-f-]{36}/[0-9a-f-]{36}-t\.jpg$')
);
create index if not exists ruyi_photos_item_idx on public.ruyi_photos (item_id, kind, sort);

-- ---------- RLS + grants ----------
alter table public.ruyi_invoices enable row level security;
alter table public.ruyi_items enable row level security;
alter table public.ruyi_photos enable row level security;
revoke all on public.ruyi_invoices, public.ruyi_items, public.ruyi_photos from anon, authenticated;
grant select, insert, update, delete on public.ruyi_invoices, public.ruyi_items, public.ruyi_photos to authenticated;

do $$
declare t text;
begin
  foreach t in array array['ruyi_invoices', 'ruyi_items', 'ruyi_photos'] loop
    execute format('drop policy if exists "%1$s: ruyi read" on public.%1$s', t);
    execute format('create policy "%1$s: ruyi read" on public.%1$s for select to authenticated using (public.hub_has_ruyi())', t);
    execute format('drop policy if exists "%1$s: ruyi insert" on public.%1$s', t);
    execute format('create policy "%1$s: ruyi insert" on public.%1$s for insert to authenticated with check (public.hub_has_ruyi())', t);
    execute format('drop policy if exists "%1$s: ruyi update" on public.%1$s', t);
    execute format('create policy "%1$s: ruyi update" on public.%1$s for update to authenticated using (public.hub_has_ruyi()) with check (public.hub_has_ruyi())', t);
    execute format('drop policy if exists "%1$s: ruyi delete" on public.%1$s', t);
    execute format('create policy "%1$s: ruyi delete" on public.%1$s for delete to authenticated using (public.hub_ruyi_lead())', t);
  end loop;
end $$;

-- ---------- Storage (private) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ruyi', 'ruyi', false, 15728640, array[
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ruyi files read" on storage.objects;
create policy "ruyi files read" on storage.objects for select to authenticated
  using (bucket_id = 'ruyi' and public.hub_has_ruyi());
drop policy if exists "ruyi files insert" on storage.objects;
create policy "ruyi files insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'ruyi' and public.hub_has_ruyi() and (
    name ~ '^i/[0-9a-f-]{36}/[0-9a-f-]{36}(-t)?\.(jpg|png|webp)$'
    or name ~ '^f/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|xlsx|xls|csv|jpg|png)$'));
drop policy if exists "ruyi files delete" on storage.objects;
create policy "ruyi files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'ruyi' and public.hub_ruyi_lead());
