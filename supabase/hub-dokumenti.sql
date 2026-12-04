-- Dokumenti (Hub page /dokumenti/): private Storage bucket for staff documents (PDF guides, supplier forms).
-- Read: every approved hub member (the page makes short-lived signed URLs: open/download 1 h, "copy link" 7 days).
-- Write: admins only (the page has a "Zamijeni fajl" button for admins; the file list itself is in dokumenti/data.js).
-- Object keys are fixed ASCII paths, e.g. uvoz-iz-kine/supplier-information-request-en-cn.pdf.
-- Browser traffic goes through tadexhub.com/sb (proxy). Run once in the SQL editor (idempotent).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hub-dokumenti', 'hub-dokumenti', false, 26214400, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.hub_is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.approved from public.profiles p where p.id = auth.uid()), false);
$$;
revoke all on function public.hub_is_approved() from public, anon;
grant execute on function public.hub_is_approved() to authenticated;

drop policy if exists "hub dokumenti read" on storage.objects;
create policy "hub dokumenti read" on storage.objects for select to authenticated
  using (bucket_id = 'hub-dokumenti' and public.hub_is_approved());
drop policy if exists "hub dokumenti insert" on storage.objects;
create policy "hub dokumenti insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'hub-dokumenti' and public.is_admin() and name ~ '^[a-z0-9-]+/[a-z0-9-]+\.pdf$');
drop policy if exists "hub dokumenti update" on storage.objects;
create policy "hub dokumenti update" on storage.objects for update to authenticated
  using (bucket_id = 'hub-dokumenti' and public.is_admin())
  with check (bucket_id = 'hub-dokumenti' and public.is_admin() and name ~ '^[a-z0-9-]+/[a-z0-9-]+\.pdf$');
drop policy if exists "hub dokumenti delete" on storage.objects;
create policy "hub dokumenti delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hub-dokumenti' and public.is_admin());
