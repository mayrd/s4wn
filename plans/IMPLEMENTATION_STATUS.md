# S4WN v2 — Implementation Status

All core *Settlers IV Web-Native* v2 milestones, AAA visual upgrades (Phases A–D), Custom Map Editor, and production Docker deployment setup are complete.

## Completed Systems

| Area | Status | Key Modules |
|---|---|---|
| **Core Simulation & Economy** | ✅ Complete | `GameLoop`, `Economy`, `Logistics`, `ConstructionManager`, `Pathfinder`, `Map`, `SkirmishSetup` |
| **Units, Combat & AI** | ✅ Complete | `Unit`, `UnitManager`, `WorkerAI`, `CombatAI`, `EnemyAI`, `TerritoryManager`, `BorderPost` |
| **5 Playable Factions** | ✅ Complete | Romans, Vikings, Mayans, Trojans, Dark Tribe (`AssetManifest`, 91 `.glb` models, `assets/nations/*/nation.json`) |
| **Living 3D World** | ✅ Complete | `SplatTerrainRenderer` (tri-planar cliffs), `WaterRenderer` (shoreline foam), `EnvironmentRenderer` (RGBA cutout wind foliage), `ScenicPropsRenderer` (bridges, waterfalls, wheat), `WildlifeSim` + `WildlifeRenderer` |
| **AAA Visual Pipeline (Phases A–D)** | ✅ Complete | `GraphicsQuality`, `PostFxManager` (ACES/Bloom/FXAA/Cascaded Shadows), 5 Hero Castles, 20 upgraded faction landmarks, `GlbAssetCache` + `UnitRenderer` `AnimationGroup` playback, CI GLB budget gate |
| **Themes, Magic & Tutorial** | ✅ Complete | `VisualThemes` (4 live themes), `MagicSystem` (4 Divine Spells + Healer aura), `TutorialSteps` + `TutorialBanner` (7-step Roman tutorial) |
| **Custom Map Editor** | ✅ Complete | `MapEditorBrush`, `EditorPanel`, live terrain/forest `rebuild()`, `.json` map export |
| **Persistence, Audio & UI** | ✅ Complete | `SaveManager` (3 slots + JSON), `SoundManager` (Web Audio), Preact HUD (`MainMenu`, `TopBar`, `BuildPanel`, `SelectionPanel`, `Minimap`, `PauseModal`, `DebugOverlay`), standalone `?explorer=1` |
| **Production Deployment** | ✅ Complete | Multi-stage `Dockerfile` (`node:22-alpine` → `caddy:2-alpine`), `docker-compose.yml`, `web/Caddyfile` (`/healthz`, caching), `.dockerignore`, multi-arch GHCR CI |

## Upcoming Roadmap

1. **Maritime Trade & Harbors** — Wire `MaritimeTradeManager` into interactive coastal Shipyard, Landing Dock, and Cargo Ship gameplay & rendering.
2. **External CC0 / Blender Sculpted GLBs** — Drop-in replacement of procedural `.glb` meshes with sculpted/rigged glTF 2.0 assets (automatically animated by `UnitRenderer` and validated by `scripts/validate_assets.mjs`).
3. **Multiplayer & Replay Serialization** — Deterministic tick command log for replays and optional WebSocket multiplayer sync.