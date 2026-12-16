-- The Take: a short researched case for (or caution about) the Pick of the Day, written by a scheduled task.
-- Frozen at kickoff/tip like The Booth; the pick itself can never be changed once logged.
alter table public.potd add column if not exists take text, add column if not exists take_tone text, add column if not exists take_at timestamptz;
alter table public.potd drop constraint if exists potd_take_tone_chk;
alter table public.potd add constraint potd_take_tone_chk check (take_tone is null or take_tone in ('backs', 'caution', 'mixed'));

create or replace function public.potd_guard() returns trigger language plpgsql as $$
begin
  if (new.espn_id, new.market, new.side, new.line, new.day) is distinct from (old.espn_id, old.market, old.side, old.line, old.day) then
    raise exception 'potd: a logged pick cannot be changed';
  end if;
  if (new.take, new.take_tone) is distinct from (old.take, old.take_tone) then
    if now() >= old.start_time then raise exception 'potd: The Take is frozen at the start of the game'; end if;
    if new.take is not null and (length(new.take) < 60 or length(new.take) > 900) then raise exception 'potd: take must be 60–900 characters'; end if;
    if (new.take is null) <> (new.take_tone is null) then raise exception 'potd: take and take_tone go together'; end if;
    new.take_at := now();
  end if;
  return new;
end $$;
drop trigger if exists potd_guard on public.potd;
create trigger potd_guard before update on public.potd for each row execute function public.potd_guard();
