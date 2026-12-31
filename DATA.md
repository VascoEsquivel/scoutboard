# Completed game history

Run `node refresh-history.mjs` from the repository root with Node.js 22 or newer. It extends `history.json` through the previous Eastern calendar day. Once the file has complete team totals, a second run with the same cutoff adds no games. Run `node --test test-refresh-*.mjs test-final-box.mjs test-player-log.mjs` to verify the importers offline.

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

## Team form ratings

Form uses the same completed games for its box scores, ratings and win–loss records. Each team gets its own last 5 or 10 games, or the full season to date. A game must precede the selected date and fall on or before the history cutoff.

For each side, estimate possessions as `fga − or + tov + 0.44 × fta`. Average the two sides to give both teams the same possession count for that game. The implementation stores this estimate in fiftieths of a possession so summing different games in different orders preserves exact ties. Divide the total points scored (ORtg) or conceded (DRtg) by the total estimated possessions in the window and multiply by 100. Net rating uses the point differential with the same denominator. All three use unrounded totals.

Ranks use the strongest performance first. That means descending ORtg and net, and ascending DRtg. Rank bars show the number of teams at or below that performance, including ties. A missing input, nonpositive possession estimate or incomplete last-N sample leaves the affected rating blank. League ranks require all 30 teams. A chart uses a common vertical scale for both sides of one matchup. The change column always compares the last five games with the season.

These are box-score estimates. ESPN's player turnover total omits team turnovers and free throw attempts only approximate possessions ended. Official play-by-play ratings may differ. The efficiency numbers do not affect fantasy recommendations or player projections. See the [NBA stat glossary](https://www.nba.com/stats/help/glossary) and [hoopR possession estimates](https://hoopr.sportsdataverse.org/articles/basketball-advanced-metrics.html).

## Player box-score log

**Policy change in v4.2.0.** Up to v4.1.0, Scoutboard checked each player's box-score line and then threw it away. From v4.2.0 it keeps them. `player-log.json` stores each player's public box-score line for each verified game in `history.json`: ESPN player ID, name, ESPN position, minutes and counting stats. These are the numbers ESPN shows in its public box scores. A copy is committed to this public repository with each release, so anyone can read it. For players who did not play, the log keeps only a category code. ESPN's reason text, such as an injury description, is never stored.

The file has one player per line and one game per line, like `history.json`.

| Field | Contents |
| --- | --- |
| `season`, `through`, `source` | 2027, the same cutoff as `history.json`, and the ESPN summary feed |
| `players` | `"<ESPN ID>": [name, position]`. The position is ESPN's box-score `G`, `F` or `C`. It can be empty only for a player who never played in a logged game |
| `games` | `"<game ID>": {"a": [...], "h": [...], "dnp": [...]}`, with the away and home lines and the players who did not play |
| Played line | `[id, min, pts, reb, ast, pm, pa, stl, blk, tov, fga, fta, starter]` with optional `[oreb, fgm, pf]` appended. All fields are whole numbers. `pm` and `pa` are threes made and attempted. `starter` is 1 or 0 |
| `dnp` line | `[id, side, code]`. Side 0 is away and 1 is home. Code 0 is a coach's decision. Code 1 is an injury, illness or rest. Code 2 is administrative or unstated, such as not with the team, personal reasons, a suspension, a G League or two-way assignment or a trade |

ESPN sometimes lists a player as having played but shows no minutes (`--` or blank) and nothing in any other column. Such a row adds nothing to the game, so it is stored as did not play, with code 2. A row without minutes that has any other stat still fails the game.

A game is kept only if its lines rebuild the verified team totals exactly: points, rebounds, assists, threes made and attempted, steals, blocks, and field-goal and free-throw attempts. Player turnovers cannot exceed the team total. Minutes must add up to a full game, 240 plus 25 for each overtime, within 5. Each player's points must equal two per field goal plus one per three and per free throw. A game that fails a check is left out. Scoutboard never changes ESPN's numbers to make a game fit.

- `node refresh-history.mjs` adds each new game's lines in the same run, from the same download, when the saved log is in step with the previous history and every new game has verified lines. In step means the same cutoff, every logged game valid and at least 98% of the games logged. Otherwise it writes the history alone and prints `Player log not extended (…); refresh-players will backfill.` That warning is harmless.
- `node refresh-players.mjs --backfill` downloads the ESPN summary for each history game missing from the log, three at a time and at most 700 per run, and saves after every 50 games. Each summary must match the game saved in `history.json`, or be a correction ESPN made since, as described below. A rerun skips logged games and retries only the ones that failed. When the only change is a newer cutoff, it updates `through` and nothing else. It never fails the job. Problems are printed as warnings. A 4xx error reply other than 408 or 429, such as 404 for a game ESPN no longer serves, counts against that game alone. Other failed downloads, such as no reply, a 5xx server error, or a 408 timeout or 429 rate-limit reply, count as network failures, because a later try may succeed. Three network failures in a row stop the downloads until the next run.
- `node refresh-players.mjs --check` checks the log offline and prints how many games it covers. It exits with an error if any logged game fails a check, if the log's cutoff differs from `history.json`, or if fewer than 98% of the history's games are logged.

