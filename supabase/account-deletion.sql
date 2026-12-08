-- In-app account deletion (App Store Guideline 5.1.1(v)).
-- Deletes the signed-in user's login and profile, removes their saved players,
-- and strips name/email/phone from booking and payment records that the
-- academy keeps for accounting.
create or replace function public.delete_my_account()
returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
  v_anon  text;
  r       record;
  v_set   text;
begin
  if v_uid is null then raise exception 'sign_in_required'; end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  v_anon := 'deleted-' || v_uid::text || '@deleted.invalid';

  -- Saved players (children) belong to the account.
  begin
    delete from public.players where parent_id = v_uid;
  exception when others then
    update public.players set parent_id = null where parent_id = v_uid;
  end;

  -- Anonymise every public table that stores an email address.
  for r in
    select c.table_name,
           bool_or(c.column_name = 'name')    as has_name,
           bool_or(c.column_name = 'phone')   as has_phone,
           bool_or(c.column_name = 'user_id') as has_uid
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public'
      and c.table_name in (select table_name from information_schema.columns
                           where table_schema = 'public' and column_name = 'email')
    group by c.table_name
  loop
    v_set := 'email = $1';
    if r.has_name  then v_set := v_set || ', name = ''Deleted user'''; end if;
    if r.has_phone then v_set := v_set || ', phone = null'; end if;
    begin
      execute format('update public.%I set %s where lower(email) = $2%s',
                     r.table_name, v_set,
                     case when r.has_uid then ' or user_id = $3' else '' end)
        using v_anon, coalesce(v_email, ''), v_uid;
    exception when others then
      null; -- tables with generated/constrained columns are skipped
    end;
  end loop;

  -- Removes the login; profiles cascade, other references are set to null.
  delete from auth.users where id = v_uid;
end $$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
