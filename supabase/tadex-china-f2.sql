-- TADEX Hub · TADEX CHINA (faza 2): imenik dobavljača u Yiwuu + EXW ponude po artiklu + tečaj za kalkulaciju.
-- Vidi SAMO admin (Tadija): RLS public.is_admin(), anon nema ništa. Dnevnik piše postojeći trigger cn_log_change().
-- Bankovni račun dobavljača: svaki novi ili promijenjeni račun dobija status 'pending' (UPOZORENJE) i
-- postaje 'approved' samo preko public.cn_approve_bank(id), tj. Tadijinim klikom "Odobri račun".
-- Klijent ne može sam postaviti bank_status (trigger to odbija).

-- 1) Dobavljači
create table if not exists public.cn_suppliers (
  id uuid primary key default gen_random_uuid(),
  name_cn text not null default '' check (length(name_cn) <= 200),
  name_en text not null default '' check (length(name_en) <= 200),
  uscc text check (uscc is null or uscc ~ '^[0-9A-HJ-NP-RTUW-Y]{18}$'), -- 统一社会信用代码, 18 znakova
  market text not null default '' check (length(market) <= 200),   -- npr. Yiwu International Trade City, District 2
  stand text not null default '' check (length(stand) <= 100),     -- npr. 2-1-12345
  category text not null default '' check (length(category) <= 200),
  contact_name text not null default '' check (length(contact_name) <= 120),
  phone text not null default '' check (length(phone) <= 60),
  wechat text not null default '' check (length(wechat) <= 120),
  email text not null default '' check (length(email) <= 200),
  note text not null default '' check (length(note) <= 3000),
  bank_holder text not null default '' check (length(bank_holder) <= 200),
  bank_name text not null default '' check (length(bank_name) <= 200),
  bank_account text not null default '' check (length(bank_account) <= 80),
  bank_swift text not null default '' check (length(bank_swift) <= 20),
  bank_status text not null default 'none' check (bank_status in ('none','pending','approved')),
  bank_prev jsonb,                 -- zadnji ODOBRENI račun dok novi čeka odobrenje
  bank_approved_at timestamptz,
  bank_approved_by text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (length(name_cn) > 0 or length(name_en) > 0)
);

-- 2) EXW Yiwu ponude prodavača, po artiklu iz case-a
create table if not exists public.cn_quotes (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cn_cases(id) on delete cascade,
  item_id uuid not null references public.cn_case_items(id) on delete cascade,
  supplier_id uuid not null references public.cn_suppliers(id) on delete restrict,
  price numeric not null check (price > 0),                       -- cijena po jedinici, EXW Yiwu
  currency text not null default 'CNY' check (currency in ('CNY','USD')),
  moq numeric check (moq is null or moq > 0),
  pcs_per_carton numeric check (pcs_per_carton is null or pcs_per_carton > 0),
  carton_dims text not null default '' check (length(carton_dims) <= 60),   -- npr. 60×40×35 cm
  carton_kg numeric check (carton_kg is null or carton_kg > 0),
  lead_days int check (lead_days is null or lead_days between 0 and 365),
  valid_until date,
  fapiao boolean not null default false,
  source text not null default 'market' check (source in ('market','yiwugo','sourcing','wechat','other')),
  note text not null default '' check (length(note) <= 1000),
  chosen boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cn_quotes_case_idx on public.cn_quotes(case_id);
create index if not exists cn_quotes_item_idx on public.cn_quotes(item_id);
create index if not exists cn_quotes_supplier_idx on public.cn_quotes(supplier_id);
create unique index if not exists cn_quotes_one_chosen on public.cn_quotes(item_id) where chosen;

-- 3) Tečaj za kalkulaciju po case-u (RMB za 1 USD)
alter table public.cn_cases add column if not exists fx_usd_cny numeric check (fx_usd_cny is null or fx_usd_cny between 1 and 20);

-- 4) RLS
alter table public.cn_suppliers enable row level security;
alter table public.cn_quotes enable row level security;
revoke all on public.cn_suppliers, public.cn_quotes from anon, authenticated;
grant select, insert, update, delete on public.cn_suppliers, public.cn_quotes to authenticated;

drop policy if exists "cn_suppliers: admin" on public.cn_suppliers;
create policy "cn_suppliers: admin" on public.cn_suppliers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "cn_quotes: admin" on public.cn_quotes;
create policy "cn_quotes: admin" on public.cn_quotes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 5) Bankovni račun: promjena => 'pending' + upozorenje; odobrava samo cn_approve_bank()
create or replace function public.cn_supplier_bank() returns trigger language plpgsql set search_path = public as $$
declare
  has_bank boolean := (new.bank_holder || new.bank_name || new.bank_account || new.bank_swift) <> '';
  changed boolean;
