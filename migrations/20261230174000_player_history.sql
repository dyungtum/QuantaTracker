-- A private library for each signed-in player. No anonymous reads or writes.
create table public.player_games (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid(),
  started_at timestamptz not null default now(),
  revision int not null default 1 check (revision>0),
  game jsonb not null check (jsonb_typeof(game)='object' and octet_length(game::text) < 1048576)
);
create index games_owner_time on public.player_games(owner_id,started_at desc);
alter table public.player_games enable row level security;
create policy own_games on public.player_games for all to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
grant select, delete on public.player_games to authenticated;
grant insert(game),update(game,revision) on public.player_games to authenticated;

create table public.player_profiles (
  owner_id text primary key default auth.uid(),
  display_name text not null check (char_length(trim(display_name)) between 1 and 24)
);
alter table public.player_profiles enable row level security;
create policy own_profile on public.player_profiles for all to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
grant select, delete on public.player_profiles to authenticated;
grant insert(display_name), update(display_name) on public.player_profiles to authenticated;
