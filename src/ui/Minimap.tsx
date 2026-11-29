import { useEffect, useRef } from 'preact/hooks';
import { MinimapSnapshot, GameCommands } from '../app/GameStore';

interface MinimapProps {
  minimap: MinimapSnapshot;
  commands: GameCommands;
}

export function Minimap({ minimap, commands }: MinimapProps) {
  const size = 160;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sx = (x: number) => (x / minimap.width) * size;
  const sy = (y: number) => (y / minimap.height) * size;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !minimap.terrainRgba) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (canvas.width !== minimap.width || canvas.height !== minimap.height) {
      canvas.width = minimap.width;
      canvas.height = minimap.height;
    }
    const imgData = new ImageData(new Uint8ClampedArray(minimap.terrainRgba), minimap.width, minimap.height);
    ctx.putImageData(imgData, 0, 0);
  }, [minimap.terrainRgba, minimap.width, minimap.height]);

  const onClick = (e: MouseEvent) => {
    const target = e.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    commands.focusCamera(rx * minimap.width, ry * minimap.height);
  };

  return (
    <div
      class="minimap-box"
      data-testid="minimap"
      onClick={onClick}
      title="Click to move camera"
      style={{ position: 'relative', width: `${size}px`, height: `${size}px`, overflow: 'hidden' }}
    >
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          imageRendering: 'pixelated',
          background: '#253826',
        }}
      />
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        style={{ position: 'relative', zIndex: 1, display: 'block' }}
      >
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
