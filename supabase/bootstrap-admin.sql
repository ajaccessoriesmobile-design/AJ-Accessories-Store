-- Replace the email below with the address of an existing, confirmed Auth user.
-- Run this manually in the Supabase SQL Editor; never expose database-owner keys
-- or grant administrator access from a browser form.
do $$
declare
  target_user_id uuid;
begin
  select id into target_user_id
  from auth.users
  where lower(email) = lower('a.jaccessoriesmobile@gmail.com');

  if target_user_id is null then
    raise exception 'No Auth user found. Sign up and confirm the email first, then replace a.jaccessoriesmobile@gmail.com.';
  end if;

  insert into public.admin_users (user_id)
  values (target_user_id)
  on conflict (user_id) do nothing;
end;
$$;
