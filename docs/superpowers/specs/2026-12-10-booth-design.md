# The Booth — pregame analysis on Eye in the Sky (design)

Date: 2026-12-10 · Owner: Corey · Status: draft for approval

## Intent

Tapping a game on Eye in the Sky opens a short pregame "booth" segment: two
commentators, **Lincoln Hoyt** (the numbers guy) and **Coach Layne** (the old
football man), talk the game through. They cover weather, recent form, each
offense against the other defense, one key matchup, injuries and lineup news,
and players to watch. Then each makes his own pick. The goal is to make the site
worth visiting for the football, not only the betting, and to give the
newsletter something with personality. It has to be **informative first and
entertaining second**, and the voices will be tuned over time.

Corey's framing: an idea to build on together, not a spec. "Every site does a
score prediction"; real commentators don't pick from the spread plus the
total.

## Goals

- A tap on any covered game opens the booth segment under that row.
- About a one-minute read on a phone: 6–10 back-and-forth lines, a key matchup,
  and two picks.
- **Real picks with a record.** Each man picks a winner and a final score from
  his own read. They may disagree. Every pick is graded against the final score
  and the page shows **booth standings** (season record for each man, by league
  and overall). They can rib each other about it in later segments.
- **Since-taping strip.** The booth is written in the morning. When the panel
  opens, the page checks ESPN live and flags any injury status that changed
  since the fact sheet was built (e.g. "Since taping: T.J. Watt Questionable →
  Out").
- Betting is seasoning: Lincoln may mention a desk read (the Juice read, the top
  Slant prop, a Redzone TD favorite) once or twice, and Coach can scoff. There
  is no betting section.

## Non-goals

- No score prediction derived from the spread and total.
- No betting section or best-bet call on the card.
- No in-game or live commentary. No postgame recap for now (possible later).
- No change to the Betting Council. The booth is separate.

## Anti-goals (a failure even if it works)

- **Invented facts.** Every number either man quotes must come from the fact
  sheet for that game. A wrong stat is worse than no stat.
- **Picks that change after kickoff.** Once a game starts, its segment and
  picks are frozen.
- Betting taking over the segment.
- A canned feel: the same lines every week.

## Constraints

- **Free.** Supabase free tier, ESPN public APIs, Open-Meteo (no key). Writing
  uses Corey's existing Claude plan through a scheduled task (he accepts that).
- Corey dislikes jobs running more often than needed: one fact-sheet build and
  one writing run per day, and the writing run exits early when there is
  nothing to write.
- ESPN server-side calls need `User-Agent: BettingDesk/1.0 (personal research)`
  and `Accept: application/json`. The browser can call
  `site.api.espn.com/.../summary?event=ID` directly (Redzone FIRST already does).
- Front end is plain ES modules, no build step; deploy with `./bump.sh`, rebase
  before pushing (another session pushes `council.js`).
- **Betting Council fairness:** Claude's own Council picks must not use desk
  tools. The booth characters are part of the desk and may use desk data; the
  booth task must never touch Council tasks, tables or grading.

## Coverage and timing

- Games: every NFL game; College football games Eye in the Sky shows (Top 25
  teams), including bowls and the playoff.
- Fact sheets are built each morning for games that start **before the next
  morning's run** (same game day, including late kicks that cross midnight UTC)
  and are still pregame. A Sunday game is never taped on Saturday, so the injury
  news is that morning's. *(Builder-check call: a 30-hour window would tape
  Sunday games on Saturday.)*
- The booth is written about an hour later, for every game that has a sheet but
  no segment yet.
- No rewrites when news breaks after taping; the since-taping strip covers it.
  *(Call: a rewrite costs usage and could move picks; revisit if Corey wants it.)*
- CFB coverage follows Eye in the Sky's rule (either team ranked) read at sheet
  time. Playoff games always qualify; a bowl with two unranked teams is skipped.

## Approaches considered

1. **Code gathers the facts, Claude writes (chosen).** An edge function builds a
   fact sheet per game into a table; a scheduled Claude task reads the sheets
   and writes the segments. Every quoted number traces to a sheet, writing costs
   less, and the sheet gives the since-taping strip a baseline. Cost: one more
   edge function and cron job.
2. **Claude does everything in the scheduled task.** Less to build, but 3–4× the
   usage on a busy Sunday, slower, more risk of a wrong number, and no saved
   baseline for the strip.
3. **GitHub Action builds the sheets.** Ruled out: GitHub's scheduled runs on
   this repo land 9–14 hours apart (seen Dec 9), so the sheet could be stale.

