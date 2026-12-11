-- The Booth (Eye in the Sky): morning fact sheets and the pregame segments written from them.
-- See docs/superpowers/specs/2026-12-10-booth-design.md.

create table if not exists public.booth_sheets (
  game_id text primary key,            -- ESPN event id, same key as games.id
  league text not null,
  start_time timestamptz not null,
  built_at timestamptz not null default now(),
  sheet jsonb not null
);

create table if not exists public.booth (
  game_id text primary key,            -- ESPN event id, same key as games.id
  league text not null,
  start_time timestamptz not null,
  written_at timestamptz not null default now(),
  sheet jsonb not null,                -- exact sheet the segment was written from
  segment jsonb not null,              -- {headline, matchup:{title, why}, lines:[{who:'hoyt'|'layne', text}]}
  picks jsonb not null                 -- {hoyt:{winner, away, home}, layne:{winner, away, home}}
);

alter table public.booth_sheets enable row level security;
alter table public.booth enable row level security;
drop policy if exists booth_sheets_read on public.booth_sheets;
create policy booth_sheets_read on public.booth_sheets for select to anon, authenticated using (true);
drop policy if exists booth_read on public.booth;
create policy booth_read on public.booth for select to anon, authenticated using (true);

-- Picks lock at kickoff: no segment may be written, changed or deleted once the game has started. Inserts and
-- updates must also carry valid picks, so a typo can't silently grade as a loss or misstate a pick.
create or replace function public.booth_frozen() returns trigger language plpgsql set search_path = public as $$
declare k timestamptz; r record; m text; p jsonb; teams text[]; w text;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select start_time into k from games where id = r.game_id;
  if now() >= coalesce(k, r.start_time) then
    raise exception 'booth: game % has started', r.game_id;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  teams := array[new.sheet #>> '{teams,away,abbr}', new.sheet #>> '{teams,home,abbr}'];
  foreach m in array array['hoyt', 'layne'] loop
    p := new.picks -> m;
    if p is null then raise exception 'booth: % has no pick', m; end if;
    w := p ->> 'winner';
    if w is null or not (w = any(teams)) then raise exception 'booth: % picked %, not one of %', m, w, teams; end if;
    if jsonb_typeof(p -> 'away') <> 'number' or jsonb_typeof(p -> 'home') <> 'number'
       or (p ->> 'away')::numeric <> trunc((p ->> 'away')::numeric) or (p ->> 'home')::numeric <> trunc((p ->> 'home')::numeric) then
      raise exception 'booth: % score must be whole numbers', m;
    end if;
    if (w = teams[1] and (p ->> 'away')::int <= (p ->> 'home')::int) or (w = teams[2] and (p ->> 'home')::int <= (p ->> 'away')::int) then
      raise exception 'booth: % picked % but gave them the lower score', m, w;
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(coalesce(new.segment -> 'lines', '[]'::jsonb)) l where l ->> 'who' not in ('hoyt', 'layne')) then
    raise exception 'booth: every line must be by hoyt or layne';
  end if;
  return new;
end $$;

drop trigger if exists booth_frozen on public.booth;
create trigger booth_frozen before insert or update or delete on public.booth
  for each row execute function public.booth_frozen();
