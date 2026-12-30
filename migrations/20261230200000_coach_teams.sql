-- Who someone is on QuantaTracker: a coach or a parent. Only they can read or change it.
create table public.accounts (
  owner_id text primary key default auth.uid() references auth."user"(id) on delete cascade,
  kind text not null check (kind in ('coach','parent')),
  display_name text not null check (char_length(trim(display_name)) between 1 and 60),
  created_at timestamptz not null default now()
);
alter table public.accounts enable row level security;
create policy account_select on public.accounts for select to authenticated using (owner_id=(select auth.uid()));
create policy account_insert on public.accounts for insert to authenticated with check (owner_id=(select auth.uid()));
create policy account_update on public.accounts for update to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
grant select on public.accounts to authenticated;
grant insert(kind,display_name), update(kind,display_name) on public.accounts to authenticated;

-- A coach's teams and their rosters. Rosters hold children's names, so nobody but the coach can read a row.
create table public.coach_teams (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid() references auth."user"(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  club text not null default '' check (char_length(club)<=80),
  coach_name text not null default '' check (char_length(coach_name)<=80),
  email text not null default '' check (char_length(email)<=200),
  phone text not null default '' check (char_length(phone)<=40),
  roster jsonb not null default '[]'
   check (case when jsonb_typeof(roster)='array' then jsonb_array_length(roster)<=60 and octet_length(roster::text)<32768 else false end),
  revision int not null default 1 check (revision>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index coach_teams_owner_name on public.coach_teams(owner_id,lower(name));
alter table public.coach_teams enable row level security;
create policy coach_team_select on public.coach_teams for select to authenticated using (owner_id=(select auth.uid()));
create policy coach_team_insert on public.coach_teams for insert to authenticated with check (owner_id=(select auth.uid()));
create policy coach_team_update on public.coach_teams for update to authenticated
 using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy coach_team_delete on public.coach_teams for delete to authenticated using (owner_id=(select auth.uid()));
grant select, delete on public.coach_teams to authenticated;
grant insert(id,name,club,coach_name,email,phone,roster), update(name,club,coach_name,email,phone,roster,revision,updated_at) on public.coach_teams to authenticated;
