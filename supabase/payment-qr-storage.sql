begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-qr',
  'payment-qr',
  true,
  20971520,
  array['image/*']::text[]
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Admins upload payment QR images" on storage.objects;
create policy "Admins upload payment QR images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'payment-qr'
  and name like 'qr/%'
  and (select public.is_admin())
);

drop policy if exists "Admins remove payment QR images" on storage.objects;
create policy "Admins remove payment QR images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'payment-qr'
  and name like 'qr/%'
  and (select public.is_admin())
);

commit;
