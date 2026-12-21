# Scoutboard · v3.0.0

[Open Scoutboard](https://vascoesquivel.github.io/scoutboard/) · [Fantasy planner](https://vascoesquivel.github.io/scoutboard/#fantasy) · [Assists](https://vascoesquivel.github.io/scoutboard/#assists) · [Steals](https://vascoesquivel.github.io/scoutboard/#steals) · [Blocks](https://vascoesquivel.github.io/scoutboard/#blocks)

Scoutboard helps you find which NBA defenses allow the most assists, steals, blocks, threes, rebounds and points. Select a game or compare all 30 teams. Switch to **All 5** to compare positions side by side, then select a cell for the matchup breakdown. The watchlist, rankings and fantasy calendar work entirely in the browser.

Select the version beside the logo to compare the installed build with the published version and check the dates covered by the data. The version check requests a small public file from GitHub Pages. It sends no roster or league settings.

## Plan a lineup

1. Open **Fantasy** and pick your scoring format. The starting preset is **Sleeper points · Lock-In**. Check **Edit weights** against your league settings.
2. Add a player or paste a roster with one player per line using `Name, NBA team, Position`. Spreadsheet rows also work. Use the position the player usually plays. For multiple positions, the first specific position is used.
3. Select 1, 3 or 7 days and a fantasy metric. Open a game to see the defense’s rank, allowance, positional average and gap. Waiver recommendations identify teams and positions to research. Check your league for actual availability.

In a weekly single-game format, Scoutboard highlights one matchup per player for each Monday–Sunday week in view. This is a planning suggestion based on the schedule and the selected metric. You still make your lineup moves and lock scores on your league platform.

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

V3 uses the saved **December 19, 2026** data from [the V2 checkpoint](https://github.com/VascoEsquivel/scoutboard/tree/9f72624a026dbb2ffcb2b728fc99f8d2c4bc4b76). The schedule covers December 19–27 in Eastern time. Selecting another day changes the matchups. The numbers stay fixed until a new edition is built and published.

| Coverage | Source |
| --- | --- |
| Schedule | [NBA schedule](https://www.nba.com/schedule) |
| Team box scores and offense through December 18 | [NBA opponent stats](https://www.nba.com/stats/teams/opponent) and [StatRankings](https://statrankings.com/nba/teams/shooting/three-point-makes-per-game) |
| Position totals through December 17 | [ArchivePicks](https://archivepicks.com/research/nba/defense-vs-position) |
| Shooting by defender distance | [NBA tracking](https://www.nba.com/stats/teams/opponent-shots-closest-defender) |
| Defensive pick-and-roll play types | [Synergy ball handler](https://www.nba.com/stats/teams/ball-handler?TypeGrouping=defensive) and [roll man](https://www.nba.com/stats/teams/roll-man?TypeGrouping=defensive) |

Use the season, last 10 and last 5 views where available. The in-app guide explains the coverage for each category.

## Run locally

Open `index.html` directly in a browser. The page includes its styles, scripts, data and team marks. No installation or API key is required.

To rebuild and test with Node.js 22 or newer, run these commands from the repository root.

```sh
node build.mjs
node --test test*.mjs
```

The build checks the bundled JSON files and inlines the CSS and JavaScript modules in `template.html`. It writes the result to `index.html`. For each release, bump `version.json`, update the release notes and commit the rebuilt page along with any source changes. GitHub Pages serves the root of `main`.

Independent project. Team marks from NBA.com belong to their respective owners. Scoutboard has no affiliation with the NBA or its teams.
