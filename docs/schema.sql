create table if not exists public.scenarios (
  id uuid primary key,
  workload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.scenarios enable row level security;
revoke all on table public.scenarios from anon, authenticated, service_role;
grant select, insert on table public.scenarios to service_role;
