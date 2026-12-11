-- Run after supabase/booth.sql is applied, as one statement block; everything rolls back.
-- Expected: one row per case with ok = true.
begin;
create temp table t(name text, ok boolean) on commit drop;
do $$
declare s jsonb := '{"teams":{"away":{"abbr":"KC"},"home":{"abbr":"CIN"}}}';
        seg jsonb := '{"headline":"x","lines":[{"who":"hoyt","text":"a"},{"who":"layne","text":"b"}]}';
        good jsonb := '{"hoyt":{"winner":"KC","away":23,"home":20},"layne":{"winner":"CIN","away":17,"home":21}}';
        fut text := (select id from games where state = 'pre' and start_time > now() + interval '1 hour' order by start_time limit 1);
        past text := (select id from games where state = 'post' order by start_time desc limit 1);
begin
  insert into booth(game_id, league, start_time, sheet, segment, picks) values (fut, 'nfl', now() + interval '1 day', s, seg, good);
  insert into t values ('future game, good picks: accepted', true);
  begin insert into booth values (past, 'nfl', now() - interval '1 day', now(), s, seg, good); insert into t values ('started game: rejected', false);
  exception when others then insert into t values ('started game: rejected', sqlerrm like '%has started%'); end;
  begin update booth set picks = '{"hoyt":{"winner":"Chiefs","away":23,"home":20},"layne":{"winner":"CIN","away":17,"home":21}}' where game_id = fut; insert into t values ('unknown team: rejected', false);
  exception when others then insert into t values ('unknown team: rejected', sqlerrm like '%not one of%'); end;
  begin update booth set picks = '{"hoyt":{"winner":"KC","away":20,"home":23},"layne":{"winner":"CIN","away":17,"home":21}}' where game_id = fut; insert into t values ('winner with lower score: rejected', false);
  exception when others then insert into t values ('winner with lower score: rejected', sqlerrm like '%lower score%'); end;
  begin update booth set picks = '{"hoyt":{"winner":"KC","away":23.5,"home":20},"layne":{"winner":"CIN","away":17,"home":21}}' where game_id = fut; insert into t values ('fractional score: rejected', false);
  exception when others then insert into t values ('fractional score: rejected', sqlerrm like '%whole numbers%'); end;
  begin update booth set segment = '{"lines":[{"who":"Hoyt","text":"a"}]}' where game_id = fut; insert into t values ('bad speaker: rejected', false);
  exception when others then insert into t values ('bad speaker: rejected', sqlerrm like '%hoyt or layne%'); end;
  update games set start_time = now() - interval '1 minute' where id = fut;
  begin delete from booth where game_id = fut; insert into t values ('delete after kickoff: rejected', false);
  exception when others then insert into t values ('delete after kickoff: rejected', sqlerrm like '%has started%'); end;
end $$;
select * from t;
rollback;
