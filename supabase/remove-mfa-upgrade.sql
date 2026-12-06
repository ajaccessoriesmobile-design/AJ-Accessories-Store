-- Remove the application's AAL2/MFA database requirements.
-- Safe to run after supabase/auth-mfa-upgrade.sql. This restores the
-- original ownership/admin policies and does not delete customer data.

begin;

-- Restore the original administrator check: membership in admin_users only.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
  );
$$;

-- Restore profile and admin-membership access for signed-in owners/admins.
drop policy if exists "Profiles visible to owner and admins" on public.profiles;
create policy "Profiles visible to owner and admins" on public.profiles
for select to authenticated
using (id = auth.uid() or (select public.is_admin()));

drop policy if exists "Admin membership visible to self" on public.admin_users;
create policy "Admin membership visible to self" on public.admin_users
for select to authenticated
using (user_id = auth.uid());

-- Restore customer cart ownership.
drop policy if exists "Customers manage their own cart" on public.cart_items;
create policy "Customers manage their own cart" on public.cart_items
for all to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

-- Restore customer order visibility and admin order management.
drop policy if exists "Orders visible to owner and admins" on public.orders;
create policy "Orders visible to owner and admins" on public.orders
for select to authenticated
using (user_id = auth.uid() or (select public.is_admin()));

drop policy if exists "Admins update order status" on public.orders;
create policy "Admins update order status" on public.orders
for update to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists "Order items visible to order owner and admins" on public.order_items;
create policy "Order items visible to order owner and admins" on public.order_items
for select to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = order_id
      and (o.user_id = auth.uid() or (select public.is_admin()))
  )
);

-- Restore private payment-proof access without an AAL2 requirement.
drop policy if exists "Customers upload own payment proofs" on storage.objects;
create policy "Customers upload own payment proofs" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'payment-proofs'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Owners and admins read payment proofs" on storage.objects;
create policy "Owners and admins read payment proofs" on storage.objects
for select to authenticated
using (
  bucket_id = 'payment-proofs'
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
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or (select public.is_admin())
  )
);

-- Restore order-tracking history visibility to the order owner/admin.
drop policy if exists "Order tracking visible to owners and admins" on public.order_tracking_events;
create policy "Order tracking visible to owners and admins" on public.order_tracking_events
for select to authenticated
using (
  exists (
    select 1
    from public.orders o
    where o.id = order_id
      and (o.user_id = auth.uid() or (select public.is_admin()))
  )
);

-- Remove the trigger that rejected orders from AAL1 sessions.
drop trigger if exists enforce_aal2_for_order_insert on public.orders;
drop function if exists public.enforce_aal2_for_order_insert();

commit;
