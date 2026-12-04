import { useEffect, useRef, useState } from 'preact/hooks';
import { MinimapSnapshot, GameCommands } from '../app/GameStore';
import { useTranslation } from '../i18n/i18n';

interface MinimapProps {
  minimap: MinimapSnapshot;
  territoryVisible: boolean;
  commands: GameCommands;
}

export function Minimap({ minimap, territoryVisible, commands }: MinimapProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [showBuildings, setShowBuildings] = useState(true);
  const [showUnits, setShowUnits] = useState(true);
  const [showVeins, setShowVeins] = useState(true);

  const size = expanded ? 240 : 160;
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

  const toolBtnStyle = {
    padding: '2px 5px',
    fontSize: '0.68rem',
    lineHeight: 1.1,
    minWidth: '22px',
  };

  return (
    <div
      style={{
        position: 'fixed',
        right: '14px',
        bottom: '14px',
        zIndex: 12,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'flex-end',
        gap: '4px',
      }}
    >
      <div
        data-testid="minimap-toolbar"
        style={{
          pointerEvents: 'auto',
          display: 'flex',
          gap: '3px',
          background: 'rgba(20, 16, 12, 0.86)',
          border: '1px solid rgba(212, 169, 92, 0.45)',
          borderRadius: '6px',
          padding: '3px 4px',
          backdropFilter: 'blur(4px)',
        }}
      >
        <button
          type="button"
          class="btn btn-sm"
          data-testid="btn-minimap-castle"
          title={t('minimap.castle')}
          style={toolBtnStyle}
          onClick={() => commands.focusCastle()}
        >
          🏰
        </button>
        <button
          type="button"
          class={`btn btn-sm ${showBuildings ? 'btn-active' : ''}`}
          data-testid="btn-minimap-buildings"
          title={t('minimap.buildings')}
          style={toolBtnStyle}
          onClick={() => setShowBuildings(!showBuildings)}
        >
          🏛️
        </button>
        <button
          type="button"
          class={`btn btn-sm ${showUnits ? 'btn-active' : ''}`}
          data-testid="btn-minimap-units"
          title={t('minimap.units')}
          style={toolBtnStyle}
          onClick={() => setShowUnits(!showUnits)}
        >
          ⚔️
        </button>
        <button
          type="button"
          class={`btn btn-sm ${showVeins ? 'btn-active' : ''}`}
          data-testid="btn-minimap-veins"
          title={t('minimap.veins')}
          style={toolBtnStyle}
          onClick={() => setShowVeins(!showVeins)}
        >
          ⛏️
        </button>
        <button
          type="button"
          class={`btn btn-sm ${territoryVisible ? 'btn-active' : ''}`}
          data-testid="btn-minimap-territory"
          title={t('minimap.territory')}
          style={toolBtnStyle}
          onClick={() => commands.toggleTerritory()}
        >
          🗺️
        </button>
        <button
          type="button"
          class={`btn btn-sm ${expanded ? 'btn-active' : ''}`}
          data-testid="btn-minimap-expand"
          title={expanded ? t('minimap.collapse') : t('minimap.expand')}
          style={toolBtnStyle}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '⤡' : '⤢'}
        </button>
      </div>

      <div
        class="minimap-box"
        data-testid="minimap"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        title={t('minimap.hint')}
        style={{
          position: 'relative',
          right: 'auto',
          bottom: 'auto',
          width: `${size}px`,
          height: `${size}px`,
          overflow: 'hidden',
          touchAction: 'none',
        }}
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
          {showVeins &&
            (minimap.veins ?? []).map((v, i) => {
              const cx = sx(v.x);
              const cy = sy(v.y);
              const r = v.richness >= 3 ? 3.4 : 2.6;
              return (
                <polygon
                  key={`vein-${i}`}
                  points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
                  fill={v.color}
                  stroke="#1c140d"
                  strokeWidth="0.6"
                />
              );
            })}

          {showBuildings &&
            minimap.enemyBuildings.map((b, i) => (
              <rect key={`eb-${i}`} x={sx(b.x) - 3} y={sy(b.y) - 3} width="6" height="6" fill="#448aff" />
            ))}
          {showUnits &&
            minimap.enemyUnits.map((u, i) => (
              <circle key={`eu-${i}`} cx={sx(u.x)} cy={sy(u.y)} r="2" fill="#82b1ff" />
            ))}
          {showBuildings &&
            minimap.playerBuildings.map((b, i) => (
              <rect key={`pb-${i}`} x={sx(b.x) - 3} y={sy(b.y) - 3} width="6" height="6" fill="#e53935" />
            ))}
          {showUnits &&
            minimap.playerUnits.map((u, i) => (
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
            x={sx(minimap.cameraX) - (expanded ? 18 : 12)}
            y={sy(minimap.cameraZ) - (expanded ? 18 : 12)}
            width={expanded ? 36 : 24}
            height={expanded ? 36 : 24}
            fill="none"
            stroke="#f4ead5"
            strokeWidth="1.2"
          />
        </svg>
      </div>
    </div>
  );
}
