-- TADEX CHINA · "Emailovi" tab: one read-only log for three mailboxes (project tadex-clients).
-- Extends team_emails (still the only mail table): mailbox = which address the mail went through,
-- kind = who the other side is. The Upiti tab keeps reading only mailbox 'team' + kind 'kupac'.
-- Still metadata + a 1–2 sentence summary only: no body, no attachments. Service role only (RLS on, no policies).
alter table public.team_emails
  add column if not exists mailbox text not null default 'team',
  add column if not exists kind    text not null default 'kupac';
alter table public.team_emails drop constraint if exists team_emails_mailbox_check;
alter table public.team_emails add constraint team_emails_mailbox_check check (mailbox in ('team', 'tadija', 'sourcing'));
alter table public.team_emails drop constraint if exists team_emails_kind_check;
alter table public.team_emails add constraint team_emails_kind_check check (kind in ('kupac', 'dobavljac', 'partner', 'ostalo'));
-- Last line of defence for tadija@: no long digit runs (account / card numbers, codes) in the stored summary or subject.
alter table public.team_emails drop constraint if exists team_emails_no_numbers;
alter table public.team_emails add constraint team_emails_no_numbers
  check (coalesce(summary, '') !~ '[0-9]{8,}' and coalesce(subject, '') !~ '[0-9]{8,}');
create index if not exists team_emails_mailbox_at on public.team_emails (mailbox, at desc);

comment on table public.team_emails is
  'Mail metadata + short summary from tadija@, team@ and sourcing@ (read-only Gmail sync). mailbox/kind; Upiti uses team+kupac. No attachments or full text. Service role only.';
