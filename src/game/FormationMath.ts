/**
 * S4WN v2 — Pure Military Formation Spread Helper (Babylon-free)
 *
 * Computes clean grid/rank destination coordinates around a clicked target
 * so multi-selected squads line up neatly instead of stacking on one tile.
 */

export interface GridPoint {
  x: number;
  y: number;
}

export function computeFormationOffsets(
  count: number,
  targetX: number,
  targetY: number,
  mapWidth: number,
  mapHeight: number,
  spacing = 1.15,
): GridPoint[] {
  if (count <= 1) {
    return [
      {
        x: Math.max(1, Math.min(mapWidth - 2, Math.round(targetX))),
        y: Math.max(1, Math.min(mapHeight - 2, Math.round(targetY))),
      },
    ];
  }

  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const out: GridPoint[] = [];

  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const ox = (col - (cols - 1) * 0.5) * spacing;
    const oy = (row - (rows - 1) * 0.5) * spacing;
    out.push({
      x: Math.max(1, Math.min(mapWidth - 2, Math.round(targetX + ox))),
      y: Math.max(1, Math.min(mapHeight - 2, Math.round(targetY + oy))),
    });
  }
  return out;
}
