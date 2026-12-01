-- =====================================================================
-- Run this ONLY if you already ran the earlier schema.sql.
-- (A fresh install just runs the new schema.sql, which includes all of this.)
-- Adds: SMS opt-in, and the trigger that sends emails/texts.
-- =====================================================================
alter table public.waivers add column if not exists sms_ok boolean not null default false;

-- One entry point for every wizard on the site.
-- Validates input, prices on the server, saves, records the waiver.
create or replace function public.submit_flow(p_flow text, p_data jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_name   text := nullif(trim(p_data ->> 'name'), '');
  v_email  text := lower(nullif(trim(p_data ->> 'email'), ''));
  v_phone  text := nullif(trim(p_data ->> 'phone'), '');
  v_sport  text := p_data ->> 'sport';
  v_uid    uuid := auth.uid();
  v_ref    text := gen_ref();
  v_price  numeric := 0;
  v_extra  jsonb := '{}';
  v_date   date;
  v_h      numeric;
  v_dur    numeric;
  v_start  timestamptz;
  v_end    timestamptz;
  v_open   numeric;
  v_close  numeric;
  v_member boolean;
  v_court  int;
  v_player uuid;
  v_rate   numeric;
  r        record;
begin
  if v_name is null or v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_contact';
  end if;
  if length(coalesce(p_data::text, '')) > 8000 then
    raise exception 'too_large';
  end if;
  if p_flow <> 'contact' and coalesce((p_data ->> 'agree')::boolean, false) is not true then
    raise exception 'waiver_required';
  end if;

  if p_flow = 'book' then
    v_date := (p_data ->> 'date')::date;
    v_h    := (p_data ->> 'time')::numeric;
    v_dur  := (p_data ->> 'dur')::numeric;
    if v_dur is null or v_dur not in (1, 1.5, 2) then raise exception 'invalid_duration'; end if;
    if v_date is null or v_date < academy_today() or v_date > academy_today() + 14 then raise exception 'invalid_date'; end if;
    select o.open_h, o.close_h into v_open, v_close from open_hours(v_date) o;
    if v_h is null or v_h < v_open or v_h + v_dur > v_close then raise exception 'outside_hours'; end if;
    v_start := local_ts(v_date, v_h);
    v_end   := local_ts(v_date, v_h + v_dur);
    if v_start <= now() then raise exception 'time_passed'; end if;
    select hourly_rate into v_rate from sports where name = v_sport;
    if v_rate is null then raise exception 'invalid_sport'; end if;
    -- Member discount only for a verified active membership
    v_member := exists (select 1 from memberships m where lower(m.email) = v_email and m.status = 'active');
    v_price  := round(v_rate * v_dur * case when v_member then 0.8 else 1 end, 2);
    for r in select c.id, c.name from courts c where c.sport = v_sport and c.active order by c.id loop
      begin
        insert into bookings (ref, user_id, name, email, phone, court_id, sport, starts_at, ends_at, member_rate, price)
        values (v_ref, v_uid, v_name, v_email, v_phone, r.id, v_sport, v_start, v_end, v_member, v_price);
        v_court := r.id;
        v_extra := jsonb_build_object('court', r.name, 'member_rate', v_member);
        exit;
      exception when exclusion_violation then
        null; -- that court is taken, try the next one
      end;
    end loop;
    if v_court is null then raise exception 'slot_taken'; end if;

  elsif p_flow = 'trial' then
    v_date := (p_data ->> 'date')::date;
    v_h    := (p_data ->> 'time')::numeric;
    if not exists (select 1 from sports where name = v_sport) then raise exception 'invalid_sport'; end if;
    if v_date is null or v_date < academy_today() or v_date > academy_today() + 14 or v_h is null then raise exception 'invalid_date'; end if;
    v_start := local_ts(v_date, v_h);
    if v_start <= now() then raise exception 'time_passed'; end if;
    insert into trials (ref, user_id, name, email, phone, sport, age_group, player_name, notes, starts_at)
    values (v_ref, v_uid, v_name, v_email, v_phone, v_sport, coalesce(p_data ->> 'who', 'Adult'),
            nullif(trim(p_data ->> 'player'), ''), left(p_data ->> 'notes', 1000), v_start);

  elsif p_flow = 'member' then
    select * into r from plans where id = p_data ->> 'plan';
    if not found then raise exception 'invalid_plan'; end if;
    if coalesce(p_data ->> 'bill', '') not in ('Monthly', 'Annual') then raise exception 'invalid_billing'; end if;
    if r.single_sport and not exists (select 1 from sports where name = p_data ->> 'msport') then raise exception 'invalid_sport'; end if;
    v_date := (p_data ->> 'start')::date;
    if v_date is null or v_date < academy_today() then raise exception 'invalid_date'; end if;
    v_price := case when p_data ->> 'bill' = 'Annual' then r.monthly_price * 10 else r.monthly_price end;
    insert into memberships (ref, user_id, name, email, phone, plan_id, sport, billing, start_date, household, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, r.id,
            case when r.single_sport then p_data ->> 'msport' end,
            p_data ->> 'bill', v_date, left(p_data ->> 'household', 500), v_price);

  elsif p_flow = 'coach' then
    select b.id, b.capacity, p.monthly_price into r
      from batches b join programs p on p.id = b.program_id where b.id = p_data ->> 'batch';
    if not found then raise exception 'invalid_batch'; end if;
    perform 1 from batches where id = r.id for update;  -- serialize sign-ups per batch
    if (select count(*) from enrollments e where e.batch_id = r.id and e.status <> 'cancelled') >= r.capacity then
      raise exception 'batch_full';
    end if;
    v_price := r.monthly_price;
    insert into players (parent_id, full_name, age)
    values ((select id from profiles where id = v_uid),
            coalesce(nullif(trim(p_data ->> 'player'), ''), v_name),
            nullif(p_data ->> 'age', '')::int)
    returning id into v_player;
    insert into enrollments (ref, user_id, name, email, phone, batch_id, player_id, player_name, player_age, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, r.id, v_player,
            coalesce(nullif(trim(p_data ->> 'player'), ''), v_name), nullif(p_data ->> 'age', '')::int, v_price);

  elsif p_flow = 'camp' then
    select * into r from camps where id = p_data ->> 'camp';
    if not found then raise exception 'invalid_camp'; end if;
    perform 1 from camps where id = r.id for update;
    if (select count(*) from camp_registrations x where x.camp_id = r.id and x.status <> 'cancelled') >= r.capacity then
      raise exception 'camp_full';
    end if;
    if coalesce(p_data ->> 'day', '') not in ('Full day', 'Half day') then raise exception 'invalid_session'; end if;
    v_price := case when p_data ->> 'day' = 'Full day' then r.full_price else r.half_price end
             + case coalesce(p_data ->> 'extra', 'None')
                 when 'Lunch' then 45 when 'Early drop-off' then 35 when 'Both' then 70 else 0 end;
    insert into camp_registrations (ref, user_id, name, email, phone, camp_id, session, addons, camper_name, camper_age, notes, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, r.id, p_data ->> 'day', coalesce(p_data ->> 'extra', 'None'),
            coalesce(nullif(trim(p_data ->> 'player'), ''), v_name), nullif(p_data ->> 'age', '')::int,
            left(p_data ->> 'notes', 1000), v_price);

  elsif p_flow = 'event' then
    select * into r from events where id = p_data ->> 'event';
    if not found then raise exception 'invalid_event'; end if;
    if not (p_data ->> 'fmt' = any (r.categories)) then raise exception 'invalid_category'; end if;
    v_price := r.fee;
    insert into event_entries (ref, user_id, name, email, phone, event_id, category, partner, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, r.id, p_data ->> 'fmt', nullif(trim(p_data ->> 'partner'), ''), v_price);

  elsif p_flow = 'string' then
    v_price := case p_data ->> 'svc' when 'Standard' then 22 when 'Same-day' then 30 when 'Premium' then 38 end;
    if v_price is null then raise exception 'invalid_service'; end if;
    v_date := (p_data ->> 'date')::date;
    if v_date is null or v_date < academy_today() then raise exception 'invalid_date'; end if;
    insert into stringing_orders (ref, user_id, name, email, phone, service, tension, drop_off, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, p_data ->> 'svc', p_data ->> 'tension', v_date, v_price);

  elsif p_flow = 'refer' then
    if coalesce(lower(p_data ->> 'femail'), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or nullif(trim(p_data ->> 'fname'), '') is null then
      raise exception 'invalid_friend';
    end if;
    insert into referrals (ref, user_id, name, email, phone, friend_name, friend_email)
    values (v_ref, v_uid, v_name, v_email, v_phone, trim(p_data ->> 'fname'), lower(trim(p_data ->> 'femail')));

  elsif p_flow = 'contact' then
    insert into contact_messages (name, email, message) values (v_name, v_email, left(p_data ->> 'message', 4000));
    return jsonb_build_object('ok', true);

  else
    raise exception 'unknown_flow';
  end if;

  insert into waivers (ref, email, version, sms_ok)
  values (v_ref, v_email, '2026-11', coalesce((p_data ->> 'sms')::boolean, false) and v_phone is not null);
  return jsonb_build_object('ref', v_ref, 'price', v_price) || v_extra;
end $$;

-- ---------------------------------------------------------------------
-- Notifications: every new booking / sign-up / message calls the
-- "notify" Edge Function, which sends email (Resend) and SMS (Twilio).
-- Set the function URL and secret once (see README), e.g.:
--   insert into app_settings values ('notify_url','https://<project>.supabase.co/functions/v1/notify'),
--                                   ('notify_secret','<same as WEBHOOK_SECRET>');
-- ---------------------------------------------------------------------
create extension if not exists pg_net;

create table if not exists public.app_settings (key text primary key, value text not null);
alter table public.app_settings enable row level security;   -- no policies: hidden from the website
revoke all on public.app_settings from anon, authenticated;

create or replace function public.notify_new_row() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_secret text;
begin
  select value into v_url from app_settings where key = 'notify_url';
  select value into v_secret from app_settings where key = 'notify_secret';
  if v_url is null or v_secret is null then return new; end if;   -- not set up yet: skip quietly
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('table', tg_table_name, 'record', to_jsonb(new)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', v_secret),
    timeout_milliseconds := 8000);
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['bookings','trials','memberships','enrollments','camp_registrations','event_entries',
    'stringing_orders','referrals','contact_messages'] loop
    execute format('drop trigger if exists notify_new on public.%I', t);
    execute format('create trigger notify_new after insert on public.%I for each row execute function public.notify_new_row()', t);
  end loop;
end $$;
