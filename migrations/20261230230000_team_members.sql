-- Parents join a team with the coach's link, and see its schedule once the coach approves them.
-- A roster holds other children's names, so a parent never reads coach_teams. The functions below give them only the
-- team's name, the coach's name and their own player.

-- One link for each team. Only the coach can see it, replace it or turn it off.
create table public.team_invites (
  team_id uuid primary key references public.coach_teams(id) on delete cascade,
  code text not null unique default replace(gen_random_uuid()::text,'-',''),
  created_at timestamptz not null default now()
);
alter table public.team_invites enable row level security;
create policy team_invite_select on public.team_invites for select to authenticated
 using (exists (select 1 from public.coach_teams t where t.id=team_id and t.owner_id=(select auth.uid())));
create policy team_invite_insert on public.team_invites for insert to authenticated
 with check (exists (select 1 from public.coach_teams t where t.id=team_id and t.owner_id=(select auth.uid())));
create policy team_invite_delete on public.team_invites for delete to authenticated
 using (exists (select 1 from public.coach_teams t where t.id=team_id and t.owner_id=(select auth.uid())));
grant select, delete on public.team_invites to authenticated;
grant insert(team_id) on public.team_invites to authenticated;

-- One row for each player a parent has on a team, so a parent can have several players and several teams.
create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.coach_teams(id) on delete cascade,
  parent_id text not null references auth."user"(id) on delete cascade,
  parent_name text not null check (char_length(trim(parent_name)) between 1 and 60),
  player_name text not null check (char_length(trim(player_name)) between 1 and 80),
  player_number text not null default '' check (player_number ~ '^[0-9]{0,2}$'),
  player_id text not null default '' check (char_length(player_id)<=100),
  status text not null default 'waiting' check (status in ('waiting','in')),
  created_at timestamptz not null default now(),
  check (status='waiting' or player_id<>'')
);
create unique index team_members_player on public.team_members(team_id,parent_id,lower(player_name));
create index team_members_parent on public.team_members(parent_id);
alter table public.team_members enable row level security;
create policy team_member_select on public.team_members for select to authenticated using (parent_id=(select auth.uid())
 or exists (select 1 from public.coach_teams t where t.id=team_id and t.owner_id=(select auth.uid())));
-- Only the coach approves. Nobody can add a row here: joining goes through join_team, which checks the link.
create policy team_member_update on public.team_members for update to authenticated
 using (exists (select 1 from public.coach_teams t where t.id=team_id and t.owner_id=(select auth.uid())))
 with check (exists (select 1 from public.coach_teams t where t.id=team_id and t.owner_id=(select auth.uid())));
-- A parent can leave, and a coach can turn someone down or remove them.
create policy team_member_delete on public.team_members for delete to authenticated using (parent_id=(select auth.uid())
 or exists (select 1 from public.coach_teams t where t.id=team_id and t.owner_id=(select auth.uid())));
grant select, delete on public.team_members to authenticated;
grant update(status,player_id) on public.team_members to authenticated;

-- An approved parent sees the team's games.
create policy team_game_family on public.team_games for select to authenticated using (exists (select 1 from public.team_members m
 where m.team_id=team_games.team_id and m.parent_id=(select auth.uid()) and m.status='in'));

-- What a link is for. Anyone who has the link can see the team's name before they sign in.
create function public.team_invite(invite text) returns table (team_id uuid, name text, club text, coach_name text)
 language sql stable security definer set search_path='' as $$
 select t.id, t.name, t.club, coalesce(nullif(t.coach_name,''), a.display_name, '')
 from public.team_invites i join public.coach_teams t on t.id=i.team_id left join public.accounts a on a.owner_id=t.owner_id
 where i.code=invite $$;

create function public.join_team(invite text, player text, jersey text default '') returns uuid
 language plpgsql volatile security definer set search_path='' as $$
declare
  person text := (select auth.uid());
  person_name text := (select a.display_name from public.accounts a where a.owner_id=person);
  team uuid := (select i.team_id from public.team_invites i where i.code=invite);
  member uuid;
begin
  if person is null then raise exception 'Sign in first' using errcode='28000'; end if;
  if team is null then raise exception 'This link no longer works' using errcode='QT001'; end if;
  if person_name is null then raise exception 'Add your name first' using errcode='QT002'; end if;
  if (select count(*) from public.team_members m where m.parent_id=person)>=30
   or (select count(*) from public.team_members m where m.team_id=team)>=200 then
    raise exception 'Too many requests' using errcode='QT003';
  end if;
  insert into public.team_members(team_id,parent_id,parent_name,player_name,player_number)
   values (team,person,person_name,trim(player),trim(jersey)) on conflict do nothing returning id into member;
  return member;
end $$;

-- A parent's own players and teams. The name and number come from the roster once the coach has approved them.
create function public.my_players() returns table (id uuid, team_id uuid, status text, player_id text, player_name text, player_number text, team_name text, club text, coach_name text)
 language sql stable security definer set search_path='' as $$
 select m.id, m.team_id, m.status, m.player_id, coalesce(p.item->>'name', m.player_name), coalesce(p.item->>'num', m.player_number),
  t.name, t.club, coalesce(nullif(t.coach_name,''), a.display_name, '')
 from public.team_members m join public.coach_teams t on t.id=m.team_id left join public.accounts a on a.owner_id=t.owner_id
 left join lateral (select x as item from jsonb_array_elements(t.roster) x where m.status='in' and x->>'playerId'=m.player_id limit 1) p on true
 where m.parent_id=(select auth.uid()) order by m.created_at $$;

revoke all on function public.team_invite(text), public.join_team(text,text,text), public.my_players() from public, anon, authenticated;
grant execute on function public.team_invite(text) to anon, authenticated;
grant execute on function public.join_team(text,text,text), public.my_players() to authenticated;
