# AGENTS.md — S4WN Project Reference

## 1. Agent Rules

### Asset Policy (Non-Negotiable)
- **NO original Siedler 4 assets** (sprites, textures, sounds, music) are ever extracted or committed.
- All visuals and audio must be **generated from scratch** in `assets/` (or synthesized via Web Audio API).
- Standard web formats only: `.glb`, `.png`, `.webp`, `.ico`, `.json`, `.ogg` — never proprietary containers.
- Every `.glb` model must pass `npm run validate:assets` (valid `glTF` binary header and `<= 512 KB`).

### Base Knowledge
- **[siedlercommunity.de/siedler4](https://www.siedlercommunity.de/siedler4/)** — authoritative source for *Settlers IV* buildings, units, production chains, and mechanics.
- **[BASE.md](BASE.md)** — authoritative building, resource, settler, and tutorial reference data (validated by `NationBASECompleteness.test.ts`).
- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — v2 system architecture, data flow, and module map.
- **[plans/IMPLEMENTATION_STATUS.md](plans/IMPLEMENTATION_STATUS.md)** — completed milestones and upcoming roadmap.

### Session Protocol
- **Start:** Check `git status` & open GitHub PRs/issues → read `plans/IMPLEMENTATION_STATUS.md`.
- **During:** Keep changes atomic; follow TDD (write/update unit tests for pure logic); run `npm run check` before committing.
- **End:** Verify `npm run check && npm run build` are green → commit on a feature branch → push & open PR → update Session Log (§7) concisely.

---

## 2. Technology Stack

| Layer | Technology | Notes |
|---|---|---|
| Language | TypeScript (strict mode) | `noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns` |
| 3D Engine | Babylon.js 9 (`@babylonjs/core`, `@babylonjs/loaders`) | WebGL2, PBR materials, custom GLSL shaders, `CascadedShadowGenerator` |
| UI Overlay | Preact 11 | Lightweight reactive HUD driven by `GameStore` |
| Build | Vite 8 | `publicDir: 'assets'`, production sourcemaps → `dist/` |
| Unit Tests | Jest + `ts-jest` | Pure Babylon-free simulation tests (`src/**/__tests__/`) |
| E2E Tests | Playwright | Live browser gameplay smoke & interaction tests (`tests/ui/gameplay.spec.ts`) |
| Production | Caddy 2 (`caddy:2-alpine`) + Docker Buildx | Multi-arch (`amd64` + `arm64`), `/healthz`, zstd/gzip, immutable asset caching |

---

## 3. Code Style & Architectural Guardrails

- **Strict TypeScript:** `npx tsc --noEmit` must be clean before any commit.
- **Pure simulation core:** Keep `src/game/`, `src/economy/`, and `src/core/` **free of Babylon.js imports** so all simulation logic stays fast and unit-testable in Node/Jest.
- **Small, cohesive modules:** Prefer single-responsibility files (< 300–400 LOC).
- **CI Software WebGL (SwiftShader) safety:**
  - Keep `scene.skipPointerMovePicking = true` and terrain/foliage `isPickable = false`.
  - Keep `GraphicsQuality` auto-detecting software renderers (SwiftShader/llvmpipe) to `'low'` so `DefaultRenderingPipeline` and `CascadedShadowGenerator` do not stall headless CI.
  - Guard expensive shader branches (e.g., tri-planar cliff sampling only when `steep > 0.01`).
- **Gitignored artifacts:** Never commit `node_modules/`, `dist/`, `test-results/`, `playwright-report/`, `.venv/`, or `__pycache__/`.
- **GitHub workflow:** Use feature branches and PRs; never push directly to `main`.

---

## 4. Exact Build, Verify & Deploy Commands

```bash
npm install                 # Install dependencies (CI uses npm ci)

# --- Verification (run before every commit / PR) ---
npm run check               # UNIFIED gate: tsc --noEmit + validate:assets + Jest unit tests
npm run check:full          # UNIFIED gate + Vite build + Playwright E2E
npm run typecheck           # npx tsc --noEmit
npm run validate:assets     # Verify all referenced assets exist + GLB header & 512 KB budget
npm test                    # Jest unit tests
npm run test:ui             # Playwright E2E suite

# --- Build & Run ---
npm run dev                 # Vite dev server (http://localhost:3000)
npm run build               # Vite production build → dist/
npm run preview             # Serve built dist/ on http://127.0.0.1:8766
npm run generate            # Regenerate procedural textures & 3D GLB models + validate

# --- Docker Deployment ---
docker compose up --build -d  # Build & run locally on http://localhost:8766
docker compose up -d          # Pull & run ghcr.io/mayrd/s4wn:latest
```

---

## 5. Current Status & Roadmap

| Track | Status | Highlights |
|---|---|---|
| **v2 Core Reboot (M1–M4)** | ✅ Complete | Babylon.js + Preact v2, EnemyAI, EffectsRenderer, RTS box-select, stacked resource crates, `?explorer=1` |
| **5 Factions & Living World (M5–M7)** | ✅ Complete | 91 `.glb` models across Romans/Vikings/Mayans/Trojans/Dark, 7-step Roman Tutorial, wind-swaying foliage, WildlifeSim, coastal foam |
| **Scenic World, Themes & Magic (M8–M10)** | ✅ Complete | Rivers/bridges/waterfalls/wheat fields, 4 live Visual Themes, Divine Magic spells, expanding EnemyAI |
| **Polish & AAA Visual Pipeline (Phases A–D)** | ✅ Complete | Multi-slot Save/Load, PauseModal, GPU-tiered ACES/Bloom/Shadows, tri-planar cliffs, RGBA alpha-cutout foliage, 5 Hero Castles, 20 upgraded landmarks, animated glTF units, CI GLB budget gate |
| **v2 Custom Map Editor** | ✅ Complete | 8 circular biome/elevation brushes, live terrain/forest `rebuild()`, custom map `.json` export |
| **Deployment & Repo Hygiene** | ✅ Complete | Clean Caddy 2 Dockerfile & Compose v2, `.dockerignore`, 390+ obsolete v1 assets/scripts/code removed, docs fully synced |
| **Next Priorities** | 📋 Planned | Maritime Trade & Harbors (Shipyards, Landing Docks, Cargo Ships), External CC0/Blender sculpted GLB swaps, Multiplayer / Replay Serialization |

---

## 6. Asset Pipeline

All runtime assets live under `assets/` (served as Vite `publicDir`) and are cataloged in `src/app/AssetManifest.ts`:
- `assets/terrain/terrain_*.png` — 7 seamless biome textures (generated by `scripts/generate_terrain_textures.js`).
- `assets/textures/foliage/*.png` — 3 supersampled 512×512 RGBA alpha-cutout foliage textures (generated by `scripts/generate_foliage_textures.py`).
- `assets/models/{romans,vikings,mayans,trojans,dark}/{buildings,units}/*.glb` — 91 binary glTF models (generated by `scripts/generate_*_glbs.py`, upgraded by `scripts/upgrade_hero_castles.py` and `scripts/upgrade_nation_buildings.py`).
- `assets/nations/{romans,vikings,mayans,trojans,dark}/nation.json` — authoritative nation metadata validated against `BASE.md`.
- `assets/ui/` — splash art, logo, favicons, and PWA `manifest.json`.

Run `npm run generate` (or `python3 scripts/generate.py`) to regenerate everything and automatically verify via `scripts/validate_assets.mjs`.

---

## 7. Session Log (Recent)

| Session | Summary |
|---|---|
| P71 | **Milestones 8, 9 & 10 (PR #108):** Scenic rivers/bridges/waterfalls/crops, 4 live Visual Themes, Divine Magic & spells, expanding EnemyAI. |
| P72 | **Post-M10 Polish & AAA Plan (PR #109):** Multi-slot `SaveManager`, `PauseModal`, `H`/`T`/`M` hotkeys, and `plans/aaa_3d_art_and_visual_quality_plan.md`. |
| P73 | **AAA Phase A & B (PRs #110, #111):** GPU-tiered `PostFxManager` (ACES/Bloom/FXAA/Cascaded Shadows), tri-planar cliff shader, 512×512 painterly RGBA foliage atlas & alpha-cutout wind shader. |
| P74 | **AAA Phase C (PR #112):** 5 high-detail Hero Castles, glTF `AnimationGroup` + procedural unit gait animation, CI GLB header + 512 KB budget gate. |
| P75 | **AAA Phase D & Map Editor (PR #113):** 20 upgraded 5-nation architectural `.glb` landmarks + interactive v2 Custom Map Editor (`MapEditorBrush`, `EditorPanel`, live terrain/forest `rebuild()`, JSON export). |
| P76 | **Deployment Readiness, Cleanup & Docs Sync:** Fixed `Dockerfile` (removed dead `s4wn-server`), modernized `docker-compose.yml` & `web/Caddyfile` (`/healthz`, caching), added `.dockerignore`, purged 395+ obsolete v1 assets/scripts/dead code/snapshots, rewrote `README.md`, `docs/ARCHITECTURE.md`, `AGENTS.md`, `plans/`, `tests/README.md`, and synced `BASE.md`. |
