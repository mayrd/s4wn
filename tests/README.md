# S4WN Test Suite

S4WN uses a two-layer verification strategy: fast pure-logic **Jest** unit tests and browser-level **Playwright** E2E tests.

## Commands

```bash
npm run check           # Fast gate: TypeScript strict check + asset/GLB validation + Jest unit tests
npm run check:full      # Full gate: check + Vite build + Playwright E2E
npm test                # Run Jest unit tests (src/**/__tests__/*.test.ts)
npm run validate:assets # Verify every referenced asset exists & passes GLB header + 512 KB budget
npm run test:ui         # Run Playwright E2E gameplay tests (tests/ui/gameplay.spec.ts)
./tests/run_tests.sh    # Full local shell pipeline (check + build + preview + Playwright E2E)
```

## Test Layers

1. **Unit Tests (`src/**/__tests__/`)** — Test deterministic simulation modules (`Economy`, `GameLoop`, `Pathfinder`, `WorkerAI`, `CombatAI`, `EnemyAI`, `TerritoryManager`, `MagicSystem`, `ScenicFeatures`, `WildlifeSim`, `MapEditorBrush`, `VisualThemes`, `GraphicsQuality`, `SaveManager`, `NationBASECompleteness`, `SoundManager`, etc.) without requiring WebGL.
2. **Static Asset Validation (`scripts/validate_assets.mjs`)** — Scans `src/app/AssetManifest.ts`, `src/ui/styles.css`, and `index.html`, verifying every referenced asset exists under `assets/` and every `.glb` has a valid binary `glTF` header within the 512 KB budget.
3. **E2E Browser Tests (`tests/ui/gameplay.spec.ts`)** — Launches Chromium against the built `dist/` bundle via `vite preview` and verifies main menu, nation selection, 3D WebGL canvas rendering, HUD controls, and gameplay interactions with zero console/page errors.
