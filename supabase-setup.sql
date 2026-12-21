create table if not exists public.planet_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_key text not null,
  state jsonb not null,
  updated_at timestamptz not null default now(),
  unique (user_id, week_key)
);

alter table public.planet_states enable row level security;

create policy "Users can read their planet states"
  on public.planet_states
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their planet states"
  on public.planet_states
  for insert
  with check (auth.uid() = user_id);

create policy "Users can update their planet states"
  on public.planet_states
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
