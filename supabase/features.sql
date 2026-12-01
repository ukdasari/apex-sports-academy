-- =====================================================================
-- Apex Sports Academy: feature pack (Dec 2026)
--   waitlists + event capacity, reminders (pg_cron), court map, class packs
--   + drop-ins, QR check-in, player progress, gift cards + account credit,
--   admin stats, coach role + rosters, member cancellations, leagues and
--   ladders, reviews, staff-managed photo gallery.
-- Run in Supabase → SQL Editor. Safe to run more than once.
-- =====================================================================
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ---------- roles ----------
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('member','coach','staff','admin'));

create or replace function public.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('coach','staff','admin'))
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin')
$$;

-- ---------- background jobs: the notify function is called with a private key ----------
insert into public.app_settings (key, value)
  values ('cron_key', md5(random()::text || clock_timestamp()::text) || md5(random()::text))
  on conflict (key) do nothing;

create or replace function public.job_post(p_action text, p_payload jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_key text;
begin
  select value into v_url from app_settings where key = 'notify_url';
  select value into v_key from app_settings where key = 'cron_key';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(url := v_url,
    body := coalesce(p_payload, '{}'::jsonb) || jsonb_build_object('action', p_action, 'key', v_key),
    headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 20000);
exception when others then null;
end $$;
revoke execute on function public.job_post(text, jsonb) from public, anon, authenticated;

create or replace function public.cron_tick() returns void
language sql security definer set search_path = public as $$ select public.job_post('cron', '{}'::jsonb) $$;
revoke execute on function public.cron_tick() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule('apex-tick') where exists (select 1 from cron.job where jobname = 'apex-tick');
  perform cron.schedule('apex-tick', '*/15 * * * *', 'select public.cron_tick()');
end $$;

-- reminder / follow-up markers
alter table public.bookings add column if not exists reminded_24_at timestamptz;
alter table public.bookings add column if not exists reminded_2_at timestamptz;
alter table public.bookings add column if not exists review_asked_at timestamptz;
alter table public.trials add column if not exists reminded_24_at timestamptz;
alter table public.trials add column if not exists reminded_2_at timestamptz;
alter table public.trials add column if not exists review_asked_at timestamptz;
alter table public.event_entries add column if not exists reminded_at timestamptz;
alter table public.camp_registrations add column if not exists reminded_at timestamptz;
update public.bookings set reminded_24_at = coalesce(reminded_24_at, now()), reminded_2_at = coalesce(reminded_2_at, now()),
  review_asked_at = coalesce(review_asked_at, now()) where starts_at < now() + interval '1 day';
update public.trials set reminded_24_at = coalesce(reminded_24_at, now()), reminded_2_at = coalesce(reminded_2_at, now()),
  review_asked_at = coalesce(review_asked_at, now()) where starts_at < now() + interval '1 day';

-- ---------- catalog additions ----------
alter table public.events add column if not exists capacity int not null default 48;
alter table public.batches add column if not exists coach_id uuid references public.profiles(id) on delete set null;
alter table public.batches add column if not exists coach_name text;

create table if not exists public.pack_types (
  id text primary key, name text not null, credits int not null check (credits > 0),
  price numeric(8,2) not null check (price >= 0), description text, sort int not null default 0,
  active boolean not null default true);
insert into public.pack_types (id, name, credits, price, description, sort) values
  ('p5',  '5-class pack', 5, 110, 'Drop into any coaching class with space · $22 a class', 1),
  ('p10', '10-class pack', 10, 200, 'Best for regulars · $20 a class', 2),
  ('p20', '20-class pack', 20, 360, 'Biggest saving · $18 a class', 3)
on conflict (id) do nothing;
insert into public.app_settings (key, value) values ('dropin_price', '25') on conflict (key) do nothing;

create table if not exists public.leagues (
  id text primary key, name text not null, sport text not null references public.sports(name),
  format text not null default 'round_robin' check (format in ('round_robin','ladder')),
  level text, description text, starts_on date, ends_on date,
  fee numeric(8,2) not null default 0, max_players int not null default 16,
  status text not null default 'open' check (status in ('open','running','finished')),
  created_at timestamptz not null default now());
insert into public.leagues (id, name, sport, format, level, description, starts_on, ends_on, fee, max_players) values
  ('l1', 'Winter badminton singles league', 'Badminton', 'round_robin', 'Intermediate', 'Play everyone once over 6 weeks. Book your match court with the member rate.', '2027-01-05', '2027-02-14', 30, 12),
  ('l2', 'Pickleball challenge ladder', 'Pickleball', 'ladder', 'All levels', 'Challenge anyone up to 3 places above you. Win and take their spot.', '2026-12-07', '2027-03-31', 0, 40),
  ('l3', 'Table tennis club league', 'Table tennis', 'round_robin', 'All levels', 'Friendly weekly matches, best of five games.', '2027-01-10', '2027-03-07', 20, 10)
on conflict (id) do nothing;

create table if not exists public.gallery_items (
  id uuid primary key default gen_random_uuid(), image_url text not null, caption text not null default '',
  sort int not null default 0, active boolean not null default true, created_at timestamptz not null default now());

-- ---------- new submission tables ----------
create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(), ref text unique not null,
  user_id uuid references auth.users on delete set null, name text not null, email text not null, phone text,
  kind text not null check (kind in ('camp','event','batch','league')), item_id text not null, notes text,
  status text not null default 'waiting' check (status in ('waiting','offered','joined','cancelled')),
  offered_at timestamptz, notified_at timestamptz, created_at timestamptz not null default now());
create unique index if not exists waitlist_one_per_person on public.waitlist (kind, item_id, lower(email)) where status in ('waiting','offered');

create table if not exists public.dropins (
  id uuid primary key default gen_random_uuid(), ref text unique not null,
  user_id uuid references auth.users on delete set null, name text not null, email text not null, phone text,
  batch_id text not null references public.batches(id), class_date date not null, starts_at timestamptz not null,
  player_name text not null, used_credit boolean not null default false, price numeric(8,2) not null,
  status text not null default 'pending' check (status in ('pending','confirmed','attended','cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded','past_due')),
  paid_at timestamptz, reminded_24_at timestamptz, notified_at timestamptz, created_at timestamptz not null default now());

create table if not exists public.pack_purchases (
  id uuid primary key default gen_random_uuid(), ref text unique not null,
  user_id uuid references auth.users on delete set null, name text not null, email text not null, phone text,
  pack_id text not null references public.pack_types(id), credits int not null, price numeric(8,2) not null,
  status text not null default 'pending' check (status in ('pending','active','cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded','past_due')),
  paid_at timestamptz, notified_at timestamptz, created_at timestamptz not null default now());

