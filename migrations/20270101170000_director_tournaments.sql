-- People who run tournaments get an account of their own kind.
alter table public.accounts drop constraint accounts_kind_check;
alter table public.accounts add constraint accounts_kind_check check (kind in ('coach','parent','director'));

-- A director's tournaments. Only the director can read or change one. Deleting keeps the row, so a device that was
-- offline can't bring the tournament back.
create table public.tournaments (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{1,64}$'),
  owner_id text not null references auth."user"(id) on delete cascade,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index tournaments_owner on public.tournaments(owner_id);
alter table public.tournaments enable row level security;
create policy tournament_select on public.tournaments for select to authenticated using (owner_id=(select auth.uid()));
grant select on public.tournaments to authenticated;

-- What's in a tournament, one row for each thing, so two devices can change different games at the same time.
-- No data means it was deleted.
create table public.tournament_records (
  tournament_id text not null references public.tournaments(id) on delete cascade,
  kind text not null check (kind in ('tours','leagues','teams','games')),
  id text not null check (char_length(id) between 1 and 100),
  data jsonb check (case when data is null then true when jsonb_typeof(data)='object' then octet_length(data::text)<1000000 else false end),
  revision int not null default 1,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (tournament_id,kind,id)
);
create index tournament_records_changed on public.tournament_records(tournament_id,updated_at);
alter table public.tournament_records enable row level security;
create policy tournament_record_select on public.tournament_records for select to authenticated
 using (exists (select 1 from public.tournaments t where t.id=tournament_id and t.owner_id=(select auth.uid())));
grant select on public.tournament_records to authenticated;

-- Saves changes to one tournament, all or nothing. Each change says which revision it was made from. If any of them
-- changed somewhere else in the meantime, nothing is saved and those rows come back instead.
create function public.save_tournament(tournament text, changes jsonb) returns jsonb
 language plpgsql volatile security definer set search_path='' as $$
declare
  person text := (select auth.uid());
  clashes jsonb;
begin
  if person is null then raise exception 'Sign in first' using errcode='28000'; end if;
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) not between 1 and 500 then
    raise exception 'Too many changes' using errcode='QT004';
  end if;
  if not exists (select 1 from public.tournaments t where t.id=tournament)
   and (select count(*) from public.tournaments t where t.owner_id=person and t.deleted_at is null)>=100 then
    raise exception 'Too many tournaments' using errcode='QT006';
  end if;
  insert into public.tournaments(id,owner_id) values (tournament,person) on conflict do nothing;
  -- One save at a time for each tournament.
  perform 1 from public.tournaments t where t.id=tournament and t.owner_id=person and t.deleted_at is null for update;
  if not found then raise exception 'This tournament is not available' using errcode='QT005'; end if;
  select jsonb_agg(jsonb_build_object('kind',r.kind,'id',r.id,'data',r.data,'revision',r.revision)) into clashes
   from jsonb_to_recordset(changes) c(kind text, id text, was int)
   join public.tournament_records r on r.tournament_id=tournament and r.kind=c.kind and r.id=c.id
   where r.revision<>coalesce(c.was,0);
  if clashes is not null then return clashes; end if;
  insert into public.tournament_records as r (tournament_id,kind,id,data)
   select tournament,c.kind,c.id,nullif(c.data,'null'::jsonb) from jsonb_to_recordset(changes) c(kind text, id text, data jsonb)
   on conflict (tournament_id,kind,id) do update set data=excluded.data, revision=r.revision+1, updated_at=clock_timestamp();
  if (select count(*) from public.tournament_records r where r.tournament_id=tournament)>10000 then
    raise exception 'Too many changes' using errcode='QT004';
  end if;
  return '[]'::jsonb;
end $$;

-- Each tournament's Exposure Events keys. Nobody can read these from a browser, not even the director who added them.
-- Only our own server can, to check the schedule.
create table public.exposure_links (
  tournament_id text primary key references public.tournaments(id) on delete cascade,
  event_id bigint not null check (event_id>0),
  api_key text not null check (char_length(api_key) between 8 and 200),
  secret text not null check (char_length(secret) between 8 and 200),
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.exposure_links enable row level security;
revoke all on public.exposure_links from public, anon, authenticated;
grant select, insert, update, delete on public.exposure_links to service_role;
grant select on public.tournaments to service_role;

create function public.delete_tournament(tournament text) returns void
 language plpgsql volatile security definer set search_path='' as $$
begin
  update public.tournaments t set deleted_at=now() where t.id=tournament and t.owner_id=(select auth.uid());
  if not found then return; end if;
  delete from public.exposure_links l where l.tournament_id=tournament;
  delete from public.tournament_records r where r.tournament_id=tournament;
end $$;

revoke all on function public.save_tournament(text,jsonb), public.delete_tournament(text) from public, anon, authenticated;
grant execute on function public.save_tournament(text,jsonb), public.delete_tournament(text) to authenticated;
