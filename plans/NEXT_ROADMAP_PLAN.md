# S4WN v2 — Next Roadmap Plan (Post-PR #130)

With all core v2 milestones, AAA visual/terrain/Anno-1800 foliage overhauls, Settlers IV gameplay rules, standalone Map Editor, curated scenarios, biome minimap, and core EN/DE/FR/ES i18n merged into `main`, this plan outlines the next 6 high-impact milestones.

---

## Priority 1 — Complete 100% Multilingual UI Coverage (EN / DE / FR / ES)
- Translate all remaining in-game text using authentic *Die Siedler IV* terminology from `BASE.md`:
  - All building names (`buildingName(kind)`) and resource names (`resourceName(res)`).
  - `BuildPanel.tsx` tabs, building items, spell descriptions, and costs.
  - `SelectionPanel.tsx` status text, worker roles, garrison & work-area controls.
  - `EconomyPanel.tsx` headers and priority labels.
  - `TutorialBanner.tsx` (all 7 Roman tutorial steps).
  - `GameController.ts` status toasts and victory/defeat modals.
- Expand `src/i18n/__tests__/i18n.test.ts` to enforce 100% key coverage across all 4 locales.

## Priority 2 — Dedicated Blender 3D Models for Specialists (Geologist, Thief & Gardener)
- Sculpt 3 distinct articulated `.glb` unit models in `scripts/blender/build_detailed_units.py`:
  - **Geologist:** Ore hammer, leather satchel, mineral-picker tunic.
  - **Thief:** Dark hooded cloak, agile silhouette, loot pouch.
  - **Gardener:** Verdant tunic, straw hat, spade/watering gear.
- Register in `AssetManifest.ts`, `GlbAssetCache.ts`, and `?explorer=1` (with Animated/Still joint preview), keeping every `.glb` well within the 512 KB budget.

## Priority 3 — Settlement Overview & Production Charts (`EconomyPanel` Tab 2)
- **Buildings Overview tab:** Live list of all player buildings showing status badges (*Working*, *Output Full 8/8*, *Missing Input*, *No Worker*, *Paused*); clicking any row focuses the camera directly on that building.
- **Production History Sparklines:** Track rolling 5-minute production/stockpile history for Wood, Planks, Stone, Bread, Iron, Gold, and Weapons with lightweight SVG sparklines.

## Priority 4 — Military & RTS Quality-of-Life (Rally Points, Formations & Combat Strength)
- **Barracks Rally Point:** Right-click while a Barracks is selected to place a 3D rally flag; newly recruited soldiers automatically march to the rally point.
- **Formation Spread:** Multi-selected military squads fan out into clean rows/ranks around the move destination instead of stacking on a single tile.
- **Attack-Move (`A` + click):** Soldiers march toward target coordinates and automatically engage enemies encountered along the way.
- **Combat Strength Bonus:** Wire `Economy.combatStrength` (from Gold bars & monuments) into combat damage scaling and display a Combat Strength badge (`⚔️ +X%`) in `TopBar`.

## Priority 5 — Dynamic Weather & Optional Day/Dusk Cycle
- **Biome/Theme Weather Particles:** Gentle falling snowflakes in Winter / *Nordic Fjords* and subtle rain/mist in *Dark Invasion* (gated for SwiftShader CI safety).
- **Optional Day/Dusk Cycle Toggle:** Smooth lighting transition from bright noon to golden dusk where glowing building windows, lantern spills, and forge fires stand out dramatically.

## Priority 6 — 4-Mission Mini-Campaign (or 2-Player Online Skirmish)
- **4-Mission Mini-Campaign:** Linked missions across Romans → Vikings → Mayans → Trojans culminating against the Dark Tribe, with persisted completion progress (`localStorage`) and localized mission briefings.
- *(Optional Future Track)* **2-Player WebSocket Skirmish / Co-op:** Built on top of our deterministic `ReplayLog` command stream.
