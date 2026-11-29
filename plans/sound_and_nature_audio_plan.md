# S4WN Sound & Nature Audio Plan

> **Asset Policy:** 100% original procedural Web Audio API synthesis (zero original *Settlers IV* audio files, zero external bloat, instant startup, and natural pitch/timing variation so sounds never feel repetitive).

---

## 1. Architecture Overview

Currently [`src/audio/SoundManager.ts`](../src/audio/SoundManager.ts) provides 6 single-oscillator UI tones with a single master gain. To achieve the cozy, tactile *Settlers IV* soundscape, we will layer three small, cohesive modules:

| Module | Layer | Responsibility |
|---|---|---|
| `src/game/AudioEcology.ts` | Pure simulation (Jest-tested) | Computes distance attenuation, stereo pan (`-1..+1`), per-sound cooldowns, and camera biome weights (`forest`, `meadow`, `water`, `mountain`, `waterfall`) from `Map` + camera `(x, z, radius)`. |
| `src/audio/FoleySynth.ts` | Web Audio API | Procedurally synthesizes realistic medieval Foley (wood chops, falling trees, door creaks, pickaxe clinks, anvil clangs, saw strokes, furnace crackle, water splashes, horn fanfares) using layered noise bursts, biquad filters, and pitched envelopes. |
| `src/audio/NatureAmbience.ts` | Web Audio API | Continuous multi-stem ambient bed (forest breeze, meadow wind, shoreline waves, waterfall rush, mountain gusts) plus scheduled organic wildlife events (songbirds, woodpeckers, crickets, bees) cross-faded smoothly as the player pans and zooms. |

---

## 2. Phase 1 — Spatial Mixer & Polyphony Guardrails (`SoundManager.ts` + `AudioEcology.ts`)

1. **Sub-mix buses:**
   - `masterGain` → `sfxGain` (world animations & combat), `ambienceGain` (nature soundscape), `uiGain` (clicks, build placement, notifications).
   - Expose simple sliders / toggles in `PauseModal` alongside the existing `Mute` button.
2. **Camera-relative spatialization:**
   - `playSpatial(soundId, worldX, worldZ, camX, camZ, camRadius, baseVolume)`:
     - Computes distance from camera target; attenuates smoothly to `0` beyond `maxDist = 18 + camRadius * 0.45` so off-screen buildings stay quiet.
     - Zooming in boosts warm close-up presence (rewarding players who zoom in to watch workers!).
     - Applies subtle stereo panning (`StereoPannerNode`) based on horizontal offset from camera center.
3. **Polyphony & cooldown throttling:**
   - Per-sound cooldown (e.g., `axe_chop` ≥ 140 ms, `pickaxe_clink` ≥ 160 ms) and global active voice cap (max 8 concurrent world Foley voices) so 10 woodcutters never clip.
   - Slight random pitch detune (`±6%`) and gain variation (`±10%`) on every trigger.

---

## 3. Phase 2 — Animation-Synchronized Foley & Production Chain Sounds

Every sound hooks directly into the existing simulation events (`WorkerAI.drainVisualEvents()`, `BuildingData`, and `UnitRenderer` carry transitions):

