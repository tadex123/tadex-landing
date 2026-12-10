-- TADEX CHINA · Ručni upiti (10.12.2026): predmet bez WhatsApp razgovora (projekt, upit preko Tadije, maila, telefona).
-- Project tadex-hub. Backward compatible and idempotent: every existing case stays kind = 'whatsapp' with its conversation_id.
-- A manual case has no conversation_id and carries only a short internal label (firma / projekt), never the client's personal data.
-- Its red flag and Tadija's comments live here (WhatsApp cases keep theirs on wa_conversations in tadex-clients).
-- Ponuda iz ručnog upita ide Tadiji, nikad automatski kupcu.

-- 1) Kind + label; conversation_id optional (UNIQUE stays, several NULLs are allowed)
alter table public.cn_cases add column if not exists kind text not null default 'whatsapp';
alter table public.cn_cases add column if not exists client_label text;
alter table public.cn_cases alter column conversation_id drop not null;
alter table public.cn_cases drop constraint if exists cn_cases_kind_chk;
alter table public.cn_cases add constraint cn_cases_kind_chk check (
  (kind = 'whatsapp' and conversation_id is not null)
  or (kind = 'rucni' and conversation_id is null and char_length(btrim(coalesce(client_label, ''))) between 2 and 120));

-- 2) Red flag "Treba tvoju reakciju" for manual cases (agent-ponude raises it, the Hub clears it with "Riješeno")
alter table public.cn_cases add column if not exists needs_tadija boolean not null default false;
alter table public.cn_cases add column if not exists needs_reason text;
alter table public.cn_cases add column if not exists needs_since timestamptz;
alter table public.cn_cases add column if not exists needs_source text;
alter table public.cn_cases add column if not exists needs_resolved_at timestamptz;
alter table public.cn_cases drop constraint if exists cn_cases_needs_chk;
alter table public.cn_cases add constraint cn_cases_needs_chk check (
  (needs_reason is null or char_length(needs_reason) <= 300)
  and (needs_source is null or needs_source in ('agent-ponude', 'hub', 'tadija')));
create index if not exists cn_cases_rucni on public.cn_cases (updated_at desc) where kind = 'rucni';

-- 3) Tadija's comments / instructions to agent-ponude on a manual case (history; the client never sees them)
create table if not exists public.cn_case_comments (
  id            uuid primary key default gen_random_uuid(),
  case_id       uuid not null references public.cn_cases(id) on delete cascade,
  kind          text not null check (kind in ('komentar', 'uputa')),
  body          text not null check (char_length(btrim(body)) between 1 and 2000),
  author        text check (char_length(author) <= 200),
  resolved_flag boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists cn_case_comments_case on public.cn_case_comments (case_id, created_at desc);
alter table public.cn_case_comments enable row level security;
revoke all on public.cn_case_comments from anon, authenticated;
grant select, insert on public.cn_case_comments to authenticated;
drop policy if exists "cn_case_comments: admin" on public.cn_case_comments;
create policy "cn_case_comments: admin" on public.cn_case_comments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

comment on column public.cn_cases.kind is 'whatsapp = case of a WhatsApp +1 conversation; rucni = manual inquiry without a conversation (Ručni upiti).';
comment on column public.cn_cases.client_label is 'Manual cases only: short internal label (firma / projekt), no personal data.';
comment on table public.cn_case_comments is 'Tadija''s comments and instructions to agent-ponude on manual cases (Ručni upiti). Admin only.';

-- Agent-ponude, manual case (example):
--   insert into cn_cases(kind, client_label, status, note) values ('rucni', 'Panorama Hills', 'ponuda', 'Panorama Hills – projekt (ručni upit) …');
--   raise the flag: update cn_cases set needs_tadija = true, needs_reason = '…', needs_source = 'agent-ponude',
--                     needs_since = coalesce(case when needs_tadija then needs_since end, now()) where id = …;
