# S4WN — System Architecture

> High-level entry point for understanding the S4WN v2 codebase. For project rules, commands, and guardrails see [AGENTS.md](../AGENTS.md). For authoritative *Settlers IV* game data see [BASE.md](../BASE.md).

S4WN is a browser-native reimplementation of *The Settlers IV* built with **TypeScript, Babylon.js 9, and Preact**. All visual and audio assets are procedurally generated in standard web formats (`.glb`, `.png`, `.json`, Web Audio API).

---

## 1. Layered Architecture

S4WN separates concerns into four clean layers:

1. **Entry & Mode Switch (`src/main.ts`)**
   - Initializes global `ErrorHandler` and `Logger`.
   - Checks `?explorer=1` query param: either mounts the standalone 3D [AssetExplorerApp](../src/explorer/AssetExplorerApp.tsx) or boots the full Preact HUD + `GameController`.
2. **Application & Reactive State (`src/app/`)**
   - `GameStore` holds reactive UI state (resources, selection, build mode, editor brush, theme, graphics quality, pause/save modals, tutorial step) and notifies Preact subscribers.
   - `GameController` is the composition root: owns the Babylon `Engine`/`Scene`, `CameraController`, `InputController`, `GameLoop`, renderers, `SoundManager`, and `SaveManager`.
   - `AssetManifest` declares every static URL fetched at runtime (105+ assets), verified at build time by `scripts/validate_assets.mjs`.
3. **Pure Simulation Core (`src/game/`, `src/economy/`, `src/core/`)**
   - **Zero Babylon.js imports.** Deterministic, fast, and 100% unit-testable in Jest/Node.
   - Drives tick-based economy, logistics, unit AI, combat, territory, enemy AI, magic, wildlife, scenic features, tutorial tracking, and map editor brushes.
4. **3D Rendering & Preact UI (`src/rendering/`, `src/ui/`)**
   - `src/rendering/` renders terrain, water, wind-animated foliage, scenic props, wildlife, buildings, animated GLB units, fog of war, territory borders, effects, and GPU-tiered post-processing.
   - `src/ui/` renders lightweight Preact HUD overlays (`MainMenu`, `TopBar`, `BuildPanel`, `SelectionPanel`, `Minimap`, `EditorPanel`, `PauseModal`, `TutorialBanner`, `DebugOverlay`).

---

## 2. Architecture Diagram

```mermaid
flowchart TB
  subgraph Browser
    HTML["index.html (#renderCanvas + #ui-root)"]
    MAIN["src/main.ts<br/>ErrorHandler · ?explorer=1 switch"]
  end

  subgraph App["Application Layer (src/app/)"]
    STORE["GameStore<br/>Reactive UI state"]
    CTRL["GameController<br/>Babylon Engine/Scene · Render loop"]
    CAM["CameraController"]
    INP["InputController<br/>Selection · Placement · Editor paint"]
    MAN["AssetManifest<br/>105+ validated URLs"]
  end

  subgraph Sim["Pure Simulation Core (src/game/, src/economy/, src/core/)"]
    LOOP["GameLoop (tick + onTick)"]
    ECO["Economy · ConstructionManager · Logistics"]
    UNITS["UnitManager · WorkerAI · CombatAI · EnemyAI"]
    WORLD["GameMap · Pathfinder · TerritoryManager · BorderPost"]
    EXTRA["MagicSystem · ScenicFeatures · WildlifeSim<br/>TutorialSteps · MapEditorBrush · VisualThemes · GraphicsQuality"]
    TRADE["TradeRouteManager · MaritimeTradeManager"]
    CORE["SaveManager · ViewCuller · Logger · ErrorHandler"]
  end

  subgraph Render["Babylon.js 3D Rendering (src/rendering/)"]
    TERR["SplatTerrainRenderer · WaterRenderer · FogOfWarRenderer"]
    ENV["EnvironmentRenderer · ScenicPropsRenderer · WildlifeRenderer · WindMaterial"]
    ENT["BuildingRenderer · UnitRenderer · ResourceRenderer · GlbAssetCache"]
    FX["EffectsRenderer · TerritoryRenderer · PostFxManager"]
  end

  subgraph UI["Preact UI Overlay (src/ui/)"]
    APP["App.tsx"]
    PANELS["MainMenu · TopBar · BuildPanel · SelectionPanel<br/>Minimap · EditorPanel · PauseModal · TutorialBanner · DebugOverlay"]
  end

  HTML --> MAIN
  MAIN --> CTRL
  MAIN --> APP
  APP <--> STORE
  CTRL <--> STORE
  CTRL --> CAM
  CTRL --> INP
  CTRL --> LOOP
  LOOP --> ECO
  LOOP --> UNITS
  LOOP --> WORLD
  LOOP --> EXTRA
  LOOP --> TRADE
  CTRL --> CORE
  CTRL --> TERR
  CTRL --> ENV
  CTRL --> ENT
  CTRL --> FX
  MAN -.-> ENT
  MAN -.-> TERR
  MAN -.-> ENV
  APP --> PANELS
```

---

## 3. Module Map

### `src/app/` (Composition & Input)
| Module | Responsibility |
|---|---|
| `GameController.ts` | Owns Babylon `Engine`/`Scene`, wires simulation to renderers, runs render/simulation loop, handles save/load, map editor rebuilds, and themes |
| `GameStore.ts` | Lightweight reactive state store bridging `GameController` and Preact UI |
| `CameraController.ts` | Orbital `ArcRotateCamera` with smooth panning, zoom, rotation, and touch gestures |
| `InputController.ts` | Pointer picking, RTS box-selection, building placement preview, and map editor brush painting |
| `AssetManifest.ts` | Authoritative list of all runtime `.glb` and `.png` URLs + 5-faction metadata |

