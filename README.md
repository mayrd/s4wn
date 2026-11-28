# S4WN — Settlers IV Web-Native

Open-source, browser-native reimplementation of *The Settlers IV* (2001) built with **TypeScript, Babylon.js 9, and Preact**. Runs directly in modern desktop and mobile browsers — zero original game files required.

---

## Features

- **5 Playable Factions:** Romans, Vikings, Mayans, Trojans, and the Dark Tribe — each with faction-specific 3D `.glb` buildings, units, Hero Castles, and economy chains (91 procedural `.glb` models).
- **Full RTS Economy & Combat:** Free-roaming carriers with stacked resource crates, wood/food/mining/metallurgy production chains, Pioneers & border-stone territory expansion, Barracks training, RTS box-selection, combat stances, and an expanding/counter-raiding Enemy AI.
- **Living 3D World (AAA Visual Pipeline):**
  - Splat-mapped terrain with tri-planar cliff rock projection and micro-bump relief.
  - GPU-tiered Post-FX (`Auto`, `High`, `Low`) with ACES Filmic tone mapping, bloom, FXAA, and cascaded directional shadows.
  - Painterly alpha-cutout wind-swaying grass, wildflowers, ferns, trees, winding rivers with stone bridges, mountain waterfalls, and animated shoreline foam.
  - Ambient wildlife simulation (flocking birds, butterflies, fireflies, leaping lake fish).
  - **4 Live Visual Themes:** Spring Meadow, Autumn Gold, Winter Snow, Dark Fantasy.
- **Divine Magic & Guided Tutorial:** Temple-powered Mana, Healer's Hut aura, 4 faction-flavored Divine Spells, and a 7-step Roman interactive tutorial.
- **Built-in Custom Map Editor:** Live terrain/biome/elevation sculpting brushes with instant mesh & forest rebuilds and `.json` map export.
- **Multi-Slot Save/Load & Audio:** 3 `localStorage` save slots + JSON export, procedural Web Audio SFX (`SoundManager`), and standalone 3D Asset Explorer (`?explorer=1`).

---

## Deployment (Docker & Docker Compose)

S4WN ships as a single lightweight **Caddy 2** static container (`linux/amd64` and `linux/arm64`) with gzip/zstd compression, immutable asset caching, and a `/healthz` healthcheck.

### Option 1: Pull & Run Prebuilt Image (GHCR)

```bash
docker compose up -d
```

The game is served at `http://localhost:8766` (override with `S4WN_PORT=8080 docker compose up -d`).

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

Requires **Node.js 22+** (and Python 3.12 + Pillow only if regenerating procedural assets).

```bash
npm install             # Install dependencies
npm run dev             # Start Vite dev server on http://localhost:3000
npm run build           # Production build → dist/
npm run preview         # Preview built dist/ on http://127.0.0.1:8766
```

### Verification & Testing

```bash
npm run check           # Fast CI gate: TypeScript strict check + asset validation + Jest unit tests
npm run check:full      # Full gate: check + production build + Playwright E2E tests
npm run typecheck       # npx tsc --noEmit
npm run validate:assets # Verify every referenced asset exists & every .glb passes header + 512 KB budget
npm test                # Jest unit tests (pure simulation core, no WebGL required)
npm run test:ui         # Playwright E2E gameplay suite
npm run generate        # Regenerate all procedural textures & 3D .glb models
```

### Asset Explorer

Open `http://localhost:3000/?explorer=1` (or `?explorer=1` on any deployed URL) to inspect all 5 factions' 3D `.glb` models interactively.

---

## Controls & Hotkeys

| Input | Action |
|---|---|
| `WASD` / Arrow Keys / Middle-drag | Pan camera |
| Scroll wheel / Pinch | Zoom camera |
| Right-drag (or `Q`/`E`) | Rotate camera |
| Left-click / Left-drag | Select unit, building, or box-select squad |
| Right-click (with units selected) | Move / Attack / Gather |
| `H` | Center camera on Castle |
| `T` | Toggle Fog of War |
| `M` | Toggle Mute |
| `Esc` | Open Pause / Save / Settings menu |

---

## Documentation

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — v2 system architecture, data flow, and module map
- **[AGENTS.md](AGENTS.md)** — project conventions, commands, guardrails, and roadmap
- **[BASE.md](BASE.md)** — authoritative *Settlers IV History Edition* buildings, resources, units, and tutorial data
- **[plans/IMPLEMENTATION_STATUS.md](plans/IMPLEMENTATION_STATUS.md)** — completed milestones and upcoming roadmap
- **[tests/README.md](tests/README.md)** — unit & Playwright E2E testing guide
