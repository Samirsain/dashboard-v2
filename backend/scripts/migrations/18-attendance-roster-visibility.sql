alter table public.users
  add column if not exists hidden_from_attendance text not null default 'false';
