# S4WN v2 — Implementation Status

All core *Settlers IV Web-Native* v2 milestones, Visual & UX Overhaul (Phases 1–6), Settlers IV gameplay rules, multilingual EN/DE/FR/ES UI, playable custom maps, curated scenarios, biome minimap, and Asset Explorer animation preview are complete and live on `main`.

## Completed Systems

| Area | Status | Key Modules |
|---|---|---|
| **Core Simulation & Settlers IV Rules** | ✅ Complete | `GameLoop` (Residence settler spawning, autonomous slow Pioneer border expansion, Geologist mountain surveying, Thief & Gardener specialists), `Economy` (8-item `BUILDING_OUTPUT_LIMIT`, non-sink Castle), `EconomyDistribution` (priority-sorted `Logistics`), `ConstructionManager`, `Pathfinder` (building footprint blocking), `SkirmishSetup` |
| **Roads, Geologist & Harbors** | ✅ Complete | `RoadNetwork` (+25% stone road / +10% footpath speed in `UnitManager`) + `RoadRenderer`, `GeologistSystem` (+50% mine vein bonus) + 3D mineral signposts, `MaritimeTradeManager` + `ShipRenderer` (3D Cargo Ships) |
| **Units, Combat & AI** | ✅ Complete | `Unit`, `UnitManager` (garrison defense + road speed), `WorkerAI`, `WorkerActivity` (combined Woodcutter felling + planting, indoor/outdoor worker loops, 3D work-area flags), `CombatAI`, `EnemyAI`, `TerritoryManager`, veteran rank badges |
| **4 Human Factions + Dark Tribe AI & 3D Art** | ✅ Complete | 106 faction `.glb` models (71 base buildings + 15 `_v2` architectural variations with packed ORM PBR maps, `-0.46m` sunken foundation skirts & 379 authored sockets + 20 articulated units) + 19 3D resource `.glb` models + 5 Anno-1800 sculpted nature `.glb` models (`scripts/blender/`, `AssetManifest` `detailed-v7`, `BASE.md`) |
| **Living 3D World & Terrain Overhaul** | ✅ Complete | `SplatTerrainRenderer` (7 seamless 1024×1024 biome textures + `terrain_detail_normal.png`, dual-octave anti-tiling, height-weighted splat blending, mid-slope grit/scree transitions, tri-planar cliff normals & strata, theme-driven grit/cliff tints, wet shorelines, 2× GPU subdivision), `WaterRenderer` (shoreline foam), `EnvironmentRenderer` (Anno-1800 `ThinInstance` forests with canopy breeze sway), `ScenicPropsRenderer`, `BuildingSockets`, `BuildingAnimations`, `BuildingRenderer` (socket-aligned window lights, swinging doors, biome-tinted feathered cobblestone aprons), `UnitRenderer`, `EffectsRenderer` (socket-aligned smoke/sparks/sawdust) |
| **Spatial Audio, Nature & Music** | ✅ Complete | `AudioEcology`, `FoleySynth` (18 procedural medieval SFX), `NatureAmbience`, `MedievalMusic`, `SoundManager` sub-buses + `PauseModal` sliders |
| **Multilingual UI, Scenarios & Custom Maps** | ✅ Complete | `src/i18n/` (EN/DE/FR/ES with browser auto-detection & Settings language switcher), `ScenarioPresets` (5 curated scenarios + custom map JSON loader), standalone `MapEditorController` + `MapEditorApp` (`?editor=1` + **▶ Play Map**), biome-painted `Minimap` |
| **Replay, Explorer & Deployment** | ✅ Complete | `ReplayLog` (JSON export & `MainMenu` Watch Replay playback), standalone `?explorer=1` inspecting all **138 3D models** with **Animated (Production) / Still Pose** toggle, 3-slot `SaveManager`, multi-stage Caddy 2 Docker + multi-arch GHCR CI |

## Upcoming Roadmap
See [NEXT_ROADMAP_PLAN.md](NEXT_ROADMAP_PLAN.md) for the prioritized next 6 milestones (100% i18n sweep, dedicated specialist 3D models, Settlement Overview & Production Charts, Rally Points/Formations/Attack-Move, Dynamic Weather/Day-Dusk, and 4-Mission Mini-Campaign).