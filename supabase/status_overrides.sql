-- Late injury news the ESPN feed hasn't caught up with (e.g. Sunday-morning "unlikely to play" reports).
-- An active override wins over whatever the hourly nflstatus job writes, so Redzone, Slant, the Booth and the
-- Slant logger all see it. Add one with:
--   insert into status_overrides (team, name, status, note, source, expires_at)
--   values ('DET','Jahmyr Gibbs','Out','Ankle; unlikely to play','Rapoport/Schefter','<day after the game>')
--   on conflict (team,name) do update set status=excluded.status, note=excluded.note, source=excluded.source, expires_at=excluded.expires_at;
--   update nfl_status n set updated_at=n.updated_at from status_overrides o where n.team=o.team and lower(n.name)=lower(o.name);
-- status 'Active' clears a Questionable tag for a player reported as playing.
create table if not exists public.status_overrides (
  team text not null,
  name text not null,
  status text not null,
  note text,
  source text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (team, name)
);
alter table public.status_overrides enable row level security;
drop policy if exists status_overrides_read on public.status_overrides;
create policy status_overrides_read on public.status_overrides for select to anon, authenticated using (true);

create or replace function public.apply_status_override() returns trigger language plpgsql set search_path = public as $$
declare o record;
begin
  select * into o from status_overrides where team = new.team and lower(name) = lower(new.name) and expires_at > now();
  if found then new.inj := case when o.status = 'Active' then null else o.status end; end if;
  return new;
end $$;
drop trigger if exists apply_status_override on public.nfl_status;
create trigger apply_status_override before insert or update on public.nfl_status
  for each row execute function public.apply_status_override();
