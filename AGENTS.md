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
| **Blender 4.0 Art, 3D Resources & Living Animations** | ✅ Complete | Detailed 5-nation buildings & articulated units (`scripts/blender/`), 19 3D resource `.glb` models, Settlers-IV worker loops (window lights, opening doors, hand tools, falling trees), per-building 3D mechanisms (mill sails, glowing ovens, saw blades, wheels, bees, banners), full 133-model `?explorer=1`, fog-of-war enemy hiding & frustum-cull fixes |
| **Spatial Foley, Nature & Music** | ✅ Complete | `AudioEcology`, `FoleySynth` (18 medieval SFX), `NatureAmbience` (biome-adaptive wind/water/waterfall + wildlife), `MedievalMusic` (D-Dorian harp & flute), `PauseModal` SFX/Ambience/Music sliders |
| **Roads, Economy, Geologist, Harbors & Replay** | ✅ Complete | `RoadNetwork` (+25% stone road speed in `UnitManager`) + `RoadRenderer`, 5 sculpted Blender nature `.glb`s live in forests & bridges, `EconomyDistribution` (priority-sorted `Logistics`) + `EconomyPanel`, relocatable Work-Area Flags, `GeologistSystem` (+50% mine bonus + signposts), coastal Harbors + `ShipRenderer` 3D Cargo Ships, Tower Garrisoning UI, `ReplayLog` export & `MainMenu` Watch Replay playback |

---

## 6. Asset Pipeline

All runtime assets live under `assets/` (served as Vite `publicDir`) and are cataloged in `src/app/AssetManifest.ts`:
- `assets/terrain/terrain_*.png` — 7 seamless biome textures + `terrain_detail_normal.png`.
- `assets/textures/terrain_apron.png`, `road_cobble.png`, `road_dirt.png` — 512×512 seamless road & radial-feathered building foundation textures (`scripts/blender/generate_road_textures.py`).
- `assets/textures/foliage/*.png` — 3 supersampled 512×512 RGBA alpha-cutout foliage textures.
- `assets/models/{romans,vikings,mayans,trojans,dark}/{buildings,units}/*.glb` — 106 stylized painterly Blender 4.0 binary glTF models (71 base buildings + 15 `_v2` architectural variations with packed ORM maps, underground foundation skirts & 379 authored sockets + 20 articulated units; `scripts/blender/build_blender_assets.py`, `scripts/blender/build_detailed_units.py`, `scripts/blender/generate_pbr_extras.py`).
- `assets/models/resources/*.glb` — 19 Settlers-IV 3D resource models with painterly PBR textures (`scripts/blender/build_resources.py`).
- `assets/models/nature/*.glb` — 11 sculpted painterly Blender 4.0 nature models (`scripts/blender/build_nature.py`).
- `assets/models/ships/*.glb` & `assets/models/props/*.glb` — 3 sculpted Blender 4.0 tall ships (`cargo_ship`, `warship`, `ferry_ship`) and 4 living-city props (`market_stall`, `barrel_cart`, `street_lantern`, `timber_fence`; `scripts/blender/build_ships_and_props.py`).
- `assets/nations/{romans,vikings,mayans,trojans,dark}/nation.json` — authoritative nation metadata validated against `BASE.md`.
- `assets/ui/` — splash art, logo, favicons, and PWA `manifest.json`.

Run `npm run validate:assets` to verify every referenced asset exists and passes GLB header + 512 KB budget checks.

---

## 7. Session Log (Recent)

