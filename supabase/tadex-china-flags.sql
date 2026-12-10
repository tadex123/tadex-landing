-- TADEX CHINA · "Treba tvoju reakciju" (crvena zastavica) + Tadijini komentari i upute po predmetu (10.12.2026).
-- Project tadex-clients (next to wa_*). ONE place for every flag: the WhatsApp router and agent-ponude raise it on
-- wa_conversations, the Hub (Edge Function hub-china-write, admin-checked) clears it with the "Riješeno" button.
-- Browsers never touch these columns or the table directly: RLS on, no policies, anon/authenticated revoked.
-- Idempotent.

-- 1) Flag on the conversation
alter table public.wa_conversations add column if not exists needs_tadija boolean not null default false;
alter table public.wa_conversations add column if not exists needs_reason text;
alter table public.wa_conversations add column if not exists needs_since timestamptz;
alter table public.wa_conversations add column if not exists needs_source text;
alter table public.wa_conversations add column if not exists needs_resolved_at timestamptz;
alter table public.wa_conversations add column if not exists needs_resolved_by text;
alter table public.wa_conversations drop constraint if exists wa_conversations_needs_reason_len;
alter table public.wa_conversations add constraint wa_conversations_needs_reason_len check (needs_reason is null or char_length(needs_reason) <= 300);
alter table public.wa_conversations drop constraint if exists wa_conversations_needs_source_chk;
alter table public.wa_conversations add constraint wa_conversations_needs_source_chk
  check (needs_source is null or needs_source in ('router', 'agent-ponude', 'hub'));
create index if not exists wa_conversations_needs_tadija on public.wa_conversations (needs_since) where needs_tadija;

-- Raise (or refresh) the flag. An already raised flag keeps its oldest needs_since; the reason is the latest one.
create or replace function public.wa_flag_tadija(p_conv uuid, p_reason text, p_source text default 'router')
returns void language sql security invoker set search_path = public as $$
  update public.wa_conversations
     set needs_tadija = true,
         needs_reason = left(nullif(btrim(p_reason), ''), 300),
         needs_source = case when p_source in ('router', 'agent-ponude', 'hub') then p_source else 'router' end,
         needs_since  = case when needs_tadija and needs_since is not null then needs_since else now() end
   where id = p_conv;
$$;
revoke all on function public.wa_flag_tadija(uuid, text, text) from public, anon, authenticated;
grant execute on function public.wa_flag_tadija(uuid, text, text) to service_role;

-- 2) Tadija's comments and instructions from the Hub (history). An 'uputa' is ALSO appended to
--    wa_conversations.tadija_notes by hub-china-write, which the router already reads as an internal note.
create table if not exists public.wa_tadija_comments (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  kind            text not null check (kind in ('komentar', 'uputa')),
  body            text not null check (char_length(btrim(body)) between 1 and 2000),
  author          text check (char_length(author) <= 200),
  resolved_flag   boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists wa_tadija_comments_conv on public.wa_tadija_comments (conversation_id, created_at desc);
alter table public.wa_tadija_comments enable row level security;
revoke all on public.wa_tadija_comments from anon, authenticated;
grant select, insert on public.wa_tadija_comments to service_role;

comment on table public.wa_tadija_comments is
  'Tadija''s comments (komentar) and AI instructions (uputa) per conversation, written from the Hub. Never shown to the client. Service role only.';
comment on column public.wa_conversations.needs_tadija is
  'Red flag "Treba tvoju reakciju" in the Hub. Raised by router / agent-ponude via wa_flag_tadija(), cleared by the Hub (Riješeno).';
