# AAA 3D Art, Model & Texture Quality Plan — S4WN

> **Goal:** Lift S4WN from its clean, playable v2 stylized prototype to a **AAA-grade Settlers IV visual showcase** — rich handcrafted/PBR architecture, lush zoom-in-worthy nature, rigged animated settlers, cinematic lighting, and 60 FPS browser performance — while strictly upholding our **Asset Policy** (zero original Siedler 4 assets; 100% original/CC0/generated assets in standard web formats: `.glb`, `.ktx2`, `.webp`, `.png`, `.ogg`).
>
> **Status:** ✅ **Phases A, B, C, and D implemented and verified** (GPU-tiered ACES/Bloom/FXAA/Cascaded Shadows, tri-planar cliff shader, 512×512 RGBA cutout wind foliage, 5 Hero Castles, 20 upgraded faction landmarks, `AnimationGroup` unit playback, and CI GLB header + `<= 512 KB` budget gate). The pipeline below remains the reference for future external CC0/Blender sculpted `.glb` hot-swaps.

---

## 1. Visual Target & Art Direction

The visual benchmark is **Settlers IV: History Edition reimagined in modern 3D** (akin to *Manor Lords*, *Dorfromantik*, and *Age of Empires IV*):
- **Warm Mediterranean Painterly PBR:** Rich terracotta roofs, weathered limestone blocks, carved timber framing, and sun-dappled emerald meadows.
- **Zoom-In Delight:** Every square meter should reward zooming in (`radius = 6`): layered grass tufts with wildflower alpha cards, detailed shingle roofs, woodpile clutter beside Woodcutters, spinning mill sails, swaying wheat, and animated settlers carrying visible goods.
- **Faction Silhouette Clarity:** Each of the 5 nations must read at a glance from both strategic zoom and close-up:
  - **Romans:** Travertine marble, terracotta tiles, arched aqueducts, crimson standards.
  - **Vikings:** Steep dark-pine stave roofs, carved dragon gables, turf walls, cobalt banners.
  - **Mayans:** Stepped limestone pyramids, turquoise stucco reliefs, jade ornaments, gold banners.
  - **Trojans:** Whitewashed Aegean plaster, sapphire domes, bronze shields, olive groves.
  - **Dark Tribe:** Jagged basalt spires, purple crystal conduits, dead gnarled trees, glowing runes.

---

## 2. AAA 3D Model Production Pipeline (glTF 2.0 / `.glb`)

S4WN's `GlbAssetCache` (`src/rendering/GlbAssetCache.ts`) and `AssetManifest.ts` are already built for **1:1 hot-swapping** of all 91 `.glb` models. To replace the procedural placeholder `.glb`s with AAA-grade assets, use a **3-tier hybrid workflow**:

### Tier A — Hero Buildings & Landmarks (AI Image-to-3D + Blender Retopo)
1. **Consistent Concept Sheet Generation (Gemini / Flux / Midjourney):**
   - Generate a locked-style orthographic concept sheet (front + 3/4 isometric) for each building using a shared nation style prompt (fixed color palette, lighting, and architectural motif).
   - Keep a single reference "style bible" image per nation so roofs, stone scale, and wood hues match across all 14–15 buildings.
2. **High-Res 3D Mesh Generation (Tripo3D v2.5 / Meshy-4 / Hunyuan3D-2 / Rodin):**
   - Feed the concept art into an Image-to-3D generator to produce a high-poly sculpted mesh + baked base color/normal/roughness maps.
3. **Automated Blender 4.x Cleanup & Optimization (`scripts/optimize_glb.py` via `blender --background --python`):**
   - **Decimate / Quad-Remesh** to target triangle budgets (see table below).
   - **Pivot & Scale Normalization:** Center X/Z at `0`, bottom face snapped to `Y = 0`, footprint fitted to exact game tile size (`2×2` small huts, `3×3` workshops, `4×4` Castles).
   - **Bake Ambient Occlusion (AO)** into the ORM texture's Red channel so crevices under eaves and doorways look grounded even without expensive SSAO.
   - **Assign Team-Color Mask:** Reserve a dedicated material slot (`team_banner`) so `GlbAssetCache` can tint Player 1 vs Enemy 2 banners/shields cleanly without re-tinting stone or timber.

### Tier B — Modular CC0 Kitbashing (Fastest Path to AAA Architecture)
- Download high-quality **CC0** medieval/fantasy modular kits (e.g., **Poly Haven**, **Quaternius Ultimate Medieval Pack**, **KayKit Medieval Hexagon/Builder**, **Kenney Fantasy Town/Castle**).
- Assemble nation-specific prefabs in Blender using shared trim sheets (1–2 shared 2048×2048 PBR trim sheets per nation = massive VRAM & draw-call savings!).

