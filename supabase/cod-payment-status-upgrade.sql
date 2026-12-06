begin;

create or replace function public.mark_cod_payment_received(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.';
  end if;
  if v_order.payment_method <> 'cash_on_delivery' then
    raise exception 'This order is not a cash-on-delivery order.';
  end if;
  if v_order.order_status = 'cancelled' then
    raise exception 'A cancelled order cannot be marked as paid.';
  end if;
  if v_order.payment_status <> 'pending' then
    raise exception 'This COD order is not awaiting payment collection.';
  end if;

  update public.orders
  set payment_status = 'approved'
  where id = p_order_id;

  insert into public.order_tracking_events (order_id, status, note, created_by)
  values (
    p_order_id,
    v_order.order_status,
    'Cash-on-delivery payment collected.',
    auth.uid()
  );
end;
$$;

create or replace function public.update_order_tracking(
  p_order_id uuid,
  p_status text,
  p_location text,
  p_note text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;
  if p_status is null
    or p_status not in ('processing', 'dispatched', 'in_transit', 'out_for_delivery', 'delivered') then
    raise exception 'Choose a valid delivery status.';
  end if;
  if length(trim(coalesce(p_location, ''))) > 160
    or length(trim(coalesce(p_note, ''))) > 500 then
    raise exception 'The tracking location or note is too long.';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Order not found.';
  end if;
  if v_order.order_status in ('cancelled', 'delivered') then
    raise exception 'This order is already closed.';
  end if;
  if v_order.payment_method = 'manual_online' and v_order.payment_status <> 'approved' then
    raise exception 'Approve the online payment before updating delivery.';
  end if;

  update public.orders
  set order_status = p_status,
      current_location = trim(coalesce(p_location, ''))
  where id = p_order_id;

  insert into public.order_tracking_events (order_id, status, location, note, created_by)
  values (
    p_order_id,
    p_status,
    trim(coalesce(p_location, '')),
    trim(coalesce(p_note, '')),
    auth.uid()
  );
end;
$$;

revoke all on function public.mark_cod_payment_received(uuid) from public, anon;
grant execute on function public.mark_cod_payment_received(uuid) to authenticated;

commit;