create table if not exists public.gift_cards (
  id uuid primary key default gen_random_uuid(), ref text unique not null,
  user_id uuid references auth.users on delete set null, name text not null, email text not null, phone text,
  recipient_name text not null, recipient_email text not null, message text,
  amount numeric(8,2) not null check (amount between 10 and 500), code text unique, balance numeric(8,2) not null default 0,
  price numeric(8,2) not null,
  status text not null default 'pending' check (status in ('pending','active','redeemed','cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded','past_due')),
  paid_at timestamptz, delivered_at timestamptz, redeemed_by text, notified_at timestamptz, created_at timestamptz not null default now());

create table if not exists public.league_entries (
  id uuid primary key default gen_random_uuid(), ref text unique not null,
  user_id uuid references auth.users on delete set null, name text not null, email text not null, phone text,
  league_id text not null references public.leagues(id), rank int, price numeric(8,2) not null default 0,
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded','past_due')),
  paid_at timestamptz, notified_at timestamptz, created_at timestamptz not null default now());
create unique index if not exists league_one_entry on public.league_entries (league_id, lower(email)) where status <> 'cancelled';

create table if not exists public.league_matches (
  id uuid primary key default gen_random_uuid(), league_id text not null references public.leagues(id) on delete cascade,
  round int not null default 1, p1 uuid not null references public.league_entries(id) on delete cascade,
  p2 uuid not null references public.league_entries(id) on delete cascade, score text, winner uuid,
  status text not null default 'scheduled' check (status in ('scheduled','reported')),
  reported_by uuid, played_at timestamptz, created_at timestamptz not null default now());

-- ledgers: money credit (gift cards, goodwill) and class credits (packs)
create table if not exists public.account_credits (
  id uuid primary key default gen_random_uuid(), email text not null, amount numeric(8,2) not null,
  reason text not null, ref text, created_at timestamptz not null default now());
create index if not exists account_credits_email on public.account_credits (lower(email));
create table if not exists public.class_credits (
  id uuid primary key default gen_random_uuid(), email text not null, delta int not null,
  reason text not null, ref text, created_at timestamptz not null default now());
create index if not exists class_credits_email on public.class_credits (lower(email));

create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(), ref text not null, kind text not null, name text, detail text,
  checked_by uuid, checked_by_name text, created_at timestamptz not null default now());
create index if not exists checkins_ref on public.checkins (ref, created_at desc);

create table if not exists public.progress_notes (
  id uuid primary key default gen_random_uuid(), player_id uuid not null references public.players(id) on delete cascade,
  batch_id text references public.batches(id) on delete set null, coach_id uuid, coach_name text,
  ratings jsonb not null default '{}'::jsonb, note text, created_at timestamptz not null default now());

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(), user_id uuid references auth.users on delete set null,
  email text not null, display_name text not null, rating int not null check (rating between 1 and 5),
  body text not null, about text not null default 'General', ref text,
  approved boolean not null default false, notified_at timestamptz, created_at timestamptz not null default now());
create unique index if not exists reviews_one_per_ref on public.reviews (ref) where ref is not null;

-- payments: partial refunds, and credit used inside a checkout
alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check check (status in ('pending','paid','refunded','partially_refunded','failed'));
alter table public.payments add column if not exists refunded_amount numeric(10,2) not null default 0;

