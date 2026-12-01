-- =====================================================================
-- Apex Sports Academy — Supabase schema
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- Then run seed.sql.
--
-- Security model
--   * Every table has Row Level Security (RLS) on.
--   * Visitors can READ the public catalog (sports, courts, plans,
--     programs, batches, camps, events).
--   * Visitors can NOT insert rows directly. All sign-ups go through the
--     submit_flow() function, which validates input and works out the
--     price on the server.
--   * Signed-in users see only their own records (matched by account
--     or by email). Staff/admin see everything.
-- =====================================================================

create extension if not exists btree_gist;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.gen_ref() returns text
language sql volatile as $$
  select 'APX-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6))
$$;

-- Academy local time → timestamptz
create or replace function public.local_ts(d date, h numeric) returns timestamptz
language sql immutable as $$
  select (d::timestamp + make_interval(mins => (h * 60)::int)) at time zone 'America/Chicago'
$$;

create or replace function public.academy_today() returns date
language sql stable as $$ select (now() at time zone 'America/Chicago')::date $$;

-- Opening hours: Mon–Fri 6–23, Sat–Sun 7–22
create or replace function public.open_hours(d date, out open_h numeric, out close_h numeric)
language sql immutable as $$
  select case when extract(isodow from d) between 1 and 5 then 6 else 7 end::numeric,
         case when extract(isodow from d) between 1 and 5 then 23 else 22 end::numeric
$$;

-- ---------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  email       text,
  full_name   text,
  phone       text,
  role        text not null default 'member' check (role in ('member','staff','admin')),
  created_at  timestamptz not null default now()
);

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('staff','admin'))
$$;

create or replace function public.my_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

