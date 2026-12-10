-- TADEX Hub · TADEX CHINA: jedan imenik "Dobavljači" za sve izvore (tržnica, 1688, Alibaba, Yiwugo, Made-in-China, WeChat, email).
-- Unazad kompatibilno: samo nove kolone s default vrijednostima. agent-ponude i stari upisi rade bez izmjena.
-- Bankovna polja (bank_*) i njihov trigger/odobrenje se NE diraju.
--
-- links: niz izvora na internetu, npr.
--   [{"kind":"1688","url":"https://shop123.1688.com","name":"Radnja X","type":"tvornica","rating":"4.8","years":6}]
-- kind ∈ 1688 | alibaba | yiwugo | made_in_china | other. Tržnica, WeChat i email ostaju u postojećim kolonama
-- (market = hala/distrikt, stand, entrance = ulaz; wechat; email), pa jedan dobavljač ima sve izvore u jednom redu.

create or replace function public.cn_valid_supplier_links(j jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(j) = 'array' and jsonb_array_length(j) <= 12 and length(j::text) <= 8000
    and not exists (
      select 1 from jsonb_array_elements(j) e
      where jsonb_typeof(e) <> 'object'
         or coalesce(e->>'kind','') not in ('1688','alibaba','yiwugo','made_in_china','other')
         or length(coalesce(e->>'url','')) > 500
         or (coalesce(e->>'url','') <> '' and coalesce(e->>'url','') !~* '^https?://[^\s]+$')
         or length(coalesce(e->>'name','')) > 200
         or coalesce(e->>'type','') not in ('','tvornica','trgovac')
         or length(coalesce(e->>'rating','')) > 40
         or (e ? 'years' and e->'years' <> 'null'::jsonb and (jsonb_typeof(e->'years') <> 'number' or (e->>'years')::numeric not between 0 and 100))
    )
$$;

alter table public.cn_suppliers
  add column if not exists links jsonb not null default '[]'::jsonb,
  add column if not exists supplier_type text not null default '',
  add column if not exists verified boolean not null default false,
  add column if not exists entrance text not null default '';

alter table public.cn_suppliers drop constraint if exists cn_suppliers_links_check;
alter table public.cn_suppliers add constraint cn_suppliers_links_check check (public.cn_valid_supplier_links(links));
alter table public.cn_suppliers drop constraint if exists cn_suppliers_type_check;
alter table public.cn_suppliers add constraint cn_suppliers_type_check check (supplier_type in ('','tvornica','trgovac'));
alter table public.cn_suppliers drop constraint if exists cn_suppliers_entrance_check;
alter table public.cn_suppliers add constraint cn_suppliers_entrance_check check (length(entrance) <= 60);

-- Izvor ponude: dodaj Made-in-China (postojeće vrijednosti ostaju).
alter table public.cn_quotes drop constraint if exists cn_quotes_source_check;
alter table public.cn_quotes add constraint cn_quotes_source_check
  check (source in ('market','yiwugo','1688','alibaba','made_in_china','wechat','email','sourcing','other'));

create index if not exists cn_quotes_supplier_created_idx on public.cn_quotes(supplier_id, created_at desc);
