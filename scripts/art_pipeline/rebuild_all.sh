#!/usr/bin/env bash
# S4WN — Unified Master Art Pipeline Runner
# Rebuilds 100% of terrain, botanical foliage, nature, all 5 factions' buildings,
# all 20 faction units, 3 specialists, 19 resources, 3 ships & 4 city props,
# then validates every asset against the 512 KB GLB & manifest budget.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

echo "=== 1/11: Seamless 1024x1024 RGBA PBR Terrain, Roads & Courtyard Apron ==="
/usr/bin/python3 scripts/art_pipeline/build_terrain_pbr.py

echo "=== 2/11: Cycles 3D-to-Card Botanical Foliage Atlases ==="
blender --background --python scripts/art_pipeline/bake_foliage_atlases.py

echo "=== 3/11: 11 Hero Sculpted Botanical Nature GLBs ==="
blender --background --python scripts/art_pipeline/build_nature_v2.py

echo "=== 4/11: Roman PBR ORM Architectural Material Suite ==="
/usr/bin/python3 scripts/art_pipeline/build_roman_materials.py

echo "=== 5/11: All 17 Roman Buildings ==="
blender --background --python scripts/art_pipeline/build_roman_buildings_v2.py

echo "=== 6/11: All 4 Articulated Roman Units ==="
blender --background --python scripts/art_pipeline/build_roman_units_v2.py

echo "=== 7/11: Multi-Faction PBR ORM Material Suites (Vikings, Mayans, Trojans, Dark) ==="
/usr/bin/python3 scripts/art_pipeline/build_faction_materials.py

echo "=== 8/11: All 69 Remaining Faction Buildings ==="
blender --background --python scripts/art_pipeline/build_faction_buildings_v2.py

echo "=== 9/11: All 16 Remaining Faction Units & 3 Shared Specialists ==="
blender --background --python scripts/art_pipeline/build_faction_units_v2.py

echo "=== 10/11: All 19 3D Carried Resource Wares ==="
blender --background --python scripts/art_pipeline/build_resources_v2.py

echo "=== 11/12: 3 Tall Ships & 4 Living-City Props ==="
blender --background --python scripts/art_pipeline/build_ships_props_v2.py

echo "=== 12/13: 15 Sculpted Faction Monuments (Zierobjekte) ==="
blender --background --python scripts/art_pipeline/build_monuments_v2.py

echo "=== 13/13: 5 Faction War Machines, Donkey Cart & Dark Shaman ==="
blender --background --python scripts/art_pipeline/build_siege_special_units_v2.py

echo "=== Validating All Assets ==="
npm run validate:assets
echo "✅ Full S4WN Art Pipeline Rebuild Complete!"
