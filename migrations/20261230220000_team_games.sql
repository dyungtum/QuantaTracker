-- A team's own schedule: games its coach typed in or uploaded, at any gym. Only the coach can read or change them.
create table public.team_games (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  team_id uuid not null references public.coach_teams(id) on delete cascade,
  day date not null,
  tip time,
  opponent text not null check (char_length(trim(opponent)) between 1 and 80),
  side text not null default '' check (side in ('','home','away')),
  place text not null default '' check (char_length(place)<=120),
  event text not null default '' check (char_length(event)<=80),
  us smallint check (us between 0 and 999),
  them smallint check (them between 0 and 999),
  ref text not null default '' check (char_length(ref)<=200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((us is null)=(them is null))
);
create index team_games_team_day on public.team_games(team_id,day);
create index team_games_owner on public.team_games(owner_id);
alter table public.team_games enable row level security;
create policy team_game_select on public.team_games for select to authenticated using (owner_id=(select auth.uid()));
-- A game can only be added to a team of the same coach.
create policy team_game_insert on public.team_games for insert to authenticated with check (owner_id=(select auth.uid())
 and exists (select 1 from public.coach_teams t where t.id=team_id and t.owner_id=(select auth.uid())));
create policy team_game_update on public.team_games for update to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy team_game_delete on public.team_games for delete to authenticated using (owner_id=(select auth.uid()));
grant select, delete on public.team_games to authenticated;
grant insert(id,team_id,day,tip,opponent,side,place,event,us,them,ref), update(day,tip,opponent,side,place,event,us,them,ref,updated_at) on public.team_games to authenticated;
