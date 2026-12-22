# Completed game history

Run `node refresh-history.mjs` from the repository root with Node.js 22 or newer. It extends `history.json` through the previous Eastern calendar day. A second run with the same cutoff makes no requests. Run `node --test test-refresh-history.mjs` to verify the importer offline.

The [ESPN NBA scoreboard](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) supplies the league calendar, final scores and team totals. Each row stores the game ID, Eastern date, away and home teams, and their respective totals under `a` and `h`.

| Field | Team total |
| --- | --- |
| `pm` | Three-pointers made |
| `pa` | Three-point attempts |
| `pts` | Points |
| `ast` | Assists |
| `reb` | Rebounds |

This edition covers the [2026–27 regular season](https://www.nba.com/news/2026-27-nba-regular-season-schedule), October 20 through April 11. The importer excludes the [NBA Cup championship](https://www.nba.com/news/nba-cup-101) on December 11 because it does not count toward regular-season statistics. Other regular-season Cup games count.

The initial log contains 424 games through December 20, 2026. The tests compare its first 410 games through December 18 with the saved team statistics for all 30 clubs. They verify games played and average opponent three-pointers made and attempted to the precision of the snapshot. Other statistics can differ across sources.

## Recovery and limits

The importer checks the league calendar for off days. Unfinished games, unexpected dates, incomplete totals or download errors stop the update and leave the previous file intact. Rerun the command when final totals are available. A day with missing games can escape detection if the provider still reports other games that day.

The incremental update keeps previously recorded results. To incorporate a later correction, rebuild from the season opener in a separate checkout without a saved history file. Compare the result with the previous log and run the tests before adopting the correction. A new season requires updating the season boundaries and Cup exception.

# Refresh the NBA schedule

Run these commands from the repository root with Node.js 22 or newer.

| Command | Effect |
| --- | --- |
| `node --test test-refresh-schedule.mjs` | Exercises the importer offline using synthetic games and a temporary directory. |
| `node refresh-schedule.mjs --check` | Checks the live feed and prints coverage. Leaves the saved schedule unchanged. |
| `node refresh-schedule.mjs` | Replaces `schedule.json` after all dates pass validation. |
| `node build.mjs` | Builds the static page from local data. |

The importer reads [ESPN’s public NBA scoreboard](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) once for each date with `?dates=YYYYMMDD`. It needs no API key. The requests contain only the dates. The feed is an external dependency and its availability and format can change.

Each edition covers the previous, current and next Monday–Sunday weeks. The edition date and tip times use New York time, including daylight saving. Each game stores the away team, home team and 24-hour tip time. An empty list means the scoreboard and league calendar both showed no games. The UTC retrieval timestamp records when the schedule was checked. The statistics retain their own coverage dates.

## When a refresh fails

A failed download, disagreement between dates, unconfirmed tip, postponed game, unknown team, duplicate game or invalid time stops the refresh. The importer also stops when the calendar cannot cover the full window or the entire window is empty. The previous schedule stays in place. Rerun the live check once the problem clears. If the feed changes format, compare the reported date with [ESPN’s NBA schedule](https://www.espn.com/nba/schedule) before updating the parser and tests.

The calendar confirms which dates have games. It does not list per-day counts. A single omitted game on a day with other games can therefore escape detection. Check the league schedule for late changes before locking a lineup.
