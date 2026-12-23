<p align="center">
  <img src="assets/ui/logo-1024.png" alt="Settlers Couch Edition (SCE)" width="180" />
</p>

# Settlers Couch Edition (SCE)

Open-source, browser-native isometric strategy game inspired by *The Settlers IV* — built with **TypeScript, PixiJS 8 (2D WebGL2 Isometric), Preact 11, and Vite 8**. Designed for comfortable one-handed portrait play on phones and tablets as well as desktop browsers, featuring solo skirmishes, a *Settlers II*-style portal campaign, 2–4 player couch multiplayer, and **zero original game files required**.

---

## Features

- **Solo, Campaign & 2–4 Player Couch Multiplayer:**
  - Play **Solo vs 1–3 AI** (`Easy`, `Normal`, `Hard`), progress through the **Chronicle of the Gates** campaign (Ancient Portal Gate Chapters I & II), or host a **Couch Room** with a 4-letter room code and scannable QR code (`?room=CODE` deep-link).
  - Supports **Co-op vs AI** and **PvP / FFA** with team alliances, shared allied Fog of War, tactical map pings, quick couch chat, and deterministic lockstep sync over `/ws`.
- **3 Playable Factions:** **Romans**, **Vikings**, and **Mayans** — with custom `@2x` Retina painterly isometric sprite atlases, faction buildings, heraldic shields, and monuments (*Zierobjekte*).
- **Handcrafted Medieval Timber & Brass UI:**
  - Warm carved walnut panels, burnished brass trims, corner rivets, serif display typography, custom brass-medallion audio sliders, inline SVG emblems/icons, and a full-bleed hand-painted castle backdrop (`assets/ui/splash.png`).
  - Portrait-first `390×844` layout with safe-area insets, 44px+ touch targets, and desktop responsiveness.
- **Authentic Living Economy (*Wuselfaktor*):**
  - **1:1 Housing = Settlers:** Your settlement grows directly with completed residential capacity (`Castle = 28`, `Small = +10`, `Medium = +30`, `Large = +100`).
  - **Real Forestry & Shrinking Stone Quarries:** Woodcutters fell trees into decaying stumps freeing buildable land; Foresters plant saplings that grow to maturity; Stonecutters quarry finite boulders that visibly shrink step by step.
  - **Continuous Sloped & 50% Diagonal Mountain Terrain:** Smooth height-interpolated alpine ridges and closer mountain mine placement (`2.0` tiles apart).
  - **Calm Classic Pace & Door-to-Workstation Loops:** `2.5 Hz` normal simulation (`1×` / `2×` / `4×` toggle), wildlife, swaying flora, auto-worn dirt & stone paths, and live input/output/ETA production telemetry.
  - **6 Build Categories:** **Raw**, **Food**, **Smiths**, **Town**, **Military**, and **Decor** in a clean 3×2 mobile grid.
- **Military, Garrisons & Mountain Exploration:**
  - **Barracks-Only Soldier Training:** Swordsmen and Bowmen convert free Settlers + Weapons directly at a completed **Barracks** (with rally-point support).
  - **Garrisoned Castles, Guard Towers & Fortresses:** Castles start garrisoned (`2/6`) with waving banners, completed empty towers auto-call nearby idle guards, and siege orders march soldiers into perimeter combat slots.
  - **Exhaustive Geologist Surveys:** Geologists climb onto Mountain and Snow tiles, plant colored ore signposts (Coal, Iron, Gold, Sulfur), and boost mine output while finite veins remain.
- **Composed Audio & 4-Language Localization:**
  - Offline-rendered `.ogg` soundtracks, spatial workshop & combat Foley, and biome-adaptive nature ambience with independent **SFX / Ambience / Music** volume sliders.
  - Live **English, German, French, and Spanish** (`EN` / `DE` / `FR` / `ES`) switching across menus, build tabs, context sheets, alerts, and modals.
- **Mobile-First PWA & Save/Load:** Installable Progressive Web App with crisp multi-size **SCE** favicons/icons, touch inertia camera, local save/continue persistence, and post-match summary cards.

---

## Deployment (Docker & Docker Compose)

Settlers Couch Edition (SCE) ships as a single lightweight **Caddy 2 + Node** container (`linux/amd64` and `linux/arm64`) serving the built PWA with gzip/zstd compression, immutable asset caching, a `/healthz` endpoint, and the built-in `/ws` WebSocket relay for 2–4 player couch rooms.

### Option 1: Pull & Run Prebuilt Image (GHCR)

```bash
docker compose up -d
```

The game is served at `http://localhost:8766` (override port with `SCE_PORT=8080 docker compose up -d`; legacy `S4WN_PORT` is also honored as a fallback).

### Option 2: Build Locally with Docker Compose

```bash
docker compose up --build -d
```

### Option 3: Standalone Docker Build

```bash
docker build -t sce:local .
docker run -d --name sce -p 8766:80 --restart unless-stopped sce:local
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
npm run validate:assets # Verify sprite atlases, icons, audio catalog & mobile size budgets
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
| **Right-edge `+` / `−` / Castle rail** | One-handed zoom and jump to Castle |
| **Tap** / **Click** | Select building or unit; issue move / attack / mountain-survey order when units are selected |
| **Build Placement mode** | Tap a green Build-Help spot to preview; tap again or press **✓ Build** to confirm |
| **5-Tab Bottom Dock** | Open **Build**, **Settlers**, **Goods** (priority), **Army**, and **Map** (minimap, alerts, pings, couch chat) |
| **Top Bar** | Expand full resource stockpile, check Free Settlers, toggle `1×`/`2×`/`4×` speed, pause, or open **Menu / Save / Audio / Language** |

---

## Documentation

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — mobile isometric architecture, data flow, and module map
- **[AGENTS.md](AGENTS.md)** — project conventions, commands, asset policy, and session log
- **[BASE.md](BASE.md)** — authoritative *Settlers IV History Edition* buildings, resources, units, and tutorial reference
- **[plans/IMPLEMENTATION_STATUS.md](plans/IMPLEMENTATION_STATUS.md)** — completed milestones and roadmap
- **[tests/README.md](tests/README.md)** — unit & Playwright E2E testing guide