| Session | Summary |
|---|---|
| P76 | **Deployment, Cleanup & Live Fixes (PRs #114–#115):** Fixed Caddy 2 `Dockerfile`, purged 440+ v1 files, added RMB ground-plane camera panning, fixed worker faction filtering & construction logistics. |
| P77 | **Blender 4.0 Art, Articulated Units, Rich Menus & Blocking (PRs #116–#120):** Rebuilt all 71 buildings & 20 articulated units in Blender 4.0 with painterly PBR textures, added 60 FPS joint animations, building footprint blocking, rich `SelectionPanel` menus, continuous output pickup, and cache-busting. |
| P78 | **Living Animations, 19 3D Resources & Full Asset Explorer (PR #121):** Fixed `ThinInstance` tree culling & fog-of-war enemy hiding; generated 19 Settlers-IV 3D resource `.glb` models; added Settlers-IV worker loops (window lights, opening doors, hand tools, falling trees, planted saplings) and per-building 3D mechanisms. |
| P79 | **Spatial Foley & Living Nature Audio (PR #122):** Implemented `AudioEcology`, `FoleySynth`, `NatureAmbience`, and `PauseModal` volume sliders. |
| P80 | **Roads, Sculpted Nature, Economy, Geologist, Harbors, Music & Replay (PRs #124–#126):** Implemented `RoadNetwork` (+25% stone road speed in `UnitManager`) + `RoadRenderer`, 5 sculpted Blender nature `.glb`s live in forests & bridges, `EconomyDistribution` (priority-sorted `Logistics`) + `EconomyPanel` + Work-Area Flags, `GeologistSystem`, coastal Harbors + `ShipRenderer` Cargo Ships, `MedievalMusic`, Tower Garrisoning UI, and `ReplayLog` export & `MainMenu` Watch Replay playback. |
| P81 | **Visual & UX Overhaul — Phases 1–6 (PR #127):** Restricted `MainMenu` to 4 human factions (Dark Tribe AI-only), split out standalone `MapEditorController` + `MapEditorApp` (`?editor=1` & menu button), calibrated 2.5–2.75× finer UV tiling across all 71 buildings, upgraded all 7 seamless 1024×1024 terrain biomes + `terrain_detail_normal.png`, overhauled `SplatTerrainRenderer` (dual-octave anti-tiling, height-weighted splat blending, normal relief, wet shorelines, 2× GPU subdivision), rebuilt Anno 1800-style trees/bushes with sculpted bark trunks, visible branches & RGBA alpha-cutout leaf/needle cards, and added building foundation aprons. |
| P82 | **Settlers IV Rules, i18n Core, Custom Maps & Scenarios (PRs #129–#131):** Synced Woodcutter planting/felling, 8-item output cap, Residence spawning, slow autonomous Pioneer border expansion, Geologist recruitment, EN/DE/FR/ES i18n core, playable custom maps, 5 scenarios, biome-painted minimap, Thief/Gardener specialists, and Asset Explorer Animated/Still toggle. |
| P83 | **Next Roadmap Priorities 1–6 (PR #132):** 100% EN/DE/FR/ES UI coverage (`gameNames.ts` + pure `store.ts`), dedicated sculpted Blender specialist `.glb`s (Geologist, Thief, Gardener), Settlement Overview & SVG Production Charts in `EconomyPanel`, Barracks Rally Point + `FormationMath` + Combat Strength badge, SwiftShader-safe `WeatherRenderer` + Day/Dusk Cycle toggle, and 4-mission Mini-Campaign (`CampaignMissions.ts`). |
| P84 | **Anno-Inspired Model, Texture & Terrain Pipeline Pass (PR #133):** Upgraded `SplatTerrainRenderer` with mid-slope grit/scree transitions, tri-planar cliff normal relief, sedimentary rock strata & theme-driven `gritTint`/`cliffTint`; added `-0.46m` underground retaining foundation skirts, packed glTF 2.0 ORM maps (AO/Roughness/Metallic), and 379 authored `socket_*` nodes across all 86 Blender building GLBs (`detailed-v7`); generated 15 `_v2` architectural building variations (`residence_v2`, `farm_v2`, `woodcutter_v2` × 5 nations) with deterministic placement; added `BuildingSockets.ts`, biome-tinted radial-feathered cobblestone/earth `terrain_apron.png`, and socket-aligned doors/windows/mechanisms/smoke/sparks. |
| P85 | **Widelands-Inspired Gameplay, Economy, AI & UX Pass (PR #134):** Added jump-to-location `AlertInbox` (with cooldown deduplication) + `AlertInboxPanel` HUD; per-resource `TargetQuantity` stock caps in `EconomyDistribution`, `Economy.tick()` auto-pause (`targetPaused`) & `EconomyPanel`; terrain-aware `AIPlacementScorer` (`findBestPlacement` + bottleneck-driven `pickNextAIBuilding`) in `EnemyAI`; `BuildCapabilities` (`NodeCaps` flat/mine/harbor spot scanner, work-area influence radii, unified `evaluateBuildingStatus`); and live 3D work-area/territory terrain rings, 1-draw-call `ThinInstance` Build-Help placement markers & floating stalled-building status beacons in `BuildingRenderer`. |
| P86 | **Grand Expansion (All 5 Tracks, PR #135):** Added SwiftShader `'low'`-tier terrain fast-path (`uLowQuality`) + full EN/DE/FR/ES i18n for AlertInbox & Target Caps; `DarkBlightSystem` (spreading Dark Land rendered live via `splatB.a`, Dark Shamans, MushroomFarm/DarkTemple AI, autonomous Gardener purification & build blocking); `MilitaryWarfare` & `NavalFleet` (Lv.1–3 soldier promotion, Squad Leaders +20% aura, faction War Machines 2.2× siege, bulk Donkey Carts, commissioned 3D Warships & Ferry Ships); 4-stage progressive medieval construction scaffolding, live 3D Ware-Flow arc overlay (`TopBar` toggle) & interactive `ProductionChains` Encyclopedia (`EconomyPanel` Tab 3); and 2-Player Online Multiplayer (`MultiplayerNetcode` FNV-1a lockstep + desync detection, zero-dep RFC 6455 `scripts/mp-relay.mjs`, and `MainMenu` 1v1/Co-op room-code lobby). |
| P87 | **Gameplay Balance, Sculpted Nature Overhaul & Asset Explorer Production Diorama (PRs #136–#137):** Fixed Fog-of-War hiding across trees/foliage/props/wildlife (`FogOfWarMaterialPlugin`), paused Woodcutter/field-worker execution (`WorkerActivity.ts`) & balanced settler logistics (Tier-1 construction priority, in-flight carrier deduplication, round-robin fairness); replaced plaid `terrain_grass.png` with seamless blade-painted meadow turf; rebuilt `mountain_boulder.glb` as sharp cool-gray alpine granite crags and sculpted 6 more Anno-1800 Blender nature GLBs (`desert_cactus`, `shore_reeds`, `fallen_log`, `mushroom_ring`, `ancient_ruin`, `wheat_patch`) while deleting all old low-poly nature primitives (`detailed-v8`); upgraded `?explorer=1` with full EN/DE/FR/ES `ExplorerTranslations` panel and live Settlers-IV `ProductionDemoRig` worker/tree-felling/resource-stacking diorama. |
| P88 | **Anno 1800 Optical Water Overhaul (PR #138):** Added pure `WaterMath.ts` (continuous sub-tile depth/shore/exposure grid + 4-wave Gerstner swell model + unit tests); upgraded `WaterRenderer.ts` to 140×140 subdivided 3D Gerstner ocean swells, crystal-clear Beer-Lambert see-through shallows, 3-octave scrolling wave normals, aquamarine subsurface wave-crest scattering, Schlick Fresnel sky/horizon reflections, crisp sun glints, organic coastal surf foam + whitecaps, and Fog-of-War shroud integration; added sunlit sandy beach transition & live underwater seabed caustics to `SplatTerrainRenderer.ts`. |
| P89 | **Anno 1800 5-Track Graphics Overhaul (PR #139):** Added `AtmosphereRenderer` (procedural PBR Sky IBL `RawCubeTexture` + Rayleigh/Mie sky dome + drifting cumulus clouds); upgraded `PostFxManager` (camera-following soft Poisson shadows, desktop `'high'`-tier `SSAO2RenderingPipeline`, warm Mediterranean `ColorCurves` & subtle vignette) + `SplatTerrainRenderer` (real 4-tap Poisson directional shadows + drifting cloud shadows) + `EnvironmentRenderer` tree/crag shadow casters; upgraded `RoadRenderer` to world-space tiled cobblestone/dirt shader with curb borders, organic shoulder feathering & FoW (`road_cobble.png`/`road_dirt.png`); sculpted 3 Blender 4.0 tall ships & 4 living-city props (`build_ships_and_props.py`, `detailed-v9`) with real Gerstner buoyancy + frothy V-wakes (`ShipRenderer`) and 4-draw-call `CityLifeRenderer` + `CityClutterMath` (stalls, carts, fences, dusk-glowing lanterns & circling harbor seagulls). |
| P90 | **Starting Settlers, TopBar Icons & Free Settlers, Storage Yard Controls, Missing-Input Workshop Fix & Full Context Menu i18n (PR #140):** Increased starting civilian settlers to 18 (14 Settlers + 4 Workers, base housing cap 28) and added `GameLoop.getFreeSettlerCount()`; added crisp inline SVG `ResourceIcon` & `SettlerIcon` across `TopBar` and `SelectionPanel`; added per-resource Storage Yard inventory overview & allow/block logistics filtering (`Economy.storageAllowed`, `Allow All` / `Block All`, persisted in save/load); overhauled `SelectionPanel` with HP bars, health badges, housing/garrison/castle cards, and 100% EN/DE/FR/ES translations across all building & unit context menus; fixed Sawmill/workshops advancing production or animating without required input materials. |
| P91 | **Settlers IV Gameplay & Mechanics Overhaul (All 4 Phases, PR #141):** Added single generic `Tool` consumption per workshop worker & specialist (`WorkerAI`, `SkirmishSetup`, `'no_tool'` badge); true physical stockpile consumption & automatic Castle/StorageYard crate dispatch (`Economy.dispatchStockpileForDemand`, `ConstructionManager`); flexible Mine Food (accepts Bread/Fish/Meat with +1 favorite-food ore bonus); safe `Economy.demolishBuilding()` (50% Planks & Stone refund crates, immediate worker/garrison release, last-Castle safeguard, 2-click UI confirm); Guard Tower & Fortress garrison territory requirement (`'no_garrison'` badge), auto-garrisoning, and enemy capture; authentic Barracks settler-conversion recruitment + rally point marching, Healer hut healing, and Player Castle/Tower defensive arrow fire; and Easy/Normal/Hard `EnemyAI` difficulty scaling with `MainMenu` selector & EN/DE/FR/ES translations. |
| P92 | **UX, Controls & Combat Feedback Polish (Track 1, PR #142):** Added pure `ControlGroupManager` (`Ctrl+1..9` assign, `1..9` recall, double-tap focus) + clickable Control Groups HUD bar and RTS hotkeys (`Space` alert jump, `E` economy, `R` road, `P` pause, `Tab` soldier cycle); upgraded `BuildPanel` with inline `ResourceIcon` & `SettlerIcon` cost chips, localized building tooltips, accurate Settler/Tool/Weapon gating, and 100% EN/DE/FR/ES translations; added Barracks **Set Rally Point** button + 3D flag; upgraded `Minimap` with drag-to-pan scrubbing & pulsing alert/combat pings; added floating 3D HP bars on damaged buildings (`BuildingRenderer`) and `spawnHealBurst` / `spawnCaptureBurst` effects (`EffectsRenderer`, `GameLoop.drainCombatVisualEvents`). |
| P93 | **Economy Depth, Campaign Objectives, Faction Magic & Expanded E2E (Tracks 2–4, PR #143):** Upgraded `GeologistSystem` with finite mountain ore veins (`remaining`/`maxAmount`), mine extraction & `0.25×` depletion trickle, `Mine Vein Depleted!` alerts, and a live Ore Vein Richness bar in `SelectionPanel`; added pure Bresenham `traceRoadLine` & `buildStoneRoadLine` in `RoadNetwork` for continuous stone road paving; added 4-mission live `evaluateCampaignMission` objective tracking (`CampaignMissions`) + collapsible Campaign HUD card in `App.tsx`; added faction-unique `MagicSystem` spell perks (Romans `+4 Wine`, Vikings `75` Lightning, Mayans `+10 Gold`, Trojans `+65 HP` heal); added `EndgamePacing.test.ts` and expanded Playwright E2E (`gameplay.spec.ts`) for Free Settlers, `Ctrl+1` control groups, and live German i18n switching. |
| P94 | **Save/Load Full State Parity & Post-Game Victory/Defeat Summary (PR #144):** Upgraded `SaveManager` to `SAVE_VERSION = 2` (v1 backward-compatible) with real `Unit` instantiation and full `SaveExtras` (`GeologistSystem` finite veins, `RoadNetwork` stone roads & footpaths, `DarkBlightSystem`, `ControlGroupManager`, `MagicSystem` mana, `EnemyAI` difficulty, `campaignMissionId`, `theme`, and `MatchStatsTracker`), restoring full match metadata on **Continue Saved Game** (`main.ts`) and in-session `GameController.loadSlot`; added pure `MatchStatsTracker` (`MatchStats.ts`) with cumulative KPIs & 40-point decimated timeline; built localized EN/DE/FR/ES `OutcomeModal.tsx` with faction-aware victory banners, 8 KPI cards, multi-series SVG progression chart, and **Next Campaign Mission** progression button; expanded `SaveManager.test.ts` and added `MatchStats.test.ts` (60 suites / 724 tests). |
| P95 | **Military Depth & Siege Polish (PR #145):** Added Patrol (`T`), Attack-Move (`F`), and Stop (`X`) tactical orders to `Unit` / `UnitManager` (persisted in `SaveManager` v2) with `SelectionPanel` buttons and EN/DE/FR/ES translations; upgraded `CombatAI`, `EffectsRenderer` (`spawnSiegeBoulder` + `spawnSiegeImpact`), and `FoleySynth` (`siege_hit`) for high-arc War Machine siege projectiles and fiery impact bursts; wired `EnemyAI.consumeRaidEvents()` into `GameLoop` (`AlertInbox` warfare alert + `'raid_warning'` event) and `FoleySynth` (`war_horn`) for map-wide enemy raid early warnings; added `MilitaryTactics.test.ts` (61 suites / 729 tests). |
| P96 | **Trade, Market & Harbor Logistics UI (PR #146):** Added pure arbitrage-safe `MarketExchange.ts` Gold buy/sell exchange (`13` Settlers IV commodities requiring a completed Marketplace or Landing Dock); added configurable `preferredExport` resource selection & JSON persistence on `TradeRouteManager` and `MaritimeTradeManager`; added `Marketplace` to `BuildPanel`'s `basic` tab; added **Tab 4: Trade & Harbors** to `EconomyPanel.tsx` (live hub status, Gold exchange table, Caravan/Cargo Ship export selectors, active mission progress bars) + **Market & Trade** quick-open button in `SelectionPanel.tsx` with 100% EN/DE/FR/ES translations; added `MarketExchange.test.ts` (62 suites / 733 tests). |
| P97 | **Settler Resource Transport & Free-Settler Logistics Overhaul (PR #147):** Fixed 5 transport bugs blocking Wood → Sawmill → StorageYard flow: reordered `LogisticsManager.matchDemand()` so Production Workshops (Tier 2) take priority over StorageYards (Tier 3); removed the Sawmill staffing/demand deadlock in `WorkerAI.findBuildingNeedingSettler()` and `Economy.tick()`; aligned carrier pickup/delivery reach (`2.3`/`2.95`/`3.4`) with `Pathfinder`'s `r=2` building-footprint snapping; added unreachable-path rollback, drop-on-destroyed-building, and nearest-idle-carrier dispatch in `WorkerAI.logisticsTick()`; raised `StorageYard` hauling concurrency to `4`; expanded `BalancedLogistics.test.ts` & updated `LogisticsStacking.test.ts` (62 suites / 737 tests). |
| P98 | **Faction Decorations (Zierobjekte) & Touch/Tablet Controls (PR #148):** Added pure `Decorations.ts` (`DecorationManager`, 3 localized Settlers IV *Zierobjekte* tiers per faction boosting `Economy.combatStrength` by `+1/+2/+3`, persisted in `SaveManager` v2); built 3D procedural PBR `DecorationRenderer.ts` with faction silhouettes (Obelisks, Triumphal Arches, Viking Ship Prows, Mayan Sun Wheels, Trojan Horses) and shadow casting; added **🏛️ Decor** tab to `BuildPanel.tsx` with EN/DE/FR/ES i18n; added pure `computePinchZoomRadius` & `computeTwoFingerDelta` in `CameraMath.ts`, multi-touch pinch-zoom & two-finger/single-finger pan in `CameraController.ts`, and touch-friendly CSS (`touch-action: none`, coarse-pointer tap targets); added `Decorations.test.ts` & expanded `CameraMath.test.ts` (63 suites / 740 tests). |
| P99 | **Settlers IV Diplomacy & Tribute System (PR #149):** Added pure `Diplomacy.ts` (`DiplomacyManager` with War/Ceasefire/Peace/Allied stances, `0..100` Trust score, 5 tribute gifts, 60s Ceasefire truce, Shared Vision & `+2 Gold / 15s` allied dividends, persisted in `SaveManager` v2); gated `CombatAI`, `EnemyAI` raids/defense/tower fire, and `GameLoop` player towers on `diplomacy.isHostile()` and wired Shared Vision into both `updateVisibility()` and `updateVisibilityCulled()`; built localized EN/DE/FR/ES `DiplomacyPanel.tsx` + `TopBar` Diplomacy button; added `Diplomacy.test.ts` (64 suites / 743 tests). |
| P100 | **Skirmish Victory Conditions & Deterministic Map Seeds (PR #150):** Added pure `VictoryConditions.ts` supporting 4 skirmish victory modes (`domination`, `economic` = 100 Gold, `monument` = 5 Zierobjekte, `diplomatic` = Allied stance) and deterministic `mulberry32` seeded map variations (`applySeededMapVariation` with SW/NE spawn-zone protection); wired Victory Mode selector & Map Seed input + randomizer (`🎲`) into `MainMenu.tsx`, live top-right Victory Goal HUD card into `App.tsx`, and `victoryMode`/`mapSeed` persistence into `SaveManager` v2 & `GameController`; added 100% EN/DE/FR/ES translations and `VictoryConditions.test.ts` (65 suites / 749 tests). |
| P101 | **Fix Stonecutter & Field-Gatherer Carrier Pickup (PR #151):** Fixed fractional `doorY` (`building.y + 1.25`) causing `Map.get()` 2D array lookups to return `undefined` during carrier pathfinding: added `resolveDoorwayDropTile()` in `WorkerActivity.ts` (searches passable integer doorway tiles across `r=1..2` to clear 3×3 footprints & adjacent Mountains, and synced `outputPileFull` radius to `2.5`), normalized `start`/`goal` with `Math.floor()` in `Pathfinder.findPathForUnit()`, and floored item/building goals in `WorkerAI.logisticsTick()`; added 2 regression tests in `BalancedLogistics.test.ts` (65 suites / 751 tests). |
| P102 | **Settlers IV Settler Census, Specialist Reassignment & Construction Priority (PR #152):** Added pure `SettlerCensus.ts` (`computeSettlerCensus` workforce/specialist/military breakdown + `convertSpecialistToSettler` to dismiss Pioneers/Geologists/Thieves/Gardeners back into Free Carriers); added `highPriority` flag + `toggleSitePriority()` to `ConstructionManager` (processes High-Priority sites first & registers priority `8` demands) and sorted Tier 1 construction demands by priority in `LogisticsManager.matchDemand()`; added **Tab 5: 👷 Settlers** (workforce grid, zero-carrier warning banner, specialist convert/select buttons, military summary & Select All Military) to `EconomyPanel.tsx` and **⭐ High Priority** toggle to `SelectionPanel.tsx` with 100% EN/DE/FR/ES translations; added `SettlerCensus.test.ts` (66 suites / 754 tests). |
| P103 | **Building Repair, Barracks Training Queue, Periodic Auto-Save & Home-Key Castle Jump (PR #153):** Added pure `BuildingRepair.ts` (proportional Planks/Stone repair cost capped at 50% base cost, minimum 1 Plank, instant HP restoration with `+HP` heal burst VFX); added pure `TrainingQueue.ts` (`TrainingQueueManager`, max 10 queued Swordsmen/Bowmen/Squad Leaders, auto-recruiting as Weapons & Settlers arrive, persisted in `SaveManager` v2); added 3-minute periodic Quick-Save (`Auto-Save: ON/OFF` toggle in `PauseModal.tsx`) and `Home` key camera jump to Castle; added **🔧 Repair** button & Barracks Training Queue UI to `SelectionPanel.tsx` with 100% EN/DE/FR/ES translations; added `BuildingRepairAndQueue.test.ts` (67 suites / 757 tests). |
| P104 | **Keyboard Shortcuts Modal (`?`/`H`), Barracks Quick-Cycle (`B`) & Overview Batch Controls (PR #154):** Built localized EN/DE/FR/ES `ShortcutsModal.tsx` (Camera, Settlement & Military hotkeys) toggled via `?`/`H` or `TopBar` `?` button (`Escape` closes); added `B` key Barracks quick-cycle (`InputController.selectBuilding` + camera jump); added pure `OverviewFilter.ts` (`filterBuildingOverview`, `countBuildingIssues`) and upgraded `EconomyPanel.tsx` Overview tab with status filter pills (`All`, `⚠️ Issues`, `Working`, `Paused`), inline `⏸`/`▶` per-building toggles, and batch `⏸ Pause All` / `▶ Resume All` workshop controls (`setAllWorkshopsPaused`); added `OverviewFilter.test.ts` (68 suites / 759 tests). |
| P105 | **Achievements & Trophy Room + Expanded Playwright E2E (PR #155):** Added pure `Achievements.ts` (10 curated *Settlers IV* milestones with EN/DE/FR/ES titles & descriptions, deterministic `evaluateAchievements()`, and `localStorage` persistence); wired live achievement unlocks (every 30 ticks & on victory) with chime & toast in `GameController.ts`; added collapsible **🏆 Achievements (`n/10`)** 2-column Trophy Room drawer in `MainMenu.tsx`; added `Achievements.test.ts` (69 suites / 761 tests) and expanded `tests/ui/gameplay.spec.ts` to verify Victory Mode, Map Seed, Achievements, Shortcuts Modal, Diplomacy, and Economy Settlers/Overview filters. |
| P106 | **Tactical Minimap Overhaul (Expand Mode, Mineral Veins & Layer Toggles):** Added pure `MinimapLayers.ts` (`buildMinimapVeinMarkers`, `getVeinMarkerColor`) to map active Geologist-discovered mineral veins (`Gold`/`IronOre`/`Coal`/`Sulfur`, excluding depleted veins) to diamond markers; upgraded `Minimap.tsx` with a compact toolbar for **🏰 Jump to Castle** (`focusCastle`), **🏛️ Buildings**, **⚔️ Units**, **⛏️ Mineral Veins**, **🗺️ 3D Territory Borders**, and **⤢/⤡ Expand (`160px` ↔ `240px`)** with 100% EN/DE/FR/ES tooltips; added `MinimapLayers.test.ts` (70 suites / 763 tests). |