-- ---------- row level security ----------
do $$
declare t text;
begin
  foreach t in array array['pack_types','leagues','gallery_items','waitlist','dropins','pack_purchases','gift_cards',
    'league_entries','league_matches','account_credits','class_credits','checkins','progress_notes','reviews'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
  foreach t in array array['pack_types','leagues'] loop
    execute format('drop policy if exists "catalog read" on public.%I', t);
    execute format('drop policy if exists "catalog staff write" on public.%I', t);
    execute format('create policy "catalog read" on public.%I for select using (true)', t);
    execute format('create policy "catalog staff write" on public.%I for all using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
  foreach t in array array['waitlist','dropins','pack_purchases','gift_cards','league_entries'] loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('drop policy if exists "staff update" on public.%I', t);
    execute format($p$create policy "own rows" on public.%I for select using (
      public.is_coach() or user_id = auth.uid() or (public.my_email() <> '' and lower(email) = public.my_email()))$p$, t);
    execute format('create policy "staff update" on public.%I for update using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
  foreach t in array array['account_credits','class_credits'] loop
    execute format('drop policy if exists "own ledger" on public.%I', t);
    execute format($p$create policy "own ledger" on public.%I for select using (
      public.is_staff() or (public.my_email() <> '' and lower(email) = public.my_email()))$p$, t);
  end loop;
end $$;

drop policy if exists "gallery read" on public.gallery_items;
drop policy if exists "gallery staff" on public.gallery_items;
create policy "gallery read" on public.gallery_items for select using (active or public.is_staff());
create policy "gallery staff" on public.gallery_items for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists "matches read" on public.league_matches;
create policy "matches read" on public.league_matches for select using (true);
drop policy if exists "coach read checkins" on public.checkins;
create policy "coach read checkins" on public.checkins for select using (public.is_coach());
drop policy if exists "coach notes" on public.progress_notes;
create policy "coach notes" on public.progress_notes for select using (public.is_coach());
drop policy if exists "staff reviews" on public.reviews;
create policy "staff reviews" on public.reviews for all using (public.is_staff()) with check (public.is_staff());
drop policy if exists "own reviews" on public.reviews;
create policy "own reviews" on public.reviews for select using (user_id = auth.uid());
-- coaches see the players and enrollments they teach
drop policy if exists "coach players" on public.players;
create policy "coach players" on public.players for select using (public.is_coach());
drop policy if exists "coach enrollments" on public.enrollments;
create policy "coach enrollments" on public.enrollments for select using (public.is_coach());

grant select on public.pack_types, public.leagues, public.gallery_items, public.league_matches to anon, authenticated;
grant insert, update, delete on public.pack_types, public.leagues, public.gallery_items to authenticated;
grant select on public.waitlist, public.dropins, public.pack_purchases, public.gift_cards, public.league_entries,
  public.account_credits, public.class_credits, public.checkins, public.progress_notes, public.reviews to authenticated;
grant update on public.waitlist, public.dropins, public.pack_purchases, public.gift_cards, public.league_entries,
  public.reviews to authenticated;
grant delete on public.reviews to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- ---------- photo gallery storage (public bucket, staff uploads) ----------
insert into storage.buckets (id, name, public) values ('gallery', 'gallery', true) on conflict (id) do update set public = true;
drop policy if exists "gallery public read" on storage.objects;
drop policy if exists "gallery staff insert" on storage.objects;
drop policy if exists "gallery staff update" on storage.objects;
drop policy if exists "gallery staff delete" on storage.objects;
create policy "gallery public read" on storage.objects for select using (bucket_id = 'gallery');
create policy "gallery staff insert" on storage.objects for insert to authenticated with check (bucket_id = 'gallery' and public.is_staff());
create policy "gallery staff update" on storage.objects for update to authenticated using (bucket_id = 'gallery' and public.is_staff());
create policy "gallery staff delete" on storage.objects for delete to authenticated using (bucket_id = 'gallery' and public.is_staff());

-- ---------- confirmations for the new tables ----------
do $$
declare t text;
begin
  foreach t in array array['waitlist','dropins','pack_purchases','gift_cards','league_entries','reviews'] loop
    execute format('drop trigger if exists notify_new on public.%I', t);
    execute format('create trigger notify_new after insert on public.%I for each row execute function public.notify_new_row()', t);
  end loop;
end $$;

-- ---------- paid → credits / gift codes ----------
create or replace function public.on_pack_paid() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' then
    insert into class_credits (email, delta, reason, ref) values (lower(new.email), new.credits, 'Bought ' || new.credits || '-class pack', new.ref);
    if new.status = 'pending' then new.status := 'active'; end if;
  end if;
  return new;
end $$;
drop trigger if exists pack_paid on public.pack_purchases;
create trigger pack_paid before update of payment_status on public.pack_purchases for each row execute function public.on_pack_paid();

create or replace function public.new_gift_code() returns text
language plpgsql volatile set search_path = public as $$
declare c text; a text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  loop
    c := 'APXG-';
    for i in 1..8 loop
      c := c || substr(a, 1 + floor(random() * length(a))::int, 1);
      if i = 4 then c := c || '-'; end if;
    end loop;
    exit when not exists (select 1 from gift_cards where code = c);
  end loop;
  return c;
end $$;

create or replace function public.on_gift_paid() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' and new.code is null then
    new.code := new_gift_code();
    new.balance := new.amount;
    new.status := 'active';
  end if;
  return new;
end $$;
drop trigger if exists gift_paid on public.gift_cards;
create trigger gift_paid before update of payment_status on public.gift_cards for each row execute function public.on_gift_paid();

create or replace function public.after_gift_paid() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.code is not null and old.code is null then perform job_post('gift_deliver', jsonb_build_object('id', new.id)); end if;
  return new;
end $$;
drop trigger if exists gift_deliver on public.gift_cards;
create trigger gift_deliver after update on public.gift_cards for each row execute function public.after_gift_paid();

create or replace function public.on_league_paid() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' and new.status = 'pending' then new.status := 'confirmed'; end if;
  return new;
end $$;
drop trigger if exists league_paid on public.league_entries;
create trigger league_paid before update of payment_status on public.league_entries for each row execute function public.on_league_paid();

-- ---------- waitlist: offer the spot when someone cancels ----------
create or replace function public.offer_waitlist(p_kind text, p_item text) returns void
language plpgsql security definer set search_path = public as $$
declare w uuid;
begin
  select id into w from waitlist where kind = p_kind and item_id = p_item and status = 'waiting' order by created_at limit 1 for update skip locked;
  if w is null then return; end if;
  update waitlist set status = 'offered', offered_at = now() where id = w;
  perform job_post('waitlist_offer', jsonb_build_object('id', w));
end $$;
revoke execute on function public.offer_waitlist(text, text) from public, anon, authenticated;

create or replace function public.on_spot_freed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    if tg_table_name = 'camp_registrations' then perform offer_waitlist('camp', new.camp_id);
    elsif tg_table_name = 'event_entries' then perform offer_waitlist('event', new.event_id);
    elsif tg_table_name = 'enrollments' then perform offer_waitlist('batch', new.batch_id);
    elsif tg_table_name = 'league_entries' then perform offer_waitlist('league', new.league_id);
    end if;
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['camp_registrations','event_entries','enrollments','league_entries'] loop
    execute format('drop trigger if exists spot_freed on public.%I', t);
    execute format('create trigger spot_freed after update of status on public.%I for each row execute function public.on_spot_freed()', t);
  end loop;
end $$;

-- ---------- public read functions ----------
create or replace function public.event_spots()
returns table (event_id text, spots_left int)
language sql stable security definer set search_path = public as $$
  select e.id, greatest(e.capacity - count(x.id), 0)::int
  from events e left join event_entries x on x.event_id = e.id and x.status <> 'cancelled'
  group by e.id, e.capacity
$$;

create or replace function public.league_spots()
returns table (league_id text, entries int, spots_left int)
language sql stable security definer set search_path = public as $$
  select l.id, count(x.id)::int, greatest(l.max_players - count(x.id), 0)::int
  from leagues l left join league_entries x on x.league_id = l.id and x.status <> 'cancelled'
  group by l.id, l.max_players
$$;

-- Court map: which court is booked in each hour of the day
create or replace function public.court_grid(p_sport text, p_date date)
returns table (court_id int, court_name text, start_hour numeric, booked boolean)
language sql stable security definer set search_path = public as $$
  with oh as (select * from open_hours(p_date)),
       hrs as (select generate_series(oh.open_h, oh.close_h - 1, 1)::numeric as h from oh)
  select c.id, c.name, hrs.h,
         exists (select 1 from bookings b where b.court_id = c.id and b.status <> 'cancelled'
                  and tstzrange(b.starts_at, b.ends_at) && tstzrange(local_ts(p_date, hrs.h), local_ts(p_date, hrs.h + 1)))
  from courts c cross join hrs
  where c.sport = p_sport and c.active and p_date between academy_today() and academy_today() + 14
  order by c.id, hrs.h
$$;

create or replace function public.short_name(n text) returns text
language sql immutable as $$
  select case when position(' ' in trim(coalesce(n,''))) > 0
    then split_part(trim(n), ' ', 1) || ' ' || upper(left(regexp_replace(trim(n), '^.*\s', ''), 1)) || '.'
    else coalesce(nullif(trim(n), ''), 'Player') end
$$;

create or replace function public.league_board(p_league text)
returns jsonb
language sql stable security definer set search_path = public as $$
  with e as (
    select x.id, short_name(x.name) as nm, x.rank, x.created_at,
      (select count(*) from league_matches m where m.status = 'reported' and (m.p1 = x.id or m.p2 = x.id)) as played,
      (select count(*) from league_matches m where m.status = 'reported' and m.winner = x.id) as wins
    from league_entries x where x.league_id = p_league and x.status <> 'cancelled')
  select jsonb_build_object(
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', nm, 'rank', rank, 'played', played,
        'wins', wins, 'losses', played - wins, 'points', wins * 2) order by coalesce(rank, 999), wins desc, played, created_at) from e), '[]'::jsonb),
    'matches', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'round', m.round, 'p1', m.p1, 'p2', m.p2,
        'p1name', short_name(a.name), 'p2name', short_name(b.name), 'score', m.score, 'winner', m.winner,
        'status', m.status, 'played_at', m.played_at) order by m.round, m.created_at)
      from league_matches m join league_entries a on a.id = m.p1 join league_entries b on b.id = m.p2
      where m.league_id = p_league), '[]'::jsonb))
$$;

create or replace function public.public_reviews()
returns table (display_name text, rating int, body text, about text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select display_name, rating, body, about, created_at from reviews where approved order by created_at desc limit 12
$$;

-- ---------- member functions ----------
create or replace function public.my_wallet() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'credit', coalesce((select sum(amount) from account_credits where my_email() <> '' and lower(email) = my_email()), 0),
    'classes', coalesce((select sum(delta) from class_credits where my_email() <> '' and lower(email) = my_email()), 0),
    'history', coalesce((select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('at', created_at, 'what', reason, 'money', amount) x from account_credits where my_email() <> '' and lower(email) = my_email()
        union all
        select jsonb_build_object('at', created_at, 'what', reason, 'classes', delta) from class_credits where my_email() <> '' and lower(email) = my_email()) s), '[]'::jsonb))
