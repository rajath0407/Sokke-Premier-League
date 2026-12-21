-- Run in the Supabase SQL Editor once, before opening registration.
create table if not exists public.registrations (
  id uuid primary key,
  reference text not null unique,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  player jsonb not null check (jsonb_typeof(player) = 'object'),
  consent boolean not null check (consent),
  amount_paise integer not null check (amount_paise >= 100),
  currency text not null default 'INR' check (currency = 'INR'),
  payment_mode text not null check (payment_mode in ('test','live')),
  payment_status text not null default 'creating' check (payment_status in ('creating','order_error','pending','paid')),
  order_id text unique,
  payment_id text unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check (payment_status <> 'paid' or (payment_id is not null and paid_at is not null and order_id is not null))
);
create index if not exists registrations_created_at_idx on public.registrations(created_at desc);
alter table public.registrations enable row level security;
revoke all on public.registrations from anon, authenticated;
grant select, insert, update on public.registrations to service_role;
-- Intentionally no public RLS policy. Only the server's secret key can read/write.
