# Scoutboard · v4.0.0

[Matchups](https://vascoesquivel.github.io/scoutboard/) · [Form](https://vascoesquivel.github.io/scoutboard/#form) · [Court](https://vascoesquivel.github.io/scoutboard/#court) · [Fantasy planner](https://vascoesquivel.github.io/scoutboard/#fantasy) · [Lock-In](https://vascoesquivel.github.io/scoutboard/#lock)

**Form** puts the two offenses side by side for every game. Compare points, assists, rebounds, three-point makes, attempts and accuracy over the season or the last 10 or 5 finished games. For made threes, see how much of the gap comes from attempts and how much from conversion. Selecting an earlier date excludes that date’s results and all later games.

**Court** shows all five positions for one offense. Select a position, switch sides or compare the same team's opponents across the whole week. Percentages compare each defense with the 30-team mean at that position.

**Lock-In** compares a completed starter score with the value of later options. Start with the example, choose your league objective, then use your own score and assumptions. The calculation works backward from the final eligible game. It assumes a single slot, independent outcomes and no replacement players. All lineup changes and locks happen in Sleeper.

Scoutboard helps you find which NBA defenses allow the most assists, steals, blocks, threes, rebounds and points. Select a game or compare all 30 teams. Switch to **All 5** to compare positions side by side, then select a cell for the matchup breakdown. The watchlist, rankings and fantasy calendar work entirely in the browser.

Select the version beside the logo to compare the installed build with the published version and check the dates covered by the data. The version check requests a small public file from GitHub Pages. It sends no roster or league settings.

## Plan a lineup

1. Open **Fantasy** and pick your scoring format. The starting preset is **Sleeper points · Lock-In**. Check **Edit weights** against your league settings.
2. Add a player or paste a roster with one player per line using `Name, NBA team, Position`. Spreadsheet rows also work. Use the position the player usually plays. For multiple positions, the first specific position is used.
3. Use **Week** for the full Monday–Sunday comparison in weekly formats, or pick a rolling 1, 3 or 7 days. Partial weeks report the number of dates available. Check tip times and eligibility, because earlier games can appear. Waiver suggestions identify teams and roles to research.

In a weekly single-game format, Scoutboard highlights one matchup per player for each week in view. A close call means the difference could be explained by source rounding. For the seven-stat Sleeper preset, the possible difference from rounding is up to 0.80 combined position points.

Roster entries and settings stay in local storage for this browser and site. No accounts, roster uploads, tracking scripts or external requests are required. Exported fantasy CSVs include player names. Use a private device and keep those files out of public repositories.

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

The calendar covers three Monday–Sunday weeks in Eastern time. Form uses a separate log of finished regular-season games through the previous Eastern day. Matchups, All teams, Court and Fantasy use the dated splits from the [v3 checkpoint](https://github.com/VascoEsquivel/scoutboard/tree/56c79cd62b0800264dd2ad795afe3f55ef536092). Check the version badge for the exact dates in your copy.

| Coverage | Source |
| --- | --- |
| Calendar and Form | [ESPN scoreboard](https://www.espn.com/nba/scoreboard) and [refresh methodology](DATA.md). Check [NBA schedule](https://www.nba.com/schedule) for late changes. |
| Team box scores and offense through December 18 | [NBA opponent stats](https://www.nba.com/stats/teams/opponent) and [StatRankings](https://statrankings.com/nba/teams/shooting/three-point-makes-per-game) |
| Position totals through December 17 | [ArchivePicks](https://archivepicks.com/research/nba/defense-vs-position) |
| Shooting by defender distance | [NBA tracking](https://www.nba.com/stats/teams/opponent-shots-closest-defender) |
| Defensive pick-and-roll play types | [Synergy ball handler](https://www.nba.com/stats/teams/ball-handler?TypeGrouping=defensive) and [roll man](https://www.nba.com/stats/teams/roll-man?TypeGrouping=defensive) |

### Attempt model

The expandable report in Form compares two team three-point attempt estimates using only earlier dates. Both teams need eight prior games. The baseline uses the offense's average. The second estimate adds a defensive adjustment based on how many more or fewer attempts prior opponents took than their own pregame averages. Ten zero-effect observations shrink the adjustment. All games on a date are scored before the model sees that day's results. Evaluate with absolute error per team-game. This descriptive test leaves matchup ratings unchanged.

## Run locally

Open `index.html` directly in a browser. The page includes its styles, scripts, data and team marks. No installation or API key is required.

To rebuild and test with Node.js 22 or newer, run these commands from the repository root.

```sh
node build.mjs
node --test test*.mjs
```

The build validates the bundled JSON files and inlines the CSS and JavaScript modules in `template.html`. It writes a standalone `index.html`. The original calendar is retained for regression tests. To refresh data locally, run `node refresh-schedule.mjs` then `node refresh-history.mjs` before building.

The [Pages workflow](.github/workflows/scoutboard.yml) runs on pushes to main, manual dispatch and twice a day at 12:23 and 17:23 UTC. It validates and tests before publishing only the built page and version file. An unsuccessful job leaves the previous deployment in place. Scheduled builds do not write to the source branch. The workflow requires GitHub Actions as the Pages source. Position, tracking and play-type data require a separate update.

Independent project. Team marks from NBA.com belong to their respective owners. Scoutboard has no affiliation with the NBA or its teams.