| Building / Action | Trigger Hook | Synthesized Sound Design |
|---|---|---|
| **Hut Door Open/Close** | `building.doorOpenTimer` transitions `0 → >0` | Short wooden latch click + subtle low creak (`door_creak`). |
| **Woodcutter Chop** | `WorkerVisualEvent { type: 'work_chips', kind: 'wood' }` | Crisp resonant wood-block knock + high splinter snap (`axe_chop`). |
| **Falling 3D Tree** | `WorkerVisualEvent { type: 'tree_fall' }` | Timber groan (`0.0s`) → leafy whoosh (`0.5s`) → deep ground thud & brush rustle (`1.05s`, synced to `EffectsRenderer` impact!). |
| **Forester Planting** | `WorkerVisualEvent { type: 'tree_plant' }` | Soft earthy soil pat + twig rustle (`sapling_plant`). |
| **Pick-up / Put-down** | `Unit` carrying transition (`null ↔ resource`) | Soft wooden clunk / thump (`item_pickup`, `item_drop`). |
| **Stonecutter / Quarry** | `WorkerVisualEvent { type: 'work_chips', kind: 'stone' }` | Metallic chisel ping + dry gravel crunch (`pickaxe_clink`). |
| **Farm / Vineyard Harvest** | `WorkerVisualEvent { type: 'work_chips', kind: 'grain' }` | Crisp band-passed noise swish (`scythe_swish`). |
| **Sawmill** | Active `Sawmill` within camera range | Rhythmic rasping wood-saw stroke synced to the reciprocating blade (`saw_stroke`). |
| **Mill** | Active `Mill` within camera range | Gentle wooden sail whoosh + low stone grinding rumble (`mill_turn`). |
| **Smelters, Bakery, Foundry** | Active `FORGE_SPARK_BUILDINGS` / `SMOKING_BUILDINGS` | Warm crackling hearth ember pops (`furnace_crackle`). |
| **Weaponsmith / Toolsmith** | Active smithy within camera range | Bright resonant hammer-on-anvil ring (`anvil_clang`, every ~1.8s). |
| **Mines** | Active `MINE_BUILDINGS` within camera range | Slow wooden pulley creak + distant muffled pickaxe (`mine_hoist`). |
| **Waterworks & Fisherman** | Active `Waterworks` / `Fisherman` / jumping fish | Gentle wooden waterwheel splash (`water_splash`). |
| **Apiary** | Zoomed close to active `Apiary` | Soft warm buzzing harmonic hum (`bee_buzz`). |
| **Construction Builders** | Builders working on a `ConstructionSite` | Playful rhythmic wooden hammering (`hammer_build`). |
| **Combat & Match** | `CombatAI` / `EffectsRenderer.spawnArrow` / match outcome | Bowstring twang, steel sword clash, medieval brass fanfare for victory/defeat. |

---

## 4. Phase 3 — Living Nature Soundscape (`NatureAmbience.ts`)

1. **Continuous Biome Cross-Fade Beds** (updated at ~4 Hz from `computeCameraBiomeWeights`):
   - **Forest Breeze:** Pink noise through a slowly LFO-swept bandpass filter (`320–780 Hz`) mimicking wind through pine canopies.
   - **Meadow Wind:** Softer, warmer low-pass breeze (`180–420 Hz`).
   - **Water / Shoreline:** Rhythmic slow-LFO surf/lapping filter (`400–1200 Hz`) proportional to nearby `Water` tiles.
   - **Waterfall Rush:** Full-spectrum white/pink noise cascade boosted whenever the camera is near a `WaterfallSite`.
   - **Mountain Gusts:** Higher whistling wind (`650–1400 Hz`) over `Mountain`/`Snow` tiles.
2. **Organic Scheduled Wildlife One-Shots** (randomized 3–9s intervals, stereo-panned):
   - **Forest Songbirds:** 2- to 4-note FM chirp & trill phrases when `forestWeight > 0.2`.
   - **Distant Woodpecker:** Rapid 5-tap wooden burst in dense forests.
   - **Meadow Crickets / Cicadas:** Soft rhythmic high-frequency chirps (boosted in `Golden Sunset` & `Autumn` themes).
   - **Theme Adaptation:** `Spring` (bright birdsong), `Golden Sunset` (warm crickets & soft wind), `Winter` (crisp icy gusts, quiet wildlife), `Autumn` (rustling leaf gusts).

---

## 5. Verification & CI Safety

- **Zero headless CI issues:** AudioContext stays lazy-initialized until the first user pointer/key gesture (`ensureContext()`), and all audio calls gracefully no-op if `AudioContext` is unavailable or muted.
- **Unit tests (`src/game/__tests__/AudioEcology.test.ts`):** Verify biome weight normalization, distance attenuation curve, stereo panning bounds, and cooldown throttling in pure Node/Jest.
- **Rollout order:** Implement Phase 1 → Phase 2 (animation Foley) → Phase 3 (nature ambience) → wire HUD volume controls in `PauseModal`.
