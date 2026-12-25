# Completed game history

Run `node refresh-history.mjs` from the repository root with Node.js 22 or newer. It extends `history.json` through the previous Eastern calendar day. Once the file has complete team totals, a second run with the same cutoff adds no games. Run `node --test test-refresh-*.mjs test-final-box.mjs test-player-log.mjs test-archive-positions.mjs` to verify the importers offline.

The [ESPN NBA scoreboard](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) supplies the league calendar, final scores and basic team totals. The importer checks each new final against its [ESPN game summary](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=401909088) before adding the remaining stats. It checks that the player lines add up to the team totals. `history.json` keeps team totals only. Since v4.2.0 the player lines themselves are kept in a separate file, `player-log.json`, described below. Each stored result contains the game ID, Eastern date, away and home teams, and their respective totals under `a` and `h`. When ESPN later corrects a saved game, the history can follow it, as described under [ESPN corrections](#espn-corrections).

| Field | Team total |
| --- | --- |
| `pm` | Three-pointers made |
| `pa` | Three-point attempts |
| `pts` | Points |
| `ast` | Assists |
| `reb` | Rebounds |
| `or`, `dr` | Offensive and defensive rebounds |
| `stl`, `blk` | Steals and blocks |
| `tov` | Player turnovers. Excludes ESPN team turnovers, so it can be below the official team total |
| `fga`, `fta` | Field-goal and free-throw attempts |

This edition covers the [2026–27 regular season](https://www.nba.com/news/2026-27-nba-regular-season-schedule), October 20 through April 11. The importer excludes the [NBA Cup championship](https://www.nba.com/news/nba-cup-101) on December 11 because it does not count toward regular-season statistics. Other regular-season Cup games count.

The initial log contains 424 games through December 20, 2026. The tests compare its first 410 games through December 18 with the saved team statistics for all 30 clubs. They verify games played and average opponent three-pointers made and attempted to the precision of the snapshot. Other statistics can differ across sources.

The production build computes team attack and defense for the season and the last 10 and 5 finished games from this log. Each team's offense is its own production. Its defense is the other side's production. Shooting percentages divide total makes by total attempts. Team rankings use unrounded averages. Form can rewind the sample to before the selected date. Other screens and fantasy planning use the latest data at their respective cutoffs, including when viewing past matchups.

## Player box-score log

**Policy change in v4.2.0.** Up to v4.1.0, Scoutboard checked each player's box-score line and then threw it away. From v4.2.0 it keeps them. `player-log.json` stores each player's public box-score line for each verified game in `history.json`: ESPN player ID, name, ESPN position, minutes and counting stats. These are the numbers ESPN shows in its public box scores. A copy is committed to this public repository with each release, so anyone can read it. For players who did not play, the log keeps only a category code. ESPN's reason text, such as an injury description, is never stored.

The file has one player per line and one game per line, like `history.json`.

| Field | Contents |
| --- | --- |
| `season`, `through`, `source` | 2027, the same cutoff as `history.json`, and the ESPN summary feed |
| `players` | `"<ESPN ID>": [name, position]`. The position is ESPN's box-score `G`, `F` or `C`. It can be empty only for a player who never played in a logged game |
| `games` | `"<game ID>": {"a": [...], "h": [...], "dnp": [...]}`, with the away and home lines and the players who did not play |
| Played line | 13 whole numbers: `[id, min, pts, reb, ast, pm, pa, stl, blk, tov, fga, fta, starter]`. `pm` and `pa` are threes made and attempted. `starter` is 1 or 0 |
| `dnp` line | `[id, side, code]`. Side 0 is away and 1 is home. Code 0 is a coach's decision. Code 1 is an injury, illness or rest. Code 2 is administrative or unstated, such as not with the team, personal reasons, a suspension, a G League or two-way assignment or a trade |

ESPN sometimes lists a player as having played but shows no minutes (`--` or blank) and nothing in any other column. Such a row adds nothing to the game, so it is stored as did not play, with code 2. A row without minutes that has any other stat still fails the game.

A game is kept only if its lines rebuild the verified team totals exactly: points, rebounds, assists, threes made and attempted, steals, blocks, and field-goal and free-throw attempts. Player turnovers cannot exceed the team total. Minutes must add up to a full game, 240 plus 25 for each overtime, within 5. Each player's points must equal two per field goal plus one per three and per free throw. A game that fails a check is left out. Scoutboard never changes ESPN's numbers to make a game fit.

- `node refresh-history.mjs` adds each new game's lines in the same run, from the same download, when the saved log is in step with the previous history and every new game has verified lines. In step means the same cutoff, every logged game valid and at least 98% of the games logged. Otherwise it writes the history alone and prints `Player log not extended (…); refresh-players will backfill.` That warning is harmless.
- `node refresh-players.mjs --backfill` downloads the ESPN summary for each history game missing from the log, three at a time and at most 700 per run, and saves after every 50 games. Each summary must match the game saved in `history.json`, or be a correction ESPN made since, as described below. A rerun skips logged games and retries only the ones that failed. When the only change is a newer cutoff, it updates `through` and nothing else. It never fails the job. Problems are printed as warnings. A 4xx error reply other than 408 or 429, such as 404 for a game ESPN no longer serves, counts against that game alone. Other failed downloads, such as no reply, a 5xx server error, or a 408 timeout or 429 rate-limit reply, count as network failures, because a later try may succeed. Three network failures in a row stop the downloads until the next run.
- `node refresh-players.mjs --check` checks the log offline and prints how many games it covers. It exits with an error if any logged game fails a check, if the log's cutoff differs from `history.json`, or if fewer than 98% of the history's games are logged.

Only the build reads the log, for Form's ratings report card described in the [README](README.md#matchup-ratings-report-card). The build makes the card when every logged game is in `history.json` and passes every check above, the log's cutoff matches `history.json`, and the log covers at least 98% of the history's games, rounded up. For 452 games that means at least 443. The card then says how many of the history's games have verified player lines. Otherwise the build prints a warning, hides the card and produces the same page as without the log. The log takes about 1 KB per game, a little over 1 MB for a full regular season.

### ESPN corrections

ESPN sometimes corrects a box score after `history.json` saved the game, by a rebound or a shot attempt, for example. When a saved game is downloaded again and ESPN's team totals differ from the saved ones:

- **ESPN agrees with itself.** The summary is final and for the same game, season and date. Each team's score equals the points from its made shots, the players add up exactly to ESPN's team totals, and every player line passes the checks above. History then follows ESPN. The game's team totals in `history.json` take ESPN's corrected values, and `history.json` and `player-log.json` are both rewritten.
- **ESPN disagrees with itself.** ESPN's team totals no longer match its own player lines, but the lines still pass every check against the saved totals. `history.json` keeps the saved game and the log accepts the lines.
- **Anything else** fails as before. The game stays out of the log, and the backfill names it in a warning and tries again on the next run.

A saved game is downloaded again while it is missing from the player log. Each run of `node refresh-history.mjs` also re-checks the saved games from the last three Eastern days. These re-checks are limited in number and never stop or fail the history refresh. While fewer than 98% of the history's games are logged, the card stays hidden.

## Injury report log

ESPN's injury report shows only the present, so its history cannot be rebuilt later. Each workflow run therefore calls `node refresh-status.mjs`. It reads the [ESPN NBA injury report](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries) once and adds a snapshot to `status-log.ndjson` when the report changed since the last line. The page does not use this log yet. It is kept so later versions can judge who was likely to play.

Each line is `{"ts":"<run time, UTC to the second>","rows":[[ESPN ID, code, updated, return], …]}`, with one row per player, sorted by ID. If ESPN lists a player twice, the latest update wins. `updated` is the time ESPN gives for the entry, in UTC. `return` is ESPN's estimated return date, `YYYY-MM-DD`. Either is `null` when missing or invalid. Names, comments, injury types and body parts are never stored. Entries without an ESPN player ID are skipped and counted in a warning.

| Code | ESPN status |
| --- | --- |
| 0 | Out |
| 1 | Doubtful |
| 2 | Questionable |
| 3 | Day-To-Day |
| 4 | Probable |
| 9 | Any other or missing status |

If the report cannot be downloaded or looks wrong, the script prints a warning, changes nothing and never fails the job.

## Position, tracking and pick-and-roll data

Run `node refresh-positions.mjs` to update `positions-current.json` from [ArchivePicks](https://archivepicks.com/research/nba/defense-vs-position). The importer checks the season, source update date, all five position headings, column order and all 30 unique teams in each table. It keeps the parenthesized per-game values for points, rebounds, assists, made threes, steals, blocks and turnovers. Scoutboard recomputes ranks across all 30 defenses with #1 meaning most allowed. The source update date can lag the calendar. The position values combine every player listed at each position and cannot establish an individual projection.

Each refresh replaces `positions-current.json`. Since v4.2.0, `node archive-positions.mjs` also keeps a dated copy of each verified table in `archive/positions-<date>.json`, named by the source update date. The copy is byte for byte, written once and never replaced, so later versions can test ratings against the table that was current at the time. It never fails the job.

The NBA [closest-defender](https://www.nba.com/stats/teams/opponent-shots-closest-defender), [Synergy ball-handler](https://www.nba.com/stats/teams/ball-handler?TypeGrouping=defensive) and [roll-man](https://www.nba.com/stats/teams/roll-man?TypeGrouping=defensive) data retain their December 18 snapshot cutoff. The tracking sample counts and Synergy games played belong to that snapshot. Refreshing the team totals never changes those columns. The original team offense and position files remain available for historical build tests.

## Recovery and limits

The importer checks the league calendar for off days. Unfinished games, unexpected dates, incomplete totals or download errors stop the update and leave the previous file intact. Rerun the command when final totals are available. A day with missing games can escape detection if the provider still reports other games that day.

The incremental update keeps previously recorded results, apart from the [ESPN corrections](#espn-corrections) it picks up when it downloads a saved game again. To incorporate an older correction to a logged game, rebuild from the season opener in a separate checkout without a saved history file. Compare the result with the previous log and run the tests before adopting the correction. A new season requires updating the season boundaries and Cup exception.

The Pages workflow caches the three public inputs together. If position or game-log retrieval fails, the workflow keeps that source's last valid file and date. If the schedule cannot be refreshed, all three inputs retain their prior dates. A missing cache falls back to the files in the source branch. A second cache holds `player-log.json`, `status-log.ndjson` and `archive/`. Each successful run saves them under a new key, `nba-2027-players-v1-<run ID>-<attempt>`, and the next run restores the newest copy whose key starts with `nba-2027-players-v1-`. The key never depends on the code, so the logs carry over from one release to the next. The attempt number lets a rerun of the same workflow run save its own copy. Without the cache, the workflow starts from the committed `player-log.json`, and the injury log and archive start empty. Build validation and tests must still pass before publishing. The workflow publishes only `index.html` and `version.json`. It never commits feed updates or reads personal fantasy data.

# Refresh the NBA schedule

Run these commands from the repository root with Node.js 22 or newer.

| Command | Effect |
| --- | --- |
| `node --test test-refresh-schedule.mjs` | Exercises the importer offline using synthetic games and a temporary directory. |
| `node refresh-schedule.mjs --check` | Checks the live feed and prints coverage. Leaves the saved schedule unchanged. |
| `node refresh-schedule.mjs` | Replaces `schedule.json` after all dates pass validation. |
| `node refresh-history.mjs` | Updates verified team box scores, re-checks the last three days for ESPN corrections and extends the player log when it is in step. |
| `node refresh-players.mjs --backfill` | Adds history games missing from the player log, following ESPN's corrections. Reports problems as warnings and always exits 0. |
| `node refresh-players.mjs --check` | Checks the player log offline and prints its coverage. Exits 1 if a logged game fails a check, the cutoff differs or fewer than 98% of games are logged. |
| `node refresh-positions.mjs` | Refreshes the independent position allowances. |
| `node archive-positions.mjs` | Keeps a dated copy of the current position table. |
| `node refresh-status.mjs` | Adds an injury report snapshot when the report changed. |
| `node build.mjs` | Builds the static page from local data. |

The importer reads [ESPN’s public NBA scoreboard](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) once for each date with `?dates=YYYYMMDD`. It needs no API key. The requests contain only the dates. The feed is an external dependency and its availability and format can change.

Each edition covers the previous, current and next Monday–Sunday weeks. The edition date and tip times use New York time, including daylight saving. Each game stores the away team, home team and 24-hour tip time. An empty list means the scoreboard and league calendar both showed no games. The UTC retrieval timestamp records when the schedule was checked. The statistics retain their own coverage dates.

## When a refresh fails

A failed download, disagreement between dates, unconfirmed tip, postponed game, unknown team, duplicate game or invalid time stops the refresh. The importer also stops when the calendar cannot cover the full window or the entire window is empty. The previous schedule stays in place. Rerun the live check once the problem clears. If the feed changes format, compare the reported date with [ESPN’s NBA schedule](https://www.espn.com/nba/schedule) before updating the parser and tests.

The calendar confirms which dates have games. It does not list per-day counts. A single omitted game on a day with other games can therefore escape detection. Check the league schedule for late changes before locking a lineup.