Corey picked 1 (Dec 10).

## The design

### Data

- `booth_sheets` — one row per game: `game_id` (ESPN id, PK), `league`,
  `start_time`, `built_at`, `sheet` (jsonb). Rebuilt each morning while the game
  is pregame.
- `booth` — one row per game: `game_id` (PK), `league`, `start_time`,
  `written_at`, `sheet` (a copy of the exact sheet it was written from, the
  baseline for the since-taping strip and the audit trail for every number),
  `segment`
  (jsonb), `picks` (jsonb: `{hoyt:{winner, away, home}, layne:{winner, away,
  home}}`, winner = team abbreviation). Public read, like the other tables.
  A row is never inserted or updated at or after `start_time`: enforced by a
  database trigger, not only by the task's instructions.
- Both tables are keyed by the ESPN event id, the same key as `games.id`
  (already used that way by `juice_bets.espn_id`), so grading joins directly.
- **How the task writes:** the scheduled task uses the Supabase connector
  (SQL) to insert into `booth`, the same way Claude sessions already manage
  this project. The site's public key stays read-only. The booth task reads
  `booth_sheets` and `booth` only and has no reason to touch Council tables
  (`blobs` Council keys) or tasks; its prompt says so.

### Fact sheet (edge function `boothsheet`, cron once each morning)

For each covered pregame game in the window it pulls:

- ESPN summary: injuries (name, position, status, team), team leaders, each
  team's last five games (opponent, result, score), season team stats (scoring
  for/against, yards, third down, turnovers, sacks where available), records,
  venue (and whether it is indoor), recent news headlines, ESPN's matchup
  win probability if present.
- Weather from Open-Meteo at kickoff hour for the venue city (temp, wind,
  precipitation chance); "indoor" when the venue is a dome.
- Desk reads for that game, all optional: the Juice top read only when the game
  has 2,500+ bets (the existing JUICE_MIN.play rule), the highest-EV frozen
  Slant NFL pick (`nfl_picks`), and the shortest anytime-TD price (`td_odds`).
- The current line (spread, total) from `games`, so the men can mention it.
- Booth standings to date (computed from `booth` + `games`), so the men can
  needle each other.

### Writing (Claude scheduled task, once each morning, ~1 hour after the sheet)

- Reads sheets for games that have no `booth` row and haven't started; exits at
  once if there are none.
- Writes, per game: a one-line headline, the key matchup (one unit or player
  vs another, with why it matters), 6–10 alternating lines, and each man's pick
  (winner and score). Saves with a copy of the sheet.
- Rules in the task prompt: use only facts in the sheet; at most two betting
  mentions; disagreement welcome but not forced; keep each line short; vary
  openings and phrasing from previous segments (it can read the last few rows);
  never write for a game already started; never touch Council anything.
- Characters (starting sketch, to be tuned): **Lincoln Hoyt** — dry, precise,
  always one stat too many. **Coach Layne** — folksy, trusts the eye test,
  holds grudges against teams that have burned his picks.

### Page (Eye in the Sky, `eye.js`)

- Each game row gets a tap target; tapping expands a panel under the row
  (another tap closes it). Only one panel is open at a time is fine.
- Panel content, top to bottom: since-taping strip (only if something
  changed), headline, key matchup, the conversation (name labels, alternating),
  picks. For a finished game: the final score and a ✓/✗ by each pick.
- If no segment exists yet: "The booth hasn't taped this one yet. Segments are
  written the morning of the game."
- Booth standings card near the top of the page: each man's record (straight-up
  winners), by league and overall, with average points off on the score as a
  secondary number. Standings are **per season** (NFL 2026 season including its
  playoffs; CFB 2026 season including bowls and the playoff, using
  `games.season`), with an all-time line underneath once a second season
  starts.
- Since-taping: compare live ESPN injury statuses for both teams to the sheet's
  list; show changes (new names, or a status that got worse or better).
- A `news.js` entry when it ships.

### Grading

- A pick is right when its winner matches the final winner. Ties count as a
  push. Score closeness (total points off across both teams) is shown but
  doesn't decide the record.
- Graded in the page from `games` finals, like the other tools.

## Left to the builder

- Exact sheet fields and how ESPN's summary maps onto them.
- Cron times (inside "morning, before the first kickoff", e.g. sheet 14:30 UTC,
  writing 15:30 UTC; the earliest CFB kicks are around 17:00 UTC).
- Panel styling within the site's existing look.
- How many previous segments the writer reads to avoid repeating itself.
