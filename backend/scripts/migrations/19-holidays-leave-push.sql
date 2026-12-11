-- ============================================================
-- Migration 19: Holidays, leave requests, push notifications
-- ============================================================
-- Run this ONCE in Supabase -> SQL Editor, BEFORE deploying the new code.
-- Safe to re-run.
--
-- holidays          Company holiday calendar. One row per date. Workflow
--                   deadlines, checklist generation and recurring tasks skip
--                   these days the same way they already skip Sundays.
-- leave_requests    An employee asks for leave; MD (or a PC with "Edit
--                   Attendance") approves or rejects it. Approving writes
--                   "Leave" / "Half Day" into attendance for each working day.
-- push_subscriptions One row per browser/phone that turned notifications on.
--                   Not backed up to Sheets: it is device state, not data.
--
-- Every column is text, matching the rest of the schema.
-- ============================================================

create table if not exists public.holidays (
  date text primary key,            -- YYYY-MM-DD
  name text not null default '',
  created_at text not null default ''
);
alter table public.holidays enable row level security;

create table if not exists public.leave_requests (
  id text primary key,
  employee_id text not null,
  from_date text not null,          -- YYYY-MM-DD
  to_date text not null,            -- YYYY-MM-DD, inclusive
  type text not null default 'Full Day',   -- Full Day | Half Day
  reason text not null default '',
  status text not null default 'Pending',  -- Pending | Approved | Rejected
  decided_by text not null default '',
  decided_at text not null default '',
  decision_note text not null default '',
  created_at text not null default ''
);
create index if not exists leave_requests_employee_idx on public.leave_requests (employee_id);
alter table public.leave_requests enable row level security;

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id text not null,
  p256dh text not null,
  auth text not null,
  created_at text not null default ''
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;

-- Verify
select
  (select count(*) from public.holidays)           as holidays,
  (select count(*) from public.leave_requests)     as leave_requests,
  (select count(*) from public.push_subscriptions) as push_subscriptions;
