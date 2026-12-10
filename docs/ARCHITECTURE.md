# S4WN v3 — System Architecture (Mobile Isometric Couch Edition)

> High-level entry point for S4WN v3. For project rules and commands see [AGENTS.md](../AGENTS.md). For authoritative *Settlers IV* game data see [BASE.md](../BASE.md).

S4WN v3 is a portrait-first mobile & tablet PWA reimplementation of *The Settlers IV* built with **TypeScript, PixiJS 8 (2D WebGL Isometric), and Preact**. All visual sprite atlases and Web Audio effects are generated from scratch in standard web formats (`.webp`, `.png`, `.json`, Web Audio API).

---

## 1. Layered Architecture

1. **Entry & Couch Networking (`src/main.ts`)**
   - Mounts the portrait-first Preact HUD immediately (`App.tsx` + `MainMenu.tsx`) with Solo vs 1–3 AI and 2–4 Player Couch Room (4-letter room code + inline scannable QR code).
   - Instantiates `IsoGameSession` on match start and connects `MultiplayerClient` to the zero-dep WebSocket relay (`scripts/mp-relay.mjs`, proxied at `/ws` in production).
2. **Application & Reactive State (`src/app/`)**
   - `GameStore`: lightweight reactive state store driving the slim TopBar, 5-tab S4 Bottom Dock, bottom sheets, and Couch Lobby.
   - `IsoGameSession`: lean composition root (~350 LOC) owning `GameLoop`, `WildlifeSim`, `SoundManager`, `IsoWorldRenderer`, `IsoCamera`, `IsoInputController`, and optional `LockstepCoordinator`.
   - `AssetManifest`: authoritative list of the 4 `@2x` WebP/JSON isometric sprite atlases (`assets/sprites/`), nation packs, and PWA icons.
3. **Pure Simulation Core (`src/game/`, `src/economy/`, `src/core/`)**
   - **Zero rendering imports.** Deterministic, fast, and 100% unit-testable in Jest/Node.
   - Supports **1–4 Players + AI + Teams** via per-player stockpiles (`Economy.getStockpile(ownerId)`), multi-instance `EnemyAI` controllers, `CouchMatchSetup`, team alliances & shared allied Fog-of-War (`DiplomacyManager`), roads, geologist ore veins, decorations (*Zierobjekte*), logistics, pathfinding, and lockstep netcode (`MultiplayerNetcode`).
4. **PixiJS 8 Isometric 2D Engine (`src/iso/`)**
   - `IsoProjection`: pure 2:1 dimetric math (`64×32` logical tiles, elevation-aware fixed-point picking, painter's depth sorting, viewport culling).
   - `IsoSpriteBank`: loads the 4 `@2x` Retina WebP/JSON sprite atlases (`terrain_atlas`, `nature_atlas`, `buildings_atlas`, `units_atlas`).
   - `IsoCamera` & `IsoInputController`: 1-finger pan with flick inertia, 2-finger pinch zoom, right-edge 1-hand zoom rail, road drag-paving, and crisp tap disambiguation.
   - `IsoWorldRenderer`: pooled WebGL2 sprite layers rendering animated water, elevated biomes, roads, territory edges, Settlers IV Build-Help badges, Y-sorted animated buildings (windmill sails, chimney smoke, hearth firelight, waving banners, 4-stage construction), animated decorations, swaying trees/wheat/wildlife, stacked crates, and animated settlers carrying visible wares.
5. **Portrait-First Mobile UI (`src/ui/`) & Audio (`src/audio/`)**
   - `MainMenu`, `QrCodeSvg`, `TopBar`, `BottomDock`, `BuildPanel`, `SelectionPanel`, `MobileDrawers` (Settlers, Goods Priority, Army, Map/Alerts/Pings), `Minimap`, `PauseModal`, `OutcomeModal`, `ResourceIcon`.
   - Procedural Web Audio (`FoleySynth`, `NatureAmbience`, `MedievalMusic`) unlocked cleanly on first mobile tap.

---

## 2. Build, Validation & Single-Container Deployment

- **Sprite Generation (`npm run generate`)**: `scripts/iso_sprites/build_atlases.py` packs 210 `@2x` painterly isometric frames into 4 WebP atlases (~335 KB total).
- **Unified Gate (`npm run check:full`)**: `tsc --noEmit` → `validate:assets` (WebP header + JSON frame table + mobile budget) → Jest unit tests → Vite build → Playwright portrait mobile E2E.
- **Production (`Dockerfile`, `web/Caddyfile`)**: Single `caddy:2-alpine` + Node container serving the PWA (`dist/`) and proxying `/ws` to `scripts/mp-relay.mjs` for instant couch multiplayer.