-- TADEX Hub · TADEX CHINA (faza 1): case file po klijentu s WhatsAppa +1.
-- Vidi SAMO admin (Tadija). Svaka tabela: RLS + politike public.is_admin(); anon nema ništa.
-- WhatsApp podaci (kontakt, razgovor, lead) se NE kopiraju ovdje: čitaju se iz projekta tadex-clients
-- preko Edge Function hub-china-read (supabase/functions/hub-china-read), koja provjerava is_admin u Hubu.
-- Ovdje je samo ono što Tadija doda: ručni status (plaćeno / isporučeno …), napomena, artikli, dnevnik.

-- 1) Case po klijentu (ključ = wa_conversations.id iz tadex-clients)
create table if not exists public.cn_cases (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null unique,
  status text check (status in ('novi','ponuda','spreman','placeno','isporuceno','izgubljen')), -- null = automatski iz WhatsAppa
  note text not null default '' check (length(note) <= 5000),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) Artikli i količine u case-u (dopuna onoga što je AI zapisao)
create table if not exists public.cn_case_items (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cn_cases(id) on delete cascade,
  product text not null check (length(product) between 1 and 300),
  quantity numeric check (quantity is null or quantity > 0),
  unit text not null default 'kom' check (length(unit) <= 20),
  note text not null default '' check (length(note) <= 1000),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cn_case_items_case_idx on public.cn_case_items(case_id);

-- 3) Dnevnik: piše ga samo trigger (klijent nema insert/update/delete)
create table if not exists public.cn_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_email text,
  entity text not null,
  entity_id uuid,
  case_id uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists cn_log_case_idx on public.cn_log(case_id, at desc);

-- 4) RLS
alter table public.cn_cases enable row level security;
alter table public.cn_case_items enable row level security;
alter table public.cn_log enable row level security;

revoke all on public.cn_cases, public.cn_case_items, public.cn_log from anon, authenticated;
grant select, insert, update, delete on public.cn_cases, public.cn_case_items to authenticated;
grant select on public.cn_log to authenticated;

drop policy if exists "cn_cases: admin" on public.cn_cases;
create policy "cn_cases: admin" on public.cn_cases for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "cn_case_items: admin" on public.cn_case_items;
create policy "cn_case_items: admin" on public.cn_case_items for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists "cn_log: admin read" on public.cn_log;
create policy "cn_log: admin read" on public.cn_log for select to authenticated
  using (public.is_admin());

-- 5) updated_at + dnevnik
create or replace function public.cn_touch() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function public.cn_touch() from public, anon, authenticated;

create or replace function public.cn_log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  changed jsonb := '{}'::jsonb;
  k text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(r) loop
      if k not in ('updated_at','created_at') and (r->k) is distinct from (o->k) then
        changed := changed || jsonb_build_object(k, jsonb_build_object('prije', o->k, 'poslije', r->k));
      end if;
    end loop;
    if changed = '{}'::jsonb then return new; end if;
  else
    changed := r - 'created_at' - 'updated_at' - 'created_by';
  end if;
  insert into public.cn_log(actor, actor_email, entity, entity_id, case_id, action, detail)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()), tg_table_name,
          (r->>'id')::uuid, coalesce((r->>'case_id')::uuid, case when tg_table_name = 'cn_cases' then (r->>'id')::uuid end),
          lower(tg_op), changed);
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function public.cn_log_change() from public, anon, authenticated;

drop trigger if exists cn_cases_touch on public.cn_cases;
create trigger cn_cases_touch before update on public.cn_cases for each row execute function public.cn_touch();
drop trigger if exists cn_case_items_touch on public.cn_case_items;
create trigger cn_case_items_touch before update on public.cn_case_items for each row execute function public.cn_touch();
drop trigger if exists cn_cases_log on public.cn_cases;
create trigger cn_cases_log after insert or update or delete on public.cn_cases for each row execute function public.cn_log_change();
drop trigger if exists cn_case_items_log on public.cn_case_items;
create trigger cn_case_items_log after insert or update or delete on public.cn_case_items for each row execute function public.cn_log_change();
