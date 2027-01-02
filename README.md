# Scoutboard · v4.5.0

[Matchups](https://vascoesquivel.github.io/scoutboard/) · [Form](https://vascoesquivel.github.io/scoutboard/#form) · [Court](https://vascoesquivel.github.io/scoutboard/#court) · [Fantasy planner](https://vascoesquivel.github.io/scoutboard/#fantasy) · [Lock-In](https://vascoesquivel.github.io/scoutboard/#lock)

**Form** opens with the two teams in each game side by side. Select an offensive, defensive or net rating to compare the season, last 10 and last 5 games. The charts show individual games from oldest to newest. **League ranks** lets you sort all 30 teams by any rating. **Box scores** keeps the original team comparisons, including the rebound split and the breakdown of made threes into volume and accuracy. Choosing an earlier date excludes that day and all later results.

**Court** shows guards, forwards and centers for one offense. Select a position, switch sides or compare the same team's opponents across the whole week. Percentages show the adjusted gap: how much more or less than average that position gets against each defense. The raw allowance stands beside it. A share bar splits what the defense allows between guards, forwards and centers, one stat at a time.

**Lock-In** compares a completed starter score with the value of later options. Start with the example, choose your league objective, then use your own score and assumptions. The calculation works backward from the final eligible game. It assumes a single slot, independent outcomes and no replacement players. All lineup changes and locks happen in Sleeper.

Scoutboard helps you find which NBA defenses allow the most assists, steals, blocks, threes, rebounds and points. Select a game or compare all 30 teams. Switch to **All 3** to compare guards, forwards and centers side by side, then select a cell for the matchup breakdown. The watchlist, rankings and fantasy calendar work entirely in the browser.

Select the version beside the logo to compare the installed build with the published version and check the dates covered by the data. The version check requests a small public file from GitHub Pages. It sends no roster or league settings.

## What's new in v4.5.0

- **Team ratings.** ORtg measures points scored per 100 estimated possessions. DRtg measures points allowed on the same scale. Net is the difference. The best team ranks first, so lower DRtg is better. [Read how Scoutboard estimates possessions](DATA.md#team-form-ratings).
- **Matchup cards.** Filter by game, compare ranks and check both records. The five result markers run from oldest to newest. Hover over one for the score.
- **Navigation.** The phone layout puts all seven views in one row. The two historical model reports now follow the games in Form.

## What's new in v4.4.1

**Player photos** adds headshots to the roster, game details and Sleeper team review. Use the switch above the calendar to show team logos only. If a name and team do not match a unique player or the image cannot load, the team logo stays visible. Photos have no effect on scoring or who is eligible.

## What's new in v4.4.0

- **Player FP** in the Fantasy planner now starts with the player's own minutes and per-minute production. A defense can allow 70 FP across several guards while an individual guard projects for 22. Position totals stay available for matchup research.
- Select a game to see the minutes estimate, expected stat line, scoring multipliers, bonuses, penalties, matchup adjustment and any data gaps. The CSV separates player FP from position allowances.
- **Already connected to Sleeper?** Choose **Refresh**, check the league weights and select **Apply refresh** once to import bonus and penalty values that older versions skipped.

## What's new in v4.3.0

- **Position ratings adjusted for opponents.** A defense that has faced strong offenses looks worse than it is. Position matchups now show an **adjusted gap** beside the raw allowance: how much more or less guards, forwards or centers get against that defense once the offenses it faced and home court are taken out. Thin evidence pulls the gap toward zero. **Likely real** is the chance that the gap has the sign shown.
- **Guards, Forwards and Centers.** Three position buttons replace the five. Every position number now adds up ESPN's player box scores, and refreshes with them twice a day. Its box scores list no finer position, so a PG and an SG on your roster share one number, and so do an SF and a PF. The ArchivePicks tables for five separate positions, which the workflow could not refresh, are gone.
- **Edge, Lean or Toss-up.** Weekly picks are now graded by how often a typical starter would do better in the pick than in the next best game. Most are a toss-up, because one game swings far more than a defense moves it.
- **Tested claims.** The report card in Form scores the adjusted ratings beside the four earlier predictions. Adjusted gaps, pick chances and position Targets each have to pass a test on two Mondays in a row. Until then they read **under review**, or **Toss-up** for a pick. See [the method](#matchup-ratings-report-card).
- **A fallback.** If the ratings cannot be built, the page says **Model paused** and position labels go back to the v4.2 rules. Without enough verified player lines for position numbers, it says so and shows team totals only.

## Plan a lineup

1. Open **Fantasy** and pick your scoring format. The starting preset is **Sleeper points · Lock-In**. Check **Edit weights** against your league settings.
2. Add a player or paste a roster with one player per line using `Name, NBA team, Position`. Spreadsheet rows also work. List every eligible position, such as `PG/SG`. The first specific position sets the matchup role. Players with roles in more than one group, such as `SG/SF`, show the best game for each. Select a role to use it for the calendar, totals and order.
3. Use **Week** for the full Monday–Sunday comparison in weekly formats, or pick a rolling 1, 3 or 7 days. Partial weeks report the number of dates available. Check tip times and eligibility, because earlier games can appear. Waiver suggestions identify teams and roles to research.

For individual FP, weekly formats highlight the highest projected unstarted game per player in each week shown. Scoutboard cannot see existing locks. For position-based comparisons, Scoutboard highlights one matchup per player for each week in view and compares it with the player's next best game. **Edge** means a typical starter does better in the pick at least 60% of the time, **Lean** at least 55% and **Toss-up** less than that. The chances cover fantasy points only, so a pick for one stat always reads Toss-up, and so does every pick while the chances are under review. While the model is paused, a close call means two games within 0.1 per game of each other, or for fantasy points within what 0.1 in every stat is worth. For the Sleeper preset that is 0.80 points.

Roster entries and settings stay in local storage for this browser and site. No accounts, roster uploads or tracking scripts are used. External requests include the version check, optional Sleeper connection and player photos. Each photo request to `a.espncdn.com` uses a public ESPN athlete ID with the referrer suppressed. Like other image hosts, ESPN can see your IP address and the images requested. Neither league identifiers nor scoring settings are included. The Player photos switch remembers your preference in `scoutboard.photos.v1`. Exported fantasy CSVs include player names. Use a private device and keep those files out of public repositories.

### Sleeper connection

Select **Connect Sleeper** in Fantasy to read one team from a Sleeper NBA league. Enter a Sleeper username, numeric league ID or league link, then choose the league and team. No password is needed. The review lists each matched player with eligible positions and lineup slot. IR and taxi players stay out of the planner. Players without an NBA team or a known position are listed as unmatched. The linked team stays separate from your local roster. Switch between **Sleeper team** and **My local roster** at any time.

The linked team uses **League weights · Lock-In** or **League weights · Game Pick** for player projections. It imports nonzero multipliers from the league. Unavailable categories are listed on partial estimates. Choosing local scoring on a linked roster, missing settings or a saved link with unpriced rules pauses linked player FP until league scoring is selected and current. The link is read-only.

**Refresh** shows added and removed players before you apply them, so you can pick up trades and waiver moves. With **Refresh when I open Fantasy** on, Scoutboard checks at most once every 15 minutes. It applies the update unless a newly added player cannot be matched or the league scoring changed. In those cases it keeps the saved team and asks you to review with Refresh. Use **Manage** to change the scoring or auto-refresh choice, switch teams or disconnect. Make lineup moves and locks in Sleeper.

The connection is read-only and off until you connect. Your browser sends GET requests directly to the public Sleeper API at `api.sleeper.app` without cookies, credentials or a referrer. A username search requests `/user/<username>`, `/state/nba` and `/user/<user_id>/leagues/nba/<season>`, so the username and your Sleeper user ID appear in the request paths. Loading or refreshing a league requests `/league/<league_id>` and its `/rosters` and `/users`. The NBA player directory, `/players/nba`, downloads at most once a day. As with any website, Sleeper also sees your IP address.

Two local storage entries hold the result. `scoutboard.sleeper.v1` keeps the league ID, name and season, roster ID, team name, the owner's and your Sleeper user IDs, matched players with positions and lineup slots, unmatched player IDs, the mapped scoring, your scoring and auto-refresh choices and sync times. `scoutboard.nba-index.v1` keeps a trimmed copy of the public player directory with names, NBA teams, positions and injury status. **Disconnect** removes the first entry. The directory copy stays until it is replaced or you clear site data.

### Scoring formats

**Player projections.** The planner matches a player by name and NBA team, requiring at least three appearances and 30 total minutes. Estimated minutes blend the season average (60%) with the last three appearances (40%), capped at 48. A player's season rates per minute produce the expected box score. Bonus chances use actual game frequencies. Triple-doubles also earn the double-double bonus. We assume a 50-point game earns both the 40+ and 50+ bonuses when both are enabled. Technical and flagrant fouls use a dated per-game sample. Only the seven base categories receive a matchup adjustment, 35% of the tested gap for the player's ESPN group, capped at ±3%. Switching eligible positions keeps the same player forecast.

Estimates assume the player takes the floor. Past tips, players listed out in the saved directory, missing matches and insufficient history have no forecast. Check late injury news and restrictions in Sleeper. See [the projection inputs](DATA.md#player-projection-inputs) for sample limits and replay instructions.

**Position totals.** The board ranks all 30 defenses by combined production of opposing guards, forwards or centers. Each total uses only the seven base weights below. Made threes can earn a bonus on top of regular scoring. Turnovers can only reduce the result.

| Template | PTS | REB | AST | 3PM | STL | BLK | TOV | Schedule |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Sleeper Lock-In / Game Pick | 0.5 | 1 | 1 | 0.5 | 2 | 2 | −1 | One game per week |
| Yahoo points / season points | 1 | 1.2 | 1.5 | 0 | 3 | 3 | −1 | All active games |
| Yahoo High Score | 1 | 1 | 2 | 0 | 3 | 3 | 0 | Best game per week |
| ESPN points | 1 | 1 | 2 | 1 | 4 | 4 | −2 | All active games |

**Coverage limits** — These presets and custom scoring use seven weights. A linked Sleeper team can also use rebound splits, shooting volume and misses, fouls, double-doubles, triple-doubles and scoring, assist and rebound milestones in player FP. Rating a position requires all 30 defenses and a positive league mean.

Head-to-head 8-category, 9-category, one-win and rotisserie 8- and 9-category modes prioritize the selected counting stat. Turnovers appear only as a risk where relevant. The available position data omits FG% and FT%. These views do not simulate standings or league scores.

Scoring references include [Sleeper modes](https://support.sleeper.com/en/articles/4644860-league-formats-game-modes), [Sleeper settings](https://support.sleeper.com/en/articles/4645009-what-scoring-settings-are-available), [Sleeper point weights](https://statdunk.com/guides/sleeper-lock-in-strategy), [Yahoo formats](https://help.yahoo.com/kb/fantasy-basketball/overview-scoring-yahoo-fantasy-sln6868.html), [High Score](https://help.yahoo.com/kb/fantasy-basketball/overview-high-score-fantasy-basketball-sln37162.html), [ESPN and Yahoo point weights](https://sportsethos.com/top-posts/fantasy-basketball-points-leagues-week-19-adds-drops-buys-sells/) and [standard category definitions](https://sports.yahoo.com/how-to-navigate-fantasy-basketball-category-leagues-in-202021-185042815.html).

## Reading the board

- In allowance tables, **#1** means the defense allows the most of the selected stat. The raw gap compares its allowance with the average across all 30 defenses. Form’s efficiency ratings rank the strongest team first.
- The **adjusted gap** estimates how much of that is the defense itself, for all guards, all forwards or all centers. It is usually smaller than the raw gap. **Likely real** is the chance that it has the sign shown.
- For positions, **Target** means top five allowed to the whole group and at least 5% above average. **Watch** means top ten and at least 2% above. **Tough** means among the ten lowest and at least 5% below. These use raw allowances and need an adjusted gap in the same direction. That gap can still be small, so read the two together.
- Position numbers add up all opposing guards, forwards or centers per game, by ESPN's position for each player. PG and SG share one number, and so do SF and PF. They cannot predict an individual player's box score.
- For shooting, **open** means the nearest defender was 4 to under 6 feet away. **Wide open** means 6 feet or more. Check attempts alongside accuracy.
- Pick-and-roll coverage separates ball handlers and roll men. Compare points allowed per possession alongside play frequency.
- Recommendations do not account for injuries, lineup changes or pace. Short stretches can be noisy.

## Data coverage

The calendar covers three Monday–Sunday weeks in Eastern time. Form uses a log of finished regular-season games through the previous Eastern day. Team ratings use the same log. Position numbers, adjusted gaps and position ratings in Matchups, All teams, Court and Fantasy come from the player lines of those games and show their own date. Shooting by defender distance and pick-and-roll play types keep the December 18 snapshot from the [v3 checkpoint](https://github.com/VascoEsquivel/scoutboard/tree/56c79cd62b0800264dd2ad795afe3f55ef536092). Check the version badge for the exact dates in your copy.

| Coverage | Source |
| --- | --- |
| Calendar and Form | [ESPN scoreboard](https://www.espn.com/nba/scoreboard) and [refresh methodology](DATA.md). Check [NBA schedule](https://www.nba.com/schedule) for late changes. |
| Team box scores and offense | ESPN game summaries checked against the scoreboard. See [DATA.md](DATA.md). |
| Position numbers, position ratings and the report card | Player lines from the same ESPN game summaries, kept in `player-log.json`. See [DATA.md](DATA.md#position-numbers). |
| Shooting by defender distance through December 18 | [NBA tracking](https://www.nba.com/stats/teams/opponent-shots-closest-defender) |
| Defensive pick-and-roll play types through December 18 | [Synergy ball handler](https://www.nba.com/stats/teams/ball-handler?TypeGrouping=defensive) and [roll man](https://www.nba.com/stats/teams/roll-man?TypeGrouping=defensive) |

### Weekly forecast test

The expandable report in Form asks whether opponent history helps predict team three-point attempts and makes. The first six weeks build history. Each Monday the estimates are frozen using earlier weeks only, then both teams in each game are scored through Sunday or the data cutoff. Both teams need eight prior games. Three estimates are compared: the offense alone, then adding home or road and rest, then adding the opponent. Makes are estimated attempts times estimated accuracy. The offense's accuracy includes 80 prior attempts at the other teams' combined rate, and each adjustment includes ten average team games of zero effect. Results use mean absolute error per team-game and count how often the opponent adjustment was closer or worse. This retrospective test has no pace, injury or rotation data and leaves matchup ratings unchanged.

### Matchup ratings report card

The second report in Form, **How good are the matchup ratings?**, checks the ratings against real results. It splits each team's box score into guards, forwards and centers, using ESPN's position for each player, plus the team total. Games before November 16 only build history. From then on, each Monday the card predicts every team's totals for that week five ways, using only earlier games:

- **League average**: the average across all teams.
- **Offense only**: the team's own average.
- **Defense allowance**: what the opponent allows on average.
- **Offense + defense**: the team's own average, moved by how far the opponent's allowance is from the league average.
- **Adjusted**: the ratings the page shows. They weigh every offense, every defense and home court together, count recent games more and shrink weak effects toward zero. [DATA.md](DATA.md#opponent-adjusted-ratings) has the details.

It then shows the average miss per team game for fantasy points (Sleeper weights) and each stat. Lower is better. **Raw pick** and **Adjusted pick** look at teams with two or more games in the same week and count how often the game against the defense rated easier for fantasy points produced more. 50% is a coin flip. **Target games** and **Other games** show how often each group beat its own earlier average, in games Form's Target rule flags and in all the rest. Beating an average is not a coin flip, so compare Target games with other games rather than with 50%. The Target rule is applied to the group's fantasy points as of that Monday. Only complete Monday–Sunday weeks count. ± is one standard error, a measure of sampling noise. For the two picks it treats each team's week as one unit, because the pairs in that week share games. The first four predictions use plain averages. None of the five accounts for injuries, pace or minutes.

**What each label has to pass** lists the tests behind the labels on the page. Each one replays the same weeks, and a label is in use only after its test passed on the last two Mondays.

| Label | Test |
| --- | --- |
| Adjusted gap | At least as close as the raw allowance in 80% of 28 comparisons (four groups, seven stats), and closer than at least 18 of 19 replays with the defenses shuffled |
| Adjusted gap for fantasy points | Also at most 0.5% farther off than the better of the offense's average and the defense's |
| Edge, Lean and Toss-up | Over at least 600 pairs of games, the stated chances for fantasy points are no worse than a coin flip and at most 5 points off on average |
| Target | Over at least 50 results, Targets beat the offense's own average at least 5 points more often than other games at the same position and stat, and the gap is at least two standard errors |

A gap that has not passed keeps its number and reads "size under review". A Target that has not passed shows as "Watch (under review)". Watch, Tough and the labels on team totals have no test of their own yet.

The card and the position ratings need verified player lines for at least 98% of the games in the history, and the card says how many games have them. Otherwise the card stays hidden, the position ratings go back to the v4.2 rules under a **Model paused** note and the position numbers keep the last date by which 98% of the games were verified. When you pick an earlier date in Form, the card is hidden on dates up to its last test day, because it uses later games.

## Run locally

Open `index.html` directly in a browser. The page includes its styles, scripts, data and team marks. No installation or API key is required.

To rebuild and test with Node.js 22 or newer, run these commands from the repository root.

```sh
node build.mjs
node --test test*.mjs
```

The build validates the bundled JSON files and inlines the CSS and JavaScript modules in `template.html`. It writes a standalone `index.html`. The original calendar is retained for regression tests. To refresh data locally, run `node refresh-schedule.mjs` and `node refresh-history.mjs` before building. Then `node refresh-players.mjs --backfill` fills in the player log, and `node refresh-players.mjs --check` confirms that it is in step with the history and covers at least 98% of its games. `node refresh-status.mjs` adds to the injury report log. [DATA.md](DATA.md) describes the data files and the commands that refresh them.

The [Pages workflow](.github/workflows/scoutboard.yml) runs on pushes to main, manual dispatch and twice a day at 12:23 and 17:23 UTC. It validates and tests before publishing only the built page and version file. An unsuccessful job leaves the previous deployment in place. Scheduled builds do not write to the source branch. Each run also refreshes the schedule, verified team totals and player log, and saves the injury report. The player log and injury report log carry over between runs in the workflow cache. If a source is unavailable, the last valid file and its date stay in use. The workflow requires GitHub Actions as the Pages source. Tracking and play-type data require a separate update.

Independent project. Team marks from NBA.com belong to their respective owners. Scoutboard has no affiliation with the NBA or its teams.

### Rotation checks and personal market viewer (4.6)

The rotation panel compares qualifying starter games and opposing position totals when a recent rotation player played at least 15 minutes or had a code-1 absence. This broad DNP category can include rest or other reasons. Missing rows never establish absence. Minutes and play volume are descriptive. Run `node replay-props.mjs` for the previous-game DNP sensitivity test. Historical injury reports are unavailable, so the experiment cannot validate a live injury adjustment.

For personal use under the [Kalshi developer agreement](https://assets.kalshi.com/Kalshi-Developer-Agreement.pdf), run `node private-view.mjs` after refreshing schedule, history, player lines and status and building locally. Open the printed local HTML file. Never publish the file or records.json. The public build never calls Kalshi. The local viewer reads [public markets](https://docs.kalshi.com/api-reference/market/get-markets) for selected players only, ordered by distance from the projection. It requires fresh status, a same-day pre-tip game, an exact threshold and contract wording, and two-sided prices. Unmatched series or team aliases can cause passes. Snapshot quotes expire after five minutes. Rerun to refresh and check official settlements. The first verified quote per game stays separate from model results. No trading or authentication is supported.

### Independent finals

The daily edition still trains only on complete dates. Its tested public files are cached by commit. A separate Actions run is scheduled every ten minutes from 17:06 through 07:56 UTC, including weekends. Queue delays and skipped scheduled jobs are possible. Each run reads the original published picks and checks the ESPN scoreboard for eligible dates. Only a matching final with a fully reconciled player box can change finals.json. A missing cache halts fast updates until the next successful daily edition. No model rebuild or new pick capture runs on this path.

The report checks same-origin finals.json every two minutes while visible, including on return to the tab. Keys include the original capture time, player, stat and line. Verified results survive rollover for open tabs. The daily verified log takes priority in new editions. Corrections are checked again after 30 minutes and in the daily import. Local file previews use daily grades only. The private market viewer still relies on official settlement.

### NFL edition · 2026 season

The NBA and [NFL](nfl.html) views use separate URLs and storage. Serve the checkout over HTTP to preview both. The repository includes a dated fallback of derived NFL projections. The public directory contains the football UI, nfl.json (daily model) and nfl-live.json (game status and original records). No NFL login, market or trading connection is used.

- The schedule uses ESPN regular-season weeks 1–18 and postseason rounds 1–4, keyed by event ID. Unconfirmed times are held. Both team scores, period totals, player totals, net versus gross yards and team identity must reconcile. ESPN's injury list is limited and absence from it does not establish fitness. No injury multiplier is applied. Practice absences never establish a void.
- [nflverse data](https://github.com/nflverse/nflverse-data), including player identifiers, [weekly statistics](https://nflreadr.nflverse.com/reference/load_player_stats.html) and [Lee Sharpe’s schedules](https://nflreadr.nflverse.com/reference/load_schedules.html), is used under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Scoutboard matches IDs, maps positions and team aliases, checks explicit category zeros against participation and computes aggregate comparisons and projections. No source images, reporting text or raw feeds are distributed. Source terms remain applicable to upstream material.
- Run `node refresh-nfl.mjs` with the public directory present to build an edition. Its ignored .nfl cache retains verified boxes. The first run downloads the season, subsequent runs revisit recent games and a rotating older week. The separate fast path reuses the tested forecasts, checks relevant weekly scoreboards and verifies each final independently. Fast updates share the Pages job, scheduled every ten minutes during 13:00–07:59 UTC. GitHub can delay or skip jobs. Missing inputs keep original timestamps.
- Only a qualified pick inside six hours of confirmed kickoff can lock. The model cutoff and current availability check remain separate. No regular-season Week 18 locks. The first eligible locked matchup is highlighted. Pregame records are retained in the published overlay and daily cache. A missing stat stays pending unless verified as zero. Only an explicit inactive list can void a record. ESPN summary boxes currently lack reliable inactive lists.
- Historical results measure forecast error for recorded appearances, using prior rounds at least 24 hours earlier. Recent means the last three recorded games. Season means all eligible prior games for the same team and role. A recorded player can have unknown category stats. Position samples can therefore differ. Small or conflicting opponent effects are suppressed and adjustments are capped at 6%. This is a replay of corrected historical data without vintage injury snapshots or proof of a betting edge. It never creates a pre-kick record.