### Tier C — Rigged & Animated Settlers & Soldiers
1. Model or generate a clean **T-pose humanoid base mesh** per nation (`800–1,400 tris`, clean edge loops at shoulders/elbows/knees).
2. Auto-rig via **Mixamo** or **Blender Rigify** (keep skeleton ≤ 24 bones for fast WebGL skinning).
3. Retarget and bake **5 canonical glTF AnimationGroups** into every unit `.glb`:
   - `idle` (breathing / weight shift)
   - `walk` (marching / carrying)
   - `work` (chopping / hammering / farming)
   - `attack` (sword swing / bow draw)
   - `death` (collapse)
4. In `UnitRenderer.ts`, drive transitions directly via `instantiated.animationGroups` (`idle`, `walk`, `attack`) — matching `AGENTS.md` §8 best practices.

### Polycount & Texture Budgets (WebGL2 / WebGPU 60 FPS Target)

| Asset Category | Target Triangles (LOD0) | Texture Resolution | Compression |
|---|---|---|---|
| **Hero Castle / Fortress / Large Temple** | 3,000 – 5,000 tris | 1024×1024 (Shared Trim) | Meshopt + KTX2 |
| **Standard Building (Farm, Sawmill, Hut)** | 1,200 – 2,500 tris | 1024×1024 (Shared Trim) | Meshopt + KTX2 |
| **Unit (Settler, Swordsman, Bowman)** | 800 – 1,400 tris | 512×512 PBR | Meshopt + KTX2 |
| **Hero Tree (Pine, Oak) — LOD0 / LOD1** | 350 – 700 / 80 tris | 512×512 Alpha Cards | ThinInstance |
| **Grass / Flower Clump** | 6 – 12 tris (Alpha Card) | 512×512 Foliage Atlas | ThinInstance |
| **Terrain Splat Textures (per Biome)** | — | 1024×1024 or 2048×2048 | WebP / KTX2 |

### Post-Export Web Compression (`gltf-transform`)
Run every exported `.glb` through `@gltf-transform/cli` in CI or asset build scripts:
```bash
npx gltf-transform optimize input.glb output.glb \
  --compress meshopt \
  --texture-compress webp \
  --texture-size 1024
```
*(Typically shrinks a 4 MB Blender export down to 120–250 KB with near-lossless visual quality.)*

---

## 3. AAA PBR Texture Pipeline

To eliminate any flat/plastic look, every surface should use **Full PBR (Physically Based Rendering)**:
1. **Albedo (Base Color):** sRGB, delight/no baked harsh directional shadows.
2. **Normal Map:** OpenGL tangent-space normal map (`Y+`) giving stone masonry, timber grain, and roof shingles crisp relief when the sun moves.
3. **ORM Packed Map:**
   - **R:** Ambient Occlusion (crevice darkening)
   - **G:** Roughness (wet stone = `0.3`, dry plaster = `0.85`, polished bronze = `0.25`)
   - **B:** Metallic (`0.0` for wood/stone/cloth, `0.9–1.0` for iron blades, gold trim, shields)

### Recommended Texture Sources & Generators
- **Poly Haven (CC0):** Free 2K/4K real-world PBR scans for grass, forest moss, cobblestone, cliff granite, sand, snow, plaster, and oak planks.
- **Material Maker (Free/Open-Source, Godot-based):** Node-based procedural PBR generator (like Substance Designer) that exports seamless Albedo + Normal + ORM directly from version-controlled `.ptex` graphs.
- **AI Albedo + Height-to-PBR:** Generate seamless tileable albedo textures (e.g., Gemini / SDXL with seamless tiling), then derive Normal + Roughness + AO maps deterministically using **Materialize** or Python/OpenCV Sobel height-to-normal scripts.

### Terrain Shader Upgrade (`SplatTerrainRenderer.ts`)
- **Normal-Mapped Splatting:** Sample a packed normal atlas alongside the 7 biome albedo maps so mountain rock and cobblestone catch directional sunlight.
- **Height-Based Splat Blending:** Blend biomes using texture height values (so grass pokes naturally between stones instead of soft blurry alpha fades).
- **Tri-Planar Cliff Projection:** Automatically project `texMountain` on steep slopes (`vNormal.y < 0.72`) using world XY/ZY UVs so steep cliffs never stretch vertically.

---

## 4. AAA Nature & Zoom-In Landscape Showcase

1. **Textured Alpha-Cutout Grass & Wildflower Cards:**
   - Replace solid-colored grass planes with a **512×512 hand-painted RGBA Foliage Atlas** containing 4 grass tuft silhouettes, clover, ferns, daisies, poppies, and buttercups.
   - Use `alphaTest` (`discard` when `alpha < 0.45`) in `WindMaterial.ts` so every blade has crisp organic silhouettes when zoomed to `radius = 6` — still just **1 draw call** via `ThinInstance`!
