-- ============================================================
-- Migration 20: Forms whose entries live in the dashboard
-- ============================================================
-- Run this ONCE in Supabase -> SQL Editor, BEFORE deploying the new code.
-- Safe to re-run.
--
-- form_configs.fields  JSON array of {"label","required"}. Blank = the form
--                      is still read live from its Google Sheet. Set = its
--                      entries are stored in form_entries instead and are
--                      added/edited from the dashboard; Google isn't used.
-- form_entries         One row per entry. `data` is JSON keyed by field label.
-- ============================================================

alter table public.form_configs add column if not exists fields text not null default '';

create table if not exists public.form_entries (
  row_number bigint generated always as identity primary key,
  form_id text not null,
  data text not null default '{}',
  created_at text not null default '',   -- YYYY-MM-DD HH:mm[:ss], office time
  created_by text not null default ''
);
create index if not exists form_entries_form_idx on public.form_entries (form_id);
alter table public.form_entries enable row level security;