$$;

create or replace function public.redeem_gift(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g gift_cards; v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
begin
  if auth.uid() is null or my_email() = '' then raise exception 'sign_in_required'; end if;
  if v_code !~ '^APXG-' then v_code := 'APXG-' || v_code; end if;
  if length(v_code) = 13 then v_code := left(v_code, 9) || '-' || right(v_code, 4); end if;
  select * into g from gift_cards where code = v_code for update;
  if not found then raise exception 'invalid_code'; end if;
  if g.status <> 'active' or g.balance <= 0 then raise exception 'already_used'; end if;
  insert into account_credits (email, amount, reason, ref) values (my_email(), g.balance, 'Gift card ' || g.code, g.ref);
  update gift_cards set balance = 0, status = 'redeemed', redeemed_by = my_email() where id = g.id;
  return jsonb_build_object('ok', true, 'amount', g.balance);
end $$;

create or replace function public.submit_review(p_ref text, p_rating int, p_body text, p_about text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_about text := coalesce(nullif(trim(p_about), ''), 'General'); v_found text; v_name text; v_ref text := nullif(trim(p_ref), '');
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'invalid_rating'; end if;
  if length(trim(coalesce(p_body, ''))) < 10 then raise exception 'review_too_short'; end if;
  if v_ref is not null then
    if exists (select 1 from reviews where ref = v_ref) then raise exception 'already_reviewed'; end if;
    select case when x.k = 'b' then x.sport || ' court' when x.k = 't' then 'Free ' || lower(x.sport) || ' class'
                when x.k = 'e' then 'Coaching' when x.k = 'c' then 'Camp' else 'Drop-in class' end into v_found
    from (
      select 'b' k, sport, email, user_id, ref from bookings where ref = v_ref and starts_at < now()
      union all select 't', sport, email, user_id, ref from trials where ref = v_ref and starts_at < now()
      union all select 'e', '', email, user_id, ref from enrollments where ref = v_ref
      union all select 'c', '', email, user_id, ref from camp_registrations where ref = v_ref
      union all select 'd', '', email, user_id, ref from dropins where ref = v_ref and starts_at < now()) x
    where x.user_id = auth.uid() or lower(x.email) = my_email() limit 1;
    if v_found is null then raise exception 'not_found'; end if;
    v_about := v_found;
  elsif (select count(*) from reviews where user_id = auth.uid() and created_at > now() - interval '1 day') >= 2 then
    raise exception 'rate_limited';
  end if;
  select coalesce(nullif(full_name, ''), split_part(email, '@', 1)) into v_name from profiles where id = auth.uid();
  insert into reviews (user_id, email, display_name, rating, body, about, ref)
  values (auth.uid(), my_email(), short_name(v_name), p_rating, left(trim(p_body), 1200), v_about, v_ref);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.my_progress() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('player_id', p.id, 'player', p.full_name,
     'programs', (select jsonb_agg(distinct pr.name) from enrollments e join batches b on b.id = e.batch_id join programs pr on pr.id = b.program_id
                  where e.player_id = p.id and e.status <> 'cancelled'),
     'notes', coalesce((select jsonb_agg(jsonb_build_object('at', n.created_at, 'coach', n.coach_name, 'ratings', n.ratings, 'note', n.note) order by n.created_at desc)
                  from progress_notes n where n.player_id = p.id), '[]'::jsonb))), '[]'::jsonb)
  from players p
  where p.parent_id = auth.uid()
     or exists (select 1 from enrollments e where e.player_id = p.id and (e.user_id = auth.uid() or (my_email() <> '' and lower(e.email) = my_email())))
$$;

-- ---------- coach / staff functions ----------
create or replace function public.coach_batches() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_coach() then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'name', p.name, 'sport', p.sport, 'level', p.level, 'age_group', p.age_group, 'days', b.days,
      'start_time', b.start_time, 'capacity', b.capacity, 'coach_id', b.coach_id, 'coach_name', b.coach_name,
      'enrolled', (select count(*) from enrollments e where e.batch_id = b.id and e.status <> 'cancelled')) order by p.sport, b.start_time)
    from batches b join programs p on p.id = b.program_id
    where is_staff() or b.coach_id = auth.uid()), '[]'::jsonb) end
$$;

