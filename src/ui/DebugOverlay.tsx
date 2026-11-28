import { DebugSnapshot, GameCommands } from '../app/GameStore';

interface DebugOverlayProps {
  debug: DebugSnapshot;
  commands: GameCommands;
}

export function DebugOverlay({ debug, commands }: DebugOverlayProps) {
  if (!debug.open) return null;

  return (
    <div class="debug-overlay" data-testid="debug-overlay">
      <strong>S4WN Debug (F3)</strong>
      <div>FPS: {debug.fps} · Ticks: {debug.ticks}</div>
      <div>
        Tile:{' '}
        {debug.hoverTile
          ? `(${debug.hoverTile.x}, ${debug.hoverTile.y}) ${debug.hoverTile.terrain} E:${debug.hoverTile.elev} P:${debug.hoverTile.owner}`
          : '—'}
      </div>
      <div class="selection-actions">
        <button class="btn btn-sm" onClick={() => commands.toggleFog()}>
          Fog: {debug.fogEnabled ? 'ON' : 'OFF'}
        </button>
        <button class="btn btn-sm" onClick={() => commands.toggleTerritory()}>
          Borders: {debug.territoryVisible ? 'ON' : 'OFF'}
        </button>
        <button class="btn btn-sm" onClick={() => commands.toggleWireframe()}>
          Wire: {debug.wireframe ? 'ON' : 'OFF'}
        </button>
        <button class="btn btn-sm" onClick={() => commands.openBabylonInspector()}>
          Inspector
        </button>
      </div>
    </div>
  );
}
