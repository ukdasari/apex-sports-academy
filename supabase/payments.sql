-- =====================================================================
-- Apex Sports Academy: Stripe payments
-- Run once in Supabase → SQL Editor (safe to run again).
-- =====================================================================

-- 1. Payment status on everything that costs money
do $$
declare t text;
begin
  foreach t in array array['bookings','memberships','enrollments','camp_registrations','event_entries','stringing_orders'] loop
    execute format('alter table public.%I add column if not exists payment_status text not null default ''unpaid''', t);
    execute format('alter table public.%I add column if not exists paid_at timestamptz', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_payment_status_check');
    execute format('alter table public.%I add constraint %I check (payment_status in (''unpaid'',''paid'',''refunded'',''past_due''))', t, t || '_payment_status_check');
  end loop;
end $$;

-- Monthly / yearly billing is a Stripe subscription
alter table public.memberships add column if not exists stripe_subscription_id text;
alter table public.enrollments add column if not exists stripe_subscription_id text;

-- 2. Payment history (one row per successful charge or invoice)
alter table public.payments add column if not exists user_id uuid references auth.users on delete set null;
alter table public.payments add column if not exists kind text;
alter table public.payments add column if not exists description text;
alter table public.payments add column if not exists receipt_url text;
create unique index if not exists payments_provider_id_key on public.payments (provider_id);
create index if not exists payments_ref_idx on public.payments (ref);

-- Members can read their own payments (staff already can)
drop policy if exists "own payments" on public.payments;
create policy "own payments" on public.payments for select using (
  public.is_staff() or user_id = auth.uid() or (public.my_email() <> '' and lower(email) = public.my_email()));

-- 3. Which Stripe customer belongs to which email (server-only, hidden from the website)
create table if not exists public.stripe_customers (
  email       text primary key,
  customer_id text not null unique,
  created_at  timestamptz not null default now()
);
alter table public.stripe_customers enable row level security;   -- no policies on purpose
revoke all on public.stripe_customers from anon, authenticated;