create or replace function public.batch_roster(p_batch text, p_date date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := coalesce(p_date, academy_today()); r jsonb;
begin
  if not (is_staff() or exists (select 1 from batches where id = p_batch and coach_id = auth.uid())) then raise exception 'coach_only'; end if;
  select jsonb_build_object('date', d,
    'enrolled', coalesce((select jsonb_agg(jsonb_build_object('ref', e.ref, 'player', e.player_name, 'age', e.player_age, 'player_id', e.player_id,
        'parent', e.name, 'email', e.email, 'phone', e.phone, 'status', e.status, 'paid', e.payment_status,
        'checked_in', exists (select 1 from checkins c where c.ref = e.ref and (c.created_at at time zone 'America/Chicago')::date = d),
        'notes', (select count(*) from progress_notes n where n.player_id = e.player_id)) order by e.player_name)
      from enrollments e where e.batch_id = p_batch and e.status <> 'cancelled'), '[]'::jsonb),
    'dropins', coalesce((select jsonb_agg(jsonb_build_object('ref', x.ref, 'player', x.player_name, 'email', x.email, 'phone', x.phone,
        'status', x.status, 'paid', x.payment_status,
        'checked_in', exists (select 1 from checkins c where c.ref = x.ref)) order by x.player_name)
      from dropins x where x.batch_id = p_batch and x.class_date = d and x.status <> 'cancelled'), '[]'::jsonb)) into r;
  return r;
end $$;

create or replace function public.add_progress(p_player uuid, p_batch text, p_ratings jsonb, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not (is_staff() or exists (select 1 from batches b join enrollments e on e.batch_id = b.id
           where b.coach_id = auth.uid() and e.player_id = p_player)) then raise exception 'coach_only'; end if;
  if not exists (select 1 from players where id = p_player) then raise exception 'not_found'; end if;
  select coalesce(nullif(full_name, ''), email) into v_name from profiles where id = auth.uid();
  insert into progress_notes (player_id, batch_id, coach_id, coach_name, ratings, note)
  values (p_player, p_batch, auth.uid(), v_name, coalesce(p_ratings, '{}'::jsonb), left(p_note, 2000));
  return jsonb_build_object('ok', true);
end $$;

-- Front-desk / coach check-in by reference number (from a QR code or typed)
create or replace function public.check_in(p_ref text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ref text := upper(trim(coalesce(p_ref, ''))); v_kind text; v_name text; v_what text; v_when timestamptz;
  v_paid text; v_status text; v_price numeric; v_prev timestamptz; v_by text;
begin
  if not is_coach() then raise exception 'staff_only'; end if;
  v_ref := regexp_replace(v_ref, '^APXCHK:', '');
  select 'Court booking', b.name, b.sport || ' · ' || c.name, b.starts_at, b.payment_status, b.status, b.price
    into v_kind, v_name, v_what, v_when, v_paid, v_status, v_price from bookings b join courts c on c.id = b.court_id where b.ref = v_ref;
  if v_kind is null then
    select 'Free trial class', coalesce(t.player_name, t.name), t.sport, t.starts_at, 'paid', t.status, 0
      into v_kind, v_name, v_what, v_when, v_paid, v_status, v_price from trials t where t.ref = v_ref; end if;
  if v_kind is null then
    select 'Drop-in class', d.player_name, p.name, d.starts_at, d.payment_status, d.status, d.price
      into v_kind, v_name, v_what, v_when, v_paid, v_status, v_price
      from dropins d join batches b on b.id = d.batch_id join programs p on p.id = b.program_id where d.ref = v_ref; end if;
  if v_kind is null then
    select 'Coaching', e.player_name, p.name, null, e.payment_status, e.status, e.price
      into v_kind, v_name, v_what, v_when, v_paid, v_status, v_price
      from enrollments e join batches b on b.id = e.batch_id join programs p on p.id = b.program_id where e.ref = v_ref; end if;
  if v_kind is null then
    select 'Camp', r.camper_name, c.name || ' · ' || r.session, null, r.payment_status, r.status, r.price
      into v_kind, v_name, v_what, v_when, v_paid, v_status, v_price from camp_registrations r join camps c on c.id = r.camp_id where r.ref = v_ref; end if;
  if v_kind is null then
    select 'Event', x.name, e.name || ' · ' || x.category, null, x.payment_status, x.status, x.price
      into v_kind, v_name, v_what, v_when, v_paid, v_status, v_price from event_entries x join events e on e.id = x.event_id where x.ref = v_ref; end if;
  if v_kind is null then raise exception 'not_found'; end if;
  if v_status = 'cancelled' then
    return jsonb_build_object('ok', false, 'reason', 'cancelled', 'kind', v_kind, 'name', v_name, 'what', v_what, 'when', v_when, 'ref', v_ref);
  end if;
  select created_at into v_prev from checkins where ref = v_ref
    and (created_at at time zone 'America/Chicago')::date = (now() at time zone 'America/Chicago')::date order by created_at desc limit 1;
  if v_prev is null then
    select coalesce(nullif(full_name, ''), email) into v_by from profiles where id = auth.uid();
    insert into checkins (ref, kind, name, detail, checked_by, checked_by_name) values (v_ref, v_kind, v_name, v_what, auth.uid(), v_by);
    update trials set status = 'attended' where ref = v_ref and status in ('pending','confirmed');
    update dropins set status = 'attended' where ref = v_ref and status in ('pending','confirmed');
  end if;
  return jsonb_build_object('ok', true, 'already', v_prev is not null, 'at', coalesce(v_prev, now()), 'kind', v_kind, 'name', v_name,
    'what', v_what, 'when', v_when, 'paid', coalesce(v_paid, 'unpaid') = 'paid' or coalesce(v_price, 0) = 0,
    'amount', v_price, 'ref', v_ref);
end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t date := academy_today(); r jsonb;
begin
  if not is_staff() then raise exception 'staff_only'; end if;
  select jsonb_build_object(
    'today', t,
    'bookings_today', (select count(*) from bookings where status <> 'cancelled' and (starts_at at time zone 'America/Chicago')::date = t),
    'checkins_today', (select count(*) from checkins where (created_at at time zone 'America/Chicago')::date = t),
    'revenue_month', (select coalesce(sum(amount - refunded_amount), 0) from payments where status in ('paid','partially_refunded') and created_at >= date_trunc('month', now())),
    'revenue_last_month', (select coalesce(sum(amount - refunded_amount), 0) from payments where status in ('paid','partially_refunded')
        and created_at >= date_trunc('month', now()) - interval '1 month' and created_at < date_trunc('month', now())),
    'revenue_week', (select coalesce(sum(amount - refunded_amount), 0) from payments where status in ('paid','partially_refunded') and created_at >= now() - interval '7 days'),
    'active_members', (select count(*) from memberships where status = 'active'),
    'new_members_30', (select count(*) from memberships where status <> 'cancelled' and created_at >= now() - interval '30 days'),
    'new_accounts_30', (select count(*) from profiles where created_at >= now() - interval '30 days'),
    'cancellations_30', (select count(*) from bookings where status = 'cancelled' and created_at >= now() - interval '30 days')
                      + (select count(*) from memberships where status = 'cancelled' and created_at >= now() - interval '30 days'),
    'waitlist', (select count(*) from waitlist where status = 'waiting'),
    'reviews_pending', (select count(*) from reviews where not approved),
    'weekly', (select jsonb_agg(jsonb_build_object('week', to_char(w, 'Mon DD'),
        'revenue', (select coalesce(sum(amount - refunded_amount), 0) from payments where status in ('paid','partially_refunded') and created_at >= w and created_at < w + interval '7 days'),
        'bookings', (select count(*) from bookings where status <> 'cancelled' and created_at >= w and created_at < w + interval '7 days')) order by w)
      from generate_series(date_trunc('week', now()) - interval '7 weeks', date_trunc('week', now()), interval '1 week') w),
    'by_sport', (select jsonb_agg(jsonb_build_object('sport', s.name, 'hours',
        (select coalesce(sum(extract(epoch from ends_at - starts_at) / 3600), 0) from bookings b where b.sport = s.name and b.status <> 'cancelled' and b.starts_at >= now() - interval '30 days'))) from sports s),
    'schedule', coalesce((select jsonb_agg(jsonb_build_object('ref', b.ref, 'name', b.name, 'court', c.name, 'sport', b.sport, 'starts_at', b.starts_at,
        'ends_at', b.ends_at, 'paid', b.payment_status, 'checked_in', exists (select 1 from checkins k where k.ref = b.ref)) order by b.starts_at)
      from bookings b join courts c on c.id = b.court_id where b.status <> 'cancelled' and (b.starts_at at time zone 'America/Chicago')::date = t), '[]'::jsonb),
    'trials_today', coalesce((select jsonb_agg(jsonb_build_object('ref', ref, 'name', coalesce(player_name, name), 'sport', sport, 'starts_at', starts_at,
        'checked_in', exists (select 1 from checkins k where k.ref = trials.ref)) order by starts_at)
      from trials where status <> 'cancelled' and (starts_at at time zone 'America/Chicago')::date = t), '[]'::jsonb),
    'recent_payments', coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
        select jsonb_build_object('id', id, 'ref', ref, 'email', email, 'amount', amount, 'refunded', refunded_amount, 'status', status,
          'description', description, 'provider', provider, 'created_at', created_at) x
        from payments order by created_at desc limit 25) s), '[]'::jsonb)) into r;
  return r;
