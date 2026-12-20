# Scoutboard

[Open the NBA matchup dashboard](https://vascoesquivel.github.io/scoutboard/)

Scoutboard helps you find which defenses give up the most threes, rebounds, points and assists. Select a game or compare all 30 teams. Switch to **All 5** to compare positions side by side, then select a position to inspect a matchup. You can save teams to a watchlist in your browser and export filtered results as a CSV.

## Reading the board

- **#1** means the defense allows the most of the selected stat. The gap compares its allowance with the average across all 30 defenses.
- Position figures combine all opposing players listed at that position per game. They cannot predict an individual player's box score.
- For shooting, **open** means the nearest defender was 4 to under 6 feet away. **Wide open** means 6 feet or more. Check attempts alongside accuracy.
- Pick-and-roll coverage separates ball handlers and roll men. Compare points allowed per possession alongside play frequency.
- Recommendations do not account for injuries, lineup changes or pace. Short stretches can be noisy.

## Data coverage

V2 is a saved **December 19, 2026** edition. The schedule covers December 19–27 in Eastern time. Selecting another day changes the matchups. The numbers stay fixed until a new edition is built and published.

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
node --test test.mjs test-engine.mjs
```

The build checks the bundled JSON files and combines them with `template.html`, `style.css`, `engine.js` and `app.js`. It writes the result to `index.html`. Commit the rebuilt page along with any source changes. GitHub Pages serves the root of `main`.

Independent project. Team marks from NBA.com belong to their respective owners. Scoutboard has no affiliation with the NBA or its teams.
