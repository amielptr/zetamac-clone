# Arithmetic Game

A Zetamac-style mental-arithmetic trainer with optional operations, a local
database of scores, multiplayer parties, tournaments, ranked ELO, daily
challenges, an Optiver-style 80-in-8 exam, analytics, and technique drills.

## Features

- **Solo drills** — addition, subtraction, multiplication, division, squares,
  cubes, square/cube roots, binomial coefficients, function substitution /
  derivatives, and difference of two squares. Optional and configurable.
- **Difficulty presets** — Easy / Medium / Hard / Expert.
- **Per-game analytics** — speed by operation and your slowest problems.
- **Percentiles** — settings-specific world distribution plus a percentile
  versus other players on the same settings.
- **Daily challenge** — same seeded problems for everyone each UTC day, with a
  daily leaderboard.
- **80-in-8 exam** — 80 four-option multiple-choice questions in 8:00, +1/−1,
  no going back, mixing integers, decimals, fractions, percentages, and
  missing-operand questions.
- **Technique drills** — worked examples and step-by-step practice for
  difference of squares, anchor & adjust, ×11, squares ending in 5, percentage
  shortcuts, and fraction→decimal conversions.
- **Multiplayer parties** — join by code or invite from the leaderboard, shared
  settings enforced by the server, synchronized starts with identical problems,
  live scores, and per-game percentiles.
- **Party depth** — host settings editor, ranked ELO, spectator mode, and
  points-based multi-round tournaments.
- **Stats dashboard** — score history, distribution, personal bests by duration,
  streaks, goals, rating, and leaderboards (global, daily, ELO).
- **Shareable result card** — download or share a PNG of your score.

## Requirements

- Node.js **22+** (uses the built-in `node:sqlite`; developed on Node 24).

## Run locally

```powershell
cd "C:\Users\amiel\Documents\Default Project\zetamac"
npm install
npm start
```

Open <http://localhost:3000>.

- Data is stored in `data/zetamac.db` (created automatically, gitignored).
- Set `PORT` to change the port, `ZB_DB` to change the database path.

## Tests

```powershell
npm test
```

Covers the database, percentiles, ELO, REST API, seeded generation, and a full
two-player socket match plus tournaments.

## Share publicly for free

Run `share.ps1` (Windows) to start the server and a free Cloudflare quick
tunnel, then share the printed `https://....trycloudflare.com` URL:

```powershell
powershell -ExecutionPolicy Bypass -File .\share.ps1
```

The URL changes each run and your PC must stay on while people play.

## Deploy (Docker / Render)

The repo includes a `Dockerfile` and `render.yaml`.

1. Push the repo to GitHub.
2. On [Render](https://render.com), **New → Web Service**, pick this repo, and
   deploy (Docker is auto-detected). The free plan works for a demo.
3. Open the generated URL.

**Persistence note:** Render's free instances have an ephemeral filesystem, so
the SQLite database resets on restart/redeploy and the service sleeps when idle.
For durable free hosting, run the app on a small always-free VM, use a host with
a persistent disk, or switch SQLite to a managed Postgres.

## Project structure

```
public/            Static app (served by the Node server)
  index.html       Solo game + difficulty presets + daily challenge
  app.js           Game loop (uses game-core.js)
  game-core.js     Problem generators + seeded RNG
  charts.js        SVG charts (history, distribution, percentile curve)
  exam.html/.js    80-in-8 exam
  drills.html/.js  Technique drills
  party.html/.js   Multiplayer lobby, match, results, tournaments, spectating
  stats.html/.js   Personal dashboard + leaderboards + goals
  identity.js      Device identity, API/socket helpers, presets
server/
  index.js         Express + Socket.IO + REST API
  db.js            SQLite schema, queries, percentiles, ELO
  rooms.js         Party lifecycle (settings, matches, tournaments, spectators)
  defaults.js      Default settings + settings keys
  world.js         Settings-specific world percentile model
test/              node:test suites
```

## Notes and limitations

- Players are identified by an anonymous device token stored in the browser (no
  accounts or cross-device sync).
- Scores are client-reported; there is no anti-cheat replay validation.
- "Worldwide" percentiles are estimates derived from public ZetaLog leaderboards
  and community-reported score bands, scaled per settings — not official
  Zetamac data.
- Not affiliated with Zetamac or Optiver.
