# Scoutboard · v4.2.0

[Matchups](https://vascoesquivel.github.io/scoutboard/) · [Form](https://vascoesquivel.github.io/scoutboard/#form) · [Court](https://vascoesquivel.github.io/scoutboard/#court) · [Fantasy planner](https://vascoesquivel.github.io/scoutboard/#fantasy) · [Lock-In](https://vascoesquivel.github.io/scoutboard/#lock)

**Form** puts the two offenses side by side for every game. Compare points, assists, rebounds, offensive and defensive rebounds, steals, blocks, three-point makes, attempts and accuracy over the season or the last 10 or 5 finished games. The REB view also shows the offensive and defensive split. For made threes, see how much of the gap comes from attempts and how much from conversion. Selecting an earlier date excludes that date’s results and all later games. The report card **How good are the matchup ratings?** tests the ratings against real results, week by week.

**Court** shows all five positions for one offense. Select a position, switch sides or compare the same team's opponents across the whole week. Percentages compare each defense with the 30-team mean at that position. A share bar splits the defense's per-game allowance for the selected stat across the five positions.

**Lock-In** compares a completed starter score with the value of later options. Start with the example, choose your league objective, then use your own score and assumptions. The calculation works backward from the final eligible game. It assumes a single slot, independent outcomes and no replacement players. All lineup changes and locks happen in Sleeper.

Scoutboard helps you find which NBA defenses allow the most assists, steals, blocks, threes, rebounds and points. Select a game or compare all 30 teams. Switch to **All 5** to compare positions side by side, then select a cell for the matchup breakdown. The watchlist, rankings and fantasy calendar work entirely in the browser.

Select the version beside the logo to compare the installed build with the published version and check the dates covered by the data. The version check requests a small public file from GitHub Pages. It sends no roster or league settings.

## What's new in v4.2.0

- **Ratings report card.** Form adds **How good are the matchup ratings?** It replays the season one week at a time, using only earlier games each week. For guards, forwards, centers and team totals it shows how far off four predictions were on average, how often the defense rating picked the better of a team's games in the same week, and whether Target games beat the offense's own average more often than other games. The card appears once at least 98% of the season's games have verified player lines, and it says how many games have them. See [the method](#matchup-ratings-report-card).
- **Player box scores are now kept.** The card is built from each game's public player box scores. Scoutboard used to check these lines and discard them. It now stores them in `player-log.json`. Players who did not play get only a category code, never ESPN's reason text. See [DATA.md](DATA.md#player-box-score-log).
- **ESPN corrections.** When ESPN corrects a finished game's box score and the corrected numbers add up, the game history now follows the correction. See [DATA.md](DATA.md#espn-corrections).
- **New logs for later versions.** Each workflow run also saves ESPN's injury report as status codes in `status-log.ndjson` and keeps a dated copy of each position table in `archive/`. The page does not use them yet.

## Plan a lineup

1. Open **Fantasy** and pick your scoring format. The starting preset is **Sleeper points · Lock-In**. Check **Edit weights** against your league settings.
2. Add a player or paste a roster with one player per line using `Name, NBA team, Position`. Spreadsheet rows also work. List every eligible position, such as `PG/SG`. The first specific position sets the matchup role. Multi-position players show the best game for each eligible role. Select a role to use it for the calendar, totals and order.
3. Use **Week** for the full Monday–Sunday comparison in weekly formats, or pick a rolling 1, 3 or 7 days. Partial weeks report the number of dates available. Check tip times and eligibility, because earlier games can appear. Waiver suggestions identify teams and roles to research.

In a weekly single-game format, Scoutboard highlights one matchup per player for each week in view. A close call means the difference could be explained by source rounding. For the seven-stat Sleeper preset, the possible difference from rounding is up to 0.80 combined position points.

Roster entries and settings stay in local storage for this browser and site. No accounts, roster uploads or tracking scripts are used. The only external requests are the version check and the optional Sleeper connection. Exported fantasy CSVs include player names. Use a private device and keep those files out of public repositories.

### Sleeper connection

Select **Connect Sleeper** in Fantasy to read one team from a Sleeper NBA league. Enter a Sleeper username, numeric league ID or league link, then choose the league and team. No password is needed. The review lists each matched player with eligible positions and lineup slot. IR and taxi players stay out of the planner. Players without an NBA team or a known position are listed as unmatched. The linked team stays separate from your local roster. Switch between **Sleeper team** and **My local roster** at any time.

Scoutboard maps the seven supported Sleeper stats and lists every other scoring rule it leaves out. Choose **League weights · Lock-In**, **League weights · Game Pick** or your local scoring. If the league settings cannot be mapped safely, local scoring stays in use.

**Refresh** shows added and removed players before you apply them, so you can pick up trades and waiver moves. With **Refresh when I open Fantasy** on, Scoutboard checks at most once every 15 minutes. It applies the update unless a newly added player cannot be matched or the league scoring changed. In those cases it keeps the saved team and asks you to review with Refresh. Use **Manage** to change the scoring or auto-refresh choice, switch teams or disconnect. Make lineup moves and locks in Sleeper.

The connection is read-only and off until you connect. Your browser sends GET requests directly to the public Sleeper API at `api.sleeper.app` without cookies, credentials or a referrer. A username search requests `/user/<username>`, `/state/nba` and `/user/<user_id>/leagues/nba/<season>`, so the username and your Sleeper user ID appear in the request paths. Loading or refreshing a league requests `/league/<league_id>` and its `/rosters` and `/users`. The NBA player directory, `/players/nba`, downloads at most once a day. As with any website, Sleeper also sees your IP address.

Two local storage entries hold the result. `scoutboard.sleeper.v1` keeps the league ID, name and season, roster ID, team name, the owner's and your Sleeper user IDs, matched players with positions and lineup slots, unmatched player IDs, the mapped scoring, your scoring and auto-refresh choices and sync times. `scoutboard.nba-index.v1` keeps a trimmed copy of the public player directory with names, NBA teams and positions. **Disconnect** removes the first entry. The directory copy stays until it is replaced or you clear site data.

### Scoring formats

Fantasy points (FP) are a weighted sum of combined opponent position averages. The board reranks all 30 defenses for the same position using the selected weights. It cannot estimate individual playing time or reproduce a player's score. Made threes can earn a bonus on top of regular scoring. Turnovers can only reduce the result.

| Template | PTS | REB | AST | 3PM | STL | BLK | TOV | Schedule |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Sleeper Lock-In / Game Pick | 0.5 | 1 | 1 | 0.5 | 2 | 2 | −1 | One game per week |
| Yahoo points / season points | 1 | 1.2 | 1.5 | 0 | 3 | 3 | −1 | All active games |
| Yahoo High Score | 1 | 1 | 2 | 0 | 3 | 3 | 0 | Best game per week |
| ESPN points | 1 | 1 | 2 | 1 | 4 | 4 | −2 | All active games |

**Coverage limits** — League settings vary. Sleeper bonuses and fouls, ESPN field-goal and free-throw adjustments, and other scoring events outside these seven stats are unavailable. Custom points supports all seven weights and either schedule rule. Rating a position requires all 30 defenses and a positive league mean.

Head-to-head 8-category, 9-category, one-win and rotisserie 8- and 9-category modes prioritize the selected counting stat. Turnovers appear only as a risk where relevant. The available position data omits FG% and FT%. These views do not simulate standings or league scores.

Scoring references include [Sleeper modes](https://support.sleeper.com/en/articles/4644860-league-formats-game-modes), [Sleeper settings](https://support.sleeper.com/en/articles/4645009-what-scoring-settings-are-available), [Sleeper point weights](https://statdunk.com/guides/sleeper-lock-in-strategy), [Yahoo formats](https://help.yahoo.com/kb/fantasy-basketball/overview-scoring-yahoo-fantasy-sln6868.html), [High Score](https://help.yahoo.com/kb/fantasy-basketball/overview-high-score-fantasy-basketball-sln37162.html), [ESPN and Yahoo point weights](https://sportsethos.com/top-posts/fantasy-basketball-points-leagues-week-19-adds-drops-buys-sells/) and [standard category definitions](https://sports.yahoo.com/how-to-navigate-fantasy-basketball-category-leagues-in-202021-185042815.html).

## Reading the board

- **#1** means the defense allows the most of the selected stat. The gap compares its allowance with the average across all 30 defenses.
- Position figures combine all opposing players listed at that position per game. They cannot predict an individual player's box score.
- For shooting, **open** means the nearest defender was 4 to under 6 feet away. **Wide open** means 6 feet or more. Check attempts alongside accuracy.
- Pick-and-roll coverage separates ball handlers and roll men. Compare points allowed per possession alongside play frequency.
- Recommendations do not account for injuries, lineup changes or pace. Short stretches can be noisy.

## Data coverage

The calendar covers three Monday–Sunday weeks in Eastern time. Form uses a log of finished regular-season games through the previous Eastern day. Team ratings use the same log. Position figures in Matchups, All teams, Court and Fantasy come from a separately dated position table. Shooting by defender distance and pick-and-roll play types keep the December 18 snapshot from the [v3 checkpoint](https://github.com/VascoEsquivel/scoutboard/tree/56c79cd62b0800264dd2ad795afe3f55ef536092). Check the version badge for the exact dates in your copy.

| Coverage | Source |
| --- | --- |
| Calendar and Form | [ESPN scoreboard](https://www.espn.com/nba/scoreboard) and [refresh methodology](DATA.md). Check [NBA schedule](https://www.nba.com/schedule) for late changes. |
| Team box scores and offense | ESPN game summaries checked against the scoreboard. See [DATA.md](DATA.md). |
| Player box scores for the ratings report card | The same ESPN game summaries, kept in `player-log.json`. See [DATA.md](DATA.md#player-box-score-log). |
| Position totals | [ArchivePicks](https://archivepicks.com/research/nba/defense-vs-position), refreshed with the schedule |
| Shooting by defender distance through December 18 | [NBA tracking](https://www.nba.com/stats/teams/opponent-shots-closest-defender) |
| Defensive pick-and-roll play types through December 18 | [Synergy ball handler](https://www.nba.com/stats/teams/ball-handler?TypeGrouping=defensive) and [roll man](https://www.nba.com/stats/teams/roll-man?TypeGrouping=defensive) |

### Weekly forecast test

The expandable report in Form asks whether opponent history helps predict team three-point attempts and makes. The first six weeks build history. Each Monday the estimates are frozen using earlier weeks only, then both teams in each game are scored through Sunday or the data cutoff. Both teams need eight prior games. Three estimates are compared: the offense alone, then adding home or road and rest, then adding the opponent. Makes are estimated attempts times estimated accuracy. The offense's accuracy includes 80 prior attempts at the other teams' combined rate, and each adjustment includes ten average team games of zero effect. Results use mean absolute error per team-game and count how often the opponent adjustment was closer or worse. This retrospective test has no pace, injury or rotation data and leaves matchup ratings unchanged.

### Matchup ratings report card

The second report in Form, **How good are the matchup ratings?**, checks the ratings against real results. It splits each team's box score into guards, forwards and centers, using ESPN's position for each player, plus the team total. Games before November 16 only build history. From then on, each Monday the card predicts every team's totals for that week four ways, using only earlier games:

- **League average**: the average across all teams.
- **Offense only**: the team's own average.
- **Defense allowance**: what the opponent allows on average.
- **Offense + defense**: the team's own average, moved by how far the opponent's allowance is from the league average.

It then shows the average miss per team game for fantasy points (Sleeper weights) and each stat. Lower is better. **Better game picked** looks at teams with two or more games in the same week and counts how often the game against the defense that allows more fantasy points produced more. 50% is a coin flip. **Target games** and **Other games** show how often each group beat its own earlier average, in games Form's Target rule flags and in all the rest. Beating an average is not a coin flip, so compare Target games with other games rather than with 50%. The Target rule is applied to the group's fantasy points as of that Monday. Only complete Monday–Sunday weeks count. ± is one standard error, a measure of sampling noise. For Better game picked it treats each team's week as one unit, because the pairs in that week share games. The ratings use plain averages, with no adjustment for strength of schedule, injuries, pace or minutes.

The card needs verified player lines for at least 98% of the games in the history, and it says how many games have them. Otherwise it stays hidden and Form looks as it did before. When you pick an earlier date in Form, the card is hidden on dates up to its last test day, because it uses later games.

## Run locally

Open `index.html` directly in a browser. The page includes its styles, scripts, data and team marks. No installation or API key is required.

To rebuild and test with Node.js 22 or newer, run these commands from the repository root.

```sh
node build.mjs
node --test test*.mjs
```

The build validates the bundled JSON files and inlines the CSS and JavaScript modules in `template.html`. It writes a standalone `index.html`. The original calendar is retained for regression tests. To refresh data locally, run `node refresh-schedule.mjs`, `node refresh-history.mjs` and `node refresh-positions.mjs` before building. Then `node refresh-players.mjs --backfill` fills in the player log, and `node refresh-players.mjs --check` confirms that it is in step with the history and covers at least 98% of its games. `node refresh-status.mjs` and `node archive-positions.mjs` add to the injury report log and the position archive. [DATA.md](DATA.md) describes every command and file.

The [Pages workflow](.github/workflows/scoutboard.yml) runs on pushes to main, manual dispatch and twice a day at 12:23 and 17:23 UTC. It validates and tests before publishing only the built page and version file. An unsuccessful job leaves the previous deployment in place. Scheduled builds do not write to the source branch. Each run also refreshes the schedule, verified team totals, position table and player log, saves the injury report and archives the position table. The player log, injury report log and position archive carry over between runs in the workflow cache. If a source is unavailable, the last valid file and its date stay in use. The workflow requires GitHub Actions as the Pages source. Tracking and play-type data require a separate update.

Independent project. Team marks from NBA.com belong to their respective owners. Scoutboard has no affiliation with the NBA or its teams.
