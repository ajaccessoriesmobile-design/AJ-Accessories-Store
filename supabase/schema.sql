create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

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

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert or update of email on auth.users
for each row execute procedure public.create_profile_for_new_user();

insert into public.profiles (id, email)
select id, email from auth.users where email is not null
on conflict (id) do update set email = excluded.email;

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  image_url text not null default '',
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  category_slug text references public.categories(slug) on update cascade on delete set null,
  price_pkr numeric(10, 2) check (price_pkr is null or price_pkr >= 0),
  stock integer not null default 0 check (stock >= 0),
  image_url text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.site_content (
  key text primary key,
  value text not null default '',
  is_public boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  image_url text not null default '',
  is_active boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.cart_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  total_pkr numeric(10, 2) not null check (total_pkr >= 0),
  payment_method text not null check (payment_method = 'manual_online'),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'approved', 'rejected')),
  order_status text not null default 'awaiting_payment' check (order_status in ('awaiting_payment', 'processing', 'cancelled')),
  payment_reference text not null default '',
  shipping_name text not null,
  shipping_phone text not null,
  shipping_address text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name text not null,
  image_url text not null default '',
  unit_price_pkr numeric(10, 2) not null check (unit_price_pkr >= 0),
  quantity integer not null check (quantity > 0)
);

create index if not exists cart_items_user_id_idx on public.cart_items(user_id);
create index if not exists orders_user_id_created_at_idx on public.orders(user_id, created_at desc);
create index if not exists order_items_order_id_idx on public.order_items(order_id);
create index if not exists products_active_idx on public.products(is_active, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
before update on public.products
for each row execute procedure public.set_updated_at();

drop trigger if exists site_content_set_updated_at on public.site_content;
create trigger site_content_set_updated_at
before update on public.site_content
for each row execute procedure public.set_updated_at();

create or replace function public.place_order(
  p_shipping_name text,
  p_shipping_phone text,
  p_shipping_address text,
  p_payment_reference text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_item record;
  v_total numeric(10, 2) := 0;
  v_items jsonb := '[]'::jsonb;
  v_order_id uuid;
begin
  if v_user_id is null then
    raise exception 'Sign in is required to place an order.';
  end if;
  if length(trim(coalesce(p_shipping_name, ''))) < 2
    or length(trim(coalesce(p_shipping_phone, ''))) < 5
    or length(trim(coalesce(p_shipping_address, ''))) < 8 then
    raise exception 'Enter a valid name, phone number, and delivery address.';
  end if;
  if length(trim(p_shipping_name)) > 120
    or length(trim(p_shipping_phone)) > 40
    or length(trim(p_shipping_address)) > 500
    or length(trim(coalesce(p_payment_reference, ''))) > 200 then
    raise exception 'One or more order fields are too long.';
  end if;
  if not exists (select 1 from public.cart_items where user_id = v_user_id) then
    raise exception 'Your cart is empty.';
  end if;

  for v_item in
    select ci.product_id, ci.quantity, p.name, p.price_pkr, p.stock, p.is_active, p.image_url
    from public.cart_items ci
    join public.products p on p.id = ci.product_id
    where ci.user_id = v_user_id
    order by p.id
    for update of ci, p
  loop
    if not v_item.is_active or v_item.price_pkr is null or v_item.price_pkr <= 0 then
      raise exception 'A cart item is unavailable or has no confirmed price.';
    end if;
    if v_item.stock < v_item.quantity then
      raise exception 'There is not enough stock for %.', v_item.name;
    end if;
    v_total := v_total + (v_item.price_pkr * v_item.quantity);
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'product_id', v_item.product_id,
      'quantity', v_item.quantity,
      'product_name', v_item.name,
      'unit_price_pkr', v_item.price_pkr,
      'image_url', v_item.image_url
    ));
  end loop;

  insert into public.orders (
    user_id, total_pkr, payment_method, payment_reference,
    shipping_name, shipping_phone, shipping_address
  )
  values (
    v_user_id, v_total, 'manual_online', trim(coalesce(p_payment_reference, '')),
    trim(p_shipping_name), trim(p_shipping_phone), trim(p_shipping_address)
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, product_id, product_name, image_url, unit_price_pkr, quantity)
  select v_order_id, item.product_id, item.product_name, item.image_url, item.unit_price_pkr, item.quantity
  from jsonb_to_recordset(v_items) as item(
    product_id uuid,
    quantity integer,
    product_name text,
    unit_price_pkr numeric,
    image_url text
  );

  update public.products p
  set stock = p.stock - item.quantity
  from jsonb_to_recordset(v_items) as item(product_id uuid, quantity integer)
  where item.product_id = p.id;

  delete from public.cart_items ci
  using jsonb_to_recordset(v_items) as item(product_id uuid)
  where ci.user_id = v_user_id and ci.product_id = item.product_id;
  return v_order_id;
end;
$$;

