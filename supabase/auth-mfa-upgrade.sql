begin;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false)
    and exists (
      select 1
      from public.admin_users
      where user_id = auth.uid()
    );
$$;

drop policy if exists "Profiles visible to owner and admins" on public.profiles;
create policy "Profiles visible to owner and admins" on public.profiles
for select to authenticated
using (
  auth.jwt()->>'aal' = 'aal2'
  and (id = auth.uid() or (select public.is_admin()))
);

drop policy if exists "Admin membership visible to self" on public.admin_users;
create policy "Admin membership visible to self" on public.admin_users
for select to authenticated
using (user_id = auth.uid() and auth.jwt()->>'aal' = 'aal2');

drop policy if exists "Customers manage their own cart" on public.cart_items;
create policy "Customers manage their own cart" on public.cart_items
for all to authenticated
using (user_id = auth.uid() and auth.jwt()->>'aal' = 'aal2')
with check (user_id = auth.uid() and auth.jwt()->>'aal' = 'aal2');

drop policy if exists "Orders visible to owner and admins" on public.orders;
create policy "Orders visible to owner and admins" on public.orders
for select to authenticated
using (
  auth.jwt()->>'aal' = 'aal2'
  and (user_id = auth.uid() or (select public.is_admin()))
);

drop policy if exists "Admins update order status" on public.orders;
create policy "Admins update order status" on public.orders
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists "Order items visible to order owner and admins" on public.order_items;
create policy "Order items visible to order owner and admins" on public.order_items
for select to authenticated
using (
  auth.jwt()->>'aal' = 'aal2'
  and exists (
    select 1 from public.orders o
    where o.id = order_id
      and (o.user_id = auth.uid() or (select public.is_admin()))
  )
);

drop policy if exists "Customers upload own payment proofs" on storage.objects;
create policy "Customers upload own payment proofs" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'payment-proofs'
  and (storage.foldername(name))[1] = auth.uid()::text
  and auth.jwt()->>'aal' = 'aal2'
);

drop policy if exists "Owners and admins read payment proofs" on storage.objects;
create policy "Owners and admins read payment proofs" on storage.objects
for select to authenticated
using (
  bucket_id = 'payment-proofs'
  and auth.jwt()->>'aal' = 'aal2'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or (select public.is_admin())
  )
);

drop policy if exists "Owners and admins remove payment proofs" on storage.objects;
create policy "Owners and admins remove payment proofs" on storage.objects
for delete to authenticated
using (
  bucket_id = 'payment-proofs'
  and auth.jwt()->>'aal' = 'aal2'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or (select public.is_admin())
  )
);

drop policy if exists "Order tracking visible to owners and admins" on public.order_tracking_events;
create policy "Order tracking visible to owners and admins" on public.order_tracking_events
for select to authenticated
using (
  auth.jwt()->>'aal' = 'aal2'
  and exists (
    select 1
    from public.orders o
    where o.id = order_id
      and (o.user_id = auth.uid() or (select public.is_admin()))
  )
);

create or replace function public.enforce_aal2_for_order_insert()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
    and coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' then
    raise exception 'Complete authenticator verification before placing an order.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_aal2_for_order_insert on public.orders;
create trigger enforce_aal2_for_order_insert
before insert on public.orders
for each row execute function public.enforce_aal2_for_order_insert();

commit;