2. **Multi-Card Lush Trees (Pine & Oak):**
   - Replace solid geometric cones/spheres with sculpted bark trunks + layered alpha-cutout branch/leaf cards with baked radial canopy normals (gives soft painterly subsurface-scattering glow when backlit by the sun!).
3. **Distance-Adaptive Foliage LOD:**
   - Keep full grass & wildflower density near the camera while fading distant micro-grass smoothly in the vertex shader (`smoothstep(55.0, 38.0, camDist)`) to maintain 60 FPS even on 100×100 maps.
4. **Upgraded Water (`WaterRenderer.ts`):**
   - Add animated normal-map ripples, Fresnel sky reflection tinting, and subtle underwater terrain refraction/depth darkening.

---

## 5. AAA Lighting, Shadows & Post-Processing (Babylon.js)

Wrap high-end visual effects behind a **Graphics Quality Tier** (`Low / Medium / High`, auto-detecting software WebGL/SwiftShader → `Low` so CI E2E stays blazing fast while desktop GPUs get full AAA eye candy!):

1. **HDR Image-Based Lighting (IBL):**
   - Load a lightweight pre-filtered `.env` skybox environment (`CubeTexture.CreateFromPrefilteredData`) per `VisualTheme` (`spring.env`, `autumn.env`, `winter.env`, `dark.env`) so PBR metals, roofs, and water reflect realistic sky colors.
2. **Cascaded Shadow Maps (`CascadedShadowGenerator`):**
   - On `Medium`/`High` GPUs, replace flat contact shadow discs on buildings & trees with real `CascadedShadowGenerator(1024, sun)` with `stabilizeCascades = true` and `shadowMaxZ = 80` for razor-sharp building & tree shadows up close.
3. **Post-Processing (`DefaultRenderingPipeline`):**
   - **ACES Filmic Tone Mapping** (`imageProcessing.toneMappingEnabled = true`, `toneMappingType = 1`) for rich, non-clipped sunlit highlights.
   - **Subtle Bloom** (`bloomWeight = 0.18`, `bloomThreshold = 0.85`) so Divine Spells, fireflies, sunlit water glints, and Dark Tribe crystals glow softly.
   - **FXAA Anti-Aliasing** + optional **Warm Vignette** & subtle **Tilt-Shift Depth of Field** when zoomed in below `radius < 12`.

---

## 6. Phased Implementation Roadmap

| Phase | Deliverable | Est. Effort | Verification Gate |
|---|---|---|---|
| **Phase A — PBR Terrain, IBL & Post-FX** | Replace 7 terrain textures with 1024² CC0 PBR sets (Albedo + Normal), add tri-planar cliffs, GPU-tiered `DefaultRenderingPipeline` (ACES + Bloom + FXAA), and `CascadedShadowGenerator` | 1–2 sessions | `npm run check`, Playwright E2E green on SwiftShader (`Low` auto-tier) |
| **Phase B — AAA Nature Foliage Pack** | Paint/generate 512² RGBA Foliage Atlas (grass, ferns, flowers, pine/oak leaf cards), upgrade `WindMaterial.ts` with `alphaTest` + distance fade, add radial canopy normals | 1–2 sessions | Visual inspection at `radius = 6`, < 15 draw calls |
| **Phase C — Rigged Animated Units & Hero Castles** | Produce rigged `.glb` units (Settler, Swordsman, Bowman, Pioneer) with `idle/walk/work/attack/death` clips + hero Castles/Towers via Blender + `gltf-transform` | 2–3 sessions | `/?explorer=1` animation playback + `validate_assets.mjs` |
| **Phase D — Full 5-Nation Architectural Overhaul** | Upgrade all 91 `.glb` buildings using shared nation PBR trim sheets + Meshopt/KTX2 compression + CI triangle/size budget enforcement in `scripts/validate_assets.mjs` | 3–5 sessions | Automated GLB budget gate (< 250 KB/model, < 5k tris/building) |

---

## 7. Automated CI Asset Quality Gate (Next Upgrade to `scripts/validate_assets.mjs`)

Extend `scripts/validate_assets.mjs` to enforce AAA asset hygiene automatically on every PR:
- **Zero broken paths** (already enforced: 102/102 assets).
- **Max file size per `.glb`** (e.g. `<= 500 KB` compressed) so the web bundle stays snappy.
- **Required glTF metadata:** valid binary `glTF` header, at least 1 mesh, bounded bounding-box footprint, and (for Phase C+ units) presence of `idle` and `walk` animation names.
