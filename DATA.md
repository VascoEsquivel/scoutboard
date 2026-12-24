# Completed game history

Run `node refresh-history.mjs` from the repository root with Node.js 22 or newer. It extends `history.json` through the previous Eastern calendar day. Once the file has complete team totals, a second run with the same cutoff makes no requests. Run `node --test test-refresh-*.mjs test-final-box.mjs` to verify the importers offline.

The [ESPN NBA scoreboard](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) supplies the league calendar, final scores and basic team totals. The importer checks each new final against its [ESPN game summary](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=401909088) before adding the remaining stats. It checks player sums for points, rebounds, assists, made threes, steals and blocks in memory, then discards the individual rows. Each stored result contains the game ID, Eastern date, away and home teams, and their respective totals under `a` and `h`.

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

## Position, tracking and pick-and-roll data

Run `node refresh-positions.mjs` to update `positions-current.json` from [ArchivePicks](https://archivepicks.com/research/nba/defense-vs-position). The importer checks the season, source update date, all five position headings, column order and all 30 unique teams in each table. It keeps the parenthesized per-game values for points, rebounds, assists, made threes, steals, blocks and turnovers. Scoutboard recomputes ranks across all 30 defenses with #1 meaning most allowed. The source update date can lag the calendar. The position values combine every player listed at each position and cannot establish an individual projection.

The NBA [closest-defender](https://www.nba.com/stats/teams/opponent-shots-closest-defender), [Synergy ball-handler](https://www.nba.com/stats/teams/ball-handler?TypeGrouping=defensive) and [roll-man](https://www.nba.com/stats/teams/roll-man?TypeGrouping=defensive) data retain their December 18 snapshot cutoff. The tracking sample counts and Synergy games played belong to that snapshot. Refreshing the team totals never changes those columns. The original team offense and position files remain available for historical build tests.

## Recovery and limits

The importer checks the league calendar for off days. Unfinished games, unexpected dates, incomplete totals or download errors stop the update and leave the previous file intact. Rerun the command when final totals are available. A day with missing games can escape detection if the provider still reports other games that day.

The incremental update keeps previously recorded results. To incorporate a later correction, rebuild from the season opener in a separate checkout without a saved history file. Compare the result with the previous log and run the tests before adopting the correction. A new season requires updating the season boundaries and Cup exception.

The Pages workflow caches the three public inputs together. If position or game-log retrieval fails, the workflow keeps that source's last valid file and date. If the schedule cannot be refreshed, all three inputs retain their prior dates. A missing cache falls back to the files in the source branch. Build validation and tests must still pass before publishing. The workflow publishes only `index.html` and `version.json`. It never commits feed updates or reads personal fantasy data.

# Refresh the NBA schedule

Run these commands from the repository root with Node.js 22 or newer.

| Command | Effect |
| --- | --- |
| `node --test test-refresh-schedule.mjs` | Exercises the importer offline using synthetic games and a temporary directory. |
| `node refresh-schedule.mjs --check` | Checks the live feed and prints coverage. Leaves the saved schedule unchanged. |
| `node refresh-schedule.mjs` | Replaces `schedule.json` after all dates pass validation. |
| `node refresh-history.mjs` | Updates verified team box scores. |
| `node refresh-positions.mjs` | Refreshes the independent position allowances. |
| `node build.mjs` | Builds the static page from local data. |

The importer reads [ESPN’s public NBA scoreboard](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) once for each date with `?dates=YYYYMMDD`. It needs no API key. The requests contain only the dates. The feed is an external dependency and its availability and format can change.

Each edition covers the previous, current and next Monday–Sunday weeks. The edition date and tip times use New York time, including daylight saving. Each game stores the away team, home team and 24-hour tip time. An empty list means the scoreboard and league calendar both showed no games. The UTC retrieval timestamp records when the schedule was checked. The statistics retain their own coverage dates.

## When a refresh fails

A failed download, disagreement between dates, unconfirmed tip, postponed game, unknown team, duplicate game or invalid time stops the refresh. The importer also stops when the calendar cannot cover the full window or the entire window is empty. The previous schedule stays in place. Rerun the live check once the problem clears. If the feed changes format, compare the reported date with [ESPN’s NBA schedule](https://www.espn.com/nba/schedule) before updating the parser and tests.

The calendar confirms which dates have games. It does not list per-day counts. A single omitted game on a day with other games can therefore escape detection. Check the league schedule for late changes before locking a lineup.
