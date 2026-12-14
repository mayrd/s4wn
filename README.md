# S4WN — Settlers IV Web-Native (v3 Mobile Isometric Couch Edition)

Open-source, browser-native reimplementation of *The Settlers IV* built with **TypeScript, PixiJS 8 (2D WebGL2 Isometric), Preact 11, and Vite 8**. Designed for one-handed portrait play on phones and tablets as well as desktop browsers — with solo skirmishes, 2–4 player couch multiplayer, and **zero original game files required**.

---

## Features

- **Solo & 2–4 Player Couch Multiplayer:**
  - Play **Solo vs 1–3 AI** (`Easy`, `Normal`, `Hard`) or host a **Couch Room** with a 4-letter room code and scannable QR code (`?room=CODE` deep-link).
  - Supports **Co-op vs AI** and **PvP / FFA** with team alliances, shared allied Fog of War, tactical map pings, quick couch chat, and deterministic lockstep sync over `/ws`.
- **3 Playable Factions:** **Romans**, **Vikings**, and **Mayans** — featuring custom `@2x` Retina painterly isometric sprite atlases, faction buildings, and monuments (*Zierobjekte*).
- **Authentic *Settlers IV* Economy & Living World (*Wuselfaktor*):**
  - **Calm Classic Pace:** `2.5 Hz` normal simulation speed (`1×` / `2×` / `4×` toggle) with animated idle flourishes, wildlife (deer, sheep, birds, butterflies), swaying trees & wheat fields, animated water/shores, and organic **auto-worn dirt & cobblestone roads** that form naturally where settlers walk.
  - **Door-to-Workstation Production Animations:** Workshop workers open doors from inside, fetch waiting courtyard inputs, visibly craft at saws/anvils/ovens/mills, carry finished goods to the front pile, and close the door behind them; outdoor gatherers (Woodcutters, Stonecutters, Foresters, Farmers, Fishermen, Waterworks) walk to the nearest reachable tile so walk distance directly drives cycle time.
  - **Live Building Production Telemetry:** Tap any completed production building to inspect input buffer storage, output pile storage (`0/8`), active/idle/stalled status, cycle progress bar, and real-time next-product countdown (`Next: Xs`).
  - **6 Clean Build Categories:** **Raw**, **Food**, **Smiths**, **Town**, **Military**, and **Decor** — all immediately reachable in a 3×2 mobile grid.
- **Military, Garrisons & Mountain Exploration:**
  - **Barracks-Only Soldier Training:** Swordsmen and Bowmen convert free Settlers + Weapons directly at a completed **Barracks** (with rally-point support); the Army drawer jumps straight to your Barracks or selects squads.
  - **Garrisoned Castles, Guard Towers & Fortresses:** Castles start garrisoned (`2/6`) with waving faction banners only while occupied, completed empty towers automatically dispatch the nearest idle friendly soldier across the map, and territory borders always reveal a `+1`-tile outer margin.
  - **Live Tower & Building Sieges:** Tap hostile towers/buildings or use the Attack action to march soldiers to perimeter siege slots, trigger defender sally-outs, and capture or destroy enemy fortifications.
  - **Exhaustive Geologist Mountain Exploration:** Geologists climb directly onto Mountain and Snow terrain, hammer-survey every reachable mountain tile, plant colored ore signposts (Coal, Iron, Gold, Sulfur) or empty pegs, and grant `+50%` mine output while finite veins remain.
- **Composed Audio Pipeline & 4-Language Localization:**
  - Offline-rendered `.ogg` soundtracks (`FluidSynth` pipeline), spatial workshop & combat Foley, and biome-adaptive nature ambience with independent **SFX / Ambience / Music** volume sliders.
  - Live **English, German, French, and Spanish** (`EN` / `DE` / `FR` / `ES`) localization across menus, build tabs, context sheets, alerts, and error toasts.
- **Mobile-First PWA & Save/Load:** Installable Progressive Web App with safe-area insets, touch inertia scrolling, local save/continue persistence, and post-match statistics (`OutcomeModal`).

---

## Deployment (Docker & Docker Compose)

S4WN ships as a single lightweight **Caddy 2 + Node** container (`linux/amd64` and `linux/arm64`) serving the built PWA with gzip/zstd compression, immutable asset caching, a `/healthz` endpoint, and the built-in `/ws` WebSocket relay for 2–4 player couch rooms.

### Option 1: Pull & Run Prebuilt Image (GHCR)

```bash
docker compose up -d
```

The game is served at `http://localhost:8766` (override port with `S4WN_PORT=8080 docker compose up -d`).

### Option 2: Build Locally with Docker Compose

```bash
docker compose up --build -d
```

### Option 3: Standalone Docker Build

```bash
docker build -t s4wn:local .
docker run -d --name s4wn -p 8766:80 --restart unless-stopped s4wn:local
```

---

## Local Development

Requires **Node.js 22+** (Python 3.12 + Pillow only for regenerating sprite atlases; FluidSynth + SoundFont only for regenerating `.ogg` audio tracks).

```bash
npm install             # Install dependencies
npm run dev             # Start Vite dev server on http://localhost:3000
npm run mp:relay        # Optional: run local Couch Multiplayer WebSocket relay
npm run build           # Production build → dist/
npm run preview         # Preview built dist/ on http://127.0.0.1:8766
```

### Verification & Asset Pipeline

```bash
npm run check           # Fast CI gate: TypeScript strict check + asset validation + Jest unit tests
npm run check:full      # Full gate: check + Vite production build + Playwright mobile portrait E2E tests
npm run typecheck       # npx tsc --noEmit
npm run validate:assets # Verify sprite atlases, audio catalog & mobile size budgets
npm test                # Jest unit tests (pure simulation & projection core, no WebGL required)
npm run test:ui         # Playwright E2E gameplay suite (portrait 390×844 & i18n checks)
npm run generate        # Regenerate @2x painterly WebP sprite atlases & JSON frame tables
npm run generate:audio  # Regenerate offline FluidSynth soundtracks & audio SFX catalog
```

---

## Controls (Touch & Desktop)

| Input | Action |
|---|---|
| **1-finger drag** / **Click-drag** | Pan camera (with smooth flick inertia on touch) |
| **2-finger pinch** / **Mouse wheel** | Zoom camera centered on pinch midpoint or cursor |
| **Right-edge `+` / `−` / `🏰` rail** | One-handed zoom and jump to Castle |
| **Tap** / **Click** | Select building or unit; issue move / attack / mountain-survey order when units are selected |
| **Build Placement mode** | Tap a green Build-Help spot to preview; tap again or press **✓ Build** to confirm |
| **5-Tab Bottom Dock** | Open **Build**, **Settlers**, **Goods** (priority), **Army**, and **Map** (minimap, alerts, pings, couch chat) |
| **Top Bar** | Expand full resource stockpile, check Free Settlers, toggle `1×`/`2×`/`4×` speed, pause, or open **Menu / Save / Audio / Language** |

---

## Documentation

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — v3 mobile isometric architecture, data flow, and module map
- **[AGENTS.md](AGENTS.md)** — project conventions, commands, asset policy, and session log
- **[BASE.md](BASE.md)** — authoritative *Settlers IV History Edition* buildings, resources, units, and tutorial reference
- **[plans/IMPLEMENTATION_STATUS.md](plans/IMPLEMENTATION_STATUS.md)** — completed milestones and roadmap
- **[tests/README.md](tests/README.md)** — unit & Playwright E2E testing guide
