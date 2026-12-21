-- Support a reusable hosted payment page with organizer reconciliation.
alter table public.registrations
  add column if not exists payment_method text not null default 'checkout' check (payment_method in ('checkout','hosted_link')),
  add column if not exists submitted_payment_id text unique check (submitted_payment_id is null or submitted_payment_id ~ '^pay_[A-Za-z0-9]{1,100}$'),
  add column if not exists manual_reviewed_at timestamptz;
-- Replace the original checkout-only paid constraint; existing paid orders remain valid.
alter table public.registrations drop constraint registrations_check;
alter table public.registrations add constraint registrations_verified_payment_check check (
  payment_status <> 'paid' or (
    payment_id is not null and paid_at is not null and
    ((payment_method = 'checkout' and order_id is not null) or
     (payment_method = 'hosted_link' and submitted_payment_id is not null and submitted_payment_id = payment_id and manual_reviewed_at is not null))
  )
);