end $$;

create or replace function public.team_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_staff() then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'email', email, 'role', role) order by role, full_name)
    from profiles where role <> 'member'), '[]'::jsonb) end
$$;

create or replace function public.set_role(p_email text, p_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  if not is_admin() then raise exception 'admin_only'; end if;
  if p_role not in ('member','coach','staff') then raise exception 'invalid_role'; end if;
  select * into p from profiles where lower(email) = lower(trim(p_email));
  if not found then raise exception 'not_found'; end if;
  if p.role = 'admin' then raise exception 'cannot_change_admin'; end if;
  update profiles set role = p_role where id = p.id;
  return jsonb_build_object('ok', true, 'name', p.full_name, 'role', p_role);
end $$;

create or replace function public.waitlist_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when not is_staff() then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'ref', w.ref, 'name', w.name, 'email', w.email,
      'kind', w.kind, 'item', coalesce(c.name, e.name, p.name, l.name, w.item_id), 'status', w.status, 'created_at', w.created_at) order by w.created_at)
    from waitlist w left join camps c on w.kind = 'camp' and c.id = w.item_id left join events e on w.kind = 'event' and e.id = w.item_id
      left join batches b on w.kind = 'batch' and b.id = w.item_id left join programs p on p.id = b.program_id
      left join leagues l on w.kind = 'league' and l.id = w.item_id
    where w.status in ('waiting','offered')), '[]'::jsonb) end
$$;

create or replace function public.staff_offer_waitlist(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'staff_only'; end if;
  update waitlist set status = 'offered', offered_at = now() where id = p_id and status in ('waiting','offered');
  if not found then raise exception 'not_found'; end if;
  perform job_post('waitlist_offer', jsonb_build_object('id', p_id));
  return jsonb_build_object('ok', true);
end $$;

-- ---------- leagues ----------
create or replace function public.league_generate(p_league text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l leagues; ids uuid[]; n int; r int; i int; a uuid; b uuid; made int := 0; rot uuid[];
begin
  if not is_staff() then raise exception 'staff_only'; end if;
  select * into l from leagues where id = p_league;
  if not found then raise exception 'not_found'; end if;
  select array_agg(id order by created_at) into ids from league_entries where league_id = p_league and status <> 'cancelled';
  n := coalesce(array_length(ids, 1), 0);
  if n < 2 then raise exception 'not_enough_players'; end if;
  -- ladder: rank by sign-up order, keep existing ranks
  update league_entries x set rank = s.rn from (
    select id, row_number() over (order by coalesce(rank, 9999), created_at) rn from league_entries where league_id = p_league and status <> 'cancelled') s
    where x.id = s.id;
  if l.format = 'round_robin' then
    delete from league_matches where league_id = p_league and status = 'scheduled';
    rot := ids;
    if n % 2 = 1 then rot := rot || null::uuid; n := n + 1; end if;
    for r in 1..n - 1 loop
      for i in 1..n / 2 loop
        a := rot[i]; b := rot[n + 1 - i];
        if a is not null and b is not null and not exists (select 1 from league_matches m where m.league_id = p_league
             and ((m.p1 = a and m.p2 = b) or (m.p1 = b and m.p2 = a))) then
          insert into league_matches (league_id, round, p1, p2) values (p_league, r, a, b); made := made + 1;
        end if;
      end loop;
      rot := array[rot[1]] || rot[n] || rot[2:n - 1];
    end loop;
  end if;
  update leagues set status = 'running' where id = p_league and status = 'open';
  return jsonb_build_object('ok', true, 'players', coalesce(array_length(ids, 1), 0), 'matches', made);
end $$;

create or replace function public.my_league_entries() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'ref', x.ref, 'league_id', x.league_id, 'league', l.name, 'format', l.format,
     'sport', l.sport, 'rank', x.rank, 'status', x.status, 'league_status', l.status, 'payment_status', x.payment_status, 'price', x.price,
     'matches', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'round', m.round, 'opponent', short_name(case when m.p1 = x.id then b.name else a.name end),
        'opponent_id', case when m.p1 = x.id then m.p2 else m.p1 end, 'score', m.score, 'won', m.winner = x.id, 'status', m.status) order by m.round)
       from league_matches m join league_entries a on a.id = m.p1 join league_entries b on b.id = m.p2 where m.p1 = x.id or m.p2 = x.id), '[]'::jsonb))), '[]'::jsonb)
  from league_entries x join leagues l on l.id = x.league_id
  where x.status <> 'cancelled' and (x.user_id = auth.uid() or (my_email() <> '' and lower(x.email) = my_email()))
$$;