### `src/game/` & `src/economy/` (Pure Simulation — No Babylon.js)
| Module | Responsibility |
|---|---|
| `GameLoop.ts` | Tick orchestrator with `onTick` subscriber hooks |
| `Economy.ts` & `src/economy/types.ts` | Resources, building costs, production chains, storage capacity |
| `Unit.ts` / `UnitManager.ts` / `WorkerAI.ts` / `CombatAI.ts` | Unit lifecycle, gathering/hauling AI, squad combat & stances |
| `EnemyAI.ts` | Autonomous rival AI (expansion, economy, counter-raiding) |
| `Map.ts` / `Pathfinder.ts` / `SkirmishSetup.ts` | Heightmap/terrain grid, A* pathfinding, procedural skirmish generation |
| `TerritoryManager.ts` / `BorderPost.ts` | Faction territory ownership & border stone placement |
| `Logistics.ts` / `ConstructionManager.ts` | Carrier supply-demand matching, resource stacks, construction progress |
| `MagicSystem.ts` | Temple mana generation, Healer's Hut aura, 4 faction Divine Spells |
| `ScenicFeatures.ts` / `WildlifeSim.ts` | Winding rivers, bridges, waterfalls, wheat plots, ambient wildlife simulation |
| `VisualThemes.ts` / `GraphicsQuality.ts` | 4 live visual theme palettes & GPU-tier quality auto-detection |
| `MapEditorBrush.ts` | Pure circular biome & elevation brush tool for the Custom Map Editor |
| `TutorialSteps.ts` | 7-step Roman interactive tutorial state tracker |
| `Nation.ts` / `NationLoader.ts` / `NationRegistry.ts` / `NationValidator.ts` | Nation pack metadata (`assets/nations/*/nation.json`) & validation against `BASE.md` |
| `TradeRouteManager.ts` / `MaritimeTradeManager.ts` | Land donkey trade & maritime dock trade logic |

### `src/rendering/` (Babylon.js 3D Pipeline)
| Module | Responsibility |
|---|---|
| `SplatTerrainRenderer.ts` | Splat-mapped terrain mesh with tri-planar cliff projection, micro-bump relief, and live `rebuild()` |
| `WaterRenderer.ts` | Animated water surface with GLSL shoreline foam |
| `EnvironmentRenderer.ts` | Instanced trees, alpha-cutout wind-swaying grass/wildflowers/ferns, rocks, and live `rebuild()` |
| `WindMaterial.ts` | Custom GLSL wind-sway vertex shader & alpha-cutout foliage shader with LOD fade |
| `ScenicPropsRenderer.ts` / `WildlifeRenderer.ts` | Stone bridges, waterfalls, ruins, growing crops, birds, butterflies, fireflies, leaping fish |
| `GlbAssetCache.ts` / `AssetRegistry.ts` | Cached `SceneLoader.LoadAssetContainerAsync` prefab & `AnimationGroup` instantiation |
| `BuildingRenderer.ts` / `UnitRenderer.ts` / `ResourceRenderer.ts` | Faction GLB buildings, animated GLB units (canonical `AnimationGroup` + procedural gait), stacked resource crates |
| `PostFxManager.ts` | GPU-tiered `DefaultRenderingPipeline` (ACES Filmic, Bloom, FXAA) & `CascadedShadowGenerator` |
| `TerritoryRenderer.ts` / `FogOfWarRenderer.ts` / `EffectsRenderer.ts` | Territory borders, fog-of-war overlay, construction/combat particles & floating `+1` labels |

### `src/ui/` & `src/explorer/` (Preact Views)
- `App.tsx`, `MainMenu.tsx`, `TopBar.tsx`, `BuildPanel.tsx`, `SelectionPanel.tsx`, `Minimap.tsx`, `EditorPanel.tsx`, `PauseModal.tsx`, `TutorialBanner.tsx`, `DebugOverlay.tsx`, `styles.css`.
- `src/explorer/AssetExplorerApp.tsx`: Standalone 3D turntable viewer for all 91 faction `.glb` models (`?explorer=1`).

### `src/core/` & `src/audio/`
- `SaveManager.ts` (3-slot `localStorage` + JSON export), `ViewCuller.ts`, `Logger.ts`, `ErrorHandler.ts`, `SoundManager.ts` (Web Audio procedural SFX).

---

## 4. Build, Validation & Deployment

- **Vite (`vite.config.ts`)**: `publicDir: 'assets'`, TypeScript + Preact JSX, production sourcemaps → `dist/`.
- **CI (`.github/workflows/ci.yml`)**: `tsc --noEmit` → `npm run validate:assets` (existence + GLB binary header + `<= 512 KB` budget) → Jest unit tests → Vite build → Playwright E2E → multi-arch Docker build (`linux/amd64`, `linux/arm64`) pushed to `ghcr.io/mayrd/s4wn:latest`.
- **Production Runtime (`Dockerfile`, `web/Caddyfile`, `docker-compose.yml`)**: Single `caddy:2-alpine` container serving `dist/` with zstd/gzip compression, `/healthz` healthcheck, immutable bundle caching, and `dumb-init`.