# Workout Tracker

A personal, offline-first **PWA** focused on **Gym, Calisthenics & Climbing**.
Local-only (IndexedDB) — no backend, no sync. Built to be installed on an iPhone home
screen and used offline.

**Zero dependencies. No npm, no `node_modules`, no build step.** Plain ES-module JavaScript,
a hand-written service worker, and raw IndexedDB.

## Features
- **3 focused tabs + Settings** — `Train`, `Progress`, and `History`, with day/library
  management and JSON backup/restore tucked under the header gear icon.
- **Gym & Calisthenics in one logger** — supports `weighted` (`kg × reps`), `bodyweight`
  (`BW / +kg × reps`), and `isometric` (`sec` holds) with inline previous-session
  placeholders and one-tap complete + auto rest timer.
- **Imbalance protocol** — unilateral lifts render stacked **Left** (drop-set first) and
  **Right** (live rep-cap badge) blocks for comfortable thumb input on mobile.
- **Climbing logger** — style selector (`Bouldering` / `Lead / TR` / `Board`), duration,
  grip fatigue (1–5), flash-mode toggle, and quick `V0`–`V10` send chips.
- **Progress** — exercise trends adapted to tracking mode (top weight, L/R gap, holds,
  BW reps), climbing grade/duration trends, weekly load, and recovery/niggle tracking.
- **History** — chronological log of all sessions with discipline filter; tap any entry
  to jump straight into editing it in `Train`.
- **Copy for AI** — one-tap Markdown export of any session for external coaching critique.
- **JSON export / import** — versioned (`schema_version: 7`) backup with automatic
  pre-import safety snapshot; backward-compatible with v1–v6 backups.

## Run locally
You only need Node (used purely as a static file server — no packages):
```bash
node serve.js          # prints a localhost URL + your LAN IPs
```
Open the printed **192.168.x.x** URL on your phone (same Wi-Fi).

## Deploy (GitHub Pages)
Static site — push it and enable Pages (Settings → Pages → Deploy from a branch → `main` / root).
Open in Safari → Share → **Add to Home Screen** for full-screen offline use.

## Layout
```
index.html              app shell
manifest.webmanifest    PWA manifest
sw.js                   service worker (offline app-shell cache)
serve.js                zero-dep static server (Node built-ins only)
src/
  app.js                topbar + 3-tab router + settings drawer
  styles.css            dark-first mobile design system
  program.js            default program, exercise library, climbing helpers
  db.js                 IndexedDB wrapper (v7) + versioned export/import
  load.js               Mon–Sun weekly load aggregation
  deload.js             rule-based deload / overtraining flag
  recommend.js          rule-based priority-muscle suggestions
  aiReport.js           Copy-for-AI Markdown exporter
  dom.js                tiny hyperscript helper
  components/           chart.js (SVG), timer.js, icons.js (inline SVG)
  views/                train.js, progress.js, history.js, settings.js
icons/                  app icons
```
