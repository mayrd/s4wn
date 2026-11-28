import { MinimapSnapshot, GameCommands } from '../app/GameStore';

interface MinimapProps {
  minimap: MinimapSnapshot;
  commands: GameCommands;
}

export function Minimap({ minimap, commands }: MinimapProps) {
  const size = 160;
  const sx = (x: number) => (x / minimap.width) * size;
  const sy = (y: number) => (y / minimap.height) * size;

  const onClick = (e: MouseEvent) => {
    const target = e.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    commands.focusCamera(rx * minimap.width, ry * minimap.height);
  };

  return (
    <div class="minimap-box" data-testid="minimap" onClick={onClick} title="Click to move camera">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <rect x="0" y="0" width={size} height={size} fill="#253826" />
        <rect x="4" y="4" width={size - 8} height={size - 8} fill="#365432" rx="4" />

        {minimap.enemyBuildings.map((b, i) => (
          <rect key={`eb-${i}`} x={sx(b.x) - 3} y={sy(b.y) - 3} width="6" height="6" fill="#448aff" />
        ))}
        {minimap.enemyUnits.map((u, i) => (
          <circle key={`eu-${i}`} cx={sx(u.x)} cy={sy(u.y)} r="2" fill="#82b1ff" />
        ))}
        {minimap.playerBuildings.map((b, i) => (
          <rect key={`pb-${i}`} x={sx(b.x) - 3} y={sy(b.y) - 3} width="6" height="6" fill="#e53935" />
        ))}
        {minimap.playerUnits.map((u, i) => (
          <circle key={`pu-${i}`} cx={sx(u.x)} cy={sy(u.y)} r="2" fill="#ff8a80" />
        ))}

        {/* Camera viewport reticle */}
        <rect
          x={sx(minimap.cameraX) - 12}
          y={sy(minimap.cameraZ) - 12}
          width="24"
          height="24"
          fill="none"
          stroke="#f4ead5"
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
}