create or replace function public.league_report(p_match uuid, p_winner uuid, p_score text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m league_matches; l leagues; wr int; lr int; loser uuid;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into m from league_matches where id = p_match for update;
  if not found then raise exception 'not_found'; end if;
  if not (is_staff() or exists (select 1 from league_entries x where x.id in (m.p1, m.p2) and lower(x.email) = my_email())) then raise exception 'not_your_match'; end if;
  if m.status = 'reported' and not is_staff() then raise exception 'already_reported'; end if;
  if p_winner not in (m.p1, m.p2) then raise exception 'invalid_winner'; end if;
  if length(trim(coalesce(p_score, ''))) < 3 then raise exception 'invalid_score'; end if;
  update league_matches set winner = p_winner, score = left(trim(p_score), 60), status = 'reported', reported_by = auth.uid(), played_at = now() where id = m.id;
  select * into l from leagues where id = m.league_id;
  if l.format = 'ladder' then
    loser := case when p_winner = m.p1 then m.p2 else m.p1 end;
    select rank into wr from league_entries where id = p_winner;
    select rank into lr from league_entries where id = loser;
    if wr is not null and lr is not null and wr > lr then
      update league_entries set rank = rank + 1 where league_id = l.id and status <> 'cancelled' and rank >= lr and rank < wr;
      update league_entries set rank = lr where id = p_winner;
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ladder_challenge(p_league text, p_opponent uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me league_entries; op league_entries; l leagues;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into l from leagues where id = p_league;
  if not found or l.format <> 'ladder' then raise exception 'not_found'; end if;
  select * into me from league_entries where league_id = p_league and status = 'confirmed' and lower(email) = my_email();
  if not found then raise exception 'not_in_league'; end if;
  select * into op from league_entries where id = p_opponent and league_id = p_league and status = 'confirmed';
  if not found or op.id = me.id then raise exception 'invalid_opponent'; end if;
  if me.rank is null or op.rank is null or op.rank >= me.rank or me.rank - op.rank > 3 then raise exception 'out_of_range'; end if;
  if exists (select 1 from league_matches m where m.league_id = p_league and m.status = 'scheduled' and (m.p1 in (me.id, op.id) or m.p2 in (me.id, op.id))) then
    raise exception 'open_challenge';
  end if;
  insert into league_matches (league_id, round, p1, p2) values (p_league, 0, me.id, op.id);
  update leagues set status = 'running' where id = p_league and status = 'open';
  return jsonb_build_object('ok', true);
end $$;

-- ---------- the one entry point for every form (adds waitlist, drop-in, packs, gift cards, leagues) ----------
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
  v_pref   int := nullif(p_data ->> 'court', '')::int;
  v_player uuid;
  v_rate   numeric;
  v_n      int;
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
  if (select count(*) from waivers w where w.email = v_email and w.accepted_at > now() - interval '10 minutes') >= (case when v_uid is null then 6 else 12 end)
     or (p_flow = 'contact' and (select count(*) from contact_messages c where lower(c.email) = v_email and c.created_at > now() - interval '10 minutes') >= 3) then
    raise exception 'rate_limited';
  end if;

  if p_flow = 'book' then
    v_date := (p_data ->> 'date')::date;
    v_h    := (p_data ->> 'time')::numeric;
    v_dur  := (p_data ->> 'dur')::numeric;
    if v_dur is null or v_dur not in (1, 1.5, 2) then raise exception 'invalid_duration'; end if;
    if v_h is null or v_h * 2 <> floor(v_h * 2) then raise exception 'invalid_time'; end if;
    if v_date is null or v_date < academy_today() or v_date > academy_today() + 14 then raise exception 'invalid_date'; end if;
    select o.open_h, o.close_h into v_open, v_close from open_hours(v_date) o;
    if v_h < v_open or v_h + v_dur > v_close then raise exception 'outside_hours'; end if;
    v_start := local_ts(v_date, v_h);
    v_end   := local_ts(v_date, v_h + v_dur);
    if v_start <= now() then raise exception 'time_passed'; end if;
    select hourly_rate into v_rate from sports where name = v_sport;
    if v_rate is null then raise exception 'invalid_sport'; end if;
    v_member := exists (select 1 from memberships m where lower(m.email) = v_email and m.status = 'active');
    v_price  := round(v_rate * v_dur * case when v_member then 0.8 else 1 end, 2);
    for r in select c.id, c.name from courts c where c.sport = v_sport and c.active order by (c.id = v_pref) desc nulls last, c.id loop
      begin
        insert into bookings (ref, user_id, name, email, phone, court_id, sport, starts_at, ends_at, member_rate, price)
        values (v_ref, v_uid, v_name, v_email, v_phone, r.id, v_sport, v_start, v_end, v_member, v_price);
        v_court := r.id;
        v_extra := jsonb_build_object('court', r.name, 'court_id', r.id, 'member_rate', v_member,
                     'preferred_taken', v_pref is not null and r.id <> v_pref, 'starts_at', v_start, 'ends_at', v_end);
        exit;
      exception when exclusion_violation then
        null;
      end;
    end loop;
    if v_court is null then raise exception 'slot_taken'; end if;

  elsif p_flow = 'trial' then
    v_date := (p_data ->> 'date')::date;
    v_h    := (p_data ->> 'time')::numeric;
    if not exists (select 1 from sports where name = v_sport) then raise exception 'invalid_sport'; end if;
    if v_date is null or v_date < academy_today() or v_date > academy_today() + 14 or v_h is null then raise exception 'invalid_date'; end if;
    if v_h * 2 <> floor(v_h * 2) then raise exception 'invalid_time'; end if;
    select o.open_h, o.close_h into v_open, v_close from open_hours(v_date) o;
    if v_h < v_open or v_h + 1 > v_close then raise exception 'outside_hours'; end if;
    v_start := local_ts(v_date, v_h);
    if v_start <= now() then raise exception 'time_passed'; end if;
    insert into trials (ref, user_id, name, email, phone, sport, age_group, player_name, notes, starts_at)
    values (v_ref, v_uid, v_name, v_email, v_phone, v_sport, coalesce(p_data ->> 'who', 'Adult'),
            nullif(trim(p_data ->> 'player'), ''), left(p_data ->> 'notes', 1000), v_start);
    v_extra := jsonb_build_object('starts_at', v_start, 'ends_at', v_start + interval '1 hour');

  elsif p_flow = 'member' then
    select * into r from plans where id = p_data ->> 'plan';
    if not found then raise exception 'invalid_plan'; end if;
    if coalesce(p_data ->> 'bill', '') not in ('Monthly', 'Annual') then raise exception 'invalid_billing'; end if;
    if r.single_sport and not exists (select 1 from sports where name = p_data ->> 'msport') then raise exception 'invalid_sport'; end if;
    v_date := (p_data ->> 'start')::date;
    if v_date is null or v_date < academy_today() or v_date > academy_today() + 90 then raise exception 'invalid_date'; end if;
    if exists (select 1 from memberships m where lower(m.email) = v_email and m.status in ('pending', 'active')
               and (m.status = 'active' or m.created_at > now() - interval '30 days')) then
      raise exception 'already_member';
    end if;
    v_price := case when p_data ->> 'bill' = 'Annual' then r.monthly_price * 10 else r.monthly_price end;
    insert into memberships (ref, user_id, name, email, phone, plan_id, sport, billing, start_date, household, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, r.id,
            case when r.single_sport then p_data ->> 'msport' end,
            p_data ->> 'bill', v_date, left(p_data ->> 'household', 500), v_price);

  elsif p_flow = 'coach' then
    select b.id, b.capacity, p.monthly_price into r
      from batches b join programs p on p.id = b.program_id where b.id = p_data ->> 'batch';
    if not found then raise exception 'invalid_batch'; end if;
    perform 1 from batches where id = r.id for update;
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
    if not found or r.event_date < academy_today() then raise exception 'invalid_event'; end if;
    if not (p_data ->> 'fmt' = any (r.categories)) then raise exception 'invalid_category'; end if;
    perform 1 from events where id = r.id for update;
    if (select count(*) from event_entries x where x.event_id = r.id and x.status <> 'cancelled') >= r.capacity then
      raise exception 'event_full';
    end if;
    v_price := r.fee;
    insert into event_entries (ref, user_id, name, email, phone, event_id, category, partner, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, r.id, p_data ->> 'fmt', nullif(trim(p_data ->> 'partner'), ''), v_price);
    v_extra := jsonb_build_object('event_date', r.event_date);

  elsif p_flow = 'string' then
    v_price := case p_data ->> 'svc' when 'Standard' then 22 when 'Same-day' then 30 when 'Premium' then 38 end;
    if v_price is null then raise exception 'invalid_service'; end if;
    v_date := (p_data ->> 'date')::date;
    if v_date is null or v_date < academy_today() or v_date > academy_today() + 30 then raise exception 'invalid_date'; end if;
    insert into stringing_orders (ref, user_id, name, email, phone, service, tension, drop_off, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, p_data ->> 'svc', p_data ->> 'tension', v_date, v_price);

  elsif p_flow = 'refer' then
    if coalesce(lower(p_data ->> 'femail'), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or nullif(trim(p_data ->> 'fname'), '') is null then
      raise exception 'invalid_friend';
    end if;
    insert into referrals (ref, user_id, name, email, phone, friend_name, friend_email)
    values (v_ref, v_uid, v_name, v_email, v_phone, trim(p_data ->> 'fname'), lower(trim(p_data ->> 'femail')));

  elsif p_flow = 'waitlist' then
    if coalesce(p_data ->> 'kind', '') not in ('camp','event','batch','league') then raise exception 'invalid_waitlist'; end if;
    if (p_data ->> 'kind' = 'camp' and not exists (select 1 from camps where id = p_data ->> 'item'))
       or (p_data ->> 'kind' = 'event' and not exists (select 1 from events where id = p_data ->> 'item'))
       or (p_data ->> 'kind' = 'batch' and not exists (select 1 from batches where id = p_data ->> 'item'))
       or (p_data ->> 'kind' = 'league' and not exists (select 1 from leagues where id = p_data ->> 'item')) then
      raise exception 'invalid_waitlist';
    end if;
    begin
      insert into waitlist (ref, user_id, name, email, phone, kind, item_id, notes)
      values (v_ref, v_uid, v_name, v_email, v_phone, p_data ->> 'kind', p_data ->> 'item', left(p_data ->> 'notes', 500));
    exception when unique_violation then raise exception 'already_waitlisted';
    end;
    select count(*) into v_n from waitlist where kind = p_data ->> 'kind' and item_id = p_data ->> 'item' and status = 'waiting';
    v_extra := jsonb_build_object('position', v_n);

  elsif p_flow = 'dropin' then
    select b.id, b.capacity, b.days, b.start_time, b.duration_min, p.name into r
      from batches b join programs p on p.id = b.program_id where b.id = p_data ->> 'batch';
    if not found then raise exception 'invalid_batch'; end if;
    v_date := (p_data ->> 'date')::date;
    if v_date is null or v_date < academy_today() or v_date > academy_today() + 14 then raise exception 'invalid_date'; end if;
    if not (to_char(v_date, 'Dy') = any (r.days)) then raise exception 'no_class_that_day'; end if;
    v_start := local_ts(v_date, extract(hour from r.start_time) + extract(minute from r.start_time) / 60.0);
    if v_start <= now() then raise exception 'time_passed'; end if;
    perform 1 from batches where id = r.id for update;
    if (select count(*) from enrollments e where e.batch_id = r.id and e.status <> 'cancelled')
       + (select count(*) from dropins d where d.batch_id = r.id and d.class_date = v_date and d.status <> 'cancelled') >= r.capacity then
      raise exception 'batch_full';
    end if;
    v_player := null;
    if coalesce((p_data ->> 'use_credit')::boolean, true)
       and coalesce((select sum(delta) from class_credits c where lower(c.email) = v_email), 0) >= 1 then
      insert into class_credits (email, delta, reason, ref) values (v_email, -1, 'Drop-in: ' || r.name || ' on ' || to_char(v_date, 'Mon DD'), v_ref);
      insert into dropins (ref, user_id, name, email, phone, batch_id, class_date, starts_at, player_name, used_credit, price, status, payment_status, paid_at)
      values (v_ref, v_uid, v_name, v_email, v_phone, r.id, v_date, v_start, coalesce(nullif(trim(p_data ->> 'player'), ''), v_name), true, 0, 'confirmed', 'paid', now());
      v_price := 0;
      v_extra := jsonb_build_object('used_credit', true, 'starts_at', v_start, 'ends_at', v_start + make_interval(mins => r.duration_min));
    else
      v_price := coalesce((select value::numeric from app_settings where key = 'dropin_price'), 25);
      insert into dropins (ref, user_id, name, email, phone, batch_id, class_date, starts_at, player_name, price)
      values (v_ref, v_uid, v_name, v_email, v_phone, r.id, v_date, v_start, coalesce(nullif(trim(p_data ->> 'player'), ''), v_name), v_price);
      v_extra := jsonb_build_object('used_credit', false, 'starts_at', v_start, 'ends_at', v_start + make_interval(mins => r.duration_min));
    end if;

  elsif p_flow = 'pack' then
    select * into r from pack_types where id = p_data ->> 'pack' and active;
    if not found then raise exception 'invalid_pack'; end if;
    v_price := r.price;
    insert into pack_purchases (ref, user_id, name, email, phone, pack_id, credits, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, r.id, r.credits, v_price);

  elsif p_flow = 'gift' then
    v_price := round((p_data ->> 'amount')::numeric, 2);
    if v_price is null or v_price < 10 or v_price > 500 then raise exception 'invalid_amount'; end if;
    if coalesce(lower(trim(p_data ->> 'remail')), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or nullif(trim(p_data ->> 'rname'), '') is null then
      raise exception 'invalid_recipient';
    end if;
    insert into gift_cards (ref, user_id, name, email, phone, recipient_name, recipient_email, message, amount, price)
    values (v_ref, v_uid, v_name, v_email, v_phone, trim(p_data ->> 'rname'), lower(trim(p_data ->> 'remail')),
            left(p_data ->> 'gmsg', 500), v_price, v_price);

  elsif p_flow = 'league' then
    select * into r from leagues where id = p_data ->> 'league';
    if not found or r.status = 'finished' then raise exception 'invalid_league'; end if;
    perform 1 from leagues where id = r.id for update;
    if (select count(*) from league_entries x where x.league_id = r.id and x.status <> 'cancelled') >= r.max_players then
      raise exception 'league_full';
    end if;
    v_price := r.fee;
    begin
      insert into league_entries (ref, user_id, name, email, phone, league_id, price, status, rank)
      values (v_ref, v_uid, v_name, v_email, v_phone, r.id, v_price, case when v_price = 0 then 'confirmed' else 'pending' end,
              case when r.format = 'ladder' then (select coalesce(max(rank), 0) + 1 from league_entries where league_id = r.id and status <> 'cancelled') end);
    exception when unique_violation then raise exception 'already_entered';
    end;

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

-- ---------- who can call what ----------
revoke execute on function public.submit_flow(text, jsonb) from public;
grant execute on function public.submit_flow(text, jsonb), public.event_spots(), public.league_spots(), public.court_grid(text, date),
  public.league_board(text), public.public_reviews(), public.short_name(text) to anon, authenticated;
grant execute on function public.my_wallet(), public.redeem_gift(text), public.submit_review(text, int, text, text), public.my_progress(),
  public.coach_batches(), public.batch_roster(text, date), public.add_progress(uuid, text, jsonb, text), public.check_in(text),
  public.admin_stats(), public.team_list(), public.set_role(text, text), public.waitlist_list(), public.staff_offer_waitlist(uuid),
  public.league_generate(text), public.my_league_entries(), public.league_report(uuid, uuid, text), public.ladder_challenge(text, uuid),
  public.is_coach(), public.is_admin() to authenticated;
revoke execute on function public.on_pack_paid(), public.on_gift_paid(), public.after_gift_paid(), public.on_league_paid(),
  public.on_spot_freed(), public.new_gift_code() from public, anon, authenticated;