The build reads the log for player summaries, the [position numbers](#position-numbers), for Form's ratings report card described in the [README](README.md#matchup-ratings-report-card) and for the [opponent-adjusted ratings](#opponent-adjusted-ratings). It makes the card and the ratings when every logged game is in `history.json` and passes every check above, the log's cutoff matches `history.json`, and the log covers at least 98% of the history's games, rounded up. For 452 games that means at least 443. The card then says how many of the history's games have verified player lines. Otherwise the build prints `Ratings report card hidden and matchup model paused (…).` and hides the card. Position ratings then follow the v4.2 rules and a note says so. When only the adjusted ratings fail, the card keeps its four older predictions and the build prints `Matchup model paused (…).` None of this ever stops the build. The log takes about 1 KB per game, a little over 1 MB for a full regular season.

### ESPN corrections

ESPN sometimes corrects a box score after `history.json` saved the game, by a rebound or a shot attempt, for example. When a saved game is downloaded again and ESPN's team totals differ from the saved ones:

- **ESPN agrees with itself.** The summary is final and for the same game, season and date. Each team's score equals the points from its made shots, the players add up exactly to ESPN's team totals, and every player line passes the checks above. History then follows ESPN. The game's team totals in `history.json` take ESPN's corrected values, and `history.json` and `player-log.json` are both rewritten.
- **ESPN disagrees with itself.** ESPN's team totals no longer match its own player lines, but the lines still pass every check against the saved totals. `history.json` keeps the saved game and the log accepts the lines.
- **Anything else** fails as before. The game stays out of the log, and the backfill names it in a warning and tries again on the next run.

A saved game is downloaded again while it is missing from the player log. Each run of `node refresh-history.mjs` also re-checks the saved games from the last three Eastern days. These re-checks are limited in number and never stop or fail the history refresh. While fewer than 98% of the history's games are logged, the card stays hidden and the model stays paused.

## Player projection inputs

The site ships season summaries and the last three minute totals for each player with minutes. It matches the selected roster in the browser. Position totals never fill gaps in a player's history. League rules and rosters are absent from the build.

Where the ESPN summary supports it, each played line also records offensive rebounds, made field goals and personal fouls. These inputs must pass checks for shooting, rebound splits and team totals. The build can supplement older cached lines from the committed log only when all original fields of every player on the team agree. For optional stats the denominator includes just the minutes where the split was observed. Free throws made equal points minus twice the made field goals minus made threes.

The separate [CBS Sports fouls table](https://www.cbssports.com/nba/stats/player/fouls-minutes/nba/regular/all-pos/all/) provides a dated sample in `foul-rates.json`. Each entry maps an ESPN player ID to games, flagrant fouls and technical fouls in that order. This supplement is frozen through December 24, 2026 and requires a separate update. Missing rates produce a partial estimate when the league scores those categories.

Run `node replay-projections.mjs` to compare player forecasts with season averages over December 8–23, 2026. The default uses the seven base weights. The optional JSON argument accepts `weights`, `extra`, `from` and `through`. Each prediction uses player history through the previous day and opponent ratings fitted before that week. The comparison includes actual appearances with complete stats. Technical and flagrant fouls are excluded because their season totals cannot be allocated reliably to specific dates. The replay measures per-appearance error and cannot test availability or lock decisions.

## Position numbers

Since v4.3.0 every position number on the page adds up the player log. For each defense the build totals what opposing guards, forwards and centers recorded, by ESPN's position for each player. It stores the exact totals in the page as `dv` with the number of games behind them, `n`, and the page divides one by the other. ESPN's box scores list no finer position, so PG and SG share one number, and so do SF and PF. #1 means most allowed.

Only games that pass every check above count. The table ends on the last day with a verified game by which at least 98% of the history's games are verified, so a log that is late or thin gives an older table. The page shows that date. Up to 2% of games can still be missing, also from the newest day, and the report card says how many games have verified lines. Every team needs at least ten verified games. If one falls short, or there is no valid log, the build prints `Position numbers and ratings report card hidden and matchup model paused (…).` The page then shows team totals only and says why.

Up to v4.2.0 these numbers came from the ArchivePicks tables for five separate positions. The workflow could not refresh that source, so it is no longer used.

## Opponent-adjusted ratings

Since v4.3.0 the build also rates every defense against guards, forwards and centers from the player log, using ESPN's position for each player. `ridge.mjs` solves the equations, `ratings.mjs` replays the season and runs the checks, and `model-runtime.js` reads the result on the page.

**The model.** For each group and each of the seven stats, a team's total in one game is

`league average + offense + defense + home court + noise`

All 30 offenses, all 30 defenses and home court are estimated together (ridge regression), so a defense is not blamed for the offenses it happened to face. A game counts half as much once its two teams have played 25 more games on average. The weights are then scaled to add up to the number of equal games that would hold the same evidence. Without that step, ratings would look too certain late in the season.

**Shrinkage.** Offense and defense effects are pulled toward zero. How hard depends on how much they really vary, estimated from the results themselves (restricted maximum likelihood) over 40 levels from 1 to 1,000 games of prior evidence, plus "no effect at all". Offense levels go down to 0.01 games, because offenses can differ by more than one game's noise. The levels are chosen from earlier games on November 16 and again at each month start. The offense uses its best level. The defense averages over every plausible level, weighted by how plausible the results make each one, because a single level makes weak effects look too certain. The tests use made-up seasons with known effects: the 80% ranges must hold 75% to 85% of them, and after 82 games a rating called 90% likely real must still be right about that often.

**What the page shows.**

- **Adjusted gap**: the defense's effect divided by the league average. For fantasy points it combines the seven stats with the scoring weights in use.
- **Likely real**: the chance that the gap has the sign shown, from its standard error. The standard error includes how far the plausible levels disagree and how the stats move together. It is rounded down and never above 99%.
- **Target, Watch and Tough**: `targetRule` in `ratings.mjs` names the rule for single stats and for fantasy points. `raw` applies the page's long-standing rule to the group's unadjusted allowance: top five and at least 5% above average for a Target. The adjusted gap also has to read at least 0.1% in the same direction, so no label contradicts the number beside it. `strict` needs an adjusted gap of at least 5% that is at least 90% likely real. The report card scores both rules, whichever is in use.
- **Edge, Lean and Toss-up**: the chance that a typical starter scores more against the pick than against the next best game. It weighs the difference between the two adjusted gaps against how much one starter varies from game to game. Edge starts at 60% and Lean at 55%. The chances are checked and shown for fantasy points only. In a single stat one starter often ends two games level, so those picks always read Toss-up.

**The checks.** Each Monday from November 16 is predicted from earlier games only. The marks are constants in `ratings.mjs` (`marks`).

| Check | Has to hold |
| --- | --- |
| Ratings | The average miss is no larger than the raw defense allowance's in at least 80% of 28 comparisons. Each group also has to beat at least 18 of 19 replays of the season in which each date's defenses are dealt out at random. Every date keeps its own deal, so new games never change an old one. With no real effect, a group would do that about one time in ten |
| Ratings for fantasy points | The above, and an average miss at most 0.5% larger than the better of the offense's own average and the raw defense allowance |
| Pick chances | At least 600 pairs of one starter's games in the same week against two different defenses, a Brier score of at most 0.250 and a calibration error of at most 5 points |
| Targets | At least 50 results. Targets beat the offense's own average at least 5 points more often than other games at the same position and stat, and the difference is at least twice its standard error, which treats all games against one defense as one unit. `strict` also needs Targets to be at most 15% of games |

A claim is switched on only when its check passes at both of the last two Mondays, and one miss switches it off. A gap that fails keeps its number and loses "likely real". Failed pick chances turn every pick into a Toss-up, and picks then follow the rating and the adjusted gap. A Target that fails is shown as "Watch (under review)". Watch, Tough and the labels on team totals have no check of their own yet.

**False alarms.** On 160 copies of this season with each date's home and away teams paired at random, so that no defense had any effect, sizes were switched on for any one group in 3% to 5% of them and Targets in at most 1%. Pick chances passed in 22%. That does little harm, because such chances stay close to 50% and more than 99% of the picks would still read Toss-up.

The build stores the ratings in the page as `model`, at most 15,360 characters, and the report card as `scorecard`, at most 3,072. A longer one, or a number that is not finite, counts as a failure and is never published. Both depend only on `history.json` and `player-log.json`, so the same files always give the same page.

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

## Tracking and pick-and-roll data

The NBA [closest-defender](https://www.nba.com/stats/teams/opponent-shots-closest-defender), [Synergy ball-handler](https://www.nba.com/stats/teams/ball-handler?TypeGrouping=defensive) and [roll-man](https://www.nba.com/stats/teams/roll-man?TypeGrouping=defensive) data retain their December 18 snapshot cutoff and live in `snapshot.json`. The tracking sample counts and Synergy games played belong to that snapshot. Refreshing the team totals never changes those columns. `position.json`, `offense.json` and `offense_splits.json` hold position numbers and team offense through December 18 for the tests. The published page does not use them.

## Recovery and limits

The importer checks the league calendar for off days. Unfinished games, unexpected dates, incomplete totals or download errors stop the update and leave the previous file intact. Rerun the command when final totals are available. A day with missing games can escape detection if the provider still reports other games that day.

The incremental update keeps previously recorded results, apart from the [ESPN corrections](#espn-corrections) it picks up when it downloads a saved game again. To incorporate an older correction to a logged game, rebuild from the season opener in a separate checkout without a saved history file. Compare the result with the previous log and run the tests before adopting the correction. A new season requires updating the season boundaries and Cup exception.

The Pages workflow caches `schedule.json` and `history.json` together. If game-log retrieval fails, the workflow keeps the last valid file and date. If the schedule cannot be refreshed, both files retain their prior dates. A missing cache falls back to the files in the source branch. A second cache holds `player-log.json`, `status-log.ndjson` and `archive/`. Each successful run saves them under a new key, `nba-2027-players-v1-<run ID>-<attempt>`, and the next run restores the newest copy whose key starts with `nba-2027-players-v1-`. The key never depends on the code, so the logs carry over from one release to the next. The attempt number lets a rerun of the same workflow run save its own copy. Without the cache, the workflow starts from the committed `player-log.json`, and the injury log starts empty. `archive/` holds the dated position tables that v4.2.0 kept. Nothing reads or adds to it now. It stays in the list because GitHub matches a cache by its exact paths, so leaving it out would lose the saved injury reports. Build validation and tests must still pass before publishing. The workflow publishes only `index.html` and `version.json`. It never commits feed updates or reads personal fantasy data.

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
| `node refresh-status.mjs` | Adds an injury report snapshot when the report changed. |
| `node build.mjs` | Builds the static page from local data, including the position numbers, the report card and the adjusted ratings. |

The importer reads [ESPN’s public NBA scoreboard](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) once for each date with `?dates=YYYYMMDD`. It needs no API key. The requests contain only the dates. The feed is an external dependency and its availability and format can change.

Each edition covers the previous, current and next Monday–Sunday weeks. The edition date and tip times use New York time, including daylight saving. Each game stores the away team, home team and 24-hour tip time. An empty list means the scoreboard and league calendar both showed no games. The UTC retrieval timestamp records when the schedule was checked. The statistics retain their own coverage dates.

## When a refresh fails

A failed download, disagreement between dates, unconfirmed tip, postponed game, unknown team, duplicate game or invalid time stops the refresh. The importer also stops when the calendar cannot cover the full window or the entire window is empty. The previous schedule stays in place. Rerun the live check once the problem clears. If the feed changes format, compare the reported date with [ESPN’s NBA schedule](https://www.espn.com/nba/schedule) before updating the parser and tests.

The calendar confirms which dates have games. It does not list per-day counts. A single omitted game on a day with other games can therefore escape detection. Check the league schedule for late changes before locking a lineup.

## Player prop watch and forward records

Build with Node 22 or newer. For the daily edition run the existing data refreshes, then
`node capture-props.mjs`, `node build.mjs` and `node --test test*.mjs`. Building alone
never creates a prediction record. Capture accepts the first eligible watch per Eastern
date and matchup before scheduled tip, with a calendar fetched within the past hour.
It records the actual capture time in UTC. Later changes to the lineup or selection
can change the displayed watch. The report still grades the original watch.

Include `prop-seed-2027.json` in the release. It contains the six original Dec 31
pre-tip records. No script updates that file. The build and capture both merge the seed
with `archive/props-2027.json`, keeping any existing cache entry for the same game.
Grades are recomputed from verified finals and player boxes. Confirmed absences
void, missing players and missing games stay ungraded. A rescheduled game on another
date does not automatically resolve the original record. Over thresholds are model
benchmarks. The recorded expected rate is the fraction of recent appearances above
that threshold. Treat observed vs expected as descriptive, especially with small samples.

The existing Actions cache includes archive/. It is best-effort storage, scoped to
the repository and branch. Old entries can expire after inactivity or be evicted
under storage pressure. A failed save, cache deletion or a change to the cache paths
or key can interrupt continuity. A clean checkout recovers the seed only. Later
cache-only records may be lost permanently. Preserve additional original records in
a reviewed release backup before discarding a cache. Never reconstruct lost picks
from final scores. No workflow write permission is needed for source files.

The Dec 31 fallback in `prop-exclusions.json` holds only the snapshot timestamp,
edition date and excluded public player IDs. It applies only to that edition when
there is no newer status log. The full injury log remains cache-only.
`node replay-props.mjs --save` refreshes the separate experimental historical
comparison in `prop-replay.json`. This never populates the forward report.
