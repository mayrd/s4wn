import { useEffect, useRef } from 'preact/hooks';
import { MinimapSnapshot, GameCommands } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';

interface MinimapProps {
  minimap: MinimapSnapshot;
  commands: GameCommands;
}

export function Minimap({ minimap, commands }: MinimapProps) {
  const { t } = useTranslation();
  const size = 160;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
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

  const panToEvent = (e: PointerEvent) => {
    const target = e.currentTarget as HTMLElement;
    const rect = target.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    commands.focusCamera(rx * minimap.width, ry * minimap.height);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    draggingRef.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    panToEvent(e);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!draggingRef.current) return;
    panToEvent(e);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
  };

  return (
    <div
      class="minimap-box"
      data-testid="minimap"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      title={t('minimap.hint')}
      style={{ width: `${size}px`, height: `${size}px`, overflow: 'hidden', touchAction: 'none' }}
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

        {/* Pulsing alert / combat pings */}
        {(minimap.pings ?? []).map((p, i) => (
          <circle
            key={`ping-${i}`}
            class="minimap-ping"
            cx={sx(p.x)}
            cy={sy(p.y)}
            r="6"
            fill="none"
            stroke={p.category === 'warfare' ? '#ff5252' : '#ffd54f'}
            strokeWidth="1.6"
          />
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
