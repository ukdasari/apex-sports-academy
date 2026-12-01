-- =====================================================================
-- Apex Sports Academy: email & text messaging
--  1) Automatic confirmations: every new booking / sign-up / payment calls
--     the "notify" Edge Function, which emails (Resend) and texts (Twilio).
--  2) Staff messages: staff send announcements from the portal; every
--     member also gets them in their dashboard inbox.
-- Safe to run more than once.
-- =====================================================================
create extension if not exists pg_net;

create table if not exists public.app_settings (key text primary key, value text not null);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings (key, value)
  values ('notify_url', 'https://rdqseeeecvdmnawiqhyz.supabase.co/functions/v1/notify')
  on conflict (key) do update set value = excluded.value;
delete from public.app_settings where key = 'notify_secret';   -- no longer used

-- The trigger only sends the table name and row id; the function re-reads the row itself.
create or replace function public.notify_new_row() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare v_url text;
begin
  select value into v_url from app_settings where key = 'notify_url';
  if v_url is null then return new; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('table', tg_table_name, 'id', new.id),
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 8000);
  return new;
exception when others then
  return new;   -- never block a booking because a notification failed
end $$;

do $$
declare t text;
begin
  foreach t in array array['bookings','trials','memberships','enrollments','camp_registrations','event_entries',
    'stringing_orders','referrals','contact_messages','payments'] loop
    execute format('alter table public.%I add column if not exists notified_at timestamptz', t);
    execute format('update public.%I set notified_at = coalesce(notified_at, created_at)', t);
    execute format('drop trigger if exists notify_new on public.%I', t);
    execute format('create trigger notify_new after insert on public.%I for each row execute function public.notify_new_row()', t);
  end loop;
end $$;

-- ---------- staff announcements + member inbox ----------
create table if not exists public.announcements (
  id            uuid primary key default gen_random_uuid(),
  sent_by       uuid,
  sent_by_name  text,
  subject       text not null,
  message       text not null,
  audience      jsonb,
  channels      text[],
  recipients    int  not null default 0,
  emailed       int  not null default 0,
  texted        int  not null default 0,
  created_at    timestamptz not null default now()
);
alter table public.announcements enable row level security;
drop policy if exists "staff read announcements" on public.announcements;
create policy "staff read announcements" on public.announcements for select using (public.is_staff());
revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to authenticated;

create table if not exists public.member_messages (
  id               uuid primary key default gen_random_uuid(),
  announcement_id  uuid references public.announcements on delete cascade,
  user_id          uuid,
  email            text not null,
  subject          text not null,
  message          text not null,
  via              text[],
  read_at          timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists member_messages_user on public.member_messages (user_id, created_at desc);
create index if not exists member_messages_email on public.member_messages (lower(email));
alter table public.member_messages enable row level security;
drop policy if exists "own messages" on public.member_messages;
create policy "own messages" on public.member_messages for select
  using (user_id = auth.uid() or lower(email) = public.my_email());
drop policy if exists "mark own read" on public.member_messages;
create policy "mark own read" on public.member_messages for update
  using (user_id = auth.uid() or lower(email) = public.my_email())
  with check (user_id = auth.uid() or lower(email) = public.my_email());
revoke all on public.member_messages from anon, authenticated;
grant select on public.member_messages to authenticated;
grant update (read_at) on public.member_messages to authenticated;

grant select, insert, update, delete on public.announcements, public.member_messages to service_role;

-- ---------- members can edit their name/phone, but never their own role ----------
revoke update on public.profiles from authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