begin
  if tg_op = 'INSERT' then
    new.bank_status := case when has_bank then 'pending' else 'none' end;
    new.bank_prev := null; new.bank_approved_at := null; new.bank_approved_by := null;
    return new;
  end if;
  changed := (new.bank_holder, new.bank_name, new.bank_account, new.bank_swift)
             is distinct from (old.bank_holder, old.bank_name, old.bank_account, old.bank_swift);
  if changed then
    new.bank_prev := case when old.bank_status = 'approved'
      then jsonb_build_object('bank_holder', old.bank_holder, 'bank_name', old.bank_name, 'bank_account', old.bank_account,
                              'bank_swift', old.bank_swift, 'approved_at', old.bank_approved_at, 'approved_by', old.bank_approved_by)
      else old.bank_prev end;
    new.bank_status := case when has_bank then 'pending' else 'none' end;
    new.bank_approved_at := null; new.bank_approved_by := null;
  elsif (new.bank_status, new.bank_approved_at, new.bank_approved_by, new.bank_prev)
        is distinct from (old.bank_status, old.bank_approved_at, old.bank_approved_by, old.bank_prev)
        and coalesce(current_setting('cn.approving', true), '') <> 'on' then
    raise exception 'Bankovni račun se odobrava samo preko "Odobri račun".' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.cn_supplier_bank() from public, anon, authenticated;

create or replace function public.cn_approve_bank(p_id uuid) returns public.cn_suppliers
language plpgsql security definer set search_path = public as $$
declare r public.cn_suppliers;
begin
  if not public.is_admin() then raise exception 'permission denied' using errcode = '42501'; end if;
  perform set_config('cn.approving', 'on', true);
  update public.cn_suppliers
     set bank_status = 'approved', bank_prev = null, bank_approved_at = now(),
         bank_approved_by = (select email from public.profiles where id = auth.uid())
   where id = p_id and bank_status = 'pending'
   returning * into r;
  perform set_config('cn.approving', '', true);
  if r.id is null then raise exception 'Nema računa koji čeka odobrenje.' using errcode = 'P0002'; end if;
  return r;
end $$;
revoke all on function public.cn_approve_bank(uuid) from public, anon;
grant execute on function public.cn_approve_bank(uuid) to authenticated;

-- 6) Ponuda mora pripadati artiklu istog case-a
create or replace function public.cn_quote_check() returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from public.cn_case_items i where i.id = new.item_id and i.case_id = new.case_id) then
    raise exception 'Artikl ne pripada ovom case-u.' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.cn_quote_check() from public, anon, authenticated;

drop trigger if exists cn_suppliers_bank on public.cn_suppliers;
create trigger cn_suppliers_bank before insert or update on public.cn_suppliers for each row execute function public.cn_supplier_bank();
drop trigger if exists cn_quotes_check on public.cn_quotes;
create trigger cn_quotes_check before insert or update on public.cn_quotes for each row execute function public.cn_quote_check();
drop trigger if exists cn_suppliers_log on public.cn_suppliers;
create trigger cn_suppliers_log after insert or update or delete on public.cn_suppliers for each row execute function public.cn_log_change();
drop trigger if exists cn_quotes_log on public.cn_quotes;
create trigger cn_quotes_log after insert or update or delete on public.cn_quotes for each row execute function public.cn_log_change();
create index if not exists cn_log_entity_idx on public.cn_log(entity, entity_id, at desc);

-- 7) Agent za ponude (zakazani zadatak "agent-ponude", 08.12.) piše cn_cases / cn_case_items / cn_suppliers (bez banke) /
--    cn_quotes / cn_log (actor_email 'agent-ponude') sa service role. Izvori ponuda prošireni; link i slika proizvoda.
--    note u cn_quotes sadrži 'POTVRĐENO' ili 'OKVIRNO' (UI to prikazuje kao oznaku). Migracija tadex_china_f2_agent.
alter table public.cn_quotes drop constraint if exists cn_quotes_source_check;
alter table public.cn_quotes add constraint cn_quotes_source_check
  check (source in ('market','yiwugo','1688','alibaba','wechat','email','sourcing','other'));
alter table public.cn_quotes add column if not exists product_url text check (product_url is null or (length(product_url) <= 1000 and product_url ~* '^https?://'));
alter table public.cn_quotes add column if not exists image_url text check (image_url is null or (length(image_url) <= 1000 and image_url ~* '^https?://'));
