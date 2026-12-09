-- TADEX CHINA · team@ mail log for the Hub "Upiti" tab (project tadex-clients, next to wa_*).
-- Only metadata + a 1–2 sentence summary of each mail that team@tadexchina.com sent to a client or got from one.
-- No attachments, no full body. Written by the read-only Gmail sync (tools/team-mail-sync), read by the
-- hub-china-read Edge Function with the service role. Browsers never touch this table (RLS on, no policies, no grants).
create table if not exists public.team_emails (
  id                uuid primary key default gen_random_uuid(),
  gmail_id          text not null unique,
  thread_id         text not null,
  direction         text not null check (direction in ('in', 'out')),
  counterpart_email text not null check (counterpart_email = lower(counterpart_email) and counterpart_email like '%@%'),
  counterpart_name  text check (char_length(counterpart_name) <= 200),
  subject           text check (char_length(subject) <= 300),
  summary           text check (char_length(summary) <= 400),
  at                timestamptz not null,
  contact_id        uuid references public.wa_contacts(id) on delete set null,
  created_at        timestamptz not null default now()
);
create index if not exists team_emails_counterpart_at on public.team_emails (counterpart_email, at desc);
create index if not exists team_emails_contact on public.team_emails (contact_id) where contact_id is not null;
create index if not exists team_emails_at on public.team_emails (at desc);

alter table public.team_emails enable row level security;
revoke all on public.team_emails from anon, authenticated;

comment on table public.team_emails is
  'team@tadexchina.com mail metadata + short summary per client (read-only Gmail sync). No attachments or full text. Service role only.';