create or replace function public.approve_online_payment(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  update public.orders
  set payment_status = 'approved', order_status = 'processing'
  where id = p_order_id
    and payment_method = 'manual_online'
    and payment_status = 'pending'
    and order_status = 'awaiting_payment';

  if not found then
    raise exception 'This order is not awaiting payment approval.';
  end if;
end;
$$;

create or replace function public.reject_online_payment(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  update public.orders
  set payment_status = 'rejected', order_status = 'cancelled'
  where id = p_order_id
    and payment_method = 'manual_online'
    and payment_status = 'pending'
    and order_status = 'awaiting_payment';

  if not found then
    raise exception 'This order is not awaiting payment approval.';
  end if;

  update public.products p
  set stock = p.stock + oi.quantity
  from public.order_items oi
  where oi.order_id = p_order_id and oi.product_id = p.id;
end;
$$;

revoke all on function public.place_order(text, text, text, text) from public, anon;
revoke all on function public.approve_online_payment(uuid) from public, anon;
revoke all on function public.reject_online_payment(uuid) from public, anon;
grant execute on function public.place_order(text, text, text, text) to authenticated;
grant execute on function public.approve_online_payment(uuid) to authenticated;
grant execute on function public.reject_online_payment(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.admin_users enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.site_content enable row level security;
alter table public.promotions enable row level security;
alter table public.cart_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

revoke all on public.profiles, public.admin_users, public.categories, public.products,
  public.site_content, public.promotions, public.cart_items, public.orders, public.order_items
from anon, authenticated;

revoke update on public.profiles from authenticated;
grant select on public.profiles to authenticated;
grant select on public.admin_users to authenticated;
grant select on public.categories to anon, authenticated;
grant insert, update, delete on public.categories to authenticated;
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;
grant select on public.site_content to anon, authenticated;
grant insert, update, delete on public.site_content to authenticated;
grant select on public.promotions to anon, authenticated;
grant insert, update, delete on public.promotions to authenticated;
grant select, insert, update, delete on public.cart_items to authenticated;
grant select, update on public.orders to authenticated;
grant select on public.order_items to authenticated;

drop policy if exists "Profiles visible to owner and admins" on public.profiles;
create policy "Profiles visible to owner and admins" on public.profiles
for select to authenticated using (id = auth.uid() or (select public.is_admin()));
drop policy if exists "Profile owner can update own contact" on public.profiles;

drop policy if exists "Admin membership visible to self" on public.admin_users;
create policy "Admin membership visible to self" on public.admin_users
for select to authenticated using (user_id = auth.uid());

drop policy if exists "Active categories are public" on public.categories;
create policy "Active categories are public" on public.categories
for select to anon, authenticated using (is_active or (select public.is_admin()));
drop policy if exists "Admins manage categories" on public.categories;
create policy "Admins manage categories" on public.categories
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "Active products are public" on public.products;
create policy "Active products are public" on public.products
for select to anon, authenticated using (is_active or (select public.is_admin()));
drop policy if exists "Admins manage products" on public.products;
create policy "Admins manage products" on public.products
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "Public site content is readable" on public.site_content;
create policy "Public site content is readable" on public.site_content
for select to anon, authenticated using (is_public or (select public.is_admin()));
drop policy if exists "Admins manage site content" on public.site_content;
create policy "Admins manage site content" on public.site_content
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "Active promotions are public" on public.promotions;
create policy "Active promotions are public" on public.promotions
for select to anon, authenticated using (is_active or (select public.is_admin()));
drop policy if exists "Admins manage promotions" on public.promotions;
create policy "Admins manage promotions" on public.promotions
for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "Customers manage their own cart" on public.cart_items;
create policy "Customers manage their own cart" on public.cart_items
for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Orders visible to owner and admins" on public.orders;
create policy "Orders visible to owner and admins" on public.orders
for select to authenticated using (user_id = auth.uid() or (select public.is_admin()));
drop policy if exists "Admins update order status" on public.orders;
create policy "Admins update order status" on public.orders
for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "Order items visible to order owner and admins" on public.order_items;
create policy "Order items visible to order owner and admins" on public.order_items
for select to authenticated using (
  exists (
    select 1 from public.orders o
    where o.id = order_id
      and (o.user_id = auth.uid() or (select public.is_admin()))
  )
);

insert into public.categories (slug, name, image_url, sort_order) values
  ('phone-cases', 'Phone Cases', 'https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?auto=format&fit=crop&w=900&q=80', 1),
  ('chargers', 'Chargers', 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=700&q=80', 2),
  ('earphones', 'Earphones', 'https://images.unsplash.com/photo-1606220945770-b5b6c2c55bf1?auto=format&fit=crop&w=700&q=80', 3),
  ('screen-protectors', 'Screen Protectors', 'https://images.unsplash.com/photo-1585060544812-6b45742d762f?auto=format&fit=crop&w=700&q=80', 4),
  ('power-banks', 'Power Banks', 'https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?auto=format&fit=crop&w=700&q=80', 5)
on conflict (slug) do nothing;

insert into public.products (id, name, category_slug, price_pkr, stock, image_url, is_active) values
  ('a24b6a5a-a801-4fe9-8aa4-46167f073c01', 'Everyday Clear Case', 'phone-cases', null, 0, 'https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?auto=format&fit=crop&w=750&q=80', true),
  ('a24b6a5a-a801-4fe9-8aa4-46167f073c02', 'Compact USB-C Charger', 'chargers', null, 0, 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?auto=format&fit=crop&w=750&q=80', true),
  ('a24b6a5a-a801-4fe9-8aa4-46167f073c03', 'Studio Buds', 'earphones', null, 0, 'https://images.unsplash.com/photo-1606220945770-b5b6c2c55bf1?auto=format&fit=crop&w=750&q=80', true),
  ('a24b6a5a-a801-4fe9-8aa4-46167f073c04', 'Pocket Power Bank', 'power-banks', null, 0, 'https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?auto=format&fit=crop&w=750&q=80', true)
on conflict (id) do nothing;

insert into public.site_content (key, value, is_public) values
  ('announcement', 'Everyday tech, thoughtfully considered — meet the AJ collection', true),
  ('hero_title', 'A better kind of', true),
  ('hero_title_accent', 'phone accessory.', true),
  ('hero_description', 'Thoughtful details. Everyday essentials. Find the little things that make your phone feel a little more like you.', true),
  ('founder_name', 'Founder name', true),
  ('founder_intro', '', true),
  ('founder_bio', '', true),
  ('founder_vision', '', true),
  ('founder_mission', '', true),
  ('founder_goals', '', true)
on conflict (key) do nothing;
