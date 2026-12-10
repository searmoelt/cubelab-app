# CubeLab

**3D speedcubing telemetry & CFOP coaching in your browser.**

CubeLab combines a keyboard-controlled virtual 3×3 cube with detailed solve analytics, targeted algorithm practice and real-time head-to-head racing. No account is required.

## Screenshots

Screenshots use a generated demo solve (not a real attempt) so the analysis panels are populated.

| Timer & CFOP split | Solve replay with F2L pairing / insertion |
| --- | --- |
| ![Timer with CFOP breakdown](docs/screenshots/timer.png) | ![Replay with Cross, F2L pair and insertion markers](docs/screenshots/replay.png) |

![OLL/PLL trainer](docs/screenshots/trainer.png)

## Features

- **Timer & telemetry:** interactive 3D cube, inspection, penalties, PB, Ao5, Ao12, HTM, TPS, solve history and performance charts.
- **CFOP analysis:** Cross (including X-Cross), F2L, OLL and PLL splits, move timelines and pause indicators.
- **Phones and tablets:** the layout adapts to small screens and an on-screen keypad (faces, primes, rotations) drives the cube on the Timer, Trainer and 1v1 pages. It follows your custom hotkeys and is hidden when a keyboard-sized screen is used.
- **Hotkeys:** the "Hotkeys" button (top right) shows which key performs which move and lets you reassign any key; changes apply instantly everywhere and are saved in the browser.
- **Replay:** step through recorded moves and inspect individual phases.
- **Battle live cube & synchronized replay:** during a 1v1 race the opponent's moves are mirrored on a mini cube (can be hidden; relay can be disabled on the server with `BATTLE_LIVE=off`); after the race both solutions play side by side on one shared timeline.
- **Share a solve:** "Copy share link" in Replay creates a link (`/share#…`) that carries the compressed solve in the URL fragment. Nothing is stored on a server; whoever opens the link gets a fresh CFOP analysis shown right on the page (every F2L pair with a side-by-side 3D comparison, OLL/PLL recognition), the 3D replay on demand, and can open the same solve in F2L Lab, Auto F2L, Personal OLL/PLL and the general analysis (the coach pages read the solve from the link and never touch the visitor's own saved solves).
- **OLL/PLL trainer:** 57 OLL and 21 PLL cases, adaptive practice selection, per-case statistics and selectable cross colors.
- **Performance coaching:** rule-based insights from recorded solves, personal OLL/PLL reports and F2L efficiency analysis.
- **Visual F2L coaching:** pick a pair card, compare your moves with a shorter verified alternative on two synchronized 3D cubes (only Cross and the relevant pair stay colourful), then drill the case with the keyboard. The F2L Lab also tries a built-in library of 41 standard F2L cases (4 slots each) plus Advanced F2L cases, 1282 algorithms in total (data: [SpeedCubeDB](https://speedcubedb.com/a/3x3/F2L), compiled by the MIT-licensed [`@moishy/algsets`](https://github.com/moishy-r/moishy-cubing)); every algorithm is adapted to your cube orientation and verified on your actual cube state before it is suggested. Auto F2L uses the same engine to scan every F2L pair of your recent solves and ranks the five most valuable improvements (moves saved, repeats, rotations, time spent) — even a single solve is enough.
- **Online 1v1:** temporary guest rooms, shared scrambles, server-side solve verification, rematches and post-race comparisons.

## Architecture

| Layer | Technology |
| --- | --- |
| Web application | Next.js App Router, React, TypeScript, Tailwind CSS |
| Cube visualization and state | cubing.js |
| Analysis and coaching | Deterministic TypeScript modules |
| Multiplayer | Standalone Node.js WebSocket server (`ws`) |
| Persistence | Browser localStorage; temporary in-memory battle rooms |

`src/app` contains the routes, `src/components` the interface (the replay modal is split into small parts under `src/components/replay`), `e2e` the Playwright UI tests, `src/lib` the analysis and training engines (`cubeSlots.ts` holds the cube-state helpers shared by the CFOP analyzer, auto F2L coach and F2L efficiency lab), and `battle-server/` the multiplayer service.

## Run locally

Use Node.js 24 LTS (recommended) and npm. In the repository root:

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. To enable multiplayer, start a second terminal:

```bash
cd battle-server
npm install
npm start
```

The local WebSocket endpoint defaults to `ws://localhost:8787/ws`.

## Checks

From the repository root:

```bash
npx next typegen   # generates Next route types; needed once before tsc on a clean checkout
npx tsc --noEmit
npm run lint
npm test           # analysis engine, F2L, share link, replay timeline and coach unit tests
npm run test:e2e   # Playwright UI tests (needs Google Chrome; set CHROME_PATH to use another binary)
npm run build
cd battle-server
npm test
cd ..
```

`npm test` needs Node.js 22.6 or newer. The same checks (except `build`) run in GitHub Actions on every pull request (`.github/workflows/ci.yml`).

## Deployment

Deploy the Next.js application to Vercel and the `battle-server` directory to a WebSocket-capable Node.js host such as Render (`npm install`, `npm start`). Configure the frontend environment variable `NEXT_PUBLIC_BATTLE_WS_URL` with the deployed secure WebSocket URL (`wss://<server-host>/ws`). On the server, set `ALLOWED_ORIGINS` to the permitted frontend origins. The server exposes `/health` for health checks and `/ws` for WebSocket connections.

## Design notes

Coaching is rule-based, not LLM-generated. CFOP phase detection is derived from recorded moves; ambiguous pairing events may not be measurable. Battle times are subject to network latency and are not official competition results. Solve and trainer history stays in the browser; it is not synchronized across devices or origins. Guest rooms are temporary and can disappear when the server restarts.

## Acknowledgments

Built with [cubing.js](https://github.com/cubing/cubing.js), [Next.js](https://nextjs.org/) and [ws](https://github.com/websockets/ws).
