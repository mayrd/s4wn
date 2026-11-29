# Visual & UX Overhaul Plan (Phases 1–6)

This plan tracks the next major leap in S4WN's visual fidelity and UX cleanliness:
1. Cleanly separating playable human factions from the AI-only Dark Tribe and splitting the Map Editor out of live gameplay.
2. Replacing oversized building stone/plank UV scales with fine-grained, realistic masonry, timber, and shingle textures.
3. Giving the terrain a complete painterly upgrade across all 7 biomes with dual-octave anti-tiling, height-weighted splat blending, normal-mapped micro-relief, wet shorelines, and smooth 2× mesh subdivision on desktop GPUs.
4. Upgrading forests and bushes to **Anno 1800-style** sculpted bark trunks, visible forking branches, and crisp RGBA alpha-cutout leaf/needle branch cards.

---

## Phase 1 — UX Separation: Human Factions & Standalone Map Editor
- **Playable Human Factions Only in `MainMenu.tsx`:**
  - Keep **Romans, Vikings, Mayans, and Trojans** selectable by the human player (matching *Settlers IV*).
  - Keep **Dark Tribe** as an AI-only enemy faction (retaining all Dark Tribe `.glb` assets, `nation.json`, and `?explorer=1` entries).
- **Standalone Map Editor (`MapEditorController` + `MapEditorApp`):**
  - Remove the in-match `🗺️ Map` editor button & `EditorPanel` overlay from running matches (`TopBar.tsx`, `GameController.ts`, `App.tsx`).
  - Add a dedicated **"🗺️ Map Editor"** button on `MainMenu.tsx` (and `?editor=1` route) launching a decoupled 3D map authoring canvas with **no simulation loop, no AI, no fog of war, and no gameplay HUD**.
  - Support map size, visual theme, biome/elevation brushes, JSON export/import, and Back to Menu.

## Phase 2 — Fine-Grained Building & Resource Textures
- **Material-Calibrated UV Tiling (`scripts/blender/build_blender_assets.py`):**
  - Replace uniform `uv_scale = 0.55` with per-material scales:
    - Stone masonry / marble / basalt / Mayan stone: `1.45`
    - Wood planks / doors: `1.50`
    - Terracotta / slate / thatch roofs: `1.35`
    - Half-timber plaster walls: `0.95`
- **Higher-Density Seamless PBR Materials (`scripts/blender/textures/`):**
  - Regenerate finer seamless albedo + Sobel normal maps with ~2.5× denser stone courses, slender timber planks with nail seams, tighter overlapping shingles, and subtle weathering.
  - Rebuild all 91 faction `.glb` models, bump `ASSET_VERSION`, and pass `npm run validate:assets` (<= 512 KB budget).

## Phase 3 — Complete Painterly Terrain Texture Suite (All 7 Biomes + Detail Normal)
- Generate cohesive, fine-grained seamless **1024×1024** painterly textures for all 7 biomes under `assets/terrain/`:
  - `terrain_grass.png`, `terrain_forest.png`, `terrain_mountain.png`, `terrain_desert.png`, `terrain_snow.png`, `terrain_swamp.png`, `terrain_water.png`.
- Generate a seamless **terrain micro-normal map** (`assets/terrain/terrain_detail_normal.png`) for crisp close-up surface relief.

## Phase 4 — Terrain Shader Overhaul (`src/rendering/SplatTerrainRenderer.ts`)
- **Dual-octave anti-tiling UV blending** (fine close-up UV + rotated macro UV) to eliminate repeating patterns at all zoom levels.
- **Height-weighted biome splat transitions** so rock pokes through grass at foothills, forest needles feather into meadows, and sand meets grass organically.
- **Replace blocky `floor(g)` pixel noise** with smooth tangent-space micro-normal relief, **wet shoreline darkening**, **valley AO**, and **sunlit ridge highlights** (SwiftShader-safe).

## Phase 5 — Anno 1800-Style Detailed Trees & Bushes (`scripts/blender/build_nature.py`)
- **Sculpted Bark Trunks, Flared Roots & Visible Forking Branches:**
  - `oak_tree.glb`: Buttress roots, gnarled bark trunk splitting into 4–5 crooked primary limbs and 12–16 secondary branches visible through the canopy.
  - `pine_tree.glb`: Tapered conifer trunk with exposed lower branch stubs and tiered radiating horizontal/drooping woody boughs.
  - `meadow_bush.glb`: Visible twisted woody stems beneath layered leaf sprays + berry/blossom accents.
- **High-Detail Alpha-Cutout Leaf & Needle Branch Cards:**
  - 3 crisp **512×512 RGBA** textures (`leaf_oak_cluster.png`, `leaf_pine_bough.png`, `leaf_bush_spray.png`) with serrated leaves, pine needle sprays, twigs, and true alpha gaps.
  - 35–65 curved, organically oriented foliage cards per tree with radial canopy AO and `MASK` alpha cutoff (`doubleSided`), rendered in 2 `ThinInstance` draw calls per species on desktop GPUs (fast procedural fallback on SwiftShader CI).

## Phase 6 — Terrain Mesh Smoothness & Building Ground Integration
- **2× smooth subdivided terrain mesh** on desktop GPUs (`'medium'` / `'high'`) for smooth riverbanks, hills, and cliffs (1× on SwiftShader `'low'` tier).
- **Feathered dirt/cobble foundation skirts** under completed buildings in `BuildingRenderer.ts` so structures sit naturally in the landscape.
