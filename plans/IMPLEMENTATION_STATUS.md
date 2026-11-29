# S4WN v2 — Implementation Status & Next Steps

All core *Settlers IV Web-Native* v2 milestones, AAA visual pipeline, Blender 4.0 stylized painterly 3D art (buildings, articulated units, 19 resources), living worker & building animations, spatial Foley + nature audio, Custom Map Editor, and production Docker deployment are complete.

## Completed Systems

| Area | Status | Key Modules |
|---|---|---|
| **Core Simulation & Economy** | ✅ Complete | `GameLoop`, `Economy`, `Logistics` (continuous pickup + Castle fallback), `ConstructionManager`, `Pathfinder` (building footprint blocking), `Map`, `SkirmishSetup` |
| **Units, Combat & AI** | ✅ Complete | `Unit`, `UnitManager`, `WorkerAI`, `WorkerActivity` (Settlers IV indoor/outdoor worker loops), `CombatAI`, `EnemyAI`, `TerritoryManager` (`claimTerritoryAt`), `BorderPost` |
| **5 Playable Factions & 3D Art** | ✅ Complete | Romans, Vikings, Mayans, Trojans, Dark Tribe — 91 faction `.glb` models + 19 Settlers-IV 3D resource `.glb` models (`scripts/blender/`, `AssetManifest`, `assets/nations/*/nation.json`) |
| **Living 3D World & Animations** | ✅ Complete | `SplatTerrainRenderer` (tri-planar cliffs), `WaterRenderer` (shoreline foam), `EnvironmentRenderer` (RGBA cutout wind foliage), `ScenicPropsRenderer` (bridges, waterfalls, wheat), `WildlifeSim`, `BuildingAnimations` (windmill sails, sawmill blade, glowing furnaces, mine/water wheels, bees, banners, shrines), `BuildingRenderer` (window lights & swinging doors), `UnitRenderer` (articulated joint animations, hand tools, carried 3D resources), `EffectsRenderer` (falling 3D trees, planted saplings, forge sparks, wood/stone chips) |
| **AAA Visual Pipeline (Phases A–D)** | ✅ Complete | `GraphicsQuality`, `PostFxManager` (ACES/Bloom/FXAA/Cascaded Shadows), 5 Hero Castles, 20 upgraded faction landmarks, CI GLB header + 512 KB budget gate, cache-busted asset versioning (`detailed-v3`) |
| **Spatial Audio & Nature Soundscape** | ✅ Complete | `AudioEcology` (camera distance falloff, stereo pan, biome weights, throttling), `FoleySynth` (18 procedural medieval Foley sounds), `NatureAmbience` (biome-adaptive wind/water/waterfall beds + stereo wildlife calls), `SoundManager` sub-buses + `PauseModal` sliders |
| **Themes, Magic & Tutorial** | ✅ Complete | `VisualThemes` (4 live themes), `MagicSystem` (4 Divine Spells + Healer aura), `TutorialSteps` + `TutorialBanner` (7-step Roman tutorial) |
| **Custom Map Editor & Asset Explorer** | ✅ Complete | `MapEditorBrush`, `EditorPanel`, live terrain/forest `rebuild()`, `.json` map export; standalone `?explorer=1` inspecting all 133 3D models (factions, resources, nature & props) |
| **Persistence, Rich HUD & Deployment** | ✅ Complete | `SaveManager` (3 slots + JSON), Preact HUD (`SelectionPanel` with construction checklist, `Input -> Output` pipeline, settler cargo/destination, Pioneer expand button), multi-stage `Dockerfile` (`node:22-alpine` → `caddy:2-alpine`), `docker-compose.yml`, `web/Caddyfile`, multi-arch GHCR CI |

---

## Next Steps (Prioritized Roadmap)

### 1. Organic Dirt Footpaths & Road Network *(Next Up)*
- **Dynamic worn trails:** Track settler foot traffic per tile and blend warm dirt footpaths directly into `SplatTerrainRenderer` between busy buildings (Castle ↔ Woodcutter ↔ Sawmill ↔ Storage Yard).
- **Build-able Stone Roads (`RoadLayer`):** Allow players to lay cobbled roads granting a `+25%` carrier movement speed bonus and clean visual curbs.

### 2. High-Detail Blender Nature Models (Trees, Boulders, Bushes & Bridges)
- Upgrade the procedural `EnvironmentRenderer` and `ScenicPropsRenderer` geometry (pines, oaks, bushes, boulders, stone bridges) to sculpted, painterly-textured Blender 4.0 `.glb` meshes while preserving `ThinInstance` single-draw-call batching and `?explorer=1` inspection.

### 3. Settlers IV Economy Controls & Work-Area Flags
- **Goods Distribution & Priority Panel:** Classic S4 distribution sliders (e.g., Coal split between Iron Smelter vs. Weaponsmith; Grain split between Mill vs. Ranches) + global Stockpile & Production Rate overview.
- **Relocatable Work-Area Flags:** Click a Woodcutter, Forester, Stonecutter, or Fisherman to reposition their gathering/planting radius directly on the map.

### 4. Geologist Specialist & Mountain Mineral Veins
- Add the **Geologist** specialist who walks onto mountain tiles, taps the rock with a hammer, and plants visible Coal/Iron/Gold/Sulfur resource signposts.
- Tie Mine production efficiency to discovered veins beneath the mine.

### 5. Maritime Trade, Shipyards & Coastal Harbors
- Wire `MaritimeTradeManager` into interactive coastal `Shipyard` and `LandingDock` placement, animated 3D Cargo Ships sailing along shorelines, and harbor trade-route controls.

### 6. Procedural Medieval Music & Combat Polish
- Add a gentle procedural medieval acoustic/harp/flute music stem (with its own volume slider in `PauseModal`).
- Add unit formation stances, defensive tower garrisoning UI, and combat rank badges.

### 7. Deterministic Replay & Multiplayer Foundation
- Deterministic tick command log for match replays and optional WebSocket multiplayer synchronization.