-- Create a profile automatically when someone signs up
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name)
  values (new.id, lower(new.email), new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users for each row execute function public.handle_new_user();

create table public.players (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references public.profiles(id) on delete set null,
  full_name   text not null,
  age         int check (age between 3 and 99),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Catalog (edited by staff in the Supabase Table Editor)
-- ---------------------------------------------------------------------
create table public.sports (
  name         text primary key,
  hourly_rate  numeric(8,2) not null check (hourly_rate >= 0)
);

create table public.courts (
  id      serial primary key,
  sport   text not null references public.sports(name),
  name    text not null,
  active  boolean not null default true
);

create table public.plans (
  id             text primary key,
  name           text not null,
  description    text,
  monthly_price  numeric(8,2) not null,
  features       text[] not null default '{}',
  popular        boolean not null default false,
  single_sport   boolean not null default false,
  sort           int not null default 0
);

create table public.programs (
  id             text primary key,
  sport          text not null references public.sports(name),
  age_group      text not null check (age_group in ('Junior','Adult')),
  level          text not null check (level in ('Beginner','Intermediate','Advanced')),
  name           text not null,
  description    text,
  monthly_price  numeric(8,2) not null
);

create table public.batches (
  id            text primary key,
  program_id    text not null references public.programs(id) on delete cascade,
  days          text[] not null,              -- e.g. {Mon,Wed}
  start_time    time not null,
  duration_min  int not null default 60,
  capacity      int not null default 12
);

create table public.camps (
  id           text primary key,
  name         text not null,
  dates_label  text not null,
  start_date   date,
  ages         text,
  full_price   numeric(8,2) not null,
  half_price   numeric(8,2) not null,
  capacity     int not null default 30
);

create table public.events (
  id          text primary key,
  name        text not null,
  event_date  date not null,
  details     text,
  fee         numeric(8,2) not null default 0,
  categories  text[] not null default '{}'
);

-- ---------------------------------------------------------------------
-- Submissions (written only by submit_flow)
-- Every row carries a reference number and the contact details used.
-- ---------------------------------------------------------------------
create table public.bookings (
  id           uuid primary key default gen_random_uuid(),
  ref          text unique not null,
  user_id      uuid references auth.users on delete set null,
  name         text not null,
  email        text not null,
  phone        text,
  court_id     int not null references public.courts(id),
  sport        text not null references public.sports(name),
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  member_rate  boolean not null default false,
  price        numeric(8,2) not null,
  status       text not null default 'pending' check (status in ('pending','confirmed','cancelled')),
  created_at   timestamptz not null default now(),
  check (ends_at > starts_at),
  -- The rule that makes double-booking impossible:
  constraint no_double_booking exclude using gist (
    court_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status <> 'cancelled')
);
create index on public.bookings (starts_at);

create table public.trials (
  id           uuid primary key default gen_random_uuid(),
  ref          text unique not null,
  user_id      uuid references auth.users on delete set null,
  name text not null, email text not null, phone text,
  sport        text not null references public.sports(name),
  age_group    text not null,
  player_name  text,
  notes        text,
  starts_at    timestamptz not null,
  status       text not null default 'pending' check (status in ('pending','confirmed','attended','cancelled')),
  created_at   timestamptz not null default now()
);

create table public.memberships (
  id          uuid primary key default gen_random_uuid(),
  ref         text unique not null,
  user_id     uuid references auth.users on delete set null,
  name text not null, email text not null, phone text,
  plan_id     text not null references public.plans(id),
  sport       text references public.sports(name),
  billing     text not null check (billing in ('Monthly','Annual')),
  start_date  date not null,
  household   text,
  price       numeric(8,2) not null,
  status      text not null default 'pending' check (status in ('pending','active','paused','cancelled')),
  created_at  timestamptz not null default now()
);

create table public.enrollments (
  id           uuid primary key default gen_random_uuid(),
  ref          text unique not null,
  user_id      uuid references auth.users on delete set null,
  name text not null, email text not null, phone text,
  batch_id     text not null references public.batches(id),
  player_id    uuid references public.players(id) on delete set null,
  player_name  text not null,
  player_age   int,
  price        numeric(8,2) not null,
  status       text not null default 'pending' check (status in ('pending','active','cancelled')),
  created_at   timestamptz not null default now()
);

create table public.camp_registrations (
  id           uuid primary key default gen_random_uuid(),
  ref          text unique not null,
  user_id      uuid references auth.users on delete set null,
  name text not null, email text not null, phone text,
  camp_id      text not null references public.camps(id),
  session      text not null check (session in ('Full day','Half day')),
  addons       text not null default 'None',
  camper_name  text not null,
  camper_age   int,
  notes        text,
  price        numeric(8,2) not null,
  status       text not null default 'pending' check (status in ('pending','confirmed','cancelled')),
  created_at   timestamptz not null default now()
);

create table public.event_entries (
  id          uuid primary key default gen_random_uuid(),
  ref         text unique not null,
  user_id     uuid references auth.users on delete set null,
  name text not null, email text not null, phone text,
  event_id    text not null references public.events(id),
  category    text not null,
  partner     text,
  price       numeric(8,2) not null,
  status      text not null default 'pending' check (status in ('pending','confirmed','cancelled')),
  created_at  timestamptz not null default now()
);

create table public.stringing_orders (
  id          uuid primary key default gen_random_uuid(),
  ref         text unique not null,
  user_id     uuid references auth.users on delete set null,
  name text not null, email text not null, phone text,
  service     text not null,
  tension     text,
  drop_off    date not null,
  price       numeric(8,2) not null,
  status      text not null default 'pending' check (status in ('pending','received','ready','collected','cancelled')),
  created_at  timestamptz not null default now()
);

create table public.referrals (
  id            uuid primary key default gen_random_uuid(),
  ref           text unique not null,
  user_id       uuid references auth.users on delete set null,
  name text not null, email text not null, phone text,
  friend_name   text not null,
  friend_email  text not null,
  status        text not null default 'invited' check (status in ('invited','joined','rewarded')),
  created_at    timestamptz not null default now()
);

create table public.waivers (
  id           uuid primary key default gen_random_uuid(),
  ref          text not null,
  email        text not null,
  version      text not null,
  sms_ok       boolean not null default false,   -- customer asked for text messages
  accepted_at  timestamptz not null default now()
);

-- Filled in later by the Stripe step
create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  ref          text not null,
  email        text,
  amount       numeric(10,2) not null,
  currency     text not null default 'usd',
  provider     text not null default 'stripe',
  provider_id  text,
  status       text not null default 'pending' check (status in ('pending','paid','refunded','failed')),
  created_at   timestamptz not null default now()
);

create table public.contact_messages (
  id          uuid primary key default gen_random_uuid(),
  name text not null, email text not null,
  message     text,
  handled     boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','players','sports','courts','plans','programs','batches','camps','events',
    'bookings','trials','memberships','enrollments','camp_registrations','event_entries','stringing_orders',
    'referrals','waivers','payments','contact_messages'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;

  -- Public catalog: anyone can read, staff can change
  foreach t in array array['sports','courts','plans','programs','batches','camps','events'] loop
    execute format('create policy "catalog read" on public.%I for select using (true)', t);
    execute format('create policy "catalog staff write" on public.%I for all using (public.is_staff()) with check (public.is_staff())', t);
  end loop;

  -- Submissions: owner (by account or email) reads; staff reads and updates
  foreach t in array array['bookings','trials','memberships','enrollments','camp_registrations','event_entries',
    'stringing_orders','referrals'] loop
    execute format($p$create policy "own rows" on public.%I for select using (
      public.is_staff() or user_id = auth.uid() or (public.my_email() <> '' and lower(email) = public.my_email()))$p$, t);
    execute format('create policy "staff update" on public.%I for update using (public.is_staff()) with check (public.is_staff())', t);
  end loop;

  foreach t in array array['waivers','payments','contact_messages'] loop
    execute format('create policy "staff read" on public.%I for select using (public.is_staff())', t);
    execute format('create policy "staff update" on public.%I for update using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;

create policy "own profile read" on public.profiles for select using (id = auth.uid() or public.is_staff());
create policy "own profile update" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy "staff manage profiles" on public.profiles for update using (public.is_staff()) with check (public.is_staff());
-- Members can edit their name/phone but never their role
revoke update on public.profiles from anon, authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

create policy "own players" on public.players for select using (parent_id = auth.uid() or public.is_staff());

-- Explicit table permissions (RLS policies above still decide which rows).
-- Works whether or not "Grant API access to new tables automatically" was on.
grant usage on schema public to anon, authenticated;
grant select on public.sports, public.courts, public.plans, public.programs, public.batches,
  public.camps, public.events to anon, authenticated;
grant insert, update, delete on public.sports, public.courts, public.plans, public.programs,
  public.batches, public.camps, public.events to authenticated;                 -- staff only, via policy
grant select on public.bookings, public.trials, public.memberships, public.enrollments,
  public.camp_registrations, public.event_entries, public.stringing_orders, public.referrals,
  public.players, public.profiles, public.waivers, public.payments, public.contact_messages to authenticated;
grant update on public.bookings, public.trials, public.memberships, public.enrollments,
  public.camp_registrations, public.event_entries, public.stringing_orders, public.referrals,
  public.waivers, public.payments, public.contact_messages to authenticated;   -- staff only, via policy
grant usage on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------
-- Public functions the website calls
-- ---------------------------------------------------------------------

-- Free courts for each start hour on a day (1-hour window)
create or replace function public.get_availability(p_sport text, p_date date)
returns table (start_hour numeric, free_courts int)
language sql stable security definer set search_path = public as $$
  with oh as (select * from open_hours(p_date)),
       hrs as (select generate_series(oh.open_h, oh.close_h - 2, 1)::numeric as h from oh)
  select hrs.h,
         (select count(*)::int from courts c
           where c.sport = p_sport and c.active
             and not exists (select 1 from bookings b
                              where b.court_id = c.id and b.status <> 'cancelled'
                                and tstzrange(b.starts_at, b.ends_at) && tstzrange(local_ts(p_date, hrs.h), local_ts(p_date, hrs.h + 1))))
  from hrs order by hrs.h
$$;

-- Spots left per camp and per batch
create or replace function public.camp_spots()
returns table (camp_id text, spots_left int)
language sql stable security definer set search_path = public as $$
  select c.id, greatest(c.capacity - count(r.id), 0)::int
  from camps c left join camp_registrations r on r.camp_id = c.id and r.status <> 'cancelled'
  group by c.id, c.capacity
$$;

create or replace function public.batch_spots()
returns table (batch_id text, spots_left int)
language sql stable security definer set search_path = public as $$
  select b.id, greatest(b.capacity - count(e.id), 0)::int
  from batches b left join enrollments e on e.batch_id = b.id and e.status <> 'cancelled'
  group by b.id, b.capacity
$$;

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

-- Members cancel their own court booking up to 12 hours before
create or replace function public.cancel_booking(p_ref text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where ref = p_ref
    and (user_id = auth.uid() or (my_email() <> '' and lower(email) = my_email()) or is_staff());
  if not found then raise exception 'not_found'; end if;
  if b.status = 'cancelled' then return jsonb_build_object('ok', true); end if;
  if b.starts_at - now() < interval '12 hours' and not is_staff() then raise exception 'too_late'; end if;
  update bookings set status = 'cancelled' where id = b.id;
  return jsonb_build_object('ok', true);
end $$;

-- Only the website functions are callable by visitors
revoke execute on function public.submit_flow(text, jsonb) from public;
revoke execute on function public.cancel_booking(text) from public;
grant execute on function public.get_availability(text, date), public.camp_spots(), public.batch_spots(),
  public.submit_flow(text, jsonb) to anon, authenticated;
grant execute on function public.cancel_booking(text) to authenticated;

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
